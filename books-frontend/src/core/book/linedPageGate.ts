/**
 * The page-words gate for a page whose words are lines (`spread.lines`), and
 * for the story's lines before there are pages (`config.storyLines`).
 *
 * Same promise as for a page in one language (`pageWordsGate.ts`): the plan
 * and what the page shows say the same thing after every write, whoever
 * wrote. Only the unit is finer: one line in one language, found by its
 * binding, never by its place on the page.
 *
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
import { joinLines, lineForm, linesSay, relineText, withLineText } from "./storyLines";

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
): LinedPage {
  const lead = leadLanguageOf(config);
  const langs = bookLanguagesOf(config);
  let spread = now.spread;
  let page = now.page;
  let lines: StoryLine[] = spread.lines ?? [];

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
    lines = lines.map((line) => byId.get(line.id) ?? line).filter((line) => lineForm(line.text[lead]));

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
