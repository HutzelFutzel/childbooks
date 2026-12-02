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

export const SITE_IMAGE_STYLE_BIBLE = `STYLE & MEDIUM:
Award-winning children’s picture-book illustration, hand-painted traditional gouache, watercolor wash, and soft colored-pencil linework on cold-press cream cotton paper (#FDFBF7). Warm golden-hour studio lighting, tactile paper tooth, gentle hand-drawn dark-sepia pencil outlines, soft organic brushwork. Cozy, timeless European heirloom storybook aesthetic (classic Beatrix Potter and Brambly Hedge warmth combined with modern indie editorial picture books).
STRICT NEGATIVES: NO glossy 3D Pixar/Disney plastic rendering, NO harsh black vector outlines, NO neon oversaturation, NO anime, NO cheap clip-art, NO AI-garbled text or gibberish letters, NO watermarks, NO picture frames or borders.

OFFICIAL CHILDBOOK STUDIO CAST (keep 100% consistent with the character reference sheet):
- HUGO (Primary Mascot — Hedgehog): Small plump round hedgehog with dark charcoal-brown spiky quills, a soft warm cream face and round belly, rosy coral cheeks, small rounded tan ears, and a signature coral-orange wooden pencil/crayon tucked behind his left ear.
- OTTO / SCOTT (Studio Companion — Otter): Sleek, cheerful golden-tan river otter standing upright on hind legs, with a long cream-colored chest and belly patch, dark button nose, whisker dots, a long tapered otter tail, and a chunky ribbed coral-red knitted beanie hat perched on top of his head.
- MOMO (Archive Keeper — Mole): Plump, gentle velvety plum-taupe mole with a soft cream oval belly, pale pink snout and wide digging paws, squinting kindly behind round coral-red eyeglasses, wearing a cozy mustard-yellow knitted scarf wrapped around the neck.
- SCOUT (Studio Gatherer — Squirrel): Bright russet-orange red squirrel with tufted ear tips, a wide cream cheek-and-belly patch, a huge curling bushy tail with a cream tip, wearing a cozy teal-blue knitted scarf.
- EMMA (The Child Hero): A six-year-old child with warm medium skin, rosy cheeks, shoulder-length wavy chestnut-brown hair, expressive dark eyes, wearing a mustard-gold linen pinafore dress over a soft cream long-sleeve shirt.`;

export const SITE_IMAGE_CHARACTER_SHEET_PROMPT = `SUBJECT & COMPOSITION:
Full-body character turnaround & lineup reference sheet on a clean, unblemished warm cream paper background (#FDFBF7). Five characters standing side-by-side in a single horizontal row on the same ground line, evenly spaced with generous empty cream margin around each figure so they never overlap. Above each full-body character is a smaller close-up head-and-shoulders expression study.

Left to right order:
1. HUGO the plump hedgehog (dark charcoal quills, cream belly, rosy cheeks, coral pencil tucked behind ear).
2. OTTO (Scott) the upright golden-tan otter (long cream belly, ribbed coral-red knitted beanie hat, cheerful wave).
3. MOMO the plump plum-taupe mole (round coral-red glasses, mustard-yellow knitted scarf, pink paws).
4. SCOUT the russet-orange squirrel (tufted ears, teal-blue knitted scarf, big bushy tail with cream tip).
5. EMMA the six-year-old child (wavy chestnut hair, mustard pinafore over cream shirt, barefoot or simple brown Mary Janes).

LIGHTING & OUTPUT SPEC:
Flat, even studio lighting so every color, scarf, hat, glasses frame, and proportion reads with 100% clarity. Square 1:1 aspect ratio, 2048×2048 px master reference. ZERO text labels, ZERO letters, ZERO numbers, ZERO scenery.`;

