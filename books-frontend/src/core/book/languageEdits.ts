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
import { withTextBand } from "./textBand";
import type { BookLanguageId } from "../config/bookLanguages";
import type { LanguageChecked, LanguageLayoutId, Project, ScreenplayDoc, StoryLine, StoryStyleNote } from "../types";
import { getCursor } from "../versioning";
import { bookLanguagesOf, languagesSetting, leadLanguageOf, MAX_BOOK_LANGUAGES, nameIn, otherLanguagesOf } from "./bookLanguages";
import { renameInText } from "../guide/nameText";
import { withSpreads } from "./pageEdits";
import { reconcilePageWords } from "./pageWordsGate";
import { linesForPageText } from "./spreadLines";
import { isWaiting, joinLines, newLineId, plainLine, relineText, sameLine, splitLines, withLineText } from "./storyLines";
import { restampLines, type FollowRestamp } from "./languageScope";
import { styleSignature } from "./styleCard";
import { COVER_WORDS, coverWordLines, withCoverWordLines } from "./coverLanguages";
import { arrangePage, boundBoxesOf, isLayoutOwned, languageLayoutOf } from "./languageLayout";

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
      spreads.map((spread) => (spread.lines || !spread.text.trim() ? spread : { ...spread, lines: linesForPageText(spread.text, next.config, storyLines) })),
    );
  }
  // While no page is drawn, the strip for the words grows with the second language.
  return { ok: true, project: written(project, withTextBand(next)) };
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
  return { ok: true, project: written(project, withTextBand(next)) };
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
  // A new line still waiting for the lead counts as not written: it must say the same in both first.
  const unwritten = (docOf(project)?.spreads ?? [])
    .filter((spread) => spread.lines?.some((line) => (plainLine(line.text[lead]) && !plainLine(line.text[lang])) || isWaiting(line, lead)))
    .map((spread) => spread.id);
  // Once pages hold the words, they are the story: its lines are made again from theirs.
  const pageLines = (docOf(project)?.spreads ?? []).flatMap((spread) => spread.lines ?? []);
  const fromPages = pageLines.length > 0;
  const storyUnwritten =
    !fromPages && (project.config.storyLines ?? []).some((line) => (plainLine(line.text[lead]) && !plainLine(line.text[lang])) || isWaiting(line, lead));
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
  return { ok: true, project: arrangedAgain(written(project, next)) };
}

/**
 * The pages a language layout arranged (and no one rearranged since) laid out
 * again by it: after the lead changed, so the lead takes the lead's place.
 */
function arrangedAgain(project: Project): Project {
  const design = project.design;
  const doc = docOf(project);
  if (!design || !doc) return project;
  let pages = design.pages;
  let spreads = doc.spreads;
  for (const spread of doc.spreads) {
    const page = pages[spread.id];
    if (!page?.languageLayout || !spread.lines || !isLayoutOwned(page)) continue;
    const arranged = arrangePage(page, spread.lines, project.config, page.languageLayout.id);
    pages = { ...pages, [spread.id]: arranged.page };
    spreads = spreads.map((candidate) => (candidate.id === spread.id ? { ...candidate, lines: arranged.lines } : candidate));
  }
  if (pages === design.pages) return project;
  const next = withSpreads({ ...project, design: { ...design, pages } }, () => spreads);
  return written(project, next);
}

export interface LanguageLayoutEdit {
  project: Project;
  /** Pages the layout arranged. */
  arranged: string[];
  /** Pages the parent arranged themselves, left as they are (each can be laid out again). */
  kept: string[];
}

/**
 * The book with a language layout (`core/book/languageLayout.ts`): every page
 * the layout may arrange is arranged by it; a page the parent arranged keeps
 * its arrangement and is named in `kept`. `pageIds`: only those pages, laid
 * out again whoever arranged them ("Lay out again").
 */
