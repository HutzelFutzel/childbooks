/**
 * A wraparound cover: back, spine and front painted as ONE picture.
 *
 * How the printed cover is laid out (`buildCoverPlan`, `CompositedPage`):
 * each cover's picture is framed against its trim plus the product's bleed on
 * the OUTER sides only, with the crop biased to the top
 * (`defaultIllustrationFocus`). The inner edge of each frame is the trim edge,
 * so the back's frame and the front's frame are exactly a spine band apart,
 * whatever the binding's wrap: the wrap only adds fill on the outer edges.
 *
 * Unfolded, in inches, from the back frame's left edge:
 *
 *   [ back frame: trim + bleed ][ spine band ][ front frame: trim + bleed ]
 *
 * The wraparound is painted as ONE picture on a canvas that holds that whole
 * strip of paper, and cut afterwards into the front's picture, the spine band
 * and the back's picture (each cover in the shape every cover is drawn in).
 * That is the only way the scene really runs on: image models redraw the
 * pixels they are asked to keep, so a back painted around a finished front
 * never quite meets it. Two ways in:
 *
 * - the front is drawn with its back (`IllustrationRunOptions.wrapCanvas`):
 *   the whole cover is painted at once, the front kept and checked as any
 *   front is, and the back and spine carried along for the back to take
 *   (`IllustrationImage.wrapBack`, `adoptWrapBack`);
 * - the back is redrawn on its own: it is painted around the front's own
 *   pixels pasted where the front sits (`renderCoverContinuation`), the best
 *   that can be done without changing the front.
 *
 * The band's width depends on the page count and binding, which can change
 * after the cover is drawn (the binding is chosen at checkout). The spine is
 * then stretched to the band it gets: its two edges still meet the back and
 * the front where they were painted to, so only the middle of a narrow band is
 * squeezed or widened.
 *
 * Everything here is plain maths, shared by the server that paints and cuts
 * and the checks that hold it to this file's promises.
 */

import { spineWidthIn } from "../book/format";
import { BOOK_PRODUCTS } from "../fulfillment";
import type { BookProduct } from "../fulfillment/types";
import { coverPlacement } from "../imageGeometry";
import { printedPageCount } from "./pageCountPlan";
import { COVER_BACK_ID, type CoverWrapRecord, type Project } from "../types";
import { allVersions } from "../versioning";

/**
 * Pages a book may still gain after its cover is painted (a page added, a
 * spread split), so its spine is painted for a little more than today.
 */
export const SPINE_PAGE_HEADROOM = 4;

/**
 * How wide a spine to paint into a wraparound: the widest this book can print
 * with. Its page count is known when the cover is drawn, but the binding is
 * chosen at checkout, and a hardcover's spine is about twice a softcover's.
 * A painted spine squeezed into a narrower band still meets the back and the
 * front where it should and looks the same; stretched into a wider one it
 * prints soft. So it is painted for the widest format of this book's size
 * that can take its pages (plus {@link SPINE_PAGE_HEADROOM}), and print only
 * ever narrows it.
 *
 * A book whose own format has no spine (stapled, coiled) is painted with its
 * covers meeting at a fold: a painted band would be cut out of its scene.
 */
export function paintedSpineIn(
  product: Pick<BookProduct, "trim" | "binding" | "minPages">,
  storyPages: number,
  products: readonly BookProduct[] = BOOK_PRODUCTS,
): number {
  const pages = Math.max(product.minPages, Math.floor(storyPages) || 0);
  if (spineWidthIn(product.binding, pages) <= 0) return 0;
  let widest = 0;
  for (const other of products) {
    if (other.trim.widthIn !== product.trim.widthIn || other.trim.heightIn !== product.trim.heightIn) continue;
    if (pages > other.maxPages) continue;
    const limits = { min: other.minPages, max: other.maxPages, step: other.pageStep };
    const printed = Math.min(other.maxPages, printedPageCount(pages + SPINE_PAGE_HEADROOM, limits));
    widest = Math.max(widest, spineWidthIn(other.binding, printed));
  }
  return Math.max(widest, spineWidthIn(product.binding, pages));
}

/** A rectangle in pixels of the picture it is drawn on. */
export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A rectangle in fractions (0..1) of whatever it is measured against. */
export interface WrapRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where a cover picture sits once framed for print, in inches. */
export interface CoverWrapLayout {
  trimWidthIn: number;
  trimHeightIn: number;
  /** The outer bleed each cover's frame takes (the product's bleed). */
  bleedIn: number;
  /** The spine band painted between the two frames. */
  bandIn: number;
  /** Width / height of a cover's own picture (both covers are drawn alike). */
  imageAspect: number;
  /** The frame each cover picture is fitted to. */
  frameWidthIn: number;
  frameHeightIn: number;
  /**
   * The cover picture as placed in its frame, relative to the frame's
   * top-left corner. `x` is zero or negative: a picture wider than its frame
   * loses the same amount on either side.
   */
  picture: { x: number; y: number; width: number; height: number };
  /** Where the front frame starts, from the back frame's left edge. */
  frontFrameXIn: number;
}

