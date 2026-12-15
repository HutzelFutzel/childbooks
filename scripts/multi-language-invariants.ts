/* eslint-disable no-console */
/**
 * Offline checks for books in several languages (`docs/MULTI_LANGUAGE.md`):
 * the words are lines, the pages show them through bound spans, and whatever
 * is written (a box, the plan, a translation, a language added, removed or
 * made the lead), every line in every language is shown where it was, once,
 * saying what it says. Books in one language must not change at all.
 *
 *   yarn check:multi-language
 */
import { hasPagePicture } from "../books-frontend/src/core/book/textBand";
import { planPageLayout } from "../books-frontend/src/core/book/pageLayout";
import { crowdedPages, fitCut, pagesForWords, pageTextLines, pageTextRoom, storyParagraphs } from "../books-frontend/src/core/book/pageRoom";
import { hardcoverCheck } from "../books-frontend/src/core/guide/hardcover";
import { textFitCheck, textSizeFor } from "../books-frontend/src/core/guide/textFit";
import { autoFitOption, bookFit, chosenPages, fitOptionChanges, maxFitPages, withFitOption } from "../books-frontend/src/core/guide/bookFit";
import { authoringOf, withAuthoring } from "../books-frontend/src/core/guide/projectState";
import { stamp } from "../books-frontend/src/core/guide/planBasis";
import { withTextSize } from "../books-frontend/src/core/book/textSize";
import { smallestReadablePt } from "../books-frontend/src/core/book/pageRoom";
import { createDefaultDesign } from "../books-frontend/src/core/design";
import { createVersionTree } from "../books-frontend/src/core/versioning";
import { registerOverflowMeasure, shrinkOverflowingPages } from "../books-frontend/src/core/book/pageOverflow";
import type { BookDesign, PageDesign, TextBox, TextParagraph } from "../books-frontend/src/core/design";
import { paragraphsFromText, textFromParagraphs } from "../books-frontend/src/core/design";
import { createDefaultConfig, type Project, type ScreenplayDoc, type ScreenplaySpread } from "../books-frontend/src/core/types";
import { createVersionTree, getCursor } from "../books-frontend/src/core/versioning";
import { reconcilePageWords, repairPageWords } from "../books-frontend/src/core/book/pageWordsGate";
import { setPageWords } from "../books-frontend/src/core/book/pagePlan";
import { withLanguageAdded, withLanguageRemoved, withLeadLanguage, withLineTexts } from "../books-frontend/src/core/book/languageEdits";
import { lineProblems } from "../books-frontend/src/core/book/lineProblems";
import { runsOf, shownText } from "../books-frontend/src/core/book/lineBindings";
import { bookLanguagesOf, leadLanguageOf, nameIn, otherLanguagesOf } from "../books-frontend/src/core/book/bookLanguages";
import { isLineCurrent, relineText, SOFT_BREAK, splitLines } from "../books-frontend/src/core/book/storyLines";
import { mergeBooks } from "../books-frontend/src/core/guide/merge";
import { withBookTranslation } from "../books-frontend/src/core/book/languageEdits";
import { withSpreads } from "../books-frontend/src/core/book/pageEdits";
import { readStyleCard, refrainsOf, soundWordsOf, styleSignature } from "../books-frontend/src/core/book/styleCard";
import {
  backTranslateLines,
  languagesNotWritten,
  mentions,
  translateBookLines,
  translationFailed,
  type TranslateModel,
} from "../books-frontend/src/core/pipeline/lineTranslate";
import { ProviderError } from "../books-frontend/src/core/errors";
import { DEFAULT_GUIDE_COPY } from "../books-frontend/src/core/guide/copy";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { googleTextProvider } from "../books-frontend/src/core/providers/google";
import { splitBillableUsage } from "../books-frontend/src/core/billing/usageBilling";
import { costByLanguage } from "../books-frontend/src/core/analytics/storyPipeline";
import { classifyLineChange, hasFollowUp, planLanguageFollow } from "../books-frontend/src/core/book/languageScope";
import { describeFollowUp, mergeFollowPlans, runFollowUp, type FollowDeps } from "../books-frontend/src/core/book/languageFollowUp";
import { pageWordsInLanguage, withLinesRestamped } from "../books-frontend/src/core/book/languageEdits";
import { askChangeScope, reviseLanguageLines } from "../books-frontend/src/core/pipeline/lineTranslate";
import { namedBookLanguage } from "../books-frontend/src/core/guide/agent/commands/languageArg";
import { renamePersonEverywhere } from "../books-frontend/src/core/guide/rename";
import { createDefaultStoryBrief, newCastMember } from "../books-frontend/src/core/story/brief";
import { languageStatus, plainChecks } from "../books-frontend/src/core/book/languageChecks";
import { languagesSetting, rememberedOthers } from "../books-frontend/src/core/book/bookLanguages";
import { languageSignature } from "../books-frontend/src/core/book/languageEdits";
import { applyStructural, takeStructural } from "../books-frontend/src/core/book/changeLog";
import { withLanguageLayout } from "../books-frontend/src/core/book/languageEdits";
import { layoutLimit, layoutThatFits, wordsPerPageFor } from "../books-frontend/src/core/book/languageLayout";
import { spanInk, spanTakesOwnInk, type LanguageInks } from "../books-frontend/src/core/book/languageTone";
import { fadesOnPaper, withLanguageColor, withoutLanguageHandColors } from "../books-frontend/src/core/book/languageColors";
import { contrastRatio, hexLuminance } from "../books-frontend/src/core/book/regionAnalysis";
import { COVER_WORDS, coverLineIn } from "../books-frontend/src/core/book/coverLanguages";
import { COVER_LANGUAGES_BOX, coverLinesFromBox, withCoverLanguages, withCoverLanguagesShown, withCoverLine } from "../books-frontend/src/core/book/coverLanguages";
import { withLanguageMoved } from "../books-frontend/src/core/book/languageLayout";
import { fontGaps, withFontSwapped } from "../books-frontend/src/core/book/bookFonts";
import { DESIGN_COMMANDS } from "../books-frontend/src/core/guide/agent/commands/design";
import { BOOK_COMMANDS } from "../books-frontend/src/core/guide/agent/commands/book";
import type { CommandContext } from "../books-frontend/src/core/guide/agent/types";
import { COVER_FRONT_ID } from "../books-frontend/src/core/types";
import { withSpreadsLined } from "../books-frontend/src/core/book/spreadLines";
import { waitingLinesOf, withLineInserted } from "../books-frontend/src/core/book/languageEdits";
import { mergeLines } from "../books-frontend/src/core/book/lineMerge";
import { preflightLanguages } from "../books-frontend/src/core/print/preflight";
import { ELEMENT_COMMANDS } from "../books-frontend/src/core/guide/agent/commands/elements";
import { JSDOM } from "jsdom";
import { editorToParagraphs, paragraphsToHtml } from "../books-frontend/src/ui/design/richText";

const failures: string[] = [];
let cases = 0;
function check(ok: boolean, message: string): void {
  cases++;
  if (!ok) failures.push(message);
}
function clean(project: Project, label: string): void {
  const problems = lineProblems(project);
  check(problems.length === 0, `${label}: ${problems.join(" | ")}`);
}

// ── A book ─────────────────────────────────────────────────────────────────

const PROSE = "Lotta looked up. The moon was round.\n\nShe waved at it.";
const PROSE_DE = "Lotta sah hinauf. Der Mond war rund.\n\nSie winkte ihm zu.";
const VERSE_DE = "Der Mond ist rund,\nder Himmel ist weit.\n\nLotta schläft ein,\nes ist Schlafenszeit.";

const storyBox = (id: string, text: string): TextBox => {
  const paragraphs = paragraphsFromText(text);
  // One bold word, so style kept through binding is checked.
  const first = paragraphs[0]!.spans[0]!;
  const [head, ...rest] = first.text.split(" ");
  paragraphs[0]!.spans = [{ text: head!, bold: true }, { text: " " + rest.join(" ") }];
  return {
    id,
    rect: { x: 0.1, y: 0.7, w: 0.8, h: 0.2 },
    z: 1,
    presetId: "plain",
    fontFamily: "Nunito",
    fontSizePct: 0.04,
    color: "#111111",
    align: "left",
    vAlign: "top",
    lineHeight: 1.3,
    paragraphs,
    role: "story-body",
    slotId: "text",
  };
};

function book(lead: "de-DE" | "en-US" = "de-DE"): Project {
  const spreads: ScreenplaySpread[] = [
    { id: "p1", kind: "single", text: PROSE_DE, illustration: "", layoutNote: "", anchorIds: [] },
    { id: "p2", kind: "single", text: VERSE_DE, illustration: "", layoutNote: "", anchorIds: [] },
    { id: "p3", kind: "single", text: "", illustration: "", layoutNote: "", anchorIds: [], wordless: true },
  ];
  const doc: ScreenplayDoc = { notes: "", spreads };
  const design = {
    defaultFontFamily: "Nunito",
    defaultFontSizePct: 0.04,
    pages: {
      p1: { textBoxes: [storyBox("b1", PROSE_DE)] },
      p2: { textBoxes: [storyBox("b2", VERSE_DE)] },
      p3: { textBoxes: [] },
    },
  } as unknown as BookDesign;
  return {
    id: "book",
    title: "Mond",
    createdAt: 0,
    updatedAt: 0,
    stage: "studio",
    furthestStage: "studio",
    config: { ...createDefaultConfig(lead), storyText: `${PROSE_DE}\n\n${VERSE_DE}` },
    screenplay: createVersionTree(doc, { id: "n1" }),
    design,
  };
}

const spreadOf = (project: Project, id: string) => getCursor(project.screenplay!).content.spreads.find((s) => s.id === id)!;
const pageOf = (project: Project, id: string) => project.design!.pages[id]!;
const boxText = (page: PageDesign) => page.textBoxes.map((box) => textFromParagraphs(box.paragraphs)).join("\n||\n");
const withPage = (project: Project, id: string, page: PageDesign): Project => ({
  ...project,
  design: { ...project.design!, pages: { ...project.design!.pages, [id]: page } },
});
const mapSpans = (page: PageDesign, fn: (text: string, lang?: string, lineId?: string) => string): PageDesign => ({
  ...page,
  textBoxes: page.textBoxes.map((box) => ({
    ...box,
    paragraphs: box.paragraphs.map((p) => ({ ...p, spans: p.spans.map((s) => ({ ...s, text: fn(s.text, s.source?.lang, s.source?.lineId) })) })),
  })),
});
function ok<T extends { ok: boolean }>(edit: T, label: string): Extract<T, { ok: true }> {
  if (!edit.ok) throw new Error(`${label} refused: ${JSON.stringify(edit)}`);
  return edit as Extract<T, { ok: true }>;
}
const EN: Record<string, string> = {
  "Lotta sah hinauf. Der Mond war rund.": "Lotta looked up. The moon was round.",
  "Sie winkte ihm zu.": "She waved at it.",
  "Der Mond ist rund,": "The moon is round,",
  "der Himmel ist weit.": "the sky is wide.",
  "Lotta schläft ein,": "Lotta falls asleep,",
  "es ist Schlafenszeit.": "it's time for sleep.",
};
/** The book with every line written in English, as the translation step would. */
function translated(project: Project): Project {
  const writes = ["p1", "p2"].flatMap((pageId) =>
    spreadOf(project, pageId).lines!.map((line) => ({ pageId, lineId: line.id, lang: "en-US" as const, text: EN[line.text["de-DE"]!]!, by: "translation" as const })),
  );
  // The cover's title, as the translation step writes it.
  writes.push({ pageId: COVER_WORDS, lineId: "title", lang: "en-US", text: "Moon", by: "translation" });
  return withLineTexts(project, writes);
}

// ── 1. A book in one language does not change ──────────────────────────────
{
  const one = book();
  check(reconcilePageWords(one, one) === one, "A one-language book is changed by the gate.");
  check(repairPageWords(one) === one, "A one-language book is changed when it is opened.");
  const edited = setPageWords(one, "p1", "Lotta sah hinauf.\n\nSie winkte.");
  check(!spreadOf(edited, "p1").lines && boxText(pageOf(edited, "p1")) === "Lotta sah hinauf.\n\nSie winkte.", "A one-language page edit goes through lines.");
  check(bookLanguagesOf(one.config).join() === "de-DE" && otherLanguagesOf(one.config).length === 0, "A one-language book reads as several.");
}

// ── 2. Adding a language binds the pages without changing how they look ───
const added = ok(withLanguageAdded(book(), "en-US"), "add English").project;
{
  clean(added, "After adding English");
  check(otherLanguagesOf(added.config).join() === "en-US", "English is not among the book's languages.");
  check(boxText(pageOf(added, "p1")) === PROSE_DE && boxText(pageOf(added, "p2")) === VERSE_DE, "Binding changed the words a page shows.");
  check(pageOf(added, "p1").textBoxes[0]!.paragraphs[0]!.spans[0]!.bold === true, "Binding lost a word's style.");
  check(spreadOf(added, "p1").lines!.length === 2 && spreadOf(added, "p2").lines!.length === 4, "Pages were not split into their lines.");
  check(runsOf(pageOf(added, "p2")).length === 4, "A verse page is not bound line by line.");
  check(!spreadOf(added, "p3").lines, "A page without words got lines.");
  check((added.config.storyLines ?? []).length === 6, "The story was not split into lines.");
  const again = withLanguageAdded(added, "en-US");
  check(!again.ok && again.reason === "already", "A language was added twice.");
  const three = ok(withLanguageAdded(added, "fr-FR"), "add French").project;
  const four = withLanguageAdded(three, "it-IT");
  check(!four.ok && four.reason === "full", "A fourth language was added.");
}

// ── 3. Written lines appear where a reader expects them ───────────────────
const both = translated(added);
{
  clean(both, "After translating into English");
  check(
    boxText(pageOf(both, "p1")) === "Lotta sah hinauf. Der Mond war rund.\n\nLotta looked up. The moon was round.\n\nSie winkte ihm zu.\n\nShe waved at it.",
    `Prose is not interleaved paragraph by paragraph: ${JSON.stringify(boxText(pageOf(both, "p1")))}`,
  );
  check(
    boxText(pageOf(both, "p2")) ===
      "Der Mond ist rund,\nder Himmel ist weit.\n\nThe moon is round,\nthe sky is wide.\n\nLotta schläft ein,\nes ist Schlafenszeit.\n\nLotta falls asleep,\nit's time for sleep.",
    `Verse is not grouped stanza by stanza: ${JSON.stringify(boxText(pageOf(both, "p2")))}`,
  );
  check(spreadOf(both, "p1").text === PROSE_DE, "The plan's text is not the lead's after translating.");
  const line = spreadOf(both, "p1").lines![0]!;
  check(isLineCurrent(line, "en-US", "de-DE") && !line.made?.["en-US"]?.hand, "A translated line is not current, or is marked a hand fix.");
}

// ── 4. Editing words on the page changes exactly that line in that language ─
{
  const page = mapSpans(pageOf(both, "p1"), (text, lang) => (lang === "en-US" ? text.replace("waved at", "waved to") : text));
  const edited = reconcilePageWords(both, withPage(both, "p1", page));
  clean(edited, "After editing English on the page");
  const lines = spreadOf(edited, "p1").lines!;
  check(lines[1]!.text["en-US"] === "She waved to it." && lines[1]!.made?.["en-US"]?.hand === true, "An English edit on the page did not reach its line as a hand fix.");
  check(spreadOf(edited, "p1").text === PROSE_DE, "An English edit changed the lead's text.");

  const lead = mapSpans(pageOf(both, "p1"), (text, lang) => (lang === "de-DE" ? text.replace("winkte ihm zu", "winkte dem Mond zu") : text));
  const leadEdited = reconcilePageWords(both, withPage(both, "p1", lead));
  clean(leadEdited, "After editing the lead on the page");
  const after = spreadOf(leadEdited, "p1");
  check(after.text.includes("winkte dem Mond zu"), "A lead edit on the page did not reach the plan.");
  check(after.lines![1]!.id === spreadOf(both, "p1").lines![1]!.id, "An edited lead line lost its id.");
  check(!isLineCurrent(after.lines![1]!, "en-US", "de-DE") && isLineCurrent(after.lines![0]!, "en-US", "de-DE"), "Only the edited line's English should be out of date.");
  check(shownText(pageOf(leadEdited, "p1"), { lineId: after.lines![1]!.id, lang: "en-US" }) === "She waved at it.", "A lead edit changed the English on the page.");
}

