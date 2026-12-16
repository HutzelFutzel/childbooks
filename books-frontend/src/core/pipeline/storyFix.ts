/**
 * The targeted repair of a fresh draft that missed a hard rule.
 *
 * Code finds the misses (`storyValidate.inspectDraft`: a name left out, the
 * parent's rules, the length, sentences too long for the age). Writing the
 * whole draft again costs as long as the first one, minutes for a rhyming
 * book, and throws away a story that is mostly right. So a fast model fixes
 * only those lines, as exact replacements, and code keeps the fix only when
 * the draft's checks come out strictly better (and, in verse, the rhymes and
 * the beat are no worse).
 *
 * The whole draft is written again only when this cannot help: no model for
 * it, or a miss that remains and is worth the wait ({@link needsRewrite}).
 */
import { z } from "zod";
import { getTextProvider } from "../providers";
import type { ProviderCredentials } from "../providers/types";
import type { ProviderId } from "../config/options";
import type { BookConfig, StoryBrief } from "../types";
import type { PromptContext } from "../prompts/context";
import { buildStoryFixPrompt } from "../prompts/story";
import { applyExactFixes } from "./storyCritique";
import type { DraftIssues } from "./storyValidate";
import { withRetry } from "./retry";

const fixSchema = z.object({
  changes: z
    .array(
      z.object({
        before: z.string(),
        after: z.string(),
        reason: z.string().optional().default("Repair"),
      }),
    )
    .default([]),
});

/**
 * A repair that replaces more than this share of the story is a rewrite, and
 * is not applied. Generous, because growing a thin story means replacing a
 * passage with a longer one.
 */
export const FIX_MAX_CHANGED_SHARE = 0.5;

export interface FixStoryDraftInput {
  story: string;
  brief: StoryBrief;
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "contentLocale">;
  /** What the draft missed, in the words code wrote for the writer. */
  problems: string;
  provider: ProviderId;
  model: string;
  creds: ProviderCredentials;
  signal?: AbortSignal;
  prompts?: PromptContext;
}

/** The story with the repair's replacements, or as it was when they do not match or would change too much. */
export async function fixStoryDraft(input: FixStoryDraftInput): Promise<{ story: string; applied: number }> {
  const { story, brief, config, problems, provider, model, creds, signal, prompts } = input;
  const { system, user } = buildStoryFixPrompt(config, brief, story, problems, prompts);
  const result = await withRetry(
    () =>
      getTextProvider(provider).generateStructured<z.infer<typeof fixSchema>>(creds, {
        model,
        schema: fixSchema,
        schemaName: "story_fix",
        temperature: 0.3,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        signal,
      }),
    { retries: 1, signal },
  );
  const changes = result.changes
    .filter((change) => change.before.trim() && change.after.trim() && change.before !== change.after)
    .map((change) => ({ before: change.before, after: change.after, reason: change.reason?.trim() || "Repair" }));
  return applyExactFixes(story, changes, FIX_MAX_CHANGED_SHARE);
}

/**
 * Whether a draft that still misses after the targeted repair is worth
 * writing whole once more. A missing hero always is: a personal book without
 * the child in it is worthless. For prose (about a minute) any miss is; for
 * verse (several minutes) the rest is kept as the better of the two.
 */
export function needsRewrite(issues: DraftIssues, verse: boolean): boolean {
  if (!issues.repairInstruction) return false;
  if (issues.missingNames.length > 0) return true;
  return !verse;
}
