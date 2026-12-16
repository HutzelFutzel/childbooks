/** Skills for the book as an object: how it is written, its cover words, language and binding. */
import { getBookLanguage, isBookLanguageId } from "../../../config/bookLanguages";
import { bookLanguagesOf, isMultiLanguage } from "../../../book/bookLanguages";
import type { HardcoverDecision, Project, TextFitDecision } from "../../../types";
import { coverCardLines, coverWordsSettled } from "../../coverWords";
import { journeyEntry, storyBegun } from "../../journey";
import { authoringOf, withAuthoring } from "../../projectState";
import { coverFormatFor } from "../../hardcover";
import { hasCurrentVersion } from "../../storyVersions";
import { resolveOption } from "../resolve";
import type { CommandDef } from "../types";
import { arg, askFor, beat } from "./shared";
import { coverLanguageArg, otherLanguageCoverLine } from "./languageArg";
import { wordCount } from "../../../story/brief";
import { whenBookSetUp, whenCanWriteMyself, whenLanguageOpen, whenStory } from "./relevance";

function cover(project: Project) {
  return authoringOf(project).cover ?? {};
}

const unquote = (text: string) => text.replace(/^["'“„«]+|["'”“»]+$/g, "").trim();

export const BOOK_COMMANDS: CommandDef[] = [
  {
    id: "chooseEntry",
    area: "path",
    motion: { kind: "choice", part: "setup" },
    suggest: [{ id: "writeMyself", instant: true, beforeBook: true, relevant: whenCanWriteMyself }],
    summary:
      "The reader chooses how the story gets written: 'guided' (the guide asks and writes it) or 'own' (they write or paste it). Only before a story exists.",
    args: [{ name: "entry", kind: "entry", required: true, hint: "guided or own", options: ["guided", "own"] }],
    examples: ["Guide me", "I want to write it myself", "Can you help me write it?"],
    help: "Chooses whether the guide writes the story with you, or you use your own words. You can switch before a story exists.",
    requires: ["notLocked", "storyIdle"],
    run: (project, args) => {
      const entry = arg(args, "entry");
      if (entry !== "guided" && entry !== "own") return { kind: "invalid", reason: "entry must be guided or own" };
      if (storyBegun(project)) return { kind: "noop", beat: beat("alreadyThat") };
      if (journeyEntry(project) === entry) return { kind: "noop", beat: beat("alreadyThat") };
      return { kind: "effect", effect: { kind: "entry", entry } };
    },
  },
  {
    id: "setTitle",
    area: "book",
    motion: { kind: "words", part: "title" },
    suggest: [{ id: "changeTitle", group: "book", views: ["story", "pages"], relevant: whenStory }],
    summary: "Change the book's title.",
    args: [{ name: "title", kind: "text", required: true, hint: "the new title, exactly as the reader wrote it" }, coverLanguageArg],
    examples: ["Change the title to Moonlight Adventures", "Call the book 'Maya and the Moon'", "The English title should be Moon Night"],
    help: "Sets the title on the cover. You can change it any time before the pages are drawn.",
    requires: ["notLocked"],
    run: (project, args) => {
      const title = arg(args, "title").replace(/^["'“„«]+|["'”“»]+$/g, "").slice(0, 120);
      if (!title) return askFor("title", "askText");
      const inOther = otherLanguageCoverLine(project, args, "title", title);
      if (inOther) return inOther;
      if (project.title.trim() === title) return { kind: "noop", beat: beat("alreadyThat") };
      return {
        kind: "effect",
        effect: { kind: "title", title },
        beat: beat("done", undefined, { mustSay: [title], receipt: `Title: ${title}` }),
      };
    },
  },
  {
    id: "setSubtitle",
    area: "book",
    motion: { kind: "words", part: "subtitle" },
    suggest: [{ id: "changeSubtitle", relevant: whenStory }],
    summary:
      "Change or clear the subtitle on the cover. Also when the guide asked about the cover and the reader picks or writes a subtitle, or says they want none.",
    args: [{ name: "subtitle", kind: "text", required: true, hint: "the new subtitle; empty text clears it" }, coverLanguageArg],
    examples: ["Add the subtitle 'A bedtime story'", "Remove the subtitle", "No subtitle, thanks", "In German the subtitle is 'Eine Gutenachtgeschichte'"],
    help: "Sets the small line under the title on the cover.",
    requires: ["notLocked"],
    run: (project, args) => {
      const subtitle = unquote(arg(args, "subtitle")).slice(0, 160);
      const inOther = otherLanguageCoverLine(project, args, "subtitle", subtitle);
      if (inOther) return inOther;
      if (cover(project).subtitle !== undefined && coverCardLines(project).subtitle === subtitle) {
        return { kind: "noop", beat: beat("alreadyThat") };
      }
      return {
        kind: "effect",
        effect: { kind: "subtitle", subtitle },
        beat: beat("done", undefined, subtitle ? { mustSay: [subtitle], receipt: `Subtitle: ${subtitle}` } : {}),
      };
    },
  },
  {
    id: "setAuthor",
    area: "book",
    motion: { kind: "words", part: "author" },
    suggest: [{ id: "changeAuthor", relevant: whenStory }],
    summary:
      "Set or clear the author name printed on the cover. Also when the guide asked about the cover and the reader names who the book is from, or says they want no author.",
    args: [
      {
        name: "author",
        kind: "text",
        required: true,
        hint: "the name(s) to print as author, exactly as the reader wrote them; empty text clears it",
      },
    ],
    examples: ["Put 'Mom and Dad' as the author", "The author is Grandma Lou", "It's from Uncle David"],
    help: "Sets who the book is 'by' on the cover.",
    requires: ["notLocked"],
    run: (project, args) => {
      const author = unquote(arg(args, "author")).slice(0, 120);
      if (cover(project).author !== undefined && coverCardLines(project).author === author) {
        return { kind: "noop", beat: beat("alreadyThat") };
      }
      return {
        kind: "effect",
        effect: { kind: "author", author },
        beat: beat("done", undefined, author ? { mustSay: [author], receipt: `Author: ${author}` } : {}),
      };
    },
  },
  {
    id: "confirmCoverWords",
    area: "book",
    motion: { kind: "choice", part: "coverWords" },
    suggest: false, // the cover words card has the button
    summary:
      "The reader is happy with the words on the cover as the cover card shows them (title, subtitle, author) — 'looks good', 'perfect', 'keep it like that' after the guide asked about the cover.",
    args: [],
    examples: ["Looks good", "That's perfect for the cover", "Keep it like that"],
    help: "Keeps the cover's title, subtitle and author as they are, and moves on to drawing the book.",
    requires: ["notLocked", "hasStory", "storyAccepted"],
    run: (project) => {
      if (coverWordsSettled(project)) return { kind: "noop", beat: beat("alreadyThat") };
      return { kind: "effect", effect: { kind: "coverWords" }, beat: beat("coverWordsSet") };
    },
  },
  {
    id: "setCoverWrap",
    area: "book",
    motion: { kind: "choice", part: "coverWords" },
    suggest: false, // the cover card has the choice
    summary:
      "Whether the cover is one wraparound picture (the back and the spine carry on the front's scene, so the open book shows one picture) or a front and a back drawn apart. Also when the guide asked about the cover and the reader answers this. It sets the choice for the next cover drawing; redrawing an existing cover is redesignCover.",
    args: [
      {
        name: "mode",
        kind: "choice",
        required: true,
        hint: "wrap (one scene all around the book) or apart (front and back drawn separately)",
        options: ["wrap", "apart"],
      },
    ],
    examples: ["One picture all around the book, please", "I'd rather have a separate back cover", "No wraparound"],
    help: "Chooses one picture all around the book, or a front and a back drawn apart.",
    requires: ["notLocked"],
    undoable: true,
    run: (project, args) => {
      const mode = arg(args, "mode");
      if (mode !== "wrap" && mode !== "apart") {
        return askFor("mode", "askWhich", [
          { id: "wrap", label: "One scene all around" },
          { id: "apart", label: "Front and back apart" },
        ]);
      }
      const on = mode === "wrap";
      if ((project.config.coverWrap !== false) === on) return { kind: "noop", beat: beat("alreadyThat") };
      return {
        kind: "write",
        project: { ...project, config: { ...project.config, coverWrap: on } },
        beat: beat("done", undefined, { receipt: on ? "Cover: one scene all around" : "Cover: front and back apart" }),
      };
    },
  },
  {
    id: "changeCoverWords",
    area: "book",
    motion: { kind: "choice", part: "coverWords" },
    suggest: [{ id: "changeCoverWords", relevant: whenStory }],
    summary:
      "The reader wants to look at the cover's words again after settling them: the guide shows the cover card with its subtitle and author ideas once more.",
    args: [],
    examples: ["Can we change what the cover says?", "I'd like to add an author after all"],
    help: "Shows the cover's title, subtitle and author again, with ideas, until the pages are drawn.",
    requires: ["notLocked"],
    run: (project) => {
      if (!coverWordsSettled(project)) return { kind: "noop", beat: beat("reply") };
      return {
        kind: "write",
        project: withAuthoring(project, { cover: { ...cover(project), confirmedAt: undefined } }),
        beat: beat("done"),
      };
    },
  },
  {
    id: "setBookLanguage",
    area: "book",
    motion: { kind: "review", part: "story" },
    suggest: [{ id: "changeLanguage", views: ["story"], relevant: whenLanguageOpen }],
    summary:
      "Change the language the STORY is written in (not the chat). Only when the reader explicitly asks for the book or story in another language. Once the story is written it is translated, with the same people, plot and tone.",
    args: [{ name: "language", kind: "language", required: true, hint: "language name or code, like 'German' or 'de-DE'" }],
    examples: ["Write the book in Spanish", "The story should be in German", "Translate the story into French"],
    help: "Sets the language the story is written in. Once the story is written, it is translated and everything else stays the same. It can change until the pages are drawn.",
    requires: ["notLocked", "storyIdle", "storyReviewed"],
    // The translation replaces the story's words, and Undo puts the old ones back whole.
    undoable: true,
    impact: (project, args, ctx) => {
      const wanted = arg(args, "language");
      const match = isBookLanguageId(wanted) ? ({ kind: "one", value: { id: wanted } } as const) : resolveOption(wanted, ctx.languages);
      // A book in several languages adds or switches the lead instead; nothing is replaced.
      const changes = match.kind === "one" && match.value.id !== project.config.contentLocale && !isMultiLanguage(project.config);
      // A language the book was already written in comes back from where it was kept: nothing is lost or paid for.
      const kept = match.kind === "one" && hasCurrentVersion(project, match.value.id);
      return changes && !kept && project.config.storyText.trim()
        ? { level: "destructive", effects: [{ kind: "replacesStory", words: wordCount(project.config.storyText) }] }
        : { level: "none", effects: [] };
    },
    run: (project, args, ctx) => {
      const wanted = arg(args, "language");
      const direct = isBookLanguageId(wanted) ? wanted : null;
      const match = direct ? { kind: "one" as const, value: { id: direct, label: wanted } } : resolveOption(wanted, ctx.languages);
      if (match.kind === "none") return { kind: "invalid", reason: `"${wanted}" is not a book language.`, say: true };
      if (match.kind === "many") {
        return askFor("language", "askWhich", match.values.map((value) => ({ id: value.id, label: value.label })));
      }
      const id = match.value.id;
      if (!isBookLanguageId(id)) return { kind: "invalid", reason: `"${wanted}" is not a book language.`, say: true };
      const name = getBookLanguage(id).endonym;
      if (project.config.contentLocale === id) return { kind: "noop", beat: beat("alreadyThat") };
      // A book in several languages is never moved whole into another: a language it has becomes the
      // main one, and a new one is added (docs/MULTI_LANGUAGE.md, "The chat's skills").
      if (isMultiLanguage(project.config)) {
        const action = bookLanguagesOf(project.config).includes(id) ? ("lead" as const) : ("add" as const);
        return { kind: "effect", effect: { kind: "bookLanguages", action, lang: id } };
      }
      if (storyBegun(project)) {
        // The story exists: it is carried into the new language, never written again.
        if (ctx.languages.length > 0 && !ctx.languages.some((language) => language.id === id)) {
          return { kind: "invalid", reason: `"${wanted}" is not a book language.`, say: true };
        }
        return {
          kind: "effect",
          effect: { kind: "translateStory", locale: id },
          beat: beat("languageTranslating", { language: name }),
        };
      }
      return {
        kind: "write",
        project: withAuthoring({ ...project, config: { ...project.config, contentLocale: id } }, { languageSaid: true }),
        beat: beat("languageNote", { language: name }, { mustSay: [], receipt: `Language: ${name}` }),
      };
    },
  },
  {
    id: "decideHardcover",
    area: "book",
    motion: { kind: "choice", part: "setup" },
    suggest: false, // the hardcover card asks it when it matters
    summary:
      "Answer the hardcover question for a short story: 'spread' it over more pages, 'keep' it short (softcover), or accept 'thin' pages.",
    args: [
      { name: "decision", kind: "choice", required: true, hint: "spread, keep or thin", options: ["spread", "keep", "thin"] },
    ],
    examples: ["Spread it out so we can get a hardcover", "Keep it short, softcover is fine"],
    help: "Short stories can't fill a hardcover. You can spread the story over more pages, or keep it short as a softcover.",
    requires: ["notLocked", "hasStory"],
    run: (project, args) => {
      const decision = arg(args, "decision") as HardcoverDecision;
      if (!["spread", "keep", "thin"].includes(decision)) {
        return { kind: "invalid", reason: "decision must be spread, keep or thin" };
      }
      if (authoringOf(project).hardcover === decision) return { kind: "noop", beat: beat("alreadyThat") };
      // The answer is the book's cover too, as on the card (`withFitOption`).
      const format = coverFormatFor(
        project.config,
        decision === "keep" ? "softcover" : "hardcover",
        project.config.pageTarget?.pages ?? 24,
      );
      const next = format ? { ...project, config: { ...project.config, productSku: format.sku } } : project;
      return { kind: "write", project: withAuthoring(next, { hardcover: decision }), beat: beat("done") };
    },
  },
  {
    id: "decideTextFit",
    area: "book",
    motion: { kind: "choice", part: "setup" },
    suggest: false, // the text-fit card asks it when the words do not fit
    summary:
      "Answer the question the guide asks when the story's words do not fit the book's pages at the reading size: 'smaller' text that still reads well, or more 'pages'. Not for making the text bigger or smaller once the book is drawn (that is the text style).",
    args: [{ name: "decision", kind: "choice", required: true, hint: "smaller or pages", options: ["smaller", "pages"] }],
    examples: ["Make the text a little smaller", "Add more pages, keep the big text"],
    help: "When the words don't fit the pages at the usual size, you can make the text a little smaller or give the book more pages.",
    requires: ["notLocked", "hasStory"],
    run: (project, args) => {
      const decision = arg(args, "decision") as TextFitDecision;
      if (!["smaller", "pages"].includes(decision)) return { kind: "invalid", reason: "decision must be smaller or pages" };
      if (authoringOf(project).textFit === decision) return { kind: "noop", beat: beat("alreadyThat") };
      // The size itself follows when the pages are planned (`syncTextSize`). Like the card, one answer
      // settles the book's pages: no hardcover question follows it.
      const hardcover = authoringOf(project).hardcover ?? "keep";
      return { kind: "write", project: withAuthoring(project, { textFit: decision, hardcover }), beat: beat("done") };
    },
  },
  {
    id: "changeBookSetup",
    area: "book",
    motion: { kind: "choice", part: "setup" },
    suggest: [{ id: "changeSize", relevant: whenBookSetUp }],
    summary:
      "The reader wants a different book shape and size ('format'), a different way the words and pictures share each page ('layout'), or both, after they were chosen. The guide asks the question again with its choices.",
    args: [
      {
        name: "part",
        kind: "choice",
        required: false,
        hint: "format (shape and size), layout (words and pictures) or both; empty means both",
        options: ["format", "layout", "both"],
      },
    ],
    examples: ["I'd like a different book size", "Can we change the page layout?", "Make it landscape instead"],
    help: "Asks again about the book's shape and size, or how the words and pictures share each page. You can change them until the pages are drawn.",
    requires: ["notLocked"],
    run: (project, args) => {
      const part = arg(args, "part") || "both";
      if (!["format", "layout", "both"].includes(part)) {
        return { kind: "invalid", reason: "part must be format, layout or both" };
      }
      const setup = authoringOf(project).bookSetup ?? {};
      const format = part !== "layout" && Boolean(setup.formatConfirmedAt);
      const layout = part !== "format" && Boolean(setup.layoutConfirmedAt);
      // Not chosen yet: the chat asks about it anyway.
      if (!format && !layout) return { kind: "noop", beat: beat("reply") };
      return {
        kind: "write",
        project: withAuthoring(project, {
          bookSetup: {
            ...setup,
            formatConfirmedAt: format ? undefined : setup.formatConfirmedAt,
            layoutConfirmedAt: layout ? undefined : setup.layoutConfirmedAt,
          },
        }),
        beat: beat("done"),
      };
    },
  },
];
