/**
 * Global, admin-managed **branding** — the brand kit for the whole product.
 *
 * Owns the visual identity that appears across the marketing site, the studio
 * top bar, public share pages, and social/SEO metadata: the brand name +
 * tagline, the logo set (light/dark), the square icon, the favicon source, the
 * social share (OG) image, the brand colors, the share watermark, and the
 * backcover logo.
 *
 * Every image asset is uploaded to world-readable public storage and referenced
 * here by URL, so any of them can be swapped from the admin UI without a deploy.
 * Stored at the world-readable `appConfig/branding` doc and read live by the
 * client, the studio, and the server (landing metadata + favicon + JSON-LD).
 *
 * Whether a given shared book actually shows the (removable) share watermark is
 * a per-book flag denormalized at publish time from the publisher's plan
 * entitlement (`removeWatermark`); this config only owns that asset + its
 * appearance. The backcover logo has no such entitlement — see
 * {@link BrandingConfig.backCoverLogo}.
 */
export interface BrandingWatermark {
  /** Public URL of the uploaded watermark asset (SVG preferred). */
  imageUrl: string;
  /** Storage path, so the backend can replace/delete the old file. */
  storagePath?: string;
  /** Overlay opacity, 0..1. */
  opacity: number;
  /** Fraction of the page width the mark spans, 0.05..1. */
  scale: number;
  updatedAt: number;
}

/** A single uploaded brand image (logo, icon, favicon, social image, …). */
export interface BrandAsset {
  /** Public URL of the uploaded asset. */
  imageUrl: string;
  /** Storage path, so the backend can replace/delete the old file. */
  storagePath?: string;
  /** Alt/description text (used for the social image + accessibility). */
  alt?: string;
  /**
   * Intrinsic height÷width of the uploaded file. Used by the backcover logo
   * print guide (and anywhere else that needs the asset's true shape) so the
   * editor doesn't have to re-load the image just to measure it.
   */
  aspect?: number;
  updatedAt: number;
}

/** The uploadable brand-image slots (everything except the watermark, which
 *  has its own appearance controls).
 *
 *  `defaultCover*` are the fallback book covers shown in the studio (e.g. the
 *  library) before a project has generated its own cover art. They come in a
 *  square and a wide (landscape) variant so the fallback matches the book's
 *  format; {@link defaultCoverAsset} picks the right one by aspect. */
export type BrandAssetSlot =
  | "logo"
  | "logoDark"
  | "icon"
  | "favicon"
  | "ogImage"
  | "defaultCoverFront"
  | "defaultCoverBack"
  | "defaultCoverFrontWide"
  | "defaultCoverBackWide"
  | "defaultCoverFrontPortrait"
  | "defaultCoverBackPortrait"
  | "backCoverLogo"
  | "guideAvatar"
  | "guidePoseIdle"
  | "guidePoseListening"
  | "guidePoseThinking"
  | "guidePoseWriting"
  | "guidePoseDrawing"
  | "guidePoseCelebrating"
  | "guidePoseOops"
  | "guidePoseMotionIdle"
  | "guidePoseMotionListening"
  | "guidePoseMotionThinking"
  | "guidePoseMotionWriting"
  | "guidePoseMotionDrawing"
  | "guidePoseMotionCelebrating"
  | "guidePoseMotionOops"
  | "contactMascot"
  | "affiliateMascot"
  | "footerMascotRight";

export const BRAND_ASSET_SLOTS: BrandAssetSlot[] = [
  "logo",
  "logoDark",
  "icon",
  "favicon",
  "ogImage",
  "defaultCoverFront",
  "defaultCoverBack",
  "defaultCoverFrontWide",
  "defaultCoverBackWide",
  "defaultCoverFrontPortrait",
  "defaultCoverBackPortrait",
  "backCoverLogo",
  "guideAvatar",
  "guidePoseIdle",
  "guidePoseListening",
  "guidePoseThinking",
  "guidePoseWriting",
  "guidePoseDrawing",
  "guidePoseCelebrating",
  "guidePoseOops",
  "guidePoseMotionIdle",
  "guidePoseMotionListening",
  "guidePoseMotionThinking",
  "guidePoseMotionWriting",
  "guidePoseMotionDrawing",
  "guidePoseMotionCelebrating",
  "guidePoseMotionOops",
  "contactMascot",
  "affiliateMascot",
  "footerMascotRight",
];

/** Brand colors (hex). `primary` also drives the browser theme color. */
export interface BrandColors {
  primary: string;
  accent: string;
}

