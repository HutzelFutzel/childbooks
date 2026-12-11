/**
 * Rare words in a story, against a list of the words common in its language.
 *
 * Code only flags: frequency cannot tell a word a child pictures at once
 * ("puddle", rare in adult text) from an adult one ("ominous"), so the line
 * editor judges each flagged word (`pipeline/storyLineEdit.ts`). The budget
 * says how many a story of this length and age may carry before the editor is
 * asked to look at all.
 *
 * The lists live in `functions/data/common-words/<language>.txt.gz` (see the
 * README there) and are loaded by `functions/src/commonWords.ts`.
 */
import { baseLanguage, languagePack } from "../languages";

/** The words common in one language, lowercased. */
export interface CommonWords {
  has(word: string): boolean;
}

export function commonWordSet(words: Iterable<string>): CommonWords {
  const set = new Set<string>();
  for (const word of words) {
    const w = word.trim();
    if (w) set.add(w);
  }
  return { has: (word) => set.has(word) };
}

/** Share of a story's words that may be rare before the editor looks, by age band; null: no budget. */
const RARE_SHARE: Record<string, number | null> = {
  "0-11m": 0.01,
  "12-23m": 0.01,
  "2y": 0.015,
  "3y": 0.02,
  "4-5": 0.025,
  "6-7": 0.035,
  "8-9": null,
  "10-12": null,
};

/** Rare words always allowed, whatever the length: a story may have its one special word. */
const RARE_FLOOR = 1;
/** Words shorter than this are never flagged (sound words, interjections, short forms). */
const MIN_LETTERS = 4;
/** A word used this often is chosen on purpose: a refrain, a sound, a name the story teaches. */
const REPEATED = 3;
/** Most words flagged to the editor at once. */
export const RARE_WORDS_MAX = 12;