export function withLanguageLayout(project: Project, layout: LanguageLayoutId, pageIds?: readonly string[]): LanguageLayoutEdit {
  const languages = project.config.languages ?? { others: [] };
  let next: Project =
    languages.layout === layout || pageIds ? project : { ...project, config: { ...project.config, languages: { ...languages, layout } } };
  const design = next.design;
  const doc = docOf(next);
  const arranged: string[] = [];
  const kept: string[] = [];
  if (design && doc) {
    let pages = design.pages;
    let spreads = doc.spreads;
    for (const spread of doc.spreads) {
      const page = pages[spread.id];
      if (!page || !spread.lines || boundBoxesOf(page).length === 0) continue;
      if (pageIds && !pageIds.includes(spread.id)) continue;
      if (!pageIds && !isLayoutOwned(page)) {
        kept.push(spread.id);
        continue;
      }
      const done = arrangePage(page, spread.lines, next.config, pageIds ? languageLayoutOf(next.config) : layout);
      pages = { ...pages, [spread.id]: done.page };
      spreads = spreads.map((candidate) => (candidate.id === spread.id ? { ...candidate, lines: done.lines } : candidate));
      arranged.push(spread.id);
    }
    if (pages !== design.pages) next = withSpreads({ ...next, design: { ...design, pages } }, () => spreads);
  }
  return { project: written(project, next), arranged, kept };
}

export interface LineInsert {
  /** The page; null for the story's lines (before the pages hold the words). */
  pageId: string | null;
  /** The line the new one follows; null puts it first. */
  after: string | null;
  lang: BookLanguageId;
  text: string;
  /** What comes between the line before and the new one: a verse row (`line`) or a new paragraph. Default: the line before's. */
  sep?: StoryLine["sep"];
  /** The new line's id, when the caller made it already (the page editor). */
  lineId?: string;
}

export type LineInserted =
  | { ok: true; project: Project; lineId: string; waiting: boolean }
  | { ok: false; reason: "noPage" | "noLine" | "noWords" | "language" };

/**
 * The book with a new line of the story, started in one of its languages
 * (`docs/MULTI_LANGUAGE.md`, "New lines"). In the lead it is a line like any
 * other and the other languages follow it; in another language it has words
 * only there and waits for the lead (`StoryLine.waiting`), which the
 * follow-up writes from it. Either way it is one new id in every language,
 * never a change to another line. The page shows it where the arrangement
 * puts it (the gate). Pure.
 */
export function withLineInserted(project: Project, insert: LineInsert): LineInserted {
  const lead = leadLanguageOf(project.config);
  if (!bookLanguagesOf(project.config).includes(insert.lang)) return { ok: false, reason: "language" };
  const text = insert.text.trim();
  if (!plainLine(text)) return { ok: false, reason: "noWords" };
  const id = insert.lineId ?? newLineId();
  const place = (lines: readonly StoryLine[]): StoryLine[] | null => {
    if (lines.some((line) => line.id === id)) return null;
    const index = insert.after === null ? -1 : lines.findIndex((line) => line.id === insert.after);
    if (insert.after !== null && index < 0) return null;
    const line: StoryLine = {
      id,
      text: { [insert.lang]: text },
      ...(insert.lang === lead ? {} : { waiting: insert.lang, made: { [insert.lang]: { from: "", hand: true } } }),
    };
    if (index < 0) return [{ ...line, sep: insert.sep ?? "paragraph" }, ...lines];
    const before = lines[index]!;
    const last = index === lines.length - 1;
    const between = insert.sep ?? before.sep ?? "paragraph";
    return [
      ...lines.slice(0, index),
      { ...before, sep: between },
      { ...line, ...(!last && before.sep ? { sep: before.sep } : {}) },
      ...lines.slice(index + 1),
    ];
  };
  let next: Project;
  if (insert.pageId === null) {
    const storyLines = project.config.storyLines;
    if (!storyLines) return { ok: false, reason: "noPage" };
    const placed = place(storyLines);
    if (!placed) return { ok: false, reason: "noLine" };
    next = { ...project, config: { ...project.config, storyLines: placed, storyText: joinLines(placed, lead) } };
  } else {
    const spread = docOf(project)?.spreads.find((candidate) => candidate.id === insert.pageId);
    if (!spread?.lines) return { ok: false, reason: "noPage" };
    const placed = place(spread.lines);
    if (!placed) return { ok: false, reason: "noLine" };
    next = withSpreads(project, (spreads) =>
      spreads.map((candidate) => (candidate.id === insert.pageId ? { ...candidate, lines: placed, text: joinLines(placed, lead) } : candidate)),
    );
  }
  return { ok: true, project: written(project, next), lineId: id, waiting: insert.lang !== lead };
}

