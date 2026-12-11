/**
 * The editor's critique of a freshly written draft.
 *
 * The review fixes rule breaks and the line edit fixes words; neither can fix a
 * story whose hero is rescued by luck, whose turn never comes or whose last
 * page is a lesson. The critique reads the draft for the story itself (the
 * idea, the turn, the hero's part in it, the ending, the page turns and the age
 * fit) against everything the writer was asked for, the premise included, and
 * says keep or revise.
 *
 * Only a "revise" with notes costs the parent more time: the writer then
 * writes the draft once more with the notes (`storyDraft.ts`), and code keeps
 * the new draft only if it breaks no rule the first one kept. With "keep", the
 * editor carries out the notes it can fix in a few lines itself, in the same
 * call, as exact replacements that are kept on the same terms.
 */
import { z } from "zod";
import { getTextProvider } from "../providers";
import type { ProviderCredentials } from "../providers/types";
import type { ProviderId } from "../config/options";
import type { BookConfig, StoryBrief } from "../types";
import type { PromptContext } from "../prompts/context";
import { buildStoryCritiquePrompt, CRITIQUE_MAX_NOTES } from "../prompts/story";
import { applyStoryRevision, assessStoryRevision } from "../story/revision";
import { withRetry } from "./retry";

export const CRITIQUE_DIMENSIONS = ["idea", "turn", "agency", "ending", "pageTurns", "ageFit"] as const;
export type CritiqueDimension = (typeof CRITIQUE_DIMENSIONS)[number];

/** The dimensions a low score on which means the story itself falls flat. */
const STORY_DIMENSIONS: readonly CritiqueDimension[] = ["idea", "turn", "agency", "ending"];
/** A score at or below this on a story dimension asks for a revision whatever the verdict says. */
export const CRITIQUE_REVISE_AT = 2;

const critiqueSchema = z.object({
  scores: z.object({
    idea: z.number(),
    turn: z.number(),
    agency: z.number(),
    ending: z.number(),
    pageTurns: z.number(),
    ageFit: z.number(),
  }),
  notes: z.array(z.object({ problem: z.string(), where: z.string(), fix: z.string() })),
  verdict: z.enum(["keep", "revise"]),
  changes: z.array(z.object({ before: z.string(), after: z.string(), note: z.string() })),
});

/** What a model may send back: anything, checked field by field in {@link cleanCritique}. */
type RawCritique = {
  scores?: Partial<Record<string, unknown>>;
  notes?: readonly { problem?: unknown; where?: unknown; fix?: unknown }[];
  verdict?: unknown;
  changes?: readonly { before?: unknown; after?: unknown; note?: unknown }[];
};

export interface CritiqueNote {
  problem: string;
  where: string;
  fix: string;
}

export interface StoryCritique {
  scores: Record<CritiqueDimension, number>;
  notes: CritiqueNote[];
  verdict: "keep" | "revise";
  /** The notes the editor carried out itself, as exact replacements (only with "keep"). */
  changes: { before: string; after: string; reason: string }[];
}

/** Fixes that would replace more than this share of the story are a rewrite, and are not applied. */
export const CRITIQUE_MAX_CHANGED_SHARE = 0.3;

export interface CritiqueStoryDraftInput {
  story: string;
  brief: StoryBrief;
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "contentLocale">;
  provider: ProviderId;
  model: string;
  creds: ProviderCredentials;
  signal?: AbortSignal;
  prompts?: PromptContext;
  /**
   * The draft cannot be rewritten whole (a rhyming book: a second draft costs
   * the parent minutes more): the editor carries out every note it can as exact
   * replacements, whatever it would otherwise have decided.
   */
  patchOnly?: boolean;
}

/** In a patch-only critique a fix may reach further (a whole stanza), but is still not a rewrite. */
export const CRITIQUE_PATCH_ONLY_MAX_CHANGED_SHARE = 0.45;

