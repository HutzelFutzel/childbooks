/**
 * Decisions with an LLM behind them.
 *
 * A decision model answers a typed question (yes/no, one of a few options, a
 * level on a scale) with calibrated probabilities, in one cheap pass and with
 * no text to parse. It is the first choice for routing and classification. It
 * is never the only one: {@link decideWithFallback} answers with the action's
 * fallback LLM whenever the decision model
 *
 *  - is switched off, has no slot, or its provider has no key (`disabled`,
 *    `unset`, `noProvider`);
 *  - fails in any way: HTTP error, safety refusal, rate limit, timeout, an
 *    answer that doesn't fit the question (`error`);
 *  - answers below the action's confidence threshold (`undecided`).
 *
 * A cancel by the caller is not a failure of the model: it is passed on, never
 * turned into a fallback call nobody is waiting for. Whatever the fallback
 * itself throws is the caller's to handle.
 *
 * The result says which side answered and why, so the reason can be logged,
 * metered per step and shown in a debug export.
 */
import { ProviderError } from "../errors";
import type { DecisionResolution, DecisionUnavailableReason } from "../config/modelConfig";
import type { ProviderId } from "../config/options";
import { getDecisionProvider } from "../providers";
import type { DecisionAnswer, DecisionQuestion, ProviderCredentials } from "../providers/types";
import type { ModelSelection } from "../types";

export type DecisionSource = "decision" | "fallback";
export type DecisionFallbackReason = DecisionUnavailableReason | "error" | "undecided";

/** The phases a decision runs in; each is metered as its own step. */
export type DecisionPhase = "decision" | "fallback";

export interface DecisionRun<T> {
  value: T;
  source: DecisionSource;
  /** Why the fallback answered. Absent when the decision model did. */
  fallbackReason?: DecisionFallbackReason;
  /** What went wrong with the decision call, when it failed. */
  decisionError?: string;
  /** The decision model's own confidence, whenever it answered (even below the threshold). */
  decisionConfidence?: number;
  /** The decision model that was asked, if one was. */
  decisionModel?: ModelSelection;
}

/** What a decision's answers settle: a value with its confidence, or null when they settle nothing. */
export type DecisionReading<T> = { value: T; confidence: number } | null;

export interface DecideWithFallbackInput<T> {
  /** The action's decision model (or why it has none), from `resolveDecisionModel`. */
  resolution: DecisionResolution;
  credentials: (provider: ProviderId) => ProviderCredentials | null;
  /** What to ask the decision model. */
  input: string;
  questions: Record<string, DecisionQuestion>;
  /**
   * Turn the answers into the value. Return null when they don't settle it; an
   * answer whose confidence is below `minConfidence` is treated the same way.
   */
  read: (answers: Record<string, DecisionAnswer>) => DecisionReading<T>;
  /** The LLM's answer, for every case the decision model can't settle. */
  fallback: () => Promise<T>;
  /**
   * Run one phase inside the platform's metering scope: the backend tags the
   * provider calls with a step label and applies the phase's timeout. Without
   * one, the phase just runs.
   */
  scope?: <R>(phase: DecisionPhase, timeoutMs: number | undefined, fn: () => Promise<R>) => Promise<R>;
  /** The caller's own cancel. */
  signal?: AbortSignal;
}

function describe(err: unknown): string {
  if (err instanceof ProviderError) return [err.status ? `HTTP ${err.status}` : err.kind, err.message].join(" · ").slice(0, 300);
  return (err instanceof Error ? err.message : String(err)).slice(0, 300);
}

/** Whether `err` is the caller's own cancel rather than a failure of the model. */
function cancelledByCaller(err: unknown, signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted) && (!(err instanceof ProviderError) || err.kind === "aborted" || err.kind === "timeout");
}

export async function decideWithFallback<T>(input: DecideWithFallbackInput<T>): Promise<DecisionRun<T>> {
  const scope = input.scope ?? ((_phase, _timeout, fn) => fn());
  const { resolution } = input;

  const fallBack = async (reason: DecisionFallbackReason, extra: Partial<DecisionRun<T>> = {}): Promise<DecisionRun<T>> => {
    input.signal?.throwIfAborted();
    const value = await scope("fallback", undefined, input.fallback);
    return { value, source: "fallback", fallbackReason: reason, ...extra };
  };

  if (resolution.kind === "none") return fallBack(resolution.reason);
  const { selection, params } = resolution;
  const provider = getDecisionProvider(selection.provider);
  const creds = input.credentials(selection.provider);
  if (!provider || !creds?.apiKey) return fallBack("noProvider", { decisionModel: selection });

  let answers: Record<string, DecisionAnswer>;
  try {
    const deadline = AbortSignal.timeout(params.timeoutMs);
    const signal = input.signal ? AbortSignal.any([input.signal, deadline]) : deadline;
    const response = await scope("decision", params.timeoutMs, () =>
      provider.decide(creds, { model: selection.id, input: input.input, questions: input.questions, signal }),
    );
    answers = response.answers;
  } catch (err) {
    if (cancelledByCaller(err, input.signal)) throw err;
    return fallBack("error", { decisionModel: selection, decisionError: describe(err) });
  }

  let reading: DecisionReading<T>;
  try {
    reading = input.read(answers);
  } catch (err) {
    return fallBack("error", { decisionModel: selection, decisionError: `Unreadable answer: ${describe(err)}` });
  }
  if (!reading) return fallBack("undecided", { decisionModel: selection });
  if (!(reading.confidence >= params.minConfidence)) {
    return fallBack("undecided", { decisionModel: selection, decisionConfidence: reading.confidence });
  }
  return { value: reading.value, source: "decision", decisionConfidence: reading.confidence, decisionModel: selection };
}

/** The answer to a choice question, or null when it isn't one. */
export function choiceAnswer(
  answers: Record<string, DecisionAnswer>,
  key: string,
): Extract<DecisionAnswer, { type: "choice" }> | null {
  const answer = answers[key];
  return answer?.type === "choice" ? answer : null;
}