/** Lines waiting for their lead, by page (null: the story's lines). */
export function waitingLinesOf(project: Project): { pageId: string | null; lineId: string; lang: BookLanguageId }[] {
  const lead = leadLanguageOf(project.config);
  const out: { pageId: string | null; lineId: string; lang: BookLanguageId }[] = [];
  for (const spread of docOf(project)?.spreads ?? []) {
    for (const line of spread.lines ?? []) if (isWaiting(line, lead)) out.push({ pageId: spread.id, lineId: line.id, lang: line.waiting! });
  }
  // Once pages hold the words, they are the story.
  if (out.length > 0 || (docOf(project)?.spreads ?? []).some((spread) => spread.lines?.length)) return out;
  for (const line of project.config.storyLines ?? []) if (isWaiting(line, lead)) out.push({ pageId: null, lineId: line.id, lang: line.waiting! });
  return out;
}

export interface LineTextWrite {
  /** The page; null for the story's lines (before the pages hold the words). */
  pageId: string | null;
  lineId: string;
  lang: BookLanguageId;
  text: string;
  by: "reader" | "translation";
  /**
   * What the lead said when this text was written (a translation). The write
   * is skipped when the lead has changed since: the line would read as up to
   * date while saying something the lead no longer says.
   */
  from?: string;
  /** The language `from` is in, when the text was written from another language than the lead. */
  fromLang?: BookLanguageId;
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
        .filter(
          (write) =>
            write.lineId === line.id && (write.from === undefined || sameLine(write.from, line.text[write.fromLang ?? lead])),
        )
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
  if (writes.some((write) => write.pageId === COVER_WORDS)) {
    next = withCoverWordLines(next, apply(coverWordLines(next), COVER_WORDS));
  }
  if (writes.some((write) => write.pageId !== null && write.pageId !== COVER_WORDS)) {
    next = withSpreads(next, (spreads) =>
      spreads.map((spread) => (spread.lines ? { ...spread, lines: apply(spread.lines, spread.id) } : spread)),
    );
  }
  return next === project ? project : written(project, next);
}

/** What a translation run returns, as `withBookTranslation` applies it (`pipeline/lineTranslate.ts`). */
export interface TranslationToApply {
  /** The language it was written from, when not the lead. */
  source?: BookLanguageId;
  writes: readonly LineTextWrite[];
  names?: Partial<Record<BookLanguageId, Record<string, string>>>;
  style?: StoryStyleNote;
  /** Each language's check from the run; a language whose pages all came back keeps its rhyme verdict. */
  checks?: readonly { lang: BookLanguageId; rhymes: LanguageChecked["rhymes"]; rhymeFaults: number; failed: readonly unknown[] }[];
}

/** All the words of one language, the book's lines in order (the pages', else the story's). */
export function languageWordsOf(project: Project, lang: BookLanguageId): string {
  const spreads = (docOf(project)?.spreads ?? []).filter((spread) => spread.lines && spread.lines.length > 0);
  const lines = spreads.length > 0 ? spreads.flatMap((spread) => spread.lines!) : (project.config.storyLines ?? []);
  return joinLines(lines, lang);
}

/** The signature `LanguageChecked.of` holds: a verdict applies while this matches. */
export function languageSignature(project: Project, lang: BookLanguageId): string {
  return styleSignature(languageWordsOf(project, lang));
}

/**
 * The book with a translation applied: the line writes (each dropped when the
 * lead has changed since it was written, or the language is gone), the new
 * names for the languages the book still has (a name the book already has for
 * that language wins: the parent may have chosen it meanwhile), and the style
 * note of own words.
 */
