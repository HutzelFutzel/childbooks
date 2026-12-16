/**
 * The page-words gate for a page whose words are lines (`spread.lines`), and
 * for the story's lines before there are pages (`config.storyLines`).
 *
 * Same promise as for a page in one language (`pageWordsGate.ts`): the plan
 * and what the page shows say the same thing after every write, whoever
 * wrote. Only the unit is finer: one line in one language, found by its
 * binding, never by its place on the page.
 *
 *   0. A line the reader started on the page (a run marked `started`, bound
 *      to a line id the book has never had, `newPageLines`) becomes a line of the plan, in the
 *      language it was typed in; another language than the lead waits for it.
 *   1. The plan's text (`spread.text`, the lead's words) was changed from
 *      outside (the assistant, a page edit): its lines are matched again, and
 *      an edited line keeps its id and so its other languages.
 *   2. A page whose box still shows the lead as plain text is bound, row by row.
 *   3. Each shown line in each language: whichever side changed is copied to
 *      the other; when both changed, the page wins, because it is what prints.
 *   4. Runs of lines that are gone, or of languages the book no longer has,
 *      leave the page; lines with words that are not shown (and were not taken
 *      off on purpose) are put on it.
 *   5. `spread.text` is the lead's lines again.
 *
 * Pure.
 */
import type { BookLanguageId } from "../config/bookLanguages";
import type { PageDesign } from "../design";
import type { BookConfig, ScreenplaySpread, StoryLine } from "../types";
import { bookLanguagesOf, leadLanguageOf } from "./bookLanguages";
import {
  bindBox,
  runsOf,
  type Run,
  isBoundPage,
  shownSources,
  shownText,
  withMissingLinesShown,
  withShownText,
  withoutRuns,
} from "./lineBindings";
import { canonWords, rewordParagraphs, wordsOfParagraphs } from "./pageWords";
import { storyBoxOf } from "./storyBox";
import { arrangePage, isLayoutOwned, shownDiffers, withSentenceBreaks } from "./languageLayout";
import { isKeptLine, isWaiting, joinLines, lineForm, linesSay, relineText, withLineText } from "./storyLines";

export interface LinedPage {
  spread: ScreenplaySpread;
  page: PageDesign | undefined;
}

type LanguageConfig = Pick<BookConfig, "contentLocale" | "languages">;