/** The model's answer made safe: scores clamped to 1–5 (3 when missing), at most a few notes with a problem and a fix. */
export function cleanCritique(raw: RawCritique | null | undefined, options: { patchOnly?: boolean } = {}): StoryCritique {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const scores = Object.fromEntries(
    CRITIQUE_DIMENSIONS.map((id) => {
      const value = Number(raw?.scores?.[id]);
      return [id, Number.isFinite(value) && value > 0 ? Math.min(5, Math.max(1, Math.round(value))) : 3];
    }),
  ) as Record<CritiqueDimension, number>;
  const notes = (Array.isArray(raw?.notes) ? raw.notes : [])
    .map((note) => ({ problem: text(note?.problem), where: text(note?.where), fix: text(note?.fix) }))
    .filter((note) => note.problem && note.fix)
    .slice(0, CRITIQUE_MAX_NOTES);
  // Patch-only: there is no second draft to ask for, so the fixes are the answer.
  const verdict = raw?.verdict === "revise" && !options.patchOnly ? "revise" : "keep";
  const changes =
    verdict === "revise"
      ? []
      : (Array.isArray(raw?.changes) ? raw.changes : [])
          .map((change) => ({
            before: typeof change?.before === "string" ? change.before : "",
            after: typeof change?.after === "string" ? change.after : "",
            reason: text(change?.note) || "Editor's note",
          }))
          .filter((change) => change.before.trim() && change.after.trim() && change.before !== change.after)
          .slice(0, CRITIQUE_MAX_NOTES * 2);
  return { scores, notes, verdict, changes };
}

/** Whether the draft is written once more: the editor asked for it, or scored the story itself too low, and said what to change. */
export function critiqueAsksRevision(critique: StoryCritique): boolean {
  if (critique.notes.length === 0) return false;
  if (critique.verdict === "revise") return true;
  return STORY_DIMENSIONS.some((id) => critique.scores[id] <= CRITIQUE_REVISE_AT);
}

/** The notes as the writer reads them: numbered, each with where it is and the fix. */
export function editorNotesText(critique: StoryCritique): string {
  return critique.notes
    .map((note, i) => `${i + 1}. ${note.problem}${note.where ? ` (where: ${note.where})` : ""} Fix: ${note.fix}`)
    .join("\n");
}

/**
 * Exact replacements laid onto a story: only those whose `before` still occurs
 * exactly once, and none at all when together they would change more than
 * `maxShare` of it. The caller still checks the result against the draft's
 * rules before keeping it.
 */
export function applyExactFixes(
  story: string,
  changes: readonly { before: string; after: string; reason?: string }[],
  maxShare: number,
): { story: string; applied: number } {
  if (changes.length === 0) return { story, applied: 0 };
  const assessed = assessStoryRevision(story, {
    summary: "Fixes",
    changes: changes.map((change) => ({ before: change.before, after: change.after, reason: change.reason ?? "Fix" })),
  });
  if (assessed.changes.length === 0) return { story, applied: 0 };
  const replaced = assessed.changes.reduce((sum, change) => sum + change.before.length, 0);
  if (replaced > story.length * maxShare) return { story, applied: 0 };
  const decisions = Object.fromEntries(assessed.changes.map((change) => [change.id, "accepted" as const]));
  const fixed = applyStoryRevision(story, { summary: assessed.summary, changes: assessed.changes }, decisions);
  return { story: fixed.trim(), applied: assessed.changes.length };
}

/** The story with the editor's own fixes, or as it was when they do not match, overlap or would change too much of it. */
export function applyCritiqueChanges(
  story: string,
  critique: StoryCritique,
  options: { patchOnly?: boolean } = {},
): { story: string; applied: number } {
  return applyExactFixes(story, critique.changes, options.patchOnly ? CRITIQUE_PATCH_ONLY_MAX_CHANGED_SHARE : CRITIQUE_MAX_CHANGED_SHARE);
}

export async function critiqueStoryDraft(input: CritiqueStoryDraftInput): Promise<StoryCritique> {
  const { story, brief, config, provider, model, creds, signal, prompts, patchOnly } = input;
  const { system, user } = buildStoryCritiquePrompt(config, brief, story, prompts, { patchOnly });
  const result = await withRetry(
    () =>
      getTextProvider(provider).generateStructured<RawCritique>(creds, {
        model,
        schema: critiqueSchema,
        schemaName: "story_critique",
        temperature: 0.3,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        signal,
      }),
    { retries: 1, signal },
  );
  return cleanCritique(result, { patchOnly });
}
