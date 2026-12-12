/**
 * Which words on a page show which line of the story, in which language.
 *
 * A page's boxes show its lines (`spread.lines`) through bound spans: a span
 * with `source: { lineId, lang }` shows that line in that language. Spans in a
 * row with the same source are one shown piece (a "run"). A box can hold runs
 * of any lines in any languages, beside the reader's own text (spans without a
 * source), and a page can have any number of boxes: one per language, two
 * languages alternating line by line in one box, a line in a speech bubble.
 * Words are always found by their binding, never by where they sit.
 *
 * A line shown in more than one run (the reader pressed Enter inside it) is
 * still one line: its runs, in page order, are its pieces, joined by a soft
 * break (`SOFT_BREAK`).
 *
 * Pure. The page-words gate (`pageWordsGate.ts`) decides which side of a
 * difference wins; this file only reads and writes the runs.
 */
import type { LineSource, PageDesign, TextBox, TextParagraph, TextSpan } from "../design";
import type { BookLanguageId } from "../config/bookLanguages";
import type { StoryLine } from "../types";
import { rewordParagraphs, canonWords } from "./pageWords";
import { plainLine, SOFT_BREAK } from "./storyLines";

export interface Run {
  box: number;
  paragraph: number;
  /** First span of the run. */
  start: number;
  /** One past its last span. */
  end: number;
  source: LineSource;
}

export const sourceKey = (source: LineSource): string => `${source.lineId}|${source.lang}`;

function sameSource(a: LineSource | undefined, b: LineSource | undefined): boolean {
  return Boolean(a && b && a.lineId === b.lineId && a.lang === b.lang);
}

/** Every run on the page, in page order (boxes as listed, then paragraphs, then spans). */
export function runsOf(page: PageDesign | undefined): Run[] {
  const out: Run[] = [];
  (page?.textBoxes ?? []).forEach((box, b) => {
    box.paragraphs.forEach((paragraph, p) => {
      let open: Run | null = null;
      paragraph.spans.forEach((span, s) => {
        if (open && sameSource(open.source, span.source)) {
          open.end = s + 1;
          return;
        }
        if (open) out.push(open);
        open = span.source ? { box: b, paragraph: p, start: s, end: s + 1, source: span.source } : null;
      });
      if (open) out.push(open);
    });
  });
  return out;
}

/** Whether any words on the page are bound to a line. */
export function isBoundPage(page: PageDesign | undefined): boolean {
  return (page?.textBoxes ?? []).some((box) => box.paragraphs.some((p) => p.spans.some((span) => span.source)));
}

