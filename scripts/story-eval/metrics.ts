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
import { inspectDraft, splitSentences } from "../../books-frontend/src/core/pipeline/storyValidate";
import { storyTargetWords } from "../../books-frontend/src/core/story/storyLength";
import { wordCount } from "../../books-frontend/src/core/story/brief";
import type { StoryStructureRules } from "../../books-frontend/src/core/config/storyCraftCatalog";
import type { BookConfig, StoryBrief } from "../../books-frontend/src/core/types";
import type { StoryExpectations } from "./fixtures";

type Lang = "en" | "de" | "other";

export function langOf(locale: string | undefined): Lang {
  const l = (locale ?? "en").toLowerCase();
  return l.startsWith("en") ? "en" : l.startsWith("de") ? "de" : "other";
}

/**
 * Stock phrases of machine-written children's stories. Each one is fine once
 * in a while in a human book; a story full of them reads like every other.
 * Matched as lowercase substrings, so a stem catches its forms.
 */
const STOCK: Record<Exclude<Lang, "other">, string[]> = {
  en: [
    "learned that", "learned a valuable", "realized that", "the most important thing",
    "and from that day on", "from that day forward", "from then on",
    "best day ever", "happily ever after", "once upon a time",
    "heart swelled", "hearts full", "filled with joy", "full of joy", "beamed with pride",
    "giggled", "giggling", "twinkle", "sparkl", "shimmer", "magical",
    "eyes widened", "eyes sparkled", "a big smile", "with a smile", "grinned from ear to ear",
    "couldn't help but", "let out a", "a warm glow", "warm and cozy", "snuggled",
    "whispered softly", "gently", "suddenly", "little did",
    "together, they", "friendship is", "true friends", "the power of",
    "at the end of the day", "it was time to", "with all their might", "with all her might", "with all his might",
    "felt a flutter", "tummy", "brave little",
  ],
  de: [
    "lernte, dass", "hatte gelernt", "das wichtigste ist", "von diesem tag an", "von da an",
    "der schönste tag", "es war einmal", "und wenn sie nicht gestorben",
    "das herz ging", "überglücklich", "strahlte über das ganze gesicht", "voller freude",
    "kicherte", "glitzer", "funkel", "magisch", "zauberhaft",
    "plötzlich", "auf einmal", "sanft", "kuschelig", "mit aller kraft",
    "freundschaft ist", "echte freunde", "gemeinsam schafften", "zusammen schafften",
    "kleine held", "mutige kleine",
  ],
};

/** Words that usually take space without adding meaning. */
const FILLER: Record<Exclude<Lang, "other">, string[]> = {
  en: ["very", "really", "just", "quite", "so much", "began to", "started to", "a little bit", "kind of", "sort of"],
  de: ["sehr", "wirklich", "ganz", "eigentlich", "irgendwie", "fing an zu", "begann zu", "ein bisschen"],
};

/** "-ly" words that are not manner adverbs. */
const NOT_ADVERBS = new Set([
  "only", "family", "fly", "holy", "lily", "silly", "jelly", "belly", "early", "lonely", "lovely", "ugly", "friendly",
  "curly", "wobbly", "bubbly", "chilly", "sly", "rely", "reply", "supply", "apply", "july", "ally", "bully", "daily",
  "holly", "jolly", "molly", "polly", "sally", "dolly", "lolly", "wiggly", "giggly", "cuddly", "smelly", "woolly", "likely",
  "elderly", "costly", "rally", "tally", "gully", "fully",
]);

/** The ending spelling out the lesson instead of letting the story carry it. */
const MORAL: Record<Exclude<Lang, "other">, RegExp> = {
  en: /\b(learn(ed|t)|lesson|realiz(ed|es)|understood that|important (thing|to)|the (real|true) (treasure|magic|gift))\b/i,
  de: /\b(gelernt|lernte|lektion|verstand(en)?,? dass|wichtig(ste)? (ist|war)|der wahre schatz)\b/i,
};

const tokens = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

function count(text: string, phrases: string[]): { total: number; hits: Record<string, number> } {
  const lower = text.toLowerCase();
  const hits: Record<string, number> = {};
  let total = 0;
  for (const phrase of phrases) {
    let at = lower.indexOf(phrase);
    while (at >= 0) {
      hits[phrase] = (hits[phrase] ?? 0) + 1;
      total++;
      at = lower.indexOf(phrase, at + phrase.length);
    }
  }
  return { total, hits };
}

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
  /** English only; null elsewhere. */
  lyAdverbsPer100: number | null;
  moralEnding: boolean;
  vocabularyVariety: number;
}

export function measureStory(input: {
  story: string;
  brief: StoryBrief;
  config: BookConfig;
  structure: StoryStructureRules;
  expect: StoryExpectations;
}): StoryMetrics {
  const { story, brief, config, structure, expect } = input;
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
  const paragraphs = story.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const ending = paragraphs.slice(-1).join(" ");
  const stock = lang === "other" ? { total: 0, hits: {} } : count(story, STOCK[lang]);
  const filler = lang === "other" ? { total: 0, hits: {} } : count(` ${story} `.replace(/[^\p{L}\p{N}' ]+/gu, " "), FILLER[lang].map((f) => ` ${f} `));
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
    stock: { per100: (stock.total / n) * 100, hits: stock.hits },
    filler: { per100: (filler.total / n) * 100 },
    lyAdverbsPer100: ly === null ? null : (ly / n) * 100,
    moralEnding: lang === "other" ? false : MORAL[lang].test(ending),
    vocabularyVariety: mattr(words),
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
