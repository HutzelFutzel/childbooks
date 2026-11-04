/**
 * Global, admin-managed **landing-page illustrations & photographs**.
 *
 * These are the marketing site's editorial images (hero standing book, open
 * spread bridge, familiar-face spread + thumbnails, how-it-works mascot
 * cutouts, shelf covers, founder portraits, peeking mascots, and pricing
 * product photos) — distinct from the brand kit (`branding.ts`), which owns
 * identity assets (logo/favicon/OG). Each slot is uploaded to world-readable
 * public storage and referenced here by URL, so an admin can swap them either
 * inline on the landing page ("Edit page") or from Admin → Marketing → Homepage
 * without a deploy.
 *
 * Stored at the world-readable `appConfig/siteImages` doc; previous uploads are
 * retained per slot (never deleted on replace) so they can be restored.
 */
import { MAX_ASSET_HISTORY, type BrandAsset } from "./branding";

/** The editable illustration & photo slots on the landing page. */
export type SiteImageSlot =
  // Phase 1 — Hero
  | "hero.standingBook"
  | "hero.openSpread"
  | "hero.main" // legacy slot retained for backwards compatibility
  | "hero.card1" // legacy slot
  | "hero.card2" // legacy slot
  // Phase 2 — A familiar face
  | "familiar.spread"
  | "familiar.thumb1"
  | "familiar.thumb2"
  | "familiar.thumb3"
  // Phase 3 — How it works
  | "how.step1"
  | "how.step2"
  | "how.step3"
  // Phase 4 — Our books
  | "books.cover1"
  | "books.cover2"
  | "books.cover3"
  // Phase 5 — Our story & Customer stories
  | "founder.photo1"
  | "founder.photo2"
  | "founder.photo" // legacy single-founder slot
  | "testimonials.mascots"
  // Phase 6 — Pricing & Closing CTA
  | "pricing.paperback"
  | "pricing.hardcover"
  | "cta.mascots";

export const SITE_IMAGE_SLOTS: SiteImageSlot[] = [
  "hero.standingBook",
  "hero.openSpread",
  "hero.main",
  "hero.card1",
  "hero.card2",
  "familiar.spread",
  "familiar.thumb1",
  "familiar.thumb2",
  "familiar.thumb3",
  "how.step1",
  "how.step2",
  "how.step3",
  "books.cover1",
  "books.cover2",
  "books.cover3",
  "founder.photo1",
  "founder.photo2",
  "founder.photo",
  "testimonials.mascots",
  "pricing.paperback",
  "pricing.hardcover",
  "cta.mascots",
];

export type HomepageSectionId =
  | "hero"
  | "familiar"
  | "how"
  | "books"
  | "story"
  | "pricing";

export interface SiteImageSlotMeta {
  slot: SiteImageSlot;
  section: HomepageSectionId;
  label: string;
  whereUsed: string;
  ratio: string;
  spec: string;
  sizes: string;
  fit: "contain" | "cover";
  transparent?: boolean;
  defaultAlt: string;
  hint: string;
  prompt?: string;
  legacy?: boolean;
}

export const SITE_IMAGE_STYLE_BIBLE = `Children’s picture-book illustration, hand-painted gouache and soft colored pencil on warm cream paper. Gentle golden-hour light, heirloom storybook finish, cozy and calm, not cute-plastic, not 3D, not anime, not photoreal. Palette: cream paper #FDFBF7, terracotta #E04F2E, warm amber, sage green, soft navy, chestnut brown. Soft edges, visible paper grain, no harsh outlines, no glossy plastic, no text, no letters, no watermark, no signature, no border, no frame unless the prompt asks for one.

Cast, keep identical to the reference sheet:
- Pip, a small round hedgehog with warm chestnut spines, cream belly, rosy cheeks, and a chunky knitted terracotta scarf.
- Lumen, a cream rabbit with long soft ears, rosy cheeks, and a tiny oatmeal canvas satchel.
- Bramble, a small orange fox with a cream chest, a bushy tail, and a navy neckerchief.
- A child of about six with wavy chestnut hair, warm medium skin, and a mustard pinafore over a cream shirt. The same child on every page.`;

