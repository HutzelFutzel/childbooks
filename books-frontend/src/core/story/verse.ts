/**
 * Verse, checked in code: which lines should rhyme, whether they do, and
 * whether a couplet's two lines carry the same weight when read aloud.
 *
 * English rhymes are decided from pronunciations (a {@link Pronouncer}, the CMU
 * dictionary on the server): two words rhyme when everything from their last
 * stressed vowel on sounds the same. A word the dictionary does not know (a
 * child's name) falls back to its spelling, and a spelling that does not match
 * is "unknown", never "wrong": English spelling cannot prove a rhyme fails.
 * German spelling is regular enough to decide both ways from the letters.
 *
 * Stress comes from the same pronunciations (English) or from German's rule
 * of thumb (the first syllable of the stem, past an unstressed prefix), and
 * small function words are read unstressed. That is good enough to say that a
 * line limps next to its partner, and how well a line keeps a metre; it is not
 * a scansion a poet would sign. The pipeline uses these checks to find lines
 * worth a second look and to refuse fixes that make the verse worse.
 */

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

const isGerman = (locale: string) => locale.toLowerCase().startsWith("de");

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

// ---- English ------------------------------------------------------------------------------

const EN_WEAK = new Set(
  "a an the and or but if of to in on at by for from with as is am are was were be been it its his her my your our their him them us me we he she they i you that than so can will has had have do does".split(
    " ",
  ),
);

const VOWEL_PHONE = /\d$/;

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

/** From the last stressed vowel to the end, stress digits dropped: what must match for a rhyme. */
function phoneTail(phones: readonly string[]): string {
  let at = -1;
  for (let i = phones.length - 1; i >= 0; i -= 1) {
    if (/[12]$/.test(phones[i]!)) {
      at = i;
      break;
    }
  }
  for (let i = phones.length - 1; at < 0 && i >= 0; i -= 1) if (VOWEL_PHONE.test(phones[i]!)) at = i;
  if (at < 0) return phones.join(" ");
  const tail = phones.slice(at).map((phone) => phone.replace(/\d$/, ""));
  // Before an r the dictionary spells one sound two ways (here/smear, there/bear, more/four).
  if (tail[1] === "R") tail[0] = R_VOWELS[tail[0]!] ?? tail[0]!;
  return tail.join(" ");
}

const R_VOWELS: Record<string, string> = { IY: "IH", EY: "EH", OW: "AO", UW: "UH" };

/** English spelling's guess at a rhyme tail: the last vowel group and what follows, a silent e dropped. */
function spellingTail(word: string): string {
  let w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (w.length > 3 && /[^aeiou]e$/.test(w)) w = w.slice(0, -1);
  const match = w.match(/[aeiouy]+[^aeiouy]*$/);
  return match ? match[0] : w;
}

function englishSyllables(word: string, pronounce?: Pronouncer | null): string {
  const known = pronounce?.(word)?.[0];
  if (known) {
    const vowels = known.filter((phone) => VOWEL_PHONE.test(phone));
    if (vowels.length === 1) return EN_WEAK.has(word) ? "0" : "1";
    return vowels.map((phone) => (/[12]$/.test(phone) ? "1" : "0")).join("");
  }
  let w = word.replace(/[^a-z]/g, "");
  if (!w) return "";
  if (w.length > 2 && /[^aeiouy]e$/.test(w) && !/[^aeiouy]le$/.test(w)) w = w.slice(0, -1);
  if (/[^td]ed$/.test(w)) w = w.slice(0, -2) + "d";
  const count = Math.max(1, (w.match(/[aeiouy]+/g) ?? []).length);
  if (count === 1) return EN_WEAK.has(word) ? "0" : "1";
  return "1" + "0".repeat(count - 1);
}

function englishRhyme(a: string, b: string, pronounce?: Pronouncer | null): boolean | null {
  const pa = pronounce?.(a);
  const pb = pronounce?.(b);
  if (pa && pb) {
    const tails = new Set(pa.map(phoneTail));
    return pb.some((phones) => tails.has(phoneTail(phones)));
  }
  return spellingTail(a) === spellingTail(b) ? true : null;
}

// ---- German --------------------------------------------------------------------------------