/** The page and its plan agreeing, line by line. Returns the same objects when nothing had to change. */
export function reconcileLinedPage(
  config: LanguageConfig,
  was: LinedPage | null,
  now: LinedPage,
  /** Whether a line id belongs to the book elsewhere (another page, or the book before this write). */
  knownElsewhere: (lineId: string) => boolean = () => false,
): LinedPage {
  const lead = leadLanguageOf(config);
  const langs = bookLanguagesOf(config);
  let spread = now.spread;
  let page = now.page;
  let lines: StoryLine[] = spread.lines ?? [];

  // 0. Lines the reader started on the page.
  if (page) {
    lines = newPageLines(page, was, lines, langs, lead, knownElsewhere);
    page = withoutStartedMarks(page);
  }

  // 1. The lead's words written into the plan from outside.
  const planWritten = !was || was.spread.text !== spread.text;
  if (planWritten && !linesSay(lines, lead, spread.text)) lines = relineText(lines, spread.text, lead);

  if (page) {
    // 2. A box that shows the lead as plain text gets its rows bound.
    if (!isBoundPage(page)) page = bindStoryBox(page, was?.page, lines, lead, (relined) => (lines = relined));

    // 3. Each shown line, each language.
    const before = new Map((was?.spread.lines ?? []).map((line) => [line.id, line]));
    const byId = new Map(lines.map((line) => [line.id, line]));
    for (const source of shownSources(page)) {
      const line = byId.get(source.lineId);
      if (!line || !langs.includes(source.lang)) continue;
      const shown = shownText(page, source) ?? "";
      const stored = line.text[source.lang] ?? "";
      if (lineForm(shown) === lineForm(stored)) continue;
      const boxChanged = !was?.page || shownText(was.page, source) !== shown;
      const planChanged = before.get(line.id)?.text[source.lang] !== stored;
      if (boxChanged || !planChanged) {
        if (!lineForm(shown) && isWaiting(line, lead) && source.lang === line.waiting) {
          // The reader cleared a new line before it was written in the lead: it is gone.
          byId.set(line.id, withLineText(line, source.lang, "", lead, "reader"));
          continue;
        }
        if (!lineForm(shown) && source.lang !== lead) {
          // The reader cleared another language's words here: that line is taken off this page, its words kept.
          page = withoutRuns({ ...page, hiddenLines: [...(page.hiddenLines ?? []), source] }, (other) => other.lineId === source.lineId && other.lang === source.lang);
          continue;
        }
        const next = withLineText(line, source.lang, shown, lead, "reader");
        byId.set(line.id, next);
      } else {
        page = withShownText(page, source, stored);
      }
    }
    // A lead line the reader emptied is gone, in every language.
    // A line waiting for its lead (started in another language) stays while it has its words.
    lines = lines.map((line) => byId.get(line.id) ?? line).filter((line) => isKeptLine(line, lead));

    // 4. Nothing shown that is gone; everything shown that has words. A page a
    //    language layout arranged (and no one rearranged since) is laid out
    //    again by it, so new words go where that layout puts them.
    const chosen = config.languages?.layout;
    const laidOut = page.languageLayout
      ? isLayoutOwned(page)
        ? page.languageLayout.id
        : null
      : chosen && chosen !== "paragraphs" && isLayoutOwned(page)
        ? chosen
        : null;
    const ids = new Set(lines.map((line) => line.id));
    page = withoutRuns(page, (source) => !ids.has(source.lineId) || !langs.includes(source.lang));
    const unbroken = laidOut === "sentences" && lines.some((line) => withSentenceBreaks(line, langs) !== line);
    if (laidOut && (shownDiffers(page, lines, langs) || unbroken)) {
      const arranged = arrangePage(page, lines, config, laidOut);
      page = arranged.page;
      lines = arranged.lines;
    } else {
      const story = storyBoxOf(page);
      const storyIndex = story === "none" || story === "several" ? null : page.textBoxes.indexOf(story);
      page = withMissingLinesShown(page, lines, langs, storyIndex);
    }
  }

  // 5. The plan's text is the lead's lines.
  if (lines !== spread.lines) spread = { ...spread, lines };
  const leadText = joinLines(lines, lead);
  if (canonWords(leadText) !== canonWords(spread.text)) spread = { ...spread, text: leadText };
  if (spread === now.spread && page === now.page) return now;
  return { spread, page };
}

/**
 * Lines the reader started on the page: a run marked `started`, bound to a
 * line id that neither this page nor the rest of the book has had (the page
 * editor gives a new paragraph a new line id and the mark, `docs/MULTI_LANGUAGE.md`, "New lines"). Each
 * becomes a line, in the language it was typed in, placed after the line shown
 * just before it on the page (else before the one after it). A row in the same
 * paragraph as that line is a verse row (`sep: "line"`); a paragraph of its own
 * is a new paragraph. In another language than the lead the line waits for the
 * lead, which the follow-up writes (`languageScope.ts`).
 */
