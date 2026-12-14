/**
 * How much story text one page's text area holds, estimated before anything
 * is drawn or laid out (the page plan runs on the server, without a canvas or
 * the book's fonts). The editor measures for real afterwards and fits the
 * size book-wide (`fitBookBodyText`); this is what lets the plan avoid a page
 * that could never fit in the first place, and the book have enough pages for
 * its words in every language.
 *
 * The estimate wraps each paragraph of each language word by word into lines
 * as wide as the box, at the smallest size the book reads at, with the book
 * font's real average glyph width (`glyphWidths.ts`, read from the font files).
 * A language that has no translation yet is counted at its usual length
 * against the lead language (`textLengthFactor`).
 */
import type { BookConfig } from "../types";
import { textBandForLanguages } from "./textBand";
import { bookProductForConfig } from "../book";
import { computePageGuides, resolveFormatCapabilities } from "./format";
import { getBookLayout, type TextBand } from "./layouts";
import { defaultBodyFontSeedPt, recommendFontSize, type TypographyConfig } from "../config/typography";
import { resolveTextWidth, type LayoutsConfig } from "../config/layouts";
import type { BookSize } from "../config/options";
import type { ReadingModeId } from "../config/readingModes";
import { getBookLanguage } from "../config/bookLanguages";
import { leadLanguageOf, otherLanguagesOf } from "./bookLanguages";
import { GLYPH_WIDTH_EM } from "./glyphWidths";
import { READING_SHARE } from "./pageOverflow";

/** What the estimate reads from a book's config. */
export interface PageRoomConfig {
  productSku?: string;
  bookSize?: BookSize;
  layoutId?: string;
  compositionMode?: string;
  ageRangeId: string;
  readingModeId?: ReadingModeId | null;
  pageTarget?: { pages?: number } | null;
  contentLocale?: BookConfig["contentLocale"];
  languages?: BookConfig["languages"];
  textBand?: TextBand;
  textSizePt?: number;
}

export interface PageRoom {
  /** Characters a line of the story box holds, in the book font. */
  lineChars: number;
  /** Lines the story box holds. */
  lines: number;
  /**
   * The book's other languages, each as how long its text runs against the
   * lead's (1.22: a fifth longer). Empty for a book in one language.
   */
  others: number[];
}

/** The book font when the plan does not know it yet: every new book starts in it. */
const DEFAULT_BODY_FAMILY = "Itim";
/** A font the table does not know: about the widest children's book face. */
const UNKNOWN_GLYPH_EM = 0.5;
/** A little room for the measurement to be off (kerning, a wide word, a heavier font picked later). */
const SAFETY = 1.05;
/** Line height of the story preset. */
const LINE_HEIGHT = 1.25;
/** Padding of the story preset, as a share of the box's shorter side. */
const PADDING = 0.04;
/** Box width as a share of its slot when the admin set none. */
const FALLBACK_TEXT_WIDTH = 0.8;

/** The size the book's story text is set at for its age group (points). */
export function readingSizePt(config: Pick<PageRoomConfig, "ageRangeId" | "readingModeId" | "productSku" | "bookSize">, typography?: TypographyConfig | null): number {
  return defaultBodyFontSeedPt({
    ageRangeId: config.ageRangeId,
    readingModeId: config.readingModeId ?? null,
    trim: bookProductForConfig(config).trim,
    config: typography ?? null,
  });
}

/**
 * The smallest size this age group still reads well (points): the bottom of
 * its recommended range, or the size the book's fit already allows when that
 * is lower.
 */
export function smallestReadablePt(config: Pick<PageRoomConfig, "ageRangeId" | "readingModeId" | "productSku" | "bookSize">, typography?: TypographyConfig | null): number {
  const reading = readingSizePt(config, typography);
  const { minPt } = recommendFontSize({
    ageRangeId: config.ageRangeId,
    readingModeId: config.readingModeId ?? null,
    trim: bookProductForConfig(config).trim,
    config: typography ?? null,
  });
  return Math.round(Math.min(minPt, reading * READING_SHARE) * 2) / 2;
}