function runText(page: PageDesign, run: Run): string {
  const spans = page.textBoxes[run.box]!.paragraphs[run.paragraph]!.spans.slice(run.start, run.end);
  return spans
    .map((span) => span.text)
    .join("")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((row) => row.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join(SOFT_BREAK);
}

/** What the page shows of one line in one language (its pieces joined by soft breaks); undefined when it is not shown. */
export function shownText(page: PageDesign | undefined, source: LineSource): string | undefined {
  if (!page) return undefined;
  const pieces = runsOf(page)
    .filter((run) => sameSource(run.source, source))
    .map((run) => runText(page, run))
    .filter(Boolean);
  const runs = runsOf(page).some((run) => sameSource(run.source, source));
  return runs ? pieces.join(SOFT_BREAK) : undefined;
}

/** Every line-and-language the page shows, once each, in page order. */
export function shownSources(page: PageDesign | undefined): LineSource[] {
  const seen = new Set<string>();
  const out: LineSource[] = [];
  for (const run of runsOf(page)) {
    const key = sourceKey(run.source);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(run.source);
  }
  return out;
}

// ── Writing ────────────────────────────────────────────────────────────────

type Style = Omit<TextSpan, "text" | "source">;

function styleOf(span: TextSpan | undefined): Style {
  if (!span) return {};
  const { text: _text, source: _source, ...style } = span;
  void _text;
  void _source;
  return style;
}

/** A page whose boxes, paragraphs and span lists can be changed without touching the original. */
function editable(page: PageDesign): PageDesign {
  return {
    ...page,
    textBoxes: page.textBoxes.map((box) => ({ ...box, paragraphs: box.paragraphs.map((p) => ({ ...p, spans: [...p.spans] })) })),
  };
}

/** The spans of one run holding new words, styled like the words they replace. */
function rewordRun(spans: readonly TextSpan[], text: string, source: LineSource): TextSpan[] {
  const words = text.split(SOFT_BREAK).join("\n");
  const plain: TextParagraph[] = [{ spans: spans.map((span) => ({ ...styleOf(span), text: span.text })) }];
  const out = rewordParagraphs(plain, words).flatMap((paragraph, i) =>
    i === 0 ? paragraph.spans : [{ ...styleOf(paragraph.spans[0]), text: " " }, ...paragraph.spans],
  );
  return out.filter((span) => span.text.length > 0).map((span) => ({ ...span, source }));
}

/**
 * The page showing new words for one line in one language. Its runs keep their
 * places: when the words have as many pieces (soft breaks) as the line has runs,
 * each run takes its piece; otherwise the first run takes all of it, its soft
 * breaks as line breaks, and the other runs go.
 */
export function withShownText(page: PageDesign, source: LineSource, text: string): PageDesign {
  const runs = runsOf(page).filter((run) => sameSource(run.source, source));
  if (runs.length === 0) return page;
  if (!plainLine(text)) return withoutRuns(page, (candidate) => sameSource(candidate, source));
  const next = editable(page);
  const pieces = text.split(SOFT_BREAK).filter((piece) => piece.trim());
  const spread = pieces.length === runs.length;
  // Last run first, so the positions of the earlier ones still hold.
  for (let k = runs.length - 1; k >= 0; k -= 1) {
    const run = runs[k]!;
    const spans = next.textBoxes[run.box]!.paragraphs[run.paragraph]!.spans;
    if (!spread && k > 0) {
      spans.splice(run.start, run.end - run.start);
      continue;
    }
    const words = spread ? pieces[k]! : text;
    spans.splice(run.start, run.end - run.start, ...rewordRun(spans.slice(run.start, run.end), words, source));
  }
  return tidy(next, new Set(runs.map((run) => run.box)));
}

/** The page without the runs whose source matches, and without the gaps and boxes they leave. */
export function withoutRuns(page: PageDesign, drop: (source: LineSource) => boolean): PageDesign {
  const runs = runsOf(page).filter((run) => drop(run.source));
  if (runs.length === 0) return page;
  const next = editable(page);
  for (let k = runs.length - 1; k >= 0; k -= 1) {
    const run = runs[k]!;
    next.textBoxes[run.box]!.paragraphs[run.paragraph]!.spans.splice(run.start, run.end - run.start);
  }
  return tidy(next, new Set(runs.map((run) => run.box)));
}

const blank = (span: TextSpan) => !span.source && !span.text.trim();
const hasWords = (box: TextBox) => box.paragraphs.some((p) => p.spans.some((span) => span.text.trim()));

/**
 * Close the gaps left in the boxes that changed: line breaks with nothing
 * before or after them, two breaks in a row, paragraphs left empty. A box
 * left with no words at all goes, unless it is the last one holding the
 * story's words, which keeps one empty paragraph so the page still has a
 * place for them.
 */
function tidy(page: PageDesign, touched: Set<number>): PageDesign {
  const boxes = page.textBoxes.map((box, index) => {
    if (!touched.has(index)) return box;
    const paragraphs = box.paragraphs
      .map((paragraph) => {
        const spans: TextSpan[] = [];
        for (const span of paragraph.spans) {
          if (blank(span) && (spans.length === 0 || blank(spans[spans.length - 1]!))) continue;
          spans.push(span);
        }
        while (spans.length > 0 && blank(spans[spans.length - 1]!)) spans.pop();
        return { ...paragraph, spans };
      })
      .filter((paragraph) => paragraph.spans.length > 0);
    return { ...box, paragraphs };
  });
  const boundLeft = boxes.some((box) => box.paragraphs.some((p) => p.spans.some((span) => span.source)));
  const kept: TextBox[] = [];
  boxes.forEach((box, index) => {
    if (!touched.has(index) || hasWords(box)) {
      kept.push(box);
      return;
    }
    // The last place the story's words could go stays, empty.
    if (!boundLeft && !kept.concat(boxes.slice(index + 1)).some((other) => hasWords(other))) {
      const style = styleOf(page.textBoxes[index]!.paragraphs[0]?.spans[0]);
      kept.push({ ...box, paragraphs: [{ spans: [{ ...style, text: "" }] }] });
    }
  });
  return { ...page, textBoxes: kept };
}

/**
 * The page with one line, in one language, shown at a place: right after a
 * run (on a new row of the same paragraph, or as a paragraph of its own), or
 * right before one.
 */
function insertLine(
  page: PageDesign,
  at: { run: Run; where: "after-row" | "after-paragraph" | "before-row" },
  source: LineSource,
  text: string,
  style: Style,
): PageDesign {
  const next = editable(page);
  const box = next.textBoxes[at.run.box]!;
  const words: TextSpan = { ...style, text: text.split(SOFT_BREAK).join("\n"), source };
  const breakSpan: TextSpan = { ...style, text: "\n" };
  if (at.where === "after-paragraph") {
    const align = box.paragraphs[at.run.paragraph]!.align;
    box.paragraphs.splice(at.run.paragraph + 1, 0, { ...(align ? { align } : {}), spans: [words] });
  } else if (at.where === "after-row") {
    box.paragraphs[at.run.paragraph]!.spans.splice(at.run.end, 0, breakSpan, words);
  } else {
    box.paragraphs[at.run.paragraph]!.spans.splice(at.run.start, 0, words, breakSpan);
  }
  return next;
}

/** The page with a line shown at the end of a box (into its empty paragraph, if that is all it has). */
function appendLine(page: PageDesign, boxIndex: number, source: LineSource, text: string, style: Style): PageDesign {
  const next = editable(page);
  const box = next.textBoxes[boxIndex]!;
  const words: TextSpan = { ...style, text: text.split(SOFT_BREAK).join("\n"), source };
  if (!hasWords(box)) box.paragraphs = [{ ...(box.paragraphs[0]?.align ? { align: box.paragraphs[0].align } : {}), spans: [words] }];
  else box.paragraphs.push({ spans: [words] });
  return next;
}

/**
 * Show every line that has words in a language of the book, is not on the page
 * and was not taken off on purpose. Each goes where a reader would expect it:
 * after the line before it in the same language (on the next row in verse, as
 * the next paragraph in prose), else before the line after it, else after the
 * same line in another language, else at the end of the page's words. A page
 * with no text box at all is left alone (its boxes are made with its layout).
 */
export function withMissingLinesShown(
  page: PageDesign,
  lines: readonly StoryLine[],
  langs: readonly BookLanguageId[],
  storyBox: number | null,
): PageDesign {
  if (page.textBoxes.length === 0) return page;
  const hidden = new Set((page.hiddenLines ?? []).map(sourceKey));
  let next = page;
  for (const lang of langs) {
    lines.forEach((line, index) => {
      const text = line.text[lang];
      const source: LineSource = { lineId: line.id, lang };
      if (!plainLine(text) || hidden.has(sourceKey(source))) return;
      const runs = runsOf(next);
      if (runs.some((run) => sameSource(run.source, source))) return;
      const ofLang = runs.filter((run) => run.source.lang === lang);
      const style = styleOf(spanAt(next, ofLang[0] ?? runs[0]));
      const shownLine = (other: StoryLine) => ofLang.filter((run) => run.source.lineId === other.id);
      const before = lines.slice(0, index).reverse().find((other) => shownLine(other).length > 0);
      if (before) {
        const last = shownLine(before).at(-1)!;
        const latest = (candidates: Run[]) => candidates.at(-1);
        // The same line in another language, in the same box: the group this line belongs with.
        const counterpart = latest(runs.filter((run) => run.source.lineId === line.id && run.box === last.box));
        if (before.sep === "line") {
          // Rows alternating languages (each row right after the same row in another language): keep alternating.
          const prev = runs[runs.indexOf(last) - 1];
          if (prev && prev.source.lineId === before.id && counterpart) {
            const sameRow = prev.box === last.box && prev.paragraph === last.paragraph;
            next = insertLine(next, { run: counterpart, where: sameRow ? "after-row" : "after-paragraph" }, source, text!, style);
          } else {
            next = insertLine(next, { run: last, where: "after-row" }, source, text!, style);
          }
          return;
        }
        // A new paragraph: after its own group (the same line in other languages), else after the line before's group.
        const anchor = counterpart ?? latest(runs.filter((run) => run.source.lineId === before.id && run.box === last.box)) ?? last;
        next = insertLine(next, { run: anchor, where: "after-paragraph" }, source, text!, style);
        return;
      }
      const after = lines.slice(index + 1).find((other) => shownLine(other).length > 0);
      if (after) {
        const first = shownLine(after)[0]!;
        next =
          line.sep === "line"
            ? insertLine(next, { run: first, where: "before-row" }, source, text!, style)
            : insertLineBeforeParagraph(next, first, source, text!, style);
        return;
      }
      // Not yet in this language anywhere on the page: beside the same line in another language, else at the end.
      const anchor = runs.filter((run) => run.source.lineId === line.id).at(-1) ?? runs.at(-1);
      if (anchor) {
        next = insertLine(next, { run: anchor, where: "after-paragraph" }, source, text!, style);
        return;
      }
      const target = storyBox ?? 0;
      next = appendLine(next, target, source, text!, styleOf(next.textBoxes[target]?.paragraphs[0]?.spans[0]));
    });
  }
  return next;
}

function insertLineBeforeParagraph(page: PageDesign, run: Run, source: LineSource, text: string, style: Style): PageDesign {
  const next = editable(page);
  const box = next.textBoxes[run.box]!;
  const align = box.paragraphs[run.paragraph]!.align;
  box.paragraphs.splice(run.paragraph, 0, { ...(align ? { align } : {}), spans: [{ ...style, text: text.split(SOFT_BREAK).join("\n"), source }] });
  return next;
}

function spanAt(page: PageDesign, run: Run | undefined): TextSpan | undefined {
  if (!run) return undefined;
  return page.textBoxes[run.box]?.paragraphs[run.paragraph]?.spans[run.start];
}

/**
 * Bind a box that shows the lead's words as plain text (every page before it
 * had a second language): each of its rows becomes a run of the line it says.
 * Its look does not change; spans are only cut where a row ends. The box must
 * say exactly the lead's lines; otherwise it is left as it is (null).
 */
export function bindBox(box: TextBox, lines: readonly StoryLine[], lead: BookLanguageId): TextBox | null {
  const shown = lines.filter((line) => plainLine(line.text[lead]));
  // Rows of the box, block by block, each with its spans.
  const rows: TextSpan[][][] = box.paragraphs.map((paragraph) => {
    const out: TextSpan[][] = [[]];
    for (const span of paragraph.spans) {
      const parts = span.text.replace(/\r\n?/g, "\n").split("\n");
      parts.forEach((part, i) => {
        if (i > 0) out.push([]);
        if (part.length > 0) out[out.length - 1]!.push({ ...span, text: part });
      });
    }
    return out.filter((row) => row.some((span) => span.text.trim()));
  });
  const flat = rows.flat();
  if (flat.length !== shown.length) return null;
  const said = (row: TextSpan[]) => canonWords(row.map((span) => span.text).join("")).replace(/\s+/g, " ");
  if (flat.some((row, i) => said(row) !== plainLine(shown[i]!.text[lead]))) return null;
  // Rows must also break where the lines do: a blank line where a paragraph ends.
  let at = 0;
  for (const block of rows) {
    for (let r = 0; r < block.length; r += 1) {
      const line = shown[at]!;
      const lastInBlock = r === block.length - 1;
      const last = at === shown.length - 1;
      if (!last && lastInBlock !== (line.sep !== "line")) return null;
      at += 1;
    }
  }
  at = 0;
  const paragraphs: TextParagraph[] = box.paragraphs.map((paragraph, p) => {
    const spans: TextSpan[] = [];
    rows[p]!.forEach((row, r) => {
      const line = shown[at]!;
      at += 1;
      if (r > 0) spans.push({ ...styleOf(row[0]), text: "\n" });
      for (const span of row) spans.push({ ...span, source: { lineId: line.id, lang: lead } });
    });
    return { ...paragraph, spans };
  });
  return { ...box, paragraphs: paragraphs.filter((paragraph) => paragraph.spans.length > 0) };
}
