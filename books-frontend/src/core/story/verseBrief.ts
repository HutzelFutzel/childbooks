import type { StoryBrief } from "../types";

/** Device ids that set a story in verse, across every band's catalog. */
const VERSE_DEVICE_IDS = new Set(["rhyme", "rhythmic-rhyme", "controlled-rhyme", "lullaby-rhythm"]);
const VERSE_WORDS = /\b(rhym\w*|verse|poem|reim\w*|vers|gedicht)\b/iu;

/**
 * The brief asks for a story in verse: a rhyme device, or rhyme in the parent's
 * own words for how it is told. Kept apart from the prompts so the studio can
 * ask it without loading them.
 */
export function wantsVerse(brief: StoryBrief | null | undefined): boolean {
  if (!brief) return false;
  const ids = brief.deviceIds && brief.deviceIds.length > 0 ? brief.deviceIds : brief.deviceId ? [brief.deviceId] : [];
  return ids.some((id) => VERSE_DEVICE_IDS.has(id)) || VERSE_WORDS.test(brief.customDevice ?? "");
}
