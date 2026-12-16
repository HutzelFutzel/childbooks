/**
 * Book **print-format** rules and pure resolvers.
 *
 * This is the offline source of truth for the geometry a book's binding + trim
 * imply — spine width, gutter (inside-margin) growth, safe margins, and which
 * physical elements exist (spine vs. no spine, etc.). Every rule here is
 * transcribed from Lulu's Book Creation Guide so the editor, the prompts and the
 * PDF export can all reason about a page the same way, without a network call.
 *
 * Authority note: for the *final* wraparound cover size, Lulu's cover-dimensions
 * API is authoritative (see `FulfillmentProvider.getCoverDimensionsMm`). The
 * numbers here are a faithful offline approximation used to preview and guide the
 * design before that round-trip — never the print truth on their own.
 *
 * Kept pure (no I/O, no React) so it can be unit-tested and reused everywhere.
 */
import type { NormRect } from "../design";
import type { Binding, BookProduct } from "../fulfillment/types";

// ---- Universal Lulu constants ---------------------------------------------

/** Safety margin inside the trim edge — keep text / important art within it. */
export const SAFETY_MARGIN_IN = 0.5;
/**
 * Safety margin for COVER art on case-bound hardcovers.
 *
 * A casewrap cover is printed on a wrap that folds around the board and the
 * board's edge is rounded and slightly out of true, so Lulu asks for more room
 * than on a paperback. Interior pages keep {@link SAFETY_MARGIN_IN}: the
 * wrap only exists on the cover.
 */
export const CASEWRAP_COVER_SAFETY_MARGIN_IN = 0.75;
/**
 * How far a hardcover cover's artwork extends past the trim on its outer edges:
 * the 0.75" wrap plus the board's 0.125" overhang.
 *
 * Used only where the provider's real dimensions aren't to hand yet (laying out
 * generated cover lettering). At render time the extension is derived from
 * Lulu's cover-dimensions response — see `coverExtensionFromHeight` in
 * `core/print/geometry` — and this is the figure it is checked against.
 */
export const CASEWRAP_COVER_EXTENSION_IN = 0.875;

/**
 * A linen-wrap book's printed cover is a DUST JACKET, laid out
 * `[flap][back][spine][front][flap]`. Lulu doesn't publish the split, only the
 * total, so both numbers are read off its cover-dimensions response (8.5×11",
 * 32 and 200 pages, sandbox and live alike: 25.0/25.5 × 11.75"):
 *
 *   - the jacket is 0.375" taller than the trim on each edge, which is the
 *     panels' outer extension, as {@link coverExtensionFromHeight} derives;
 *   - with panels of trim + that extension, exactly 3.5" is left over on each
 *     side at every page count, and the remainder is the hardcover spine table's
 *     width (0.25" at 32 pages, 0.75" at 200). That 3.5" is the flap, its fold
 *     strip and the outer bleed.
 */
export const DUST_JACKET_EXTENSION_IN = 0.375;
export const DUST_JACKET_FLAP_IN = 3.5;

/**
 * Narrowest spine that gets a title: Lulu's thinnest hardcover spine (24–84
 * pages) is exactly 0.25". The provider reports points and we convert to
 * inches, so a spine that IS 0.25" can arrive as 0.2499 — the cutoff leaves a
 * little room for that so a book on the thinnest spine isn't silently left bare.
 */
export const MIN_TITLED_SPINE_IN = 0.25 - 0.005;

/** Minimum clearance to leave between spine text and each spine edge. */
export const SPINE_TEXT_CLEARANCE_IN = 0.125;

/**
 * Space reserved for the retail barcode on the back cover, inches. Lulu places
 * it bottom-right, kept inside the safety margin. This is a *placeholder* today
 * — we only reserve the area so cover art stays clear of it; the barcode itself
 * is a future feature.
 */
export const BARCODE_ZONE_IN = { widthIn: 2, heightIn: 1.2 };

/** Inches per centimetre — the backcover logo's fixed edge is specified in cm. */
export const IN_PER_CM = 1 / 2.54;

/** Convert a size in centimetres to inches (see {@link IN_PER_CM}). */
export function cmToIn(cm: number): number {
  return cm * IN_PER_CM;
}

