/**
 * How long a generated story should be, inside its age group's word range.
 *
 * A model told "between min and max words, a hard requirement" plays safe and
 * lands at the bottom of the range, so every book came out as short as the age
 * group allows. One number to aim for works better: models land close to a
 * single target (usually a little under it), so the target sits past the middle
 * of the range and the stories end up in the middle.
 *
 * A draft in the bottom fifth of the range is thin: it gets one repair pass
 * that asks for more story (a scene, a repeated line, dialogue), never padding.
 */
import type { StoryStructureRules } from "../config/storyCraftCatalog";

/** Where the target sits in the range when an age group sets none. */
export const DEFAULT_TARGET_SHARE = 0.6;
/** Below this share of the range a draft is thin enough to ask for more. */
export const THIN_SHARE = 0.2;

type LengthRules = Pick<StoryStructureRules, "minWords" | "maxWords" | "targetWords">;

function at(rules: LengthRules, share: number): number {
  return Math.round(rules.minWords + share * Math.max(0, rules.maxWords - rules.minWords));
}

/** The word count to aim for: the age group's own target, or 60% of the way through its range; always inside it. */
export function storyTargetWords(rules: LengthRules): number {
  const own = rules.targetWords && rules.targetWords > 0 ? rules.targetWords : at(rules, DEFAULT_TARGET_SHARE);
  return Math.min(rules.maxWords, Math.max(rules.minWords, Math.round(own)));
}

/** Fewer words than this and the draft is too thin for its age group. */
export function thinStoryFloor(rules: LengthRules): number {
  return Math.min(at(rules, THIN_SHARE), storyTargetWords(rules));
}
