/**
 * Final Design layer: an app-owned overlay model for typography, text boxes,
 * background patterns and cover designs. All geometry is normalized to the
 * page (0..1) so it renders crisply at any zoom and exports cleanly.
 */
import type { BookLanguageId } from "./config/bookLanguages";
import type { LanguageLayoutId } from "./types";

/** Any CSS color string, including rgba() with alpha. */
export type ColorValue = string;

/**
 * A rectangle normalized to the page: x/y/w/h as fractions of the page size.
 * Values may fall outside 0..1 when an element continues onto a facing page.
 */
export interface NormRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A configurable, procedurally rendered background pattern. */
export interface PatternConfig {
  /** Pattern id from the pattern catalog. */
  patternId: string;
  /** Foreground (motif) color. */
  color: ColorValue;
  /** Background fill behind the motif (can be transparent). */
  background: ColorValue;
  /** Motif scale multiplier (0.25..4). */
  scale: number;
  /** Rotation in degrees. */
  rotation: number;
  /** Overall opacity 0..1. */
  opacity: number;
}

/** A run of text with optional per-word style overrides. */
export interface TextSpan {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: ColorValue;
  fontFamily?: string;
  /** Size multiplier relative to the box base size. */
  sizeMul?: number;
  /**
   * The story line and language this span shows (`core/book/lineBindings.ts`).
   * Consecutive spans with the same source are one shown piece of that line;
   * spans without one are the reader's own text, never touched by the story.
   */
  source?: LineSource;
}

/** What a language layout left on a page: see `PageDesign.languageLayout`. */
export interface LanguageLayoutMark {
  id: LanguageLayoutId;
  /** The area the layout arranged the lines in (all its boxes together). */
  rect: NormRect;
  /** Which box showed which languages when the layout left it (`languageShape`). */
  shape: string;
  /** Boxes the reader had placed by hand before the layout ran (so their flag is not a new move). */
  placed: string[];
}

/** Which line of a page, in which language, a span shows. */
export interface LineSource {
  lineId: string;
  lang: BookLanguageId;
  /**
   * The reader started this line here (a new paragraph in the page editor,
   * `docs/MULTI_LANGUAGE.md`, "New lines"): the page-words gate makes it a
   * line of the story and takes the mark off. Without it, words bound to a
   * line the page does not have simply leave.
   */
  started?: true;
}

/**
 * Where a text-box drop shadow is cast. Shapes/images ignore this and always
 * shadow the whole element.
 * - `box` — the plate (works with a transparent fill via CSS `box-shadow` /
 *   a Konva shadow plate)
 * - `text` — glyphs only
 * - `both` — plate + glyphs
 *
 * Legacy shadows with no `target` are treated as `text` (prior canvas behavior).
 */
export type ShadowTarget = "box" | "text" | "both";

/**
 * Visual effects applicable to any element (text box, shape, image). Rendered
 * identically on the live canvas (Konva) and in print (CSS) so exports match.
 */
export interface ElementEffects {
  shadow?: {
    color: ColorValue;
    /** Blur radius as a fraction of page height. */
    blur: number;
    /** Offset as a fraction of page height. */
    offsetX: number;
    offsetY: number;
    opacity: number;
    /** Text boxes only; see {@link ShadowTarget}. */
    target?: ShadowTarget;
  };
  /**
   * Gaussian blur of the element itself, as a fraction of page height.
   * Used by shapes/images. Text boxes use {@link TextBox.backdropBlur} instead
   * (frost what's behind the plate — not the glyphs).
   */
  blur?: number;
  /** Element opacity 0..1 (text & image elements). */
  opacity?: number;
}

export interface TextParagraph {
  spans: TextSpan[];
  align?: HAlign;
}

export type VAlign = "top" | "center" | "bottom";
export type HAlign = "left" | "center" | "right" | "justify";

