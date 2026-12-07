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
import { renderTextPrompt } from "../prompts/render";
import { getTextProvider } from "../providers";
import type { ProviderCredentials } from "../providers/types";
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
