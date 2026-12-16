/**
 * Where each language goes on a page (docs/MULTI_LANGUAGE.md, "Pages, layouts
 * and print"). A layout is only a starting arrangement: it makes the boxes and
 * puts bound lines into them. After that the parent can move anything, and the
 * bindings keep every word correct.
 *
 *   - paragraphs (default): one box; each paragraph (a stanza in verse) in the
 *     lead, then the same paragraph in each other language.
 *   - sentences: one box; sentence by sentence (line by line in verse), the
 *     languages alternating row by row. Each line gets a soft break at every
 *     sentence end, in every language, where the languages have as many
 *     sentences; ids and alignment stay as they are.
 *   - facing: the lead in one column, the other language beside it (two
 *     languages; on a spread the two halves face each other).
 *   - main-subtitle: the lead large, the others smaller below it.
 *
 * A page the layout arranged carries `PageDesign.languageLayout`: which layout,
 * the area it used, and the shape it left (which box holds which languages).
 * A page whose shape changed since (the parent moved a box, added one, or moved
 * a line to another box) is the parent's: no layout touches it again until
 * they choose "Lay out again" for it.
 *
 * Pure.
 */
import type { BookLanguageId } from "../config/bookLanguages";
import type { LanguageLayoutMark, LineSource, NormRect, PageDesign, TextBox, TextParagraph, TextSpan } from "../design";
import type { BookConfig, LanguageLayoutId, StoryLine } from "../types";
import { bookLanguagesOf, leadLanguageOf } from "./bookLanguages";
import { runsOf, sourceKey, type Run } from "./lineBindings";
import { lineForm, plainLine, SOFT_BREAK } from "./storyLines";

export const LANGUAGE_LAYOUTS: readonly LanguageLayoutId[] = ["paragraphs", "sentences", "facing", "main-subtitle"];

type LanguageConfig = Pick<BookConfig, "contentLocale" | "languages">;

export function languageLayoutOf(config: LanguageConfig): LanguageLayoutId {
  const layout = config.languages?.layout;
  return layout && LANGUAGE_LAYOUTS.includes(layout) ? layout : "paragraphs";
}

/** How much smaller the other languages are in main + subtitle. */
export const SUBTITLE_SCALE = 0.8;

/** Space left between two boxes a layout splits an area into, as a fraction of the page. */
const GAP = 0.02;

// ── Reading the page ───────────────────────────────────────────────────────

const isBound = (box: TextBox) => box.paragraphs.some((p) => p.spans.some((span) => span.source));

/** The boxes on the page that show any line. */
export function boundBoxesOf(page: PageDesign | undefined): TextBox[] {
  return (page?.textBoxes ?? []).filter(isBound);
}

/** The page's shape as far as languages go: each box that shows lines, with the languages it shows. */
export function languageShape(page: PageDesign | undefined): string {
  return boundBoxesOf(page)
    .map((box) => {
      const langs = new Set<string>();
      box.paragraphs.forEach((p) => p.spans.forEach((span) => span.source && langs.add(span.source.lang)));
      return `${box.id}:${[...langs].sort().join(",")}`;
    })
    .sort()
    .join("|");
}

/**
 * Whether a layout may (re)arrange the page: it arranged the page and nothing
 * moved since, or the page shows its lines in one box no one placed by hand
 * yet (every page before its book chose a layout).
 */
export function isLayoutOwned(page: PageDesign | undefined): boolean {
  if (!page) return false;
  const bound = boundBoxesOf(page);
  const mark = page.languageLayout;
  if (!mark) return bound.length <= 1;
  if (languageShape(page) !== mark.shape) return false;
  return bound.every((box) => !box.placedByReader || mark.placed.includes(box.id));
}

// ── Sentences ──────────────────────────────────────────────────────────────

/** The sentences of a text in a language, trimmed; one piece when the language's rules find none. */
export function sentencesOf(text: string, lang: BookLanguageId): string[] {
  const plain = plainLine(text);
  if (!plain) return [];
  const Segmenter = (Intl as unknown as { Segmenter?: new (locale: string, options: { granularity: "sentence" }) => { segment(text: string): Iterable<{ segment: string }> } }).Segmenter;
  if (!Segmenter) return [plain];
  const out = [...new Segmenter(lang, { granularity: "sentence" }).segment(plain)].map((part) => part.segment.trim()).filter(Boolean);
  return out.length > 0 ? out : [plain];
}