/** An editable, draggable text box placed on a page. */
export interface TextBox {
  id: string;
  rect: NormRect;
  /** Rotation in degrees. */
  rotation?: number;
  /** Stacking order. */
  z: number;
  /** One of the 15 design presets. */
  presetId: string;
  /** Base font family (CSS family name; fonts are self-hosted). */
  fontFamily: string;
  /** Base font size as a fraction of page height (e.g. 0.05 = 5%). */
  fontSizePct: number;
  color: ColorValue;
  align: HAlign;
  vAlign: VAlign;
  lineHeight: number;
  paragraphs: TextParagraph[];
  /** Preset color overrides (background / accent). */
  fill?: ColorValue;
  stroke?: ColorValue;
  /** Optional background pattern for the box. */
  pattern?: PatternConfig;
  /** Inner padding as a fraction of the smaller box dimension. */
  padding?: number;
  locked?: boolean;
  /** Optional display name (Layers panel). */
  name?: string;
  /**
   * Semantic role linking this box to a data field so the two stay in sync —
   * e.g. "book-title" mirrors the project title / front-cover title. Role-tagged
   * boxes are the ones auto-seeded from the cover spec, so toggling "bake text
   * into the art" can remove exactly them (and leave any user-added boxes).
   */
  role?: "book-title" | "book-subtitle" | "book-author" | "story-body";
  /**
   * The layout slot this box was seeded from (`LayoutSlot.id`). Boxes carrying
   * one are layout-owned: switching layout moves them to the new slot's
   * rectangle. Boxes without one were added by the user and are never moved.
   */
  slotId?: string;
  /**
   * The reader dragged or resized this box. The app then leaves its position
   * alone — it no longer nudges it back inside the print-safe area.
   */
  placedByReader?: boolean;
  /** Hidden from the page (still listed in Layers). */
  hidden?: boolean;
  /**
   * Who chose the text color (and plate). `auto`: measured from the artwork
   * under the box, and re-measured when that artwork changes. `user`: the
   * reader picked it; never changed for them. Missing on older boxes, which
   * count as `auto` only while they still wear their preset's default color.
   */
  colorSource?: "auto" | "user";
  /**
   * Frosted-glass blur of content *behind* this box (illustration, page bg,
   * lower elements), as a fraction of page height. Does not blur the text or
   * chrome. Legacy books may still have the old content blur on
   * `effects.blur`; renderers treat that as a fallback for this field.
   */
  backdropBlur?: number;
  /** Shadow / opacity effects (legacy content blur lives on effects.blur). */
  effects?: ElementEffects;
  /**
   * Legacy flag — shrink-to-fit is applied at render time for non-story text.
   * Generated story-body boxes preserve their shared reading size and surface
   * overflow instead. Kept so older projects round-trip cleanly; new code
   * should not rely on toggling this.
   */
  autoFit?: boolean;
  /**
   * When auto-fit is on, also *grow* the font to fill the box (not just shrink).
   * Off by default so body text keeps a constant reading size.
   */
  autoFitGrow?: boolean;
  /**
   * When true, the box height is `max(minHeightPct, content height)`: it hugs
   * its text, growing as the user types, and narrowing it re-wraps the text
   * into a taller box. Dragging the box's *height* ends this mode — that's an
   * explicit "this box is this tall", so the box switches to {@link autoFit}
   * and fits the text to the box from then on. This is the opposite of
   * {@link autoFit}, so the two are never both enabled on the same box.
   */
  autoHeight?: boolean;
  /**
   * Target/minimum box height (fraction of page height) for auto-height boxes.
   * The rendered height never falls below this, giving deliberate whitespace
   * until the text grows past it. Set when the user resizes the box taller.
   */
  minHeightPct?: number;
}

/** Semantic groups that can share typography without coupling their layout. */
export type SharedTextStyleKey =
  | "story-body"
  | "book-title"
  | "book-subtitle"
  | "book-author"
  | "custom-page"
  | "custom-cover";

/**
 * Book-wide typography only. Alignment, geometry, plates, presets and effects
 * remain page-local so applying a shared text style cannot flatten layouts.
 */
