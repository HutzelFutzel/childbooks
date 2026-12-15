/**
 * The language packs, and the one way to read them: `languagePack(locale)`.
 *
 * A locale without a pack of its own gets the English pack, marked
 * `fallback`, so a new book language works from the first day and the check
 * (`yarn check:languages`) says what is missing.
 */
import type { LanguageCraft, LanguagePack } from "./types";
import { en } from "./en";
import { de } from "./de";
import { fr } from "./fr";
import { nl } from "./nl";
import { tr } from "./tr";
import { pl } from "./pl";
import { es } from "./es";
import { it } from "./it";
import { pt } from "./pt";

export type { LanguagePack, LanguageCraft, LanguageVerse, LanguageExample, LanguageWords, PackReview, VerseSystem } from "./types";

export const LANGUAGE_PACKS: Readonly<Record<string, LanguagePack>> = Object.freeze({ en, de, fr, nl, tr, pl, es, it, pt });

export interface ResolvedLanguagePack extends LanguagePack {
  /** The full locale it was asked for (`pt-BR`). */
  locale: string;
  /** No pack for this language: the English one stands in. */
  fallback: boolean;
}

/** The base language of a locale: "pt-BR" → "pt". */
export function baseLanguage(locale: string | null | undefined): string {
  return (locale ?? "en").trim().toLowerCase().split(/[-_]/)[0] || "en";
}

export function hasLanguagePack(locale: string | null | undefined): boolean {
  return Object.prototype.hasOwnProperty.call(LANGUAGE_PACKS, baseLanguage(locale));
}

const cache = new Map<string, ResolvedLanguagePack>();

/** The pack for a book's language, with the region's additions folded in. */
export function languagePack(locale: string | null | undefined): ResolvedLanguagePack {
  const key = (locale ?? "en-US").trim() || "en-US";
  const hit = cache.get(key);
  if (hit) return hit;
  const base = LANGUAGE_PACKS[baseLanguage(key)];
  const pack = base ?? en;
  const region = Object.entries(pack.regions ?? {}).find(([id]) => id.toLowerCase() === key.toLowerCase())?.[1];
  const craft: LanguageCraft = region
    ? {
        ...pack.craft,
        // A region adds to its language's lists; it never takes a warning away.
        stockPhrases: [...pack.craft.stockPhrases, ...(region.stockPhrases ?? [])],
        fillerWords: [...pack.craft.fillerWords, ...(region.fillerWords ?? [])],
        wornTitles: [...pack.craft.wornTitles, ...(region.wornTitles ?? [])],
      }
    : pack.craft;
  const resolved: ResolvedLanguagePack = { ...pack, craft, locale: key, fallback: !base };
  cache.set(key, resolved);
  return resolved;
}
