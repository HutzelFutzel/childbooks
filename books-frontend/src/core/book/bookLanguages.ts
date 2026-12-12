/**
 * The languages a book is in: its lead (`config.contentLocale`) and up to two
 * others (`config.languages.others`). See `docs/MULTI_LANGUAGE.md`.
 *
 * Every reader of the book's languages goes through here, so a list that was
 * stored wrong (a duplicate, the lead twice, a language that no longer exists,
 * one too many) is read the same, cleaned way everywhere.
 */
import { DEFAULT_BOOK_LANGUAGE_ID, isBookLanguageId, type BookLanguageId } from "../config/bookLanguages";
import type { BookConfig, BookLanguages } from "../types";

/** The most languages one book holds, the lead included. */
export const MAX_BOOK_LANGUAGES = 3;

type LanguageConfig = Pick<BookConfig, "contentLocale" | "languages">;

/** The language the book is written in, which the others follow. */
export function leadLanguageOf(config: LanguageConfig): BookLanguageId {
  return config.contentLocale ?? DEFAULT_BOOK_LANGUAGE_ID;
}

/** The other languages, cleaned: real, not the lead, no repeats, at most two, in their order. */
export function otherLanguagesOf(config: LanguageConfig): BookLanguageId[] {
  return cleanOthers(leadLanguageOf(config), config.languages?.others ?? []);
}

/** Every language of the book, the lead first. */
export function bookLanguagesOf(config: LanguageConfig): BookLanguageId[] {
  return [leadLanguageOf(config), ...otherLanguagesOf(config)];
}

export function isMultiLanguage(config: LanguageConfig): boolean {
  return otherLanguagesOf(config).length > 0;
}

export function hasBookLanguage(config: LanguageConfig, lang: string): lang is BookLanguageId {
  return (bookLanguagesOf(config) as string[]).includes(lang);
}

function cleanOthers(lead: BookLanguageId, others: readonly unknown[]): BookLanguageId[] {
  const out: BookLanguageId[] = [];
  for (const lang of others) {
    if (!isBookLanguageId(lang) || lang === lead || out.includes(lang)) continue;
    out.push(lang);
    if (out.length === MAX_BOOK_LANGUAGES - 1) break;
  }
  return out;
}

/** What a person, place or thing (by anchor id) is called in a language: its own name in the lead, else the name chosen for that language, else the lead's. */
export function nameIn(
  config: LanguageConfig,
  anchor: { id: string; name: string },
  lang: BookLanguageId,
): string {
  if (lang === leadLanguageOf(config)) return anchor.name;
  return config.languages?.names?.[lang]?.[anchor.id]?.trim() || anchor.name;
}

/** The `languages` setting for a lead and its others: only what applies, undefined when nothing does. */
export function languagesSetting(
  lead: BookLanguageId,
  others: readonly BookLanguageId[],
  previous?: BookLanguages,
): BookLanguages | undefined {
  const kept = cleanOthers(lead, others);
  // One language again: only the names kept for a language taken off remain.
  if (kept.length === 0) return previous?.names ? { others: [], names: previous.names } : undefined;
  const rhyme = Object.fromEntries(
    Object.entries(previous?.rhyme ?? {}).filter(([lang]) => (kept as string[]).includes(lang)),
  ) as BookLanguages["rhyme"];
  return {
    others: kept,
    ...(previous?.layout ? { layout: previous.layout } : {}),
    ...(rhyme && Object.keys(rhyme).length > 0 ? { rhyme } : {}),
    // Names of a language taken off are kept, so adding it back is free.
    ...(previous?.names ? { names: previous.names } : {}),
    ...(previous?.style ? { style: previous.style } : {}),
  };
}