const DE_WEAK = new Set(
  "der die das den dem des ein eine einen einem einer und oder aber im in an am auf zu zum zur mit von vom bei aus für ist sind war es er sie wir ihr ich du sich so wie als dann denn doch noch nur schon auch hat hab hast mein dein sein uns euch".split(
    " ",
  ),
);
const DE_PREFIX = /^(be|ge|er|ver|zer|ent|emp)(?=[^aeiouäöü]*[aeiouäöü])/;

/** German spelling made to sound alike: long-vowel markers and doubled letters dropped, final hardening. */
function germanSound(word: string): string {
  return word
    .toLowerCase()
    .replace(/qu/g, "kv")
    .replace(/ß/g, "s")
    .replace(/äu/g, "eu")
    .replace(/ai/g, "ei")
    .replace(/ä/g, "e")
    .replace(/ie|ih/g, "i")
    .replace(/([aeouöü])h(?![aeiouäöü])/g, "$1")
    .replace(/dt$|d$/g, "t")
    .replace(/g$/, "k")
    .replace(/b$/, "p")
    .replace(/ck/g, "k")
    .replace(/tz/g, "z")
    .replace(/([bcdfgklmnprstz])\1/g, "$1")
    .replace(/aa/g, "a")
    .replace(/ee/g, "e")
    .replace(/oo/g, "o");
}

const DE_VOWELS = /eu|ei|au|[aeiouöüy]/g;

function germanSyllableCount(word: string): number {
  return Math.max(1, (germanSound(word).match(DE_VOWELS) ?? []).length);
}

function germanSyllables(word: string): string {
  const count = germanSyllableCount(word);
  if (count === 1) return DE_WEAK.has(word) ? "0" : "1";
  return DE_PREFIX.test(word) ? "01" + "0".repeat(count - 2) : "1" + "0".repeat(count - 1);
}

/** From the stressed vowel on: the last vowel, unless it is the e of an unstressed ending (-e, -en, -er, -el, -em, -es, -et). */
function germanTail(word: string): string {
  const sound = germanSound(word);
  const vowels = [...sound.matchAll(DE_VOWELS)];
  if (vowels.length === 0) return sound;
  let pick = vowels[vowels.length - 1]!;
  const rest = sound.slice(pick.index!);
  // A final "-her" is stressed (hinterher, daher, vorher); other endings in e are not.
  const stressedHer = rest === "er" && sound[pick.index! - 1] === "h";
  if (vowels.length > 1 && pick[0] === "e" && /^e[nrlmst]?$/.test(rest) && !stressedHer) pick = vowels[vowels.length - 2]!;
  return sound.slice(pick.index!);
}

function germanRhyme(a: string, b: string): boolean {
  return germanTail(a) === germanTail(b);
}

// ---- Worn pairs ----------------------------------------------------------------------------

const WORN: Record<"en" | "de", readonly (readonly string[])[]> = {
  en: [
    ["night", "light", "bright", "tight", "sight"],
    ["day", "play", "way", "away", "say"],
    ["fun", "sun", "run", "done"],
    ["bed", "head", "said"],
    ["tree", "free", "me", "see", "be"],
    ["you", "too", "do", "new"],
    ["heart", "start", "apart"],
  ],
  de: [
    ["haus", "maus", "raus", "aus"],
    ["herz", "schmerz"],
    ["sonne", "wonne"],
    ["nacht", "lacht", "gemacht", "gedacht"],
    ["glück", "zurück", "stück"],
  ],
};

function wornPair(a: string, b: string, german: boolean): boolean {
  return WORN[german ? "de" : "en"].some((set) => set.includes(a) && set.includes(b));
}

// ---- The check -----------------------------------------------------------------------------

/** Every syllable of a line, as stress digits. */
export function lineStresses(line: string, locale: string, pronounce?: Pronouncer | null): string {
  const german = isGerman(locale);
  return wordsOf(line)
    .map((word) => (german ? germanSyllables(word) : englishSyllables(word, pronounce)))
    .join("");
}

/** Whether two words rhyme: true, false, or null when code cannot tell. Identical words are not a rhyme. */
export function wordsRhyme(a: string, b: string, locale: string, pronounce?: Pronouncer | null): boolean | null {
  if (!a || !b) return null;
  if (a === b) return false;
  return isGerman(locale) ? germanRhyme(a, b) : englishRhyme(a, b, pronounce);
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
  const german = isGerman(locale);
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
    } else if (pair.rhymes === true && wornPair(a.endWord, b.endWord, german)) {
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
