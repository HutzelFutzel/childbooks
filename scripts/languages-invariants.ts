/* eslint-disable no-console */
/**
 * Offline checks for the language packs (`books-frontend/src/core/languages`):
 * every book language has one, each holds together, and its rhyme and
 * syllable rules hear what a native speaker hears on a few known words.
 * How to add a language: `.claude/skills/add-book-language/SKILL.md`.
 *
 *   yarn check:languages
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { BOOK_LANGUAGES } from "../books-frontend/src/core/config/bookLanguages";
import { baseLanguage, hasLanguagePack, languagePack, LANGUAGE_PACKS } from "../books-frontend/src/core/languages";
import { METRES } from "../books-frontend/src/core/story/metres";
import { checkVerse, cmuPronouncer, wordsRhyme } from "../books-frontend/src/core/story/verse";
import { lintWordCraft } from "../books-frontend/src/core/story/wordCraft";
import { isVoiceCardId } from "../books-frontend/src/core/story/voiceCards";
import { pickExamplePassages } from "../books-frontend/src/core/story/examplePassages";

const failures: string[] = [];
let cases = 0;
function check(ok: boolean, message: string): void {
  cases++;
  if (!ok) failures.push(message);
}

// ── Every book language has a pack ────────────────────────────────────────
for (const language of BOOK_LANGUAGES) {
  check(hasLanguagePack(language.id), `Book language ${language.id} has no language pack (core/languages/${baseLanguage(language.id)}.ts).`);
}
for (const [key, pack] of Object.entries(LANGUAGE_PACKS)) {
  check(pack.code === key, `The pack filed under "${key}" says it is "${pack.code}".`);
  check(BOOK_LANGUAGES.some((l) => baseLanguage(l.id) === key), `Pack "${key}" belongs to no book language.`);
  for (const region of Object.keys(pack.regions ?? {})) {
    check(BOOK_LANGUAGES.some((l) => l.id === region) && baseLanguage(region) === key, `Pack "${key}" overrides ${region}, which is not one of its book languages.`);
  }
}

// ── Each pack holds together ──────────────────────────────────────────────
const AGE_GROUPS: Record<string, readonly string[]> = {
  "babies and toddlers": ["0-11m", "12-23m", "2y"],
  preschool: ["3y", "4-5"],
  "early readers": ["6-7"],
  "older readers": ["8-9", "10-12"],
};
const lowercase = (list: readonly string[]) => list.every((item) => item === item.toLowerCase());
for (const pack of Object.values(LANGUAGE_PACKS)) {
  const name = pack.englishName;
  const { craft, verse } = pack;
  check(craft.stockPhrases.length >= 15 && lowercase(craft.stockPhrases), `${name}: fewer than 15 stock phrases, or not lowercase.`);
  check(craft.fillerWords.length >= 5 && lowercase(craft.fillerWords), `${name}: fewer than 5 filler words, or not lowercase.`);
  check(craft.wornTitles.length >= 5 && craft.wornTitles.every((t) => t.includes("…")), `${name}: fewer than 5 worn title shapes, or one without "…".`);
  check(verse.wornRhymes.length >= 4 && verse.wornRhymes.every((set) => set.length >= 2), `${name}: fewer than 4 worn rhyme families.`);
  check(verse.rules.length > 60, `${name}: no rhyme rules for the writer.`);
  for (const metre of METRES) {
    check(Boolean(pack.metreExamples[metre.id]?.includes("/")), `${name}: no example line for the "${metre.id}" metre.`);
  }
  // Worn rhymes are rhymes: no family may contain a pair the pack calls "no rhyme".
  for (const set of verse.wornRhymes) {
    for (const a of set) for (const b of set) {
      if (a < b && !a.includes(" ") && !b.includes(" ")) check(verse.rhymes(a, b, null) !== false, `${name}: the worn rhymes "${a}" and "${b}" are called no rhyme.`);
    }
  }

  const ids = new Set<string>();
  for (const example of pack.examples) {
    check(example.id.startsWith(`${pack.code}-`) && !ids.has(example.id), `${name}: example ${example.id} is not prefixed "${pack.code}-" or is not unique.`);
    ids.add(example.id);
    check(example.voices.length > 0 && example.voices.every(isVoiceCardId), `${name}: example ${example.id} names an unknown voice.`);
    const lint = lintWordCraft(example.text, pack.code);
    check(lint.stockCount === 0 && !lint.moralEnding, `${name}: example ${example.id} uses a stock phrase or states a moral (${Object.keys(lint.stock).join(", ")}).`);
    if (example.verse) {
      // The pack's own rhyme rules must hear its own verse as rhyming.
      const heard = checkVerse(example.text, { locale: pack.code, pronounce: null });
      const misses = heard.problems.filter((p) => p.kind === "noRhyme" || p.kind === "sameWord");
      check(heard.verse && misses.length === 0, `${name}: the verse example ${example.id} fails its own rhyme check (${misses.map((p) => p.detail).join("; ") || "not read as verse"}).`);
    }
  }
  check(pack.examples.some((e) => e.verse), `${name}: no verse example.`);
  for (const [group, bands] of Object.entries(AGE_GROUPS)) {
    check(pack.examples.some((e) => !e.verse && bands.some((b) => e.bands.includes(b))), `${name}: no prose example for ${group}.`);
  }
  const shown = pickExamplePassages({ locale: pack.code, ageRangeId: "4-5", random: () => 0.3 });
  check(shown[0]?.lang === pack.code, `${name}: a 4–5 book is not shown its own language's example first.`);
}

// ── Rhyme and syllables, heard as a native speaker hears them ─────────────
// [locale, a, b, expected]: true rhymes, false does not, null means the pack may not decide.
const tinyCmu = cmuPronouncer({ cat: "K AE1 T", hat: "HH AE1 T", dog: "D AO1 G" });
const RHYMES: [string, string, string, boolean | null][] = [
  ["en-US", "moon", "spoon", true],
  ["de-DE", "haus", "maus", true],
  ["de-DE", "wagen", "tragen", true],
  ["de-DE", "kinder", "winter", false],
  ["fr-FR", "chat", "rat", true],
  ["fr-FR", "lune", "plume", null],
  ["fr-FR", "matin", "chemin", true],
  ["fr-FR", "chapeau", "bateau", true],
  ["fr-FR", "laisse", "adresse", true],
  ["fr-FR", "capucine", "fine", true],
  ["es-ES", "luna", "cuna", true],
  ["es-ES", "ratón", "montón", true],
  ["es-ES", "ventana", "mañana", true],
  ["es-ES", "casa", "sala", null],
  ["es-ES", "casa", "perro", false],
  ["it-IT", "gatto", "piatto", true],
  ["it-IT", "cuore", "fiore", true],
  ["it-IT", "città", "là", true],
  ["it-IT", "mare", "pane", false],
  ["pt-BR", "gato", "sapato", true],
  ["pt-PT", "mão", "pão", true],
  ["pt-PT", "janela", "panela", true],
  ["pt-PT", "casa", "livro", false],
  ["nl-NL", "maan", "staan", true],
  ["nl-NL", "kat", "pad", true],
  ["nl-NL", "maan", "man", false],
  ["nl-NL", "web", "step", null],
  ["pl-PL", "kotek", "płotek", true],
  ["pl-PL", "rano", "siano", true],
  ["pl-PL", "dom", "kot", false],
  // A voiced and a voiceless ending, said alike at the end of a word: not sure, never "no rhyme".
  ["pl-PL", "róg", "kruk", null],
  ["tr-TR", "kedi", "dedi", true],
  ["tr-TR", "dağ", "bağ", true],
  ["tr-TR", "elma", "kedi", false],
  ["tr-TR", "ad", "kat", null],
];
for (const [locale, a, b, expected] of RHYMES) {
  const got = wordsRhyme(a, b, locale, null);
  const ok = expected === null ? got !== false : got === expected;
  check(ok, `${locale}: "${a}" / "${b}" heard as ${got}, expected ${expected ?? "true or unknown"}.`);
}
check(wordsRhyme("cat", "hat", "en-US", tinyCmu) === true && wordsRhyme("cat", "dog", "en-US", tinyCmu) === false, "English rhymes are not decided from the pronouncing dictionary.");
check(wordsRhyme("cat", "dog", "en-US", null) === null, "English spelling called a rhyme wrong (it cannot prove that).");

const SYLLABLES: [string, string, number][] = [
  ["en-US", "butterfly", 3],
  ["de-DE", "schmetterling", 3],
  ["fr-FR", "papillon", 3],
  ["fr-FR", "lune", 1],
  ["es-ES", "mariposa", 4],
  ["es-ES", "día", 2],
  ["es-ES", "reina", 2],
  ["it-IT", "farfalla", 3],
  ["it-IT", "piano", 2],
  ["pt-BR", "borboleta", 4],
  ["nl-NL", "vlinder", 2],
  ["pl-PL", "motyl", 2],
  ["pl-PL", "niebo", 2],
  ["tr-TR", "kelebek", 3],
];
for (const [locale, word, count] of SYLLABLES) {
  const got = languagePack(locale).verse.syllables(word, null).length;
  check(got === count, `${locale}: "${word}" counted as ${got} syllables, not ${count}.`);
}

// A region adds to its language's lists, never replaces them.
const brazil = languagePack("pt-BR");
const portugal = languagePack("pt-PT");
check(brazil.craft.fillerWords.length > portugal.craft.fillerWords.length && portugal.craft.fillerWords.every((w) => brazil.craft.fillerWords.includes(w)), "A region's lists replace its language's instead of adding to them.");
check(languagePack("sv-SE").fallback && languagePack("sv-SE").code === "en", "A language without a pack does not fall back to English, marked as a fallback.");

// Every pack has a common-word list for the rare-word check (core/story/wordLevel.ts).
for (const code of Object.keys(LANGUAGE_PACKS)) {
  const file = resolve("functions/data/common-words", `${code}.txt.gz`);
  if (!existsSync(file)) {
    check(false, `Pack "${code}" has no common-word list (functions/data/common-words/${code}.txt.gz).`);
    continue;
  }
  const words = gunzipSync(readFileSync(file)).toString("utf8").split("\n").filter(Boolean);
  check(words.length >= 10000, `The common-word list for "${code}" has only ${words.length} words.`);
  check(words.every((w) => w === w.toLocaleLowerCase(code)), `The common-word list for "${code}" is not lowercase.`);
}

const summary = Object.values(LANGUAGE_PACKS)
  .map((p) => `${p.code} (${p.verse.system}, ${p.examples.length} examples, ${p.review === "native-reviewed" ? "reviewed" : "needs native review"})`)
  .join(", ");
if (failures.length > 0) {
  console.error(`Language packs: ${failures.length} of ${cases} checks failed:`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Language packs: ${cases} checks hold for ${BOOK_LANGUAGES.length} book languages: ${summary}.`);
}
