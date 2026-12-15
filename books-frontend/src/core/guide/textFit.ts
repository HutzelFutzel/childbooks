/**
 * Do the story's words fit the pages the book has? Deterministic, measured
 * with `pageRoom.ts` (the book font's real widths, every language counted).
 *
 * When they do not fit at the reading size, the parent decides, before the
 * pages are planned:
 *
 * - **smaller**: the largest size within what the age group reads well at
 *   which the words fit the pages the book has. When even the smallest such
 *   size needs more pages, it is offered with the pages it needs, which are
 *   still fewer than at the reading size.
 * - **pages**: the reading size stays, and the book gets the pages its words need.
 *
 * Nothing is decided for them: more pages cost more to draw, and smaller text
 * is harder to read. A book that has a drawn page is never asked; its pictures
 * are made for the pages it has.
 */
import type { TypographyConfig } from "../config/typography";
import type { LayoutsConfig } from "../config/layouts";
import { pagesForWords, pageTextRoom, readingSizePt, smallestReadablePt, type PageRoomConfig } from "../book/pageRoom";

export interface TextFitOptions {
  typography?: TypographyConfig | null;
  layouts?: LayoutsConfig | null;
  fontFamily?: string | null;
}

export interface TextFitCheck {
  /** The pages the book has from its words alone (what the plan aims at without a choice). */
  pages: number;
  /** The age group's size (points). */
  readingPt: number;
  /** Pages the words need at the reading size. */
  pagesAtReading: number;
  /** Whether the words fit `pages` at the reading size: nothing to ask. */
  fits: boolean;
  /**
   * The smaller-text answer: the largest readable size that holds the words
   * on `pages`, or the smallest readable size and the pages it still needs.
   * Null when a smaller readable size saves no page.
   */
  smaller: { pt: number; pages: number } | null;
}

/** Sizes are offered in half points: finer than anyone sees, and stable as words change a little. */
const STEP_PT = 0.5;

/**
 * @param pages the pages the book has from its words alone (`hardcoverCheck(...).pages`).
 */
export function textFitCheck(
  config: PageRoomConfig & { storyText: string },
  pages: number,
  opts?: TextFitOptions,
): TextFitCheck | null {
  if (!config.storyText.trim() || pages < 1) return null;
  const base = { ...config, textSizePt: undefined };
  const need = (pt: number) => pagesForWords(config.storyText, pageTextRoom(base, { ...opts, pt }));
  const readingPt = readingSizePt(config, opts?.typography);
  const pagesAtReading = need(readingPt);
  if (pagesAtReading === 0) return null;
  const fits = pagesAtReading <= pages;
  if (fits) return { pages, readingPt, pagesAtReading, fits, smaller: null };
  const lowest = smallestReadablePt(config, opts?.typography);
  let smaller: TextFitCheck["smaller"] = null;
  if (lowest < readingPt) {
    const atLowest = need(lowest);
    if (atLowest <= pages) {
      // The largest size that still fits: pages needed only grow as the size does.
      let lo = lowest;
      let hi = readingPt;
      while (hi - lo > STEP_PT) {
        const mid = Math.floor(((lo + hi) / 2) / STEP_PT) * STEP_PT;
        if (mid <= lo) break;
        if (need(mid) <= pages) lo = mid;
        else hi = mid;
      }
      smaller = { pt: lo, pages };
    } else if (atLowest < pagesAtReading) {
      smaller = { pt: lowest, pages: atLowest };
    }
  }
  return { pages, readingPt, pagesAtReading, fits, smaller };
}

/** The size the parent's answer sets the story text at; undefined for the reading size. */
export function textSizeFor(check: TextFitCheck | null, decision: "smaller" | "pages" | undefined): number | undefined {
  if (!check || check.fits || decision !== "smaller" || !check.smaller) return undefined;
  return check.smaller.pt;
}