/** Average glyph width of a font family, in ems. */
export function glyphWidthEm(family?: string | null): number {
  return GLYPH_WIDTH_EM[family || DEFAULT_BODY_FAMILY] ?? UNKNOWN_GLYPH_EM;
}

/** How long each of the book's other languages runs against its lead. */
export function otherLanguageLengths(config: Pick<PageRoomConfig, "contentLocale" | "languages">): number[] {
  const lead = getBookLanguage(leadLanguageOf(config)).textLengthFactor || 1;
  return otherLanguagesOf(config).map((id) => (getBookLanguage(id).textLengthFactor || 1) / lead);
}

/**
 * The room in a story page's text box at the book's reading size: the size
 * the parent chose to fit the words (`config.textSizePt`), else the age
 * group's size, or at `opts.pt`. Null when the layout has no story slot.
 */
export function pageTextRoom(
  config: PageRoomConfig,
  opts?: {
    typography?: TypographyConfig | null;
    layouts?: LayoutsConfig | null;
    /** The book's story font, once it has one; the default book font before. */
    fontFamily?: string | null;
    /** Measure at this size (points) instead of the book's. */
    pt?: number;
  },
): PageRoom | null {
  const product = bookProductForConfig(config);
  const trim = product.trim;
  const caps = resolveFormatCapabilities(product, config.pageTarget?.pages ?? product.minPages);
  const { safe } = computePageGuides({ caps, spread: false, bindingSide: "left" });
  const layout = getBookLayout(config.layoutId);
  const plan = layout.plan({
    side: "right",
    safe,
    aspect: trim.widthIn / trim.heightIn,
    trim,
    isCover: false,
    mode: (config.compositionMode as "full-bleed" | "inset-art" | undefined) ?? layout.defaultMode,
    // A plan comes before the pictures, so the band is the one the languages ask for unless it is settled.
    textBand: config.textBand ?? textBandForLanguages(config),
  });
  const slot = plan.slots.find((s) => s.role === "text" && s.source === "spread-text");
  if (!slot) return null;
  const share = opts?.layouts ? resolveTextWidth(opts.layouts, layout.id) : FALLBACK_TEXT_WIDTH;
  const widthIn = slot.pageRect.w * trim.widthIn * share;
  const heightIn = slot.pageRect.h * trim.heightIn;
  const pad = PADDING * Math.min(widthIn, heightIn);
  const pt = opts?.pt ?? config.textSizePt ?? readingSizePt(config, opts?.typography);
  const widthPt = Math.max(0, (widthIn - pad * 2) * 72);
  const heightPt = Math.max(0, (heightIn - pad * 2) * 72);
  const lineChars = Math.max(1, Math.floor(widthPt / (pt * glyphWidthEm(opts?.fontFamily) * SAFETY)));
  // Half a line of room for ink above and below, as the fit keeps.
  const lines = Math.max(1, Math.floor(heightPt / (pt * LINE_HEIGHT) - 0.5));
  return { lineChars, lines, others: otherLanguageLengths(config) };
}

/** Lines one paragraph takes, wrapped word by word; `stretch` lengthens every word (a translation). */
function wrappedLines(paragraph: string, lineChars: number, stretch = 1): number {
  const words = paragraph.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 0;
  let lines = 0;
  let used = 0;
  for (const word of words) {
    const length = word.length * stretch;
    if (used > 0 && used + 1 + length <= lineChars) {
      used += 1 + length;
      continue;
    }
    // A new line; a word longer than a line breaks over as many as it needs.
    const span = Math.max(1, Math.ceil(length / lineChars));
    lines += span;
    used = length - (span - 1) * lineChars;
  }
  return lines;
}

