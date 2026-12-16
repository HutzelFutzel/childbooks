/**
 * Syllable nuclei and rhyme tails for languages whose spelling shows how a
 * word sounds (Spanish, Italian, Portuguese): a vowel with the glides (i, u)
 * next to it is one syllable, two strong vowels are two, and a rhyme runs
 * from the stressed vowel to the end of the word.
 */

const STRONG = "aeoáéóíúàèìòùâêôãõ";
const WEAK = "iuüïy";

export interface Nucleus {
  text: string;
  index: number;
}

const NUCLEUS = new RegExp(
  `[${WEAK.replace("y", "")}]*[${STRONG}][${WEAK.replace("y", "")}]?(?![${STRONG}])|[${STRONG}]|[iuüï]+|y$`,
  "g",
);

/** The syllable nuclei of a lowercased word, in order. */
export function nucleiOf(word: string): Nucleus[] {
  return [...word.toLowerCase().matchAll(NUCLEUS)].map((m) => ({ text: m[0], index: m.index ?? 0 }));
}

export function stripAccents(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").normalize("NFC");
}

/**
 * From the stressed vowel to the end, accents dropped: what must match for a
 * full rhyme. `fromEnd` says which nucleus is stressed (1 = the last).
 */
export function romanceTail(sound: string, fromEnd: number): string {
  const nuclei = nucleiOf(sound);
  if (nuclei.length === 0) return stripAccents(sound);
  const nucleus = nuclei[Math.max(0, nuclei.length - Math.max(1, fromEnd))]!;
  // A leading glide (the i of "piano") is not part of the rhyme; a nucleus of glides only keeps its last vowel.
  let offset = [...nucleus.text].findIndex((ch) => STRONG.includes(ch));
  if (offset < 0) offset = nucleus.text.length - 1;
  return stripAccents(sound.slice(nucleus.index + offset));
}
