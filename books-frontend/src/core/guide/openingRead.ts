/**
 * Read a parent's first longer message: is it the words for the book, or a
 * description of the book they want written?
 *
 * A small, fast model answers, so this works in any language without a list of
 * phrases. The answer is only a reading: `decideOpeningText` turns it into a
 * route, and anything unsure, failed or late is asked about.
 */
import { z } from "zod";
import type { ProviderId } from "../config/options";
import type { PromptContext } from "../prompts/context";
import { resolvePromptsConfig } from "../prompts/context";
import { renderPromptBlocks, renderTextPrompt } from "../prompts/render";
import { getTextProvider } from "../providers";
import type { DecisionAnswer, DecisionQuestion, ProviderCredentials } from "../providers/types";
import { choiceAnswer, decideWithFallback, type DecideWithFallbackInput, type DecisionRun } from "../ai/decision";
import type { GuideEntry } from "../types";
import { OPENING_READ_MAX_CHARS, type OpeningReading } from "./manuscript";

export const openingReadingSchema = z.object({
  kind: z.enum(["story", "request", "unclear"]),
  confidence: z.number().min(0).max(1),
});

export interface ReadOpeningTextInput {
  text: string;
  /** The road the reader chose before typing, if any. */
  entry: GuideEntry | null;
  creds: ProviderCredentials;
  model: string;
  providerId: ProviderId;
  prompts?: PromptContext;
  signal?: AbortSignal;
}

/** How the chosen road is put to the model. */
export function entryText(entry: GuideEntry | null): string {
  if (entry === "guided") return 'The parent tapped "Guide me" (help me write the story) before typing this.';
  if (entry === "own") return 'The parent tapped "I have a story" (I wrote it already) before typing this.';
  return "The parent has not said whether they wrote the story already.";
}

export async function readOpeningText(input: ReadOpeningTextInput): Promise<OpeningReading> {
  const text = input.text.trim().slice(0, OPENING_READ_MAX_CHARS);
  if (!text) return { kind: "unclear", confidence: 0 };
  const prompts = resolvePromptsConfig(input.prompts);
  const { system, user } = renderTextPrompt(prompts, "guideReadOpening/default", {
    vars: { text, entry: entryText(input.entry) },
  });
  const provider = getTextProvider(input.providerId);
  // No retry: the reader is waiting, and a failed reading is simply asked about.
  return provider.generateStructured(input.creds, {
    model: input.model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    schema: openingReadingSchema,
    temperature: 0,
    signal: input.signal,
  });
}

// ---- Decision model ------------------------------------------------------------------------

/** The question key the decision model answers under. */
export const OPENING_DECISION_KEY = "opening";
const OPENING_KINDS = ["story", "request", "unclear"] as const;

/**
 * The decision-model version of the question: the input is the message as
 * written, the instruction and one description per answer come from the
 * admin-editable "guideReadOpening/decision" template. Null when the template
 * lost its question or an answer's description, so the caller asks the LLM.
 */
export function openingDecisionQuestion(
  text: string,
  entry: GuideEntry | null,
  prompts?: PromptContext,
): { input: string; questions: Record<string, DecisionQuestion> } | null {
  const trimmed = text.trim().slice(0, OPENING_READ_MAX_CHARS);
  if (!trimmed) return null;
  const config = resolvePromptsConfig(prompts);
  const vars = { text: trimmed, entry: entryText(entry) };
  const parts = renderPromptBlocks(config, "guideReadOpening/decision", "system", { vars });
  const input = renderPromptBlocks(config, "guideReadOpening/decision", "user", { vars }).text ?? trimmed;
  if (!parts.question || OPENING_KINDS.some((kind) => !parts[kind])) return null;
  const options: Record<string, string> = {};
  for (const kind of OPENING_KINDS) options[kind] = parts[kind]!;
  return { input, questions: { [OPENING_DECISION_KEY]: { type: "choice", instructions: parts.question, options } } };
}

/** The decision model's answer as a reading. Throws on an answer of another shape (counted as an error). */
export function readOpeningDecision(answers: Record<string, DecisionAnswer>): OpeningReading {
  const answer = choiceAnswer(answers, OPENING_DECISION_KEY);
  if (!answer) throw new Error(`No choice answer under "${OPENING_DECISION_KEY}".`);
  const kind = (OPENING_KINDS as readonly string[]).includes(answer.choice) ? (answer.choice as OpeningReading["kind"]) : null;
  if (!kind) throw new Error(`Unknown answer "${answer.choice}".`);
  return { kind, confidence: answer.confidence };
}

export interface DecideOpeningTextInput
  extends Pick<DecideWithFallbackInput<OpeningReading>, "resolution" | "credentials" | "scope" | "signal"> {
  text: string;
  entry: GuideEntry | null;
  prompts?: PromptContext;
  /** The LLM reading ({@link readOpeningText} on the text binding). */
  fallback: () => Promise<OpeningReading>;
}

/**
 * Story or idea: the decision model first, the LLM whenever it is off, fails,
 * or is less sure than the configured threshold. Either way the result is only
 * a reading; `decideOpeningText` on the client still routes it.
 */
export async function decideOpeningKind(input: DecideOpeningTextInput): Promise<DecisionRun<OpeningReading>> {
  const question = openingDecisionQuestion(input.text, input.entry, input.prompts);
  const resolution =
    question || input.resolution.kind === "none"
      ? input.resolution
      : // A template without its question or an answer can't be asked: treat the decision model as unset.
        { kind: "none" as const, reason: "unset" as const, params: input.resolution.params, fallback: input.resolution.fallback };
  return decideWithFallback({
    resolution,
    credentials: input.credentials,
    input: question?.input ?? input.text,
    questions: question?.questions ?? {},
    read: (answers) => {
      const reading = readOpeningDecision(answers);
      return { value: reading, confidence: reading.confidence };
    },
    fallback: input.fallback,
    scope: input.scope,
    signal: input.signal,
  });
}