/**
 * The line with a soft break at each sentence end in every language, when every
 * language that has words has as many sentences; else as it was. Only where
 * the words break changes: what the line says, and whether a language is up to
 * date or a hand fix, stay as they are.
 */
export function withSentenceBreaks(line: StoryLine, langs: readonly BookLanguageId[]): StoryLine {
  const pieces = langs.filter((lang) => plainLine(line.text[lang])).map((lang) => [lang, sentencesOf(line.text[lang]!, lang)] as const);
  if (pieces.length < 2 || new Set(pieces.map(([, sentences]) => sentences.length)).size !== 1) return line;
  let text = line.text;
  for (const [lang, sentences] of pieces) {
    const broken = sentences.join(SOFT_BREAK);
    if (lineForm(line.text[lang]) !== lineForm(broken)) text = { ...text, [lang]: broken };
  }
  return text === line.text ? line : { ...line, text };
}

// ── Building boxes ─────────────────────────────────────────────────────────

type Style = Omit<TextSpan, "text" | "source">;

function styleOf(span: TextSpan | undefined): Style {
  if (!span) return {};
  const { text: _text, source: _source, ...style } = span;
  void _text;
  void _source;
  return style;
}

/** Each run's spans, by line and language, in page order. */
function runSpans(page: PageDesign): Map<string, TextSpan[][]> {
  const out = new Map<string, TextSpan[][]>();
  for (const run of runsOf(page)) {
    const spans = page.textBoxes[run.box]!.paragraphs[run.paragraph]!.spans.slice(run.start, run.end);
    const key = sourceKey(run.source);
    out.set(key, [...(out.get(key) ?? []), spans]);
  }
  return out;
}

interface Builder {
  /** The rows (each a list of spans) that show one line in one language: one per piece. */
  rows(line: StoryLine, lang: BookLanguageId): TextSpan[][];
}

function builder(page: PageDesign, template: Style): Builder {
  const existing = runSpans(page);
  return {
    rows(line, lang) {
      const source: LineSource = { lineId: line.id, lang };
      const pieces = lineForm(line.text[lang]).split(SOFT_BREAK).filter(Boolean);
      const shown = existing.get(sourceKey(source)) ?? [];
      // The same pieces as on the page: keep the reader's styling inside them.
      if (shown.length === pieces.length) return shown.map((spans) => spans.map((span) => ({ ...span, source })));
      const style = shown[0]?.[0] ? styleOf(shown[0][0]) : template;
      return pieces.map((piece) => [{ ...style, text: piece, source }]);
    },
  };
}

/** Lines grouped as the page reads them: a stanza in verse (lines followed by a line break), a paragraph in prose. */
function blocksOf(lines: readonly StoryLine[]): StoryLine[][] {
  const out: StoryLine[][] = [];
  let open: StoryLine[] = [];
  for (const line of lines) {
    open.push(line);
    if (line.sep !== "line") {
      out.push(open);
      open = [];
    }
  }
  if (open.length > 0) out.push(open);
  return out;
}

/** One paragraph from rows, a line break between rows. */
function paragraphOf(rows: TextSpan[][], align: TextParagraph["align"]): TextParagraph | null {
  const filled = rows.filter((row) => row.length > 0);
  if (filled.length === 0) return null;
  const spans: TextSpan[] = [];
  filled.forEach((row, i) => {
    if (i > 0) spans.push({ ...styleOf(row[0]), text: "\n" });
    spans.push(...row);
  });
  return { ...(align ? { align } : {}), spans };
}

type Shown = (line: StoryLine, lang: BookLanguageId) => boolean;

/** Paragraph by paragraph: each block in each language, one after the other. */
function grouped(blocks: StoryLine[][], langs: readonly BookLanguageId[], build: Builder, shown: Shown, align: TextParagraph["align"]): TextParagraph[] {
  const out: TextParagraph[] = [];
  for (const block of blocks) {
    for (const lang of langs) {
      const paragraph = paragraphOf(
        block.filter((line) => shown(line, lang)).flatMap((line) => build.rows(line, lang)),
        align,
      );
      if (paragraph) out.push(paragraph);
    }
  }
  return out;
}

