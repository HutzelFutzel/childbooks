/**
 * Gemini Decisions API adapter (`POST /v1beta/decisions`, model `gemini-decision-1`).
 *
 * A decision model reads the input once and answers typed questions with
 * calibrated probabilities; it writes no text and bills no output tokens. This
 * adapter maps the provider-neutral {@link DecisionQuestion}s onto the wire
 * format (`noul` / `choice` / `score`), and trusts nothing that comes back:
 * every question must be answered, with the type it was asked as, an option it
 * was offered and probabilities that are numbers between 0 and 1. Anything else
 * is a `parse` failure, so a caller with a fallback falls back instead of
 * acting on a half-read answer.
 *
 * Failures are {@link ProviderError}s like every other provider call:
 * 400 → `invalid_request` (a safety block says so in its message), 401/403 →
 * `auth`, 404 → `not_found`, 429 → `rate_limit` (or `billing`), 5xx →
 * `transient`, a deadline → `timeout`, a cancel → `aborted`.
 */
import { z } from "zod";
import { ProviderError } from "../../errors";
import { providerHttp } from "../httpContext";
import { requestJson } from "../http-helpers";
import type {
  DecisionAnswer,
  DecisionProvider,
  DecisionQuestion,
  DecisionRequest,
  DecisionResponse,
  ProviderCredentials,
} from "../types";

export const DECISION_QUESTION_KEY = /^[A-Za-z0-9_-]{1,64}$/;
export const DECISION_LIMITS = {
  questions: { min: 1, max: 1_000 },
  options: { min: 2, max: 255 },
  optionKeyChars: 128,
} as const;

/** Error codes the Decisions API uses for a refused input. */
const SAFETY_CODES = new Set(["safety", "prohibited_content", "blocklist", "image_safety", "content_blocked"]);

type WireQuestion =
  | { type: "noul"; instructions: string }
  | { type: "choice"; instructions: string; criteria: Record<string, string> }
  | { type: "score"; instructions: string; criteria: string[] };

/** A request the API would refuse, caught before it costs a call. */
function invalid(message: string): ProviderError {
  return new ProviderError(message, { kind: "invalid_request", provider: "google", retryable: false });
}

function toWire(key: string, q: DecisionQuestion): WireQuestion {
  if (!DECISION_QUESTION_KEY.test(key)) throw invalid(`Decision question key "${key}" must be 1–64 of A-Z, a-z, 0-9, _ and -.`);
  if (!q.instructions.trim()) throw invalid(`Decision question "${key}" has no instructions.`);
  if (q.type === "yesNo") return { type: "noul", instructions: q.instructions };
  if (q.type === "choice") {
    const keys = Object.keys(q.options);
    if (keys.length < DECISION_LIMITS.options.min || keys.length > DECISION_LIMITS.options.max) {
      throw invalid(`Decision question "${key}" needs 2 to 255 options, not ${keys.length}.`);
    }
    for (const option of keys) {
      if (!option || option !== option.trim() || option.length > DECISION_LIMITS.optionKeyChars || /[\u0000-\u001f]/.test(option)) {
        throw invalid(`Decision question "${key}" has an invalid option key "${option}".`);
      }
    }
    return { type: "choice", instructions: q.instructions, criteria: { ...q.options } };
  }
  if (q.levels.length < DECISION_LIMITS.options.min || q.levels.length > DECISION_LIMITS.options.max || q.levels.some((l) => !l.trim())) {
    throw invalid(`Decision question "${key}" needs 2 to 255 non-empty levels.`);
  }
  return { type: "score", instructions: q.instructions, criteria: [...q.levels] };
}

const probability = z.number().finite().min(0).max(1);
const wireAnswerSchema = z.union([
  z.object({ type: z.literal("noul"), noul: probability, confidence: probability.optional() }),
  z.object({
    type: z.literal("choice"),
    choice: z.string(),
    probabilities: z.record(z.string(), probability),
    confidence: probability.optional(),
  }),
  z.object({
    type: z.literal("score"),
    score: z.number().finite(),
    probabilities: z.record(z.string(), probability),
    confidence: probability.optional(),
  }),
]);
const wireResponseSchema = z.object({
  answers: z.record(z.string(), z.unknown()),
  usage: z.object({ total_input_tokens: z.number().optional() }).partial().optional(),
});

function parseFailure(message: string, details?: string): ProviderError {
  return new ProviderError(message, { kind: "parse", provider: "google", ...(details ? { details } : {}) });
}

