/**
 * The checks in plain words, per language (docs/MULTI_LANGUAGE.md, "The text
 * editor"): what a parent who cannot read a language can still see. Read from
 * the book as it is now, so they are never stale: whether every line has words,
 * which follow the lead's current words, who the lead names that the language
 * does not, and, from the last translation run (`config.languages.checked`),
 * whether it rhymes while its words are still the ones that were checked.
 *
 * Pure.
 */
import type { BookLanguageId } from "../config/bookLanguages";
import type { Project, StoryLine } from "../types";
import { leadLanguageOf, otherLanguagesOf } from "./bookLanguages";
import { languageSignature } from "./languageEdits";
import { pageNumberOf } from "./pageRefs";
import { COVER_WORDS } from "./coverLanguages";
import { isLineCurrent, plainLine } from "./storyLines";
import { translateUnitsOf, unnamedOnPage } from "../pipeline/lineTranslate";

export interface LanguageStatus {
  lang: BookLanguageId;
  /** Pages (null: the story before pages) with a line that has no words in this language yet. */
  missing: (string | null)[];
  /** Pages with a line made from what the lead said before. */
  behind: (string | null)[];
  /** Per page, names the lead says there and this language does not. */
  unnamed: { pageId: string | null; names: string[] }[];
  /** From the last run, while the words are still the ones checked; unknown otherwise. */
  rhymes: "ok" | "fixed" | "open" | "off" | "none" | "unknown";
  /** Lines the parent changed by hand in this language. */
  handFixes: number;
}

const hasWords = (line: StoryLine, lang: BookLanguageId) => plainLine(line.text[lang]).trim().length > 0;

export function languageStatus(project: Project, lang: BookLanguageId): LanguageStatus {
  const lead = leadLanguageOf(project.config);
  const units = translateUnitsOf(project);
  const missing: (string | null)[] = [];
  const behind: (string | null)[] = [];
  const unnamed: LanguageStatus["unnamed"] = [];
  let handFixes = 0;
  for (const unit of units) {
    const leadLines = unit.lines.filter((line) => hasWords(line, lead));
    if (leadLines.some((line) => !hasWords(line, lang))) missing.push(unit.pageId);
    else if (leadLines.some((line) => !isLineCurrent(line, lang, lead))) behind.push(unit.pageId);
    handFixes += unit.lines.filter((line) => line.made?.[lang]?.hand).length;
    if (lang === lead) continue;
    const names = unnamedOnPage(project.config, project.anchors ?? [], unit, lang, project.config.languages?.names?.[lang], new Map());
    if (names.length > 0) unnamed.push({ pageId: unit.pageId, names });
  }
  const checked = project.config.languages?.checked?.[lang];
  const rhymes = checked && checked.of === languageSignature(project, lang) ? checked.rhymes : "unknown";
  return { lang, missing, behind, unnamed, rhymes, handFixes };
}

/** Every other language's status, in the book's order. */
export function languageStatuses(project: Project): LanguageStatus[] {
  return otherLanguagesOf(project.config).map((lang) => languageStatus(project, lang));
}

/** Page numbers of the pages named (none: the story, before pages). */
export function pageNumbersOf(project: Project, pageIds: readonly (string | null)[]): number[] {
  return [...new Set(pageIds.flatMap((id) => {
    const n = id ? pageNumberOf(project, id) : null;
    return n ? [n] : [];
  }))].sort((a, b) => a - b);
}

export type CheckPart =
  | { key: "writing" }
  /** `cover`: the cover's title or subtitle is among them. */
  | { key: "missing" | "behind"; pages: number[]; cover?: true }
  | { key: "allWritten" | "rhymes" | "rhymeOpen" | "rhymeOff" | "named" }
  | { key: "unnamed"; names: string[]; pages: number[] }
  | { key: "handFixes"; count: number };

export interface PlainCheck {
  /** Everything holds. */
  ok: boolean;
  /** In the order they are said: "Every line written · Rhymes on every page · Everyone named". The studio words them. */
  parts: CheckPart[];
}

/** The checks of one language as the parts the studio says in plain words. */
export function plainChecks(project: Project, status: LanguageStatus, writing = false): PlainCheck {
  const parts: CheckPart[] = [];
  let ok = true;
  if (writing) {
    parts.push({ key: "writing" });
    ok = false;
  } else if (status.missing.length > 0) {
    parts.push({ key: "missing", pages: pageNumbersOf(project, status.missing), ...(status.missing.includes(COVER_WORDS) ? { cover: true as const } : {}) });
    ok = false;
  } else if (status.behind.length > 0) {
    parts.push({ key: "behind", pages: pageNumbersOf(project, status.behind), ...(status.behind.includes(COVER_WORDS) ? { cover: true as const } : {}) });
    ok = false;
  } else parts.push({ key: "allWritten" });
  if (status.rhymes === "ok" || status.rhymes === "fixed") parts.push({ key: "rhymes" });
  else if (status.rhymes === "open") {
    parts.push({ key: "rhymeOpen" });
    ok = false;
  } else if (status.rhymes === "off") parts.push({ key: "rhymeOff" });
  if (status.unnamed.length === 0) parts.push({ key: "named" });
  else {
    const names = [...new Set(status.unnamed.flatMap((u) => u.names))];
    parts.push({ key: "unnamed", names, pages: pageNumbersOf(project, status.unnamed.map((u) => u.pageId)) });
    ok = false;
  }
  if (status.handFixes > 0) parts.push({ key: "handFixes", count: status.handFixes });
  return { ok, parts };
}
