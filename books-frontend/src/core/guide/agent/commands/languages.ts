/**
 * The book's languages from the chat (docs/MULTI_LANGUAGE.md, "The chat's
 * skills"): the same actions as the editor's chips (`state/bookLanguageActions.ts`),
 * with the same Undo. Each returns an effect; the reply is what the action did.
 */
import { whenCanAddLanguage, whenMultiLanguage } from "./relevance";
import { getBookLanguage, isBookLanguageId, type BookLanguageId } from "../../../config/bookLanguages";
import { bookLanguagesOf, isMultiLanguage, leadLanguageOf, MAX_BOOK_LANGUAGES, otherLanguagesOf } from "../../../book/bookLanguages";
import type { LanguageLayoutId, Project } from "../../../types";
import { LANGUAGE_LAYOUTS, languageLayoutOf } from "../../../book/languageLayout";
import { interiorUnitIds } from "../../../book/pageRefs";
import { resolveOption } from "../resolve";
import type { CommandContext, CommandDef, CommandResult } from "../types";
import { namedBookLanguage } from "./languageArg";
import { arg, askFor } from "./shared";

const LANGUAGE_ARG = { name: "language", kind: "language" as const, required: true, hint: "language name or code, like 'German' or 'fr-FR'" };

/** A language the book is in, named by the reader. */
function bookLanguageArg(project: Project, said: string, other: boolean): { lang: BookLanguageId } | CommandResult {
  const named = namedBookLanguage(project, said);
  if (named.kind === "unnamed") return askFor("language", "askWhich", bookChoices(project, other));
  if (named.kind === "notInBook") return { kind: "invalid", reason: `This book isn't in ${named.said}.`, say: true };
  if (other && named.kind === "lead") return { kind: "invalid", reason: `${named.name} is the main language.`, say: true };
  return { lang: named.lang };
}

function bookChoices(project: Project, other: boolean) {
  const langs = other ? otherLanguagesOf(project.config) : bookLanguagesOf(project.config);
  return langs.map((lang) => ({ id: lang, label: getBookLanguage(lang).endonym }));
}

/** A language to add: any book language the studio offers, not yet in the book. */
function newLanguageArg(project: Project, said: string, ctx: CommandContext): { lang: BookLanguageId } | CommandResult {
  const wanted = said.trim();
  if (!wanted) return askFor("language", "askWhich", []);
  const inBook = namedBookLanguage(project, wanted);
  if (inBook.kind === "lead" || inBook.kind === "other") return { kind: "invalid", reason: `The book is already in ${inBook.name}.`, say: true };
  const match = isBookLanguageId(wanted) ? ({ kind: "one", value: { id: wanted, label: wanted } } as const) : resolveOption(wanted, ctx.languages);
  if (match.kind === "none") return { kind: "invalid", reason: `"${wanted}" is not a book language.`, say: true };
  if (match.kind === "many") return askFor("language", "askWhich", match.values.map((value) => ({ id: value.id, label: value.label })));
  if (!isBookLanguageId(match.value.id)) return { kind: "invalid", reason: `"${wanted}" is not a book language.`, say: true };
  if (bookLanguagesOf(project.config).includes(match.value.id)) {
    return { kind: "invalid", reason: `The book is already in ${getBookLanguage(match.value.id).englishName}.`, say: true };
  }
  return { lang: match.value.id };
}

const isResult = (value: { lang: BookLanguageId } | CommandResult): value is CommandResult => "kind" in value;

