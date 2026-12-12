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
import { withBookTranslation, withLanguageAdded, withLanguageRemoved, withLeadLanguage, type LanguageEdit } from "../core/book/languageEdits";
import { translateUnitsOf, flatLine } from "../core/pipeline/lineTranslate";
import type { LanguageRhymeMode, Project } from "../core/types";
import { bookBackTranslateRemote, bookTranslateRemote } from "../platform/aiClient";
import { useBookHistory } from "./bookHistory";
import { useEditStage } from "./editStage";
import { editEventFor } from "../core/guide/edit/events";
import { quietWrites, useProjectsStore } from "./projectsStore";

export type LanguageActionResult =
  | { ok: true; message: string; changeId: string | null }
  | { ok: false; message: string };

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

const toggle = (list: readonly BookLanguageId[] | undefined, lang: BookLanguageId, on: boolean) =>
  on ? [...new Set([...(list ?? []), lang])] : (list ?? []).filter((one) => one !== lang);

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
    return wrote.ok ? { ok: true, message: `Added ${name}. ${wrote.message}`, changeId: changed.changeId } : { ok: true, message: `Added ${name}, but ${wrote.message}`, changeId: changed.changeId };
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
    return wrote.ok ? { ok: true, message: how, changeId: changed.changeId } : { ok: false, message: `${how.replace(" now.", "")}, but ${wrote.message}` };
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
      return { ok: false, message: `the ${name} couldn't be written just now. Try again in a moment.` };
    } finally {
      set((state) => ({ writing: { ...state.writing, [id]: toggle(state.writing[id], lang, false) } }));
    }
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
