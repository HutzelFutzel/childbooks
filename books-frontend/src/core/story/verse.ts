/**
 * Verse, checked in code: which lines should rhyme, whether they do, and
 * whether a couplet's two lines carry the same weight when read aloud.
 *
 * How a language rhymes and stresses its words lives in its language pack
 * (`core/languages/<code>.ts`): English decides rhymes from a pronouncing
 * dictionary (a {@link Pronouncer}, the CMU dictionary on the server), the
 * others from their spelling. A pack answers "unknown" where its spelling
 * cannot prove a rhyme fails (English without the dictionary, French), so a
 * guess never sends good verse to the editor.
 *
 * That is good enough to say that a line limps next to its partner, and how
 * well a line keeps a metre; it is not a scansion a poet would sign. The
 * pipeline uses these checks to find lines worth a second look and to refuse
 * fixes that make the verse worse.
 */
import { languagePack } from "../languages";

/** Ways to pronounce a word, each a list of ARPAbet phones with stress digits ("K AE1 T"); null when unknown. */
export type Pronouncer = (word: string) => string[][] | null;

export interface VerseLine {
  text: string;
  /** Stanza number, from 0. */
  stanza: number;
  /** The last word, lowercased, without punctuation. */
  endWord: string;
  syllables: number;
  /** One digit per syllable: 1 stressed, 0 unstressed. */
  stresses: string;
}

export interface RhymePair {
  a: number;
  b: number;
  /** true rhymes, false does not, null cannot tell. */
  rhymes: boolean | null;
}

export type VerseProblemKind = "noRhyme" | "sameWord" | "uneven" | "wornRhyme";

export interface VerseProblem {
  kind: VerseProblemKind;
  /** Line indexes (into {@link VerseCheck.lines}) the problem spans. */
  lines: number[];
  detail: string;
}

export interface VerseCheck {
  verse: boolean;
  lines: VerseLine[];
  scheme: "couplets" | "alternate" | "none";
  pairs: RhymePair[];
  /** Share of pairs that rhyme, among those code can decide; null when none can be decided. */
  rhymeRate: number | null;
  problems: VerseProblem[];
}

export interface CheckVerseOptions {
  locale: string;
  pronounce?: Pronouncer | null;
}


/** Lines that look like verse: mostly short lines, several of them. */
export function looksLikeVerse(story: string): boolean {
  const lines = story
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 6) return false;
  const short = lines.filter((line) => line.split(/\s+/).length <= 12).length;
  return short / lines.length >= 0.7;
}

