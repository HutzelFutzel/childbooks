"use client";

/**
 * The book's languages, as the studio changes them (docs/MULTI_LANGUAGE.md,
 * "Adding and removing languages"): add, remove, make lead, rhyme or stay
 * close, write a language again, and "what it says". The editor's chips and
 * the chat's skills both call these, so the result and the Undo are the same.
 *
 * Each action is one Undo step: adding a language and the words written into
 * it afterwards are one change (`amendStructural`). The writes here are quiet
 * (`quietWrites`): the follow-up runner (`languageFollow.ts`) is for edits to
 * the words, not for languages coming and going.
 */
import { create } from "zustand";
import type { BookLanguageId } from "../core/config/bookLanguages";
import { bookLanguagesOf, languageName, leadLanguageOf, otherLanguagesOf } from "../core/book/bookLanguages";
import {
  withBookTranslation,
  withLanguageAdded,
  withLanguageLayout,
  withLanguageRemoved,
  withLeadLanguage,
  withLineInserted,
  type LanguageEdit,
  type LineInsert,
} from "../core/book/languageEdits";
import { languageLayoutOf, withLanguageMoved, type LanguagePlace } from "../core/book/languageLayout";
import { withPageWordsSmaller } from "../core/book/pageOverflow";
import { fontGaps, withFontSwapped } from "../core/book/bookFonts";
import { pageNumbersOf } from "../core/book/languageChecks";
import { languagesNotWritten, translateUnitsOf, flatLine } from "../core/pipeline/lineTranslate";
import type { LanguageLayoutId, LanguageRhymeMode, Project } from "../core/types";
import { bookBackTranslateRemote, bookTranslateRemote } from "../platform/aiClient";
import { useBookHistory } from "./bookHistory";
import { useEditStage } from "./editStage";
import { editEventFor } from "../core/guide/edit/events";
import { quietWrites, useProjectsStore } from "./projectsStore";
import { withCoverLanguages } from "../core/book/coverLanguages";
import { fadesOnPaper, withLanguageColor, withoutLanguageHandColors } from "../core/book/languageColors";

/**
 * `notWritten`: a language whose words this action set out to write and could
 * not (every call failed, nothing changed). The caller says so plainly and
 * points to "Write it again" in the language's menu; the action itself (adding
 * the language, its rhyme) may still have happened.
 */
export type LanguageActionResult =
  | { ok: true; message: string; changeId: string | null; notWritten?: BookLanguageId }
  | { ok: false; message: string; notWritten?: BookLanguageId };

interface Says {
  /** What the line said in its language when this was made: kept until it changes. */
  of: string;
  says: string;
}

interface BookLanguagesState {
  /** Languages being written now, per book. */
  writing: Record<string, BookLanguageId[]>;
  /** "What it says", per book and language, by line id. In memory: cheap to ask again after a reload. */
  says: Record<string, Partial<Record<BookLanguageId, Record<string, Says>>>>;
  /** Languages whose "what it says" is being made, per book. */
  explaining: Record<string, BookLanguageId[]>;
  addLanguage: (lang: BookLanguageId, options?: { rhyme?: LanguageRhymeMode }) => Promise<LanguageActionResult>;
  removeLanguage: (lang: BookLanguageId) => Promise<LanguageActionResult>;
  makeLead: (lang: BookLanguageId) => Promise<LanguageActionResult>;
  setRhymeMode: (lang: BookLanguageId, mode: LanguageRhymeMode) => Promise<LanguageActionResult>;
  /** Write what is missing or behind in a language (or all of it, `force`). Folded into `changeId` when given. */
  writeLanguage: (lang: BookLanguageId, options?: { force?: boolean; changeId?: string | null }) => Promise<LanguageActionResult>;
  /** Make "what it says" for a language's lines that do not have it yet. */
  explain: (lang: BookLanguageId, readerLocale: string) => Promise<LanguageActionResult>;
  /** Choose where each language goes on the pages; pages the parent arranged keep their arrangement. */
  setLayout: (layout: LanguageLayoutId) => Promise<LanguageActionResult & { kept?: string[] }>;
  /** Lay pages out again with the book's layout, whoever arranged them. */
  layOutAgain: (pageIds: readonly string[]) => Promise<LanguageActionResult>;
  /** One language's lines on a page into a box of their own, or back beside the main language. */
  moveLanguage: (pageId: string, lang: BookLanguageId, place: LanguagePlace) => Promise<LanguageActionResult>;
  /** A font that cannot print one of the book's languages swapped for one that can, everywhere it prints. */
  switchFont: (from: string, to: string) => Promise<LanguageActionResult>;
  /** The front cover shows all the book's languages, or the main one only. */
  setCoverLanguages: (cover: "all" | "lead") => Promise<LanguageActionResult>;
  /** One language's words in their own color on every page (null: back to its default tone). */
  setLanguageColor: (lang: BookLanguageId, color: string | null) => Promise<LanguageActionResult>;
  /** A too-full page's words a little smaller, never below the reading size (`pageOverflow.ts`). */
  smallerWords: (pageId: string, toPct: number) => Promise<LanguageActionResult>;
  /**
   * A new line of the story, started in any of the book's languages
   * (`withLineInserted`). Not quiet: the follow-up runner writes it in the
   * other languages (from that language when it is not the lead).
   */
  insertLine: (insert: LineInsert, options?: { label?: string }) => Promise<LanguageActionResult & { lineId?: string }>;
}