/** Sentence by sentence: within each block, piece by piece, every language in turn. */
function interleaved(blocks: StoryLine[][], langs: readonly BookLanguageId[], build: Builder, shown: Shown, align: TextParagraph["align"]): TextParagraph[] {
  const out: TextParagraph[] = [];
  for (const block of blocks) {
    const rows: TextSpan[][] = [];
    for (const line of block) {
      const byLang = langs.filter((lang) => shown(line, lang)).map((lang) => build.rows(line, lang));
      const most = Math.max(0, ...byLang.map((pieces) => pieces.length));
      for (let i = 0; i < most; i += 1) {
        for (const pieces of byLang) if (pieces[i]) rows.push(pieces[i]!);
      }
    }
    const paragraph = paragraphOf(rows, align);
    if (paragraph) out.push(paragraph);
  }
  return out;
}

function union(rects: readonly NormRect[]): NormRect {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.w));
  const bottom = Math.max(...rects.map((r) => r.y + r.h));
  return { x, y, w: right - x, h: bottom - y };
}

const charsOf = (paragraphs: readonly TextParagraph[]) =>
  paragraphs.reduce((sum, p) => sum + p.spans.reduce((n, span) => n + span.text.length, 0), 0);

/** The area split top and bottom, by how much each part has to say (the bottom's words drawn smaller). */
function stacked(area: NormRect, top: number, bottom: number, bottomScale: number): [NormRect, NormRect] {
  const weightTop = Math.max(1, top);
  const weightBottom = Math.max(1, bottom * bottomScale * bottomScale);
  const share = Math.min(0.75, Math.max(0.35, weightTop / (weightTop + weightBottom)));
  const usable = Math.max(0, area.h - GAP);
  const h1 = usable * share;
  return [
    { ...area, h: h1 },
    { ...area, y: area.y + h1 + GAP, h: usable - h1 },
  ];
}

function sideBySide(area: NormRect): [NormRect, NormRect] {
  const half = Math.max(0, (area.w - GAP) / 2);
  return [
    { ...area, w: half },
    { ...area, x: area.x + half + GAP, w: half },
  ];
}

export interface ArrangedPage {
  page: PageDesign;
  lines: StoryLine[];
}

/**
 * The page arranged by a layout: its boxes that show lines replaced by the
 * layout's boxes, in the area they covered; every other box, and the
 * reader's own text inside those boxes, kept. Does not ask whether the layout
 * may (`isLayoutOwned`); "Lay out again" calls it on any page.
 */
