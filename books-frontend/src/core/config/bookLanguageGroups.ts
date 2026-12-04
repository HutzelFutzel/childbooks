/**
 * Book languages as people choose them: a language first, then where it is
 * read. "English" is one choice with US, UK, Canada and Australia inside it;
 * moving between those adapts spelling and words, it does not translate.
 *
 * Pure: the menu (`ui/guide/book/StoryLanguageMenu.tsx`) groups whatever
 * languages are switched on, so a language with one region shows no regions.
 */
import type { BookLanguageDefinition } from "./bookLanguages";

export interface BookLanguageGroup {
  /** The language without its region: "en", "pt". */
  code: string;
  /** The language's own name: "Deutsch". */
  endonym: string;
  /** Its English name without a region: "German". */
  englishName: string;
  /** The regions it is offered in, in catalog order; at least one. */
  variants: BookLanguageDefinition[];
}

export function languageCode(id: string): string {
  return id.split("-")[0]!.toLowerCase();
}

/** "Portuguese (Brazil)" → "Portuguese". */
function bareName(englishName: string): string {
  return englishName.replace(/\s*\(.*\)\s*$/u, "").trim();
}

/** Group languages by language, keeping the catalog's order of first appearance. */
export function groupBookLanguages(languages: readonly BookLanguageDefinition[]): BookLanguageGroup[] {
  const groups = new Map<string, BookLanguageGroup>();
  for (const language of languages) {
    const code = languageCode(language.id);
    const group = groups.get(code);
    if (group) group.variants.push(language);
    else groups.set(code, { code, endonym: language.endonym, englishName: bareName(language.englishName), variants: [language] });
  }
  return [...groups.values()];
}

function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/**
 * Whether a typed query finds a group: by its own name, its English name, a
 * region's name or code ("brasil", "spanish", "uk", "deu"). Every word typed
 * has to match the start of a word somewhere.
 */
export function groupMatches(group: BookLanguageGroup, query: string): boolean {
  const words = fold(query).split(/\s+/u).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = [
    group.endonym,
    group.englishName,
    group.code,
    ...group.variants.flatMap((variant) => [variant.region, variant.regionShort, variant.englishName, variant.id]),
  ]
    .map(fold)
    .flatMap((text) => text.split(/[\s()\-/]+/u))
    .filter(Boolean);
  return words.every((word) => haystack.some((candidate) => candidate.startsWith(word)));
}

/**
 * The region a language opens on: the one the book is in, else one already
 * written (up to date first), else the reader's likely region, else the first.
 */
export function preferredVariant(
  group: BookLanguageGroup,
  options: { current: string; likely?: string | null; status: (id: string) => "here" | "current" | "stale" | "none" },
): BookLanguageDefinition {
  const { variants } = group;
  return (
    variants.find((variant) => variant.id === options.current) ??
    variants.find((variant) => options.status(variant.id) === "current") ??
    variants.find((variant) => options.status(variant.id) === "stale") ??
    variants.find((variant) => variant.id === options.likely) ??
    variants[0]!
  );
}