const live = (): Project | null => useProjectsStore.getState().current() ?? null;

const EXPLAINED_KEY = "childbooks.languagesExplained.v1";

/** The first time a parent adds a second language (to any book), the guide explains it once in the chat. */
function explainOnce(): void {
  try {
    if (typeof localStorage === "undefined" || localStorage.getItem(EXPLAINED_KEY)) return;
    localStorage.setItem(EXPLAINED_KEY, "1");
  } catch {
    return;
  }
  const book = live();
  if (!book) return;
  const others = otherLanguagesOf(book.config).map(languageName);
  void import("./chatStudio").then(({ useChatStudio }) =>
    useChatStudio.getState().say(
      [{ key: "languagesExplained", priority: "result", vars: { language: languageName(leadLanguageOf(book.config)), what: others.join(" and ") } }],
      { unprompted: true, marks: ["languagesExplained"] },
    ),
  );
}

const REFUSED: Record<Extract<LanguageEdit, { ok: false }>["reason"], (name: string) => string> = {
  full: () => "A book holds three languages at most. Take one off first.",
  already: (name) => `The book is already in ${name}.`,
  missing: (name) => `The book isn't in ${name}.`,
  lead: (name) => `${name} is the main language. Make another one the main language first.`,
  unwritten: (name) => `${name} isn't written on every page yet. Once it is, it can be the main language.`,
};

const INSERT_REFUSED: Record<Extract<ReturnType<typeof withLineInserted>, { ok: false }>["reason"], (name: string) => string> = {
  noPage: () => "That page has no words to add a line to yet.",
  noLine: () => "I couldn't find the line to put it after.",
  noWords: () => "A new line needs some words.",
  language: (name) => `The book isn't in ${name}.`,
};

/** Nothing got written in `lang`: the plain words, with the way to try again (the studio shows its own copy, `guide.languages.writeFailed`). */
const notWrittenIn = (lang: BookLanguageId): { ok: false; message: string; notWritten: BookLanguageId } => {
  const name = languageName(lang);
  return { ok: false, message: `writing ${name} didn't work this time. Try again with "Write it again" in the ${name} menu.`, notWritten: lang };
};

const toggle = (list: readonly BookLanguageId[] | undefined, lang: BookLanguageId, on: boolean) =>
  on ? [...new Set([...(list ?? []), lang])] : (list ?? []).filter((one) => one !== lang);

export const LAYOUT_NAMES: Record<LanguageLayoutId, string> = {
  paragraphs: "paragraph by paragraph",
  sentences: "sentence by sentence",
  facing: "side by side",
  "main-subtitle": "main language with the others below",
};

