/**
 * Rhymes judged from spelling, for languages whose spelling mostly says how a
 * word sounds (Dutch, Polish, Turkish).
 *
 * Same rhyme ending: a rhyme. A different ending is called "no rhyme" only when
 * the spelling proves it. Where the two endings differ only in sounds the
 * spelling can hide (a voiced or voiceless consonant, which these languages
 * often say alike, as in Polish bóg and buk), the answer is null: the code is not
 * sure, so the verse editor is not sent to "fix" a rhyme a reader would hear.
 *
 * `loose` maps an ending to the form in which such sounds no longer differ.
 */
export function spelledRhyme(a: string, b: string, loose: (ending: string) => string): boolean | null {
  if (a === b) return true;
  return loose(a) === loose(b) ? null : false;
}

/** Voiced consonants written as their voiceless partners: b/p, d/t, g/k, v/f, w/f, z/s. */
export function devoiced(ending: string): string {
  return ending
    .replace(/b/g, "p")
    .replace(/d/g, "t")
    .replace(/g/g, "k")
    .replace(/[vw]/g, "f")
    .replace(/z/g, "s");
}
