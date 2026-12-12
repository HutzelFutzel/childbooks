/**
 * Changing which languages a book is in, as data (`docs/MULTI_LANGUAGE.md`).
 *
 * Every function here returns the book as one write leaves it, already through
 * the page-words gate, so a caller (the editor, a chat skill, the translation
 * step) can never leave a page showing a line it does not have, or missing one
 * it does. Nothing here translates: a new language's lines have no words until
 * the translation step writes them (`withLineTexts`), and are shown the moment
 * they do.
 *
 * Pure.
 */
import type { BookLanguageId } from "../config/bookLanguages";
import type { Project, ScreenplayDoc, StoryLine } from "../types";
import { getCursor } from "../versioning";
import { bookLanguagesOf, languagesSetting, leadLanguageOf, MAX_BOOK_LANGUAGES, otherLanguagesOf } from "./bookLanguages";
import { withSpreads } from "./pageEdits";
import { reconcilePageWords } from "./pageWordsGate";
import { joinLines, plainLine, relineText, withLineText } from "./storyLines";

export type LanguageEdit =
  | { ok: true; project: Project }
  | { ok: false; reason: "full" | "already" | "missing" | "lead" | "unwritten"; pages?: string[] };

function docOf(project: Project): ScreenplayDoc | null {
  return project.screenplay ? getCursor(project.screenplay).content : null;
}

/** Through the gate, as every write to the book is. */
function written(before: Project, after: Project): Project {
  return reconcilePageWords(before, after);
}

/**
 * Lines for a text, borrowing every other language's words from lines that
 * say the same in the lead (the story's lines, when the page plan made the
 * pages from them). Fresh ids, so a line repeated on two pages is two lines.
 */
function linesFor(text: string, lead: BookLanguageId, known: readonly StoryLine[]): StoryLine[] {
  const byLead = new Map(known.map((line) => [plainLine(line.text[lead]), line]));
  return relineText([], text, lead).map((line) => {
    const same = byLead.get(plainLine(line.text[lead]));
    if (!same) return line;
    return { ...line, text: { ...same.text, [lead]: line.text[lead] }, ...(same.made ? { made: same.made } : {}) };
  });
}

/**
 * The book with one more language. The story and every page with words get
 * lines (the page's box is bound row by row by the gate); the new language's
 * lines stay without words until they are written. Words this language had
 * before it was taken off come back with it, current or not.
 */
export function withLanguageAdded(project: Project, lang: BookLanguageId): LanguageEdit {
  const lead = leadLanguageOf(project.config);
  const others = otherLanguagesOf(project.config);
  if (lang === lead || others.includes(lang)) return { ok: false, reason: "already" };
  if (others.length >= MAX_BOOK_LANGUAGES - 1) return { ok: false, reason: "full" };
  const storyLines = project.config.storyLines ?? relineText([], project.config.storyText ?? "", lead);
  let next: Project = {
    ...project,
    config: {
      ...project.config,
      languages: languagesSetting(lead, [...others, lang], project.config.languages),
      storyLines,
    },
  };
  if (docOf(next)?.spreads.some((spread) => !spread.lines && spread.text.trim())) {
    next = withSpreads(next, (spreads) =>
      spreads.map((spread) => (spread.lines || !spread.text.trim() ? spread : { ...spread, lines: linesFor(spread.text, lead, storyLines) })),
    );
  }
  return { ok: true, project: written(project, next) };
}

/**
 * The book without one of its other languages. Its words leave every page;
 * they stay in the lines (and its names in the setting), never shown, so
 * adding the language back is instant and free.
 */
export function withLanguageRemoved(project: Project, lang: BookLanguageId): LanguageEdit {
  const lead = leadLanguageOf(project.config);
  if (lang === lead) return { ok: false, reason: "lead" };
  const others = otherLanguagesOf(project.config);
  if (!others.includes(lang)) return { ok: false, reason: "missing" };
  const next: Project = {
    ...project,
    config: { ...project.config, languages: languagesSetting(lead, others.filter((other) => other !== lang), project.config.languages) },
  };
  return { ok: true, project: written(project, next) };
}