/** Rearrange the pages (reflow on their text, docs/MOTION.md) as one quiet write and one Undo step. */
async function rearrange(label: string, change: (book: Project) => Project | null, motion: "reflow" | "property" | null = "reflow"): Promise<{ ok: true; changeId: string | null } | { ok: false; message: string }> {
  const before = live();
  if (!before) return { ok: false, message: "Open a book first." };
  useEditStage.getState().capture();
  await quietWrites(() => useProjectsStore.getState().patchCurrent((latest) => change(latest) ?? latest));
  const after = live();
  const changed = Boolean(after && after !== before);
  const edit = changed && motion
    ? editEventFor({ id: `${Date.now()}:layout`, motion: { kind: motion, part: "pageText" }, source: { skill: motion === "property" ? "setTextColor" : "setLanguageLayout" }, before, after: after!, label })
    : null;
  useEditStage.getState().play(edit ? [edit] : []);
  if (!changed) return { ok: true, changeId: null };
  const entry = useBookHistory.getState().recordStructural({ projectId: after!.id, source: "editor", label, before, after: after!, pages: ["*"] });
  return { ok: true, changeId: entry?.id ?? null };
}

/** Apply a language edit to the live book as one quiet write and one Undo step. */
async function changeLanguages(
  label: string,
  edit: (book: Project) => LanguageEdit,
  name: string,
): Promise<{ ok: true; changeId: string | null } | { ok: false; message: string }> {
  const before = live();
  if (!before) return { ok: false, message: "Open a book first." };
  const first = edit(before);
  if (!first.ok) return { ok: false, message: REFUSED[first.reason](name) };
  let refused: string | null = null;
  await quietWrites(() =>
    useProjectsStore.getState().patchCurrent((latest) => {
      const result = edit(latest);
      if (!result.ok) {
        refused = REFUSED[result.reason](name);
        return latest;
      }
      return result.project;
    }),
  );
  if (refused) return { ok: false, message: refused };
  const after = live();
  if (!after || after === before) return { ok: true, changeId: null };
  const entry = useBookHistory.getState().recordStructural({ projectId: after.id, source: "editor", label, before, after, pages: ["*"] });
  return { ok: true, changeId: entry?.id ?? null };
}

