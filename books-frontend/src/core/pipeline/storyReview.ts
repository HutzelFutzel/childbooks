/**
 * The review of a freshly written draft, before the family sees it.
 *
 * The age band is the guardrail every creative step answers to, and the draft
 * prompt alone cannot guarantee it: a writer pushed for richer words can reach
 * past the age, and a parent's leave-out or house rule can slip. So a second
 * model reads the draft as an editor would, against the band's evaluation
 * overlay and rubric, its never-include list and everything the parent asked
 * for, and fixes only what breaks them, line by line.
 *
 * Fixes are exact replacements (the same contract as the author's own story
 * edits), so the story the parent just watched being written stays that story:
 * a handful of lines change, never the whole draft. A review that would touch
 * too much of the story is ignored, because that is a rewrite, not a fix.
 */
import { z } from "zod";
import { getTextProvider } from "../providers";
import type { ProviderCredentials } from "../providers/types";
import type { ProviderId } from "../config/options";
import type { BookConfig, StoryBrief } from "../types";
import type { PromptContext } from "../prompts/context";
import { buildStoryReviewPrompt } from "../prompts/story";
import { applyStoryRevision, assessStoryRevision } from "../story/revision";
import { withRetry } from "./retry";

const reviewSchema = z.object({
  problems: z.array(z.string()).default([]),
  changes: z
    .array(
      z.object({
        before: z.string(),
        after: z.string(),
        reason: z.string().optional().default("Review fix"),
      }),
    )
    .default([]),
});

/** A review that replaces more than this share of the story is a rewrite, and is not applied. */
export const REVIEW_MAX_CHANGED_SHARE = 0.35;

export interface StoryReviewResult {
  /** The story with every fix that landed; the input when nothing changed. */
  story: string;
  /** The rules the reviewer found broken, in its words. */
  problems: string[];
  /** How many replacements were applied. */
  applied: number;
  /** Why the fixes were not applied, when they were not. */
  skipped?: "tooMuch" | "noMatch";
  /** The fixes that landed, so they can be laid onto a story other steps changed too. */
  changes?: { before: string; after: string; reason: string }[];
}

export interface ReviewStoryDraftInput {
  story: string;
  brief: StoryBrief;
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "contentLocale">;
  provider: ProviderId;
  model: string;
  creds: ProviderCredentials;
  signal?: AbortSignal;
  prompts?: PromptContext;
}

export async function reviewStoryDraft(input: ReviewStoryDraftInput): Promise<StoryReviewResult> {
  const { story, brief, config, provider, model, creds, signal, prompts } = input;
  const { system, user } = buildStoryReviewPrompt(config, brief, story, prompts);
  const result = await withRetry(
    () =>
      getTextProvider(provider).generateStructured<z.infer<typeof reviewSchema>>(creds, {
        model,
        schema: reviewSchema,
        schemaName: "story_review",
        temperature: 0.2,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        signal,
      }),
    { retries: 1, signal },
  );
  const problems = result.problems.map((p) => p.trim()).filter(Boolean).slice(0, 8);
  if (result.changes.length === 0) return { story, problems, applied: 0 };

  const assessed = assessStoryRevision(story, { summary: "Review fixes", changes: result.changes });
  if (assessed.changes.length === 0) return { story, problems, applied: 0, skipped: "noMatch" };
  const replaced = assessed.changes.reduce((sum, change) => sum + change.before.length, 0);
  if (replaced > story.length * REVIEW_MAX_CHANGED_SHARE) return { story, problems, applied: 0, skipped: "tooMuch" };

  const decisions = Object.fromEntries(assessed.changes.map((change) => [change.id, "accepted" as const]));
  const fixed = applyStoryRevision(story, { summary: assessed.summary, changes: assessed.changes }, decisions);
  return {
    story: fixed.trim(),
    problems,
    applied: assessed.changes.length,
    changes: assessed.changes.map((change) => ({ before: change.before, after: change.after, reason: change.reason ?? "Review fix" })),
  };
}