export interface SharedTextStyle {
  fontFamily: string;
  fontSizePct: number;
  color: ColorValue;
  lineHeight: number;
  /** Included only when the source box uses the mark uniformly. */
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

/** Extract the safe, shareable typography from a text box. */
export function sharedTextStyleOf(box: TextBox): SharedTextStyle {
  const spans = box.paragraphs.flatMap((paragraph) => paragraph.spans).filter((span) => span.text);
  const style: SharedTextStyle = {
    fontFamily: box.fontFamily,
    fontSizePct: box.fontSizePct,
    color: box.color,
    lineHeight: box.lineHeight,
  };
  for (const key of ["bold", "italic", "underline"] as const) {
    if (spans.length === 0) continue;
    if (spans.every((span) => Boolean(span[key]))) style[key] = true;
    else if (spans.every((span) => !span[key])) style[key] = false;
  }
  return style;
}

/** Apply shared typography while preserving content and intentional mixed marks. */
export function withSharedTextStyle(box: TextBox, style: SharedTextStyle): TextBox {
  const paragraphs = box.paragraphs.map((paragraph) => ({
    ...paragraph,
    spans: paragraph.spans.map((span) => {
      // Base typography should win consistently across the group.
      const {
        color: _color,
        fontFamily: _fontFamily,
        sizeMul: _sizeMul,
        ...next
      } = span;
      void _color;
      void _fontFamily;
      void _sizeMul;
      for (const key of ["bold", "italic", "underline"] as const) {
        if (style[key] === true) next[key] = true;
        else if (style[key] === false) delete next[key];
      }
      return next;
    }),
  }));
  return {
    ...box,
    fontFamily: style.fontFamily,
    fontSizePct: style.fontSizePct,
    color: style.color,
    lineHeight: style.lineHeight,
    paragraphs,
  };
}

export function sharedTextStylesEqual(a: TextBox, b: SharedTextStyle): boolean {
  const current = sharedTextStyleOf(a);
  if (
    current.fontFamily !== b.fontFamily ||
    current.fontSizePct !== b.fontSizePct ||
    current.color !== b.color ||
    current.lineHeight !== b.lineHeight
  ) {
    return false;
  }
  return (["bold", "italic", "underline"] as const).every(
    (key) => b[key] === undefined || current[key] === b[key],
  );
}

/** A decorative vector element: geometric shapes and speech bubbles. */
export type ShapeKind =
  | "rect"
  | "rounded-rect"
  | "circle"
  | "ellipse"
  | "triangle"
  | "diamond"
  | "star"
  | "heart"
  | "arrow"
  | "bubble-round"
  | "bubble-rect"
  | "bubble-thought";

export interface ShapeElement {
  id: string;
  rect: NormRect;
  rotation?: number;
  z: number;
  kind: ShapeKind;
  fill: ColorValue;
  stroke?: ColorValue;
  /** Stroke width as a fraction of page height (so it scales with the page). */
  strokeWidth?: number;
  /** Corner radius (0..0.5 of the smaller side) for rounded-rect / rect bubbles. */
  corner?: number;
  /** Point count for stars. */
  points?: number;
  /**
   * Speech-bubble tail target, normalized to the box (0..1, may go slightly
   * outside to aim past the edge). The tail attaches to the nearest body edge
   * and points at this spot — i.e. toward the character who is speaking.
   */
  tailX?: number;
  tailY?: number;
  opacity?: number;
  locked?: boolean;
  /** Optional display name (Layers panel). */
  name?: string;
  /** Hidden from the page (still listed in Layers). */
  hidden?: boolean;
  /** Shadow / blur effects. */
  effects?: ElementEffects;
  /**
   * Optional copy drawn in the shape, like a text box. Omitted or empty means
   * the shape is decorative. Double-click in the editor seeds this.
   */
  text?: ShapeText;
}

/** Typography + copy nested in a {@link ShapeElement} (speech bubble, etc.). */
export interface ShapeText {
  paragraphs: TextParagraph[];
  fontFamily: string;
  /** Base font size as a fraction of page height. */
  fontSizePct: number;
  color: ColorValue;
  align: HAlign;
  vAlign: VAlign;
  lineHeight: number;
  /** Inner padding as a fraction of the smaller box dimension. */
  padding?: number;
}

/**
 * A placed raster image: an uploaded asset, or a bound AI illustration slot
 * (kind "illustration"). The bitmap comes from `project.illustrations[slotId]`
 * where {@link resolveIllustrationSlotId} yields the slot.
 */
export interface ImageElement {
  id: string;
  rect: NormRect;
  rotation?: number;
  z: number;
  kind: "asset" | "illustration";
  /**
   * Stable AI-art slot this element displays. Matches the job task id and the
   * key in `project.illustrations`. When omitted (legacy), the page id is used
   * — one primary illustration per page. Future multi-art pages give each
   * element its own slot id so loading/reconcile target the right frame.
   */
  illustrationId?: string;
  /**
   * Render-only hint set when two facing pages are flattened into one surface:
   * which leaf this illustration is bound to. Never the saved source of truth —
   * the owner page is. Lets a frame cross the fold without swapping bitmaps.
   */
  pairLeaf?: "left" | "right";
  /** Asset blob id (assets only; illustration pulls from the page blob). */
  blobId?: string;
  /** How the bitmap fills its rect. */
  fit: "cover" | "contain";
  /**
   * When {@link fit} is `"contain"`, what to do with leftover bars:
   * - `"blur"` — soft letterbox filled with a blurred zoom of the same image
   * - `"none"` — leave the bars transparent (page shows through)
   * Undefined keeps the legacy default: blur for illustrations, none for assets.
   */
  fitBackdrop?: "blur" | "none";
  /**
   * Extra scale applied on top of the base {@link fit} (1 = none). Lets the user
   * zoom into the bitmap without resizing the rect. Combined with {@link focus}
   * this is a non-destructive crop: the rect stays put, only the visible slice
   * of the bitmap changes.
   */
  zoom?: number;
  /**
   * Focal point (normalized 0..1 of the bitmap) kept centred in the rect when
   * the scaled bitmap overflows. Defaults to the centre `{ x: 0.5, y: 0.5 }`.
   * Mirrors CSS `object-position`. Used in Fill (`cover`) to pan which part
   * of the picture stays visible when aspect ratios differ.
   */
  focus?: { x: number; y: number };
  opacity?: number;
  /** Corner radius as a fraction of the smaller side. */
  corner?: number;
  /**
   * Immutable admin-catalog image-shape id. The bitmap is never rewritten:
   * renderers apply the referenced alpha SVG after fit/zoom/focus. Mutually
   * exclusive with `corner` in the UI; legacy documents may omit it.
   */
  imageMaskId?: string;
  /**
   * Whether framing came from the book default, an explicit frame, or an
   * explicit "Original" choice. Transparent renders discard only automatic
   * framing, while `"none"` prevents the default from being reapplied.
   */
  frameSource?: "auto" | "user" | "none";
  effects?: ElementEffects;
  locked?: boolean;
  name?: string;
  hidden?: boolean;
}

export interface PageBackground {
  color?: ColorValue;
  pattern?: PatternConfig;
}

export interface PageDesign {
  background?: PageBackground;
  textBoxes: TextBox[];
  /** Lines (in a language) the reader took off this page on purpose: not shown, and not put back. */
  hiddenLines?: LineSource[];
  /**
   * The language layout that arranged this page's lines (`core/book/languageLayout.ts`),
   * and the shape it left. A page whose shape changed since is the reader's own
   * arrangement: no layout touches it until "Lay out again".
   */
  languageLayout?: LanguageLayoutMark;
  /** Decorative shapes / speech bubbles, rendered interleaved with text by z. */
  shapes?: ShapeElement[];
  /** Placed images: uploaded assets + a repositioned generated illustration. */
  images?: ImageElement[];
  /**
   * The layout and composition mode this page was last laid out with. Compared
   * against the project's active ones to decide whether the page needs
   * re-laying out; absent on pages seeded before layouts were switchable.
   */
  layoutId?: string;
  compositionMode?: "full-bleed" | "inset-art";
  /** Set when the page was laid out with its layout's roomier `tall` text band. */
  textBand?: "tall";
  /**
   * Front cover only: the artwork blob the cover's text layer was last matched
   * to ("" before any artwork). The layer hides when the art carries the words
   * and shows when it does not, once per new artwork, so later edits stay put.
   */
  letteringFor?: string;
  /**
   * The artwork blob whose measured ink was last applied to this page's text
   * (see `IllustrationImage.textInk`), so each new picture re-inks once.
   */
  inkFor?: string;
}

/** How illustrations that touch a trim edge supply the printer's bleed. */
export type PrintBleedMode = "fit" | "mirror";

/** Bumped when the saved design shape changes in a way that needs migrating. */
export const DESIGN_VERSION = 6;

/** Sticky fill/stroke used when adding another geometric shape or speech bubble. */
export interface LastShapeTextPaint {
  fontFamily: string;
  fontSizePct: number;
  color: ColorValue;
  align: HAlign;
  vAlign: VAlign;
  lineHeight: number;
  padding?: number;
}

export interface LastShapePaint {
  fill: ColorValue;
  stroke?: ColorValue;
  strokeWidth?: number;
  opacity?: number;
  effects?: ElementEffects;
  corner?: number;
  /** Inner type (not copy) from the last shape in this family that had text. */
  text?: LastShapeTextPaint;
}

/**
 * Sticky look used when adding another custom (user-placed) text box.
 * Geometry, copy, and auto-height stay per-box so a new box still hugs its text.
 */
export interface LastCustomTextPaint {
  presetId: string;
  fontFamily: string;
  fontSizePct: number;
  color: ColorValue;
  align: HAlign;
  vAlign: VAlign;
  lineHeight: number;
  fill?: ColorValue;
  stroke?: ColorValue;
  padding?: number;
  pattern?: PatternConfig;
  effects?: ElementEffects;
  backdropBlur?: number;
}

export type LastCustomTextScope = Extract<SharedTextStyleKey, "custom-page" | "custom-cover">;

export interface BookDesign {
  /** Schema version of the saved design (see {@link DESIGN_VERSION}). */
  version?: number;
  /** Default font for new boxes. */
  defaultFontFamily: string;
  /** Optional language-specific default for cover/title boxes. */
  defaultTitleFontFamily?: string;
  /** Age-based default size as a fraction of page height. */
  defaultFontSizePct: number;
  /** Role-aware typography used by existing boxes and anything seeded later. */
  sharedTextStyles?: Partial<Record<SharedTextStyleKey, SharedTextStyle>>;
  /**
   * Book-wide fit of the story text. The age-based size is a ceiling; the
   * studio shrinks every story box to one shared size, the largest at which the
   * wordiest page still fits its text area, so the type stays uniform across
   * the book and nothing is clipped.
   *
   * `seedPct` is that ceiling, `appliedPct` the size written to the boxes, and
   * `sig` a fingerprint of everything the fit depends on (text, boxes, slots)
   * so it is only recomputed when one of those changes. Skipped once the reader
   * sets a story size themselves (a shared "story-body" style, or boxes that no
   * longer share the fitted size).
   */
  bodyFit?: { seedPct: number; appliedPct: number; sig: string };
  /**
   * Last paint applied to a geometric shape vs a speech bubble. Fill/stroke stay
   * per family so a green star does not become a green bubble. Inner type is
   * shared (`text`) so the last font follows the next shape of either kind.
   */
  lastShapeStyle?: {
    geometric?: LastShapePaint;
    bubble?: LastShapePaint;
    /** Last inner type from any shape family. */
    text?: LastShapeTextPaint;
  };
  /**
   * Last look applied to a user-placed text box, scoped to pages vs covers so
   * a cover title treatment does not leak into interior extras.
   */
  lastCustomTextStyle?: Partial<Record<LastCustomTextScope, LastCustomTextPaint>>;
  /**
   * Paper color inherited by newly seeded pages after “Apply to all pages”.
   * Per-page {@link PageDesign.background} remains the source of truth for
   * already-designed pages.
   */
  defaultPageBackground?: PageBackground;
  /**
   * Image-shape id applied to newly generated story illustrations. Chosen once
   * when Pages first opens if the admin catalog has frames; the reader can
   * still change or clear any page. Covers never inherit this.
   */
  defaultImageMaskId?: string;
  /** Book-wide physical print choices. Screen editions ignore these settings. */
  printSettings?: {
    /**
     * `fit` (the default) frames edge illustrations across trim + bleed;
     * `mirror` preserves the approved trim crop and softly extends its edge
     * into the sacrificial strip. Missing means `fit`.
     */
    bleedMode?: PrintBleedMode;
  };
  /** Per-page design keyed by spread id (and cover ids). */
  pages: Record<string, PageDesign>;
}

export function createDefaultDesign(
  fontFamily: string,
  fontSizePct: number,
): BookDesign {
  return {
    version: DESIGN_VERSION,
    defaultFontFamily: fontFamily,
    defaultFontSizePct: fontSizePct,
    printSettings: { bleedMode: "fit" },
    pages: {},
  };
}

/** Plain-text helper: build a single paragraph from a string. */
export function paragraphsFromText(text: string): TextParagraph[] {
  return text
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => ({ spans: [{ text: block }] }));
}