/** Metadata + generation prompts for the 18 active redesign slots (plus legacy slots). */
export const SITE_IMAGE_SLOT_META: Record<SiteImageSlot, SiteImageSlotMeta> = {
  "hero.standingBook": {
    slot: "hero.standingBook",
    section: "hero",
    label: "Hero standing hardcover",
    whereUsed: "Phase 1 — Hero right column (LCP image)",
    ratio: "7/6",
    spec: "1400×1200 WebP (q85) · opaque",
    sizes: "(max-width: 640px) 92vw, (max-width: 1024px) 75vw, 580px",
    fit: "contain",
    defaultAlt:
      "A cream hardcover picture book titled Emma’s Bravest Day standing on a sunlit wooden desk beside a small vase of wildflowers, featuring Hugo, Otto, Momo, and Scout.",
    hint: "Standing hardcover on oak desk. Leave top title band blank and set 'Emma’s Bravest Day' in Fraunces.",
    prompt:
      "Editorial tabletop product photograph combined with hand-painted storybook cover art. A thick, square heirloom hardcover children’s book stands upright at a slight 12-degree angle on a pale natural oak wooden desk. The book is slightly ajar so a glimpse of warm cream paper pages and a terracotta linen bookmark ribbon peek out. Front cover artwork: a sunlit meadow with a storybook castle on a distant hill; in the foreground, Emma (six-year-old child in mustard pinafore) stands happily with Hugo the hedgehog (coral pencil behind ear), Otto/Scott the otter (coral-red beanie), Momo the mole (red glasses, yellow scarf), and Scout the squirrel (teal scarf). Leave a clean, unlettered warm-cream sky area across the top 22% of the front cover (no letters or words). Beside the book: a small glass jar with chamomile wildflowers and a stack of four cloth-bound books. 7:6 aspect ratio, 1400×1200 px WebP, opaque #FDFBF7 studio background, zero text.",
  },
  "hero.openSpread": {
    slot: "hero.openSpread",
    section: "hero",
    label: "Hero angled open spread",
    whereUsed: "Phase 1 — Overlapping bridge below hero",
    ratio: "16/9",
    spec: "1600×900 WebP (q88) · transparent alpha",
    sizes: "(max-width: 1024px) 94vw, 860px",
    fit: "contain",
    transparent: true,
    defaultAlt:
      "An open picture book spread showing Emma exploring a sunlit forest path with Hugo, Otto, Momo, and Scout.",
    hint: "Angled open book bridging Hero and Familiar Face. Transparent alpha WebP.",
    prompt:
      "A single large open hardcover children’s picture book lying flat at a gentle 8-degree perspective angle, viewed from a 35-degree elevated three-quarter camera angle. Panoramic gouache illustration across the binding crease: Left page shows Emma (mustard pinafore) walking along a mossy sunlit forest path beside Hugo the hedgehog (coral pencil behind ear) and Momo the mole (red glasses, yellow scarf); Right page shows Otto/Scott the otter (coral-red beanie) and Scout the squirrel (teal scarf) pointing toward a sunlit wooden footbridge over a sparkling stream. 16:9 wide aspect ratio, 1600×900 px WebP. Isolated on a solid pure white (#FFFFFF) / transparent background with only a soft contact shadow beneath the book for transparent-alpha WebP export. Zero text or letters.",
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
    hint: "Legacy slot kept for backwards compatibility.",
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
    hint: "Legacy slot.",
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
    hint: "Legacy slot.",
    legacy: true,
  },
  "familiar.spread": {
    slot: "familiar.spread",
    section: "familiar",
    label: "Familiar face open spread",
    whereUsed: "Phase 2 — Left column open book",
    ratio: "4/3",
    spec: "1400×1050 WebP (q85) · transparent or #FDFBF7",
    sizes: "(max-width: 1024px) 92vw, 620px",
    fit: "contain",
    defaultAlt:
      "An open storybook spread showing Emma and her companions Hugo, Otto, Momo, and Scout beneath a cozy treehouse at golden hour.",
    hint: "Top-down open spread; also serves as crop source for the 3 thumbnails.",
    prompt:
      "Overhead three-quarter view (tilted 15 degrees) of a thick open square children’s picture book showing a full two-page illustrated spread. Left page: lush gouache woodland clearing with golden sunbeams, a clean blank cream reserve in the upper-left sky (no letters), and Hugo the hedgehog (coral pencil behind ear) and Momo the mole (red glasses, yellow scarf) sitting on a mossy root below. Right page: a whimsical wooden treehouse in an ancient oak tree; at the base, Emma (child in mustard pinafore) sits with Otto/Scott the otter (coral-red beanie) and Scout the squirrel (teal scarf) surrounded by golden butterflies. 4:3 aspect ratio, 1400×1050 px WebP, isolated on #FFFFFF / #FDFBF7 with a soft shadow under the book only. Zero text.",
  },
  "familiar.thumb1": {
    slot: "familiar.thumb1",
    section: "familiar",
    label: "Feature thumb 1 — Child likeness",
    whereUsed: "Phase 2 — Card 1 thumbnail",
    ratio: "4/3",
    spec: "640×480 WebP (q82) · crop or vignette",
    sizes: "96px",
    fit: "cover",
    defaultAlt: "Warm storybook portrait of Emma smiling in golden sunlight.",
    hint: "Prefer cropping directly from familiar.spread so the face matches.",
    prompt:
      "Close-up head-and-shoulders storybook portrait of Emma (six-year-old child with wavy chestnut hair, warm medium skin, rosy cheeks, and mustard pinafore strap), smiling warmly in dappled golden forest light. Soft painted foliage bokeh behind her. 4:3 landscape aspect ratio, 640×480 px WebP, full-bleed gouache illustration, no borders, no text.",
  },
  "familiar.thumb2": {
    slot: "familiar.thumb2",
    section: "familiar",
    label: "Feature thumb 2 — Consistent characters",
    whereUsed: "Phase 2 — Card 2 thumbnail",
    ratio: "4/3",
    spec: "640×480 WebP (q82) · crop or vignette",
    sizes: "96px",
    fit: "cover",
    defaultAlt: "Hugo the hedgehog, Otto the otter, Momo the mole, and Scout the squirrel gathered together.",
    hint: "Prefer cropping from familiar.spread.",
    prompt:
      "Close-up group vignette of Hugo the hedgehog (coral pencil behind ear), Otto/Scott the otter (coral-red beanie), Momo the mole (red glasses, yellow scarf), and Scout the squirrel (teal scarf) standing shoulder-to-shoulder in a sunlit meadow, smiling toward the viewer. 4:3 landscape aspect ratio, 640×480 px WebP, full-bleed gouache illustration, no borders, no text.",
  },
  "familiar.thumb3": {
    slot: "familiar.thumb3",
    section: "familiar",
    label: "Feature thumb 3 — Storybook print",
    whereUsed: "Phase 2 — Card 3 thumbnail",
    ratio: "4/3",
    spec: "640×480 WebP (q82) · crop or vignette",
    sizes: "96px",
    fit: "cover",
    defaultAlt: "Scenic storybook landscape of a sunlit valley, winding river, and distant castle.",
    hint: "Prefer cropping the cottage & sky from familiar.spread.",
    prompt:
      "Wide scenic storybook landscape painting (no close-up characters): rolling emerald hills, a winding sunlit river, wildflower meadows, and a cozy storybook cottage and distant turret under a warm golden-hour sky with soft painted clouds. 4:3 landscape aspect ratio, 640×480 px WebP, full-bleed gouache illustration, no borders, no text.",
  },
  "how.step1": {
    slot: "how.step1",
    section: "how",
    label: "Step 01 — Hugo writing",
    whereUsed: "Phase 3 — How it works column 1",
    ratio: "6/5",
    spec: "900×750 WebP (q88) · transparent alpha",
    sizes: "(max-width: 768px) 240px, 320px",
    fit: "contain",
    transparent: true,
    defaultAlt: "Hugo the hedgehog writing a story in an open cream notebook with a wooden pencil.",
    hint: "Generate on pure white, remove background, export 900×750 alpha WebP.",
    prompt:
      "Isolated spot illustration of HUGO the plump hedgehog (dark charcoal-brown quills, soft cream face and belly, rosy cheeks) sitting at a three-quarter angle, happily writing in a small open cream-paper notebook resting on his lap using his signature coral-orange wooden pencil. A couple of tiny loose cream story notes and a small botanical leaf sprig rest right beside his feet. 6:5 landscape aspect ratio, 900×750 px WebP. Completely isolated on a 100% solid pure white (#FFFFFF) background with only a soft contact shadow directly under Hugo for transparent-alpha WebP export. Zero text.",
  },
  "how.step2": {
    slot: "how.step2",
    section: "how",
    label: "Step 02 — Momo & Otto with portrait book",
    whereUsed: "Phase 3 — How it works column 2",
    ratio: "6/5",
    spec: "900×750 WebP (q88) · transparent alpha",
    sizes: "(max-width: 768px) 240px, 320px",
    fit: "contain",
    transparent: true,
    defaultAlt: "Momo the mole and Otto the otter holding open a personalized picture book showing Emma’s portrait.",
    hint: "Generate on pure white, remove background, export 900×750 alpha WebP.",
    prompt:
      "Isolated spot illustration of MOMO the plump plum-taupe mole (wearing round coral-red glasses and a mustard-yellow knitted scarf) and OTTO/SCOTT the golden-tan otter (wearing his coral-red knitted beanie hat) standing together and proudly holding open a square hardcover picture book facing the viewer. On the visible right-hand page of the book they hold is a painted portrait of Emma (the six-year-old child with wavy chestnut hair and mustard pinafore). 6:5 landscape aspect ratio, 900×750 px WebP. Completely isolated on a 100% solid pure white (#FFFFFF) background with only a soft contact shadow beneath their feet for transparent-alpha WebP export. Zero text.",
  },
  "how.step3": {
    slot: "how.step3",
    section: "how",
    label: "Step 03 — Scout tying book stack",
    whereUsed: "Phase 3 — How it works column 3",
    ratio: "6/5",
    spec: "900×750 WebP (q88) · transparent alpha",
    sizes: "(max-width: 768px) 240px, 320px",
    fit: "contain",
    transparent: true,
    defaultAlt: "Scout the squirrel tying a coral ribbon around a gift stack of printed hardcover storybooks.",
    hint: "Generate on pure white, remove background, export 900×750 alpha WebP.",
    prompt:
      "Isolated spot illustration of SCOUT the russet-orange squirrel (tufted ears, big curling bushy tail with cream tip, wearing his cozy teal-blue knitted scarf) sitting beside a neat stack of three thick hardcover picture books wrapped in cream parcel paper and tied with a big coral-terracotta satin bow. Scout’s paws rest warmly on the top bow as if presenting the finished keepsake gift. 6:5 landscape aspect ratio, 900×750 px WebP. Completely isolated on a 100% solid pure white (#FFFFFF) background with only a soft contact shadow beneath Scout and the book stack for transparent-alpha WebP export. Zero text.",
  },
  "books.cover1": {
    slot: "books.cover1",
    section: "books",
    label: "Shelf cover 1 — Night sky",
    whereUsed: "Phase 4 — Our books shelf (left)",
    ratio: "1/1",
    spec: "1000×1000 WebP (q85) · flat square cover",
    sizes: "(max-width: 768px) 82vw, 340px",
    fit: "cover",
    defaultAlt:
      "Oliver and the Missing Star: storybook cover showing Hugo, Otto, Momo, and Scout under a starry indigo night sky with a warm lantern.",
    hint: "Flat square cover with the title 'Oliver and the Missing Star' painted into the artwork, as on the printed book. Nothing is laid over it on the page.",
    prompt:
      "Full-bleed 1:1 square children’s book cover illustration. A magical twilight meadow under a deep indigo-blue starry sky. In the lower two-thirds of the frame, Hugo the hedgehog (coral pencil behind ear), Otto/Scott the otter (coral-red beanie), Momo the mole (red glasses, yellow scarf), and Scout the squirrel (teal scarf) gather closely around a glowing brass lantern on the mossy grass, looking up in wonder at a bright shooting star. Hand-lettered title “Oliver and the Missing Star” in the upper part of the cover, in the book's warm storybook lettering, clearly legible against the deep-indigo sky. 1000×1000 px square WebP, full-bleed painting, no 3D mockup; the title is the only text.",
  },
  "books.cover2": {
    slot: "books.cover2",
    section: "books",
    label: "Shelf cover 2 — Sunny hills",
    whereUsed: "Phase 4 — Our books shelf (center)",
    ratio: "1/1",
    spec: "1000×1000 WebP (q85) · flat square cover",
    sizes: "(max-width: 768px) 82vw, 340px",
    fit: "cover",
    defaultAlt:
      "Sophia’s Big Adventure: storybook cover showing Emma walking through a sunlit wildflower valley with Hugo, Otto, Momo, and Scout.",
    hint: "Flat square cover with the title 'Sophia’s Big Adventure' painted into the artwork, as on the printed book. Nothing is laid over it on the page.",
    prompt:
      "Full-bleed 1:1 square children’s book cover illustration. A bright morning path winding through rolling green hills, pastel wildflowers, and a fairytale castle on a distant sunlit ridge. In the lower two-thirds, Emma (six-year-old child in mustard pinafore) walks cheerfully down the path flanked by Hugo the hedgehog, Otto/Scott the otter (coral-red beanie), Momo the mole (red glasses, yellow scarf), and Scout the squirrel (teal scarf). Hand-lettered title “Sophia’s Big Adventure” in the upper part of the cover, in the book's warm storybook lettering, clearly legible against the morning sky. 1000×1000 px square WebP, full-bleed painting, no 3D mockup; the title is the only text.",
  },
  "books.cover3": {
    slot: "books.cover3",
    section: "books",
    label: "Shelf cover 3 — Coastal lighthouse",
    whereUsed: "Phase 4 — Our books shelf (right)",
    ratio: "1/1",
    spec: "1000×1000 WebP (q85) · flat square cover",
    sizes: "(max-width: 768px) 82vw, 340px",
    fit: "cover",
    defaultAlt:
      "Noah Makes a Difference: storybook cover showing Hugo, Otto, Momo, and Scout by a coastal lighthouse at sunset.",
    hint: "Flat square cover with the title 'Noah Makes a Difference' painted into the artwork, as on the printed book. Nothing is laid over it on the page.",
    prompt:
      "Full-bleed 1:1 square children’s book cover illustration. A serene coastal bluff at golden hour overlooking a calm harbour and a warm white-and-terracotta lighthouse in the distance. In the lower two-thirds, Hugo the hedgehog, Otto/Scott the otter (coral-red beanie), Momo the mole (red glasses, yellow scarf), and Scout the squirrel (teal scarf) sit together on the grassy cliff edge watching a small wooden sailboat on the shimmering water. Hand-lettered title “Noah Makes a Difference” in the upper part of the cover, in the book's warm storybook lettering, clearly legible against the sunset sky. 1000×1000 px square WebP, full-bleed painting, no 3D mockup; the title is the only text.",
  },
  "founder.photo1": {
    slot: "founder.photo1",
    section: "story",
    label: "Founder 1 portrait (David)",
    whereUsed: "Phase 5 — Our story left frame",
    ratio: "4/5",
    spec: "800×1000 WebP (q85) · real photograph",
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
    spec: "800×1000 WebP (q85) · real photograph",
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
    spec: "900×450 WebP (q90) · transparent alpha",
    sizes: "(max-width: 640px) 160px, 260px",
    fit: "contain",
    transparent: true,
    defaultAlt: "Hugo, Otto, Momo, and Scout peeking cheerfully over the section divider line.",
    hint: "Lower bodies cropped flush at the bottom edge so their paws rest on the divider rule.",
    prompt:
      "Wide horizontal banner cutout of all four studio mascots peeking up side-by-side over the bottom edge of the frame: 1. Hugo the hedgehog (charcoal quills, coral pencil behind ear), 2. Otto/Scott the golden-tan otter (coral-red beanie, waving), 3. Momo the plum-taupe mole (round coral-red glasses, mustard-yellow scarf), 4. Scout the russet-orange squirrel (teal scarf, bushy tail). 2:1 wide aspect ratio, 900×450 px WebP. Only upper bodies, heads, and front paws visible; lower bodies cropped flush at the bottom pixel edge. Isolated on a 100% solid pure white (#FFFFFF) background with no scenery and no ground line for transparent-alpha WebP export.",
  },
  "pricing.paperback": {
    slot: "pricing.paperback",
    section: "pricing",
    label: "Pricing — Paperback photo",
    whereUsed: "Phase 6 — Paperback card",
    ratio: "10/7",
    spec: "1000×700 WebP (q85) · opaque",
    sizes: "(max-width: 640px) 90vw, (max-width: 1024px) 45vw, 320px",
    fit: "cover",
    defaultAlt:
      "Hands holding a lightweight square paperback storybook titled Mia’s Kindness Quest in a sunlit living room.",
    hint: "Warm lifestyle photo/illustration of a flexible paperback.",
    prompt:
      "Warm, natural lifestyle product photograph in a sunlit Scandinavian living room. Gentle adult hands hold a square softcover/paperback children’s picture book slightly flexed to show its lightweight glossy card cover. The cover painting shows Emma and the four companions (Hugo the hedgehog, Otto/Scott the otter in his coral beanie, Momo the mole in red glasses, and Scout the squirrel in his teal scarf) in a sunny woodland meadow, with a clean unlettered cream title band at the top. 10:7 aspect ratio, 1000×700 px WebP, shallow depth of field, zero AI text.",
  },
  "pricing.hardcover": {
    slot: "pricing.hardcover",
    section: "pricing",
    label: "Pricing — Hardcover photo",
    whereUsed: "Phase 6 — Hardcover card",
    ratio: "10/7",
    spec: "1000×700 WebP (q85) · opaque",
    sizes: "(max-width: 640px) 90vw, (max-width: 1024px) 45vw, 320px",
    fit: "cover",
    defaultAlt:
      "A thick heirloom hardcover storybook titled Leo’s Brighter Tomorrow resting on a sunlit wooden shelf.",
    hint: "Warm photo/illustration of a standing keepsake hardcover.",
    prompt:
      "Warm, natural lifestyle product photograph of a thick, case-bound square heirloom hardcover children’s book standing at a slight angle on a pale oak wooden table in golden afternoon window light. The cover painting shows Hugo the hedgehog, Otto/Scott the otter (coral beanie), Momo the mole (red glasses, yellow scarf), and Scout the squirrel (teal scarf) on a hilltop at sunrise, with a clean unlettered cream sky band at the top. 10:7 aspect ratio, 1000×700 px WebP, shallow depth of field, zero AI text.",
  },
  "cta.mascots": {
    slot: "cta.mascots",
    section: "pricing",
    label: "Closing CTA peeking mascots",
    whereUsed: "Phase 6 — Bottom-right of terracotta CTA banner",
    ratio: "2/1",
    spec: "900×450 WebP (q90) · transparent alpha",
    sizes: "(max-width: 640px) 176px, 280px",
    fit: "contain",
    transparent: true,
    defaultAlt: "Hugo, Otto, Momo, and Scout clustered together waving goodbye from the bottom edge of the banner.",
    hint: "Can reuse testimonials.mascots until a dedicated closer group is uploaded.",
    prompt:
      "Wide horizontal cutout of the four studio mascots — Hugo the hedgehog (coral pencil behind ear), Otto/Scott the otter (coral-red beanie), Momo the mole (red glasses, mustard scarf), and Scout the squirrel (teal scarf, big bushy tail) — clustered cozily together on the right two-thirds of the frame, peeking up from the bottom edge with warm smiles and a friendly wave. 2:1 aspect ratio, 900×450 px WebP, cropped flush along the bottom edge, left 25% empty, isolated on solid pure white (#FFFFFF) for transparent-alpha WebP export.",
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