/**
 * Admin-configurable fallback for the permanent backcover logo's fixed edge,
 * in centimetres, used only where the real admin-configured value (see
 * `BrandingConfig.backCoverLogoSizeCm`) isn't available. Landscape logos
 * (wider than tall) get this as their *height*; portrait / square logos get
 * this as their *width*. The other edge follows the file's own aspect ratio.
 * Shared by the editor guide and the print/ebook render — see
 * {@link backCoverLogoSizeIn}.
 */
export const BACK_COVER_LOGO_FIXED_CM = 2;
/** {@link BACK_COVER_LOGO_FIXED_CM} expressed in inches. */
export const BACK_COVER_LOGO_FIXED_IN = cmToIn(BACK_COVER_LOGO_FIXED_CM);

/**
 * Visible height of the permanent brand-color band at the foot of every
 * printed spine, in centimetres. Standing on a shelf, every book — regardless
 * of trim size or binding — shows this 1 cm band at the bottom of its spine.
 */
export const SPINE_BRAND_BAND_CM = 1;
/** {@link SPINE_BRAND_BAND_CM} expressed in inches. */
export const SPINE_BRAND_BAND_IN = cmToIn(SPINE_BRAND_BAND_CM);

export interface SpineBrandLayout {
  /** Total painted height from the bottom of the cover canvas (includes bottom bleed/wrap). */
  bandTotalHeightPx: number;
  /** Visible height on the finished spine above the bottom trim / board fold. */
  bandVisibleHeightPx: number;
  /** Top of the usable spine area (below the top bleed/wrap). */
  titleAreaTopPx: number;
  /** Height of the usable spine area between top bleed/wrap and the brand band. */
  titleAreaHeightPx: number;
  /** Vertical center (`top` in px) for the rotated spine title within the usable area. */
  titleCenterYPx: number;
}

/**
 * Compute pixel geometry for the spine's bottom brand band and the remaining
 * title area above it.
 *
 * The painted band extends from `bottom: 0` through the bottom cover extension
 * (`bleedPx`: 0.125" trim bleed on paperbacks, 0.875" board wrap on hardcovers)
 * plus the visible `bandCm` height above the trim/fold line. That guarantees:
 *   1. Every book standing on a shelf shows the exact same 1 cm band height
 *      above its bottom edge, regardless of format or binding.
 *   2. The color continues seamlessly around the bottom board fold / past the
 *      trim knife with no white sliver at the bottom of the spine.
 *   3. The spine title is centered in the remaining space above the band and
 *      never collides with it.
 */
export function computeSpineBrandLayout(input: {
  heightPx: number;
  bleedPx?: number;
  bandCm?: number;
  dpi?: number;
}): SpineBrandLayout {
  const heightPx = Math.max(0, Math.round(input.heightPx));
  const bleedPx = Math.max(0, input.bleedPx ?? 0);
  const dpi = input.dpi && input.dpi > 0 ? input.dpi : 300;
  const bandCm =
    typeof input.bandCm === "number" && Number.isFinite(input.bandCm) && input.bandCm >= 0
      ? input.bandCm
      : SPINE_BRAND_BAND_CM;
  const bandVisibleHeightPx = Math.round(cmToIn(bandCm) * dpi);
  const bandTotalHeightPx =
    bandVisibleHeightPx > 0
      ? Math.min(heightPx, Math.max(0, Math.round(bleedPx + bandVisibleHeightPx)))
      : 0;
  const titleAreaTopPx = Math.min(heightPx, Math.round(bleedPx));
  const titleAreaHeightPx = Math.max(0, heightPx - titleAreaTopPx - bandTotalHeightPx);
  const titleCenterYPx = titleAreaTopPx + titleAreaHeightPx / 2;
  return {
    bandTotalHeightPx,
    bandVisibleHeightPx: Math.min(bandVisibleHeightPx, Math.max(0, heightPx - Math.round(bleedPx))),
    titleAreaTopPx,
    titleAreaHeightPx,
    titleCenterYPx,
  };
}

