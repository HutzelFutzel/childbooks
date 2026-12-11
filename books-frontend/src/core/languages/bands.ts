/** Age band groups the example passages are written for (shipped and retired ids). */
export const BABY = ["0-11m", "12-23m", "0-2"];
export const TODDLER = ["2y", "0-2"];
export const PRESCHOOL = ["3y", "4-5", "3-5"];
export const EARLY = ["6-7", "6-8"];
export const OLDER = ["8-9", "10-12", "9-12"];

/** `\b` only knows ASCII letters: whole words in any script are bounded by look-arounds. */
export const wordRe = (pattern: string, flags = "iu") => new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, flags);

/** Syllables of a word as stress digits, with the stress on one syllable counted from the end (1 = last). */
export function stressFromEnd(count: number, fromEnd: number): string {
  const n = Math.max(1, count);
  const at = Math.max(0, n - Math.min(n, Math.max(1, fromEnd)));
  return Array.from({ length: n }, (_, i) => (i === at ? "1" : "0")).join("");
}
