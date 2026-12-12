/**
 * A language the reader named for a change to the book's words ("in the
 * German, call her Oma"), matched against the book's own languages only.
 * See docs/MULTI_LANGUAGE.md, "Who wins": a named language is changed alone.
 */
import { getBookLanguage, type BookLanguageId } from "../../../config/bookLanguages";
import { bookLanguagesOf, leadLanguageOf } from "../../../book/bookLanguages";
import { baseLanguage } from "../../../languages";
import type { Project } from "../../../types";

export type NamedLanguage =
  /** No language named: the usual scope rules apply. */
  | { kind: "unnamed" }
  | { kind: "lead"; lang: BookLanguageId; name: string }
  | { kind: "other"; lang: BookLanguageId; name: string }
  /** Named, but the book is not in it. */
  | { kind: "notInBook"; said: string };

const fold = (text: string) => text.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
/** "French (Canada)" → "french". */
const shortName = (name: string) => fold(name.replace(/\s*\(.*\)\s*$/, ""));

/** The ways a reader may name a language: its id, its base code, its English and own names, short and long. */
function namesFor(lang: BookLanguageId): string[] {
  const def = getBookLanguage(lang);
  return [lang, baseLanguage(lang), def.englishName, def.endonym, shortName(def.englishName), shortName(def.endonym)].map(fold);
}

export function namedBookLanguage(project: Project, said: string): NamedLanguage {
  const wanted = fold(said).replace(/^(the|in|im|in the|auf)\s+/, "");
  if (!wanted) return { kind: "unnamed" };
  const lead = leadLanguageOf(project.config);
  const match = bookLanguagesOf(project.config).find((lang) => namesFor(lang).includes(wanted));
  if (!match) return { kind: "notInBook", said: said.trim() };
  const name = getBookLanguage(match).englishName.replace(/\s*\(.*\)\s*$/, "");
  return match === lead ? { kind: "lead", lang: match, name } : { kind: "other", lang: match, name };
}