/** Paperback spine width formula: `(pages / 444) + 0.06 in`. */
const PAPERBACK_SPINE_PER_PAGE_IN = 1 / 444;
const PAPERBACK_SPINE_BASE_IN = 0.06;

/**
 * Hardcover (casewrap / linen-wrap) spine width by page count, inches.
 * Transcribed from the Lulu guide table; the first matching row (pages ≤
 * `maxPages`) wins. Below the 24-page hardcover minimum there is no spine.
 */
const HARDCOVER_SPINE_TABLE: { maxPages: number; widthIn: number }[] = [
  { maxPages: 23, widthIn: 0 },
  { maxPages: 84, widthIn: 0.25 },
  { maxPages: 140, widthIn: 0.5 },
  { maxPages: 168, widthIn: 0.625 },
  { maxPages: 194, widthIn: 0.688 },
  { maxPages: 222, widthIn: 0.75 },
  { maxPages: 250, widthIn: 0.813 },
  { maxPages: 278, widthIn: 0.875 },
  { maxPages: 306, widthIn: 0.938 },
  { maxPages: 334, widthIn: 1 },
  { maxPages: 360, widthIn: 1.063 },
  { maxPages: 388, widthIn: 1.125 },
  { maxPages: 416, widthIn: 1.188 },
  { maxPages: 444, widthIn: 1.25 },
  { maxPages: 472, widthIn: 1.313 },
  { maxPages: 500, widthIn: 1.375 },
  { maxPages: 528, widthIn: 1.438 },
  { maxPages: 556, widthIn: 1.5 },
  { maxPages: 582, widthIn: 1.563 },
  { maxPages: 610, widthIn: 1.625 },
  { maxPages: 638, widthIn: 1.688 },
  { maxPages: 666, widthIn: 1.75 },
  { maxPages: 694, widthIn: 1.813 },
  { maxPages: 722, widthIn: 1.875 },
  { maxPages: 750, widthIn: 1.938 },
  { maxPages: 778, widthIn: 2 },
  { maxPages: 799, widthIn: 2.063 },
  { maxPages: Infinity, widthIn: 2.125 },
];

/**
 * Extra inside (gutter) margin to add on the binding side by page count, inches.
 * Lulu recommends a gutter for books over 60 pages; coil & saddle-stitch never
 * need one (handled by {@link bindingHasGutter}).
 */
const GUTTER_TABLE: { maxPages: number; addIn: number }[] = [
  { maxPages: 60, addIn: 0 },
  { maxPages: 150, addIn: 0.125 },
  { maxPages: 400, addIn: 0.5 },
  { maxPages: 600, addIn: 0.625 },
  { maxPages: Infinity, addIn: 0.75 },
];

// ---- Binding capabilities --------------------------------------------------

/** Whether a binding produces a real, printable spine (grows with page count). */
export function bindingHasSpine(binding: Binding): boolean {
  return binding === "perfect-bound" || binding === "casewrap" || binding === "linen-wrap";
}

/** Whether a binding needs an added gutter margin (same set as spine bindings). */
export function bindingHasGutter(binding: Binding): boolean {
  return bindingHasSpine(binding);
}

/** Whether a binding is a wrapped hardcover (its cover is a wrap, not a bleed). */
export function bindingIsWrapped(binding: Binding): boolean {
  return binding === "casewrap" || binding === "linen-wrap";
}

/** Whether a binding's printed cover is a dust jacket with flaps. */
export function bindingHasDustJacket(binding: Binding): boolean {
  return binding === "linen-wrap";
}

/** Width of each jacket flap allowance beyond its panel (0 without a jacket). */
export function coverFlapWidthIn(binding: Binding): number {
  return bindingHasDustJacket(binding) ? DUST_JACKET_FLAP_IN : 0;
}

/** Safety margin (inches inside the trim) for artwork on a binding's COVER. */
export function coverSafetyMarginIn(binding: Binding): number {
  return bindingIsWrapped(binding) ? CASEWRAP_COVER_SAFETY_MARGIN_IN : SAFETY_MARGIN_IN;
}

/**
 * Expected distance the cover artwork extends past the trim on its outer edges
 * (bleed for a paperback, wrap + overhang for a hardcover, the jacket's
 * overhang for linen wrap). A nominal value — the provider's cover size is
 * authoritative at render time.
 */
