import {
  backCoverLogoSizeIn,
  computeSpineBrandLayout,
  SAFETY_MARGIN_IN,
  SPINE_BRAND_BAND_CM,
} from "../../core/book/format";
import { createDefaultBrandingConfig } from "../../core/config/branding";
import { EXPORT_DPI } from "../../core/config/options";
import { COVER_BACK_ID, COVER_FRONT_ID, type BookDesign, type PageDesign } from "../../core/types";
import { mergePairDesign, withFacingOverflow } from "../../core/book/pairSurface";
import { parseHexColor } from "../../core/book/regionAnalysis";
import { CompositedPage, type ResolvedArtwork } from "./CompositedPage";
import { defaultIllustrationFocus, type DesignPage } from "./designInit";
import type { ResolvedImageMasks } from "./imageMasks";

export type { ResolvedArtwork };

/**
 * One thing to capture: a page drawn onto a surface, optionally showing only a
 * horizontal slice of it.
 *
 * The slice is how a double-page spread becomes two printable leaves and how a
 * cover becomes a wraparound panel — the page is laid out once, continuously,
 * and the window decides which part of it this capture is for. Two windows onto
 * the same page render the page twice; that costs a little memory and buys
 * artwork that stays continuous across the fold.
 */
export interface PrintTarget {
  /** Value of `data-export-page`, and the id the capture loop looks up. */
  id: string;
  page: DesignPage;
  /** Rendered surface, including any bleed, in device pixels. */
  surfaceWidthPx: number;
  surfaceHeightPx: number;
  /** Bleed inset on each edge. The trim box sits inside it. */
  bleedPx: number;
  /**
   * In "fit" mode, how far edge art may grow past the trim, when less than
   * `bleedPx`: a hardcover's wrap folds out of sight, so its cover art grows
   * only by the real bleed and the rest is filled softly by the server.
   */
  fitBleedPx?: number;
  /**
   * Safety margin inside the trim for this surface, when it differs from the
   * default — a hardcover's cover needs more than a paperback's.
   */
  safetyMarginIn?: number;
  /** Horizontal slice of the surface to expose, if not all of it. */
  clip?: { xPx: number; widthPx: number };
  /**
   * Facing partner when this leaf is captured as half of a virtual pair
   * (two singles printed like a true spread so overlay elements can cross
   * the fold). `page` is this leaf; `pairWith` is the other.
   */
  pairWith?: DesignPage;
  /** Which half of the virtual pair this capture is. */
  pairRole?: "left" | "right";
  /**
   * Ebook / single-leaf: the facing neighbor whose overflowing overlays
   * should be painted onto this page.
   */
  overflowFrom?: { page: DesignPage; fromRight: boolean };
}

/**
 * A print-friendly, read-only rendering of a set of capture targets.
 *
 * Used two ways: the browser's own print dialog (`window.print()`, one page per
 * sheet, no bleed) and the export pipeline (offscreen, at print resolution,
 * with bleed and slicing).
 */
export function PrintBook({
  targets,
  design,
  artwork,
  imageMasks,
  trimIn,
  forExport = false,
  backCoverLogoUrl,
  backCoverLogoAspect,
  backCoverLogoSizeCm,
}: {
  targets: PrintTarget[];
  design: BookDesign;
  /** Pre-resolved artwork. When omitted, pages fetch their own (on-screen path). */
  artwork?: ResolvedArtwork;
  /** Immutable image-shape URLs resolved before a print render mounts. */
  imageMasks?: ResolvedImageMasks;
  /** When set, emits an `@page` rule sized to the book's real trim for `window.print()`. */
  trimIn?: { widthIn: number; heightIn: number };
  /** Export mode renders pages stacked with no page-break CSS for snapshotting. */
  forExport?: boolean;
  /**
   * The admin-configured backcover logo (Marketing → Branding), or null/
   * undefined when none is set. Drawn bottom-left over the back cover target
   * only — see {@link PrintTargetView}. This is the one thing on the page the
   * book's own design can't touch: it's applied here, after every design
   * page has already been composited, so nothing the studio does can cover,
   * move, or remove it.
   */
  backCoverLogoUrl?: string | null;
  /** Intrinsic height÷width of {@link backCoverLogoUrl}; drives the fixed-edge rule. */
  backCoverLogoAspect?: number | null;
  /** Admin-configured fixed edge (cm) for {@link backCoverLogoUrl}; see `backCoverLogoSizeIn`. */
  backCoverLogoSizeCm?: number | null;
}) {
  return (
    // Export mode is a plain wrapper: the offscreen stage that hosts it owns
    // the positioning, so anything else it renders (the spine band) is hidden
    // by the same rule rather than landing in the middle of the page.
    <div className={forExport ? undefined : "print-root"}>
      {trimIn && !forExport && <PageSizeStyle trimIn={trimIn} />}
      {targets.map((target) => (
        <PrintTargetView
          key={target.id}
          target={target}
          design={design}
          artwork={artwork}
          imageMasks={imageMasks}
          forExport={forExport}
          backCoverLogoUrl={backCoverLogoUrl}
          backCoverLogoAspect={backCoverLogoAspect}
          backCoverLogoSizeCm={backCoverLogoSizeCm}
        />
      ))}
    </div>
  );
}