export function withBookTranslation(project: Project, result: TranslationToApply): Project {
  const writes = result.writes.filter((write) => write.by === "translation");
  let next = withLineTexts(project, writes);
  // Written from another language: that language's lines now agree with the new lead.
  const source = result.source;
  if (source && source !== leadLanguageOf(project.config)) {
    const ids = new Set(writes.map((write) => write.lineId));
    const lead = leadLanguageOf(next.config);
    const follow = (lines: StoryLine[]) =>
      lines.map((line) =>
        ids.has(line.id) && line.made?.[source]
          ? { ...line, made: { ...line.made, [source]: { ...line.made[source]!, from: line.text[lead] ?? "" } } }
          : line,
      );
    next = withSpreads(next, (spreads) => spreads.map((spread) => (spread.lines ? { ...spread, lines: follow(spread.lines) } : spread)));
    if (next.config.storyLines) next = { ...next, config: { ...next.config, storyLines: follow(next.config.storyLines) } };
    next = written(project, next);
  }
  const languages = next.config.languages;
  if (!languages) return next;
  const others = otherLanguagesOf(next.config);
  let names = languages.names;
  for (const [lang, fresh] of Object.entries(result.names ?? {}) as [BookLanguageId, Record<string, string>][]) {
    if (!others.includes(lang)) continue;
    const known = names?.[lang] ?? {};
    const added = Object.fromEntries(Object.entries(fresh).filter(([id, name]) => !known[id] && name.trim()));
    if (Object.keys(added).length > 0) names = { ...names, [lang]: { ...known, ...added } };
  }
  const style = result.style ?? languages.style;
  let checked = languages.checked;
  for (const check of result.checks ?? []) {
    if (!others.includes(check.lang) || check.failed.length > 0) continue;
    checked = { ...checked, [check.lang]: { of: languageSignature(next, check.lang), rhymes: check.rhymes, rhymeFaults: check.rhymeFaults } };
  }
  if (names === languages.names && style === languages.style && checked === languages.checked) return next;
  next = {
    ...next,
    config: {
      ...next.config,
      languages: { ...languages, ...(names ? { names } : {}), ...(style ? { style } : {}), ...(checked ? { checked } : {}) },
    },
  };
  return written(project, next);
}

/**
 * The book with lead edits that change nothing a translation says (a typo, a
 * rename carried across): the other languages made from what the lead said
 * before stay up to date (`book/languageScope.ts` → `restampLines`).
 */
export function withLinesRestamped(project: Project, restamps: readonly FollowRestamp[]): Project {
  if (restamps.length === 0) return project;
  const lead = leadLanguageOf(project.config);
  const was = (pageId: string | null) =>
    Object.assign({}, ...restamps.filter((restamp) => restamp.pageId === pageId).map((restamp) => restamp.was)) as Record<string, string>;
  let next = project;
  const story = was(null);
  if (project.config.storyLines && Object.keys(story).length > 0) {
    next = { ...next, config: { ...next.config, storyLines: restampLines(project.config.storyLines, story, lead) } };
  }
  if (restamps.some((restamp) => restamp.pageId !== null)) {
    next = withSpreads(next, (spreads) =>
      spreads.map((spread) => {
        const mine = was(spread.id);
        return spread.lines && Object.keys(mine).length > 0 ? { ...spread, lines: restampLines(spread.lines, mine, lead) } : spread;
      }),
    );
  }
  return next === project ? project : written(project, next);
}

/**
 * Every line in every language with a name swapped (`swap`), as a rename of a
 * person does: a name the parent gave is never translated, so it reads the
 * same in every language. What the other languages were made from is swapped
 * too, so a line that was up to date stays up to date. Not through the gate:
 * the rename's caller writes the book, and the store's write runs it.
 */
export function withLinesRenamed(project: Project, swap: (text: string) => string): Project {
  const rename = (lines: StoryLine[]): StoryLine[] =>
    lines.map((line) => {
      const text = Object.fromEntries(Object.entries(line.text).map(([lang, words]) => [lang, words === undefined ? words : swap(words)]));
      const made = line.made
        ? Object.fromEntries(Object.entries(line.made).map(([lang, mark]) => [lang, mark ? { ...mark, from: swap(mark.from) } : mark]))
        : undefined;
      return { ...line, text, ...(made ? { made } : {}) } as StoryLine;
    });
  let next = project;
  if (project.config.storyLines) next = { ...next, config: { ...next.config, storyLines: rename(project.config.storyLines) } };
  if (docOf(project)?.spreads.some((spread) => spread.lines)) {
    next = withSpreads(next, (spreads) => spreads.map((spread) => (spread.lines ? { ...spread, lines: rename(spread.lines) } : spread)));
  }
  return next;
}