export interface BrandingConfig {
  version: 1;
  /** Brand / product name shown in the nav, top bar, footer, and metadata. */
  brandName: string;
  /** Short tagline shown under the name in the top bar. */
  tagline: string;
  /** Primary logo for light backgrounds (nav / top bar / footer). */
  logo: BrandAsset | null;
  /** Logo variant for dark backgrounds (e.g. the CTA band). */
  logoDark: BrandAsset | null;
  /** Square mark / app icon. */
  icon: BrandAsset | null;
  /** Favicon source (SVG or a 512px PNG); referenced by the metadata `icons`. */
  favicon: BrandAsset | null;
  /** Social share (Open Graph / Twitter) image, ~1200×630. */
  ogImage: BrandAsset | null;
  /** Fallback front cover for square books with no generated cover yet. */
  defaultCoverFront: BrandAsset | null;
  /** Fallback back cover for square books with no generated cover yet. */
  defaultCoverBack: BrandAsset | null;
  /** Fallback front cover for landscape (wide) books. */
  defaultCoverFrontWide: BrandAsset | null;
  /** Fallback back cover for landscape (wide) books. */
  defaultCoverBackWide: BrandAsset | null;
  /** Fallback front cover for portrait (tall) books. */
  defaultCoverFrontPortrait: BrandAsset | null;
  /** Fallback back cover for portrait (tall) books. */
  defaultCoverBackPortrait: BrandAsset | null;
  /**
   * The permanent backcover logo — stamped bottom-left on every printed book's
   * back panel and every ebook's back cover page at render time. Unlike
   * {@link watermark} (the share watermark), this one has no opacity/scale
   * knobs and no entitlement to remove it: it's baked into the print/ebook PDF
   * on the server, so nothing the customer does in the studio can take it off.
   */
  backCoverLogo: BrandAsset | null;
  /** Profile picture of the guide character in the Chat studio. */
  guideAvatar: BrandAsset | null;
  /**
   * Full-body poses of the guide character, one per state of the Chat studio
   * (see `core/guide/poses.ts` for what each one shows and the image spec).
   * Any pose left empty falls back to the idle pose, then to the avatar.
   */
  guidePoseIdle: BrandAsset | null;
  guidePoseListening: BrandAsset | null;
  guidePoseThinking: BrandAsset | null;
  guidePoseWriting: BrandAsset | null;
  guidePoseDrawing: BrandAsset | null;
  guidePoseCelebrating: BrandAsset | null;
  guidePoseOops: BrandAsset | null;
  /** Optional animated WebP loops of the poses; the still pose is the fallback. */
  guidePoseMotionIdle: BrandAsset | null;
  guidePoseMotionListening: BrandAsset | null;
  guidePoseMotionThinking: BrandAsset | null;
  guidePoseMotionWriting: BrandAsset | null;
  guidePoseMotionDrawing: BrandAsset | null;
  guidePoseMotionCelebrating: BrandAsset | null;
  guidePoseMotionOops: BrandAsset | null;
  /**
   * Mascot illustration shown on the Contact modal & `/contact` correspondence
   * card (defaults to the built-in Hugo hedgehog SVG placeholder when null).
   */
  contactMascot: BrandAsset | null;
  /**
   * Character that rides the inked "How it works" line on `/affiliates`
   * (falls back to {@link contactMascot}, then the built-in Hugo SVG).
   */
  affiliateMascot: BrandAsset | null;
  /** Character peeking over the footer colophon rule (defaults to Scout the Squirrel SVG). */
  footerMascotRight: BrandAsset | null;
  /**
   * Fixed edge of {@link backCoverLogo}, in centimetres. Landscape logos
   * (wider than tall) get this as their *height*; portrait / square logos get
   * this as their *width* — the other edge follows the file's own aspect
   * ratio. Admin-configurable (Marketing → Branding); see
   * {@link DEFAULT_BACK_COVER_LOGO_SIZE_CM} for the shipped default and
   * `backCoverLogoSizeIn` (core/book/format.ts) for how it's applied.
   */
  backCoverLogoSizeCm: number;
  /** Brand colors. */
  colors: BrandColors;
  /** The share watermark, or null when none is configured. */
  watermark: BrandingWatermark | null;
  /** Previous versions of each image asset (newest first). Uploaded files are
   *  never deleted on replace — the old one moves here so it can be restored. */
  assetHistory: Partial<Record<BrandAssetSlot, BrandAsset[]>>;
  /** Previous watermark versions (newest first). */
  watermarkHistory: BrandingWatermark[];
}

/** Max retained previous versions per slot. */
export const MAX_ASSET_HISTORY = 20;

/** Shipped default for {@link BrandingConfig.backCoverLogoSizeCm}. */
export const DEFAULT_BACK_COVER_LOGO_SIZE_CM = 2;
/** Admin-configurable range for {@link BrandingConfig.backCoverLogoSizeCm}. */
export const MIN_BACK_COVER_LOGO_SIZE_CM = 0.5;
export const MAX_BACK_COVER_LOGO_SIZE_CM = 8;