function paragraphsOf(text: string): string[] {
  return text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/**
 * Lines a page's text takes in a box of `room`, in every language the book
 * has. `translations` are the other languages' words for the page when they
 * exist, in the order of `room.others`; a language without them is counted at
 * its usual length.
 */
export function pageTextLines(text: string, room: PageRoom, translations?: readonly (string | null | undefined)[]): number {
  const lead = paragraphsOf(text);
  let lines = 0;
  for (const paragraph of lead) lines += wrappedLines(paragraph, room.lineChars);
  room.others.forEach((stretch, i) => {
    const own = translations?.[i]?.trim();
    if (own) for (const paragraph of paragraphsOf(own)) lines += wrappedLines(paragraph, room.lineChars);
    else for (const paragraph of lead) lines += wrappedLines(paragraph, room.lineChars, stretch);
  });
  return lines;
}

/** The pages (0-based) whose text would not fit their box. */
export function crowdedPages(texts: readonly string[], room: PageRoom | null): number[] {
  if (!room) return [];
  return texts.flatMap((text, i) => (pageTextLines(text, room) > room.lines ? [i] : []));
}

/**
 * The story's paragraphs (the units a page plan cuts between) cut into
 * `pieces` pages, so that the fullest page is as empty as it can be. Each page
 * keeps whole paragraphs, in order. Null when there are fewer paragraphs than
 * pages.
 */
export function fitCut(paragraphs: readonly string[], pieces: number, room: PageRoom): string[] | null {
  const n = paragraphs.length;
  if (pieces < 1 || n < pieces) return null;
  const cost = paragraphs.map((p) => pageTextLines(p, room));
  const prefix = [0];
  for (const c of cost) prefix.push(prefix[prefix.length - 1]! + c);
  const span = (a: number, b: number) => prefix[b]! - prefix[a]!;
  // worst[k][i]: the fullest page of the best cut of the first i paragraphs into k pages.
  const worst: number[][] = Array.from({ length: pieces + 1 }, () => new Array<number>(n + 1).fill(Infinity));
  const back: number[][] = Array.from({ length: pieces + 1 }, () => new Array<number>(n + 1).fill(0));
  worst[0]![0] = 0;
  for (let k = 1; k <= pieces; k++) {
    for (let i = k; i <= n - (pieces - k); i++) {
      for (let j = k - 1; j < i; j++) {
        const prev = worst[k - 1]![j]!;
        if (prev === Infinity) continue;
        const w = Math.max(prev, span(j, i));
        // Ties go to the cut whose last page holds less, which spreads the words more evenly.
        if (w < worst[k]![i]! || (w === worst[k]![i]! && span(j, i) < span(back[k]![i]!, i))) {
          worst[k]![i] = w;
          back[k]![i] = j;
        }
      }
    }
  }
  const cuts: string[] = [];
  let i = n;
  for (let k = pieces; k >= 1; k--) {
    const j = back[k]![i]!;
    cuts.unshift(paragraphs.slice(j, i).join("\n\n"));
    i = j;
  }
  return cuts;
}

/** The story's paragraphs: what a page plan cuts between. */
export function storyParagraphs(storyText: string): string[] {
  return storyText
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Lines on the fullest page of the best cut of `paragraphs` into `pieces` pages. */
export function fullestPage(paragraphs: readonly string[], pieces: number, room: PageRoom): number {
  const cut = fitCut(paragraphs, Math.min(pieces, paragraphs.length), room) ?? [];
  return cut.reduce((max, text) => Math.max(max, pageTextLines(text, room)), 0);
}

/**
 * The fewest pages that hold the story's words in their boxes, in every
 * language, when the pages are cut as evenly as the paragraphs allow. A
 * paragraph too long for a page on its own still takes one page: the editor's
 * fit makes the text smaller there. 0 when there is nothing to hold.
 */
export function pagesForWords(storyText: string, room: PageRoom | null): number {
  if (!room) return 0;
  const paragraphs = storyParagraphs(storyText);
  if (paragraphs.length === 0) return 0;
  // Filling each page with as many whole paragraphs as fit is the fewest pages
  // any cut in order can do it in.
  let pages = 0;
  let used = room.lines;
  for (const paragraph of paragraphs) {
    const lines = pageTextLines(paragraph, room);
    if (used + lines > room.lines) {
      pages++;
      used = lines;
    } else used += lines;
  }
  return pages;
}
