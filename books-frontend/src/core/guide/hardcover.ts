/**
 * Can this story be a hardcover? Deterministic, and never asked as a question.
 *
 * Reads the current draft, the reading age's words per page, and the minimum
 * page count and page step of the hardcover and softcover products for the
 * book's current shape. The numbers in every sentence come from those
 * products — never a fixed 24.
 *
 * - **natural**: the story already reaches a hardcover, or this shape has none.
 * - **short**: it is under the hardcover minimum. The shorter book stands until
 *   the reader chooses, and the guide asks: spread it over the minimum, or keep
 *   it as a softcover. The stretch is never done unasked, because more pages
 *   cost more to draw.
 * - **spread**: the reader agreed, and the story has the moments for it, so
 *   each gets more room without a page dropping under about half the words this
 *   age expects.
 * - **thin**: the reader agreed to spread a story that has no room for it.
 */
import { BOOK_PRODUCTS, type BookProduct } from "../fulfillment";
import { bookProductForConfig } from "../book";
import type { AudienceDensity } from "../config/audienceCatalog";
import { wordCount } from "../story/brief";
import { restoreModelLineBreaks } from "../story/lineBreaks";
import type { BookConfig, HardcoverDecision } from "../types";

const HARD_BINDINGS = new Set(["casewrap", "linen-wrap"]);

/** Round a page count up to one the product sells. */
export function roundPages(product: Pick<BookProduct, "minPages" | "pageStep" | "maxPages">, pages: number): number {
  const step = Math.max(1, product.pageStep || 1);
  const min = Math.max(1, product.minPages || 1);
  const want = Math.max(min, Math.ceil(pages));
  const rounded = min + Math.ceil((want - min) / step) * step;
  return product.maxPages > 0 ? Math.min(rounded, product.maxPages) : rounded;
}

/** The hardcover and softcover products at the book's current trim. */
export function shapeProducts(config: Pick<BookConfig, "productSku" | "bookSize">): {
  hardcover: BookProduct | null;
  softcover: BookProduct | null;
} {
  const current = bookProductForConfig(config);
  const sameTrim = BOOK_PRODUCTS.filter(
    (p) => p.trim.widthIn === current.trim.widthIn && p.trim.heightIn === current.trim.heightIn,
  );
  const lowest = (list: BookProduct[]) =>
    list.sort((a, b) => a.minPages - b.minPages)[0] ?? null;
  return {
    hardcover: lowest(sameTrim.filter((p) => HARD_BINDINGS.has(p.binding))),
    softcover: lowest(sameTrim.filter((p) => !HARD_BINDINGS.has(p.binding))),
  };
}

/** The softcovers in the order a short picture book reads best as: a paperback, then stapled, then coiled. */
const SOFTCOVER_PREFERENCE = ["perfect-bound", "saddle-stitch", "coil-bound"];

/**
 * The format a reader's cover choice puts the book in, or null when the book
 * is already that kind of cover. The guide's hardcover question decides the
 * pages; this carries the answer to the format too, so checkout opens on the
 * cover the reader picked and the cover's spine is painted for it. A
 * softcover is the first of {@link SOFTCOVER_PREFERENCE} at this size that
 * takes `pages` without blank pages to reach its minimum; a hardcover is this
 * size's hardcover. Still only a starting point: the format can be changed at
 * checkout.
 */
export function coverFormatFor(
  config: Pick<BookConfig, "productSku" | "bookSize">,
  cover: "hardcover" | "softcover",
  pages: number,
): BookProduct | null {
  const current = bookProductForConfig(config);
  const isHard = HARD_BINDINGS.has(current.binding);
  if ((cover === "hardcover") === isHard) return null;
  const sameTrim = BOOK_PRODUCTS.filter(
    (p) => p.trim.widthIn === current.trim.widthIn && p.trim.heightIn === current.trim.heightIn,
  );
  if (cover === "hardcover") return shapeProducts(config).hardcover;
  const soft = SOFTCOVER_PREFERENCE.flatMap((binding) => sameTrim.filter((p) => p.binding === binding));
  return (
    soft.find((p) => pages >= p.minPages && pages <= p.maxPages) ??
    soft.find((p) => pages <= p.maxPages) ??
    null
  );
}

/** The separate moments in a draft: its paragraphs. */
export function storyMoments(text: string): number {
  return restoreModelLineBreaks(text)
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter((block) => wordCount(block) > 0).length;
}

export type HardcoverCase = "natural" | "spread" | "short" | "thin";