export function nominalCoverExtensionIn(binding: Binding, bleedIn: number): number {
  if (bindingHasDustJacket(binding)) return DUST_JACKET_EXTENSION_IN;
  return bindingIsWrapped(binding) ? CASEWRAP_COVER_EXTENSION_IN : bleedIn;
}

/** Human label for a binding, for editor hints. */
export function bindingLabel(binding: Binding): string {
  switch (binding) {
    case "saddle-stitch":
      return "saddle-stitch (stapled)";
    case "perfect-bound":
      return "perfect-bound paperback";
    case "coil-bound":
      return "coil / spiral bound";
    case "casewrap":
      return "casewrap hardcover";
    case "linen-wrap":
      return "linen-wrap hardcover";
  }
}

// ---- Spine + gutter resolvers ----------------------------------------------

function fromTable(table: { maxPages: number }[], pages: number): number {
  return Math.max(0, table.findIndex((r) => pages <= r.maxPages));
}

/** Spine width (inches) for a binding at a given interior page count. */
export function spineWidthIn(binding: Binding, pages: number): number {
  if (binding === "perfect-bound") {
    return pages * PAPERBACK_SPINE_PER_PAGE_IN + PAPERBACK_SPINE_BASE_IN;
  }
  if (binding === "casewrap" || binding === "linen-wrap") {
    const i = fromTable(HARDCOVER_SPINE_TABLE, pages);
    return HARDCOVER_SPINE_TABLE[i]?.widthIn ?? 0;
  }
  return 0; // saddle-stitch, coil — no spine
}

/** Extra inside (gutter) margin (inches) on the binding side for the page count. */
export function gutterInsetIn(binding: Binding, pages: number): number {
  if (!bindingHasGutter(binding)) return 0;
  const i = fromTable(GUTTER_TABLE, pages);
  return GUTTER_TABLE[i]?.addIn ?? 0;
}

// ---- Capabilities ----------------------------------------------------------

/**
 * Everything the editor needs to decide which controls / guides to show for a
 * given product at a given page count. Purely derived — recompute freely.
 */
export interface FormatCapabilities {
  binding: Binding;
  bindingLabel: string;
  trimWidthIn: number;
  trimHeightIn: number;
  aspect: number;
  bleedIn: number;
  safetyMarginIn: number;
  /** Interior page count this was resolved for. */
  pageCount: number;
  minPages: number;
  pageStep: number;
  /** Whether the cover has a printed spine (drives the spine band / spine text). */
  hasSpine: boolean;
  /** Spine width (inches) at this page count (0 when `!hasSpine`). */
  spineWidthIn: number;
  /** Whether an added inside (gutter) margin applies. */
  hasGutter: boolean;
  /** Gutter margin (inches) on the binding side (0 when `!hasGutter`). */
  gutterInsetIn: number;
  /**
   * Whether interior art should bleed to the page edge. Children's picture books
   * are full-bleed by convention, so this is always true today; kept as a field
   * so a future "white-margin" format can opt out.
   */
  fullBleed: boolean;
}

/**
 * Resolve the print capabilities for a product at a given interior page count.
 *
 * `alsoBindableAs` widens the gutter to cover bindings the book might still be
 * printed in. The binding is chosen at checkout, so a design laid out for a
 * gutterless coil binding would have text swallowed by the spine if the customer
 * then picked a perfect-bound copy. Guides are for the worst case the reader can
 * still choose; the cover geometry stays that of `product`, which is the format
 * being previewed, and the print files resolve their own from the ordered SKU.
 */