export function arrangePage(
  page: PageDesign,
  lines: readonly StoryLine[],
  config: LanguageConfig,
  layout: LanguageLayoutId,
): ArrangedPage {
  const bound = boundBoxesOf(page);
  if (bound.length === 0) return { page, lines: [...lines] };
  const lead = leadLanguageOf(config);
  const langs = bookLanguagesOf(config);
  const others = langs.filter((lang) => lang !== lead);
  const nextLines = layout === "sentences" ? lines.map((line) => withSentenceBreaks(line, langs)) : [...lines];

  const leadBox = bound.find((box) => box.paragraphs.some((p) => p.spans.some((span) => span.source?.lang === lead))) ?? bound[0]!;
  const area = page.languageLayout?.rect ?? union(bound.map((box) => box.rect));
  const templateRun: Run | undefined = runsOf(page).find((run) => run.source.lang === lead);
  const template = styleOf(
    templateRun ? page.textBoxes[templateRun.box]!.paragraphs[templateRun.paragraph]!.spans[templateRun.start] : leadBox.paragraphs[0]?.spans[0],
  );
  const align = leadBox.paragraphs.find((p) => p.spans.some((span) => span.source))?.align;
  const hidden = new Set((page.hiddenLines ?? []).map(sourceKey));
  const shown: Shown = (line, lang) => Boolean(plainLine(line.text[lang])) && !hidden.has(sourceKey({ lineId: line.id, lang }));
  const build = builder(page, template);
  const blocks = blocksOf(nextLines);

  // The reader's own words inside the boxes being rearranged stay, after the lead's.
  const free = bound.flatMap((box) =>
    box.paragraphs
      .filter((p) => !p.spans.some((span) => span.source) && p.spans.some((span) => span.text.trim()))
      .map((p) => ({ ...p, spans: [...p.spans] })),
  );

  const base: TextBox = { ...leadBox, rect: area };
  const second = (rect: NormRect, paragraphs: TextParagraph[], scale = 1): TextBox => {
    // Built by omission: the design is stored where undefined values are refused.
    const { name: _name, role: _role, slotId: _slot, placedByReader: _placed, ...rest } = leadBox;
    void _name;
    void _role;
    void _slot;
    void _placed;
    return { ...rest, id: `${leadBox.id}-more`, rect, paragraphs, fontSizePct: leadBox.fontSizePct * scale };
  };

  let made: TextBox[];
  if (layout === "facing" || layout === "main-subtitle") {
    const top = grouped(blocks, [lead], build, shown, align);
    const rest = grouped(blocks, others, build, shown, align);
    if (rest.length === 0) {
      made = [{ ...base, paragraphs: [...top, ...free] }];
    } else if (layout === "facing") {
      const [left, right] = sideBySide(area);
      made = [{ ...base, rect: left, paragraphs: [...top, ...free] }, second(right, rest)];
    } else {
      const [upper, lower] = stacked(area, charsOf(top), charsOf(rest), SUBTITLE_SCALE);
      made = [{ ...base, rect: upper, paragraphs: [...top, ...free] }, second(lower, rest, SUBTITLE_SCALE)];
    }
  } else {
    const paragraphs = layout === "sentences" ? interleaved(blocks, langs, build, shown, align) : grouped(blocks, langs, build, shown, align);
    made = [{ ...base, paragraphs: [...paragraphs, ...free] }];
  }
  // A box the layout made from nothing to say would only be an empty frame.
  made = made.map((box) => (box.paragraphs.length > 0 ? box : { ...box, paragraphs: [{ spans: [{ ...template, text: "" }] }] }));

  const boundIds = new Set(bound.map((box) => box.id));
  const textBoxes: TextBox[] = [];
  for (const box of page.textBoxes) {
    if (box.id === leadBox.id) textBoxes.push(...made);
    else if (!boundIds.has(box.id) && !made.some((candidate) => candidate.id === box.id)) textBoxes.push(box);
  }
  const arranged: PageDesign = { ...page, textBoxes };
  const mark: LanguageLayoutMark = {
    id: layout,
    rect: area,
    shape: languageShape(arranged),
    placed: made.filter((box) => box.placedByReader).map((box) => box.id),
  };
  return { page: { ...arranged, languageLayout: mark }, lines: nextLines };
}

/** Whether what the page shows differs from what it should show (a line or language added or gone). */
export function shownDiffers(page: PageDesign, lines: readonly StoryLine[], langs: readonly BookLanguageId[]): boolean {
  const hidden = new Set((page.hiddenLines ?? []).map(sourceKey));
  const want = new Set<string>();
  for (const line of lines) {
    for (const lang of langs) {
      const key = sourceKey({ lineId: line.id, lang });
      if (plainLine(line.text[lang]) && !hidden.has(key)) want.add(key);
    }
  }
  const have = new Set(runsOf(page).map((run) => sourceKey(run.source)));
  if (want.size !== have.size) return true;
  for (const key of want) if (!have.has(key)) return true;
  return false;
}

// ── Limits ─────────────────────────────────────────────────────────────────

export type LayoutLimit = "facing-two" | "sentences-young" | "sentences-long" | "three-short";

export interface LayoutFacts {
  /** How many languages the book has. */
  languages: number;
  /** The oldest reader of the book's age group, in months. */
  maxMonths: number;
  /** Most words the lead has on one page. */
  mostLeadWords: number;
  /** The lead's average words per sentence. */
  sentenceWords: number;
}

/** The longest sentence average that still reads well split sentence by sentence. */
const SHORT_SENTENCE_WORDS = 12;
/** The oldest age group sentence by sentence is meant for (about seven). */
const SENTENCE_MONTHS = 95;
/** Most lead words on a page that three languages, paragraph by paragraph, still hold. */
const THREE_LANGUAGE_WORDS = 30;

/** Why a layout cannot hold the book's text, or null when it can. */
export function layoutLimit(layout: LanguageLayoutId, facts: LayoutFacts): LayoutLimit | null {
  if (layout === "facing" && facts.languages !== 2) return "facing-two";
  if (layout === "sentences" && facts.maxMonths > SENTENCE_MONTHS) return "sentences-young";
  if (layout === "sentences" && facts.sentenceWords > SHORT_SENTENCE_WORDS) return "sentences-long";
  if ((layout === "paragraphs" || layout === "sentences") && facts.languages >= 3 && facts.mostLeadWords > THREE_LANGUAGE_WORDS) return "three-short";
  return null;
}