export interface HardcoverCheck {
  case: HardcoverCase;
  /** Pages the plan should aim at, already rounded to a count a product sells. */
  pages: number;
  /** Pages the story wants on its own. */
  naturalPages: number;
  wordsPerPage: number;
  /** Hardcover minimum at this shape; absent when this shape has no hardcover. */
  hardcoverMin?: number;
  /** The shorter book, rounded for the softcover; absent when no softcover exists. */
  softcoverPages?: number;
  /** Whether a product at this shape can print `pages`. */
  printable: boolean;
}

/**
 * @param decision the reader's answer to the short-story line, if any:
 *   `thin` agrees to spread anyway; `keep` (or nothing) keeps the shorter book.
 */
export function hardcoverCheck(
  config: Pick<BookConfig, "storyText" | "productSku" | "bookSize">,
  density: Pick<AudienceDensity, "targetWordsPerPage">,
  decision?: HardcoverDecision,
  /**
   * Pages the words need to fit their text boxes, in every language the book
   * has (`pagesForWords`). A book in two languages carries both on each page,
   * so it can need more pages than its words per page alone say: the story
   * then wants that many, and nothing is asked about a shorter book that could
   * not hold its words.
   */
  wordsNeedPages = 0,
): HardcoverCheck {
  const words = wordCount(config.storyText);
  const wpp = Math.max(1, density.targetWordsPerPage || 1);
  const moments = Math.max(1, storyMoments(config.storyText));
  const naturalPages = Math.max(1, Math.ceil(words / wpp), Math.ceil(wordsNeedPages));
  const { hardcover, softcover } = shapeProducts(config);
  const soft = softcover ? roundPages(softcover, naturalPages) : undefined;

  if (!hardcover) {
    const pages = soft ?? naturalPages;
    return { case: "natural", pages, naturalPages, wordsPerPage: wpp, softcoverPages: soft, printable: soft !== undefined };
  }
  const hardMin = roundPages(hardcover, hardcover.minPages);
  if (naturalPages >= hardMin) {
    const pages = roundPages(hardcover, naturalPages);
    return { case: "natural", pages, naturalPages, wordsPerPage: wpp, hardcoverMin: hardMin, softcoverPages: soft, printable: true };
  }
  // A moment may carry onto a second page (a repetition this age enjoys); a new
  // event never counts as room.
  const sensible = words / hardMin >= wpp / 2 && moments * 2 >= hardMin;
  // More pages cost more to draw, so the reader always decides: until they have, the shorter book
  // stands and the question is asked ("short"). Agreeing to spread is a plain stretch when the
  // story has the moments for it, a thin one when it does not.
  if (decision === "spread" || (decision === "thin" && sensible)) {
    return { case: "spread", pages: hardMin, naturalPages, wordsPerPage: wpp, hardcoverMin: hardMin, softcoverPages: soft, printable: true };
  }
  if (decision === "thin") {
    return { case: "thin", pages: hardMin, naturalPages, wordsPerPage: wpp, hardcoverMin: hardMin, softcoverPages: soft, printable: true };
  }
  return {
    case: "short",
    pages: soft ?? naturalPages,
    naturalPages,
    wordsPerPage: wpp,
    hardcoverMin: hardMin,
    softcoverPages: soft,
    printable: soft !== undefined,
  };
}

/** The page target handed to the page plan for this check. */
/**
 * Words per page an age group had before its target moved, by age group id.
 * A book planned then keeps its pages: the plan it was made from is still read
 * at the old density, so the new one does not quietly change its page count,
 * plan it again or ask the hardcover question anew. Books planned later, and
 * books without a plan, use the age group's density as it is now.
 */
const WORDS_PER_PAGE_BEFORE: Readonly<Record<string, readonly number[]>> = {
  "2y": [22],
  "3y": [28],
};

/** The density to read a book at: its age group's, or the one its existing plan was made at (above). */
export function plannedDensity(
  config: Pick<BookConfig, "ageRangeId" | "pageTarget">,
  hasPlan: boolean,
  density: Pick<AudienceDensity, "targetWordsPerPage">,
): Pick<AudienceDensity, "targetWordsPerPage"> {
  const stamped = config.pageTarget?.wordsPerPage;
  if (!hasPlan || !stamped || stamped === density.targetWordsPerPage) return density;
  return WORDS_PER_PAGE_BEFORE[config.ageRangeId]?.includes(stamped) ? { targetWordsPerPage: stamped } : density;
}

export function pageTargetFor(check: HardcoverCheck): NonNullable<BookConfig["pageTarget"]> {
  return {
    pages: check.pages,
    wordsPerPage: check.wordsPerPage,
    case: check.case === "spread" ? "spread" : check.case === "thin" ? "thin" : "natural",
  };
}