/** Injects an `@page` rule so the browser print dialog uses the real trim size. */
function PageSizeStyle({ trimIn }: { trimIn: { widthIn: number; heightIn: number } }) {
  const css = `@media print { @page { size: ${trimIn.widthIn}in ${trimIn.heightIn}in; margin: 0; } }`;
  return <style>{css}</style>;
}

/** The capture element: a window onto a rendered page surface. */
function PrintTargetView({
  target,
  design,
  artwork,
  imageMasks,
  forExport,
  backCoverLogoUrl,
  backCoverLogoAspect,
  backCoverLogoSizeCm,
}: {
  target: PrintTarget;
  design: BookDesign;
  artwork?: ResolvedArtwork;
  imageMasks?: ResolvedImageMasks;
  forExport: boolean;
  backCoverLogoUrl?: string | null;
  backCoverLogoAspect?: number | null;
  backCoverLogoSizeCm?: number | null;
}) {
  const clip = target.clip;
  const empty: PageDesign = { textBoxes: [] };
  const selfPd = design.pages[target.page.id] ?? empty;
  const pair =
    target.pairWith && target.pairRole
      ? target.pairRole === "left"
        ? { left: target.page, right: target.pairWith }
        : { left: target.pairWith, right: target.page }
      : null;
  const leftPd = pair ? (design.pages[pair.left.id] ?? empty) : selfPd;
  const rightPd = pair ? (design.pages[pair.right.id] ?? empty) : null;
  const overflowPd = target.overflowFrom
    ? (design.pages[target.overflowFrom.page.id] ?? empty)
    : null;
  const pd = pair
    ? mergePairDesign(leftPd, rightPd ?? empty)
    : overflowPd
      ? withFacingOverflow(selfPd, overflowPd, target.overflowFrom!.fromRight)
      : selfPd;
  const containerWidthPx = clip ? clip.widthPx : target.surfaceWidthPx;
  return (
    <div
      className={forExport ? "export-page" : "print-page"}
      data-export-page={forExport ? target.id : undefined}
      style={{
        width: containerWidthPx,
        height: target.surfaceHeightPx,
        position: "relative",
        overflow: "hidden",
        background: "#fff",
        // Force backgrounds/colors to print exactly as designed.
        printColorAdjust: "exact",
        WebkitPrintColorAdjust: "exact",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 0,
          left: clip ? -clip.xPx : 0,
          width: target.surfaceWidthPx,
          height: target.surfaceHeightPx,
        }}
      >
        <CompositedPage
          pageDesign={pd}
          surfaceWidthPx={target.surfaceWidthPx}
          surfaceHeightPx={target.surfaceHeightPx}
          bleedPx={target.bleedPx}
          bleedMode={design.printSettings?.bleedMode ?? "fit"}
          fitBleedPx={target.fitBleedPx}
          bleedSides={{
            top: true,
            right: target.id !== COVER_BACK_ID,
            bottom: true,
            left: target.id !== COVER_FRONT_ID,
          }}
          illustrationBlobId={pair ? pair.left.blobId : target.page.blobId}
          artwork={artwork}
          imageMasks={imageMasks}
          illustrationFocus={defaultIllustrationFocus(pair ? pair.left : target.page)}
          rightSurface={
            pair
              ? {
                  background: rightPd?.background,
                  illustrationBlobId: pair.right.blobId,
                  illustrationFocus: defaultIllustrationFocus(pair.right),
                }
              : undefined
          }
          overflowIllustration={
            target.overflowFrom
              ? {
                  blobId: target.overflowFrom.page.blobId,
                  pairLeaf: target.overflowFrom.fromRight ? "right" : "left",
                }
              : undefined
          }
        />
      </div>
      {target.page.id === COVER_BACK_ID && backCoverLogoUrl && (
        <BackCoverLogo
          url={backCoverLogoUrl}
          aspect={backCoverLogoAspect}
          sizeCm={backCoverLogoSizeCm}
          bleedPx={target.bleedPx}
          safetyMarginIn={target.safetyMarginIn ?? SAFETY_MARGIN_IN}
          containerWidthPx={containerWidthPx}
          containerHeightPx={target.surfaceHeightPx}
        />
      )}
    </div>
  );
}