/**
 * The book led by another of its languages. Nothing is translated and no word
 * moves between languages: the plan's text and `storyText` become the new
 * lead's lines, and the old lead becomes a language that follows, current with
 * what the new lead says now. Refused while any line has no words in the new
 * lead yet (those pages are named).
 */
export function withLeadLanguage(project: Project, lang: BookLanguageId): LanguageEdit {
  const lead = leadLanguageOf(project.config);
  if (lang === lead) return { ok: false, reason: "already" };
  const others = otherLanguagesOf(project.config);
  if (!others.includes(lang)) return { ok: false, reason: "missing" };
  const unwritten = (docOf(project)?.spreads ?? [])
    .filter((spread) => spread.lines?.some((line) => plainLine(line.text[lead]) && !plainLine(line.text[lang])))
    .map((spread) => spread.id);
  // Once pages hold the words, they are the story: its lines are made again from theirs.
  const pageLines = (docOf(project)?.spreads ?? []).flatMap((spread) => spread.lines ?? []);
  const fromPages = pageLines.length > 0;
  const storyUnwritten = !fromPages && (project.config.storyLines ?? []).some((line) => plainLine(line.text[lead]) && !plainLine(line.text[lang]));
  if (unwritten.length > 0 || storyUnwritten) return { ok: false, reason: "unwritten", pages: unwritten };

  const swap = (line: StoryLine): StoryLine => {
    const { [lang]: _newLead, ...made } = line.made ?? {};
    void _newLead;
    return { ...line, made: { ...made, [lead]: { from: line.text[lang] ?? "" } } };
  };
  const storyLines = fromPages
    ? pageLines.map((line, index) => swap({ ...line, sep: index === pageLines.length - 1 ? undefined : line.sep ?? "paragraph" }))
    : project.config.storyLines?.map(swap);
  let next: Project = {
    ...project,
    config: {
      ...project.config,
      contentLocale: lang,
      languages: languagesSetting(lang, [lead, ...others.filter((other) => other !== lang)], project.config.languages),
      ...(storyLines ? { storyLines, storyText: joinLines(storyLines, lang) } : {}),
    },
  };
  next = withSpreads(next, (spreads) =>
    spreads.map((spread) => {
      if (!spread.lines) return spread;
      const lines = spread.lines.map(swap);
      return { ...spread, lines, text: joinLines(lines, lang) };
    }),
  );
  return { ok: true, project: written(project, next) };
}

export interface LineTextWrite {
  /** The page; null for the story's lines (before the pages hold the words). */
  pageId: string | null;
  lineId: string;
  lang: BookLanguageId;
  text: string;
  by: "reader" | "translation";
}

/**
 * The book with new words for lines, as the translation step or the editor
 * writes them. A write for a line or a language the book does not have is
 * skipped (the line may have gone while it was being written). The gate then
 * shows each where it belongs.
 */
export function withLineTexts(project: Project, writes: readonly LineTextWrite[]): Project {
  const lead = leadLanguageOf(project.config);
  const langs = bookLanguagesOf(project.config);
  const apply = (lines: StoryLine[], pageId: string | null): StoryLine[] => {
    const mine = writes.filter((write) => write.pageId === pageId && langs.includes(write.lang));
    if (mine.length === 0) return lines;
    return lines.map((line) =>
      mine
        .filter((write) => write.lineId === line.id)
        .reduce((current, write) => withLineText(current, write.lang, write.text, lead, write.by), line),
    );
  };
  let next = project;
  if (project.config.storyLines && writes.some((write) => write.pageId === null)) {
    const storyLines = apply(project.config.storyLines, null);
    next = {
      ...next,
      config: { ...next.config, storyLines, storyText: joinLines(storyLines, lead) },
    };
  }
  if (writes.some((write) => write.pageId !== null)) {
    next = withSpreads(next, (spreads) =>
      spreads.map((spread) => (spread.lines ? { ...spread, lines: apply(spread.lines, spread.id) } : spread)),
    );
  }
  return next === project ? project : written(project, next);
}
