/**
 * How much story text one page's text area holds, estimated before anything
 * is drawn or laid out (the page plan runs on the server, without a canvas or
 * the book's fonts). The editor measures for real afterwards and fits the
 * size book-wide (`fitBookBodyText`); this is what lets the plan avoid a page
 * that could never fit in the first place: three paragraphs in a narrow
 * column, in two languages.
 *
 * The estimate is a line count: each paragraph of each language starts a new
 * line, and a line holds about as many characters as the box is wide in
 * average glyphs. It is deliberately a little cautious, since a page that
 * holds a few words fewer costs nothing and one that overflows costs a page.
 */
import type { BookConfig } from "../types";
import { textBandForLanguages } from "./textBand";
import { bookProductForConfig } from "../book";
import { computePageGuides, resolveFormatCapabilities } from "./format";
import { getBookLayout, type TextBand } from "./layouts";
import { defaultBodyFontSeedPt, type TypographyConfig } from "../config/typography";
import { resolveTextWidth, type LayoutsConfig } from "../config/layouts";
import type { BookSize } from "../config/options";
import type { ReadingModeId } from "../config/readingModes";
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
}

export interface PageRoom {
  /** Characters a line of the story box holds. */
  lineChars: number;
  /** Lines the story box holds. */
  lines: number;
}

/** Average glyph width of a children's book face, in ems. */
const GLYPH_EM = 0.52;
/** Share of a line that words fill once they wrap at word boundaries. */
const WRAP_FILL = 0.86;
/** Line height of the story preset. */
const LINE_HEIGHT = 1.25;
/** Padding of the story preset, as a share of the box's shorter side. */
const PADDING = 0.04;
/** Box width as a share of its slot when the admin set none. */
const FALLBACK_TEXT_WIDTH = 0.8;
/** Translations run a little longer than the lead (Turkish, German, French…). */
const OTHER_LANGUAGE_LENGTH = 1.12;

/**
 * The room in a story page's text box at the smallest size the book reads at
 * (the age group's size, shrunk at most to the reading share). Null when the
 * layout has no story slot.
 */
export function pageTextRoom(
  config: PageRoomConfig,
  opts?: { typography?: TypographyConfig | null; layouts?: LayoutsConfig | null },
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
  const pt =
    defaultBodyFontSeedPt({
      ageRangeId: config.ageRangeId,
      readingModeId: config.readingModeId ?? null,
      trim,
      config: opts?.typography ?? null,
    }) * READING_SHARE;
  const widthPt = Math.max(0, (widthIn - pad * 2) * 72);
  const heightPt = Math.max(0, (heightIn - pad * 2) * 72);
  const lineChars = Math.max(1, Math.floor((widthPt / (pt * GLYPH_EM)) * WRAP_FILL));
  // Half a line of room for ink above and below, as the fit keeps.
  const lines = Math.max(1, Math.floor(heightPt / (pt * LINE_HEIGHT) - 0.5));
  return { lineChars, lines };
}

/** Lines a page's lead text takes in a box of `room`, with each of `languages` beside it. */
export function pageTextLines(text: string, languages: number, room: PageRoom): number {
  const paragraphs = text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const per = (length: number) => Math.max(1, Math.ceil(length / room.lineChars));
  let lines = 0;
  for (const paragraph of paragraphs) {
    lines += per(paragraph.length);
    for (let i = 1; i < languages; i++) lines += per(paragraph.length * OTHER_LANGUAGE_LENGTH);
  }
  return lines;
}

/** The pages (0-based) whose text would not fit their box. */
export function crowdedPages(texts: readonly string[], languages: number, room: PageRoom | null): number[] {
  if (!room) return [];
  return texts.flatMap((text, i) => (pageTextLines(text, languages, room) > room.lines ? [i] : []));
}