/**
 * The permanent backcover logo, pinned to the trim's bottom-left corner
 * (inset by the print safety margin) regardless of what's drawn beneath it.
 *
 * Rendered as a plain sibling `<img>` on top of the composited page — not a
 * design element — so there's no element for the editor, or the design JSON
 * it saves, to ever reference, hide, move, or delete. Sized by
 * {@link backCoverLogoSizeIn} (landscape → tall edge fixed, portrait → wide
 * edge fixed, per the admin-configured `sizeCm`), the same helper the
 * print-guide reserved box uses.
 */
function BackCoverLogo({
  url,
  aspect,
  sizeCm,
  bleedPx,
  safetyMarginIn,
  containerWidthPx,
  containerHeightPx,
}: {
  url: string;
  aspect?: number | null;
  sizeCm?: number | null;
  bleedPx: number;
  safetyMarginIn: number;
  containerWidthPx: number;
  containerHeightPx: number;
}) {
  const marginPx = bleedPx + safetyMarginIn * EXPORT_DPI;
  const trimWidthIn = Math.max(0.1, (containerWidthPx - bleedPx * 2) / EXPORT_DPI);
  const trimHeightIn = Math.max(0.1, (containerHeightPx - bleedPx * 2) / EXPORT_DPI);
  const { widthIn, heightIn } = backCoverLogoSizeIn(aspect, sizeCm ?? undefined, {
    widthIn: trimWidthIn,
    heightIn: trimHeightIn,
    safetyMarginIn,
  });
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      style={{
        position: "absolute",
        left: marginPx,
        bottom: marginPx,
        width: widthIn * EXPORT_DPI,
        height: heightIn * EXPORT_DPI,
        objectFit: "contain",
        // A logo whose proportions differ from the reserved box hugs its
        // bottom-left corner, like the box itself, instead of centring in it.
        objectPosition: "left bottom",
        pointerEvents: "none",
      }}
    />
  );
}

/** Spines narrower than this (Lulu's thinnest hardcover is 0.25") get proportionally larger type. */
const SPINE_NARROW_IN = 0.4;

/**
 * Spine type settings, shared with the renderer's title measurement so the
 * size it picks is the size that is drawn.
 */
export const SPINE_TYPE = {
  /** Title letter spacing, in ems. */
  titleTrackingEm: 0.02,
  /** Author size relative to the title. */
  authorScale: 0.72,
  /** Author letter spacing (small caps want air), in author ems. */
  authorTrackingEm: 0.08,
  /** Room the dot between title and author takes, in title ems. */
  separatorEm: 1.6,
  /** Share of the title area the line may run along. */
  lengthShare: 0.86,
} as const;

/**
 * The glow behind a spine title: three soft shadows of one color, tight to
 * wide, so the letters sit in a halo that is strongest at their edges and
 * fades into the art — a lift, not an outline.
 */
export function spineHaloShadow(halo: { color: string; alpha: number }): string {
  const rgb = parseHexColor(halo.color) ?? [0, 0, 0];
  const a = Math.max(0, Math.min(1, halo.alpha));
  const layer = (blurEm: number, share: number) =>
    `0 0 ${blurEm}em rgba(${rgb.join(", ")}, ${Math.round(a * share * 1000) / 1000})`;
  return [layer(0.05, 1), layer(0.14, 0.9), layer(0.32, 0.65)].join(", ");
}

/** The largest spine title size a spine of this width carries. */
export function spineTitleMaxSizePx(widthPx: number): number {
  return widthPx * (widthPx / EXPORT_DPI < SPINE_NARROW_IN ? 0.5 : 0.42);
}

/**
 * The printed spine: the cover art on either side of it, blurred and washed
 * with the spine's colour, with the title running down it in the book's title
 * typeface.
 *
 * It's a DOM element rather than something drawn onto a canvas so it goes
 * through the same font pipeline as every other page — the spine used to be
 * drawn in hardcoded Georgia regardless of what the book was set in, which is
 * the one piece of typography a person sees on a shelf.
 */