export const useBookLanguages = create<BookLanguagesState>((set, get) => ({
  writing: {},
  says: {},
  explaining: {},

  addLanguage: async (lang, options = {}) => {
    const name = languageName(lang);
    const rhyme = options.rhyme;
    const changed = await changeLanguages(
      `Added ${name}`,
      (book) => {
        const added = withLanguageAdded(book, lang);
        if (!added.ok || !rhyme) return added;
        const languages = added.project.config.languages!;
        return {
          ok: true,
          project: { ...added.project, config: { ...added.project.config, languages: { ...languages, rhyme: { ...languages.rhyme, [lang]: rhyme } } } },
        };
      },
      name,
    );
    if (!changed.ok) return changed;
    explainOnce();
    // The words fill in as they are written; adding a language back that kept its words writes only what changed since.
    const wrote = await get().writeLanguage(lang, { changeId: changed.changeId });
    // A font without this language's letters is named at once; the Story tab offers the nearest one that has them.
    const now = live();
    const gap = now ? fontGaps(now).find((one) => one.langs.includes(lang)) : undefined;
    const fontNote = gap ? ` ${gap.family} has no letters for ${name}: the Story tab offers a similar font that does.` : "";
    return wrote.ok
      ? { ok: true, message: `Added ${name}. ${wrote.message}${fontNote}`, changeId: changed.changeId }
      : { ok: true, message: `Added ${name}, but ${wrote.message}${fontNote}`, changeId: changed.changeId, ...(wrote.notWritten ? { notWritten: wrote.notWritten } : {}) };
  },

  removeLanguage: async (lang) => {
    const name = languageName(lang);
    const changed = await changeLanguages(`Took ${name} off`, (book) => withLanguageRemoved(book, lang), name);
    if (!changed.ok) return changed;
    return { ok: true, message: `Took ${name} off the book. Its words are kept, so adding it back is free.`, changeId: changed.changeId };
  },

  makeLead: async (lang) => {
    const name = languageName(lang);
    const changed = await changeLanguages(`${name} is the main language`, (book) => withLeadLanguage(book, lang), name);
    if (!changed.ok) return changed;
    return { ok: true, message: `${name} is the main language now. Changes flow from it to the others.`, changeId: changed.changeId };
  },

  setRhymeMode: async (lang, mode) => {
    const name = languageName(lang);
    const book = live();
    if (!book) return { ok: false, message: "Open a book first." };
    if (!otherLanguagesOf(book.config).includes(lang)) return { ok: false, message: REFUSED.missing(name) };
    if ((book.config.languages?.rhyme?.[lang] ?? "rhyme") === mode) {
      return { ok: true, message: mode === "rhyme" ? `${name} already rhymes.` : `${name} already stays close to the words.`, changeId: null };
    }
    const changed = await changeLanguages(
      mode === "rhyme" ? `${name} rhymes` : `${name} stays close`,
      (latest) => {
        const languages = latest.config.languages;
        if (!languages || !otherLanguagesOf(latest.config).includes(lang)) return { ok: false, reason: "missing" };
        return { ok: true, project: { ...latest, config: { ...latest.config, languages: { ...languages, rhyme: { ...languages.rhyme, [lang]: mode } } } } };
      },
      name,
    );
    if (!changed.ok) return changed;
    // The whole language is written again the new way; hand fixes are kept unless the lead moved under them.
    const wrote = await get().writeLanguage(lang, { force: true, changeId: changed.changeId });
    const how = mode === "rhyme" ? `${name} rhymes now.` : `${name} stays close to the words now.`;
    return wrote.ok
      ? { ok: true, message: how, changeId: changed.changeId }
      : { ok: false, message: `${how.replace(" now.", "")}, but ${wrote.message}`, ...(wrote.notWritten ? { notWritten: wrote.notWritten } : {}) };
  },

  writeLanguage: async (lang, options = {}) => {
    const book = live();
    if (!book) return { ok: false, message: "Open a book first." };
    const name = languageName(lang);
    if (!otherLanguagesOf(book.config).includes(lang)) return { ok: false, message: REFUSED.missing(name) };
    if (translateUnitsOf(book).length === 0) return { ok: true, message: `${name} is written as soon as the story is.`, changeId: null };
    const id = book.id;
    set((state) => ({ writing: { ...state.writing, [id]: toggle(state.writing[id], lang, true) } }));
    try {
      const result = await bookTranslateRemote(book, { targets: [lang], ...(options.force ? { force: true } : {}) });
      // Every call failed and nothing was written (the server records the run as failed): say so, and how to try again.
      if (result.outcome === "failed" || languagesNotWritten(result).includes(lang)) return notWrittenIn(lang);
      const before = live();
      if (!before || before.id !== id) return { ok: false, message: "the book changed before the words were ready." };
      // The language writes in where it shows: the pages once they exist, else the story (docs/MOTION.md).
      useEditStage.getState().capture();
      await quietWrites(() => useProjectsStore.getState().patchCurrent((latest) => withBookTranslation(latest, result)));
      const after = live();
      const edit =
        after && after !== before
          ? editEventFor({ id: `${Date.now()}:${lang}`, motion: { kind: "words", part: after.design ? "pageWords" : "story" }, source: { skill: "addLanguage" }, before, after, label: `Wrote the ${name}` })
          : null;
      useEditStage.getState().play(edit ? [edit] : []);
      if (after && after !== before) {
        const history = useBookHistory.getState();
        const folded = options.changeId ? history.amendStructural(id, options.changeId, after) : false;
        if (!folded) history.recordStructural({ projectId: id, source: "editor", label: `Wrote the ${name}`, before, after, pages: ["*"] });
      }
      const failed = result.checks.find((check) => check.lang === lang)?.failed ?? [];
      if (failed.length > 0) return { ok: false, message: `some pages couldn't be written in ${name}. Try again in a moment.` };
      return { ok: true, message: `${name} is written.`, changeId: options.changeId ?? null };
    } catch {
      return notWrittenIn(lang);
    } finally {
      set((state) => ({ writing: { ...state.writing, [id]: toggle(state.writing[id], lang, false) } }));
    }
  },

  setLayout: async (layout) => {
    const book = live();
    if (!book) return { ok: false, message: "Open a book first." };
    let kept: string[] = [];
    const done = await rearrange(`Languages ${LAYOUT_NAMES[layout]}`, (latest) => {
      const edit = withLanguageLayout(latest, layout);
      kept = edit.kept;
      return edit.project;
    });
    if (!done.ok) return done;
    const pages = pageNumbersOf(live() ?? book, kept);
    const keptNote = pages.length > 0 ? ` ${pages.length === 1 ? "Page" : "Pages"} ${pages.join(", ")} kept your own arrangement.` : "";
    return { ok: true, message: `The languages are ${LAYOUT_NAMES[layout]} now.${keptNote}`, changeId: done.changeId, kept };
  },

  layOutAgain: async (pageIds) => {
    const book = live();
    if (!book) return { ok: false, message: "Open a book first." };
    const done = await rearrange("Laid out again", (latest) => withLanguageLayout(latest, languageLayoutOf(latest.config), pageIds).project);
    if (!done.ok) return done;
    const pages = pageNumbersOf(live() ?? book, [...pageIds]);
    return { ok: true, message: `Laid out ${pages.length === 1 ? `page ${pages[0]}` : `pages ${pages.join(", ")}`} again.`, changeId: done.changeId };
  },

  moveLanguage: async (pageId, lang, place) => {
    const book = live();
    if (!book) return { ok: false, message: "Open a book first." };
    const name = languageName(lang);
    const [number] = pageNumbersOf(book, [pageId]);
    let moved = false;
    const done = await rearrange(place === "own-box" ? `${name} in its own box` : `${name} beside the main language`, (latest) => {
      const page = latest.design?.pages[pageId];
      if (!page || !latest.design) return null;
      const next = withLanguageMoved(page, lang, place, leadLanguageOf(latest.config));
      if (!next) return null;
      moved = true;
      return { ...latest, design: { ...latest.design, pages: { ...latest.design.pages, [pageId]: next } } };
    });
    if (!done.ok) return done;
    if (!moved) return { ok: false, message: `Page ${number} doesn't show any ${name}.` };
    return {
      ok: true,
      message: place === "own-box" ? `The ${name} on page ${number} has a box of its own now. Drag it wherever you like.` : `The ${name} on page ${number} is beside the main language again.`,
      changeId: done.changeId,
    };
  },

  switchFont: async (from, to) => {
    const done = await rearrange(`${to} instead of ${from}`, (latest) => withFontSwapped(latest, from, to), null);
    if (!done.ok) return done;
    return { ok: true, message: `The book prints in ${to} where it used ${from}, so every language's letters are there.`, changeId: done.changeId };
  },

  setCoverLanguages: async (cover) => {
    const done = await rearrange(cover === "all" ? "Every language on the cover" : "Main language on the cover", (latest) => withCoverLanguages(latest, cover), null);
    if (!done.ok) return done;
    return {
      ok: true,
      message: cover === "all" ? "The cover shows the title in every language." : "The cover shows the title in the main language only.",
      changeId: done.changeId,
    };
  },

  setLanguageColor: async (lang, color) => {
    const name = languageName(lang);
    const done = await rearrange(
      color ? `${name} in its own color` : `${name} in its usual color`,
      (latest) => {
        const recolored = withLanguageColor(latest, lang, color);
        return recolored === latest ? null : withoutLanguageHandColors(recolored, lang);
      },
      "property",
    );
    if (!done.ok) return done;
    if (!done.changeId) return { ok: true, message: `${name} already has that color.`, changeId: null };
    return {
      ok: true,
      message: color
        ? `${name} prints in its new color on every page${fadesOnPaper(color) ? ". It is light, so it reads faintly on a pale page" : ""}.`
        : `${name} is back in its usual color.`,
      changeId: done.changeId,
    };
  },

  smallerWords: async (pageId, toPct) => {
    const book = live();
    if (!book) return { ok: false, message: "Open a book first." };
    const done = await rearrange("Smaller words", (latest) => {
      const page = latest.design?.pages[pageId];
      if (!page || !latest.design) return null;
      return { ...latest, design: { ...latest.design, pages: { ...latest.design.pages, [pageId]: withPageWordsSmaller(page, toPct) } } };
    });
    if (!done.ok) return done;
    const [number] = pageNumbersOf(live() ?? book, [pageId]);
    return { ok: true, message: `Made the words on page ${number} a little smaller.`, changeId: done.changeId };
  },

  insertLine: async (insert, options = {}) => {
    const before = live();
    if (!before) return { ok: false, message: "Open a book first." };
    const name = languageName(insert.lang);
    const first = withLineInserted(before, insert);
    if (!first.ok) return { ok: false, message: INSERT_REFUSED[first.reason](name) };
    // The id is fixed now, so a write that lands on a newer book places the same line.
    const lineId = first.lineId;
    let refused: string | null = null;
    useEditStage.getState().capture();
    await useProjectsStore.getState().patchCurrent((latest) => {
      const result = withLineInserted(latest, { ...insert, lineId });
      if (!result.ok) {
        refused = INSERT_REFUSED[result.reason](name);
        return latest;
      }
      return result.project;
    });
    if (refused) return { ok: false, message: refused };
    const after = live();
    if (!after || after === before) return { ok: false, message: "The line couldn't be added." };
    const label = options.label ?? `New line in ${name}`;
    // The line writes in where it shows (docs/MOTION.md: words · pageWords, or the story before pages).
    const edit = editEventFor({ id: `${Date.now()}:line`, motion: { kind: "words", part: after.design && insert.pageId ? "pageWords" : "story" }, source: { skill: "addLine" }, before, after, label });
    useEditStage.getState().play(edit ? [edit] : []);
    const entry = useBookHistory.getState().recordPlan({ projectId: after.id, source: "editor", label, before, after });
    const others = bookLanguagesOf(after.config).filter((lang) => lang !== insert.lang).map(languageName);
    const follow = others.length > 0 ? ` ${others.join(" and ")} ${others.length === 1 ? "follows" : "follow"} in a moment.` : "";
    return { ok: true, message: `Added a line in ${name}.${follow}`, changeId: entry?.id ?? null, lineId };
  },

  explain: async (lang, readerLocale) => {
    const book = live();
    if (!book) return { ok: false, message: "Open a book first." };
    const name = languageName(lang);
    if (!bookLanguagesOf(book.config).includes(lang)) return { ok: false, message: REFUSED.missing(name) };
    const id = book.id;
    const known = get().says[id]?.[lang] ?? {};
    const lines = translateUnitsOf(book).flatMap((unit) => unit.lines).filter((line) => flatLine(line.text[lang]));
    const stale = lines.filter((line) => known[line.id]?.of !== flatLine(line.text[lang]));
    if (stale.length === 0) return { ok: true, message: `Here's what the ${name} says.`, changeId: null };
    set((state) => ({ explaining: { ...state.explaining, [id]: toggle(state.explaining[id], lang, true) } }));
    try {
      const says = await bookBackTranslateRemote(book, lang, readerLocale, stale.map((line) => line.id));
      const fresh = Object.fromEntries(
        stale.flatMap((line) => (says[line.id] ? [[line.id, { of: flatLine(line.text[lang]), says: says[line.id]! }]] : [])),
      );
      set((state) => ({
        says: { ...state.says, [id]: { ...state.says[id], [lang]: { ...state.says[id]?.[lang], ...fresh } } },
      }));
      return { ok: true, message: `Here's what the ${name} says.`, changeId: null };
    } catch {
      return { ok: false, message: `I couldn't read the ${name} for you just now. Try again in a moment.` };
    } finally {
      set((state) => ({ explaining: { ...state.explaining, [id]: toggle(state.explaining[id], lang, false) } }));
    }
  },
}));

/** "What it says" for a line, while the line still says what was explained. */
export function saysFor(
  state: Pick<BookLanguagesState, "says">,
  projectId: string,
  lang: BookLanguageId,
  lineId: string,
  text: string | undefined,
): string | null {
  const known = state.says[projectId]?.[lang]?.[lineId];
  return known && known.of === flatLine(text) ? known.says : null;
}

/** The lead and the languages being written, for a caller that shows them. */
export function languagesBusy(state: Pick<BookLanguagesState, "writing">, project: Project): BookLanguageId[] {
  return (state.writing[project.id] ?? []).filter((lang) => lang !== leadLanguageOf(project.config));
}
