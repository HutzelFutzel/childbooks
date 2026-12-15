/**
 * Pages whose words no longer fit (docs/MULTI_LANGUAGE.md, "Adding a language
 * to a book that already has pictures"): after a language is added, a layout
 * changes, or a rewrite makes a line longer. Each is named with the fixes that
 * apply to it. The text is never shrunk below the reading size without the
 * parent choosing it, and nothing is clipped silently.
 *
 * Measuring text needs a browser (a canvas and the book's fonts), so the
 * studio registers the measure (`registerOverflowMeasure`, from
 * `ui/design/designInit.ts`). Without one (a script, the server) nothing is
 * reported, and callers say so rather than "everything fits".
 */
import type { PageDesign, TextBox } from "../design";
import type { LanguageLayoutId, Project, ScreenplayDoc } from "../types";
import { getCursor } from "../versioning";
import { bookLanguagesOf, leadLanguageOf } from "./bookLanguages";
import { boundBoxesOf, languageLayoutOf, layoutThatFits, type LayoutFacts } from "./languageLayout";
import { plainLine, SOFT_BREAK } from "./storyLines";

/** Whether a box's words run past it, at the size it prints with, on a page of this width÷height. */
export type OverflowMeasure = (box: TextBox, pageAspect: number) => boolean;

let measure: OverflowMeasure | null = null;
let aspects: ((project: Project) => Map<string, number>) | null = null;

/** The studio's measure, and each page's width÷height in a book (spreads are wider). */
export function registerOverflowMeasure(fn: OverflowMeasure, pageAspects: (project: Project) => Map<string, number>): void {
  measure = fn;
  aspects = pageAspects;
}

export function canMeasureOverflow(): boolean {
  return measure !== null;
}

/** The share of the age group's text size that still reads comfortably: the floor nothing shrinks below by itself. */
export const READING_SHARE = 0.85;

/** The smallest story text size (fraction of page height) for a book seeded at `seedPct`. */
export function readingFloorPct(seedPct: number): number {
  return seedPct * READING_SHARE;
}

export type OverflowFix =
  /** Make this page's words a little smaller, still at or above the reading size. */
  | { kind: "smaller"; toPct: number }
  /** A language layout that holds the text better. */
  | { kind: "layout"; layout: LanguageLayoutId };

export interface PageOverflow {
  pageId: string;
  /** The page's number as the reader counts it (1-based, in plan order). */
  number: number;
  /** The boxes that overflow. */
  boxIds: string[];
  fixes: OverflowFix[];
}

function docOf(project: Project): ScreenplayDoc | null {
  return project.screenplay ? getCursor(project.screenplay).content : null;
}

const STEP = 0.9;

/** The boxes on a page that show the story's words: bound ones, else the story box. */
function wordBoxes(page: PageDesign): TextBox[] {
  const bound = boundBoxesOf(page);
  if (bound.length > 0) return bound.filter((box) => !box.hidden);
  return page.textBoxes.filter((box) => !box.hidden && box.role === "story-body");
}

/** What the layout limits read from the book (`layoutLimit`). */
export function layoutFactsOf(project: Project, maxMonths: number): LayoutFacts {
  const lead = leadLanguageOf(project.config);
  const lines = (docOf(project)?.spreads ?? []).flatMap((spread) => spread.lines ?? []);
  const perPage = (docOf(project)?.spreads ?? []).map((spread) =>
    (spread.lines ?? []).reduce((sum, line) => sum + plainLine(line.text[lead]).split(" ").filter(Boolean).length, 0),
  );
  const sentences = lines.flatMap((line) => (line.text[lead] ?? "").split(SOFT_BREAK).flatMap((piece) => piece.split(/(?<=[.!?…])\s+/)));
  const words = sentences.reduce((sum, sentence) => sum + plainLine(sentence).split(" ").filter(Boolean).length, 0);
  return {
    languages: bookLanguagesOf(project.config).length,
    maxMonths,
    mostLeadWords: Math.max(0, ...perPage),
    sentenceWords: sentences.length > 0 ? words / sentences.length : 0,
  };
}

/**
 * Every page whose words run past their boxes, with its fixes; null when the
 * text cannot be measured here. `aspectOf`: a page's width÷height when the caller knows it (else the studio's).
 * `facts`: what the layout limits read, for the layout fix.
 */
