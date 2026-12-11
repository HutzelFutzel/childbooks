/**
 * Code measures for a written story: cheap, deterministic and comparable
 * between runs. They do not say a story is good; they catch the habits that
 * make machine stories read alike and flat, so a change to prompts or models
 * shows up as numbers before anyone reads a word.
 *
 * - Rules: length against the band's range and target, the sentence ceiling,
 *   names the parent gave (the pipeline's own `inspectDraft`), the brief's
 *   must-mention and leave-out words, verse when rhyme was asked for.
 * - Word craft: stock phrases per language, filler words, "-ly" adverbs
 *   (English), a moral spelled out at the end, sentence-length variety and
 *   vocabulary variety.
 * - Sameness: how much of one story's wording reappears in another written
 *   for the same brief, and phrases that recur across different briefs.
 */
import { rareWordBudget, rareWords, type CommonWords } from "../../books-frontend/src/core/story/wordLevel";
import { inspectDraft, mentionedNames, splitSentences } from "../../books-frontend/src/core/pipeline/storyValidate";
import { storyTargetWords } from "../../books-frontend/src/core/story/storyLength";
import { namedCast, namedHeroes, wordCount } from "../../books-frontend/src/core/story/brief";
import type { StoryStructureRules } from "../../books-frontend/src/core/config/storyCraftCatalog";
import type { BookConfig, StoryBrief } from "../../books-frontend/src/core/types";
import { houseRuleMisses, lintWordCraft, parseHouseRules } from "../../books-frontend/src/core/story/wordCraft";
import type { StoryExpectations } from "./fixtures";

type Lang = "en" | "de" | "other";

export function langOf(locale: string | undefined): Lang {
  const l = (locale ?? "en").toLowerCase();
  return l.startsWith("en") ? "en" : l.startsWith("de") ? "de" : "other";
}

/** "-ly" words that are not manner adverbs. */
const NOT_ADVERBS = new Set([
  "only", "family", "fly", "holy", "lily", "silly", "jelly", "belly", "early", "lonely", "lovely", "ugly", "friendly",
  "curly", "wobbly", "bubbly", "chilly", "sly", "rely", "reply", "supply", "apply", "july", "ally", "bully", "daily",
  "holly", "jolly", "molly", "polly", "sally", "dolly", "lolly", "wiggly", "giggly", "cuddly", "smelly", "woolly", "likely",
  "elderly", "costly", "rally", "tally", "gully", "fully",
]);

const tokens = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

/** Moving-average type–token ratio over 50-word windows: vocabulary variety, independent of length. */
function mattr(words: string[], window = 50): number {
  if (words.length === 0) return 0;
  if (words.length <= window) return new Set(words).size / words.length;
  let sum = 0;
  let n = 0;
  for (let i = 0; i + window <= words.length; i++) {
    sum += new Set(words.slice(i, i + window)).size / window;
    n++;
  }
  return sum / n;
}

function verseShaped(story: string): boolean {
  const lines = story.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length < 6) return false;
  const short = lines.filter((l) => wordCount(l) <= 12).length;
  return short / lines.length >= 0.7;
}

export interface StoryMetrics {
  words: number;
  target: number;
  minWords: number;
  maxWords: number;
  /** 0 inside the range, else how far outside as a share of the nearer bound. */
  lengthMiss: number;
  sentences: number;
  meanSentenceWords: number;
  /** Coefficient of variation of sentence length: higher reads less monotonous. */
  sentenceVariety: number;
  longSentences: number;
  missingNames: string[];
  missingMention: string[];
  forbiddenFound: string[];
  verseAsked: boolean;
  verseShaped: boolean;
  stock: { per100: number; hits: Record<string, number> };
  filler: { per100: number };
  /** Words the parent's own rules forbid that are still in the story. */
  ruleMisses: string[];
  /** English only; null elsewhere. */
  lyAdverbsPer100: number | null;
  moralEnding: boolean;
  vocabularyVariety: number;
  /** Words missing from the language's common-word list (`core/story/wordLevel.ts`); null without a list. */
  rareWords: { found: number; budget: number | null; per100: number; words: string[] } | null;
}

