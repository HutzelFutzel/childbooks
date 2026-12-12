/**
 * Which letters each of the studio's fonts can print, as coverage profiles
 * (`FontCoverageProfile` in `bookLanguages.ts`: western Latin, or extended
 * Latin with Turkish ı ş ğ, Polish ą ł ż and the like). Kept in core so the
 * print check and the chat read the same list the font picker does
 * (`ui/typography/fonts.ts`).
 */
import { getBookLanguage, type BookLanguageId, type FontCoverageProfile } from "./bookLanguages";

/**
 * Fonts without a latin-ext face, plus the two families imported latin-only
 * to avoid their much larger CJK payloads: id → family.
 */
export const WESTERN_ONLY_FONTS: Readonly<Record<string, string>> = {
  boogaloo: "Boogaloo",
  chewy: "Chewy",
  "comic-neue": "Comic Neue",
  gaegu: "Gaegu",
  "gochi-hand": "Gochi Hand",
  "homemade-apple": "Homemade Apple",
  schoolbell: "Schoolbell",
  "short-stack": "Short Stack",
  "cherry-bomb-one": "Cherry Bomb One",
  "m-plus-rounded-1c": "M PLUS Rounded 1c",
};

const WESTERN_ONLY_FAMILIES = new Set(Object.values(WESTERN_ONLY_FONTS));

/** The profiles a font (by family name) covers. A family the studio does not know is taken at its word. */
export function familyCoverage(family: string): readonly FontCoverageProfile[] {
  return WESTERN_ONLY_FAMILIES.has(family) ? ["western-latin"] : ["western-latin", "extended-latin"];
}

/** Whether a font (by family) prints every letter of every language given. */
export function familyCoversLanguages(family: string, langs: readonly BookLanguageId[]): boolean {
  const covers = familyCoverage(family);
  return langs.every((lang) => covers.includes(getBookLanguage(lang).fontProfile));
}