export const SITE_IMAGE_CHARACTER_SHEET_PROMPT = `Character reference sheet on a warm cream background, four full-body characters standing in a row with even spacing, plus a smaller head study of each above them. Same size, same ground line, facing three-quarters toward the viewer, neutral friendly expressions, feet visible, no overlap.

Left to right: Pip the hedgehog in a terracotta knitted scarf; Lumen the cream rabbit with an oatmeal satchel; Bramble the orange fox with a navy neckerchief; a six-year-old child with wavy chestnut hair and a mustard pinafore.

Flat even lighting so the designs read clearly. Lots of empty cream around them. No scenery, no text, no labels.`;

/** Metadata + generation prompts for the 18 active redesign slots (plus legacy slots). */
export const SITE_IMAGE_SLOT_META: Record<SiteImageSlot, SiteImageSlotMeta> = {
  "hero.standingBook": {
    slot: "hero.standingBook",
    section: "hero",
    label: "Hero standing hardcover",
    whereUsed: "Phase 1 — Hero right column (LCP image)",
    ratio: "7/6",
    spec: "1400×1200 WebP · opaque",
    sizes: "(max-width: 640px) 92vw, (max-width: 1024px) 75vw, 580px",
    fit: "contain",
    defaultAlt:
      "A cream hardcover picture book titled Emma’s Bravest Day, standing open on a sunlit wooden desk beside a small vase of flowers.",
    hint: "Standing hardcover on oak desk. Leave top title band blank and set 'Emma’s Bravest Day' in Fraunces.",
    prompt:
      "A square cream hardcover children’s book standing upright on a pale oak desk, slightly open so a warm illustrated endpaper peeks out. The cover art is a sunlit meadow with the child, Pip, Lumen, and Bramble walking together, small wildflowers, soft sky. Cover title area is a blank cream band at the top — no letters. A linen bookmark ribbon in terracotta hangs from the top. Beside the book: a small ceramic bud vase with three wildflowers, two slim closed books stacked flat, a round wooden pencil cup. Soft window light from the left, shallow depth, cream wall behind. Photographed-as-illustration: the book is a real object, the cover art is painted. No readable words anywhere.",
  },
  "hero.openSpread": {
    slot: "hero.openSpread",
    section: "hero",
    label: "Hero angled open spread",
    whereUsed: "Phase 1 — Overlapping bridge below hero",
    ratio: "16/9",
    spec: "1600×900 WebP · transparent or #FDFBF7",
    sizes: "(max-width: 1024px) 94vw, 860px",
    fit: "contain",
    transparent: true,
    defaultAlt:
      "An open picture book showing a child and animal friends in a sunlit treehouse story.",
    hint: "Angled open book bridging Hero and Familiar Face.",
    prompt:
      "An open children’s picture book lying at a gentle angle, seen from slightly above. Left page: a full painted scene of a cozy treehouse in a flowering tree, the child reading on a cushion, Pip, Lumen, and Bramble beside them, warm late-afternoon light. Right page: the same painting style continuing into a quiet garden path. Text areas are blank cream rectangles, no letters. Thick cream paper, visible gutter, soft shadow under the book on a plain cream surface. No hands. No border.",
  },
  "hero.main": {
    slot: "hero.main",
    section: "hero",
    label: "Hero spread (legacy)",
    whereUsed: "Legacy Hero.tsx",
    ratio: "4/3",
    spec: "1200×900 WebP",
    sizes: "(max-width: 1024px) 100vw, 600px",
    fit: "contain",
    defaultAlt: "Illustrated open storybook spread",
    hint: "Legacy slot kept until Phase 1 replaces Hero.tsx.",
    legacy: true,
  },
  "hero.card1": {
    slot: "hero.card1",
    section: "hero",
    label: "Hero floating card 1 (legacy)",
    whereUsed: "Legacy Hero.tsx",
    ratio: "4/5",
    spec: "400×500 WebP",
    sizes: "128px",
    fit: "contain",
    defaultAlt: "Sample storybook page",
    hint: "Legacy slot kept until Phase 1 replaces Hero.tsx.",
    legacy: true,
  },
  "hero.card2": {
    slot: "hero.card2",
    section: "hero",
    label: "Hero floating card 2 (legacy)",
    whereUsed: "Legacy Hero.tsx",
    ratio: "4/5",
    spec: "400×500 WebP",
    sizes: "128px",
    fit: "contain",
    defaultAlt: "Sample storybook page",
    hint: "Legacy slot kept until Phase 1 replaces Hero.tsx.",
    legacy: true,
  },
  "familiar.spread": {
    slot: "familiar.spread",
    section: "familiar",
    label: "Familiar face open spread",
    whereUsed: "Phase 2 — Left column open book",
    ratio: "4/3",
    spec: "1400×1050 WebP · opaque",
    sizes: "(max-width: 1024px) 92vw, 620px",
    fit: "contain",
    defaultAlt:
      "An open storybook spread of a child and three animal friends outside a storybook house.",
    hint: "Top-down open spread; also serves as crop source for the 3 thumbnails.",
    prompt:
      "Open picture book lying flat, viewed from above, both pages fully visible. Left page: the child and Pip on a doorstep of a warm cottage, looking toward a starry window. Right page: Lumen and Bramble in a flower garden with the cottage behind them. Same characters as the reference sheet. Blank cream text boxes, no letters. Soft shadow in the gutter only. Cream table, no other props.",
  },
  "familiar.thumb1": {
    slot: "familiar.thumb1",
    section: "familiar",
    label: "Feature thumb 1 — Child likeness",
    whereUsed: "Phase 2 — Card 1 thumbnail",
    ratio: "4/3",
    spec: "640×480 WebP · crop or vignette",
    sizes: "96px",
    fit: "cover",
    defaultAlt: "Close portrait of the child from the storybook, rosy and calm.",
    hint: "Prefer cropping directly from familiar.spread so the face matches.",
    prompt:
      "Head-and-shoulders portrait of the child from the open spread, gentle smile, mustard pinafore visible, soft garden behind, on a warm cream square, no text.",
  },
  "familiar.thumb2": {
    slot: "familiar.thumb2",
    section: "familiar",
    label: "Feature thumb 2 — Consistent characters",
    whereUsed: "Phase 2 — Card 2 thumbnail",
    ratio: "4/3",
    spec: "640×480 WebP · crop or vignette",
    sizes: "96px",
    fit: "cover",
    defaultAlt: "Pip, Lumen, and Bramble together in the same painted style.",
    hint: "Prefer cropping from familiar.spread.",
    prompt:
      "Pip, Lumen, and Bramble sitting together, full faces visible, no child, same painted style as the open spread, no text.",
  },
  "familiar.thumb3": {
    slot: "familiar.thumb3",
    section: "familiar",
    label: "Feature thumb 3 — Storybook print",
    whereUsed: "Phase 2 — Card 3 thumbnail",
    ratio: "4/3",
    spec: "640×480 WebP · crop or vignette",
    sizes: "96px",
    fit: "cover",
    defaultAlt: "A small storybook landscape with cottage, garden, and warm sky.",
    hint: "Prefer cropping the cottage & sky from familiar.spread.",
    prompt:
      "Wide cottage-and-garden landscape, no close-up faces, same golden-hour light as the open spread, no text.",
  },
  "how.step1": {
    slot: "how.step1",
    section: "how",
    label: "Step 01 — Pip writing",
    whereUsed: "Phase 3 — How it works column 1",
    ratio: "6/5",
    spec: "900×750 WebP · transparent alpha",
    sizes: "(max-width: 768px) 240px, 320px",
    fit: "contain",
    transparent: true,
    defaultAlt: "Pip the hedgehog writing in a small notebook with a pencil.",
    hint: "Generate on pure white, remove background, export alpha WebP.",
    prompt:
      "Pip the hedgehog alone, sitting, writing in a small cream notebook with a short pencil. Terracotta scarf. Isolated on a solid pure white background. Full body visible, centered, soft contact shadow only. No desk, no scenery, no text, no other characters.",
  },
  "how.step2": {
    slot: "how.step2",
    section: "how",
    label: "Step 02 — Lumen with portrait book",
    whereUsed: "Phase 3 — How it works column 2",
    ratio: "6/5",
    spec: "900×750 WebP · transparent alpha",
    sizes: "(max-width: 768px) 240px, 320px",
    fit: "contain",
    transparent: true,
    defaultAlt: "Lumen the rabbit holding an open picture book that shows the child’s portrait.",
    hint: "Generate on pure white, remove background, export alpha WebP.",
    prompt:
      "Lumen the rabbit alone, standing, holding an open picture book toward the viewer. The visible page is a simple painted portrait of the child, no letters. Oatmeal satchel at the hip. Isolated on a solid pure white background. Full body visible, soft contact shadow only. No scenery, no text, no other characters.",
  },
  "how.step3": {
    slot: "how.step3",
    section: "how",
    label: "Step 03 — Bramble tying book stack",
    whereUsed: "Phase 3 — How it works column 3",
    ratio: "6/5",
    spec: "900×750 WebP · transparent alpha",
    sizes: "(max-width: 768px) 240px, 320px",
    fit: "contain",
    transparent: true,
    defaultAlt: "Bramble the fox tying a ribbon around a small stack of picture books.",
    hint: "Generate on pure white, remove background, export alpha WebP.",
    prompt:
      "Bramble the fox alone, sitting, tying a terracotta ribbon around a stack of three cream picture books. Navy neckerchief. Isolated on a solid pure white background. Full body and the book stack visible, soft contact shadow only. No gift wrap pattern, no scenery, no text, no other characters.",
  },
  "books.cover1": {
    slot: "books.cover1",
    section: "books",
    label: "Shelf cover 1 — Night sky",
    whereUsed: "Phase 4 — Our books shelf (left)",
    ratio: "1/1",
    spec: "1000×1000 WebP · flat square cover",
    sizes: "(max-width: 768px) 82vw, 340px",
    fit: "cover",
    defaultAlt:
      "Picture-book cover of a child and animal friends under a night sky, searching for a missing star.",
    hint: "Flat square cover. Title 'Oliver and the Missing Star' is rendered in HTML or set afterwards.",
    prompt:
      "Square picture-book cover illustration, full bleed. Night meadow, deep indigo sky, one bright missing gap among soft stars. The child, Pip, Lumen, and Bramble looking up, curious and calm, not scared. Firefly light, cream wildflowers. Blank cream title band across the bottom. No letters, no logo, no barcode.",
  },
  "books.cover2": {
    slot: "books.cover2",
    section: "books",
    label: "Shelf cover 2 — Sunny hills",
    whereUsed: "Phase 4 — Our books shelf (center)",
    ratio: "1/1",
    spec: "1000×1000 WebP · flat square cover",
    sizes: "(max-width: 768px) 82vw, 340px",
    fit: "cover",
    defaultAlt:
      "Picture-book cover of a child and animal friends starting a sunny walk toward a distant castle.",
    hint: "Flat square cover. Title 'Sophia’s Big Adventure' is rendered in HTML or set afterwards.",
    prompt:
      "Square picture-book cover illustration, full bleed. Bright morning, rolling green hills, a tiny faraway castle, wildflowers. The child with a small satchel walking ahead, Pip, Lumen, and Bramble alongside, joyful but quiet. Blank cream title band across the bottom. No letters, no logo, no barcode.",
  },
  "books.cover3": {
    slot: "books.cover3",
    section: "books",
    label: "Shelf cover 3 — Coastal lighthouse",
    whereUsed: "Phase 4 — Our books shelf (right)",
    ratio: "1/1",
    spec: "1000×1000 WebP · flat square cover",
    sizes: "(max-width: 768px) 82vw, 340px",
    fit: "cover",
    defaultAlt:
      "Picture-book cover of a child and animal friends beside a coastal lighthouse at golden hour.",
    hint: "Flat square cover. Title 'Noah Makes a Difference' is rendered in HTML or set afterwards.",
    prompt:
      "Square picture-book cover illustration, full bleed. Coastal path, warm lighthouse, gentle sea, late golden light. The child and Pip, Lumen, and Bramble helping a small boat of flowers toward the path, kind and unhurried. Blank cream title band across the bottom. No letters, no logo, no barcode.",
  },
  "founder.photo1": {
    slot: "founder.photo1",
    section: "story",
    label: "Founder 1 portrait (David)",
    whereUsed: "Phase 5 — Our story left frame",
    ratio: "4/5",
    spec: "800×1000 WebP · real photograph",
    sizes: "(max-width: 640px) 42vw, 220px",
    fit: "cover",
    defaultAlt: "Portrait of David, co-founder of Childbook Studio.",
    hint: "Real photograph (do not AI-generate). Face in upper half, warm neutral wall.",
  },
  "founder.photo2": {
    slot: "founder.photo2",
    section: "story",
    label: "Founder 2 portrait (Sarah)",
    whereUsed: "Phase 5 — Our story right frame",
    ratio: "4/5",
    spec: "800×1000 WebP · real photograph",
    sizes: "(max-width: 640px) 42vw, 220px",
    fit: "cover",
    defaultAlt: "Portrait of Sarah, co-founder of Childbook Studio.",
    hint: "Real photograph (do not AI-generate). Face in upper half, warm neutral wall.",
  },
  "founder.photo": {
    slot: "founder.photo",
    section: "story",
    label: "Founder photo (legacy single)",
    whereUsed: "Legacy FounderStory.tsx",
    ratio: "1/1",
    spec: "800×800 WebP",
    sizes: "128px",
    fit: "cover",
    defaultAlt: "Founder portrait",
    hint: "Legacy single-founder portrait slot.",
    legacy: true,
  },
  "testimonials.mascots": {
    slot: "testimonials.mascots",
    section: "story",
    label: "Customer stories peeking mascots",
    whereUsed: "Phase 5 — Peeking over the Customer Stories rule",
    ratio: "2/1",
    spec: "900×450 WebP · transparent alpha",
    sizes: "(max-width: 640px) 160px, 260px",
    fit: "contain",
    transparent: true,
    defaultAlt: "Pip, Lumen, and Bramble peeking over the edge of the page.",
    hint: "Lower bodies cropped by the bottom edge so their paws rest on the divider rule.",
    prompt:
      "Pip, Lumen, and Bramble in a row, peeking up over an invisible bottom edge. Only heads, shoulders, and front paws visible; bodies continue past the bottom of the frame and are cropped. They look toward the viewer, calm smiles. A little space between them. Isolated on a solid pure white background. No scenery, no text, no ground line.",
  },
  "pricing.paperback": {
    slot: "pricing.paperback",
    section: "pricing",
    label: "Pricing — Paperback photo",
    whereUsed: "Phase 6 — Paperback card",
    ratio: "10/7",
    spec: "1000×700 WebP · opaque",
    sizes: "(max-width: 640px) 90vw, (max-width: 1024px) 45vw, 320px",
    fit: "cover",
    defaultAlt: "Hands holding an open paperback picture book in a sunny room.",
    hint: "Warm lifestyle photo/illustration of a flexible paperback.",
    prompt:
      "A pair of adult hands with warm medium skin holding an open paperback picture book above a soft linen lap. The pages show a painted picnic scene with the child, Pip, Lumen, and Bramble, blank text areas, no letters. The book is clearly a flexible paperback, not a thick hardcover. Natural window light, cream interior, shallow depth. No face of the adult, no readable words.",
  },
  "pricing.hardcover": {
    slot: "pricing.hardcover",
    section: "pricing",
    label: "Pricing — Hardcover photo",
    whereUsed: "Phase 6 — Hardcover card",
    ratio: "10/7",
    spec: "1000×700 WebP · opaque",
    sizes: "(max-width: 640px) 90vw, (max-width: 1024px) 45vw, 320px",
    fit: "cover",
    defaultAlt: "A cream hardcover picture book standing on a wooden shelf in warm light.",
    hint: "Warm photo/illustration of a standing keepsake hardcover.",
    prompt:
      "A square cream hardcover standing upright on a pale oak shelf, one book only. Cover painting: the child, Pip, Lumen, and Bramble on a hill at sunrise, hopeful and quiet. Blank cream title band. A little shelf visible above and below, soft shadow. No other books, no letters, no hands.",
  },
  "cta.mascots": {
    slot: "cta.mascots",
    section: "pricing",
    label: "Closing CTA peeking mascots",
    whereUsed: "Phase 6 — Bottom-right of terracotta CTA banner",
    ratio: "2/1",
    spec: "900×450 WebP · transparent alpha",
    sizes: "(max-width: 640px) 176px, 280px",
    fit: "contain",
    transparent: true,
    defaultAlt: "Pip, Lumen, and Bramble peeking up from the corner of the banner.",
    hint: "Can reuse testimonials.mascots until a dedicated closer group is uploaded.",
    prompt:
      "Pip, Lumen, and Bramble grouped closer together on the right side of a wide frame, peeking up, cropped at the bottom edge. Pip slightly in front, Lumen and Bramble tucked behind. Isolated on a solid pure white background. No scenery, no text. Leave the left half of the frame empty.",
  },
};

