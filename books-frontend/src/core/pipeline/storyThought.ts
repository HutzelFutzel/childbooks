/**
 * The writer's thinking line in the reader's language.
 *
 * The line comes from the model's own summary of its thinking, which it
 * writes in English ({@link thoughtHeadline}). A reader in another language
 * gets each new line translated by a lite model; a line that fails, comes back
 * empty or too long is simply not shown. Never blocks the writing.
 */
import { z } from "zod";
import { getTextProvider } from "../providers";
import type { ProviderCredentials } from "../providers/types";
import type { ProviderId } from "../config/options";
import type { PromptContext } from "../prompts/context";
import { buildStoryThoughtPrompt } from "../prompts/story";
import { THOUGHT_HEADLINE_MAX } from "./storyPace";

const thoughtSchema = z.object({ line: z.string() });

/** Whether a reader in this interface language reads the writer's line as it is written. */
export function thoughtNeedsTranslation(uiLocale: string | null | undefined): boolean {
  return !(uiLocale ?? "en").toLowerCase().startsWith("en");
}

/** The language's English name, for the prompt ("de" → "German"). */
export function thoughtLanguageName(uiLocale: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(uiLocale.slice(0, 2).toLowerCase()) ?? uiLocale;
  } catch {
    return uiLocale;
  }
}

/** A translated line made safe to show: one line, no quotes or end punctuation, not too long. Null when nothing is left. */
export function cleanThoughtLine(raw: string): string | null {
  const line = raw
    .split("\n")[0]!
    .replace(/[*_`#>]/g, "")
    .replace(/^["'“”„«»]+|["'“”„«»]+$/g, "")
    .replace(/\s+/g, " ")
    .replace(/[.:;,…]+$/, "")
    .trim();
  if (line.length < 3 || line.length > THOUGHT_HEADLINE_MAX + 20) return null;
  return line;
}

export interface TranslateThoughtInput {
  line: string;
  uiLocale: string;
  provider: ProviderId;
  model: string;
  creds: ProviderCredentials;
  signal?: AbortSignal;
  prompts?: PromptContext;
}

export async function translateThought(input: TranslateThoughtInput): Promise<string | null> {
  const { line, uiLocale, provider, model, creds, signal, prompts } = input;
  const { system, user } = buildStoryThoughtPrompt(line, thoughtLanguageName(uiLocale), prompts);
  const result = await getTextProvider(provider).generateStructured<z.infer<typeof thoughtSchema>>(creds, {
    model,
    schema: thoughtSchema,
    schemaName: "story_thought",
    temperature: 0,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    signal,
  });
  return cleanThoughtLine(result.line ?? "");
}
