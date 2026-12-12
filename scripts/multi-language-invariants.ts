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
import type { BookDesign, PageDesign, TextBox, TextParagraph } from "../books-frontend/src/core/design";
import { paragraphsFromText, textFromParagraphs } from "../books-frontend/src/core/design";
import { createDefaultConfig, type Project, type ScreenplayDoc, type ScreenplaySpread } from "../books-frontend/src/core/types";
import { createVersionTree, getCursor } from "../books-frontend/src/core/versioning";
import { reconcilePageWords, repairPageWords } from "../books-frontend/src/core/book/pageWordsGate";
import { setPageWords } from "../books-frontend/src/core/book/pagePlan";
import { withLanguageAdded, withLanguageRemoved, withLeadLanguage, withLineTexts } from "../books-frontend/src/core/book/languageEdits";
import { lineProblems } from "../books-frontend/src/core/book/lineProblems";
import { runsOf, shownText } from "../books-frontend/src/core/book/lineBindings";
import { bookLanguagesOf, nameIn, otherLanguagesOf } from "../books-frontend/src/core/book/bookLanguages";
import { isLineCurrent, relineText, SOFT_BREAK, splitLines } from "../books-frontend/src/core/book/storyLines";
import { mergeBooks } from "../books-frontend/src/core/guide/merge";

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

if (failures.length > 0) {
  console.error(`Multi-language: ${failures.length} of ${cases} checks failed:`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Multi-language: ${cases} checks hold (lines bound, shown once, merged by line).`);
}
