/**
 * How long a generated story should be, inside its age group's word range.
 *
 * A model told "between min and max words, a hard requirement" plays safe and
 * lands at the bottom of the range, so every book came out as short as the age
 * group allows. One number to aim for works better: models land close to a
 * single target (usually a little under it).
 *
 * The range is wide on purpose (freedom), the target is what a strong book of
 * that age usually runs to. Each age group sets its own target; two things move
 * it inside the range:
 *
 * - the reading mode: a child reading alone gets a shorter book than one read
 *   aloud to them, because decoding, not the story, is the limit;
 * - the parent's length choice ("shorter" / "longer", the `length` story detail).
 *
 * A draft well under its target is thin: it gets one repair pass that asks for
 * more story (a scene, a repeated line, dialogue), never padding. Only a draft
 * past the top of the range is cut. Everything in between is left alone.
 */
import type { StoryStructureRules } from "../config/storyCraftCatalog";

/** Where the target sits in the range when an age group sets none. */
export const DEFAULT_TARGET_SHARE = 0.6;
/** Below this share of the range a draft is thin enough to ask for more. */
export const THIN_SHARE = 0.2;
/** Below this share of its own target a draft is thin, whatever the range. */
export const THIN_TARGET_SHARE = 0.7;

/**
 * The target for each reading mode, as a share of the age group's target.
 * Read aloud is the book the target describes; reading alone is shorter.
 */
export const READING_MODE_LENGTH_SHARE: Readonly<Record<string, number>> = Object.freeze({
  "read-aloud": 1,
  "with-help": 0.85,
  independent: 0.7,
});

/** "Shorter": this share of the target. */
export const SHORT_LENGTH_SHARE = 0.65;
/** "Longer": this far from the target towards the top of the range. */
export const LONG_LENGTH_SHARE = 0.5;

export type StoryLengthChoice = "short" | "long";

export interface StoryLengthOptions {
  /** The book's reading mode, when its age group asks for one. */
  readingModeId?: string | null;
  /** The parent's choice; absent means the age group's own target. */
  length?: string | null;
}

type LengthRules = Pick<StoryStructureRules, "minWords" | "maxWords" | "targetWords">;

function at(rules: LengthRules, share: number): number {
  return Math.round(rules.minWords + share * Math.max(0, rules.maxWords - rules.minWords));
}

function clamp(rules: LengthRules, words: number): number {
  return Math.min(rules.maxWords, Math.max(rules.minWords, Math.round(words)));
}

/** The parent's length choice from a brief's `length` detail, if it is one we know. */
export function lengthChoiceOf(details: { length?: { ids?: string[] } } | null | undefined): StoryLengthChoice | null {
  const id = details?.length?.ids?.[0];
  return id === "short" || id === "long" ? id : null;
}

/**
 * The word count to aim for: the age group's own target (or 60% of the way
 * through its range), moved by the reading mode and the parent's choice;
 * always inside the range.
 */
export function storyTargetWords(rules: LengthRules, options: StoryLengthOptions = {}): number {
  let target = rules.targetWords && rules.targetWords > 0 ? rules.targetWords : at(rules, DEFAULT_TARGET_SHARE);
  const modeShare = options.readingModeId ? READING_MODE_LENGTH_SHARE[options.readingModeId] : undefined;
  if (modeShare) target *= modeShare;
  if (options.length === "short") target *= SHORT_LENGTH_SHARE;
  else if (options.length === "long") target += LONG_LENGTH_SHARE * Math.max(0, rules.maxWords - target);
  return clamp(rules, target);
}

/** The rules with `targetWords` set to the book's own target, so every later check reads one number. */
export function withStoryTarget<T extends LengthRules>(rules: T, options: StoryLengthOptions = {}): T {
  return { ...rules, targetWords: storyTargetWords(rules, options) };
}

/** Fewer words than this and the draft is too thin for its age group. */
export function thinStoryFloor(rules: LengthRules): number {
  const target = storyTargetWords(rules);
  return Math.max(rules.minWords, Math.min(at(rules, THIN_SHARE), Math.round(target * THIN_TARGET_SHARE)));
}
