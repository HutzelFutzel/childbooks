/**
 * PDF assembly from rasterized pages.
 *
 * One module builds all three documents a finished book produces — the print
 * interior, the wraparound cover, and the digital edition — from the same
 * rasters. That's deliberate: they used to be assembled by separate code paths
 * with separate geometry, which is how the printed and digital editions came
 * to disagree about page size, cover treatment and page count.
 *
 * Pure, DOM-free and isomorphic (pdf-lib runs in the browser and on Node), so
 * the backend can assemble exactly what the browser would have.
 */
import {
  PDFDocument,
  clip,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import { PT_PER_IN } from "./geometry";

/** A rasterized page, ready to be placed. */
export interface RasterPage {
  /** Stable identity — a design page id, or `${spreadId}#left` for a leaf. */
  id: string;
  label: string;
  bytes: Uint8Array;
  mimeType: string;
  /** Physical size this raster represents, in inches. */
  widthIn: number;
  heightIn: number;
}

/**
 * Wrap assembled PDF bytes in a Blob.
 *
 * Via a detached ArrayBuffer rather than the Uint8Array directly: Node's and
 * the DOM's `Blob` disagree about which backing buffers they'll accept, and
 * this is the one form both take without a cast.
 */
export function pdfBlob(bytes: Uint8Array): Blob {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return new Blob([buffer as ArrayBuffer], { type: "application/pdf" });
}

async function embed(doc: PDFDocument, page: Pick<RasterPage, "bytes" | "mimeType">): Promise<PDFImage> {
  return page.mimeType.includes("png") ? doc.embedPng(page.bytes) : doc.embedJpg(page.bytes);
}

/** Place a raster so it exactly covers a freshly added page of its own size. */
async function addRasterPage(doc: PDFDocument, raster: RasterPage): Promise<void> {
  const image = await embed(doc, raster);
  const page = doc.addPage([raster.widthIn * PT_PER_IN, raster.heightIn * PT_PER_IN]);
  page.drawImage(image, {
    x: 0,
    y: 0,
    width: page.getWidth(),
    height: page.getHeight(),
  });
}

export interface InteriorOptions {
  /**
   * Total interior pages the finished PDF must contain.
   *
   * The order is priced, and the cover's spine is sized, from the page count
   * normalized to the binding's minimum and step — so the PDF has to actually
   * contain that many pages. Short of it, the printer is being handed a
   * different book from the one the customer paid for, with a spine cut for a
   * thickness it doesn't have.
   */
  padToPages?: number;
}

/**
 * The print interior: one bleed-sized page per leaf, in reading order, padded
 * with blanks to the ordered page count.
 *
 * Covers are NOT included — they ship as a separate wraparound file.
 */
export async function buildInteriorPdf(
  pages: Array<RasterPage | null>,
  opts: InteriorOptions = {},
): Promise<Uint8Array> {
  const template = pages.find((page): page is RasterPage => page !== null);
  if (!template) throw new Error("There are no interior pages to print.");
  const doc = await PDFDocument.create();
  const pageCount = Math.max(pages.length, opts.padToPages ?? 0);
  for (let index = 0; index < pageCount; index++) {
    const raster = pages[index] ?? null;
    if (raster) {
      await addRasterPage(doc, raster);
    } else {
      // Planned pagination fillers and trailing binding padding use the same
      // physical sheet as artwork pages. A printer rejects mixed page sizes.
      doc.addPage([
        template.widthIn * PT_PER_IN,
        template.heightIn * PT_PER_IN,
      ]);
    }
  }
  return doc.save();
}

/**
 * The digital edition: front cover, every content page, back cover — at trim
 * size, since nothing is cut off a screen.
 *
 * Spreads stay whole here rather than being split into leaves: on a screen a
 * double-page illustration is better seen as one wide page than as two halves
 * the reader has to mentally staple together.
 */
export async function buildEbookPdf(pages: RasterPage[]): Promise<Uint8Array> {
  if (pages.length === 0) throw new Error("There are no pages to include in the ebook.");
  const doc = await PDFDocument.create();
  for (const raster of pages) await addRasterPage(doc, raster);
  return doc.save();
}

/**
 * How much reflected artwork a flat flap keeps at each fold, in inches. About
 * the fold strip plus bleed of a jacket: enough that a fold landing a little
 * off still shows the cover's art, not a sliver of flap colour.
 */
export const DEFAULT_FLAP_FOLD_STRIP_IN = 0.3;

export interface CoverPanels {
  /** Front panel: trim plus its outer bleed. */
  front: RasterPage;
  /** Back panel, same size. Optional — a book may have no back-cover art. */
  back?: RasterPage;
  /**
   * The spine band, pre-rendered at the width the provider asked for. Optional:
   * a thin book has no printable spine, and a book with no title on it needs
   * no band of its own.
   */
  spine?: RasterPage;
}

export interface CoverOptions {
  /** Total wraparound size the provider returned, in inches (bleed included). */
  widthIn: number;
  heightIn: number;
  /** Panel width (trim + outer bleed), in inches. */
  panelWidthIn: number;
  /**
   * Dust-jacket flap allowance outside each panel, in inches (0 or absent for
   * every cover that isn't a jacket).
   *
   * With a {@link flapColor} each flap is that flat colour, plus a narrow strip
   * of its panel's artwork reflected at the fold (so a fold that lands a little
   * off still shows art, not a white sliver). Without one, each flap carries its
   * panel's artwork mirrored over the whole width; a missing back panel leaves
   * its flap the fill.
   */
  flapWidthIn?: number;
  /** Flat colour for the flaps, 0..1 per channel. See {@link flapWidthIn}. */
  flapColor?: { r: number; g: number; b: number };
  /** Width of the reflected artwork strip kept at each fold when a flap is flat. */
  flapFoldStripIn?: number;
  /** Fallback fill behind everything, as an RGB triple in 0..1. */
  background?: { r: number; g: number; b: number };
}

/**
 * The wraparound cover: `[back][spine][front]` on one page sized to the
 * provider's own cover dimensions — `[flap][back][spine][front][flap]` for a
 * dust jacket.
 *
 * Panels are pinned to the OUTER edges (inside the flaps, when there are any)
 * and the spine is centred in whatever is left, so the seams land where the
 * provider expects them however the spine width came out for this page count
 * and binding.
 */
export async function buildCoverPdf(
  panels: CoverPanels,
  opts: CoverOptions,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const width = opts.widthIn * PT_PER_IN;
  const height = opts.heightIn * PT_PER_IN;
  const page = doc.addPage([width, height]);
  const panelWidth = opts.panelWidthIn * PT_PER_IN;
  const flapWidth = Math.max(0, opts.flapWidthIn ?? 0) * PT_PER_IN;

  const bg = opts.background;
  if (bg) {
    page.drawRectangle({ x: 0, y: 0, width, height, color: rgb(bg.r, bg.g, bg.b) });
  }

  const backX = flapWidth;
  const frontX = width - flapWidth - panelWidth;
  const spineX = backX + panelWidth;
  const spineWidth = Math.max(0, frontX - spineX);

  // A flat flap: the colour across the whole allowance, then only a narrow
  // strip of reflected artwork at the fold. Otherwise the artwork is reflected
  // across the full flap width.
  const flat = flapWidth > 0 && opts.flapColor !== undefined;
  const reflected = flat
    ? Math.min(flapWidth, Math.max(0, opts.flapFoldStripIn ?? DEFAULT_FLAP_FOLD_STRIP_IN) * PT_PER_IN)
    : flapWidth;
  if (flat && opts.flapColor) {
    const { r, g, b } = opts.flapColor;
    const color = rgb(r, g, b);
    page.drawRectangle({ x: 0, y: 0, width: flapWidth, height, color });
    page.drawRectangle({ x: width - flapWidth, y: 0, width: flapWidth, height, color });
  }

  if (panels.spine && spineWidth > 0) {
    const image = await embed(doc, panels.spine);
    page.drawImage(image, { x: spineX, y: 0, width: spineWidth, height });
  }
  if (panels.back) {
    const image = await embed(doc, panels.back);
    page.drawImage(image, { x: backX, y: 0, width: panelWidth, height });
    if (reflected > 0) {
      // The back flap sits to the left of its fold; its reflected strip is the
      // part of the flap touching the fold.
      mirrorOntoFlap(page, image, { foldX: backX, flapX: backX - reflected, flapWidth: reflected, panelWidth, height });
    }
  }
  const front = await embed(doc, panels.front);
  page.drawImage(front, { x: frontX, y: 0, width: panelWidth, height });
  if (reflected > 0) {
    mirrorOntoFlap(page, front, { foldX: frontX + panelWidth, flapX: frontX + panelWidth, flapWidth: reflected, panelWidth, height });
  }

  return doc.save();
}

/**
 * Carry a panel's artwork over the fold onto its jacket flap: the panel
 * reflected about the fold line, clipped to the flap. A reflection is the one
 * extension that meets the panel without a seam at the fold, whatever the art.
 */
function mirrorOntoFlap(
  page: PDFPage,
  image: PDFImage,
  at: { foldX: number; flapX: number; flapWidth: number; panelWidth: number; height: number },
): void {
  const awayFromPanel = at.flapX >= at.foldX;
  page.pushOperators(
    pushGraphicsState(),
    rectangle(at.flapX, 0, at.flapWidth, at.height),
    clip(),
    endPath(),
  );
  // A negative width flips the image about its x; placed at the fold ± one
  // panel width, the panel's fold-side edge lands on the fold.
  page.drawImage(image, {
    x: awayFromPanel ? at.foldX + at.panelWidth : at.foldX,
    y: 0,
    width: -at.panelWidth,
    height: at.height,
  });
  page.pushOperators(popGraphicsState());
}