export const LANGUAGE_COMMANDS: CommandDef[] = [
  {
    id: "addLanguage",
    area: "book",
    motion: { kind: "words", part: "pageWords" },
    // The "+ Add" chip is always there, but few know the chat can do it: "Add a Spanish version".
    suggest: [{ id: "addLanguageVersion", views: ["story", "pages"], duringDrawing: true, relevant: whenCanAddLanguage }],
    summary:
      "Add another language to the book, so the story is told in it too, page by page ('add English', 'make it German and English', 'also in French'). The book's own language stays the main one. Not for switching the book to another language: that is setBookLanguage. One call per language.",
    args: [
      LANGUAGE_ARG,
      { name: "rhyme", kind: "choice", required: false, hint: "only for a rhyming story, when the reader says: rhyme in that language too, or stay close to the words", options: ["rhyme", "close"] },
    ],
    examples: ["Add English", "Make it German and English", "Can the book be in French too?"],
    help: "Adds a language: the story is written in it too, and follows your changes. Up to three languages per book.",
    requires: [],
    undoable: true,
    run: (project, args, ctx) => {
      if (bookLanguagesOf(project.config).length >= MAX_BOOK_LANGUAGES) {
        return { kind: "invalid", reason: "A book holds three languages at most. Take one off first.", say: true };
      }
      const picked = newLanguageArg(project, arg(args, "language"), ctx);
      if (isResult(picked)) return picked;
      const rhyme = arg(args, "rhyme");
      return { kind: "effect", effect: { kind: "bookLanguages", action: "add", lang: picked.lang, ...(rhyme === "rhyme" || rhyme === "close" ? { mode: rhyme } : {}) } };
    },
  },
  {
    id: "removeLanguage",
    area: "book",
    motion: { kind: "words", part: "pageWords" },
    suggest: false,
    summary: "Take one of the book's other languages off ('drop the French', 'only German please'). Its words are kept, so adding it back is free. Never the main language.",
    args: [LANGUAGE_ARG],
    examples: ["Drop the French", "Take English off the book"],
    help: "Takes a language off the book. Its words are kept, so adding it back is instant.",
    requires: [],
    undoable: true,
    run: (project, args) => {
      if (!isMultiLanguage(project.config)) return { kind: "invalid", reason: "The book is in one language.", say: true };
      const picked = bookLanguageArg(project, arg(args, "language"), true);
      if (isResult(picked)) return picked;
      return { kind: "effect", effect: { kind: "bookLanguages", action: "remove", lang: picked.lang } };
    },
  },
  {
    id: "setLeadLanguage",
    area: "book",
    motion: { kind: "reflow", part: "pageText" },
    suggest: false,
    summary:
      "Make another of the book's languages the main one, which the others follow ('make English the main language'). Nothing is translated again. Only for a language the book is already in; to add one, addLanguage.",
    args: [LANGUAGE_ARG],
    examples: ["Make English the main language", "German should lead"],
    help: "Makes another of the book's languages the main one. From then on, changes flow from it to the others.",
    requires: ["storyIdle"],
    undoable: true,
    run: (project, args) => {
      if (!isMultiLanguage(project.config)) return { kind: "invalid", reason: "The book is in one language.", say: true };
      const picked = bookLanguageArg(project, arg(args, "language"), false);
      if (isResult(picked)) return picked;
      if (picked.lang === leadLanguageOf(project.config)) return { kind: "noop", beat: { key: "alreadyThat", priority: "result" } };
      return { kind: "effect", effect: { kind: "bookLanguages", action: "lead", lang: picked.lang } };
    },
  },
  {
    id: "setRhymeMode",
    area: "book",
    motion: { kind: "words", part: "pageWords" },
    suggest: false,
    summary:
      "For a rhyming story: let one of the other languages rhyme in its own words, or stay close to the words without rhyme ('translate the French closely instead', 'let the English rhyme too'). Rewrites that language.",
    args: [LANGUAGE_ARG, { name: "mode", kind: "choice", required: true, hint: "rhyme, or close (stay close to the words)", options: ["rhyme", "close"] }],
    examples: ["Translate the French closely instead", "Let the English rhyme too"],
    help: "Lets a language rhyme on its own, or stay close to the words of the main language.",
    requires: ["storyIdle"],
    undoable: true,
    run: (project, args) => {
      if (!isMultiLanguage(project.config)) return { kind: "invalid", reason: "The book is in one language.", say: true };
      const picked = bookLanguageArg(project, arg(args, "language"), true);
      if (isResult(picked)) return picked;
      const mode = arg(args, "mode");
      if (mode !== "rhyme" && mode !== "close") return askFor("mode", "askWhich", [{ id: "rhyme", label: "Rhyme" }, { id: "close", label: "Stay close to the words" }]);
      return { kind: "effect", effect: { kind: "bookLanguages", action: "rhyme", lang: picked.lang, mode } };
    },
  },
  {
    id: "explainLanguage",
    area: "conversation",
    motion: { kind: "none", why: "Shows what a language says, in the reader's own language, under its lines; the book itself does not change." },
    suggest: [{ id: "whatLanguageSays", views: ["story", "pages"], instant: true, duringDrawing: true, relevant: whenMultiLanguage }],
    summary: "Say what one of the book's languages says, in the reader's own language ('what does the Turkish say?', 'what does the English mean on page 3?'). Changes nothing.",
    args: [LANGUAGE_ARG],
    examples: ["What does the Turkish say?", "What does the French mean?"],
    help: "Shows what a language says, in your own language, under each line of the story.",
    requires: [],
    run: (project, args) => {
      if (!isMultiLanguage(project.config)) return { kind: "invalid", reason: "The book is in one language.", say: true };
      const picked = bookLanguageArg(project, arg(args, "language"), false);
      if (isResult(picked)) return picked;
      return { kind: "effect", effect: { kind: "bookLanguages", action: "explain", lang: picked.lang } };
    },
  },
  {
    id: "setLanguageLayout",
    area: "design",
    motion: { kind: "reflow", part: "pageText" },
    aimsAtPages: true,
    suggest: [{ id: "languagesSideBySide", views: ["pages"], duringDrawing: true, relevant: whenMultiLanguage }],
    summary:
      "Choose where the book's languages go on the pages: 'paragraphs' (each paragraph, then its translation; the default), 'sentences' (sentence by sentence, alternating), 'facing' (side by side, two languages), 'main-subtitle' (the main language large, the others smaller below). With pages named and no layout ('lay out page 4 again'), lays those pages out again with the book's layout. Pages the reader arranged themselves keep their arrangement unless named.",
    args: [
      { name: "layout", kind: "choice", required: false, hint: "the arrangement; leave empty to lay named pages out again", options: ["paragraphs", "sentences", "facing", "main-subtitle"] },
    ],
    examples: ["Put the languages sentence by sentence", "Put the English under the German, smaller", "Lay out page 4 again"],
    help: "Chooses where each language goes on the pages: paragraph by paragraph, sentence by sentence, side by side, or the main language with the others below.",
    requires: ["pagesStarted"],
    undoable: true,
    run: (project, args, ctx) => {
      if (!isMultiLanguage(project.config)) return { kind: "invalid", reason: "The book is in one language. Add a language first.", say: true };
      const layout = arg(args, "layout");
      const pages = [...new Set(ctx.pages ?? [])].filter((id) => interiorUnitIds(project).includes(id));
      if (!layout) {
        if (pages.length === 0) {
          return askFor("layout", "askWhich", LANGUAGE_LAYOUTS.map((id) => ({ id, label: LAYOUT_LABELS[id] })));
        }
        return { kind: "effect", effect: { kind: "languageLayout", pageIds: pages } };
      }
      if (!(LANGUAGE_LAYOUTS as readonly string[]).includes(layout)) {
        return askFor("layout", "askWhich", LANGUAGE_LAYOUTS.map((id) => ({ id, label: LAYOUT_LABELS[id] })));
      }
      const chosen = layout as LanguageLayoutId;
      if (chosen === "facing" && bookLanguagesOf(project.config).length !== 2) {
        return { kind: "invalid", reason: "Side by side holds two languages. With three, the main language with the others below fits better.", say: true };
      }
      if (chosen === languageLayoutOf(project.config) && pages.length === 0) return { kind: "noop", beat: { key: "alreadyThat", priority: "result" } };
      return { kind: "effect", effect: { kind: "languageLayout", layout: chosen, ...(pages.length > 0 && chosen === languageLayoutOf(project.config) ? { pageIds: pages } : {}) } };
    },
  },
  {
    id: "moveLine",
    area: "design",
    motion: { kind: "reflow", part: "pageText" },
    aimsAtPages: true,
    suggest: false,
    summary:
      "Move one language's lines on one page into a box of their own, which the reader can then drag anywhere ('put the English of page 3 in its own box'), or back beside the main language ('put the English back with the German on page 3'). The words do not change.",
    args: [
      LANGUAGE_ARG,
      { name: "place", kind: "choice", required: true, hint: "own-box (a box of its own) or with-lead (back beside the main language)", options: ["own-box", "with-lead"] },
    ],
    examples: ["Put the English of page 3 in its own box", "Put the French back with the German on page 5"],
    help: "Moves one language's lines on a page into a box of its own, or back beside the main language.",
    requires: ["pagesStarted"],
    undoable: true,
    run: (project, args, ctx) => {
      if (!isMultiLanguage(project.config)) return { kind: "invalid", reason: "The book is in one language.", say: true };
      const pages = [...new Set(ctx.pages ?? [])].filter((id) => interiorUnitIds(project).includes(id));
      if (pages.length === 0) return { kind: "invalid", reason: "Which page? Say something like “page 3”, or select the page in the book.", say: true };
      if (pages.length > 1) return { kind: "invalid", reason: "I move a language on one page at a time. Which page first?", say: true };
      const picked = bookLanguageArg(project, arg(args, "language"), false);
      if (isResult(picked)) return picked;
      const place = arg(args, "place");
      if (place !== "own-box" && place !== "with-lead") {
        return askFor("place", "askWhich", [{ id: "own-box", label: "A box of its own" }, { id: "with-lead", label: "Beside the main language" }]);
      }
      if (place === "with-lead" && picked.lang === leadLanguageOf(project.config)) {
        return { kind: "invalid", reason: "That is the main language. Name the language to bring back beside it.", say: true };
      }
      return { kind: "effect", effect: { kind: "moveLanguage", pageId: pages[0]!, lang: picked.lang, place } };
    },
  },
];

const LAYOUT_LABELS: Record<LanguageLayoutId, string> = {
  paragraphs: "Paragraph by paragraph",
  sentences: "Sentence by sentence",
  facing: "Side by side",
  "main-subtitle": "Main language, the others below",
};