export function resolveFormatCapabilities(
  product: BookProduct,
  pageCount: number,
  alsoBindableAs: readonly Binding[] = [],
): FormatCapabilities {
  const pages = Math.max(product.minPages, Math.round(pageCount) || product.minPages);
  const hasSpine = bindingHasSpine(product.binding);
  const spine = spineWidthIn(product.binding, pages);
  const candidates = [product.binding, ...alsoBindableAs];
  const hasGutter = candidates.some(bindingHasGutter);
  const gutter = Math.max(...candidates.map((b) => gutterInsetIn(b, pages)));
  return {
    binding: product.binding,
    bindingLabel: bindingLabel(product.binding),
    trimWidthIn: product.trim.widthIn,
    trimHeightIn: product.trim.heightIn,
    aspect: product.aspect,
    bleedIn: product.bleedIn,
    safetyMarginIn: SAFETY_MARGIN_IN,
    pageCount: pages,
    minPages: product.minPages,
    pageStep: product.pageStep,
    hasSpine,
    spineWidthIn: spine,
    hasGutter,
    gutterInsetIn: gutter,
    fullBleed: true,
  };
}

// ---- Page geometry (normalized guides for the editor) ----------------------

/** Which edge of a single page binds into the spine (drives gutter placement). */
export type BindingSide = "left" | "right" | "center";

export interface PageGuides {
  /**
   * Safe-area rectangle (normalized 0..1 of the rendered surface): keep text and
   * important content inside it. Already includes the gutter inset on the
   * binding side.
   */
  safe: NormRect;
  /** Gutter band (normalized x + width of the surface), when a gutter applies. */
  gutter: { x: number; w: number } | null;
}

/**
 * Compute normalized guide rectangles for a page surface. `spread` widens the
 * surface to two trim pages and places the gutter down the center; single pages
 * put the gutter on `bindingSide`.
 *
 * The surface represents the TRIM area (what the editor renders). Bleed lives
 * outside the trim and is not drawn here.
 */
export function computePageGuides(input: {
  caps: FormatCapabilities;
  spread: boolean;
  bindingSide?: BindingSide;
}): PageGuides {
  const { caps, spread } = input;
  const trimW = caps.trimWidthIn;
  const trimH = caps.trimHeightIn;
  if (trimW <= 0 || trimH <= 0) {
    return { safe: { x: 0, y: 0, w: 1, h: 1 }, gutter: null };
  }

  // A spread surface is two trim pages wide, so horizontal fractions of a single
  // page's inches are halved when expressed against the whole surface.
  const surfaceWidthIn = spread ? trimW * 2 : trimW;
  const mx = caps.safetyMarginIn / surfaceWidthIn;
  const my = caps.safetyMarginIn / trimH;
  const gutterFrac = caps.gutterInsetIn / surfaceWidthIn;

  let left = mx;
  let right = mx;
  let gutter: PageGuides["gutter"] = null;

  if (caps.hasGutter && caps.gutterInsetIn > 0) {
    if (spread) {
      // Gutter straddles the center fold; the outer edges keep the plain margin
      // and the band itself flags the binding zone at the center.
      gutter = { x: 0.5 - gutterFrac, w: gutterFrac * 2 };
    } else {
      const side = input.bindingSide ?? "left";
      if (side === "left") {
        left += gutterFrac;
        gutter = { x: 0, w: mx + gutterFrac };
      } else if (side === "right") {
        right += gutterFrac;
        gutter = { x: 1 - (mx + gutterFrac), w: mx + gutterFrac };
      }
    }
  }

  const safe: NormRect = {
    x: left,
    y: my,
    w: Math.max(0, 1 - left - right),
    h: Math.max(0, 1 - my * 2),
  };
  return { safe, gutter };
}

/**
 * Reserved barcode rectangle for a single back-cover trim page (normalized 0..1).
 * Bottom-right corner, inset from the trim by the safety margin. Returns null for
 * a degenerate trim. See {@link BARCODE_ZONE_IN}.
 */
export function computeBarcodeZone(caps: FormatCapabilities): NormRect | null {
  const trimW = caps.trimWidthIn;
  const trimH = caps.trimHeightIn;
  if (trimW <= 0 || trimH <= 0) return null;

  const w = Math.min(0.6, BARCODE_ZONE_IN.widthIn / trimW);
  const h = Math.min(0.4, BARCODE_ZONE_IN.heightIn / trimH);
  const mx = caps.safetyMarginIn / trimW;
  const my = caps.safetyMarginIn / trimH;
  return {
    x: Math.max(0, 1 - mx - w),
    y: Math.max(0, 1 - my - h),
    w,
    h,
  };
}