export function isSiteImageSlot(v: unknown): v is SiteImageSlot {
  return typeof v === "string" && (SITE_IMAGE_SLOTS as string[]).includes(v);
}

export interface SiteImagesConfig {
  version: 1;
  /** slotId → current image. */
  images: Partial<Record<SiteImageSlot, BrandAsset>>;
  /** slotId → previous versions (newest first). */
  history: Partial<Record<SiteImageSlot, BrandAsset[]>>;
}

export function createDefaultSiteImagesConfig(): SiteImagesConfig {
  return { version: 1, images: {}, history: {} };
}

// Firestore rejects `undefined` field values, so optional fields are only
// included when actually present (mirrors branding's normalizeAsset).
function normalizeAsset(input: unknown): BrandAsset | null {
  const a = input as Partial<BrandAsset> | null | undefined;
  if (!a || typeof a.imageUrl !== "string" || !a.imageUrl) return null;
  const asset: BrandAsset = {
    imageUrl: a.imageUrl,
    updatedAt: typeof a.updatedAt === "number" ? a.updatedAt : Date.now(),
  };
  if (typeof a.storagePath === "string") asset.storagePath = a.storagePath;
  if (typeof a.alt === "string") asset.alt = a.alt.slice(0, 300);
  return asset;
}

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

export function normalizeSiteImagesConfig(input: unknown): SiteImagesConfig {
  const out = createDefaultSiteImagesConfig();
  if (!input || typeof input !== "object") return out;
  const cfg = input as Partial<SiteImagesConfig>;
  const images = (cfg.images ?? {}) as Record<string, unknown>;
  const history = (cfg.history ?? {}) as Record<string, unknown>;
  for (const slot of SITE_IMAGE_SLOTS) {
    const asset = normalizeAsset(images[slot]);
    if (asset) out.images[slot] = asset;
    const list = normalizeAssetList(history[slot]);
    if (list.length > 0) out.history[slot] = list;
  }
  return out;
}