function newPageLines(
  page: PageDesign,
  was: LinedPage | null,
  lines: StoryLine[],
  langs: readonly BookLanguageId[],
  lead: BookLanguageId,
  knownElsewhere: (lineId: string) => boolean,
): StoryLine[] {
  const runs = runsOf(page);
  const have = new Set(lines.map((line) => line.id));
  const had = new Set((was?.spread.lines ?? []).map((line) => line.id));
  const wasShown = new Set(runsOf(was?.page).map((run) => run.source.lineId));
  const fresh = runs.filter(
    (run) =>
      run.source.started &&
      !have.has(run.source.lineId) &&
      !had.has(run.source.lineId) &&
      !wasShown.has(run.source.lineId) &&
      !knownElsewhere(run.source.lineId) &&
      langs.includes(run.source.lang),
  );
  if (fresh.length === 0) return lines;
  let out = [...lines];
  const placed = new Set<string>();
  for (const run of fresh) {
    const { lineId, lang } = run.source;
    if (placed.has(lineId)) continue;
    const text = shownText(page, run.source) ?? "";
    if (!lineForm(text)) continue;
    placed.add(lineId);
    // Only the first language a new line was typed in counts: one line, one start.
    const at = runs.indexOf(run);
    const known = (candidate: Run) => out.some((line) => line.id === candidate.source.lineId) && candidate.source.lineId !== lineId;
    const prev = runs.slice(0, at).reverse().find(known);
    const next = runs.slice(at + 1).find(known);
    const sameParagraph = (other: Run | undefined) => Boolean(other && other.box === run.box && other.paragraph === run.paragraph);
    const line: StoryLine = {
      id: lineId,
      text: { [lang]: text },
      ...(lang === lead ? {} : { waiting: lang, made: { [lang]: { from: "", hand: true } } }),
    };
    if (prev) {
      const index = out.findIndex((candidate) => candidate.id === prev.source.lineId);
      const before = out[index]!;
      const { sep: carried, ...rest } = before;
      out = [
        ...out.slice(0, index),
        { ...rest, sep: sameParagraph(prev) ? "line" : "paragraph" },
        { ...line, ...(carried && index < out.length - 1 ? { sep: carried } : {}) },
        ...out.slice(index + 1),
      ];
    } else if (next) {
      const index = out.findIndex((candidate) => candidate.id === next.source.lineId);
      out = [...out.slice(0, index), { ...line, sep: sameParagraph(next) ? "line" : "paragraph" }, ...out.slice(index)];
    } else {
      out = [...out, line];
    }
  }
  return out;
}

/** The page without the marks of lines the reader started: once the gate has run, they are lines or gone. */
function withoutStartedMarks(page: PageDesign): PageDesign {
  if (!page.textBoxes.some((box) => box.paragraphs.some((p) => p.spans.some((span) => span.source?.started)))) return page;
  return {
    ...page,
    textBoxes: page.textBoxes.map((box) => ({
      ...box,
      paragraphs: box.paragraphs.map((paragraph) => ({
        ...paragraph,
        spans: paragraph.spans.map((span) => {
          if (!span.source?.started) return span;
          const { started: _started, ...source } = span.source;
          void _started;
          return { ...span, source };
        }),
      })),
    })),
  };
}

/**
 * Bind the page's story box, whose words are the lead's as plain text. When
 * box and plan differ, the side that changed wins first (the box when both
 * did), as for any page.
 */
function bindStoryBox(
  page: PageDesign,
  wasPage: PageDesign | undefined,
  lines: StoryLine[],
  lead: BookLanguageId,
  setLines: (lines: StoryLine[]) => void,
): PageDesign {
  const box = storyBoxOf(page);
  if (box === "none" || box === "several") return page;
  let current = lines;
  let bound = box;
  const inBox = wordsOfParagraphs(box.paragraphs);
  if (inBox !== canonWords(joinLines(current, lead))) {
    const wasBox = storyBoxOf(wasPage);
    const boxChanged = wasBox === "none" || wasBox === "several" || wordsOfParagraphs(wasBox.paragraphs) !== inBox;
    if (boxChanged) {
      current = relineText(current, inBox, lead);
      setLines(current);
    } else {
      bound = { ...box, paragraphs: rewordParagraphs(box.paragraphs, joinLines(current, lead)) };
    }
  }
  const next = bindBox(bound, current, lead);
  if (!next) return page;
  return { ...page, textBoxes: page.textBoxes.map((candidate) => (candidate.id === box.id ? next : candidate)) };
}

/** The story's lines following `storyText` (the lead), as the pages' lines follow `spread.text`. */
export function reconcileStoryLines(config: BookConfig): BookConfig {
  const lines = config.storyLines;
  if (!lines) return config;
  const lead = leadLanguageOf(config);
  if (linesSay(lines, lead, config.storyText ?? "")) return config;
  return { ...config, storyLines: relineText(lines, config.storyText ?? "", lead) };
}