/** The layout to suggest when one cannot hold the text: the first that can, main + subtitle before the others. */
export function layoutThatFits(facts: LayoutFacts, not?: LanguageLayoutId): LanguageLayoutId | null {
  const order: LanguageLayoutId[] = ["main-subtitle", "paragraphs", "facing", "sentences"];
  return order.find((layout) => layout !== not && layoutLimit(layout, facts) === null) ?? null;
}

/** The words a page of the plan aims for, per language, when the book has `count` languages. */
export function wordsPerPageFor(target: number, count: number): number {
  if (count <= 1) return target;
  // Two languages need about half the words per language; three, about two fifths.
  return Math.max(4, Math.round(target * (count === 2 ? 0.55 : 0.4)));
}

// ── Moving a language ──────────────────────────────────────────────────────

export type LanguagePlace = "own-box" | "with-lead";

/**
 * The page with one language's lines moved: into a box of their own (below
 * the boxes that show lines, the parent can then drag it anywhere), or back
 * beside the lead's lines (the gate puts each next to its line). The lines
 * and their words do not change; only which box shows them. The page is the
 * parent's arrangement from then on (no layout moves it).
 */
export function withLanguageMoved(page: PageDesign, lang: BookLanguageId, place: LanguagePlace, lead: BookLanguageId): PageDesign | null {
  if (lang === lead && place === "with-lead") return null;
  const runs = runsOf(page).filter((run) => run.source.lang === lang);
  if (runs.length === 0) return null;
  const without = withoutLang(page, lang);
  if (place === "with-lead") {
    // The gate shows the lines again beside the same lines in the lead.
    const { languageLayout: _was, ...rest } = without;
    void _was;
    return rest;
  }
  const bound = boundBoxesOf(page);
  const from = page.textBoxes[runs[0]!.box]!;
  const rows: TextSpan[][] = runs.map((run) => page.textBoxes[run.box]!.paragraphs[run.paragraph]!.spans.slice(run.start, run.end));
  const paragraphs: TextParagraph[] = rows.map((spans) => ({ spans }));
  const bottom = Math.max(...bound.map((box) => box.rect.y + box.rect.h));
  const h = Math.min(0.2, Math.max(0.08, 0.97 - bottom - GAP));
  const y = Math.min(bottom + GAP, 0.97 - h);
  const area = union(bound.map((box) => box.rect));
  const { name: _name, role: _role, slotId: _slot, placedByReader: _placed, ...rest } = from;
  void _name;
  void _role;
  void _slot;
  void _placed;
  const box: TextBox = { ...rest, id: `${from.id}-${lang}`, rect: { x: area.x, y, w: area.w, h }, paragraphs, z: Math.max(...page.textBoxes.map((b) => b.z)) + 1 };
  const { languageLayout: _mark, ...unmarked } = without;
  void _mark;
  return { ...unmarked, textBoxes: [...unmarked.textBoxes.filter((candidate) => candidate.id !== box.id), box] };
}

function withoutLang(page: PageDesign, lang: BookLanguageId): PageDesign {
  const textBoxes = page.textBoxes
    .map((box) => {
      if (!box.paragraphs.some((p) => p.spans.some((span) => span.source?.lang === lang))) return box;
      const paragraphs = box.paragraphs
        .map((p) => {
          const spans = p.spans.filter((span) => span.source?.lang !== lang);
          // Line breaks left at either end, or two in a row, go with the words they separated.
          const tidy: TextSpan[] = [];
          for (const span of spans) {
            const blank = !span.source && !span.text.trim();
            if (blank && (tidy.length === 0 || (!tidy[tidy.length - 1]!.source && !tidy[tidy.length - 1]!.text.trim()))) continue;
            tidy.push(span);
          }
          while (tidy.length > 0 && !tidy[tidy.length - 1]!.source && !tidy[tidy.length - 1]!.text.trim()) tidy.pop();
          return { ...p, spans: tidy };
        })
        .filter((p) => p.spans.length > 0);
      return { ...box, paragraphs };
    })
    .filter((box) => box.paragraphs.length > 0 || box.role === "story-body" || Boolean(box.slotId));
  return { ...page, textBoxes };
}