export function overflowingPages(project: Project, facts?: LayoutFacts, aspectOf?: (pageId: string) => number | undefined): PageOverflow[] | null {
  if (!measure) return null;
  if (!aspectOf) {
    const known = aspects?.(project);
    if (!known) return null;
    aspectOf = (pageId) => known.get(pageId);
  }
  const sizeOf = aspectOf;
  const design = project.design;
  const doc = docOf(project);
  if (!design || !doc) return [];
  const seed = design.bodyFit?.seedPct ?? design.defaultFontSizePct;
  const floor = readingFloorPct(seed);
  const current = languageLayoutOf(project.config);
  const better = facts ? layoutThatFits(facts, current) : current === "main-subtitle" ? null : "main-subtitle";
  const out: PageOverflow[] = [];
  doc.spreads.forEach((spread, index) => {
    const page = design.pages[spread.id];
    const aspect = sizeOf(spread.id);
    if (!page || !aspect || !spread.text.trim()) return;
    const over = wordBoxes(page).filter((box) => measure!(box, aspect));
    if (over.length === 0) return;
    const fixes: OverflowFix[] = [];
    const size = Math.max(...over.map((box) => box.fontSizePct));
    const toPct = Math.max(floor, size * STEP);
    if (toPct < size - 1e-6) fixes.push({ kind: "smaller", toPct });
    if (better && bookLanguagesOf(project.config).length > 1 && better !== current) fixes.push({ kind: "layout", layout: better });
    out.push({ pageId: spread.id, number: index + 1, boxIds: over.map((box) => box.id), fixes });
  });
  return out;
}

/** The page with its story words a little smaller (the "smaller" fix), every box that shows them alike. */
export function withPageWordsSmaller(page: PageDesign, toPct: number): PageDesign {
  const ids = new Set(wordBoxes(page).map((box) => box.id));
  const lead = Math.max(...page.textBoxes.filter((box) => ids.has(box.id)).map((box) => box.fontSizePct));
  const ratio = toPct / lead;
  return {
    ...page,
    textBoxes: page.textBoxes.map((box) => (ids.has(box.id) ? { ...box, fontSizePct: box.fontSizePct * ratio } : box)),
  };
}

/** The pages the guide set smaller by itself, and the ones still too full at the reading floor. */
export interface ShrinkResult {
  project: Project;
  /** Pages whose words were set smaller and now fit. */
  shrunk: string[];
  /** Pages still too full even at the reading floor (set to the floor; the parent sees a row). */
  stillOver: string[];
}

/**
 * After the pages are drawn they cannot move, so a page whose words run past
 * their space is fixed on the page: its words are set to the largest size that
 * fits, never below the reading floor (`readingFloorPct`). Pages that do not fit
 * even at the floor are set to it and named, so the parent sees what is left.
 * Null without a measure (a script, the server).
 */
export function shrinkOverflowingPages(project: Project, aspectOf?: (pageId: string) => number | undefined): ShrinkResult | null {
  if (!measure) return null;
  if (!aspectOf) {
    const known = aspects?.(project);
    if (!known) return null;
    aspectOf = (pageId) => known.get(pageId);
  }
  const design = project.design;
  const doc = docOf(project);
  if (!design || !doc) return { project, shrunk: [], stillOver: [] };
  const floor = readingFloorPct(design.bodyFit?.seedPct ?? design.defaultFontSizePct);
  const pages = { ...design.pages };
  const shrunk: string[] = [];
  const stillOver: string[] = [];
  for (const spread of doc.spreads) {
    const page = pages[spread.id];
    const aspect = aspectOf(spread.id);
    if (!page || !aspect || !spread.text.trim()) continue;
    const fits = (candidate: PageDesign) => wordBoxes(candidate).every((box) => !measure!(box, aspect));
    if (fits(page)) continue;
    const size = Math.max(...wordBoxes(page).map((box) => box.fontSizePct));
    if (!(size > floor + 1e-9)) continue;
    // Largest size that fits: small steps down from where it is, so the page stays as close to the book as it can.
    let chosen: PageDesign | null = null;
    for (let pct = size * 0.97; pct > floor; pct *= 0.97) {
      const candidate = withPageWordsSmaller(page, pct);
      if (fits(candidate)) {
        chosen = candidate;
        break;
      }
    }
    if (chosen) {
      pages[spread.id] = chosen;
      shrunk.push(spread.id);
    } else {
      const atFloor = withPageWordsSmaller(page, floor);
      pages[spread.id] = atFloor;
      if (fits(atFloor)) shrunk.push(spread.id);
      else stillOver.push(spread.id);
    }
  }
  if (shrunk.length === 0 && stillOver.length === 0) return { project, shrunk, stillOver };
  return { project: { ...project, design: { ...design, pages } }, shrunk, stillOver };
}