// ── 5. Writing the lead into the plan keeps ids and shows new lines ───────
{
  const before = spreadOf(both, "p1").lines!;
  const edited = setPageWords(both, "p1", "Lotta sah hinauf. Der Mond war rund.\n\nSie winkte ihm zu.\n\nDann schlief sie.");
  clean(edited, "After writing the lead into the plan");
  const lines = spreadOf(edited, "p1").lines!;
  check(lines.length === 3 && lines[0]!.id === before[0]!.id && lines[1]!.id === before[1]!.id, "Lines that stayed lost their ids.");
  check(lines[0]!.text["en-US"] === before[0]!.text["en-US"], "A line that stayed lost its English.");
  check(boxText(pageOf(edited, "p1")).endsWith("She waved at it.\n\nDann schlief sie."), `A new lead line is not shown after the last one: ${JSON.stringify(boxText(pageOf(edited, "p1")))}`);

  const shorter = setPageWords(both, "p1", "Sie winkte ihm zu.");
  clean(shorter, "After removing a lead line in the plan");
  check(!boxText(pageOf(shorter, "p1")).includes("moon was round"), "A removed line's English stayed on the page.");
}

// ── 6. Enter inside a line is a soft break, never a new line ───────────────
{
  const page = pageOf(both, "p1");
  const lineId = spreadOf(both, "p1").lines![1]!.id;
  const box = page.textBoxes[0]!;
  // The reader presses Enter after "winkte": the paragraph splits, both halves keep the source.
  const paragraphs: TextParagraph[] = box.paragraphs.flatMap((p) => {
    const index = p.spans.findIndex((s) => s.source?.lineId === lineId && s.source.lang === "de-DE");
    if (index < 0) return [p];
    const span = p.spans[index]!;
    const [a, b] = [span.text.slice(0, span.text.indexOf(" ihm")), span.text.slice(span.text.indexOf(" ihm") + 1)];
    return [
      { ...p, spans: [...p.spans.slice(0, index), { ...span, text: a }] },
      { ...p, spans: [{ ...span, text: b }, ...p.spans.slice(index + 1)] },
    ];
  });
  const split = reconcilePageWords(both, withPage(both, "p1", { ...page, textBoxes: [{ ...box, paragraphs }] }));
  clean(split, "After a soft break");
  const line = spreadOf(split, "p1").lines!.find((l) => l.id === lineId)!;
  check(line.text["de-DE"] === `Sie winkte${SOFT_BREAK}ihm zu.`, `A soft break is not kept in the line: ${JSON.stringify(line.text["de-DE"])}`);
  check(spreadOf(split, "p1").lines!.length === 2 && spreadOf(split, "p1").text === PROSE_DE, "A soft break made a new line or changed the plan's text.");
  check(isLineCurrent(line, "en-US", "de-DE"), "A soft break made the English out of date.");
}

// ── 7. Removing a language keeps its words; adding it back is free ────────
{
  const removed = ok(withLanguageRemoved(both, "en-US"), "remove English").project;
  clean(removed, "After removing English");
  check(boxText(pageOf(removed, "p1")) === PROSE_DE && boxText(pageOf(removed, "p2")) === VERSE_DE, "Removing English left words or gaps on a page.");
  check(spreadOf(removed, "p1").lines![0]!.text["en-US"] === "Lotta looked up. The moon was round.", "Removing English lost its words.");
  const back = ok(withLanguageAdded(removed, "en-US"), "add English again").project;
  clean(back, "After adding English back");
  check(boxText(pageOf(back, "p1")) === boxText(pageOf(both, "p1")), "Adding English back did not show its kept words at once.");
  check(!withLanguageRemoved(both, "de-DE").ok, "The lead was removed.");
}

// ── 8. Making another language the lead moves no words ─────────────────────
{
  const led = ok(withLeadLanguage(both, "en-US"), "make English the lead").project;
  clean(led, "After making English the lead");
  check(led.config.contentLocale === "en-US" && otherLanguagesOf(led.config).join() === "de-DE", "The lead did not change.");
  check(spreadOf(led, "p1").text === PROSE && boxText(pageOf(led, "p1")) === boxText(pageOf(both, "p1")), "Changing the lead moved words.");
  check(isLineCurrent(spreadOf(led, "p1").lines![0]!, "de-DE", "en-US"), "The old lead is not current after the change.");
  const refused = withLeadLanguage(added, "en-US");
  check(!refused.ok && refused.reason === "unwritten" && (refused.pages ?? []).includes("p1"), "A language with no words yet became the lead.");
}

// ── 9. Any arrangement: lines in other boxes and alternating rows hold ─────
{
  // The reader moves the English of page 1 into a box of its own.
  const page = pageOf(both, "p1");
  const box = page.textBoxes[0]!;
  const german = { ...box, paragraphs: box.paragraphs.filter((p) => p.spans.every((s) => s.source?.lang !== "en-US")) };
  const english = { ...box, id: "b1-en", rect: { ...box.rect, y: 0.1 }, paragraphs: box.paragraphs.filter((p) => p.spans.some((s) => s.source?.lang === "en-US")) };
  const moved = reconcilePageWords(both, withPage(both, "p1", { ...page, textBoxes: [german, english] }));
  clean(moved, "After moving English into its own box");
  check(moved.design!.pages.p1!.textBoxes.length === 2, "A box of the reader's was removed.");
  const lines = spreadOf(moved, "p1").lines!;
  const retold = withLineTexts(moved, [{ pageId: "p1", lineId: lines[1]!.id, lang: "en-US", text: "She waved goodnight.", by: "translation" }]);
  clean(retold, "After rewriting a line shown in another box");
  check(textFromParagraphs(pageOf(retold, "p1").textBoxes[1]!.paragraphs) === "Lotta looked up. The moon was round.\n\nShe waved goodnight.", "A rewritten line did not stay in the reader's box.");
  check(textFromParagraphs(pageOf(retold, "p1").textBoxes[0]!.paragraphs) === PROSE_DE, "Rewriting English changed the German box.");

  // Clearing a line's English on the page takes it off this page and keeps its words.
  const hiddenId = lines[0]!.id;
  const cleared = mapSpans(pageOf(moved, "p1"), (text, lang, id) => (lang === "en-US" && id === hiddenId ? "" : text));
  const hid = reconcilePageWords(moved, withPage(moved, "p1", cleared));
  clean(hid, "After clearing a line's English");
  check(shownText(pageOf(hid, "p1"), { lineId: hiddenId, lang: "en-US" }) === undefined, "A cleared line is still on the page.");
  check(spreadOf(hid, "p1").lines![0]!.text["en-US"] === "Lotta looked up. The moon was round.", "Clearing a line on the page lost its words.");
  check((pageOf(hid, "p1").hiddenLines ?? []).some((h) => h.lineId === hiddenId && h.lang === "en-US"), "A cleared line is not marked as taken off.");
  const rewritten = withLineTexts(hid, [{ pageId: "p1", lineId: hiddenId, lang: "en-US", text: "Lotta looked up again.", by: "translation" }]);
  check(shownText(pageOf(rewritten, "p1"), { lineId: hiddenId, lang: "en-US" }) === undefined, "A line taken off on purpose came back when rewritten.");
  clean(rewritten, "After rewriting a line taken off");

  // Clearing a lead line removes the line in every language.
  const leadId = lines[1]!.id;
  const leadCleared = mapSpans(pageOf(moved, "p1"), (text, lang, id) => (lang === "de-DE" && id === leadId ? "" : text));
  const gone = reconcilePageWords(moved, withPage(moved, "p1", leadCleared));
  clean(gone, "After clearing a lead line");
  check(!spreadOf(gone, "p1").lines!.some((l) => l.id === leadId) && !boxText(pageOf(gone, "p1")).includes("waved"), "A cleared lead line stayed in another language.");
}

// ── 9b. Three languages, rows alternating in one box ──────────────────────
{
  const fr = ok(withLanguageAdded(both, "fr-FR"), "add French").project;
  const lines = spreadOf(fr, "p2").lines!;
  const FR = ["La lune est ronde,", "le ciel est grand.", "Lotta s'endort,", "il est temps."];
  const three = withLineTexts(fr, lines.map((line, i) => ({ pageId: "p2", lineId: line.id, lang: "fr-FR" as const, text: FR[i]!, by: "translation" as const })));
  clean(three, "With three languages");
  check(
    boxText(pageOf(three, "p2")) ===
      "Der Mond ist rund,\nder Himmel ist weit.\n\nThe moon is round,\nthe sky is wide.\n\nLa lune est ronde,\nle ciel est grand.\n\nLotta schläft ein,\nes ist Schlafenszeit.\n\nLotta falls asleep,\nit's time for sleep.\n\nLotta s'endort,\nil est temps.",
    `A third language is not grouped with its stanza: ${JSON.stringify(boxText(pageOf(three, "p2")))}`,
  );

  // The reader arranges page 2 as rows alternating German and English in one box.
  const p2 = pageOf(both, "p2");
  const ids = spreadOf(both, "p2").lines!.map((l) => l.id);
  const de = ["Der Mond ist rund,", "der Himmel ist weit.", "Lotta schläft ein,", "es ist Schlafenszeit."];
  const en = ["The moon is round,", "the sky is wide.", "Lotta falls asleep,", "it's time for sleep."];
  const spans = ids.flatMap((id, i) => [
    ...(i > 0 ? [{ text: "\n" }] : []),
    { text: de[i]!, source: { lineId: id, lang: "de-DE" as const } },
    { text: "\n" },
    { text: en[i]!, source: { lineId: id, lang: "en-US" as const } },
  ]);
  const rows = reconcilePageWords(both, withPage(both, "p2", { ...p2, textBoxes: [{ ...p2.textBoxes[0]!, paragraphs: [{ spans }] }] }));
  clean(rows, "With rows alternating languages");
  const retold = withLineTexts(rows, [{ pageId: "p2", lineId: ids[2]!, lang: "en-US", text: "Lotta drifts off,", by: "translation" }]);
  clean(retold, "After rewriting one row");
  check(
    boxText(pageOf(retold, "p2")) ===
      "Der Mond ist rund,\nThe moon is round,\nder Himmel ist weit.\nthe sky is wide.\nLotta schläft ein,\nLotta drifts off,\nes ist Schlafenszeit.\nit's time for sleep.",
    `Rewriting one row moved the others: ${JSON.stringify(boxText(pageOf(retold, "p2")))}`,
  );
}

// ── 10. Words bound to a line that is gone leave the page ──────────────────
{
  const page = pageOf(both, "p1");
  const box = page.textBoxes[0]!;
  const stray = { ...box, paragraphs: [...box.paragraphs, { spans: [{ text: "Ghost.", source: { lineId: "ln_gone", lang: "en-US" as const } }] }] };
  const fixed = reconcilePageWords(both, withPage(both, "p1", { ...page, textBoxes: [stray] }));
  clean(fixed, "After a stray binding");
  check(!boxText(pageOf(fixed, "p1")).includes("Ghost."), "Words bound to a missing line stayed.");
  // The reader's own words in the same box stay.
  const own = { ...box, paragraphs: [...box.paragraphs, { spans: [{ text: "Für Lotta." }] }] };
  const kept = reconcilePageWords(both, withPage(both, "p1", { ...page, textBoxes: [own] }));
  check(boxText(pageOf(kept, "p1")).endsWith("Für Lotta."), "The reader's own words were touched.");
  clean(kept, "With the reader's own words");
}

// ── 11. Undo: putting a page back puts its words back ──────────────────────
{
  const page = mapSpans(pageOf(both, "p1"), (text, lang) => (lang === "en-US" ? text.replace("waved at", "waved to") : text));
  const edited = reconcilePageWords(both, withPage(both, "p1", page));
  const undone = reconcilePageWords(edited, withPage(edited, "p1", pageOf(both, "p1")));
  clean(undone, "After undoing a page edit");
  check(spreadOf(undone, "p1").lines![1]!.text["en-US"] === "She waved at it.", "Undoing the page did not bring the line's words back.");
}

// ── 12. Names in every language ───────────────────────────────────────────
{
  const named = { ...both.config, languages: { ...both.config.languages!, names: { "en-US": { bear: "Bear" } } } };
  check(nameIn(named, { id: "bear", name: "Bär" }, "en-US") === "Bear" && nameIn(named, { id: "bear", name: "Bär" }, "de-DE") === "Bär", "A name in a language is not read.");
  check(nameIn(named, { id: "lotta", name: "Lotta" }, "en-US") === "Lotta", "A name without a translation is not the lead's.");
  const removed = ok(withLanguageRemoved({ ...both, config: named }, "en-US"), "remove").project;
  check(removed.config.languages?.names?.["en-US"]?.bear === "Bear", "A language's names were lost when it was taken off.");
}

// ── 13. Lines: split, joined and matched again ─────────────────────────────
{
  check(splitLines("A,\nB.\n\nC.").map((p) => `${p.text}:${p.sep ?? ""}`).join("|") === "A,:line|B.:paragraph|C.:", "Lines are not split by rows and paragraphs.");
  const first = relineText([], "One.\n\nTwo.\n\nThree.", "en-US");
  const second = relineText(first, "One.\n\nTwo, changed.\n\nThree.\n\nFour.", "en-US");
  check(second[0]!.id === first[0]!.id && second[1]!.id === first[1]!.id && second[2]!.id === first[2]!.id && !first.some((l) => l.id === second[3]!.id), "Matching lines again lost or reused ids.");
  const swapped = relineText(first, "Three.\n\nOne.", "en-US");
  check(swapped[0]!.id === first[2]!.id || swapped[1]!.id === first[0]!.id, "Lines that moved lost their ids.");
}

// ── 13b. The story's lines follow its text; the page wins when both changed ─
{
  const story = added.config.storyLines!;
  const rewritten = reconcilePageWords(added, { ...added, config: { ...added.config, storyText: added.config.storyText.replace("Sie winkte ihm zu.", "Sie winkte.") } });
  clean(rewritten, "After the story's text changed");
  const lines = rewritten.config.storyLines!;
  check(lines.length === story.length && lines[1]!.id === story[1]!.id && lines[1]!.text["de-DE"] === "Sie winkte.", "The story's lines did not follow its text.");

  const lineId = spreadOf(both, "p1").lines![1]!.id;
  const page = mapSpans(pageOf(both, "p1"), (text, lang, id) => (lang === "en-US" && id === lineId ? "She waved from the page." : text));
  const plan = withLineTexts(both, [{ pageId: "p1", lineId, lang: "en-US", text: "She waved from the plan.", by: "translation" }]);
  const bothChanged = reconcilePageWords(both, withPage(plan, "p1", page));
  clean(bothChanged, "After both sides changed");
  check(spreadOf(bothChanged, "p1").lines![1]!.text["en-US"] === "She waved from the page.", "The page did not win when both changed.");
}

