/**
 * A language pack: everything the story pipeline knows about writing well in
 * one book language, in one place. Adding a book language means adding one
 * pack (see `.claude/skills/add-book-language/SKILL.md`); `yarn check:languages`
 * proves every enabled book language has one and that it holds together.
 *
 * Packs are keyed by the base language (`fr`), shared by its regions
 * (`fr-FR`, `fr-CA`); a region overrides only what differs (`regions`).
 *
 * Code reads a pack through `languagePack(locale)` (`./index.ts`), never by
 * testing a locale string: a module that writes `locale.startsWith("de")` is a
 * module the next language silently misses.
 */
import type { Pronouncer } from "../story/verse";

/** How far a pack's content can be trusted, shown in Admin and by the check. */
export type PackReview = "native-reviewed" | "needs-native-review";

/** How verse is measured in the language: by beats (stresses) or by syllables. */
export type VerseSystem = "accentual" | "syllabic";

export interface LanguageVerse {
  /** Beats or syllable counts: picks how metres are explained to the writer and whether the beat is checked. */
  system: VerseSystem;
  /**
   * Stress digits for one lowercased word ("1" stressed, "0" not), one digit
   * per syllable. Only the count matters for syllabic languages.
   */
  syllables(word: string, pronounce?: Pronouncer | null): string;
  /**
   * Whether two different lowercased words rhyme: true, false, or null when
   * code cannot tell. A pack returns false only when its spelling rules are
   * sure; null keeps a guess from sending good verse to the editor.
   */
  rhymes(a: string, b: string, pronounce?: Pronouncer | null): boolean | null;
  /** Rhyme families used so often they read as a machine's (night/light, Haus/Maus). */
  wornRhymes: readonly (readonly string[])[];
  /**
   * How rhyme works in this language, for the writer and the verse editor:
   * what counts as a full rhyme, which near-rhymes are allowed or not.
   */
  rules: string;
}

export interface LanguageCraft {
  /** Stock phrases of machine-written children's stories, lowercase substrings. */
  stockPhrases: readonly string[];
  /** Words that usually take space without adding meaning, lowercase whole words. */
  fillerWords: readonly string[];
  /** An ending that spells out the lesson. */
  moral: RegExp;
  /** Title shapes pitchers reach for again and again, "…" for the part that changes. */
  wornTitles: readonly string[];
}

/** How the rare-word check (`story/wordLevel.ts`) reads the language's common-word list. */
export interface LanguageWords {
  /**
   * Other forms to look a word up by when it is not on the list itself
   * ("cuddled" → "cuddle"): the list holds a word's frequent forms, not all of them.
   */
  baseForms?(word: string): readonly string[];
  /**
   * False while the list holds too few of the language's inflected forms to
   * tell a rare word from an everyday one in a less frequent form (Polish and
   * Turkish verbs): such a story would be sent to the line editor full of
   * ordinary words, crowding out its real edits. Default true.
   */
  rareWordBudget?: boolean;
}

export interface LanguageExample {
  id: string;
  /** Age bands it is written for (shipped and retired ids). */
  bands: readonly string[];
  /** Storyteller voices it shows (`voiceCards.ts`). */
  voices: readonly string[];
  /** Set in verse. Verse passages are shown only to books in verse, and the other way round. */
  verse?: boolean;
  text: string;
}

export interface LanguagePack {
  /** Base language code, as in `bookLanguages.ts` ids before the dash. */
  code: string;
  englishName: string;
  review: PackReview;
  verse: LanguageVerse;
  craft: LanguageCraft;
  words?: LanguageWords;
  /** One original line per metre id (`story/metres.ts`), in the language's own sound. */
  metreExamples: Readonly<Record<string, string>>;
  /** Original example passages: the craft bar, shown (`story/examplePassages.ts`). */
  examples: readonly LanguageExample[];
  /** What a region does differently, by full locale id (`pt-BR`). */
  regions?: Readonly<Record<string, Partial<Pick<LanguageCraft, "stockPhrases" | "fillerWords" | "wornTitles">>>>;
}
