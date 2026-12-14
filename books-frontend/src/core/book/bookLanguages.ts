/**
 * The languages a book is in: its lead (`config.contentLocale`) and up to two
 * others (`config.languages.others`). See `docs/MULTI_LANGUAGE.md`.
 *
 * Every reader of the book's languages goes through here, so a list that was
 * stored wrong (a duplicate, the lead twice, a language that no longer exists,
 * one too many) is read the same, cleaned way everywhere.
 */
import { DEFAULT_BOOK_LANGUAGE_ID, getBookLanguage, isBookLanguageId, type BookLanguageId } from "../config/bookLanguages";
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
  if (kept.length === 0) {
    if (!previous?.names && !previous?.coverLines && !previous?.colors) return undefined;
    return {
      others: [],
      ...(previous.names ? { names: previous.names } : {}),
      ...(previous.coverLines ? { coverLines: previous.coverLines } : {}),
      ...(previous.colors ? { colors: previous.colors } : {}),
    };
  }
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
    ...(previous?.checked ? { checked: pickLanguages(previous.checked, kept) } : {}),
    ...(previous?.coverLines ? { coverLines: previous.coverLines } : {}),
    ...(previous?.cover ? { cover: previous.cover } : {}),
    // A language's chosen color is kept when it is taken off, so adding it back keeps it.
    ...(previous?.colors ? { colors: previous.colors } : {}),
  };
}

function pickLanguages<T>(record: Partial<Record<BookLanguageId, T>>, keep: readonly BookLanguageId[]): Partial<Record<BookLanguageId, T>> {
  return Object.fromEntries(Object.entries(record).filter(([lang]) => (keep as string[]).includes(lang))) as Partial<Record<BookLanguageId, T>>;
}

/** A language's name in the studio's English, without its region when the book has no other of its kind: "French", "English". */
export function languageName(lang: BookLanguageId): string {
  return getBookLanguage(lang).englishName.replace(/\s*\(.*\)\s*$/, "");
}

/** The small tag the editor shows beside a language's words: "DE", "EN", "FR". Never a flag. */
export function languageTag(lang: BookLanguageId): string {
  return lang.split("-")[0]!.toUpperCase();
}

/**
 * The other languages a new book starts with: those of the parent's most recent book with the same main
 * language (docs/MULTI_LANGUAGE.md, "A finished book in several languages"). A family whose last book
 * was German and English gets that pair again, one tap to remove.
 */
export function rememberedOthers(
  books: readonly { updatedAt: number; config: LanguageConfig }[],
  lead: BookLanguageId,
): BookLanguageId[] {
  const last = [...books]
    .filter((book) => leadLanguageOf(book.config) === lead)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
  return last ? otherLanguagesOf(last.config) : [];
}