export function PrintSpine({
  id,
  widthPx,
  heightPx,
  bleedPx = 0,
  text,
  author,
  fontFamily,
  fontSizePx,
  background,
  backgroundImage,
  color,
  halo,
  brandColor,
  brandBandCm = SPINE_BRAND_BAND_CM,
}: {
  id: string;
  widthPx: number;
  heightPx: number;
  /** Top/bottom cover extension (bleed on paperback, board wrap on hardcover) in device pixels. */
  bleedPx?: number;
  text: string;
  /** Author line set after the title. Only passed when the spine is wide enough for two. */
  author?: string;
  fontFamily: string;
  /** Title size measured to fit; defaults to the largest the width carries. */
  fontSizePx?: number;
  background: string;
  /** Painted spine (see `spineArtFrom`); `background` shows if it can't. */
  backgroundImage?: string;
  color: string;
  /**
   * A soft glow behind the title's letters, in a deep or pale shade of the
   * art's own color (see `spineTitleTreatment`): it lifts the title off a
   * painted spine without a hard outline or a box.
   */
  halo?: { color: string; alpha: number };
  /** Primary brand color (Marketing → Branding) for the bottom spine band. */
  brandColor?: string | null;
  /** Visible height (cm) of the bottom brand band above the trim/fold edge. */
  brandBandCm?: number;
}) {
  const layout = computeSpineBrandLayout({
    heightPx,
    bleedPx,
    bandCm: brandBandCm,
    dpi: EXPORT_DPI,
  });
  const resolvedBrandColor =
    brandColor && brandColor.trim()
      ? brandColor.trim()
      : createDefaultBrandingConfig().colors.primary;
  return (
    <div
      data-export-page={id}
      className="export-page"
      style={{
        width: widthPx,
        height: heightPx,
        position: "relative",
        overflow: "hidden",
        background,
        printColorAdjust: "exact",
        WebkitPrintColorAdjust: "exact",
      }}
    >
      {backgroundImage && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={backgroundImage}
          alt=""
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "fill",
            pointerEvents: "none",
          }}
        />
      )}
      {text.trim() && layout.titleAreaHeightPx > 0 && (
        <div
          data-spine-title
          style={{
            position: "absolute",
            top: layout.titleCenterYPx,
            left: "50%",
            // Rotated to read top-to-bottom, the convention for English-language
            // spines. Centered in the usable area above the bottom brand band.
            transform: "translate(-50%, -50%) rotate(90deg)",
            transformOrigin: "center",
            width: layout.titleAreaHeightPx * SPINE_TYPE.lengthShare,
            textAlign: "center",
            whiteSpace: "nowrap",
            // The size is measured to fit (see the render stage); this only
            // guards against a font that measured differently than it drew.
            overflow: "hidden",
            fontFamily,
            // A heavy weight survives a thin spine and the binding's small
            // shifts; a thin one disappears.
            fontWeight: 700,
            fontSize: fontSizePx ?? spineTitleMaxSizePx(widthPx),
            letterSpacing: `${SPINE_TYPE.titleTrackingEm}em`,
            lineHeight: 1,
            color,
            ...(halo && halo.alpha > 0 ? { textShadow: spineHaloShadow(halo) } : {}),
          }}
        >
          {text}
          {author && (
            <>
              <span
                aria-hidden
                style={{
                  display: "inline-block",
                  width: `${SPINE_TYPE.separatorEm}em`,
                  textAlign: "center",
                  letterSpacing: 0,
                  fontSize: "1em",
                  opacity: 0.7,
                }}
              >
                <span
                  style={{
                    display: "inline-block",
                    width: "0.22em",
                    height: "0.22em",
                    borderRadius: "50%",
                    background: "currentColor",
                    verticalAlign: "middle",
                  }}
                />
              </span>
              <span
                style={{
                  fontWeight: 400,
                  fontSize: `${SPINE_TYPE.authorScale}em`,
                  fontVariant: "small-caps",
                  letterSpacing: `${SPINE_TYPE.authorTrackingEm}em`,
                  opacity: 0.9,
                }}
              >
                {author}
              </span>
            </>
          )}
        </div>
      )}
      {layout.bandTotalHeightPx > 0 && (
        <div
          data-spine-brand-band
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            height: layout.bandTotalHeightPx,
            background: resolvedBrandColor,
            pointerEvents: "none",
          }}
        />
      )}
    </div>
  );
}