export function createDefaultBrandingConfig(): BrandingConfig {
  return {
    version: 1,
    brandName: "Childbook Studio",
    tagline: "AI picture-book generator",
    logo: null,
    logoDark: null,
    icon: null,
    favicon: null,
    ogImage: null,
    defaultCoverFront: null,
    defaultCoverBack: null,
    defaultCoverFrontWide: null,
    defaultCoverBackWide: null,
    defaultCoverFrontPortrait: null,
    defaultCoverBackPortrait: null,
    backCoverLogo: null,
    guideAvatar: null,
    guidePoseIdle: null,
    guidePoseListening: null,
    guidePoseThinking: null,
    guidePoseWriting: null,
    guidePoseDrawing: null,
    guidePoseCelebrating: null,
    guidePoseOops: null,
    guidePoseMotionIdle: null,
    guidePoseMotionListening: null,
    guidePoseMotionThinking: null,
    guidePoseMotionWriting: null,
    guidePoseMotionDrawing: null,
    guidePoseMotionCelebrating: null,
    guidePoseMotionOops: null,
    contactMascot: null,
    affiliateMascot: null,
    footerMascotRight: null,
    backCoverLogoSizeCm: DEFAULT_BACK_COVER_LOGO_SIZE_CM,
    colors: { primary: "#f96a4d", accent: "#f79b04" },
    watermark: null,
    assetHistory: {},
    watermarkHistory: [],
  };
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  return typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function str(v: unknown, fallback: string, max = 2000): string {
  return typeof v === "string" ? v.slice(0, max) : fallback;
}

function hex(v: unknown, fallback: string): string {
  return typeof v === "string" && /^#[0-9a-fA-F]{3,8}$/.test(v) ? v : fallback;
}

// Firestore rejects `undefined` field values, so optional fields are only
// included when actually present (never written as `undefined`).
function normalizeAsset(input: unknown): BrandAsset | null {
  const a = input as Partial<BrandAsset> | null | undefined;
  if (!a || typeof a.imageUrl !== "string" || !a.imageUrl) return null;
  const asset: BrandAsset = {
    imageUrl: a.imageUrl,
    updatedAt: typeof a.updatedAt === "number" ? a.updatedAt : Date.now(),
  };
  if (typeof a.storagePath === "string") asset.storagePath = a.storagePath;
  if (typeof a.alt === "string") asset.alt = a.alt.slice(0, 300);
  if (typeof a.aspect === "number" && Number.isFinite(a.aspect) && a.aspect > 0) {
    // Cap absurd ratios so a bad measurement can't blow up layout.
    asset.aspect = Math.min(8, Math.max(0.05, a.aspect));
  }
  return asset;
}

function normalizeWatermark(input: unknown): BrandingWatermark | null {
  const w = input as Partial<BrandingWatermark> | null | undefined;
  if (!w || typeof w.imageUrl !== "string" || !w.imageUrl) return null;
  const mark: BrandingWatermark = {
    imageUrl: w.imageUrl,
    opacity: clamp(w.opacity, 0, 1, 0.5),
    scale: clamp(w.scale, 0.05, 1, 0.25),
    updatedAt: typeof w.updatedAt === "number" ? w.updatedAt : Date.now(),
  };
  if (typeof w.storagePath === "string") mark.storagePath = w.storagePath;
  return mark;
}

/** Normalize a version list: drop invalid/duplicate (by storagePath) entries, cap length. */
function normalizeAssetList(input: unknown): BrandAsset[] {
  if (!Array.isArray(input)) return [];
  const out: BrandAsset[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    const a = normalizeAsset(item);
    if (!a?.storagePath || seen.has(a.storagePath)) continue;
    seen.add(a.storagePath);
    out.push(a);
    if (out.length >= MAX_ASSET_HISTORY) break;
  }
  return out;
}

function normalizeAssetHistory(input: unknown): Partial<Record<BrandAssetSlot, BrandAsset[]>> {
  const out: Partial<Record<BrandAssetSlot, BrandAsset[]>> = {};
  if (!input || typeof input !== "object") return out;
  const rec = input as Record<string, unknown>;
  for (const slot of BRAND_ASSET_SLOTS) {
    const list = normalizeAssetList(rec[slot]);
    if (list.length > 0) out[slot] = list;
  }
  return out;
}

function normalizeWatermarkList(input: unknown): BrandingWatermark[] {
  if (!Array.isArray(input)) return [];
  const out: BrandingWatermark[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    const w = normalizeWatermark(item);
    if (!w?.storagePath || seen.has(w.storagePath)) continue;
    seen.add(w.storagePath);
    out.push(w);
    if (out.length >= MAX_ASSET_HISTORY) break;
  }
  return out;
}

export function normalizeBrandingConfig(input: unknown): BrandingConfig {
  const d = createDefaultBrandingConfig();
  const b = (input ?? {}) as Partial<BrandingConfig>;
  const colors = (b.colors ?? {}) as Partial<BrandColors>;
  return {
    version: 1,
    brandName: str(b.brandName, d.brandName, 200),
    tagline: str(b.tagline, d.tagline, 200),
    logo: normalizeAsset(b.logo),
    logoDark: normalizeAsset(b.logoDark),
    icon: normalizeAsset(b.icon),
    favicon: normalizeAsset(b.favicon),
    ogImage: normalizeAsset(b.ogImage),
    defaultCoverFront: normalizeAsset(b.defaultCoverFront),
    defaultCoverBack: normalizeAsset(b.defaultCoverBack),
    defaultCoverFrontWide: normalizeAsset(b.defaultCoverFrontWide),
    defaultCoverBackWide: normalizeAsset(b.defaultCoverBackWide),
    defaultCoverFrontPortrait: normalizeAsset(b.defaultCoverFrontPortrait),
    defaultCoverBackPortrait: normalizeAsset(b.defaultCoverBackPortrait),
    backCoverLogo: normalizeAsset(b.backCoverLogo),
    guideAvatar: normalizeAsset(b.guideAvatar),
    guidePoseIdle: normalizeAsset(b.guidePoseIdle),
    guidePoseListening: normalizeAsset(b.guidePoseListening),
    guidePoseThinking: normalizeAsset(b.guidePoseThinking),
    guidePoseWriting: normalizeAsset(b.guidePoseWriting),
    guidePoseDrawing: normalizeAsset(b.guidePoseDrawing),
    guidePoseCelebrating: normalizeAsset(b.guidePoseCelebrating),
    guidePoseOops: normalizeAsset(b.guidePoseOops),
    guidePoseMotionIdle: normalizeAsset(b.guidePoseMotionIdle),
    guidePoseMotionListening: normalizeAsset(b.guidePoseMotionListening),
    guidePoseMotionThinking: normalizeAsset(b.guidePoseMotionThinking),
    guidePoseMotionWriting: normalizeAsset(b.guidePoseMotionWriting),
    guidePoseMotionDrawing: normalizeAsset(b.guidePoseMotionDrawing),
    guidePoseMotionCelebrating: normalizeAsset(b.guidePoseMotionCelebrating),
    guidePoseMotionOops: normalizeAsset(b.guidePoseMotionOops),
    contactMascot: normalizeAsset(b.contactMascot),
    affiliateMascot: normalizeAsset(b.affiliateMascot),
    footerMascotRight: normalizeAsset(b.footerMascotRight),
    backCoverLogoSizeCm: clamp(
      b.backCoverLogoSizeCm,
      MIN_BACK_COVER_LOGO_SIZE_CM,
      MAX_BACK_COVER_LOGO_SIZE_CM,
      d.backCoverLogoSizeCm,
    ),
    colors: {
      primary: hex(colors.primary, d.colors.primary),
      accent: hex(colors.accent, d.colors.accent),
    },
    watermark: normalizeWatermark(b.watermark),
    assetHistory: normalizeAssetHistory(b.assetHistory),
    watermarkHistory: normalizeWatermarkList(b.watermarkHistory),
  };
}

/** Aspect at/below which a book counts as "portrait" (tall) for cover fallback. */
const PORTRAIT_ASPECT_THRESHOLD = 0.85;
/** Aspect at/above which a book counts as "wide" (landscape) for cover fallback. */
const WIDE_ASPECT_THRESHOLD = 1.15;

/**
 * Pick the fallback cover for a book of the given aspect, choosing the portrait,
 * square, or wide variant by shape. Format-agnostic: it buckets by aspect rather
 * than by any specific product, so new formats sharing an aspect just work.
 * Falls back to whichever variant is configured (square first, as the universal
 * default) if the exact shape isn't uploaded.
 */
export function defaultCoverAsset(
  branding: BrandingConfig,
  aspect: number,
  face: "front" | "back",
): BrandAsset | null {
  const shape =
    aspect <= PORTRAIT_ASPECT_THRESHOLD ? "portrait" : aspect >= WIDE_ASPECT_THRESHOLD ? "wide" : "square";
  if (face === "front") {
    const exact =
      shape === "wide"
        ? branding.defaultCoverFrontWide
        : shape === "portrait"
          ? branding.defaultCoverFrontPortrait
          : branding.defaultCoverFront;
    return (
      exact ??
      branding.defaultCoverFront ??
      branding.defaultCoverFrontWide ??
      branding.defaultCoverFrontPortrait
    );
  }
  const exact =
    shape === "wide"
      ? branding.defaultCoverBackWide
      : shape === "portrait"
        ? branding.defaultCoverBackPortrait
        : branding.defaultCoverBack;
  return (
    exact ?? branding.defaultCoverBack ?? branding.defaultCoverBackWide ?? branding.defaultCoverBackPortrait
  );
}
