/**
 * The line edit: where an average draft becomes a book a family rereads.
 *
 * A first draft gets the plot right and leaves its weakest lines flat: a
 * general noun where a specific one sings, an adverb propping up a weak verb,
 * a feeling named instead of shown, a sentence that trips when read aloud. An
 * editor marks those lines and rewrites them, nothing else. This step does the
 * same: a model returns at most a handful of exact line replacements (the
 * author's own revision contract), and code keeps each one only if it leaves
 * the story no worse by every check we can run: the band's sentence ceiling
 * and names, the parent's word rules, the stock-phrase list and a stated
 * moral. A change that fails is dropped on its own; the others still land.
 *
 * It runs alongside the review, on the same draft, so the parent waits for
 * one extra call, not two. Review fixes are applied first; a line edit whose
 * line the review already changed no longer matches and is dropped.
 */
import type { CommonWords } from "../story/wordLevel";
import { z } from "zod";
import { getTextProvider } from "../providers";
import type { ProviderCredentials } from "../providers/types";
import type { ProviderId } from "../config/options";
import type { StoryStructureRules } from "../config/storyCraftCatalog";
import type { BookConfig, StoryBrief } from "../types";
import type { PromptContext } from "../prompts/context";
import { buildStoryLineEditPrompt, LINE_EDIT_MAX_CHANGES } from "../prompts/story";
import { applyStoryRevision, assessStoryRevision } from "../story/revision";
import { lintWordCraft } from "../story/wordCraft";
import { inspectDraft, issueScore } from "./storyValidate";
import { withRetry } from "./retry";

const lineEditSchema = z.object({
  changes: z
    .array(
      z.object({
        before: z.string(),
        after: z.string(),
        reason: z.string().optional().default("Line edit"),
      }),
    )
    .default([]),
});

export type LineEditChange = z.infer<typeof lineEditSchema>["changes"][number];

export { LINE_EDIT_MAX_CHANGES };
/** All the edits together may touch at most this share of the story. */
export const LINE_EDIT_MAX_SHARE = 0.4;
/** A rewritten line may grow by at most this factor (plus a few words), so edits do not pad. */
const LINE_EDIT_MAX_GROWTH = 1.5;

export interface LineEditResult {
  story: string;
  /** Changes the model proposed. */
  proposed: number;
  /** Changes kept. */
  applied: number;
  /** Why the others were dropped, one entry per dropped change. */
  dropped: string[];
  /** The kept changes, before → after, for logs and the evaluation. */
  kept: { before: string; after: string; reason: string }[];
}

export interface LineEditStoryInput {
  story: string;
  brief: StoryBrief;
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "contentLocale">;
  provider: ProviderId;
  model: string;
  creds: ProviderCredentials;
  signal?: AbortSignal;
  prompts?: PromptContext;
  /** The language's common words: rare words past the age band's budget are flagged to the editor. */
  commonWords?: CommonWords | null;
}

/** Ask the line editor for its changes. Nothing is applied here. */
export async function proposeLineEdits(input: LineEditStoryInput): Promise<LineEditChange[]> {
  const { story, brief, config, provider, model, creds, signal, prompts, commonWords } = input;
  const { system, user } = buildStoryLineEditPrompt(config, brief, story, prompts, { commonWords });
  const result = await withRetry(
    () =>
      getTextProvider(provider).generateStructured<z.infer<typeof lineEditSchema>>(creds, {
        model,
        schema: lineEditSchema,
        schemaName: "story_line_edit",
        temperature: 0.7,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        signal,
      }),
    { retries: 1, signal },
  );
  return result.changes
    .filter((c) => c.before.trim() && c.after.trim() && c.before.trim() !== c.after.trim())
    .slice(0, LINE_EDIT_MAX_CHANGES);
}

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

/**
 * Apply the proposed changes one at a time, each only if the story is no worse
 * after it. Deterministic and offline, so the invariants can hold it.
 */
export function applyLineEdits(
  story: string,
  changes: readonly LineEditChange[],
  ctx: {
    brief: StoryBrief;
    structure: StoryStructureRules;
    locale?: string | null;
    /** For verse: how badly the rhymes and beats fail (`story/verse.ts`); a change that makes it worse is dropped. */
    verseFault?: (story: string) => number;
  },
): LineEditResult {
  const dropped: string[] = [];
  const kept: LineEditResult["kept"] = [];
  const assessed = assessStoryRevision(story, { summary: "Line edit", changes: [...changes] });
  const unmatched = changes.length - assessed.changes.length;
  for (let i = 0; i < unmatched; i += 1) dropped.push("line not found");
  const share = assessed.changes.reduce((sum, c) => sum + c.before.length, 0);
  if (share > story.length * LINE_EDIT_MAX_SHARE) {
    return { story, proposed: changes.length, applied: 0, dropped: ["too much of the story"], kept: [] };
  }

  const score = (text: string) => {
    const issues = inspectDraft(text, ctx.brief, ctx.structure, ctx.locale ?? undefined);
    const lint = lintWordCraft(text, ctx.locale);
    // Length is judged by the range, not word by word: a tighter line is the
    // point of a line edit, so only falling out of the range counts.
    const total = words(text);
    const outside = total < ctx.structure.minWords || total > ctx.structure.maxWords ? 1 : 0;
    return {
      issues: issueScore(issues) - issues.wordMiss + outside * 500,
      stock: lint.stockCount,
      moral: lint.moralEnding,
      verse: ctx.verseFault ? ctx.verseFault(text) : 0,
    };
  };
  let current = story;
  let now = score(current);
  for (const change of assessed.changes) {
    if (words(change.after) > words(change.before) * LINE_EDIT_MAX_GROWTH + 3) {
      dropped.push("grew the line");
      continue;
    }
    // Re-match on the story as edited so far: an earlier change may have touched this line.
    const step = assessStoryRevision(current, { summary: "Line edit", changes: [change] });
    const one = step.changes[0];
    if (!one) {
      dropped.push("line already changed");
      continue;
    }
    const next = applyStoryRevision(current, { summary: step.summary, changes: [one] }, { [one.id]: "accepted" }).trim();
    const after = score(next);
    if (after.issues > now.issues) dropped.push("broke the age group's or the parent's rules");
    else if (after.stock > now.stock) dropped.push("added a stock phrase");
    else if (after.moral && !now.moral) dropped.push("spelled out a moral");
    else if (after.verse > now.verse) dropped.push("broke a rhyme or the beat");
    else {
      current = next;
      now = after;
      kept.push({ before: one.before, after: one.after, reason: one.reason });
      continue;
    }
  }
  return { story: current, proposed: changes.length, applied: kept.length, dropped, kept };
}