/**
 * Tokenize text into one span per word (keeping trailing spaces) so each word
 * can be styled individually. Blank lines split paragraphs.
 */
export function wordParagraphs(text: string): TextParagraph[] {
  const blocks = text.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  if (blocks.length === 0) return [{ spans: [{ text: "" }] }];
  return blocks.map((block) => {
    const words = block.split(/(\s+)/).filter((w) => w.length > 0);
    return { spans: words.map((w) => ({ text: w })) };
  });
}

/** Flatten paragraphs back to plain text (for editing in a textarea). */
export function textFromParagraphs(paragraphs: TextParagraph[]): string {
  return paragraphs
    .map((p) => p.spans.map((s) => s.text).join(""))
    .join("\n\n");
}

/**
 * Resolve the durable AI-art slot for an illustration element. Job tasks and
 * `project.illustrations` are keyed by this id so loading survives refresh and
 * multi-art pages can target the correct frame.
 */
export function resolveIllustrationSlotId(
  el: Pick<ImageElement, "kind" | "illustrationId">,
  pageId: string,
): string {
  if (el.kind !== "illustration") return pageId;
  const slot = el.illustrationId?.trim();
  return slot || pageId;
}

function newIllustrationElementId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `im_${crypto.randomUUID()}`;
  }
  return `im_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Covers and the spine stay plain. These ids match the screenplay keys. */
const PLAIN_FRAME_PAGE_IDS = new Set(["cover-front", "cover-back", "spine"]);

/**
 * Shrink a rectangle evenly about its own centre. Width and height scale by the
 * same factor, so a picture keeps its aspect ratio and is never cropped by the
 * smaller frame; what is left over shows the page color.
 */
export function scaleRectAboutCenter(rect: NormRect, scale: number): NormRect {
  const s = Number.isFinite(scale) ? Math.min(1, Math.max(0.01, scale)) : 1;
  if (s === 1) return rect;
  const w = rect.w * s;
  const h = rect.h * s;
  return { x: rect.x + (rect.w - w) / 2, y: rect.y + (rect.h - h) / 2, w, h };
}

/**
 * Where a page's picture sits when it is laid out: the page (or the rectangle
 * its layout reserved for it) at the admin's picture size. Covers are always
 * full size — they bleed to the trim.
 */
export function pictureRectFor(
  pageId: string,
  area: NormRect,
  pictureScale: number,
): NormRect {
  return PLAIN_FRAME_PAGE_IDS.has(pageId) ? area : scaleRectAboutCenter(area, pictureScale);
}

/**
 * The one shape a new book uses, chosen from the shapes checked for new books.
 *
 * Opaque story pages receive it. A page the reader framed, rounded, or set
 * back to the original picture is left alone. Transparent cutout art stays
 * unframed: the cutout is already its outline, and a second mask would clip
 * it. Covers stay plain. Returns the same design when nothing changes.
 */
export function applyAutomaticBookFrame(
  design: BookDesign,
  maskId: string,
  opts?: { transparentPageIds?: ReadonlySet<string> },
): BookDesign {
  const chosen = design.defaultImageMaskId ?? maskId;
  if (!chosen) return design;
  const transparent = opts?.transparentPageIds ?? new Set<string>();
  let changed = design.defaultImageMaskId !== chosen;
  const nextPages: BookDesign["pages"] = { ...design.pages };
  for (const [pageId, page] of Object.entries(design.pages)) {
    if (PLAIN_FRAME_PAGE_IDS.has(pageId) || !page.images?.length) continue;
    let pageChanged = false;
    const images = page.images.map((image) => {
      if (image.kind !== "illustration") return image;
      const legacyAutomatic =
        !image.frameSource &&
        Boolean(image.imageMaskId) &&
        image.imageMaskId === design.defaultImageMaskId;
      if (transparent.has(pageId)) {
        if (image.frameSource !== "auto" && !legacyAutomatic) return image;
        if (!image.imageMaskId && image.frameSource !== "auto") return image;
        const { imageMaskId: _mask, frameSource: _source, ...plain } = image;
        void _mask;
        void _source;
        pageChanged = true;
        return plain;
      }
      if (
        image.imageMaskId ||
        (image.corner ?? 0) > 0 ||
        image.frameSource === "user" ||
        image.frameSource === "none"
      ) {
        return image;
      }
      pageChanged = true;
      return { ...image, imageMaskId: chosen, frameSource: "auto" as const };
    });
    if (pageChanged) {
      changed = true;
      nextPages[pageId] = { ...page, images };
    }
  }
  if (!changed) return design;
  return { ...design, defaultImageMaskId: chosen, pages: nextPages };
}

/**
 * Ensure the page has a selectable illustration ImageElement so new art paints
 * on the live canvas (editable stages only draw AI art through that element,
 * not as a passive full-bleed). An element that already exists is kept — a
 * second one is never added — and an automatic shape is stamped onto it when
 * the page has not chosen its own. Clearing art removes the element on
 * purpose; this does not invent one unless the page has none.
 */
export function withIllustrationFrame(
  design: BookDesign,
  pageId: string,
  opts?: {
    focus?: { x: number; y: number };
    rect?: NormRect;
    imageMaskId?: string;
    frameSource?: ImageElement["frameSource"];
  },
): BookDesign {
  const pd = design.pages[pageId] ?? { textBoxes: [] };
  const illustrations = (pd.images ?? []).filter((im) => im.kind === "illustration");
  if (illustrations.length > 0) {
    if (!opts?.imageMaskId) return design;
    let stamped = false;
    const images = (pd.images ?? []).map((im) => {
      if (im.kind !== "illustration") return im;
      if (
        im.imageMaskId ||
        (im.corner ?? 0) > 0 ||
        im.frameSource === "user" ||
        im.frameSource === "none"
      ) {
        return im;
      }
      stamped = true;
      return {
        ...im,
        imageMaskId: opts.imageMaskId,
        frameSource: opts.frameSource ?? ("auto" as const),
      };
    });
    if (!stamped) return design;
    return {
      ...design,
      pages: { ...design.pages, [pageId]: { ...pd, images } },
    };
  }

  const zs = [
    ...pd.textBoxes.map((b) => b.z),
    ...(pd.shapes ?? []).map((s) => s.z),
    ...(pd.images ?? []).map((im) => im.z),
  ];
  const z = (zs.length ? Math.min(...zs) : 0) - 1;
  const img: ImageElement = {
    id: newIllustrationElementId(),
    kind: "illustration",
    illustrationId: pageId,
    rect: opts?.rect ?? { x: 0, y: 0, w: 1, h: 1 },
    z,
    fit: "cover",
    name: "Illustration",
    ...(opts?.focus ? { focus: opts.focus } : {}),
    ...(opts?.imageMaskId ? { imageMaskId: opts.imageMaskId } : {}),
    ...(opts?.frameSource ? { frameSource: opts.frameSource } : {}),
  };
  return {
    ...design,
    pages: {
      ...design.pages,
      [pageId]: { ...pd, images: [...(pd.images ?? []), img] },
    },
  };
}

/**
 * Remove only book-default framing from one illustration. Legacy elements did
 * not record `frameSource`, so a mask matching the book default is treated as
 * automatic; explicit modern choices are preserved.
 */
export function withoutAutomaticIllustrationFrame(
  design: BookDesign,
  pageId: string,
): BookDesign {
  const pd = design.pages[pageId];
  if (!pd?.images?.length) return design;
  let changed = false;
  const images = pd.images.map((image) => {
    const legacyAutomaticMask =
      !image.frameSource &&
      Boolean(image.imageMaskId) &&
      image.imageMaskId === design.defaultImageMaskId;
    if (
      image.kind !== "illustration" ||
      (image.frameSource !== "auto" && !legacyAutomaticMask)
    ) {
      return image;
    }
    const {
      imageMaskId: _imageMaskId,
      corner: _corner,
      frameSource: _frameSource,
      ...plain
    } = image;
    void _imageMaskId;
    void _corner;
    void _frameSource;
    changed = true;
    return plain;
  });
  if (!changed) return design;
  return {
    ...design,
    pages: {
      ...design.pages,
      [pageId]: { ...pd, images },
    },
  };
}