/** What to paint and how to cut it, on a canvas of a given shape. */
export interface CoverWrapPlan {
  layout: CoverWrapLayout;
  /** The canvas, in inches; its shape is the one the image model was asked for. */
  canvas: { widthIn: number; heightIn: number };
  /** The back cover's picture on the canvas (cut out after painting). */
  back: WrapRect;
  /** The spine band on the canvas, as tall as a cover's frame. */
  spine: WrapRect;
  /** The front's printed part on the canvas: where its pixels are pasted when the back is painted around it. */
  front: WrapRect;
  /** The part of the front's own picture that is. */
  frontSource: WrapRect;
  /** The front's whole picture on the canvas, cut out when it is painted as one with the back. */
  frontPicture: WrapRect;
}

/**
 * How much taller than a cover's picture a canvas may be. A canvas narrower
 * than the wrap is made taller to hold all of it; past this, too much of what
 * is painted is thrown away (and the covers come out too small to print well).
 */
export const MAX_CANVAS_STRETCH = 1.2;

/** The layout of a book's two covers and the band between them. */
export function coverWrapLayout(input: {
  trimWidthIn: number;
  trimHeightIn: number;
  bleedIn: number;
  bandIn: number;
  imageAspect?: number;
}): CoverWrapLayout {
  const trimWidthIn = positive(input.trimWidthIn, "trim width");
  const trimHeightIn = positive(input.trimHeightIn, "trim height");
  const bleedIn = Math.max(0, finite(input.bleedIn));
  const bandIn = Math.max(0, finite(input.bandIn));
  const imageAspect = positive(input.imageAspect ?? trimWidthIn / trimHeightIn, "picture shape");
  const frameWidthIn = trimWidthIn + bleedIn;
  const frameHeightIn = trimHeightIn + bleedIn * 2;
  // The same placement the print and the editor use, in inches: the picture's
  // own pixel size only sets its shape.
  const placed = coverPlacement(imageAspect * 1000, 1000, frameWidthIn, frameHeightIn, 1, { x: 0.5, y: 0 });
  return {
    trimWidthIn,
    trimHeightIn,
    bleedIn,
    bandIn,
    imageAspect,
    frameWidthIn,
    frameHeightIn,
    picture: { x: placed.x, y: placed.y, width: placed.width, height: placed.height },
    frontFrameXIn: frameWidthIn + bandIn,
  };
}

/**
 * The shape of canvas that holds the whole wrap: the back's picture, the band
 * and all of the front. Ask the image model for the nearest shape it offers.
 */
export function coverWrapAspect(layout: CoverWrapLayout): number {
  const { left, fullRight } = extents(layout);
  return (fullRight - left) / layout.picture.height;
}

/**
 * Plan a canvas of `canvasAspect` (width / height) that holds the whole wrap:
 * the back's picture, the band and the front's picture, top-aligned. A canvas
 * wider than the wrap runs on past the front's outer edge; a narrower one runs
 * on below the covers. Either way that part is painted and thrown away.
 *
 * Null when the shape is so much narrower than the wrap that the covers would
 * take less than 1 / {@link MAX_CANVAS_STRETCH} of its height: that model
 * can't paint a wraparound for this book.
 */
export function planCoverWrap(layout: CoverWrapLayout, canvasAspect: number): CoverWrapPlan | null {
  if (!Number.isFinite(canvasAspect) || canvasAspect <= 0) return null;
  const { left, frontVisible, fullRight } = extents(layout);
  const pic = layout.picture;
  const widthIn = Math.max(fullRight - left, canvasAspect * pic.height);
  const heightIn = widthIn / canvasAspect;
  if (heightIn > pic.height * MAX_CANVAS_STRETCH + 1e-9) return null;
  const rect = (x0: number, x1: number, y0: number, y1: number): WrapRect => ({
    x: (x0 - left) / widthIn,
    y: y0 / heightIn,
    w: (x1 - x0) / widthIn,
    h: (y1 - y0) / heightIn,
  });
  // The front's picture as placed, on the canvas: its frame starts after the band.
  const frontPicX = layout.frontFrameXIn + pic.x;
  return {
    layout,
    canvas: { widthIn, heightIn },
    back: rect(pic.x, pic.x + pic.width, pic.y, pic.y + pic.height),
    spine: rect(layout.frameWidthIn, layout.frontFrameXIn, 0, layout.frameHeightIn),
    front: rect(frontVisible, fullRight, pic.y, pic.y + pic.height),
    frontSource: {
      x: (frontVisible - frontPicX) / pic.width,
      y: 0,
      w: (fullRight - frontVisible) / pic.width,
      h: 1,
    },
    frontPicture: rect(frontPicX, frontPicX + pic.width, pic.y, pic.y + pic.height),
  };
}

/**
 * Where the band sits on the canvas, as whole percentages from its left edge,
 * for the painter's instructions.
 */
export function wrapPromptMarks(plan: CoverWrapPlan): { backEnd: number; frontStart: number } {
  return {
    backEnd: Math.round(plan.spine.x * 100),
    frontStart: Math.round((plan.spine.x + plan.spine.w) * 100),
  };
}