/** The last word of a line, lowercased, letters (and inner apostrophes) only. */
export function endWord(line: string): string {
  const words = line
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .match(/[\p{L}][\p{L}']*/gu);
  return (words?.[words.length - 1] ?? "").replace(/'+$/, "");
}

function wordsOf(line: string): string[] {
  return (
    line
      .toLowerCase()
      .replace(/[’`]/g, "'")
      .match(/[\p{L}][\p{L}']*/gu) ?? []
  ).map((word) => word.replace(/'+$/, ""));
}

// ---- Pronouncing dictionaries ---------------------------------------------------------

/** A pronouncer over a CMU-style dictionary (`word`, `word(2)`, … → "K AE1 T"). */
export function cmuPronouncer(dictionary: Readonly<Record<string, string>>): Pronouncer {
  return (word) => {
    const key = word.toLowerCase();
    const found: string[][] = [];
    for (const variant of [key, `${key}(2)`, `${key}(3)`]) {
      const phones = dictionary[variant];
      if (phones) found.push(phones.split(" "));
    }
    return found.length > 0 ? found : null;
  };
}


// ---- The check -----------------------------------------------------------------------------

/** Every syllable of a line, as stress digits. */
export function lineStresses(line: string, locale: string, pronounce?: Pronouncer | null): string {
  const { verse } = languagePack(locale);
  return wordsOf(line)
    .map((word) => verse.syllables(word, pronounce))
    .join("");
}

/** Whether two words rhyme: true, false, or null when code cannot tell. Identical words are not a rhyme. */
export function wordsRhyme(a: string, b: string, locale: string, pronounce?: Pronouncer | null): boolean | null {
  if (!a || !b) return null;
  if (a === b) return false;
  return languagePack(locale).verse.rhymes(a, b, pronounce);
}

/** Two lines read aloud carry clearly different weight: far apart in syllables. */
export function unevenLines(a: VerseLine, b: VerseLine): boolean {
  // Syllables, not beats: a stress guess per word is too rough to count beats
  // by, but a couplet whose lines differ by a third in length limps whatever
  // the stresses.
  const spread = Math.abs(a.syllables - b.syllables);
  const allowed = Math.max(3, Math.round(Math.max(a.syllables, b.syllables) * 0.3));
  return spread > allowed;
}

function splitLines(story: string): { text: string; stanza: number }[] {
  const out: { text: string; stanza: number }[] = [];
  let stanza = 0;
  let open = false;
  for (const raw of story.split("\n")) {
    const text = raw.trim();
    if (!text) {
      if (open) stanza += 1;
      open = false;
      continue;
    }
    out.push({ text, stanza });
    open = true;
  }
  return out;
}

export function checkVerse(story: string, options: CheckVerseOptions): VerseCheck {
  const { locale, pronounce } = options;
  const worn = languagePack(locale).verse.wornRhymes;
  const wornPair = (a: string, b: string) => worn.some((set) => set.includes(a) && set.includes(b));
  if (!looksLikeVerse(story)) return { verse: false, lines: [], scheme: "none", pairs: [], rhymeRate: null, problems: [] };

  const lines: VerseLine[] = splitLines(story).map(({ text, stanza }) => {
    const stresses = lineStresses(text, locale, pronounce);
    return { text, stanza, endWord: endWord(text), syllables: stresses.length, stresses };
  });
  const rhyme = (a: number, b: number) => wordsRhyme(lines[a]!.endWord, lines[b]!.endWord, locale, pronounce);

  const stanzas = new Map<number, number[]>();
  lines.forEach((line, index) => stanzas.set(line.stanza, [...(stanzas.get(line.stanza) ?? []), index]));
  const groups = [...stanzas.values()];

  // Each quatrain is read the way it rhymes best: couplets (AABB), alternate
  // lines (ABAB), only the second and fourth (ABCB), or two short calls and a
  // couplet (XXAA, common for the youngest). Models mix them.
  const layouts: Record<"couplets" | "alternate" | "abcb" | "xxaa", [number, number][]> = {
    couplets: [
      [0, 1],
      [2, 3],
    ],
    alternate: [
      [0, 2],
      [1, 3],
    ],
    abcb: [[1, 3]],
    xxaa: [[2, 3]],
  };
  const pairs: RhymePair[] = [];
  const used = { couplets: 0, alternate: 0 };
  // A stanza that comes back word for word is a refrain: it need not rhyme within itself.
  const stanzaText = (group: number[]) => group.map((i) => lines[i]!.text.toLowerCase()).join("\n");
  const seen = new Map<string, number>();
  for (const group of groups) seen.set(stanzaText(group), (seen.get(stanzaText(group)) ?? 0) + 1);
  for (const group of groups) {
    if (group.length === 1 || (seen.get(stanzaText(group)) ?? 0) > 1) continue;
    if (group.length === 4) {
      let best: { pairs: RhymePair[]; score: number; layout: keyof typeof layouts } | null = null;
      for (const layout of ["couplets", "alternate", "abcb", "xxaa"] as const) {
        const tried = layouts[layout].map(([x, y]) => ({ a: group[x]!, b: group[y]!, rhymes: rhyme(group[x]!, group[y]!) }));
        const score = tried.reduce((sum, pair) => sum + (pair.rhymes === true ? 2 : pair.rhymes === false ? -1 : 0), 0);
        if (!best || score > best.score) best = { pairs: tried, score, layout };
      }
      pairs.push(...best!.pairs);
      if (best!.layout === "couplets") used.couplets += 1;
      else used.alternate += 1;
      continue;
    }
    // Other stanzas pair neighbors, from the first line or (an odd one out in front) the second.
    let bestRun: { pairs: RhymePair[]; score: number } | null = null;
    for (const start of group.length % 2 === 1 ? [0, 1] : [0]) {
      const run: RhymePair[] = [];
      for (let i = start; i + 1 < group.length; i += 2) {
        run.push({ a: group[i]!, b: group[i + 1]!, rhymes: rhyme(group[i]!, group[i + 1]!) });
      }
      const score = run.reduce((sum, pair) => sum + (pair.rhymes === true ? 2 : pair.rhymes === false ? -1 : 0), 0);
      if (!bestRun || score > bestRun.score) bestRun = { pairs: run, score };
    }
    pairs.push(...bestRun!.pairs);
  }
  const scheme: VerseCheck["scheme"] = used.alternate > used.couplets ? "alternate" : "couplets";

  const problems: VerseProblem[] = [];
  for (const pair of pairs) {
    const a = lines[pair.a]!;
    const b = lines[pair.b]!;
    if (a.text.toLowerCase() === b.text.toLowerCase()) continue;
    if (a.endWord && a.endWord === b.endWord) {
      problems.push({ kind: "sameWord", lines: [pair.a, pair.b], detail: `"${a.endWord}" rhymes with itself` });
    } else if (pair.rhymes === false) {
      problems.push({ kind: "noRhyme", lines: [pair.a, pair.b], detail: `"${a.endWord}" and "${b.endWord}" do not rhyme` });
    } else if (pair.rhymes === true && wornPair(a.endWord, b.endWord)) {
      problems.push({ kind: "wornRhyme", lines: [pair.a, pair.b], detail: `"${a.endWord} / ${b.endWord}" is a worn rhyme` });
    }
    // Lines that rhyme across a gap (ABAB, a ballad's 4 and 3 beats) may differ by design.
    if (pair.b === pair.a + 1 && unevenLines(a, b)) {
      problems.push({
        kind: "uneven",
        lines: [pair.a, pair.b],
        detail: `the lines do not match aloud (${a.syllables} and ${b.syllables} syllables)`,
      });
    }
  }

  const decided = pairs.filter((pair) => pair.rhymes !== null);
  const rhymeRate = decided.length > 0 ? decided.filter((pair) => pair.rhymes).length / decided.length : null;
  return { verse: true, lines, scheme, pairs, rhymeRate, problems };
}

/** How badly the verse fails, for comparing two versions: missing and self rhymes weigh most, uneven lines less, worn rhymes least. */
export function verseFaultScore(check: VerseCheck): number {
  const weight: Record<VerseProblemKind, number> = { noRhyme: 3, sameWord: 3, uneven: 1, wornRhyme: 0.5 };
  return check.problems.reduce((sum, problem) => sum + weight[problem.kind], 0);
}
