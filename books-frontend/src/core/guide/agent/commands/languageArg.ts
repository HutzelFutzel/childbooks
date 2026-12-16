/**
 * A language the reader named for a change to the book's words ("in the
 * German, call her Oma"), matched against the book's own languages only.
 * See docs/MULTI_LANGUAGE.md, "Who wins": a named language is changed alone.
 */
import { getBookLanguage, type BookLanguageId } from "../../../config/bookLanguages";
import { bookLanguagesOf, isMultiLanguage, leadLanguageOf } from "../../../book/bookLanguages";
import { coverLineIn, withCoverLine, type CoverLineId } from "../../../book/coverLanguages";
import type { CommandResult } from "../types";
import { beat } from "./shared";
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

export const coverLanguageArg = {
  name: "language",
  kind: "text",
  required: false,
  hint: "only when the reader names one of the book's other languages ('the English title is …'); otherwise leave empty",
} as const;

/**
 * A title or subtitle the reader gave for one of the book's other languages:
 * a hand fix of that language's cover line (`withCoverLine`), so the lead's
 * words and the other languages stay as they are. Null when no other language
 * is named: the lead's line changes the usual way.
 */
export function otherLanguageCoverLine(
  project: Project,
  args: Record<string, string>,
  id: CoverLineId,
  text: string,
): CommandResult | null {
  const said = (args.language ?? "").trim();
  if (!said || !isMultiLanguage(project.config)) return null;
  const named = namedBookLanguage(project, said);
  if (named.kind === "unnamed" || named.kind === "lead") return null;
  if (named.kind === "notInBook") return { kind: "invalid", reason: `This book isn't in ${named.said}.`, say: true };
  if (coverLineIn(project, id, named.lang) === text) return { kind: "noop", beat: beat("alreadyThat") };
  const part = id === "title" ? "Title" : "Subtitle";
  return {
    kind: "write",
    project: withCoverLine(project, id, named.lang, text),
    languageOnly: true,
    beat: beat("done", undefined, text ? { mustSay: [text], receipt: `${part} in ${named.name}: ${text}` } : { receipt: `${part} in ${named.name} removed` }),
    view: "pages",
  };
}