export function measureStory(input: {
  story: string;
  brief: StoryBrief;
  config: BookConfig;
  structure: StoryStructureRules;
  expect: StoryExpectations;
  common?: CommonWords | null;
}): StoryMetrics {
  const { story, brief, config, structure, expect, common } = input;
  const lang = langOf(config.contentLocale);
  const words = tokens(story);
  const n = Math.max(1, words.length);
  const sentences = splitSentences(story);
  const lengths = sentences.map(wordCount);
  const mean = lengths.reduce((a, b) => a + b, 0) / Math.max(1, lengths.length);
  const sd = Math.sqrt(lengths.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, lengths.length));
  const total = wordCount(story);
  const issues = inspectDraft(story, brief, structure, config.contentLocale);
  const lower = story.toLowerCase();
  const craft = lintWordCraft(story, config.contentLocale);
  const ruleMisses = houseRuleMisses(story, parseHouseRules(brief.details?.rules?.text), config.contentLocale);
  const ly = lang === "en" ? words.filter((w) => w.length > 4 && w.endsWith("ly") && !NOT_ADVERBS.has(w)).length : null;
  return {
    words: total,
    target: storyTargetWords(structure),
    minWords: structure.minWords,
    maxWords: structure.maxWords,
    lengthMiss:
      total < structure.minWords
        ? (structure.minWords - total) / structure.minWords
        : total > structure.maxWords
          ? (total - structure.maxWords) / structure.maxWords
          : 0,
    sentences: sentences.length,
    meanSentenceWords: mean,
    sentenceVariety: mean > 0 ? sd / mean : 0,
    longSentences: issues.longSentences,
    missingNames: [...issues.missingNames, ...issues.missingMentioned],
    missingMention: (expect.mention ?? []).filter((w) => !lower.includes(w.toLowerCase())),
    forbiddenFound: (expect.forbid ?? []).filter((w) => lower.includes(w.toLowerCase())),
    verseAsked: Boolean(expect.verse),
    verseShaped: verseShaped(story),
    stock: { per100: (craft.stockCount / n) * 100, hits: craft.stock },
    filler: { per100: (craft.fillerCount / n) * 100 },
    ruleMisses: ruleMisses.map((m) => m.word),
    lyAdverbsPer100: ly === null ? null : (ly / n) * 100,
    moralEnding: craft.moralEnding,
    vocabularyVariety: mattr(words),
    rareWords: common ? rareWordMetric(story, brief, config, common) : null,
  };
}

function rareWordMetric(story: string, brief: StoryBrief, config: BookConfig, common: CommonWords): StoryMetrics["rareWords"] {
  const names = [...namedHeroes(brief), ...namedCast(brief).map((c) => c.name), ...mentionedNames(brief)];
  const found = rareWords(story, { common, locale: config.contentLocale, names });
  return {
    found: found.words.length,
    budget: rareWordBudget(config.ageRangeId, found.total),
    per100: (found.words.length / Math.max(1, found.total)) * 100,
    words: found.words,
  };
}

// ── Sameness ────────────────────────────────────────────────────────────────

function shingles(text: string, size: number): Set<string> {
  const w = tokens(text);
  const out = new Set<string>();
  for (let i = 0; i + size <= w.length; i++) out.add(w.slice(i, i + size).join(" "));
  return out;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let both = 0;
  for (const x of a) if (b.has(x)) both++;
  return both / (a.size + b.size - both);
}

/**
 * Mean wording overlap (3-word shingles) between every two stories written for
 * the same brief. Two independent human stories share almost nothing (< 0.02);
 * the same story retold shares a lot. Null with fewer than two stories.
 */
export function sameBriefOverlap(stories: string[]): number | null {
  if (stories.length < 2) return null;
  const sets = stories.map((s) => shingles(s, 3));
  let sum = 0;
  let pairs = 0;
  for (let i = 0; i < sets.length; i++) {
    for (let j = i + 1; j < sets.length; j++) {
      sum += jaccard(sets[i]!, sets[j]!);
      pairs++;
    }
  }
  return sum / pairs;
}

/**
 * Four-word phrases that turn up in stories for at least `minBriefs` different
 * briefs: the writer's habits, independent of what was asked. A phrase made of
 * the hero's name is never shared, because each brief has its own hero.
 */
export function sharedPhrases(
  stories: { brief: string; story: string }[],
  minBriefs = 3,
): { phrase: string; briefs: number }[] {
  const seen = new Map<string, Set<string>>();
  for (const { brief, story } of stories) {
    for (const phrase of shingles(story, 4)) {
      const set = seen.get(phrase) ?? new Set<string>();
      set.add(brief);
      seen.set(phrase, set);
    }
  }
  return [...seen.entries()]
    .filter(([, briefs]) => briefs.size >= minBriefs)
    .map(([phrase, briefs]) => ({ phrase, briefs: briefs.size }))
    .sort((a, b) => b.briefs - a.briefs || a.phrase.localeCompare(b.phrase));
}

/**
 * How much of the example passages the writer was shown came back in the story:
 * the share of the examples' 4-word phrases that appear in it. Anything above
 * a stray common phrase means the examples are being copied, not matched.
 */
export function exampleEcho(story: string, examples: readonly string[]): number | null {
  if (examples.length === 0) return null;
  const mine = shingles(story, 4);
  const theirs = new Set(examples.flatMap((e) => [...shingles(e, 4)]));
  if (theirs.size === 0) return null;
  let shared = 0;
  for (const phrase of theirs) if (mine.has(phrase)) shared += 1;
  return shared / theirs.size;
}