/** One wire answer, checked against the question it answers. */
export function readDecisionAnswer(key: string, question: DecisionQuestion, raw: unknown): DecisionAnswer {
  const parsed = wireAnswerSchema.safeParse(raw);
  if (!parsed.success) throw parseFailure(`The decision for "${key}" was not readable.`, parsed.error.message);
  const a = parsed.data;
  if (question.type === "yesNo") {
    if (a.type !== "noul") throw parseFailure(`The decision for "${key}" came back as ${a.type}, not yes/no.`);
    return { type: "yesNo", yes: a.noul, confidence: a.confidence ?? Math.max(a.noul, 1 - a.noul) };
  }
  if (question.type === "choice") {
    if (a.type !== "choice") throw parseFailure(`The decision for "${key}" came back as ${a.type}, not a choice.`);
    const offered = new Set(Object.keys(question.options));
    if (!offered.has(a.choice)) throw parseFailure(`The decision for "${key}" chose "${a.choice}", which was not offered.`);
    const unknown = Object.keys(a.probabilities).filter((k) => !offered.has(k));
    if (unknown.length) throw parseFailure(`The decision for "${key}" scored options that were not offered: ${unknown.join(", ")}.`);
    const probabilities = Object.fromEntries([...offered].map((k) => [k, a.probabilities[k] ?? 0]));
    return { type: "choice", choice: a.choice, probabilities, confidence: a.confidence ?? probabilities[a.choice] };
  }
  if (a.type !== "score") throw parseFailure(`The decision for "${key}" came back as ${a.type}, not a score.`);
  const top = question.levels.length - 1;
  if (a.score < 0 || a.score > top) throw parseFailure(`The decision for "${key}" scored ${a.score}, outside 0–${top}.`);
  const best = Math.max(0, ...Object.values(a.probabilities));
  return { type: "score", score: a.score, probabilities: { ...a.probabilities }, confidence: a.confidence ?? best };
}

/**
 * The tokens a Decisions API response reports (`usage.total_input_tokens`;
 * output is always 0), for metering. Null when the body carries no usage.
 */
export function decisionUsage(body: unknown): { inputTokens?: number; outputTokens?: number } | null {
  const usage = (body as { usage?: Record<string, unknown> } | null)?.usage;
  if (!usage || typeof usage !== "object") return null;
  const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
  return { inputTokens: count(usage.total_input_tokens), outputTokens: count(usage.total_output_tokens) };
}

/** A 400 the API answered with a safety code says so, instead of "Bad Request". */
function explainSafety(err: unknown): unknown {
  if (!(err instanceof ProviderError) || err.status !== 400 || !err.details) return err;
  try {
    const code = (JSON.parse(err.details) as { error?: { code?: unknown } })?.error?.code;
    if (typeof code === "string" && SAFETY_CODES.has(code)) {
      return new ProviderError(`The decision model refused the input (${code}).`, {
        kind: "invalid_request",
        provider: "google",
        status: 400,
        details: err.details,
        retryable: false,
        cause: err,
      });
    }
  } catch {
    // Not JSON: keep the original error.
  }
  return err;
}

export const googleDecisionProvider: DecisionProvider = {
  provider: "google",

  async decide(creds: ProviderCredentials, req: DecisionRequest): Promise<DecisionResponse> {
    if (!req.input.trim()) throw invalid("A decision needs some input to read.");
    const keys = Object.keys(req.questions);
    if (keys.length < DECISION_LIMITS.questions.min || keys.length > DECISION_LIMITS.questions.max) {
      throw invalid(`A decision takes 1 to 1,000 questions, not ${keys.length}.`);
    }
    const questions = Object.fromEntries(keys.map((key) => [key, toWire(key, req.questions[key])]));
    let raw: unknown;
    try {
      raw = await requestJson<unknown>("google", `${providerHttp().baseUrl("google")}/v1beta/decisions`, {
        method: "POST",
        headers: { "x-goog-api-key": creds.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ model: req.model, input: req.input, questions }),
        signal: req.signal,
      });
    } catch (err) {
      throw explainSafety(err);
    }
    const body = wireResponseSchema.safeParse(raw);
    if (!body.success) throw parseFailure("The decision response had no answers.", body.error.message);
    const answers: Record<string, DecisionAnswer> = {};
    for (const key of keys) {
      if (!(key in body.data.answers)) throw parseFailure(`The decision response did not answer "${key}".`);
      answers[key] = readDecisionAnswer(key, req.questions[key], body.data.answers[key]);
    }
    const inputTokens = body.data.usage?.total_input_tokens;
    return { answers, model: req.model, ...(typeof inputTokens === "number" ? { inputTokens } : {}) };
  },
};