/**
 * Fallback height÷width used when no logo is configured (or its aspect isn't
 * known yet). A wide mark — typical for wordmarks — so the reserved box is
 * usefully sized rather than a tall square.
 */
export const BACK_COVER_LOGO_DEFAULT_ASPECT = 0.25;

/**
 * Physical size of the backcover logo in inches, from its height÷width ratio.
 *
 * - Landscape (width > height, aspect &lt; 1): height = `sizeCm`, width follows.
 * - Portrait / square (aspect ≥ 1): width = `sizeCm`, height follows.
 *
 * `sizeCm` is the admin-configured fixed edge (`BrandingConfig.backCoverLogoSizeCm`,
 * default 2 cm — see {@link BACK_COVER_LOGO_FIXED_CM}); pass it explicitly
 * wherever the branding config is in hand so every caller agrees on size.
 *
 * When `trim` is provided, the logo is scaled down to fit inside the trim
 * minus the safety margins (so a very tall portrait mark can't spill off a
 * small book). The editor guide and the print/ebook render both call this —
 * they cannot disagree about size.
 */
export function backCoverLogoSizeIn(
  aspect: number | null | undefined,
  sizeCm: number = BACK_COVER_LOGO_FIXED_CM,
  trim?: { widthIn: number; heightIn: number; safetyMarginIn?: number },
): { widthIn: number; heightIn: number } {
  const ratio =
    typeof aspect === "number" && Number.isFinite(aspect) && aspect > 0
      ? Math.min(8, Math.max(0.05, aspect))
      : BACK_COVER_LOGO_DEFAULT_ASPECT;
  const fixedIn = cmToIn(
    typeof sizeCm === "number" && Number.isFinite(sizeCm) && sizeCm > 0 ? sizeCm : BACK_COVER_LOGO_FIXED_CM,
  );

  let widthIn: number;
  let heightIn: number;
  if (ratio < 1) {
    // Landscape: pin the short edge (height) to `sizeCm`.
    heightIn = fixedIn;
    widthIn = heightIn / ratio;
  } else {
    // Portrait or square: pin the short-or-equal edge (width) to `sizeCm`.
    widthIn = fixedIn;
    heightIn = widthIn * ratio;
  }

  if (trim && trim.widthIn > 0 && trim.heightIn > 0) {
    const margin = trim.safetyMarginIn ?? SAFETY_MARGIN_IN;
    const maxW = Math.max(0.1, trim.widthIn - margin * 2);
    const maxH = Math.max(0.1, trim.heightIn - margin * 2);
    const scale = Math.min(1, maxW / widthIn, maxH / heightIn);
    widthIn *= scale;
    heightIn *= scale;
  }

  return { widthIn, heightIn };
}

/**
 * Reserved rectangle for the permanent backcover logo on a single back-cover
 * trim page (normalized 0..1). Bottom-LEFT corner (mirrors
 * {@link computeBarcodeZone}'s bottom-right), inset from the trim by the
 * safety margin, sized via {@link backCoverLogoSizeIn} — exactly the geometry
 * `PrintBook` draws at render time, so this guide is never a lie.
 *
 * Always returns a zone when the trim is valid (like the barcode guide): pass
 * the uploaded logo's height÷width when known; otherwise a sensible default
 * keeps the reserved area visible under Print guides.
 */
export function computeBackCoverLogoZone(
  caps: FormatCapabilities,
  aspect?: number | null,
  sizeCm?: number,
): NormRect | null {
  const trimW = caps.trimWidthIn;
  const trimH = caps.trimHeightIn;
  if (trimW <= 0 || trimH <= 0) return null;

  const { widthIn, heightIn } = backCoverLogoSizeIn(aspect, sizeCm, {
    widthIn: trimW,
    heightIn: trimH,
    safetyMarginIn: caps.safetyMarginIn,
  });
  const w = widthIn / trimW;
  const h = heightIn / trimH;
  const mx = caps.safetyMarginIn / trimW;
  const my = caps.safetyMarginIn / trimH;
  return {
    x: mx,
    y: Math.max(0, 1 - my - h),
    w,
    h,
  };
}