// ── 14. Two devices: lines merge by line and language ─────────────────────
{
  const lines = spreadOf(both, "p1").lines!;
  const mine = withLineTexts(both, [{ pageId: "p1", lineId: lines[0]!.id, lang: "en-US", text: "Lotta looked up high.", by: "reader" }]);
  const theirs = withLineTexts(both, [{ pageId: "p1", lineId: lines[1]!.id, lang: "en-US", text: "She waved hello.", by: "reader" }]);
  const merged = mergeBooks(both, mine, theirs);
  check(merged.conflicts.length === 0, `Edits to different lines conflicted: ${merged.conflicts.join(", ")}`);
  const result = repairPageWords(merged.project);
  clean(result, "After merging two devices");
  const out = spreadOf(result, "p1").lines!;
  check(out[0]!.text["en-US"] === "Lotta looked up high." && out[1]!.text["en-US"] === "She waved hello.", "A merge lost one device's line.");
  const clash = withLineTexts(both, [{ pageId: "p1", lineId: lines[0]!.id, lang: "en-US", text: "Lotta looked away.", by: "reader" }]);
  check(mergeBooks(both, mine, clash).conflicts.length > 0, "The same line edited differently on two devices did not conflict.");
}


// ── Translation (step 2): line by line, by id, checked per language ────────
{
  type Req = { schemaName?: string; messages: { role: string; content: string }[] };
  const provider = googleTextProvider as unknown as { generateStructured: (creds: unknown, req: Req) => Promise<unknown> };
  const original = provider.generateStructured;
  const calls: { name: string; system: string; user: string }[] = [];
  let lineAnswer: (key: string, text: string, user: string) => string | null = (_k, text) => EN[text] ?? `[x] ${text}`;
  let verseChanges: { before: string; after: string; reason: string }[] = [];
  // The translator's model is gone (a 404 on every call): nothing can be written.
  let translatorDown = false;
  provider.generateStructured = async (_creds, req) => {
    const system = req.messages.find((m) => m.role === "system")?.content ?? "";
    const user = req.messages.find((m) => m.role === "user")?.content ?? "";
    calls.push({ name: req.schemaName ?? "", system, user });
    if (translatorDown && (req.schemaName === "book_translate" || req.schemaName === "book_names")) {
      throw new ProviderError("model not found", { kind: "not_found", provider: "google", status: 404 });
    }
    if (req.schemaName === "book_translate" || req.schemaName === "book_back_translate") {
      const rows = [...user.matchAll(/^(L\d+): (.*)$/gmu)].map((m) => ({ key: m[1]!, text: m[2]! }));
      return {
        lines: rows
          .map((row) => ({ id: row.key, text: req.schemaName === "book_back_translate" ? `(says) ${row.text}` : lineAnswer(row.key, row.text, user) }))
          .filter((row): row is { id: string; text: string } => row.text !== null),
      };
    }
    if (req.schemaName === "book_names") {
      const rows = [...user.matchAll(/^(N\d+): (.*) \[/gmu)].map((m) => ({ id: m[1]!, name: m[2]! }));
      return { names: rows.map((row) => ({ id: row.id, name: row.name === "der kleine Bär" ? "Little Bear" : row.name })) };
    }
    if (req.schemaName === "book_style") return { rhymes: true, tone: "gentle and sleepy at bedtime always" };
    if (req.schemaName === "story_verse") return { changes: verseChanges };
    throw new Error(`unexpected call ${req.schemaName}`);
  };
  const model: TranslateModel = { provider: "google", model: "fake", creds: { apiKey: "x" } };
  const steps: string[] = [];
  const run = <T,>(step: string, fn: () => Promise<T>) => {
    steps.push(step);
    return fn();
  };
  const translate = (project: Project, extra: Partial<Parameters<typeof translateBookLines>[0]> = {}) =>
    translateBookLines({ project, translator: model, verse: model, style: model, run, ...extra });

  try {
    // A whole book: every line written by id, one call per page, nothing on screen moves.
    const result = await translate(added);
    const pageCalls = calls.filter((c) => c.name === "book_translate").length;
    // Two pages and the cover's title.
    check(pageCalls === 3, `Each page with words (and the cover) should be one call; got ${pageCalls}.`);
    check(calls.every((c) => !/^L\d+: Lotta/mu.test(c.system)), "A line to translate leaked into the system prompt.");
    check(result.writes.length === 7 && result.writes.every((w) => w.by === "translation" && w.lang === "en-US"), `Expected seven English writes (six lines and the title), got ${result.writes.length}.`);
    check(steps.filter((st) => st === "bookTranslate@en-US").length === 3, `Steps are not booked per language: ${steps.join(", ")}`);
    const done = withBookTranslation(added, result);
    clean(done, "After translating");
    check(Boolean(coverLineIn(done, "title", "en-US")) && done.title === "Mond", "The title was not written in English, or the lead's title moved.");
    const p1 = spreadOf(done, "p1").lines!;
    check(p1[0]!.text["en-US"] === EN[p1[0]!.text["de-DE"]!] && isLineCurrent(p1[0]!, "en-US", "de-DE"), "A translated line is wrong or not current.");
    check(result.checks.length === 1 && result.checks[0]!.failed.length === 0, "The language's check is missing or names a failure.");
    check(!translationFailed(result) && languagesNotWritten(result).length === 0, "A run that wrote its language reads as failed.");

    // Every call fails: no language written, and the run says it failed (the server records it so,
    // and the studio says plainly that writing the language did not work, with "Write it again").
    translatorDown = true;
    const down = await translate(added);
    translatorDown = false;
    check(down.writes.length === 0 && down.checks[0]!.written === 0 && down.checks[0]!.failed.length > 0, "A run whose every call failed did not name its failed pages.");
    check(translationFailed(down) && languagesNotWritten(down).join() === "en-US", "A run that wrote nothing because its calls failed does not read as failed.");

    // Nothing out of date: no call at all.
    calls.length = 0;
    const again = await translate(done);
    check(again.writes.length === 0 && calls.filter((c) => c.name === "book_translate").length === 0, "An up-to-date book was translated again.");
    check(!translationFailed(again), "An up-to-date book (nothing to write) reads as a failed run.");

    // The lead changes on one line: only that line is written; the page's other lines are given as kept.
    const lead0 = spreadOf(done, "p1").lines![0]!;
    const changed = withLineTexts(done, [{ pageId: "p1", lineId: lead0.id, lang: "de-DE", text: "Lotta sah zum Mond.", by: "reader" }]);
    calls.length = 0;
    lineAnswer = (_k, text) => (text === "Lotta sah zum Mond." ? "Lotta looked at the moon." : EN[text] ?? `[x] ${text}`);
    const one = await translate(changed);
    const oneCall = calls.find((c) => c.name === "book_translate");
    check(one.writes.length === 1 && one.writes[0]!.lineId === lead0.id, `Only the changed line should be written; got ${one.writes.length}.`);
    check(Boolean(oneCall && /She waved at it\./u.test(oneCall.user) && !/^L2:/mu.test(oneCall.user)), "The page's other lines were not given as kept, or were written again.");
    const oneDone = withBookTranslation(changed, one);
    clean(oneDone, "After translating one changed line");
    check(spreadOf(oneDone, "p1").lines![0]!.text["en-US"] === "Lotta looked at the moon.", "The changed line's translation was not applied.");

    // A write the lead has moved past is dropped, never marked current.
    const moved = withLineTexts(changed, [{ pageId: "p1", lineId: lead0.id, lang: "de-DE", text: "Lotta sah zur Sonne.", by: "reader" }]);
    const stale = withBookTranslation(moved, one);
    const staleLine = spreadOf(stale, "p1").lines![0]!;
    check(!isLineCurrent(staleLine, "en-US", "de-DE") && staleLine.text["en-US"] !== "Lotta looked at the moon.", "A translation of words the lead no longer says was applied.");
    clean(stale, "After a stale translation");

    // A hand fix stays until the lead changes, unless asked (force).
    const verseLine = spreadOf(oneDone, "p2").lines![0]!;
    const hand = withLineTexts(oneDone, [{ pageId: "p2", lineId: verseLine.id, lang: "en-US", text: "The moon is big and round,", by: "reader" }]);
    const handRun = await translate(hand);
    check(handRun.writes.length === 0, "A hand fix was translated over.");
    const forced = await translate(hand, { force: true, pageIds: ["p2"] });
    check(forced.writes.length === 4 && forced.writes.every((w) => w.pageId === "p2"), `Force on one page should rewrite its four lines; got ${forced.writes.length}.`);

    // A line the model leaves out is asked for again, on the repair step.
    steps.length = 0;
    let firstTry = true;
    lineAnswer = (key, text, user) => {
      if (key === "L2" && firstTry && !/previous attempt/u.test(user)) {
        firstTry = false;
        return null;
      }
      return EN[text] ?? `[x] ${text}`;
    };
    const repaired = await translate(added, { pageIds: ["p1"] });
    check(steps.includes("bookRepair@en-US") && repaired.writes.length === 2, `A missing line was not repaired: ${steps.join(", ")}; ${repaired.writes.length} writes.`);
    lineAnswer = (_k, text) => EN[text] ?? `[x] ${text}`;

    // Names: decided once per language before the pages; every page must still name them.
    const bearText = "Der kleine Bär sah hinauf.\n\nSie winkte ihm zu.";
    let bear = setPageWords(added, "p1", bearText);
    bear = withSpreads(bear, (spreads) => spreads.map((sp) => (sp.id === "p1" ? { ...sp, anchorIds: ["a1"] } : sp)));
    bear = { ...bear, anchors: [{ id: "a1", name: "der kleine Bär", type: "character" } as never, { id: "a2", name: "Lotta", type: "character", castId: "c1" } as never] };
    calls.length = 0;
    steps.length = 0;
    let named = 0;
    lineAnswer = (_k, text, user) => {
      if (text === "Der kleine Bär sah hinauf.") {
        named += 1;
        return /Little Bear/u.test(user) && /previous attempt/u.test(user) ? "Little Bear looked up." : "It looked up.";
      }
      return EN[text] ?? `[x] ${text}`;
    };
    const bearRun = await translate(bear, { pageIds: ["p1"] });
    const namesCall = calls.find((c) => c.name === "book_names");
    check(Boolean(namesCall) && !/Lotta/u.test(namesCall!.user.split("The story")[0]!), "Names were not asked for, or a cast member's name was offered for translation.");
    check(steps.indexOf("bookNames@en-US") < steps.indexOf("bookTranslate@en-US"), "Names were not decided before the pages.");
    check(bearRun.names["en-US"]?.a1 === "Little Bear" && !bearRun.names["en-US"]?.a2, "The bear's English name is missing, or Lotta's was translated.");
    check(named === 2 && bearRun.checks[0]!.unnamed.length === 0, `A page that dropped a name was not repaired (calls ${named}, unnamed ${JSON.stringify(bearRun.checks[0]!.unnamed)}).`);
    const bearDone = withBookTranslation(bear, bearRun);
    check(nameIn(bearDone.config, { id: "a1", name: "der kleine Bär" }, "en-US") === "Little Bear", "The new name was not stored for the language.");
    const kept = withBookTranslation(
      { ...bearDone, config: { ...bearDone.config, languages: { ...bearDone.config.languages!, names: { "en-US": { a1: "Teddy" } } } } },
      bearRun,
    );
    check(kept.config.languages!.names!["en-US"]!.a1 === "Teddy", "A name the parent chose was overwritten by a translation.");
    clean(bearDone, "After translating with names");
    check(mentions("Die Bären schliefen.", "der kleine Bär") && !mentions("Der Hund schlief.", "Bär"), "Name matching is wrong.");
    lineAnswer = (_k, text) => EN[text] ?? `[x] ${text}`;

    // Two other languages at the same time: each its own calls, its own check.
    const three = ok(withLanguageAdded(added, "fr-FR"), "add French").project;
    calls.length = 0;
    steps.length = 0;
    const both2 = await translate(three);
    check(both2.checks.map((c) => c.lang).sort().join() === "en-US,fr-FR", "Not every language was checked.");
    check(steps.includes("bookTranslate@fr-FR") && steps.includes("bookTranslate@en-US"), "A language was not written.");
    clean(withBookTranslation(three, both2), "After translating into two languages");

    // Verse: an English lead that rhymes, German that misses one pair → the verse editor fixes only that pair.
    const VERSE_EN = "The moon shines on the roof,\nthe owl is still awake.\nThe night is soft and deep,\nthe child is fast asleep.\n\nThe light is small and fine,\nit shines so brightly in.\nA tree stands in the wind,\nit hears the bird so quick.";
    const DE: Record<string, string> = {
      "The moon shines on the roof,": "Der Mond scheint auf das Dach,",
      "the owl is still awake.": "die Eule ist noch wach.",
      "The night is soft and deep,": "Die Nacht ist weich und tief,",
      "the child is fast asleep.": "das Kind ist eingeschlummert.",
      "The light is small and fine,": "Das Licht ist klein und fein,",
      "it shines so brightly in.": "es scheint so hell herein.",
      "A tree stands in the wind,": "Ein Baum steht hoch im Wind,",
      "it hears the bird so quick.": "er hört den Vogel geschwind.",
    };
    let en = book("en-US");
    en = setPageWords(en, "p1", VERSE_EN);
    en = setPageWords(en, "p2", "");
    en = ok(withLanguageAdded(en, "de-DE"), "add German").project;
    lineAnswer = (_k, text) => DE[text] ?? `[x] ${text}`;
    verseChanges = [{ before: "das Kind ist eingeschlummert.", after: "das Kind schon lange schlief.", reason: "rhyme" }];
    calls.length = 0;
    steps.length = 0;
    const verseRun = await translate(en);
    const verseCheck = verseRun.checks[0]!;
    check(steps.includes("bookVerse@de-DE") && verseCheck.rhymes === "fixed" && verseCheck.rhymeFaults === 0, `The German rhyme was not fixed: ${JSON.stringify(verseCheck)} ${steps.join(", ")}`);
    check(verseRun.writes.some((w) => w.text === "das Kind schon lange schlief."), "The verse fix did not reach its line.");
    check(steps.includes("bookStyle") && verseRun.style?.tone === "gentle and sleepy at bedtime always", `Own words' tone was not read (or not cut to six words): ${verseRun.style?.tone}`);
    // The story's pages are told to rhyme; the cover's title is translated plainly.
    const translateSystems = calls.filter((c) => c.name === "book_translate").map((c) => c.system);
    check(translateSystems.some((system) => /RHYME:/u.test(system) && /Form: verse/u.test(system)), "The translator was not told to keep the verse and rhyme.");
    check(translateSystems.some((system) => !/RHYME:/u.test(system)), "The cover's title was told to rhyme.");
    const verseDone = withBookTranslation(en, verseRun);
    clean(verseDone, "After translating verse");
    check(verseDone.config.languages?.style?.of === verseRun.style?.of, "The style read was not stored.");
    // Read once: the stored note matches the words, so no style call next time.
    steps.length = 0;
    await translate(verseDone, { force: true });
    check(!steps.includes("bookStyle"), "The style of unchanged words was read again.");

    // Stay close: no rhyme step, and the translator is told to stay close.
    const close = { ...en, config: { ...en.config, languages: { ...en.config.languages!, rhyme: { "de-DE": "close" as const } } } };
    calls.length = 0;
    steps.length = 0;
    const closeRun = await translate(close);
    check(closeRun.checks[0]!.rhymes === "off" && !steps.includes("bookVerse@de-DE"), "Stay close still ran the rhyme step.");
    check(calls.some((c) => c.name === "book_translate" && /STAY CLOSE/u.test(c.system)), "The translator was not told to stay close.");
    lineAnswer = (_k, text) => EN[text] ?? `[x] ${text}`;
    verseChanges = [];

    // What it says: by id, in the reader's language.
    const lines = spreadOf(done, "p1").lines!;
    const says = await backTranslateLines({ lines: lines.map((l) => ({ id: l.id, text: l.text["en-US"]! })), source: "en-US", readerLocale: "de", model, run });
    check(says[lines[0]!.id] === `(says) ${lines[0]!.text["en-US"]}` && Object.keys(says).length === lines.length, "What it says did not come back by line id.");
    check(steps.includes("bookBackTranslate@en-US"), "What it says is not booked per language.");
  } finally {
    provider.generateStructured = original;
  }

  // The style card, in code.
  check(refrainsOf(["Hop, hop, little frog!", "He jumped.", "Hop, hop, little frog."]).length === 1, "A refrain was not found.");
  check(soundWordsOf("The rain went drip drip drip and the wind went whooosh.").join() === "drip drip drip,whooosh", `Sound words: ${soundWordsOf("The rain went drip drip drip and the wind went whooosh.").join()}`);
  check(styleSignature("A  b") === styleSignature("a b") && styleSignature("a b") !== styleSignature("a c"), "The style signature is not stable.");
  const prose = readStyleCard(added.config, spreadOf(added, "p1").lines!);
  check(prose.card.form === "prose" && !prose.card.rhymes, "Prose read as verse.");

  // Costs: per-language steps are billed as their step; the admin sees them per language.
  const split = splitBillableUsage([
    { step: "bookTranslate@de-DE", modality: "text" },
    { step: "bookVerse@de-DE", modality: "text" },
    { step: "bookRepair@fr-FR", modality: "text" },
  ] as never[]);
  check(split.billable.length === 1 && split.unbilled.length === 2, "Per-language checks are billed to the parent.");
  const byLang = costByLanguage([{ costUsd: { total: 0.03, billable: 0.02, unbilled: 0.01, byStep: { "bookTranslate@de-DE": 0.02, "bookVerse@de-DE": 0.01, bookStyle: 0.001 } } }]);
  check(byLang.length === 2 && byLang.every((row) => row.lang === "de-DE"), "The admin's per-language costs are wrong.");
}

// ── Scope (step 3): who follows an edit, and how far ──────────────────────
{
  // How much a line changed, by code alone.
  check(classifyLineChange("der Himmel ist weit.", "der Himmal ist weit.") === "minor", "A typo was not minor.");
  check(classifyLineChange("Sie winkte ihm zu.", "Sie winkte ihm zu!") === "minor", "Punctuation was not minor.");
  check(classifyLineChange("Der Mond war rund.", "Der Mond war groß.") === "meaning", "One word swapped was not a question of meaning.");
  check(classifyLineChange("Lotta winkte.", "Mia winkte.", ["Lotta", "Mia"]) === "story", "A name changed was not a story change.");
  check(classifyLineChange("Sie sah 3 Sterne.", "Sie sah 5 Sterne.") === "story", "A number changed was not a story change.");
  check(
    classifyLineChange("Lotta sah hinauf. Der Mond war rund.", "Lotta rannte schnell nach Hause und versteckte sich.") === "story",
    "A rewritten line was not a story change.",
  );

  const base = translated(added);
  const p1 = () => spreadOf(base, "p1").lines!;
  const p2 = () => spreadOf(base, "p2").lines!;
  const lead = (project: Project, pageId: string, lineId: string, text: string) =>
    withLineTexts(project, [{ pageId, lineId, lang: "de-DE", text, by: "reader" }]);
  const english = (project: Project, pageId: string, lineId: string, text: string) =>
    withLineTexts(project, [{ pageId, lineId, lang: "en-US", text, by: "reader", from: spreadOf(project, pageId).lines!.find((l) => l.id === lineId)!.text["de-DE"] }]);

  // A typo in the lead: the other languages stay current, no call.
  const typo = lead(base, "p2", p2()[1]!.id, "der Himmal ist weit.");
  const typoPlan = planLanguageFollow(base, typo);
  check(typoPlan.restamps.length === 1 && typoPlan.questions.length === 0 && typoPlan.rewrites.length === 0, `A lead typo should only restamp: ${JSON.stringify(typoPlan)}`);
  const restamped = withLinesRestamped(typo, typoPlan.restamps);
  check(isLineCurrent(spreadOf(restamped, "p2").lines![1]!, "en-US", "de-DE"), "After a lead typo the English line is out of date.");
  clean(restamped, "After a lead typo");

  // What happens changes in the lead: that page's line is rewritten in the others.
  const story = lead(base, "p1", p1()[0]!.id, "Lotta rannte schnell nach Hause und versteckte sich.");
  const storyPlan = planLanguageFollow(base, story);
  check(
    storyPlan.rewrites.length === 1 && storyPlan.rewrites[0]!.source === "de-DE" && storyPlan.rewrites[0]!.pageId === "p1" && storyPlan.rewrites[0]!.lineIds.join() === p1()[0]!.id,
    `A lead story change should rewrite its line: ${JSON.stringify(storyPlan)}`,
  );

  // One word in the lead: asked, not guessed.
  const meaning = lead(base, "p1", p1()[0]!.id, "Lotta sah hinauf. Der Mond war groß.");
  const meaningPlan = planLanguageFollow(base, meaning);
  check(meaningPlan.questions.length === 1 && meaningPlan.questions[0]!.lang === "de-DE" && meaningPlan.rewrites.length === 0, `A one-word lead change should ask: ${JSON.stringify(meaningPlan)}`);
  check(meaningPlan.questions[0]!.lineIds.join() === p1()[0]!.id, `A one-word change asks about its own line only, not the page's others: ${JSON.stringify(meaningPlan.questions[0]?.lineIds)}`);

  // A hand fix in English: one word asks; a new event is written from English into the lead.
  const handWord = english(base, "p1", p1()[0]!.id, "Lotta looked up. The moon was big.");
  const handWordPlan = planLanguageFollow(base, handWord);
  check(handWordPlan.questions.length === 1 && handWordPlan.questions[0]!.lang === "en-US", `A one-word hand fix should ask: ${JSON.stringify(handWordPlan)}`);
  check(spreadOf(handWord, "p1").lines![0]!.made?.["en-US"]?.hand === true, "A hand fix is not marked as one.");
  const handStory = english(base, "p1", p1()[0]!.id, "Lotta ran home and hid under her bed.");
  const handStoryPlan = planLanguageFollow(base, handStory);
  check(handStoryPlan.rewrites.length === 1 && handStoryPlan.rewrites[0]!.source === "en-US", `A hand story change should be written from English: ${JSON.stringify(handStoryPlan)}`);

  // A rename that changed every language in one write follows nothing.
  const lotta = { ...newCastMember(), name: "Lotta" };
  const withCast: Project = { ...base, config: { ...base.config, storyBrief: { ...createDefaultStoryBrief("guided"), cast: [lotta] } } };
  const renaming = renamePersonEverywhere(withCast, lotta.id, "Mia");
  if ("refused" in renaming) throw new Error(`rename refused: ${renaming.refused}`);
  const renamed = renaming.project;
  check(spreadOf(renamed, "p1").lines![0]!.text["en-US"]!.startsWith("Mia"), "A rename did not reach the English lines.");
  const renamePlan = planLanguageFollow(withCast, renamed);
  check(renamePlan.questions.length === 0 && renamePlan.rewrites.length === 0, `A rename everywhere asked or rewrote: ${JSON.stringify(renamePlan)}`);
  check(spreadOf(renamed, "p1").lines!.every((l) => isLineCurrent(l, "en-US", "de-DE")), "A rename everywhere left a line out of date.");
  clean(renamed, "After a rename everywhere");

  // A book in one language plans nothing.
  const single = book();
  check(!hasFollowUp(planLanguageFollow(single, setPageWords(single, "p1", "Ganz anders."))), "A book in one language planned a follow-up.");

  // Two plans as one: a rewrite covers a question on the same page and language.
  const merged = mergeFollowPlans(meaningPlan, storyPlan);
  check(merged.questions.length === 0 && merged.rewrites.length === 1, `A rewrite did not cover the question: ${JSON.stringify(merged)}`);
  const twice = mergeFollowPlans(meaningPlan, planLanguageFollow(meaning, lead(meaning, "p1", p1()[0]!.id, "Lotta sah hinauf. Der Mond war klein.")));
  check(twice.questions.length === 1 && twice.questions[0]!.before === meaningPlan.questions[0]!.before, "Two questions on one line did not keep the first before.");

  // The chat, in one language: a word swapped in English lands on its line, by the reader.
  const swap = pageWordsInLanguage(base, "p1", "en-US", "big", "round");
  check(swap.ok && swap.writes.length === 1 && swap.writes[0]!.text === "Lotta looked up. The moon was big.", `The English word swap is wrong: ${JSON.stringify(swap)}`);
  if (swap.ok) {
    const swapped = withLineTexts(base, swap.writes);
    check(spreadOf(swapped, "p1").lines![0]!.text["de-DE"] === p1()[0]!.text["de-DE"], "An English word swap changed the German.");
    check(boxText(pageOf(swapped, "p1")).includes("The moon was big."), "An English word swap is not on the page.");
    clean(swapped, "After an English word swap");
  }
  const whole = pageWordsInLanguage(base, "p2", "en-US", "One line for four.");
  check(!whole.ok && whole.reason === "lineCount" && whole.lines === 4, "New words that do not fit the page's lines were not refused.");
  check(!pageWordsInLanguage(base, "p1", "en-US", "x", "elephant").ok, "A word not on the page was replaced.");
  check(namedBookLanguage(base, "English").kind === "other" && namedBookLanguage(base, "the English").kind === "other", "English was not found by name.");
  check(namedBookLanguage(base, "Deutsch").kind === "lead" && namedBookLanguage(base, "de").kind === "lead", "The lead was not found by name.");
  check(namedBookLanguage(base, "French").kind === "notInBook" && namedBookLanguage(base, "").kind === "unnamed", "A language the book is not in was accepted.");

  // The follow-up, with a fake model.
  type Req = { schemaName?: string; messages: { role: string; content: string }[] };
  const provider = googleTextProvider as unknown as { generateStructured: (creds: unknown, req: Req) => Promise<unknown> };
  const original = provider.generateStructured;
  const DE: Record<string, string> = { "Lotta ran home and hid under her bed.": "Lotta rannte nach Hause und versteckte sich unter dem Bett." };
  const asked: string[] = [];
  let scopeAnswer: unknown = { changesWhatHappens: true };
  provider.generateStructured = async (_creds, req) => {
    const user = req.messages.find((m) => m.role === "user")?.content ?? "";
    asked.push(req.schemaName ?? "");
    if (req.schemaName === "book_translate" || req.schemaName === "book_revise") {
      const rows = [...user.matchAll(/^(L\d+): (.*)$/gmu)].map((m) => ({ key: m[1]!, text: m[2]! }));
      return {
        lines: rows.map((row) => ({
          id: row.key,
          text: req.schemaName === "book_revise" ? `${row.text} Hooray!` : DE[row.text] ?? (row.text === "Lotta rannte schnell nach Hause und versteckte sich." ? "Lotta ran home fast and hid." : `[x] ${row.text}`),
        })),
      };
    }
    if (req.schemaName === "book_scope") {
      if (scopeAnswer instanceof Error) throw scopeAnswer;
      return scopeAnswer;
    }
    if (req.schemaName === "book_style") return { rhymes: false, tone: "calm" };
    if (req.schemaName === "story_verse") return { changes: [] };
    if (req.schemaName === "book_names") return { names: [] };
    throw new Error(`unexpected call ${req.schemaName}`);
  };
  const model: TranslateModel = { provider: "google", model: "fake", creds: { apiKey: "x" } };
  const steps: string[] = [];
  const run = <T,>(step: string, fn: () => Promise<T>) => {
    steps.push(step);
    return fn();
  };
  const deps: FollowDeps = {
    ask: (_project, q) => askChangeScope({ lang: q.lang, before: q.before, after: q.after, model, run }),
    translate: (project, options) => translateBookLines({ project, translator: model, verse: model, style: model, run, ...options }),
  };
  try {
    // "Does it change what happens?" No: the English stays and reads as current.
    scopeAnswer = { changesWhatHappens: false };
    const no = await runFollowUp(meaning, meaningPlan, deps);
    check(no.report.keptLocal === 1 && no.report.updated.length === 0, `A "no" should keep the edit local: ${JSON.stringify(no.report)}`);
    const kept = no.apply(meaning);
    check(isLineCurrent(spreadOf(kept, "p1").lines![0]!, "en-US", "de-DE"), "A kept lead edit left the English out of date.");
    check(steps.includes("bookScope@de-DE"), "The scope question is not booked per language.");

    // Yes: the English is written again from the new lead.
    scopeAnswer = { changesWhatHappens: true };
    const yes = await runFollowUp(meaning, meaningPlan, deps);
    check(yes.report.updated.some((u) => u.lang === "en-US" && u.pageIds.includes("p1")), `A "yes" did not update English: ${JSON.stringify(yes.report)}`);
    const followed = yes.apply(meaning);
    check(isLineCurrent(spreadOf(followed, "p1").lines![0]!, "en-US", "de-DE"), "After a follow-up the English is out of date.");
    clean(followed, "After a lead follow-up");
    check(/English/u.test(describeFollowUp(followed, yes.report) ?? ""), "The follow-up message does not name English.");

    // Can't tell: carried along.
    scopeAnswer = new Error("down");
    const unsure = await runFollowUp(meaning, meaningPlan, deps);
    check(unsure.report.updated.length === 1, "An unanswered scope question was not carried along.");

    // A hand story change in English is written into the lead, and the English stays as typed.
    const fromEnglish = await runFollowUp(handStory, handStoryPlan, deps);
    const intoLead = fromEnglish.apply(handStory);
    const line = spreadOf(intoLead, "p1").lines![0]!;
    check(line.text["de-DE"] === DE["Lotta ran home and hid under her bed."], `The lead was not written from English: ${line.text["de-DE"]}`);
    check(line.text["en-US"] === "Lotta ran home and hid under her bed." && isLineCurrent(line, "en-US", "de-DE"), "The English source is changed or out of date.");
    check(fromEnglish.report.updated.some((u) => u.lang === "de-DE"), "Writing the lead is not reported.");
    clean(intoLead, "After writing the lead from English");

    // A hand fix written over by a lead story change is reported.
    const handThenLead = lead(handWord, "p1", p1()[0]!.id, "Lotta rannte schnell nach Hause und versteckte sich.");
    const over = await runFollowUp(handThenLead, planLanguageFollow(handWord, handThenLead), deps);
    check(over.report.replaced.some((r) => r.lang === "en-US" && r.pageId === "p1"), `A replaced hand fix was not reported: ${JSON.stringify(over.report)}`);
    check(/hand|changed yourself|your own/iu.test(describeFollowUp(over.apply(handThenLead), over.report) ?? ""), "The message does not mention the replaced hand fix.");

    // One language reworked from the chat: only English, by the reader.
    const revised = await reviseLanguageLines({ project: base, lang: "en-US", instruction: "more cheerful", model, run });
    check(revised.length === 6 && revised.every((w) => w.lang === "en-US" && w.by === "reader"), `The English rework is wrong: ${revised.length}`);
    const reworked = withLineTexts(base, revised);
    check(spreadOf(reworked, "p1").lines!.every((l) => l.text["en-US"]!.endsWith("Hooray!") && l.text["de-DE"] === p1().find((o) => o.id === l.id)!.text["de-DE"]), "The rework changed the German or missed English.");
    clean(reworked, "After an English rework");
    check(steps.includes("bookRevise@en-US"), "The rework is not booked per language.");
  } finally {
    provider.generateStructured = original;
  }
  const scopeSplit = splitBillableUsage([{ step: "bookScope@de-DE", modality: "text" }] as never[]);
  check(scopeSplit.unbilled.length === 1, "The scope question is billed.");
}

// ── The editor (step 4): checks in plain words, Undo with words, typing keeps bindings ──
{
  const base = translated(added);
  // Every line written, current, nobody missing.
  const fine = languageStatus(base, "en-US");
  check(fine.missing.length === 0 && fine.behind.length === 0 && fine.handFixes === 0, `A written language reads as unfinished: ${JSON.stringify(fine)}`);
  check(plainChecks(base, fine).parts.some((p) => p.key === "allWritten"), "Every line written is not said.");
  check(plainChecks(base, fine, true).parts[0]!.key === "writing", "A language being written is not said.");
  // A fresh language: missing on its pages.
  const fresh = languageStatus(added, "en-US");
  check(fresh.missing.length === 3 && fresh.missing.includes(COVER_WORDS) && plainChecks(added, fresh).parts[0]!.key === "missing" && !plainChecks(added, fresh).ok, "A language not written yet is not named as missing.");
  // The lead moved on: behind on that page only.
  const leadLine = spreadOf(base, "p2").lines![0]!;
  const moved = withLineTexts(base, [{ pageId: "p2", lineId: leadLine.id, lang: "de-DE", text: "Der Mond ist groß,", by: "reader" }]);
  const behind = languageStatus(moved, "en-US");
  check(behind.behind.length === 1 && behind.behind[0] === "p2", `A page behind the lead is not named: ${JSON.stringify(behind.behind)}`);
  // A hand fix is counted.
  const hand = withLineTexts(base, [{ pageId: "p2", lineId: leadLine.id, lang: "en-US", text: "The moon is so round,", by: "reader", from: leadLine.text["de-DE"] }]);
  check(languageStatus(hand, "en-US").handFixes === 1, "A hand fix is not counted.");

  // The rhyme verdict is kept with the book while the words are the ones checked.
  const checked = withBookTranslation(base, { writes: [], checks: [{ lang: "en-US", rhymes: "fixed", rhymeFaults: 0, failed: [] }] });
  check(checked.config.languages?.checked?.["en-US"]?.of === languageSignature(base, "en-US"), "The rhyme verdict is not stored with its words.");
  check(languageStatus(checked, "en-US").rhymes === "fixed", "A stored rhyme verdict is not read back.");
  const changedEnglish = withLineTexts(checked, [{ pageId: "p2", lineId: leadLine.id, lang: "en-US", text: "The moon is huge,", by: "reader", from: leadLine.text["de-DE"] }]);
  check(languageStatus(changedEnglish, "en-US").rhymes === "unknown", "A rhyme verdict outlived the words it was about.");
  const failedRun = withBookTranslation(base, { writes: [], checks: [{ lang: "en-US", rhymes: "ok", rhymeFaults: 0, failed: ["p1"] }] });
  check(!failedRun.config.languages?.checked?.["en-US"], "A run that failed on a page stored a verdict.");
  check(Boolean(languagesSetting("de-DE", ["en-US"], checked.config.languages)?.checked?.["en-US"]) && !languagesSetting("de-DE", ["fr-FR"], checked.config.languages)?.checked?.["en-US"], "Checks of a language taken off are kept.");

  // Undo of a whole-book change puts the languages and the story's lines back.
  const before = book();
  const after = ok(withLanguageAdded(before, "en-US"), "add for undo").project;
  const undone = applyStructural(after, takeStructural(before, false, true));
  check(!undone.config.languages && JSON.stringify(undone.config.storyLines) === JSON.stringify(before.config.storyLines), "Undo did not put the book's languages back.");
  const kept = applyStructural(after, takeStructural(before));
  check(Boolean(kept.config.languages), "A structural Undo without words changed the languages.");

  // A new book starts with the last book's languages in the same main language.
  check(
    rememberedOthers([{ updatedAt: 1, config: { contentLocale: "de-DE", languages: { others: ["fr-FR"] } } }, { updatedAt: 2, config: added.config }], "de-DE").join() === "en-US",
    "The last book's languages are not remembered.",
  );
  check(rememberedOthers([{ updatedAt: 2, config: added.config }], "fr-FR").length === 0, "Languages were remembered across main languages.");

  // Typing in a box keeps each run bound to its line and language.
  const dom = new JSDOM("<!doctype html><div id=root></div>");
  const g = globalThis as unknown as Record<string, unknown>;
  const saved = { Node: g.Node, document: g.document };
  g.Node = dom.window.Node;
  g.document = dom.window.document;
  try {
    const page = pageOf(base, "p1");
    const paragraphs = page.textBoxes.flatMap((box) => box.paragraphs);
    const root = dom.window.document.getElementById("root")!;
    root.innerHTML = paragraphsToHtml(paragraphs);
    // The parent types a word into the English run.
    const english = root.querySelector('[data-lang="en-US"]');
    check(Boolean(english), "A bound run is not marked in the editor.");
    if (english?.firstChild) english.firstChild.textContent = `${english.firstChild.textContent} Wow.`;
    const back = editorToParagraphs(root as unknown as HTMLElement);
    const runs = back.flatMap((p) => p.spans).filter((span) => span.source);
    const before = paragraphs.flatMap((p) => p.spans).filter((span) => span.source);
    check(runs.length === before.length && runs.every((span, i) => span.source!.lineId === before[i]!.source!.lineId && span.source!.lang === before[i]!.source!.lang), "Typing lost a run's binding.");
    check(runs.some((span) => span.source!.lang === "en-US" && span.text.endsWith("Wow.")), "The typed word is not in its run.");
  } finally {
    g.Node = saved.Node;
    g.document = saved.document;
  }
}

// ── Pages (step 5): layouts, the softer tone, limits ──────────────────────
{
  const base = translated(added);
  const p1 = spreadOf(base, "p1");
  const leadText = p1.text;
  const boxesWith = (page: PageDesign) => page.textBoxes.map((box) => [...new Set(box.paragraphs.flatMap((p) => p.spans.map((s) => s.source?.lang).filter(Boolean)))].join(","));

  // Sentence by sentence: soft breaks at sentence ends, rows alternating, nothing else moves.
  const sentences = withLanguageLayout(base, "sentences");
  clean(sentences.project, "Sentence by sentence");
  check(sentences.arranged.includes("p1") && sentences.kept.length === 0, "Sentence by sentence did not arrange the pages.");
  const s1 = spreadOf(sentences.project, "p1");
  check(s1.text === leadText, "Sentence breaks changed the lead's words.");
  const first = s1.lines![0]!;
  check(first.text["de-DE"]!.includes(SOFT_BREAK) && first.text["en-US"]!.includes(SOFT_BREAK), "A line was not broken into sentences in every language.");
  check(isLineCurrent(first, "en-US", "de-DE"), "Sentence breaks made English out of date.");
  const order = runsOf(pageOf(sentences.project, "p1")).map((run) => run.source.lang).join(",");
  check(order.startsWith("de-DE,en-US,de-DE,en-US"), `Sentences do not alternate: ${order}`);
  check(pageOf(sentences.project, "p1").textBoxes.length === 1, "Sentence by sentence made more than one box.");

  // Facing: the lead in one column, English beside it.
  const facing = withLanguageLayout(base, "facing");
  clean(facing.project, "Facing");
  const f1 = pageOf(facing.project, "p1");
  check(boxesWith(f1).join("|") === "de-DE|en-US", `Facing boxes hold the wrong languages: ${boxesWith(f1).join("|")}`);
  const [left, right] = f1.textBoxes;
  check(left!.rect.x < right!.rect.x && Math.abs(left!.rect.y - right!.rect.y) < 1e-9, "Facing columns are not side by side.");
  check(f1.textBoxes[0]!.paragraphs[0]!.spans[0]!.bold === true, "A layout lost a word's style.");

  // Main + subtitle: the others smaller, below.
  const subtitle = withLanguageLayout(facing.project, "main-subtitle");
  clean(subtitle.project, "Main + subtitle");
  const m1 = pageOf(subtitle.project, "p1");
  check(m1.textBoxes.length === 2 && m1.textBoxes[1]!.rect.y > m1.textBoxes[0]!.rect.y, "The subtitle is not below the main language.");
  check(m1.textBoxes[1]!.fontSizePct < m1.textBoxes[0]!.fontSizePct, "The subtitle is not smaller.");

  // Back to paragraph by paragraph: one box, in the area the layout had.
  const back = withLanguageLayout(subtitle.project, "paragraphs");
  clean(back.project, "Back to paragraphs");
  const b1 = pageOf(back.project, "p1");
  check(b1.textBoxes.length === 1 && Math.abs(b1.textBoxes[0]!.rect.h - 0.2) < 1e-9, "Going back to one box did not restore its area.");
  check(runsOf(b1).map((run) => run.source.lang).join(",") === "de-DE,en-US,de-DE,en-US", "Paragraph by paragraph does not follow each paragraph with its translation.");

  // A page the parent arranged keeps its arrangement; "Lay out again" arranges it.
  const moved = withPage(facing.project, "p1", {
    ...f1,
    textBoxes: f1.textBoxes.map((box, i) => (i === 1 ? { ...box, rect: { ...box.rect, y: 0.1 }, placedByReader: true } : box)),
  });
  const kept = withLanguageLayout(moved, "main-subtitle");
  check(kept.kept.includes("p1") && pageOf(kept.project, "p1").textBoxes[1]!.rect.y === 0.1, "A layout moved a box the parent placed.");
  clean(kept.project, "A page the parent arranged");
  const again = withLanguageLayout(kept.project, "main-subtitle", ["p1"]);
  check(again.arranged.includes("p1") && pageOf(again.project, "p1").textBoxes[1]!.rect.y > 0.7, "Lay out again did not arrange the page.");
  clean(again.project, "Laid out again");

  // A third language on a facing page joins the other column when its words arrive.
  const withFrench = ok(withLanguageAdded(facing.project, "fr-FR"), "add French to facing").project;
  const frWrites = spreadOf(withFrench, "p1").lines!.map((line) => ({ pageId: "p1", lineId: line.id, lang: "fr-FR" as const, text: `FR ${line.text["en-US"]}`, by: "translation" as const }));
  const french = withLineTexts(withFrench, frWrites);
  clean(french, "French on a facing page");
  check(boxesWith(pageOf(french, "p1")).join("|") === "de-DE|en-US,fr-FR", `French did not join the other column: ${boxesWith(pageOf(french, "p1")).join("|")}`);

  // A new lead takes the lead's place.
  const led = ok(withLeadLanguage(subtitle.project, "en-US"), "lead English on main + subtitle").project;
  clean(led, "New lead on main + subtitle");
  check(boxesWith(pageOf(led, "p1")).join("|") === "en-US|de-DE", "The new lead is not in the main box.");

  // Limits and what fits instead.
  const facts = { languages: 3, maxMonths: 71, mostLeadWords: 40, sentenceWords: 8 };
  check(layoutLimit("facing", facts) === "facing-two", "Facing accepted three languages.");
  check(layoutLimit("paragraphs", facts) === "three-short", "Three long languages fit paragraph by paragraph.");
  check(layoutLimit("sentences", { ...facts, languages: 2, maxMonths: 120 }) === "sentences-young", "Sentence by sentence offered to older readers.");
  check(layoutThatFits(facts) === "main-subtitle", "Main + subtitle is not suggested for three long languages.");
  check(wordsPerPageFor(40, 1) === 40 && wordsPerPageFor(40, 2) < 25 && wordsPerPageFor(40, 3) < wordsPerPageFor(40, 2), "The word budget does not drop with languages.");

  // The softer tone: readable, the lead and a hand color untouched.
  const soft = spanInk({ source: { lineId: "x", lang: "en-US" } }, { color: "#111111" }, "de-DE");
  const lum = (hex: string) => hexLuminance(hex)!;
  check(soft !== "#111111" && contrastRatio(lum(soft), 1) >= 7, `The softer tone is not soft or not readable: ${soft}`);
  const onLight = spanInk({ source: { lineId: "x", lang: "en-US" } }, { color: "#ffffff" }, "de-DE");
  check(onLight !== "#ffffff" && contrastRatio(lum(onLight), 0) >= 7, `Light ink has no readable softer tone: ${onLight}`);
  const plate = spanInk({ source: { lineId: "x", lang: "en-US" } }, { color: "#222222", fill: "#f4e6c8" }, "de-DE");
  check(contrastRatio(lum(plate), lum("#f4e6c8")) >= 4.5, "The softer tone falls below 4.5:1 on its plate.");
  check(spanInk({ source: { lineId: "x", lang: "de-DE" } }, { color: "#111111" }, "de-DE") === "#111111", "The lead got the softer tone.");
  check(spanInk({ color: "#ff0000", source: { lineId: "x", lang: "en-US" } }, { color: "#111111" }, "de-DE") === "#ff0000", "A hand color was replaced.");

  // Three languages, three inks: the third is not the second's gray, and both stay readable.
  const three = { lead: "de-DE", others: ["en-US", "fr-FR"] } as const;
  const inkOf = (lang: "de-DE" | "en-US" | "fr-FR", box: { color: string; fill?: string }, inks: LanguageInks = three) =>
    spanInk({ source: { lineId: "x", lang } }, box, inks);
  for (const box of [{ color: "#111111" }, { color: "#ffffff" }, { color: "#222222", fill: "#f4e6c8" }, { color: "#3b2a1a" }]) {
    const inks = new Set([inkOf("de-DE", box), inkOf("en-US", box), inkOf("fr-FR", box)]);
    check(inks.size === 3, `Three languages share an ink on ${JSON.stringify(box)}: ${[...inks].join(", ")}`);
    const behind = lum(box.fill ?? (lum(box.color) < 0.4 ? "#ffffff" : "#000000"));
    const floor = box.fill ? 4.5 : 7;
    check(contrastRatio(lum(inkOf("fr-FR", box)), behind) >= floor - 0.01, `The third language's ink is not readable on ${JSON.stringify(box)}: ${inkOf("fr-FR", box)}`);
  }
  // A color the parent chose wins over the default, for any language; a hand color still wins over it.
  const chosen: LanguageInks = { ...three, colors: { "en-US": "#2563eb", "de-DE": "#0f766e" } };
  check(inkOf("en-US", { color: "#111111" }, chosen) === "#2563eb", "A chosen language color was not used.");
  check(inkOf("de-DE", { color: "#111111" }, chosen) === "#0f766e", "A chosen color for the lead was not used.");
  check(spanTakesOwnInk({ source: { lineId: "x", lang: "de-DE" } }, chosen), "A lead with its own color is printed in the box's color.");
  check(!spanTakesOwnInk({ source: { lineId: "x", lang: "de-DE" } }, three), "The lead with no chosen color takes its own ink.");
  check(spanInk({ color: "#ff0000", source: { lineId: "x", lang: "en-US" } }, { color: "#111111" }, chosen) === "#ff0000", "A language color replaced a hand color.");

  // Setting and clearing a language's color, book-wide.
  const yellow = withLanguageColor(both, "en-US", "#FD0");
  check(yellow.config.languages?.colors?.["en-US"] === "#ffdd00", `"#FD0" was not stored as #ffdd00: ${JSON.stringify(yellow.config.languages?.colors)}`);
  check(fadesOnPaper("#ffdd00") && !fadesOnPaper("#1e3a8a"), "Yellow is not flagged as faint, or navy is.");
  check(withLanguageColor(yellow, "en-US", "#ffdd00") === yellow, "Setting the same color changed the book.");
  check(withLanguageColor(both, "en-US", "not a color") === both, "A bad color was stored.");
  check(withLanguageColor(both, "fr-FR", "#2563eb") === both, "A color was stored for a language the book is not in.");
  const uncolored = withLanguageColor(yellow, "en-US", null);
  check(uncolored.config.languages !== undefined && !("colors" in uncolored.config.languages), "Clearing the only color left an empty colors object.");
  check(languagesSetting(leadLanguageOf(yellow.config), otherLanguagesOf(yellow.config), yellow.config.languages)?.colors?.["en-US"] === "#ffdd00", "Rewriting the languages setting dropped the chosen colors.");
  const handColored = withPage(yellow, "p1", {
    ...pageOf(yellow, "p1"),
    textBoxes: pageOf(yellow, "p1").textBoxes.map((b) => ({ ...b, paragraphs: b.paragraphs.map((p) => ({ ...p, spans: p.spans.map((sp) => (sp.source?.lang === "en-US" ? { ...sp, color: "#ff0000" } : sp)) })) })),
  });
  const cleared = withoutLanguageHandColors(handColored, "en-US");
  check(pageOf(cleared, "p1").textBoxes.every((b) => b.paragraphs.every((p) => p.spans.every((sp) => sp.source?.lang !== "en-US" || sp.color === undefined))), "A language's hand colors were not taken off.");
  check(withoutLanguageHandColors(cleared, "en-US") === cleared, "Taking off hand colors that are not there changed the book.");
}

// ── Pages (step 5): the cover, one language's look, fonts, moving a language ─
{
  const titleBox = (): TextBox => ({ ...storyBox("title", "Mond"), id: "title", role: "book-title", rect: { x: 0.1, y: 0.05, w: 0.8, h: 0.15 } } as TextBox);
  const withCover = (project: Project): Project => withPage(project, COVER_FRONT_ID, { textBoxes: [titleBox()] } as PageDesign);
  const boxesWith = (page: PageDesign) => page.textBoxes.map((box) => [...new Set(box.paragraphs.flatMap((p) => p.spans.map((s) => s.source?.lang).filter(Boolean)))].join(",")).filter(Boolean);
  const coverBox = (project: Project) => pageOf(project, COVER_FRONT_ID).textBoxes.find((box) => box.id === COVER_LANGUAGES_BOX);

  // The other languages' titles sit under the lead's, bound to their lines.
  const shown = withCoverLanguagesShown(withCover(both));
  const box = coverBox(shown);
  check(Boolean(box) && textFromParagraphs(box!.paragraphs) === "Moon", `The English title is not on the cover: ${box ? textFromParagraphs(box.paragraphs) : "no box"}`);
  check(Boolean(box?.paragraphs[0]?.spans.every((span) => span.source?.lang === "en-US" && span.source.lineId === "title")), "The cover's English title is not bound to its line.");
  const leadTitle = pageOf(shown, COVER_FRONT_ID).textBoxes.find((b) => b.id === "title");
  check(Boolean(leadTitle) && textFromParagraphs(leadTitle!.paragraphs).trim() === "Mond", `The lead's title box changed: ${JSON.stringify(pageOf(shown, COVER_FRONT_ID).textBoxes.map((b) => [b.id, textFromParagraphs(b.paragraphs)]))}`);
  check(withCoverLanguagesShown(shown) === shown || JSON.stringify(withCoverLanguagesShown(shown)) === JSON.stringify(shown), "Showing the cover twice changes it.");

  // The lead only, then all again.
  const leadOnly = withCoverLanguages(shown, "lead");
  check(!coverBox(leadOnly), "The other titles stayed on a lead-only cover.");
  check(Boolean(coverBox(withCoverLanguages(leadOnly, "all"))), "The other titles did not come back.");

  // A hand fix in the box, and one through the skill, both land on the line.
  const edited = withPage(shown, COVER_FRONT_ID, mapSpans(pageOf(shown, COVER_FRONT_ID), (text, lang) => (lang === "en-US" ? "The Moon" : text)));
  check(coverLineIn(coverLinesFromBox(shown, edited), "title", "en-US") === "The Moon", "An edit in the cover box did not reach the English title.");
  check(coverLineIn(withCoverLine(shown, "title", "en-US", "Moon Night"), "title", "en-US") === "Moon Night", "A hand-fixed English title was not kept.");
  const setTitle = BOOK_COMMANDS.find((cmd) => cmd.id === "setTitle")!;
  const titled = setTitle.run(shown, { title: "Moon Night", language: "English" }, {} as CommandContext);
  check(titled.kind === "write" && coverLineIn(titled.project, "title", "en-US") === "Moon Night" && titled.project.title === shown.title, `setTitle in English changed the wrong title: ${titled.kind}`);
  const germanTitle = setTitle.run(shown, { title: "Mondnacht", language: "German" }, {} as CommandContext);
  check(germanTitle.kind === "effect", "setTitle for the lead did not go the usual way.");
  check(setTitle.run(shown, { title: "Lune", language: "French" }, {} as CommandContext).kind === "invalid", "A title in a language the book is not in was accepted.");
  // A one-language book has no cover box.
  check(!coverBox(withCoverLanguagesShown(withCover(book()))), "A one-language book got a languages box on its cover.");

  // One language's look: only its words change.
  const color = DESIGN_COMMANDS.find((cmd) => cmd.id === "setTextColor")!;
  const blue = color.run(both, { color: "#1d3a8a", language: "English" }, {} as CommandContext);
  check(blue.kind === "write", `Coloring the English was refused: ${blue.kind === "invalid" ? blue.reason : blue.kind}`);
  if (blue.kind === "write") {
    const spans = blue.project.design!.pages.p1!.textBoxes.flatMap((b) => b.paragraphs.flatMap((p) => p.spans)).filter((span) => span.source);
    // Book-wide, the color is the language's own (pages drawn later take it too), read through its ink.
    const cfg = blue.project.config;
    const inks: LanguageInks = { lead: leadLanguageOf(cfg), others: otherLanguagesOf(cfg), colors: cfg.languages?.colors };
    const box = blue.project.design!.pages.p1!.textBoxes[0]!;
    check(cfg.languages?.colors?.["en-US"] === "#1d3a8a", "Coloring the English did not store its color.");
    check(spans.filter((span) => span.source!.lang === "en-US").every((span) => spanInk(span, box, inks) === "#1d3a8a"), "Not every English word turned blue.");
    check(spans.filter((span) => span.source!.lang === "de-DE").every((span) => spanInk(span, box, inks) !== "#1d3a8a"), "German words turned blue too.");
    clean(blue.project, "English colored");
  }
  const size = DESIGN_COMMANDS.find((cmd) => cmd.id === "setTextSize")!;
  const smaller = size.run(both, { size: "smaller", language: "en" }, {} as CommandContext);
  check(smaller.kind === "write" && smaller.project.design!.pages.p1!.textBoxes.flatMap((b) => b.paragraphs.flatMap((p) => p.spans)).every((span) => (span.source?.lang === "en-US" ? (span.sizeMul ?? 1) < 1 : (span.sizeMul ?? 1) === 1)), "Smaller English changed the wrong words.");
  check(color.run(both, { color: "#1d3a8a", language: "Klingon" }, {} as CommandContext).kind === "invalid", "A style for a language the book is not in was accepted.");
  check(color.run(book(), { color: "#1d3a8a", language: "English" }, {} as CommandContext).kind === "write", "A one-language book refused a style naming a language.");

  // Fonts that cannot print a language are found and swapped.
  const polish = ok(withLanguageAdded(book(), "pl-PL"), "add Polish").project;
  const inBoogaloo = withFontSwapped(polish, "Nunito", "Boogaloo");
  const gaps = fontGaps(inBoogaloo);
  check(gaps.length === 1 && gaps[0]!.family === "Boogaloo" && gaps[0]!.langs.join() === "pl-PL", `Boogaloo's missing Polish letters not found: ${JSON.stringify(gaps)}`);
  check(fontGaps(withFontSwapped(inBoogaloo, "Boogaloo", "Nunito")).length === 0, "Swapping the font left a gap.");
  check(fontGaps(polish).length === 0, "Nunito reads as missing letters.");

  // A language moved to its own box and back keeps every line shown once.
  const own = withLanguageMoved(pageOf(both, "p1"), "en-US", "own-box", "de-DE");
  check(Boolean(own), "English could not move to its own box.");
  if (own) {
    const moved = withPage(both, "p1", own);
    clean(moved, "English in its own box");
    check(boxesWith(own).join("|") === "de-DE|en-US", `English did not get its own box: ${boxesWith(own).join("|")}`);
    // Back beside the lead: the move takes the words out, the gate shows them by their lines again.
    const back = withLanguageMoved(own, "en-US", "with-lead", "de-DE");
    check(Boolean(back), "English could not move back.");
    if (back) {
      const returned = reconcilePageWords(moved, withPage(moved, "p1", back));
      clean(returned, "English back with the lead");
      check(boxesWith(pageOf(returned, "p1")).join("|") === "de-DE,en-US", `English did not move back with the lead: ${boxesWith(pageOf(returned, "p1")).join("|")}`);
    }
  }
}

// ── A page plan that arrives after the languages (written from the lead's story alone) ─
{
  // The story in German and English before there are pages, as the guided flow leaves it.
  const story = ok(withLanguageAdded({ ...book(), screenplay: undefined, design: undefined } as Project, "en-US"), "add English before pages").project;
  const lead = "de-DE" as const;
  const storyWrites = (story.config.storyLines ?? []).map((line) => ({ pageId: null, lineId: line.id, lang: "en-US" as const, text: line.text[lead]!.split("\n").map((row) => EN[row] ?? row).join("\n"), by: "translation" as const }));
  const written = withLineTexts(story, storyWrites);
  check((written.config.storyLines ?? []).every((line) => Boolean(line.text["en-US"])), "The story's English was not written.");

  // The plan cuts the first paragraph across two pages and keeps the rest whole.
  const spreads: ScreenplaySpread[] = [
    { id: "q1", kind: "single", text: "Lotta sah hinauf.", illustration: "", layoutNote: "", anchorIds: [] },
    { id: "q2", kind: "single", text: "Der Mond war rund.\n\nSie winkte ihm zu.", illustration: "", layoutNote: "", anchorIds: [] },
  ];
  const planned: Project = {
    ...written,
    screenplay: createVersionTree({ notes: "", spreads }, { id: "n9" }),
    design: { defaultFontFamily: "Nunito", defaultFontSizePct: 0.04, pages: { q1: { textBoxes: [storyBox("c1", "Lotta sah hinauf.")] }, q2: { textBoxes: [storyBox("c2", "Der Mond war rund.\n\nSie winkte ihm zu.")] } } } as unknown as BookDesign,
  };
  const opened = reconcilePageWords(written, planned);
  clean(opened, "Plan after the languages");
  const q1 = spreadOf(opened, "q1").lines ?? [];
  const q2 = spreadOf(opened, "q2").lines ?? [];
  check(q1.length === 1 && q2.length === 2, `The new pages have no lines: ${q1.length}, ${q2.length}`);
  check(q1[0]?.text["en-US"] === "Lotta looked up." && q2[0]?.text["en-US"] === "The moon was round.", `A paragraph cut across pages did not carry its English sentences: ${q1[0]?.text["en-US"]} | ${q2[0]?.text["en-US"]}`);
  check(q2[1]?.text["en-US"] === "She waved at it.", "A whole paragraph did not carry its English.");
  check(q1.concat(q2).every((line) => isLineCurrent(line, "en-US", lead)), "Carried English reads as out of date.");
  check(shownText(pageOf(opened, "q2"), { lineId: q2[0]!.id, lang: "en-US" }) === "The moon was round.", "The English is not shown on the new page.");
  // A one-language plan is left alone.
  check(withSpreadsLined(book().config, spreads) === spreads, "A one-language plan got lines.");
}

// ── A translation run that wrote nothing is a failed run, and the parent is told ──
{
  let root = process.cwd();
  while (!existsSync(join(root, "functions/src/ai.ts")) && dirname(root) !== root) root = dirname(root);
  const source = (file: string) => readFileSync(join(root, file), "utf8");
  const route = source("functions/src/ai.ts");
  const at = route.indexOf('app.post("/ai/book-translate"');
  const body = route.slice(at, route.indexOf("app.post(", at + 10));
  check(/translationFailed\(value\)/.test(body) && /outcome: "failed"/.test(body), "The book-translate route no longer records a run that wrote nothing as failed.");
  const actions = source("books-frontend/src/state/bookLanguageActions.ts");
  check(/languagesNotWritten\(result\)/.test(actions) && /notWritten: lang/.test(actions), "writeLanguage no longer reports a language it could not write.");
  const chips = source("books-frontend/src/ui/guide/book/languages/LanguageChips.tsx");
  check(/t\("writeFailed"/.test(chips), "The language chips no longer say plainly that writing a language did not work.");
  for (const locale of ["en", "de"]) {
    const messages = JSON.parse(source(`books-frontend/messages/${locale}.json`)) as { guide?: { languages?: Record<string, string> } };
    const line = messages.guide?.languages?.writeFailed ?? "";
    const again = messages.guide?.languages?.writeAgain ?? "";
    check(line.includes("{language}") && Boolean(again) && line.includes(again), `${locale}.json: guide.languages.writeFailed must name the language and point to "${again}".`);
  }
  check(/\{language\}/.test(DEFAULT_GUIDE_COPY.languageWriteFailed) && /Write it again/.test(DEFAULT_GUIDE_COPY.languageWriteFailed), "The guide's languageWriteFailed line must name the language and point to “Write it again”.");
  const agent = source("books-frontend/src/state/guideAgent.ts");
  check(/beat\("languageWriteFailed"/.test(agent), "The chat no longer says when a language could not be written.");
}

// ── Text band: a second language gets the taller strip, until a page is drawn ──
{
  const stacked = (project: Project): Project => ({ ...project, config: { ...project.config, layoutId: "split-stack" } });
  const fresh = stacked(book());
  const two = ok(withLanguageAdded(fresh, "en-US"), "add English to a stacked book").project;
  check(two.config.textBand === "tall", "A second language on an undrawn book does not get the taller strip.");
  const back = ok(withLanguageRemoved(two, "en-US"), "take English off").project;
  check(back.config.textBand === "standard", "Taking the second language off an undrawn book keeps the taller strip.");
  const drawn: Project = { ...fresh, illustrations: { p1: createVersionTree({ blobId: "blob-1" } as never) } };
  check(hasPagePicture(drawn), "A page with a picture does not count as drawn.");
  const drawnTwo = ok(withLanguageAdded(drawn, "en-US"), "add English to a drawn book").project;
  check((drawnTwo.config.textBand ?? "standard") === "standard", "Adding a language to a drawn book changed the shape of its pictures.");
  const coverOnly: Project = { ...fresh, illustrations: { "cover-front": createVersionTree({ blobId: "blob-2" } as never) } };
  check(!hasPagePicture(coverOnly), "A drawn cover alone froze the strip of the pages.");
  const standardPlan = planPageLayout(back, { side: "right", textLength: 40 });
  const tallPlan = planPageLayout(two, { side: "right", textLength: 40 });
  const textOf = (plan: typeof tallPlan) => plan.slots.find((slot) => slot.role === "text")!.pageRect;
  check(textOf(tallPlan).h > textOf(standardPlan).h * 1.2, "The taller strip is not taller.");
  check(tallPlan.artRect.h < standardPlan.artRect.h && tallPlan.textBand === "tall", "The picture above the taller strip is not drawn shorter.");
  const outer = planPageLayout({ ...two, config: { ...two.config, layoutId: "outer-text" } }, { side: "right", textLength: 40 });
  check(!outer.textBand, "A layout without a taller strip changed with the band.");
}

// ── Page room: the plan knows how much a page holds, in every language ──
{
  // "Squeak Underfoot": a 3-year-old's square book in English and German, the strip below the picture.
  const SQUEAK = [
    "Three-year-old Zoe knew the squeaky spot in the hallway. It was the floorboard beside the star sticker.",
    "Every morning, Zoe gave it a press. “Squeak!” sang the board.",
    "She pressed the board with one foot, then the other. “Squeak, squeak!”",
    "Zoe grinned. She liked to hear the little song before breakfast.",
    "One morning, a new pair of slippers waited by Zoe’s bed. They had fuzzy toes and soft, thick soles.",
    "Zoe slid her feet inside. Swish, swish, she shuffled down the hallway.",
    "The slippers kept her toes snug. Zoe’s toes wriggled under the fuzz.",
    "At the star sticker, she stopped. “Good morning, squeak!” she said, and put out one foot.",
    "She stepped on the star-sticker board. Thump.",
    "Zoe lifted her foot and looked underneath. “Squeak, are you there?”",
    "She stomped once. She stomped twice. Thump, thump.",
    "The star sticker trembled, but the board stayed quiet. Zoe put her hands on her hips.",
    "Zoe bent close to listen. Ffffft. That was just her breath.",
    "“I’ll try a hop,” she said. Hop, hop, THUMP!",
    "Her fuzzy toes bounced, but the board didn’t squeak. Zoe sat down beside it.",
    "“Squeak, are you there?” She tapped the board with one slippered foot.",
  ].join("\n\n");
  const squareConfig = {
    ...createDefaultConfig(),
    productSku: "0850X0850FCPRECW080CW444GXX",
    bookSize: "square" as const,
    layoutId: "split-stack",
    compositionMode: "inset-art" as const,
    ageRangeId: "3y",
    contentLocale: "en-US" as const,
    pageTarget: { pages: 16 },
  };
  const two = { ...squareConfig, languages: { others: ["de-DE" as const] }, textBand: "tall" as const };
  const one = pageTextRoom(squareConfig)!;
  const room = pageTextRoom(two)!;
  // Itim at 17 pt, the size the editor fitted this book to: a line holds about 55 characters (it showed 55–57).
  const at17 = pageTextRoom(two, { pt: 17 })!;
  check(at17.lineChars >= 48 && at17.lineChars <= 60, `The room's line at 17 pt is ${at17.lineChars} characters; the editor fits about 55.`);
  check(room.lineChars < at17.lineChars, "The reading size, larger than 17 pt, holds as much on a line.");
  check(room.others.length === 1 && room.others[0]! > 1.1, "German is not counted as running longer than English.");
  check(one.others.length === 0, "A book in one language counted another.");
  // The page that overflowed: four paragraphs in two languages need about thirteen lines in a box of six or seven.
  const overflowing =
    "That was just her breath.\n\n“I’ll try a hop,” she said. Hop, hop, THUMP!\n\nHer fuzzy toes bounced, but the board didn’t squeak. Zoe sat down beside it.\n\n“Squeak, are you there?” She tapped the board with one slippered foot.";
  check(crowdedPages([overflowing], room).length === 1, "The page that overflowed in two languages is not found crowded.");
  check(pageTextLines(overflowing, room) >= pageTextLines(overflowing, one) * 1.8, "A second language did not about double a page's lines.");
  const german =
    "Das war nur ihr Atem.\n„Ich probiere einen Hüpfer“, sagte sie. Hüpf, hüpf, BUMS!\nIhre flauschigen Zehenspitzen federten, aber die Diele quietschte nicht. Zoe setzte sich daneben.\n„Quietsch, bist du da?“ Sie tippte mit einem Fuß im Hausschuh auf die Diele.";
  const counted = pageTextLines(overflowing, room, [german]);
  check(counted >= 12 && counted <= 15, `The real German counted ${counted} lines; the editor showed about thirteen.`);
  // The even cut by lines: no page fuller than it has to be.
  const paragraphs = storyParagraphs(SQUEAK);
  const cut = fitCut(SQUEAK, 8, room)!;
  const words = (text: string) => text.split(/\s+/).filter(Boolean).join(" ");
  check(cut.length === 8 && words(cut.join(" ")) === words(SQUEAK), "The cut by lines lost or reordered words.");
  const fullest = Math.max(...cut.map((text) => pageTextLines(text, room)));
  check(fullest <= Math.max(...paragraphs.map((p) => pageTextLines(p, room))) * 2, "The cut by lines left a page far fuller than the rest.");
  // The page count: two languages need more pages than the words per page alone say.
  const needTwo = pagesForWords(SQUEAK, room);
  const needOne = pagesForWords(SQUEAK, one);
  check(needTwo > needOne, `Two languages need ${needTwo} pages, no more than one language's ${needOne}.`);
  // The pages the words need hold them all: a paragraph too long for one page is cut between its sentences.
  check(Number.isFinite(needTwo), "Every sentence of this story fits a page, yet no number of pages was found to hold it.");
  check(crowdedPages(fitCut(SQUEAK, needTwo, room) ?? [], room).length === 0, "The page count the words need still crowds a page.");
  const density = { targetWordsPerPage: 24 };
  const byWords = hardcoverCheck({ ...two, storyText: SQUEAK }, density);
  const fitted = hardcoverCheck({ ...two, storyText: SQUEAK }, density, undefined, needTwo);
  check(fitted.naturalPages >= needTwo && fitted.naturalPages > byWords.naturalPages, "The page target did not grow to hold two languages.");

  // The parent decides: smaller text that still reads well, or more pages.
  const squeakBook = { ...two, storyText: SQUEAK };
  const fit = textFitCheck(squeakBook, byWords.pages)!;
  check(!fit.fits && fit.pagesAtReading > byWords.pages, "Words that need more pages than the book has were found to fit.");
  const lowest = smallestReadablePt(two);
  check(
    fit.smaller
      ? fit.smaller.pt < fit.readingPt && fit.smaller.pt >= lowest && fit.smaller.pages < fit.pagesAtReading
      : pagesForWords(SQUEAK, pageTextRoom(two, { pt: lowest })) >= fit.pagesAtReading,
    "Smaller text was offered below a readable size or without saving a page, or left out where it saves one.",
  );
  // The whole story of this book: 16 pages fit only at 15 pt, below what 3-year-olds read well.
  let repo = process.cwd();
  while (!existsSync(join(repo, "scripts/fixtures")) && dirname(repo) !== repo) repo = dirname(repo);
  const fullStory = readFileSync(join(repo, "scripts/fixtures/squeak-underfoot.txt"), "utf8");
  const full = textFitCheck({ ...two, storyText: fullStory }, 16)!;
  check(!full.fits && full.pagesAtReading >= 24, `The whole story needs ${full.pagesAtReading} pages at the reading size; it overflowed 16.`);
  check(!full.smaller || (full.smaller.pt >= lowest && full.smaller.pages > 16), "Smaller text was offered as fitting 16 pages at a size too small to read well.");
  if (fit.smaller && fit.smaller.pages <= byWords.pages) {
    check(pagesForWords(SQUEAK, pageTextRoom(two, { pt: fit.smaller.pt + 0.5 })) > byWords.pages || fit.smaller.pt + 0.5 >= fit.readingPt, "The smaller size offered is not the largest that fits.");
  }
  check(textSizeFor(fit, "smaller") === fit.smaller?.pt && textSizeFor(fit, "pages") === undefined, "The answer does not set the text size it named.");
  const shortFit = textFitCheck({ ...two, storyText: paragraphs.slice(0, 2).join("\n\n") }, 4)!;
  check(shortFit.fits && !shortFit.smaller, "Words that fit their pages were asked about.");
  // The chosen size reaches the plan's room and the design, and goes away without an undefined value.
  const sized = withTextSize({ ...book(), config: { ...squeakBook } } as Project, 16.5);
  check(sized.config.textSizePt === 16.5 && pageTextRoom(sized.config)!.lineChars > room.lineChars, "The chosen text size does not reach the page plan's room.");
  const unsized = withTextSize(sized, undefined);
  check(!("textSizePt" in unsized.config), "Going back to the reading size left the text size key behind.");
  const designed = withTextSize({ ...sized, design: createDefaultDesign("Itim", 0.03) } as Project, 16.5);
  check(Math.abs(designed.design!.defaultFontSizePct - 16.5 / (8.5 * 72)) < 1e-6 && designed.design!.bodyFit?.seedPct === designed.design!.defaultFontSizePct, "The chosen text size does not reach the book's design.");
}

// ── One verdict on fit: the chat, the Create card and the Story tab read it ──
{
  const density = { targetWordsPerPage: 24 };
  const bilingual = {
    ...createDefaultConfig(),
    productSku: "0850X0850FCPRECW080CW444GXX",
    bookSize: "square" as const,
    layoutId: "split-stack",
    compositionMode: "inset-art" as const,
    ageRangeId: "4-5",
    contentLocale: "en-US" as const,
    languages: { others: ["fr-FR" as const] },
    textBand: "tall" as const,
  };
  // "One Bell, Many Wishes": every page one long paragraph. Each overflowed alone, and the old count
  // took a paragraph for one page, so it said "fits" while 8 of 14 pages ran over.
  const long =
    "Mia and Noah were twins, and both were four. At school, Mia liked the bell on the teacher’s desk. Noah liked choosing games. The bell was not allowed to choose games.";
  const story = Array.from({ length: 14 }, () => long).join("\n\n");
  const fresh = { ...book(), config: { ...bilingual, storyText: story } } as Project;
  const plain = hardcoverCheck(fresh.config, density, "keep").pages;
  const verdict = bookFit(fresh, { density, drawn: false, measured: null })!;
  check(!verdict.fits && Boolean(verdict.ask), "Pages of one long paragraph each, in two languages, were found to fit.");
  // One question at most: the cover, while both are possible. Its answer also settles the room.
  check(verdict.ask!.reason === "hardcover" ? verdict.ask!.options.length === 2 : verdict.ask!.options.length === 1, "More than the cover was asked about.");
  check(Boolean(verdict.ask?.options.length) && verdict.ask!.options.every((o) => o.pages > plain || o.pt < verdict.readingPt), "An option offered the same book that does not fit.");
  // Choosing any option settles it: the same verdict then says the words fit, and asks nothing.
  for (const option of verdict.ask!.options) {
    const chosen = withAuthoring(withTextSize(fresh, option.textFit === "smaller" ? option.pt : undefined), {
      hardcover: option.hardcover,
      textFit: option.textFit,
      fitPages: option.fitPages ? { pages: option.fitPages, for: stamp(fresh.config.storyText) } : undefined,
    });
    const after = bookFit(chosen, { density, drawn: false, measured: null })!;
    check(after.fits && !after.ask, `Choosing "${option.id}" (${option.pages} pages, ${option.pt} pt) did not settle the question.`);
  }
  // The real pages win once measured: words the estimate fits but the boxes do not are asked about, with more pages.
  const short = { ...fresh, config: { ...fresh.config, storyText: "Mia rang the bell.\n\nNoah laughed." } } as Project;
  const estimated = bookFit(short, { density, drawn: false, measured: null })!;
  check(estimated.fits, "Two short lines were found not to fit.");
  const overflow = [{ pageId: "p1", number: 1, boxIds: ["b"], fixes: [] }];
  const measured = bookFit(short, { density, drawn: false, measured: overflow })!;
  check(
    measured.stage === "measured" && !measured.fits && (measured.ask?.options ?? []).some((o) => o.pages > estimated.pages),
    "A page the real layout overflows was called fitting, or offered no more room.",
  );
  // A translation that landed after the plan and overflows a page, with the cover settled: nothing is asked,
  // the guide takes more pages (and taking it once is enough: it never takes the same answer twice).
  const settledCover = withAuthoring(short, { hardcover: "keep" });
  const late = bookFit(settledCover, { density, drawn: false, measured: overflow })!;
  const lateOption = late.ask?.options[0];
  check(late.ask?.reason === "room" && late.ask.options.length === 1 && Boolean(lateOption && lateOption.pages > late.pages), "A page that overflowed after the plan was not given more pages.");
  check(Boolean(lateOption) && fitOptionChanges(settledCover, lateOption!), "Taking more pages for an overflowing page would change nothing.");
  const taken = withFitOption(settledCover, lateOption!);
  check(!fitOptionChanges(taken, lateOption!), "The guide would take the same answer twice.");
  // The runaway of "One More Sound": the same full page measured again after pages were added must never
  // add pages again (that looped up to 800 pages). Pages are added for a measurement once; after that the
  // full pages keep their pages and get their words set smaller.
  check(Boolean(authoringOf(taken).fitPages?.measured), "Pages added for a measured page were not marked as measured.");
  const again = bookFit(taken, { density, drawn: false, measured: overflow })!;
  check(!again.ask, `A page still full after pages were added for it asked for more pages (${again.ask?.options[0]?.pages}).`);
  let runaway = settledCover;
  for (let round = 0; round < 50; round += 1) {
    const option = autoFitOption(bookFit(runaway, { density, drawn: false, measured: overflow }));
    if (!option || !fitOptionChanges(runaway, option)) break;
    runaway = withFitOption(runaway, option);
    check(round < 1, "Measuring the same full page again kept adding pages.");
  }
  // A stored runaway count is not a choice: the book goes back to the pages its words need.
  const broken = withAuthoring(settledCover, { fitPages: { pages: 799, for: authoringOf(taken).fitPages!.for } });
  check(chosenPages(broken) === 0 && maxFitPages(short.config.storyText) >= 48, "A runaway page count of 799 was kept.");
  // The estimate counts a translation as long as it really is, once most lines have it.
  const turkish = {
    ...bilingual,
    languages: { others: ["tr-TR" as const] },
    storyLines: [
      { id: "a", text: { "en-US": "Momo the mole had a marble.", "tr-TR": "Köstebek Momo'nun mavi gökyüzü damlası gibi yuvarlak bir bilyesi vardı." } },
      { id: "b", text: { "en-US": "It rolled away.", "tr-TR": "Bilye yuvarlanarak uzaklara, köklerin altına kadar gitti." } },
    ],
  };
  check(pageTextRoom(turkish)!.others[0]! > 2, "A Turkish translation much longer than usual was counted at the usual length.");
  // Drawn pages cannot move: nothing is asked about the book, the full pages are named.
  const drawn = bookFit(fresh, { density, drawn: true, measured: overflow })!;
  check(drawn.stage === "drawn" && !drawn.ask && !drawn.fits && drawn.fullPages[0] === 1, "A drawn book was asked about its pages.");
  // A short story that fits: the hardcover question is the same card, until it is answered.
  const shortStory = { ...short, config: { ...short.config, languages: undefined, textBand: undefined } } as Project;
  const hard = bookFit(shortStory, { density, drawn: false, measured: null })!;
  check(hard.fits && hard.ask?.reason === "hardcover" && hard.ask.options.length === 2, "A short story was not asked spread-or-keep on the same card.");
  const kept = bookFit(withAuthoring(shortStory, { hardcover: "keep" }), { density, drawn: false, measured: null })!;
  check(!kept.ask, "The hardcover question stayed after it was answered.");
}

// ── Drawn pages whose words run past their space are set smaller by themselves, never below the floor ──
{
  // A stand-in measure: a box overflows above a size that depends on how much it says.
  const limit = (box: TextBox) => (box.paragraphs.map((p) => p.spans.map((x) => x.text).join("")).join(" ").length > 30 ? 0.033 : 0.05);
  registerOverflowMeasure((box) => box.fontSizePct > limit(box) + 1e-9, () => new Map([["s1", 1], ["s2", 1], ["s3", 1]]));
  const box = (id: string, text: string, pct: number): TextBox => ({ ...storyBox(id, text), fontSizePct: pct });
  const spreads: ScreenplaySpread[] = [
    { id: "s1", kind: "single", text: "Short.", illustration: "", layoutNote: "", anchorIds: [] },
    { id: "s2", kind: "single", text: "A page that says a little too much for its box.", illustration: "", layoutNote: "", anchorIds: [] },
    { id: "s3", kind: "single", text: "A page that says far too much for any readable size.", illustration: "", layoutNote: "", anchorIds: [] },
  ];
  const drawn: Project = {
    ...book(),
    screenplay: createVersionTree({ notes: "", spreads }, { id: "sh" }),
    design: {
      defaultFontFamily: "Nunito",
      defaultFontSizePct: 0.036,
      bodyFit: { seedPct: 0.036, appliedPct: 0.036, sig: "" },
      pages: {
        s1: { textBoxes: [box("b1", "Short.", 0.036)] },
        s2: { textBoxes: [box("b2", "A page that says a little too much for its box.", 0.036)] },
        s3: { textBoxes: [box("b3", "A page that says far too much for any readable size.", 0.036)] },
      },
    } as unknown as BookDesign,
  };
  // s3 cannot fit at the floor (0.036 × 0.85 = 0.0306 < 0.033 would fit): make its box need less than the floor.
  const tight = { ...drawn, design: { ...drawn.design!, pages: { ...drawn.design!.pages, s3: { textBoxes: [{ ...box("b3", "A page that says far too much for any readable size.", 0.036), id: "b3" }] } } } };
  registerOverflowMeasure(
    (b) => b.fontSizePct > (b.id === "b3" ? 0.02 : limit(b)) + 1e-9,
    () => new Map([["s1", 1], ["s2", 1], ["s3", 1]]),
  );
  const result = shrinkOverflowingPages(tight)!;
  const size = (p: Project, id: string) => p.design!.pages[id]!.textBoxes[0]!.fontSizePct;
  check(result.shrunk.join() === "s2", `The page that fits a little smaller was not set smaller: ${result.shrunk.join()}`);
  check(size(result.project, "s1") === 0.036, "A page that fits was changed.");
  check(size(result.project, "s2") <= 0.033 && size(result.project, "s2") > 0.033 * 0.96, `The page was set smaller than it needs: ${size(result.project, "s2")}`);
  check(result.stillOver.join() === "s3" && Math.abs(size(result.project, "s3") - 0.036 * 0.85) < 1e-9, "A page that cannot fit went below the reading floor or was not named.");
  const again = shrinkOverflowingPages(result.project)!;
  check(again.shrunk.length === 0 && again.stillOver.length === 0, "Shrinking the pages again changes them again.");
}

// ── New lines: started in any language, in the Story tab, on the page or in the chat ──
await (async () => {
  const base = translated(added);
  const p1 = () => spreadOf(base, "p1").lines!;
  const lineOf = (project: Project, pageId: string, id: string) => spreadOf(project, pageId).lines!.find((line) => line.id === id);

  // In the lead: a line like any other, right after the one it follows; the others follow it.
  const inLead = ok(withLineInserted(base, { pageId: "p1", after: p1()[0]!.id, lang: "de-DE", text: "Dann gähnte sie." }), "insert in the lead");
  clean(inLead.project, "After a new line in the lead");
  const leadLines = spreadOf(inLead.project, "p1").lines!;
  check(leadLines.length === 3 && leadLines[1]!.id === inLead.lineId && !leadLines[1]!.waiting, "A new lead line is not second, or waits.");
  check(leadLines[0]!.id === p1()[0]!.id && leadLines[2]!.id === p1()[1]!.id && leadLines[0]!.text["en-US"] === p1()[0]!.text["en-US"], "A new line changed the lines around it.");
  check(spreadOf(inLead.project, "p1").text === "Lotta sah hinauf. Der Mond war rund.\n\nDann gähnte sie.\n\nSie winkte ihm zu.", `The plan's text does not have the new lead line: ${spreadOf(inLead.project, "p1").text}`);
  check(boxText(pageOf(inLead.project, "p1")).includes("Lotta looked up. The moon was round.\n\nDann gähnte sie.\n\nSie winkte ihm zu."), `The new lead line is not shown after its line's group: ${JSON.stringify(boxText(pageOf(inLead.project, "p1")))}`);
  const leadPlan = planLanguageFollow(base, inLead.project);
  check(leadPlan.rewrites.some((r) => r.source === "de-DE" && r.lineIds.includes(inLead.lineId)), `A new lead line is not written in the others: ${JSON.stringify(leadPlan)}`);

  // In another language: words there only, waiting for the lead; the lead's text is untouched.
  const inEnglish = ok(withLineInserted(base, { pageId: "p1", after: p1()[1]!.id, lang: "en-US", text: "Then she yawned." }), "insert in English");
  const waiting = () => lineOf(inEnglish.project, "p1", inEnglish.lineId)!;
  clean(inEnglish.project, "After a new line in English");
  check(waiting().waiting === "en-US" && !waiting().text["de-DE"] && waiting().made?.["en-US"]?.hand === true, "A new English line does not wait for the lead as the reader's.");
  check(spreadOf(inEnglish.project, "p1").text === PROSE_DE, "A new English line changed the lead's text.");
  check(boxText(pageOf(inEnglish.project, "p1")).endsWith("She waved at it.\n\nThen she yawned."), `The new English line is not shown after the English: ${JSON.stringify(boxText(pageOf(inEnglish.project, "p1")))}`);
  check(waitingLinesOf(inEnglish.project).length === 1, "The waiting line is not listed.");
  const englishPlan = planLanguageFollow(base, inEnglish.project);
  check(englishPlan.rewrites.length === 1 && englishPlan.rewrites[0]!.source === "en-US" && englishPlan.rewrites[0]!.lineIds.join() === inEnglish.lineId, `A new English line is not written from English: ${JSON.stringify(englishPlan)}`);
  // Its words changed while it waits: written again from what it says now.
  const retyped = withLineTexts(inEnglish.project, [{ pageId: "p1", lineId: inEnglish.lineId, lang: "en-US", text: "Then she yawned twice.", by: "reader" }]);
  clean(retyped, "After retyping a waiting line");
  check(planLanguageFollow(inEnglish.project, retyped).rewrites.some((r) => r.source === "en-US"), "A waiting line's new words are not written from it again.");
  check(!hasFollowUp(planLanguageFollow(inEnglish.project, inEnglish.project)), "An unchanged waiting line is written again.");
  // Nothing else may lose it: a lead edit from outside keeps it, after the line it followed.
  const leadWritten = setPageWords(inEnglish.project, "p1", "Lotta sah hinauf. Der Mond war rund.\n\nSie winkte dem Mond zu.");
  clean(leadWritten, "After writing the lead while a line waits");
  check(spreadOf(leadWritten, "p1").lines!.at(-1)?.id === inEnglish.lineId, "Writing the lead dropped or moved the waiting line.");
  // The lead cannot change while a line waits, and print says what is missing.
  const leadSwap = withLeadLanguage(inEnglish.project, "en-US");
  check(!leadSwap.ok && leadSwap.reason === "unwritten", "The lead changed while a line had no lead words.");
  check(preflightLanguages(inEnglish.project, (id) => id).some((issue) => issue.code === "line-not-written" && issue.pageId === "p1"), "Print does not stop on a line that waits.");
  // Two devices: a line added on one side stays.
  const merged = mergeLines(p1(), spreadOf(inEnglish.project, "p1").lines, p1());
  check(Boolean(merged?.some((line) => line.id === inEnglish.lineId && line.waiting === "en-US")), "A new line on one device was lost in the merge.");
  // Cleared before it was written: gone, in every language.
  const cleared = reconcilePageWords(inEnglish.project, withPage(inEnglish.project, "p1", mapSpans(pageOf(inEnglish.project, "p1"), (text, _lang, lineId) => (lineId === inEnglish.lineId ? "" : text))));
  clean(cleared, "After clearing a waiting line");
  check(!lineOf(cleared, "p1", inEnglish.lineId) && !boxText(pageOf(cleared, "p1")).includes("yawned"), "A cleared waiting line stayed.");
  // Refused: a line it should follow that is not there, no words, a language the book is not in.
  check(!withLineInserted(base, { pageId: "p1", after: "ln_nope", lang: "en-US", text: "x" }).ok, "A line was put after one the page does not have.");
  check(!withLineInserted(base, { pageId: "p1", after: null, lang: "en-US", text: "  " }).ok, "An empty line was added.");
  check(!withLineInserted(base, { pageId: "p1", after: null, lang: "fr-FR", text: "Bonjour." }).ok, "A line in a language the book is not in was added.");
  // First on the page, and before the pages exist (the story's lines).
  const first = ok(withLineInserted(base, { pageId: "p1", after: null, lang: "de-DE", text: "Es war Nacht." }), "insert first");
  check(spreadOf(first.project, "p1").lines![0]!.id === first.lineId && spreadOf(first.project, "p1").text.startsWith("Es war Nacht.\n\n"), "A line put first is not first.");
  clean(first.project, "After a line put first");
  const story = { ...added, screenplay: undefined, design: undefined } as Project;
  const inStory = ok(withLineInserted(story, { pageId: null, after: story.config.storyLines![0]!.id, lang: "en-US", text: "Look!" }), "insert in the story");
  check(inStory.project.config.storyLines![1]!.id === inStory.lineId && inStory.project.config.storyText === story.config.storyText, "A new English line in the story is misplaced or changed the story's text.");
  clean(inStory.project, "After a new line in the story");

  // The follow-up writes the lead (and every other language) from the language it was started in.
  type Req = { schemaName?: string; messages: { role: string; content: string }[] };
  const provider = googleTextProvider as unknown as { generateStructured: (creds: unknown, req: Req) => Promise<unknown> };
  const original = provider.generateStructured;
  provider.generateStructured = async (_creds, req) => {
    const user = req.messages.find((m) => m.role === "user")?.content ?? "";
    if (req.schemaName === "book_translate") {
      const rows = [...user.matchAll(/^(L\d+): (.*)$/gmu)].map((m) => ({ key: m[1]!, text: m[2]! }));
      return { lines: rows.map((row) => ({ id: row.key, text: row.text === "Then she yawned." ? "Dann gähnte sie." : `[x] ${row.text}` })) };
    }
    if (req.schemaName === "book_style") return { rhymes: false, tone: "calm" };
    if (req.schemaName === "story_verse") return { changes: [] };
    if (req.schemaName === "book_names") return { names: [] };
    throw new Error(`unexpected call ${req.schemaName}`);
  };
  const model: TranslateModel = { provider: "google", model: "fake", creds: { apiKey: "x" } };
  const run = <T,>(_step: string, fn: () => Promise<T>) => fn();
  const deps: FollowDeps = {
    ask: async () => true,
    translate: (project, options) => translateBookLines({ project, translator: model, verse: model, style: model, run, ...options }),
  };
  try {
    const followed = await runFollowUp(inEnglish.project, englishPlan, deps);
    const written = followed.apply(inEnglish.project);
    const line = lineOf(written, "p1", inEnglish.lineId)!;
    check(line.text["de-DE"] === "Dann gähnte sie." && !line.waiting, `The waiting line was not written in the lead: ${JSON.stringify(line)}`);
    check(line.text["en-US"] === "Then she yawned." && isLineCurrent(line, "en-US", "de-DE"), "The English it was started in changed or is out of date.");
    check(spreadOf(written, "p1").text.endsWith("Sie winkte ihm zu.\n\nDann gähnte sie."), `The lead's text does not end with the new line: ${spreadOf(written, "p1").text}`);
    check(followed.report.updated.some((u) => u.lang === "de-DE"), "Writing the lead is not reported.");
    clean(written, "After the waiting line was written");
    // Written late, after its English changed: dropped, and it still waits.
    const stale = followed.apply(retyped);
    check(Boolean(lineOf(stale, "p1", inEnglish.lineId)?.waiting), "A translation of words the line no longer says was applied.");
    clean(stale, "After a stale translation of a waiting line");
  } finally {
    provider.generateStructured = original;
  }

  // On the page: a paragraph the reader started (marked `started`) becomes a line in its language.
  const startedPage = (lang: "de-DE" | "en-US", lineId: string, text: string, started = true) => {
    const page = pageOf(base, "p1");
    const box = page.textBoxes[0]!;
    const paragraphs = [...box.paragraphs, { spans: [{ text, source: { lineId, lang, ...(started ? { started: true as const } : {}) } }] }];
    return withPage(base, "p1", { ...page, textBoxes: [{ ...box, paragraphs }] });
  };
  const typedEnglish = reconcilePageWords(base, startedPage("en-US", "ln_typed1", "Good night, moon."));
  clean(typedEnglish, "After starting an English line on the page");
  const typed = lineOf(typedEnglish, "p1", "ln_typed1");
  check(typed?.waiting === "en-US" && typed.text["en-US"] === "Good night, moon." && spreadOf(typedEnglish, "p1").lines!.at(-1)?.id === "ln_typed1", `A paragraph started in English is not a waiting line at the end: ${JSON.stringify(typed)}`);
  check(pageOf(typedEnglish, "p1").textBoxes.every((b) => b.paragraphs.every((p) => p.spans.every((span) => !span.source?.started))), "The started mark stayed on the page.");
  check(planLanguageFollow(base, typedEnglish).rewrites.some((r) => r.source === "en-US" && r.lineIds.includes("ln_typed1")), "A line started on the page is not written in the others.");
  const typedLead = reconcilePageWords(base, startedPage("de-DE", "ln_typed2", "Gute Nacht, Mond."));
  clean(typedLead, "After starting a lead line on the page");
  check(spreadOf(typedLead, "p1").text.endsWith("Gute Nacht, Mond.") && !lineOf(typedLead, "p1", "ln_typed2")?.waiting, "A paragraph started in the lead is not a lead line.");
  // A line id the book already uses elsewhere (a copied run) is never a new line here.
  const p2Id = spreadOf(base, "p2").lines![0]!.id;
  const copied = reconcilePageWords(base, startedPage("en-US", p2Id, "The moon is round,"));
  clean(copied, "After pasting another page's line with the mark");
  check(!lineOf(copied, "p1", p2Id), "A run copied from another page took its line id here.");
  // Without the mark, words bound to an unknown line still leave.
  const unmarked = reconcilePageWords(base, startedPage("en-US", "ln_typed3", "Ghost.", false));
  check(!lineOf(unmarked, "p1", "ln_typed3") && !boxText(pageOf(unmarked, "p1")).includes("Ghost."), "Words bound to an unknown line without the mark became a line.");

  // The page editor's new paragraph carries the mark, and its caret holder is no word.
  const dom = new JSDOM("<!doctype html><div id=root></div>");
  const g = globalThis as unknown as Record<string, unknown>;
  const saved = { Node: g.Node, document: g.document };
  g.Node = dom.window.Node;
  g.document = dom.window.document;
  try {
    const root = dom.window.document.getElementById("root")!;
    root.innerHTML = `${paragraphsToHtml(pageOf(base, "p1").textBoxes[0]!.paragraphs)}<div><span data-line="ln_new" data-lang="en-US" lang="en-US" data-new-line>​Hello</span></div>`;
    const back = editorToParagraphs(root as unknown as HTMLElement);
    const span = back.at(-1)!.spans[0]!;
    check(span.text === "Hello" && span.source?.lineId === "ln_new" && span.source.started === true, `The editor's new paragraph is not read as a started line: ${JSON.stringify(span)}`);
    check(paragraphsToHtml(back).includes("data-new-line"), "The started mark is lost when the editor draws it again.");
  } finally {
    g.Node = saved.Node;
    g.document = saved.document;
  }

  // The chat: addLine, in the language the words are in.
  const addLine = ELEMENT_COMMANDS.find((cmd) => cmd.id === "addLine")!;
  const ctx = { pages: ["p1"] } as unknown as CommandContext;
  const chatEnglish = addLine.run(base, { words: "Then she yawned.", language: "English" }, ctx);
  check(chatEnglish.kind === "write", `addLine in English was refused: ${chatEnglish.kind === "invalid" ? chatEnglish.reason : chatEnglish.kind}`);
  if (chatEnglish.kind === "write") {
    clean(chatEnglish.project, "After addLine in English");
    check(Boolean(chatEnglish.project.design) && spreadOf(chatEnglish.project, "p1").lines!.at(-1)?.waiting === "en-US" && !chatEnglish.languageOnly, "addLine in English does not wait for the lead, or stops the follow-up.");
  }
  const chatAfter = addLine.run(base, { words: "Dann gähnte sie.", after: "hinauf" }, ctx);
  check(chatAfter.kind === "write" && spreadOf(chatAfter.project, "p1").lines![1]!.text["de-DE"] === "Dann gähnte sie.", "addLine after a phrase did not land after that line.");
  check(addLine.run(base, { words: "Sie winkte ihm zu." }, ctx).kind === "noop", "addLine added a line the page already says.");
  check(addLine.run(base, { words: "x", after: "Elefant" }, ctx).kind === "invalid", "addLine after words the page does not have was accepted.");
  check(addLine.run(base, { words: "x" }, {} as CommandContext).kind === "invalid", "addLine without a page guessed one.");
  const single = addLine.run(book(), { words: "Dann gähnte sie.", place: "start" }, ctx);
  check(single.kind === "write" && spreadOf(single.project, "p1").text.startsWith("Dann gähnte sie.\n\n") && !spreadOf(single.project, "p1").lines, "addLine in a one-language book did not add a paragraph first.");
})();

if (failures.length > 0) {
  console.error(`Multi-language: ${failures.length} of ${cases} checks failed:`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Multi-language: ${cases} checks hold (lines bound, shown once, merged by line).`);
}
