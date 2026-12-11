/**
 * The verse editor: for a rhyming draft, code finds the pairs of lines that
 * should rhyme and do not, rhyme a word with itself, limp next to each other
 * or lean on a worn rhyme (`story/verse.ts`); a model rewrites only those
 * pairs; and code keeps a rewrite only if the verse check comes out better
 * and the draft's other rules hold. A rhyming draft that passes the check
 * costs nothing: no call is made.
 */
import { z } from "zod";
import { getTextProvider } from "../providers";
import type { ProviderCredentials } from "../providers/types";
import type { ProviderId } from "../config/options";
import type { BookConfig, StoryBrief } from "../types";
import type { PromptContext } from "../prompts/context";
import { buildStoryVersePrompt } from "../prompts/story";
import { checkVerse, verseFaultScore, type Pronouncer, type VerseCheck, type VerseProblem } from "../story/verse";
import { applyStoryRevision, assessStoryRevision } from "../story/revision";
import { withRetry } from "./retry";

/** Most pairs one verse edit takes on: the worst first. */
export const VERSE_MAX_PAIRS = 8;
/** Worn rhymes are a matter of taste: only a couple per book are offered for a fresh one. */
const VERSE_MAX_WORN = 2;

const verseSchema = z.object({
  changes: z.array(z.object({ before: z.string(), after: z.string(), reason: z.string() })),
});

export interface VerseFix {
  before: string;
  after: string;
  reason: string;
}

export interface VerseTarget {
  lines: [number, number];
  problems: VerseProblem[];
}

/** The pairs worth a second look, worst first: missing and self rhymes, then uneven lines, then a few worn rhymes. */
export function verseTargets(check: VerseCheck): VerseTarget[] {
  const byPair = new Map<string, VerseTarget>();
  for (const problem of check.problems) {
    const [a, b] = problem.lines as [number, number];
    const key = `${a}:${b}`;
    const target = byPair.get(key) ?? { lines: [a, b] as [number, number], problems: [] };
    target.problems.push(problem);
    byPair.set(key, target);
  }
  const rank = (target: VerseTarget) =>
    target.problems.some((p) => p.kind === "noRhyme" || p.kind === "sameWord") ? 0 : target.problems.some((p) => p.kind === "uneven") ? 1 : 2;
  const sorted = [...byPair.values()].sort((x, y) => rank(x) - rank(y) || x.lines[0] - y.lines[0]);
  let worn = 0;
  return sorted
    .filter((target) => {
      if (rank(target) < 2) return true;
      worn += 1;
      return worn <= VERSE_MAX_WORN;
    })
    .slice(0, VERSE_MAX_PAIRS);
}

/** The flagged pairs as the verse editor reads them. */
export function flaggedText(check: VerseCheck, targets: readonly VerseTarget[]): string {
  return targets
    .map((target) => {
      const [a, b] = target.lines;
      const text = `${check.lines[a]!.text}\n${check.lines[b]!.text}`;
      return `Lines ${a + 1}–${b + 1}:\n${text}\n(${target.problems.map((p) => p.detail).join("; ")})`;
    })
    .join("\n\n");
}

export interface ProposeVerseFixesInput {
  story: string;
  brief: StoryBrief;
  config: Pick<BookConfig, "ageRangeId" | "readingModeId" | "contentLocale">;
  provider: ProviderId;
  model: string;
  creds: ProviderCredentials;
  pronounce?: Pronouncer | null;
  signal?: AbortSignal;
  prompts?: PromptContext;
}

/** Proposed rewrites for the flagged pairs; null when the draft is not verse or nothing is flagged (no call made). */
export async function proposeVerseFixes(input: ProposeVerseFixesInput): Promise<{ check: VerseCheck; fixes: VerseFix[] } | null> {
  const { story, brief, config, provider, model, creds, pronounce, signal, prompts } = input;
  const check = checkVerse(story, { locale: config.contentLocale ?? "en-US", pronounce });
  if (!check.verse) return null;
  const targets = verseTargets(check);
  if (targets.length === 0) return { check, fixes: [] };
  const { system, user } = buildStoryVersePrompt(config, brief, story, flaggedText(check, targets), prompts);
  const result = await withRetry(
    () =>
      getTextProvider(provider).generateStructured<z.infer<typeof verseSchema>>(creds, {
        model,
        schema: verseSchema,
        schemaName: "story_verse",
        temperature: 0.6,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        signal,
      }),
    { retries: 1, signal },
  );
  const fixes = result.changes
    .map((change) => ({ before: change.before.trim(), after: change.after.trim(), reason: change.reason.trim() || "Verse fix" }))
    .filter((change) => change.before && change.after && change.before !== change.after)
    .slice(0, VERSE_MAX_PAIRS);
  return { check, fixes };
}

export interface VerseFixResult {
  story: string;
  proposed: number;
  kept: VerseFix[];
  dropped: string[];
}

/**
 * Lay the verse fixes onto a story one by one: each must still match, keep
 * the number of lines, leave the verse check strictly better, and leave the
 * draft's other checks (`issues`) no worse.
 */
export function applyVerseFixes(
  story: string,
  fixes: readonly VerseFix[],
  ctx: { locale: string; pronounce?: Pronouncer | null; issues: (story: string) => number },
): VerseFixResult {
  const fault = (text: string) => verseFaultScore(checkVerse(text, { locale: ctx.locale, pronounce: ctx.pronounce }));
  const lineCount = (text: string) => text.split("\n").filter((line) => line.trim()).length;
  let current = story;
  let currentFault = fault(current);
  let currentIssues = ctx.issues(current);
  const kept: VerseFix[] = [];
  const dropped: string[] = [];
  for (const fix of fixes) {
    if (lineCount(fix.after) !== lineCount(fix.before)) {
      dropped.push("changed the number of lines");
      continue;
    }
    const step = assessStoryRevision(current, { summary: "Verse", changes: [{ before: fix.before, after: fix.after, reason: fix.reason }] });
    const one = step.changes[0];
    if (!one) {
      dropped.push("lines not found");
      continue;
    }
    const next = applyStoryRevision(current, { summary: step.summary, changes: [one] }, { [one.id]: "accepted" }).trim();
    const nextFault = fault(next);
    const nextIssues = ctx.issues(next);
    if (nextFault >= currentFault) dropped.push("verse no better");
    else if (nextIssues > currentIssues) dropped.push("broke the age group's or the parent's rules");
    else {
      current = next;
      currentFault = nextFault;
      currentIssues = nextIssues;
      kept.push(fix);
    }
  }
  return { story: current, proposed: fixes.length, kept, dropped };
}