/**
 * Where the front's words go on the canvas, as whole percentages of its width:
 * the front picture's middle line, and the stretch every letter must stay in
 * when `marginShare` of the front's width is kept free on either side. Image
 * models center a title on the canvas they see unless told otherwise; on a
 * wraparound that pulls the words toward the spine.
 */
export function wrapLetteringMarks(
  plan: CoverWrapPlan,
  marginShare: number,
): { center: number; from: number; to: number } {
  const fp = plan.frontPicture;
  const margin = Math.min(0.4, Math.max(0, marginShare));
  return {
    center: Math.round((fp.x + fp.w / 2) * 100),
    from: Math.ceil((fp.x + fp.w * margin) * 100),
    to: Math.floor((fp.x + fp.w * (1 - margin)) * 100),
  };
}

function extents(layout: CoverWrapLayout): { left: number; frontVisible: number; fullRight: number } {
  const pic = layout.picture;
  const left = pic.x;
  const frontVisible = layout.frontFrameXIn;
  // The front's whole picture, which runs past its frame as far as the back's does.
  const fullRight = layout.frontFrameXIn + pic.x + pic.width;
  return { left, frontVisible, fullRight };
}

function finite(n: number): number {
  return Number.isFinite(n) ? n : 0;
}

function positive(n: number, what: string): number {
  if (!Number.isFinite(n) || n <= 0) throw new Error(`A wraparound cover needs a ${what}.`);
  return n;
}


/**
 * The wraparound the printed cover can use: the back cover's picture was
 * painted as one with exactly this front. Null when either cover has been
 * redrawn on its own since, so the two no longer meet: the spine is then
 * painted from their edges as for any cover.
 */
export function printableCoverWrap(
  project: Pick<Project, "illustrations">,
  frontBlobId: string | undefined,
  backBlobId: string | undefined,
): CoverWrapRecord | null {
  if (!frontBlobId || !backBlobId) return null;
  const tree = project.illustrations?.[COVER_BACK_ID];
  if (!tree) return null;
  const back = allVersions(tree).find((n) => n.content.blobId === backBlobId)?.content;
  const wrap = back?.wrap;
  return wrap && wrap.frontBlobId === frontBlobId && wrap.spineBlobId ? wrap : null;
}

/**
 * The back cover of a wraparound painted WITH a spine, for an order that has
 * none (stapled or coiled, chosen at checkout): there back and front print
 * edge to edge, and the painted band between them would simply be left out,
 * so anything crossing the fold would jump by the band's width.
 *
 * The front is never moved: its words and composition stay where they were
 * painted. The back is rebuilt to meet it instead. Its picture slides outward
 * by the band's width (its outer sliver is cut off, where the painter was told
 * to keep detail away), and the painted spine fills the band's width on its
 * inner side, so the back's printed edge shows exactly what was painted beside
 * the front's edge. The picture keeps its size and shape, so it still fills its
 * frame and bleed: nothing is scaled.
 *
 * In pixels of the back's own picture (`width`×`height`): draw the back at
 * `back`, then the spine at `spine`, then carry the spine's last column over
 * `beyond` (past the printed edge, cut off in print).
 */
export function foldBackPlan(input: {
  trimWidthIn: number;
  trimHeightIn: number;
  bleedIn: number;
  bandIn: number;
  width: number;
  height: number;
}): { back: PixelRect; spine: PixelRect; beyond: PixelRect; edgeX: number } | null {
  if (!(input.bandIn > 0) || !(input.width > 0) || !(input.height > 0)) return null;
  const layout = coverWrapLayout({
    trimWidthIn: input.trimWidthIn,
    trimHeightIn: input.trimHeightIn,
    bleedIn: input.bleedIn,
    bandIn: input.bandIn,
    imageAspect: input.width / input.height,
  });
  const pic = layout.picture;
  const ppi = input.width / pic.width;
  const band = input.bandIn * ppi;
  // How far the picture runs past its frame's inner (trim) edge.
  const over = Math.max(0, -pic.x) * ppi;
  const edgeX = input.width - over;
  const top = -pic.y * ppi;
  const spineH = layout.frameHeightIn * ppi;
  return {
    back: { x: -band, y: 0, w: input.width, h: input.height },
    spine: { x: edgeX - band, y: top, w: band, h: spineH },
    beyond: { x: edgeX, y: top, w: over, h: spineH },
    edgeX,
  };
}

/**
 * Where the painted spine goes in the printed band, which is as tall as the
 * whole cover: the painting is as tall as a cover's frame, so it sits
 * `extensionIn - bleedIn` from the top, and the rows above and below it carry
 * its first and last row on (they fold over the board's edge).
 */
export function wrapSpineRows(input: {
  coverHeightIn: number;
  trimHeightIn: number;
  bleedIn: number;
}): { topIn: number; heightIn: number } {
  const extension = Math.max(0, (input.coverHeightIn - input.trimHeightIn) / 2);
  const bleed = Math.min(extension, Math.max(0, input.bleedIn));
  return { topIn: extension - bleed, heightIn: input.trimHeightIn + bleed * 2 };
}