/**
 * The book with a person, place or thing called something else in one
 * language other than the lead: the name is stored for that language and
 * every line in it says the new name (the parent's choice, kept as a hand
 * fix). The lead's names are the anchors' own (`guide/rename.ts`).
 */
export function withNameIn(project: Project, anchorId: string, lang: BookLanguageId, name: string): LanguageEdit {
  const lead = leadLanguageOf(project.config);
  if (lang === lead) return { ok: false, reason: "lead" };
  if (!otherLanguagesOf(project.config).includes(lang)) return { ok: false, reason: "missing" };
  const anchor = project.anchors?.find((candidate) => candidate.id === anchorId);
  const to = name.trim().slice(0, 80);
  if (!anchor || !to) return { ok: false, reason: "missing" };
  const from = nameIn(project.config, anchor, lang);
  if (from === to) return { ok: false, reason: "already" };
  const languages = project.config.languages!;
  let next: Project = {
    ...project,
    config: {
      ...project.config,
      languages: { ...languages, names: { ...languages.names, [lang]: { ...(languages.names?.[lang] ?? {}), [anchorId]: to } } },
    },
  };
  const writes: LineTextWrite[] = [];
  const collect = (lines: readonly StoryLine[] | undefined, pageId: string | null) => {
    for (const line of lines ?? []) {
      const before = line.text[lang];
      if (!before) continue;
      const after = renameInText(before, from, to);
      if (after !== before) writes.push({ pageId, lineId: line.id, lang, text: after, by: "reader" });
    }
  };
  collect(next.config.storyLines, null);
  for (const spread of docOf(next)?.spreads ?? []) collect(spread.lines, spread.id);
  next = writes.length > 0 ? withLineTexts(next, writes) : written(project, next);
  return { ok: true, project: next };
}

export type PageWordsInLanguage =
  | { ok: true; writes: LineTextWrite[] }
  | { ok: false; reason: "noLines" | "notFound" | "lineCount" | "same"; lines?: number };

/**
 * New words for one language of one page, as the reader asked in the chat, as
 * line writes by the reader (so they hold as hand fixes). With `from`, only
 * that word or phrase is replaced, in the first line that has it. Without, the
 * new words must have one piece per line of the page, so each lands on the
 * line it belongs to; a page of one line takes them whole. Never guesses which
 * line a piece is for.
 */
export function pageWordsInLanguage(
  project: Project,
  pageId: string,
  lang: BookLanguageId,
  words: string,
  from?: string,
): PageWordsInLanguage {
  const lines = docOf(project)?.spreads.find((spread) => spread.id === pageId)?.lines ?? [];
  const lead = leadLanguageOf(project.config);
  if (lines.length === 0) return { ok: false, reason: "noLines" };
  const write = (line: StoryLine, text: string): LineTextWrite => ({
    pageId,
    lineId: line.id,
    lang,
    text,
    by: "reader",
    // The lead it was written against: a write that lands after the lead changed is dropped.
    from: line.text[lead] ?? "",
  });
  if (from && from.trim()) {
    const needle = from.trim().toLowerCase();
    const line = lines.find((candidate) => plainLine(candidate.text[lang]).toLowerCase().includes(needle));
    if (!line) return { ok: false, reason: "notFound" };
    const text = plainLine(line.text[lang]);
    const at = text.toLowerCase().indexOf(needle);
    const next = `${text.slice(0, at)}${words}${text.slice(at + needle.length)}`;
    return sameLine(next, text) ? { ok: false, reason: "same" } : { ok: true, writes: [write(line, next)] };
  }
  const pieces = lines.length === 1 ? [{ text: words.trim() }] : splitLines(words);
  if (pieces.length !== lines.length) return { ok: false, reason: "lineCount", lines: lines.length };
  const writes = lines.flatMap((line, i) => (sameLine(pieces[i]!.text, line.text[lang]) ? [] : [write(line, pieces[i]!.text)]));
  return writes.length === 0 ? { ok: false, reason: "same" } : { ok: true, writes };
}