const ELISION = /^(?:l|d|j|m|n|s|t|c|qu|jusqu|lorsqu|puisqu|quoiqu|un|dell|all|dall|nell|sull|coll)['’]/u;
const TOKEN = /[\p{L}][\p{L}\p{M}'’-]*/gu;

function lower(word: string, language: string): string {
  // The lists are case-folded, which spells ß as "ss".
  return word.toLocaleLowerCase(language === "tr" ? "tr" : language).replace(/’/g, "'").replace(/ß/g, "ss");
}

/** Languages that write compounds as one word ("Papierboot"): a compound of common words is common. */
const COMPOUNDING = new Set(["de", "nl"]);
/** Linking letters between the parts of a compound ("Hafen·s·tadt", "Schwan·en·hals"). */
const LINKS = ["", "s", "n", "en", "e", "es", "er"];
const MIN_PART = 3;

export interface RareWordsOptions {
  common: CommonWords;
  locale?: string | null;
  /** Names of the cast and anything else the parent named: never flagged. */
  names?: readonly string[];
}

export interface RareWordsResult {
  /** Distinct rare words, in the order they first appear, as written. */
  words: string[];
  /** Words in the story. */
  total: number;
}

/**
 * The words of a story missing from the common list, once each. Skips names,
 * short words, numbers, words repeated on purpose and (except in German, where
 * every noun is capitalized) capitalized words in mid-sentence, which are
 * nearly always names.
 */
export function rareWords(story: string, options: RareWordsOptions): RareWordsResult {
  const language = baseLanguage(options.locale ?? "en");
  const capsAreNames = language !== "de";
  const compounds = COMPOUNDING.has(language);
  const named = new Set<string>();
  for (const name of options.names ?? []) {
    for (const part of name.split(/\s+/)) if (part) named.add(lower(part, language));
  }
  const counts = new Map<string, number>();
  const firstSeen = new Map<string, string>();
  let total = 0;
  for (const match of story.matchAll(TOKEN)) {
    const raw = match[0].replace(/[-'’]+$/u, "");
    if (!raw) continue;
    total += 1;
    const before = story.slice(0, match.index).trimEnd();
    const sentenceStart = before === "" || /[.!?…:"“”«»—\n]$/u.test(before);
    const word = lower(raw, language);
    const key = language === "fr" || language === "it" ? word.replace(ELISION, "") : word;
    if (key.length < MIN_LETTERS) continue;
    if (named.has(key)) continue;
    // A sound word written out ("THUMP", "Scrrrp") is chosen on purpose.
    if ((raw.length > 1 && raw === raw.toLocaleUpperCase() && /\p{Lu}/u.test(raw)) || /(\p{L})\1\1/u.test(key)) continue;
    if (capsAreNames && !sentenceStart && /^\p{Lu}/u.test(raw)) {
      named.add(key);
      continue;
    }
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (!firstSeen.has(key)) firstSeen.set(key, raw);
  }
  const pack = languagePack(options.locale ?? "en");
  // Without its own pack a language has no forms of its own to look up.
  const baseForms = pack.fallback ? undefined : pack.words?.baseForms;
  const words: string[] = [];
  for (const [key, count] of counts) {
    if (count >= REPEATED || named.has(key)) continue;
    if (isCommon(key, options.common, compounds)) continue;
    if (baseForms?.(key).some((form) => options.common.has(form))) continue;
    // A possessive or contraction of a common word ("the fox's", "Mama'll"); a German genitive of a name ("Lottas").
    const stem = key.replace(/'(?:s|ll|d|re|ve)$/u, "");
    if (stem !== key && (isCommon(stem, options.common, compounds) || named.has(stem))) continue;
    if (key.endsWith("s") && named.has(key.slice(0, -1))) continue;
    words.push(firstSeen.get(key) ?? key);
  }
  return { words, total };
}

/** A word is common if it, each part of a hyphenated word or (where compounds are one word) its parts are on the list. */
function isCommon(word: string, common: CommonWords, compounds = false): boolean {
  if (common.has(word)) return true;
  const parts = word.split("-").filter(Boolean);
  if (parts.length > 1) return parts.every((part) => part.length < MIN_LETTERS || isCommon(part, common, compounds));
  return compounds && isCompound(word, common, 2);
}

/** Whether a word splits into common words, with a linking letter or two between them, in at most `depth` cuts. */
function isCompound(word: string, common: CommonWords, depth: number): boolean {
  if (depth <= 0) return false;
  for (let cut = MIN_PART; cut <= word.length - MIN_PART; cut++) {
    const tail = word.slice(cut);
    if (!common.has(tail) && !isCompound(tail, common, depth - 1)) continue;
    const head = word.slice(0, cut);
    for (const link of LINKS) {
      if (!head.endsWith(link)) continue;
      const stem = head.slice(0, head.length - link.length);
      if (stem.length >= MIN_PART && common.has(stem)) return true;
    }
  }
  return false;
}

/** How many rare words a story of this many words may carry at this age; null: no budget. */
export function rareWordBudget(ageRangeId: string | null | undefined, words: number): number | null {
  const share = RARE_SHARE[ageRangeId ?? ""];
  if (share == null) return null;
  return Math.max(RARE_FLOOR, Math.round(words * share));
}

/**
 * The rare words the line editor should judge: all of them when the story is
 * over its band's budget, none when it is within it or the band has no budget.
 */
export function rareWordsOverBudget(
  story: string,
  options: RareWordsOptions & { ageRangeId?: string | null },
): { words: string[]; budget: number | null; found: number } {
  const { words, total } = rareWords(story, options);
  const pack = languagePack(options.locale ?? "en");
  const budget = pack.words?.rareWordBudget === false && !pack.fallback ? null : rareWordBudget(options.ageRangeId, total);
  if (budget == null || words.length <= budget) return { words: [], budget, found: words.length };
  return { words: words.slice(0, RARE_WORDS_MAX), budget, found: words.length };
}
