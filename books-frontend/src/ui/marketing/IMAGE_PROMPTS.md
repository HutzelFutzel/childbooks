# Landing page roadmap & image prompts

Top-to-bottom implementation phases (with state-of-the-art responsive layout & GSAP rules) alongside paste-ready prompts for every homepage illustration.

Upload the finished files inline via **Edit page** on the landing page or in **Admin → Marketing → Homepage**.

Generate the **character sheet first** and attach it as a reference image on every later prompt that includes **Hugo, Otto (Scott), Momo, Scout, or the child**. That is what keeps the studio mascot cast looking like one cohesive, hand-crafted storybook across the entire page.

Do **not** generate founder portraits. Those are real photographs.

---

## Global responsive & motion architecture (applies to every phase)

1. **Viewport matrix:** Every phase is verified across 4 widths before moving on:
   - **Mobile (`375px` – `639px`):** Single-column editorial flow, touch-friendly targets ($\ge 48\text{px}$ height), zero horizontal overflow (`overflow-x: clip`), simplified vertical rhythm.
   - **Tablet (`640px` – `1023px`):** 2-column hybrid grids, centered hero stack, scaled-down decorative accents.
   - **Desktop (`1024px` – `1279px`):** Full asymmetric editorial grids (`max-w-6xl` / `1152px`, `24px`–`32px` fluid horizontal padding).
   - **Wide (`1280px+`):** Locked max container width with generous cream paper margins (`#FDFBF7`) so books and shelves never stretch unnaturally.
2. **Fluid typography & spacing (`clamp()`):**
   - Display `h1`: `clamp(2.25rem, 4.5vw + 1rem, 4rem)` (`line-height: 1.06`, `letter-spacing: -0.02em`)
   - Section `h2`: `clamp(1.85rem, 3vw + 0.75rem, 2.85rem)` (`line-height: 1.12`)
   - Subheads / body: `clamp(1rem, 0.5vw + 0.875rem, 1.15rem)` (`max-w-[60ch]`)
   - Section vertical padding: `clamp(3.5rem, 7vw, 6.5rem)`
3. **Responsive GSAP (`gsap.matchMedia()`):**
   - Desktop (`(min-width: 1024px) and (prefers-reduced-motion: no-preference)`): Full scrubbed parallax on the angled book bridge, staggered shelf reveals, and subtle floating accents.
   - Mobile/Tablet (`(max-width: 1023px) and (prefers-reduced-motion: no-preference)`): Disable vertical scroll-scrubbing that steals vertical space; use clean, lightweight `y: 20, opacity: 0` ScrollTrigger fade-ins (`once: true`).
   - Reduced Motion (`(prefers-reduced-motion: reduce)`): Instant static render (`gsap.set` or no-op), zero motion sickness risk.
4. **Zero-CLS image delivery (`next/image`):**
   - Every `EditableImage` locks its container `aspect-ratio` prior to hydration so images never jump as you scroll.
   - Accurate `sizes` prop on every slot so phones download ~400–640px WebPs instead of 1400px desktop assets.

---

## Implementation phases overview

| Phase | Section | Desktop layout (`lg+`) | Mobile & tablet behavior (`< lg`) | Images required |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 0** | **Foundation & Admin CMS** | Install `gsap` + `@gsap/react`, configure editorial serif (`Fraunces`) + handwritten (`Caveat`) tokens, expand `SITE_IMAGE_SLOTS` (18 slots) & `SITE_TEXT_SLOTS`, add **Admin → Marketing → Homepage** tab. | Admin tab uses responsive split-pane preview; fluid CSS tokens active site-wide. | `0. Character sheet` (reference only) |
| **Phase 1** | **Editorial Hero & Angled Spread Bridge** | 12-col asymmetric grid: left serif `h1`, subtitle, single pill CTA (`Create their storybook ->`), handwritten note (`Big adventures for little people`); right standing hardcover. Below: angled open spread overlapping the next section with GSAP scroll-scrub. | Stacks vertically: `h1` → subtitle → full-width CTA (`sm:w-auto`) → standing book (`priority`) → angled spread sits cleanly in flow (`-mt-4`) without colliding with copy. | `hero.standingBook`, `hero.openSpread` |
| **Phase 2** | **"A familiar face. On every page."** | 2-col split: left large top-down open spread (`7 cols`); right editorial headline, narrative copy, and 3 horizontal feature cards with 80×60 thumbnail previews (`5 cols`). | Text & 3 feature cards stack nicely; open book spread sits directly above the feature cards on mobile so visitors immediately see the artwork being described. | `familiar.spread`, `familiar.thumb1..3` |
| **Phase 3** | **"How It Works" (01 · 02 · 03)** | Eyebrow + thin terracotta rule (`1px`). 3 columns, each with circled number badge (`01`, `02`, `03`), serif title, short copy, and transparent mascot cutout (`Hugo`, `Momo`, `Scout`) anchored at the bottom. | Below `md`: 1-column vertical timeline cards where the number + text sit on the left and the mascot cutout sits on the right (or centered below on narrow `<400px` screens) so scrolling stays compact. | `how.step1`, `how.step2`, `how.step3` |
| **Phase 4** | **"Our Books" Showcase & Wooden Shelf** | Split header (left title, right subhead). 3 square covers resting on a tactile CSS/SVG wooden shelf ledge with cast shadows; 3 value pillars aligned underneath. | Below `md`: Horizontal CSS scroll-snap carousel (`snap-x snap-mandatory`) with peek of the next book, OR stacked showcase cards, each paired directly with its pillar caption so users don't lose context. | `books.cover1`, `books.cover2`, `books.cover3` |
| **Phase 5** | **"Our Story" + Customer Stories Strip** | Warm blush/peach band (`#F9EBE2`): left narrative (`5 cols`); right two framed 4:5 founder portraits with script `&` and botanical sprigs (`7 cols`). Below: Customer Stories bar with peeking mascot quartet on the divider rule. | Founder story stacks: headline & copy first, followed by the two framed portraits side-by-side in a compact 2-col grid (even on mobile, with `&` centered between them). Peeking mascots scale down to `w-44` on mobile right-aligned on the rule. | `founder.photo1`, `founder.photo2` (real photos), `testimonials.mascots` |
| **Phase 6** | **Pricing, Split FAQ & Closing CTA Band** | **Pricing:** 5/7 split (left pitch + links; right 2 photo cards + digital ebook callout). **FAQ:** 4/8 split (left header + support link; right accordion). **CTA Band:** Terracotta banner with centered CTA button & peeking mascots on right. | **Pricing:** Pitch stacks above a 2-col (`sm`) or 1-col (`xs`) card grid. **FAQ:** Header stacks above full-width touch accordions. **CTA Band:** Centered button; mascots tuck into the bottom-right corner at reduced scale without overlapping the button. | `pricing.paperback`, `pricing.hardcover`, `cta.mascots` |

---

## WebP format, dimensions & transparency specification

Every prompt below includes explicit **OUTPUT SPEC** instructions at the end so the generator composes for the exact aspect ratio, framing, and background treatment required.

| Slot ID | Aspect Ratio | Final WebP Dimensions | Background / Alpha | Target File Size |
| :--- | :--- | :--- | :--- | :--- |
| `hero.standingBook` | `7:6` (Landscape) | `1400 × 1200 px` WebP (q85) | Opaque warm cream studio scene (`#FDFBF7` wall) | `< 220 KB` |
| `hero.openSpread` | `16:9` (Wide) | `1600 × 900 px` WebP (q88) | **Transparent Alpha WebP** (isolated book + soft drop shadow) | `< 180 KB` |
| `familiar.spread` | `4:3` (Landscape) | `1400 × 1050 px` WebP (q85) | **Transparent Alpha WebP** or seamless `#FDFBF7` cream paper | `< 220 KB` |
| `familiar.thumb1..3` | `4:3` (Landscape) | `640 × 480 px` WebP (q82) | Opaque painted scene (or crops from `familiar.spread`) | `< 35 KB` each |
| `how.step1..3` | `6:5` (Landscape) | `900 × 750 px` WebP (q88) | **Transparent Alpha WebP** (isolated character cutout) | `< 110 KB` each |
| `books.cover1..3` | `1:1` (Square) | `1000 × 1000 px` WebP (q85) | Opaque full-bleed square book cover painting | `< 180 KB` each |
| `founder.photo1..2` | `4:5` (Portrait) | `800 × 1000 px` WebP (q85) | Real photography (warm neutral studio wall) | `< 140 KB` each |
| `testimonials.mascots`| `2:1` (Wide) | `900 × 450 px` WebP (q90) | **Transparent Alpha WebP** (flush bottom crop for divider ledge) | `< 110 KB` |
| `pricing.paperback` | `10:7` (Landscape)| `1000 × 700 px` WebP (q85) | Opaque lifestyle book photography + painted spread | `< 150 KB` |
| `pricing.hardcover` | `10:7` (Landscape)| `1000 × 700 px` WebP (q85) | Opaque lifestyle book photography on oak shelf | `< 150 KB` |
| `cta.mascots` | `2:1` (Wide) | `900 × 450 px` WebP (q90) | **Transparent Alpha WebP** (flush bottom crop for banner edge) | `< 110 KB` |

---

## Global Style Bible & Official Mascot Cast

Paste this block at the top of **every** prompt (or click **Copy with Style Bible** inside **Admin → Marketing → Homepage**):

```text
STYLE & MEDIUM:
Award-winning children’s picture-book illustration, hand-painted traditional gouache, watercolor wash, and soft colored-pencil linework on cold-press cream cotton paper (#FDFBF7). Warm golden-hour studio lighting, tactile paper tooth, gentle hand-drawn dark-sepia pencil outlines, soft organic brushwork. Cozy, timeless European heirloom storybook aesthetic (classic Beatrix Potter and Brambly Hedge warmth combined with modern indie editorial picture books).
STRICT NEGATIVES: NO glossy 3D Pixar/Disney plastic rendering, NO harsh black vector outlines, NO neon oversaturation, NO anime, NO cheap clip-art, NO AI-garbled text or gibberish letters, NO watermarks, NO picture frames or borders.

OFFICIAL CHILDBOOK STUDIO CAST (keep 100% consistent with the character reference sheet):
- HUGO (Primary Mascot — Hedgehog): Small plump round hedgehog with dark charcoal-brown spiky quills, a soft warm cream face and round belly, rosy coral cheeks, small rounded tan ears, and a signature coral-orange wooden pencil/crayon tucked behind his left ear.
- OTTO / SCOTT (Studio Companion — Otter): Sleek, cheerful golden-tan river otter standing upright on hind legs, with a long cream-colored chest and belly patch, dark button nose, whisker dots, a long tapered otter tail, and a chunky ribbed coral-red knitted beanie hat perched on top of his head.
- MOMO (Archive Keeper — Mole): Plump, gentle velvety plum-taupe mole with a soft cream oval belly, pale pink snout and wide digging paws, squinting kindly behind round coral-red eyeglasses, wearing a cozy mustard-yellow knitted scarf wrapped around the neck.
- SCOUT (Studio Gatherer — Squirrel): Bright russet-orange red squirrel with tufted ear tips, a wide cream cheek-and-belly patch, a huge curling bushy tail with a cream tip, wearing a cozy teal-blue knitted scarf.
- EMMA (The Child Hero): A six-year-old child with warm medium skin, rosy cheeks, shoulder-length wavy chestnut-brown hair, expressive dark eyes, wearing a mustard-gold linen pinafore dress over a soft cream long-sleeve shirt.
```

---

## Phase 0 — Character Reference Sheet (Generate First)

### `0. Character sheet` (reference only — do not upload to a slot)

Generate this once first. Attach the resulting image as the visual character reference for every subsequent prompt.

```text
[PASTE GLOBAL STYLE BIBLE]

SUBJECT & COMPOSITION:
Full-body character turnaround & lineup reference sheet on a clean, unblemished warm cream paper background (#FDFBF7). Five characters standing side-by-side in a single horizontal row on the same ground line, evenly spaced with generous empty cream margin around each figure so they never overlap. Above each full-body character is a smaller close-up head-and-shoulders expression study.

Left to right order:
1. HUGO the plump hedgehog (dark charcoal quills, cream belly, rosy cheeks, coral pencil tucked behind ear).
2. OTTO (Scott) the upright golden-tan otter (long cream belly, ribbed coral-red knitted beanie hat, cheerful wave).
3. MOMO the plump plum-taupe mole (round coral-red glasses, mustard-yellow knitted scarf, pink paws).
4. SCOUT the russet-orange squirrel (tufted ears, teal-blue knitted scarf, big bushy tail with cream tip).
5. EMMA the six-year-old child (wavy chestnut hair, mustard pinafore over cream shirt, barefoot or simple brown Mary Janes).

LIGHTING & OUTPUT SPEC:
Flat, even studio lighting so every color, scarf, hat, glasses frame, and proportion reads with 100% clarity. Square 1:1 aspect ratio, 2048×2048 px master reference. ZERO text labels, ZERO letters, ZERO numbers, ZERO scenery.
```

---

## Phase 1 — Editorial Hero & Angled Spread Bridge

### `hero.standingBook`

Standing hardcover on a sunlit oak desk (Main LCP image on the right side of the Hero).  
**Export:** `1400 × 1200 px` WebP (`7:6` aspect ratio, opaque, `< 220 KB`).  
**Alt:** A cream hardcover picture book titled Emma’s Bravest Day standing on a sunlit wooden desk beside a small vase of wildflowers, featuring Hugo, Otto, Momo, and Scout.

```text
[PASTE GLOBAL STYLE BIBLE]

SUBJECT & COMPOSITION:
Editorial tabletop product photograph combined with hand-painted storybook cover art. A thick, square heirloom hardcover children’s book stands upright at a slight 12-degree angle on a pale natural oak wooden desk. The book is slightly ajar so a glimpse of warm cream paper pages and a terracotta linen bookmark ribbon peek out.

BOOK COVER ARTWORK (painted across the front board):
A lush sunlit meadow with a storybook castle softly visible on a distant hill. In the foreground, Emma (six-year-old child in mustard pinafore) stands happily with Hugo the hedgehog (coral pencil behind ear), Otto/Scott the otter (coral-red beanie), Momo the mole (red glasses, yellow scarf), and Scout the squirrel (teal scarf). Leave a clean, unlettered warm-cream sky area across the top 22% of the front cover so the title "Emma’s Bravest Day" can be typeset cleanly in Fraunces serif later — DO NOT render any letters or words on the cover.

SURROUNDING DESK PROPS (subtle, secondary):
To the right of the book: a small clear glass jar holding white chamomile wildflowers and green stems, and a neat horizontal stack of four cloth-bound books in muted cream and oat tones. Soft morning sunlight streams from a left window, casting gentle realistic contact shadows on the oak surface against a soft warm-cream studio wall (#FDFBF7).

OUTPUT SPEC:
7:6 landscape aspect ratio, 1400×1200 px high-resolution WebP, opaque background, tack-sharp focus on the book cover illustration, soft depth-of-field falloff on the background flowers. Zero text or letters anywhere in the image.
```

### `hero.openSpread`

Angled open storybook spread that bridges the Hero and "A familiar face".  
**Export:** `1600 × 900 px` WebP (`16:9` aspect ratio, **transparent alpha background**, `< 180 KB`).  
**Alt:** An open picture book spread showing Emma exploring a sunlit forest path with Hugo, Otto, Momo, and Scout.

```text
[PASTE GLOBAL STYLE BIBLE]

SUBJECT & COMPOSITION:
A single large open hardcover children’s picture book lying flat at a gentle 8-degree perspective angle, viewed from a 35-degree elevated three-quarter camera angle. The open double-page spread shows a continuous panoramic gouache illustration spanning across the center binding crease:
- LEFT PAGE: Emma (child in mustard pinafore) walking joyfully along a mossy sunlit forest path beside Hugo the hedgehog (coral pencil behind ear) and Momo the mole (red glasses, yellow scarf).
- RIGHT PAGE: Otto/Scott the otter (coral-red beanie) and Scout the squirrel (teal scarf) pointing toward a sunlit wooden footbridge over a sparkling stream, with a tiny empty cream sky reserve in the upper-right corner.

BOOK CONSTRUCTION & ISOLATION:
Thick archival cream paper pages with realistic page-stack edges, a subtle center gutter shadow, and a dark forest-green cloth hardcover board edge peeking 4mm around the perimeter.

OUTPUT SPEC:
16:9 wide aspect ratio, 1600×900 px WebP. ISOLATED ON A SOLID PURE WHITE (#FFFFFF) OR TRANSPARENT BACKGROUND with only a soft, natural contact drop-shadow directly beneath the book so it can be exported as a clean transparent-alpha WebP and float over the page transition. Strictly NO desk props, NO hands, and NO printed text or gibberish letters on the pages.
```

---

## Phase 2 — "A familiar face. On every page."

### `familiar.spread`

Large open double-page book spread in the left column of Phase 2.  
**Export:** `1400 × 1050 px` WebP (`4:3` aspect ratio, transparent alpha or `#FDFBF7` cream paper, `< 220 KB`).  
**Alt:** An open storybook spread showing Emma and her companions Hugo, Otto, Momo, and Scout beneath a cozy treehouse at golden hour.

```text
[PASTE GLOBAL STYLE BIBLE]

SUBJECT & COMPOSITION:
Overhead three-quarter view (almost top-down, tilted 15 degrees) of a thick open square children’s picture book showing a full two-page illustrated spread:
- LEFT PAGE: Lush gouache woodland clearing with wildflowers and golden sunbeams filtering through oak leaves; a clean, soft-edged warm cream reserve area in the upper-left sky (completely blank — NO letters or text) where story copy would naturally sit. Along the bottom of the left page, Hugo the hedgehog (coral pencil behind ear) and Momo the mole (red glasses, yellow scarf) sit on a mossy root smiling toward the center.
- RIGHT PAGE: A whimsical wooden treehouse nestled in the branches of an ancient oak tree with a rope ladder; at the base of the tree, Emma (six-year-old child in mustard pinafore) sits together with Otto/Scott the otter (coral-red beanie) and Scout the squirrel (teal scarf), surrounded by drifting golden butterflies.

BOOK DETAILS & OUTPUT SPEC:
Realistic center spine gutter shading, stacked cream page edges, and a thin navy/forest cloth hardcover rim. 4:3 landscape aspect ratio, 1400×1050 px WebP. Isolated cleanly on pure white (#FFFFFF) / #FDFBF7 cream with a soft grounded shadow underneath the book only. Strictly NO text, NO letters, NO numbers anywhere.
```

### `familiar.thumb1` · `familiar.thumb2` · `familiar.thumb3`

The 3 small horizontal feature card thumbnails (`80 × 60 px` display, `640 × 480 px` retina WebP).  
*Tip: Cropping these three directly from `familiar.spread` guarantees 100% continuity. If generating dedicated vignettes, use these prompts:*

#### `familiar.thumb1` (Child likeness)
**Export:** `640 × 480 px` WebP (`4:3`, opaque, `< 35 KB`).  
**Alt:** Warm storybook portrait of Emma smiling in golden sunlight.

```text
[PASTE GLOBAL STYLE BIBLE]

Close-up head-and-shoulders storybook portrait of Emma (six-year-old child with wavy chestnut hair, warm medium skin, rosy cheeks, and mustard pinafore strap), smiling warmly in dappled golden forest light. Soft painted foliage bokeh behind her. 4:3 landscape aspect ratio, 640×480 px WebP, full-bleed gouache illustration, no borders, no text.
```

#### `familiar.thumb2` (Consistent characters)
**Export:** `640 × 480 px` WebP (`4:3`, opaque, `< 35 KB`).  
**Alt:** Hugo the hedgehog, Otto the otter, Momo the mole, and Scout the squirrel gathered together.

```text
[PASTE GLOBAL STYLE BIBLE]

Close-up group vignette of Hugo the hedgehog (coral pencil behind ear), Otto/Scott the otter (coral-red beanie), Momo the mole (red glasses, yellow scarf), and Scout the squirrel (teal scarf) standing shoulder-to-shoulder in a sunlit meadow, smiling toward the viewer. 4:3 landscape aspect ratio, 640×480 px WebP, full-bleed gouache illustration, no borders, no text.
```

#### `familiar.thumb3` (High-quality storybook print)
**Export:** `640 × 480 px` WebP (`4:3`, opaque, `< 35 KB`).  
**Alt:** Scenic storybook landscape of a sunlit valley, winding river, and distant castle.

```text
[PASTE GLOBAL STYLE BIBLE]

Wide scenic storybook landscape painting (no close-up characters): rolling emerald hills, a winding sunlit river, wildflower meadows, and a cozy storybook cottage and distant turret under a warm golden-hour sky with soft painted clouds. 4:3 landscape aspect ratio, 640×480 px WebP, full-bleed gouache illustration, no borders, no text.
```

---

## Phase 3 — "How it works" (01 · 02 · 03 Cutouts)

All three spot illustrations must be generated on a **100% solid pure white (`#FFFFFF`) background** with zero background scenery, then background-removed and exported as **900 × 750 px transparent-alpha WebP** (`6:5` ratio, `< 110 KB` each).

### `how.step1` — Step 01: Shape your story (Hugo)
**Export:** `900 × 750 px` transparent WebP (`6:5`).  
**Alt:** Hugo the hedgehog writing a story in an open cream notebook with a wooden pencil.

```text
[PASTE GLOBAL STYLE BIBLE]

SUBJECT & COMPOSITION:
Isolated spot illustration of HUGO the plump hedgehog (dark charcoal-brown quills, soft cream face and belly, rosy cheeks) sitting at a three-quarter angle, happily writing in a small open cream-paper notebook resting on his lap using his signature coral-orange wooden pencil. A couple of tiny loose cream story notes and a small botanical leaf sprig rest right beside his feet.

ISOLATION & OUTPUT SPEC:
6:5 landscape aspect ratio, 900×750 px WebP. Character occupies the lower-center 75% of the frame with clean breathing room on all sides. Completely isolated on a 100% solid pure white (#FFFFFF) background with only a soft, subtle contact shadow directly under Hugo and the notebook so it converts cleanly to a transparent-alpha WebP. NO background room, NO walls, NO readable letters or text on the notebook pages.
```

### `how.step2` — Step 02: Make it yours (Momo & Otto/Scott)
**Export:** `900 × 750 px` transparent WebP (`6:5`).  
**Alt:** Momo the mole and Otto the otter holding open a personalized picture book showing Emma’s portrait.

```text
[PASTE GLOBAL STYLE BIBLE]

SUBJECT & COMPOSITION:
Isolated spot illustration of MOMO the plump plum-taupe mole (wearing round coral-red glasses and a mustard-yellow knitted scarf) and OTTO/SCOTT the golden-tan otter (wearing his coral-red knitted beanie hat) standing together and proudly holding open a square hardcover picture book facing the viewer. On the visible right-hand page of the book they hold is a painted portrait of Emma (the six-year-old child with wavy chestnut hair and mustard pinafore).

ISOLATION & OUTPUT SPEC:
6:5 landscape aspect ratio, 900×750 px WebP. Completely isolated on a 100% solid pure white (#FFFFFF) background with only a soft contact shadow directly beneath their feet and the bottom edge of the book for clean transparent-alpha WebP extraction. NO background scenery, NO text or letters anywhere on the book pages.
```

### `how.step3` — Step 03: Print & cherish (Scout)
**Export:** `900 × 750 px` transparent WebP (`6:5`).  
**Alt:** Scout the squirrel tying a coral ribbon around a gift stack of printed hardcover storybooks.

```text
[PASTE GLOBAL STYLE BIBLE]

SUBJECT & COMPOSITION:
Isolated spot illustration of SCOUT the russet-orange squirrel (tufted ears, big curling bushy tail with cream tip, wearing his cozy teal-blue knitted scarf) sitting beside a neat stack of three thick hardcover picture books wrapped in cream parcel paper and tied with a big coral-terracotta satin bow. Scout’s paws rest warmly on the top bow as if presenting the finished keepsake gift.

ISOLATION & OUTPUT SPEC:
6:5 landscape aspect ratio, 900×750 px WebP. Completely isolated on a 100% solid pure white (#FFFFFF) background with only a soft contact shadow directly beneath Scout and the book stack for clean transparent-alpha WebP extraction. NO background scenery, NO text or labels.
```

---

## Phase 4 — "Our books" Showcase & Wooden Shelf

Three **1:1 square front-cover paintings** (`1000 × 1000 px` WebP, opaque, `< 180 KB` each). The wooden shelf and the hardcover edges, hinge and shadows are rendered in CSS by the page. **The title is part of the artwork**, exactly as on the printed book (*Oliver and the Missing Star*, *Sophia’s Big Adventure*, *Noah Makes a Difference*): the page lays nothing over the cover, and the title is exposed to screen readers and search through each image’s alt text. Check the lettering carefully after generating—misspelled or garbled titles are the most common failure.

### `books.cover1` — Night sky adventure
**Export:** `1000 × 1000 px` WebP (`1:1`, opaque, `< 180 KB`).  
**Alt:** Oliver and the Missing Star: storybook cover showing Hugo, Otto, Momo, and Scout under a starry indigo night sky with a warm lantern.

```text
[PASTE GLOBAL STYLE BIBLE]

SUBJECT & COMPOSITION:
Full-bleed 1:1 square children’s book cover illustration. A magical twilight meadow under a deep indigo-blue starry sky. In the lower two-thirds of the frame, Hugo the hedgehog (coral pencil behind ear), Otto/Scott the otter (coral-red beanie), Momo the mole (red glasses, yellow scarf), and Scout the squirrel (teal scarf) gather closely around a glowing brass lantern on the mossy grass, looking up in wonder at a bright shooting star.

TITLE & OUTPUT SPEC:
Hand-lettered title "Oliver and the Missing Star" in the upper part of the cover, in the book’s warm storybook lettering, clearly legible against the deep-indigo sky with tiny soft stars. 1000×1000 px square WebP, full-bleed edge-to-edge painting (do NOT draw a 3D book spine or table around it). The title is the ONLY text: no other letters, no watermark.
```

### `books.cover2` — Sunny hills adventure
**Export:** `1000 × 1000 px` WebP (`1:1`, opaque, `< 180 KB`).  
**Alt:** Sophia’s Big Adventure: storybook cover showing Emma walking through a sunlit wildflower valley with Hugo, Otto, Momo, and Scout.

```text
[PASTE GLOBAL STYLE BIBLE]

SUBJECT & COMPOSITION:
Full-bleed 1:1 square children’s book cover illustration. A bright morning path winding through rolling green hills, pastel wildflowers, and a fairytale castle on a distant sunlit ridge. In the lower two-thirds, Emma (six-year-old child in mustard pinafore) walks cheerfully down the path flanked by Hugo the hedgehog, Otto/Scott the otter (coral-red beanie), Momo the mole (red glasses, yellow scarf), and Scout the squirrel (teal scarf).

TITLE & OUTPUT SPEC:
Hand-lettered title "Sophia’s Big Adventure" in the upper part of the cover, in the book’s warm storybook lettering, clearly legible against the soft cream-and-pastel-blue morning sky. 1000×1000 px square WebP, full-bleed edge-to-edge painting (no 3D book mockup). The title is the ONLY text: no other letters, no watermark.
```

### `books.cover3` — Golden-hour coastal lighthouse
**Export:** `1000 × 1000 px` WebP (`1:1`, opaque, `< 180 KB`).  
**Alt:** Noah Makes a Difference: storybook cover showing Hugo, Otto, Momo, and Scout by a coastal lighthouse at sunset.

```text
[PASTE GLOBAL STYLE BIBLE]

SUBJECT & COMPOSITION:
Full-bleed 1:1 square children’s book cover illustration. A serene coastal bluff at golden hour overlooking a calm harbour and a warm white-and-terracotta lighthouse in the distance. In the lower two-thirds, Hugo the hedgehog, Otto/Scott the otter (coral-red beanie), Momo the mole (red glasses, yellow scarf), and Scout the squirrel (teal scarf) sit together on the grassy cliff edge watching a small wooden sailboat on the shimmering water.

TITLE & OUTPUT SPEC:
Hand-lettered title "Noah Makes a Difference" in the upper part of the cover, in the book’s warm storybook lettering, clearly legible against the warm apricot-and-cream sunset sky. 1000×1000 px square WebP, full-bleed edge-to-edge painting (no 3D book mockup). The title is the ONLY text: no other letters, no watermark.
```

---

## Phase 5 — "Our story" & Customer Stories

### `founder.photo1` & `founder.photo2` (Real Photographs — Do Not AI-Generate)
- **Export:** `800 × 1000 px` WebP (`4:5` portrait, `< 140 KB` each).
- **Framing:** Head-and-shoulders portraits of David and Sarah in soft natural window light against a warm neutral wall. The wooden picture frames, botanical sprigs, and `&` ligature are rendered in HTML/SVG.

### `testimonials.mascots` — Peeking Mascot Quartet on the Divider Ledge
**Export:** `900 × 450 px` transparent WebP (`2:1` wide aspect ratio, `< 110 KB`).  
**Alt:** Hugo, Otto, Momo, and Scout peeking cheerfully over the section divider line.

```text
[PASTE GLOBAL STYLE BIBLE]

SUBJECT & COMPOSITION:
Wide horizontal banner cutout of all four studio mascots peeking up side-by-side over the bottom edge of the frame, as if looking over a tabletop or page divider:
Left to right:
1. HUGO the hedgehog (charcoal quills, rosy cheeks, coral pencil behind ear), front paws resting at the bottom edge.
2. OTTO/SCOTT the golden-tan otter (coral-red knitted beanie hat), smiling and waving one paw.
3. MOMO the plum-taupe mole (round coral-red glasses, mustard-yellow scarf), peeking up kindly.
4. SCOUT the russet-orange squirrel (teal-blue scarf, big bushy tail curling up on the right), front paws resting at the bottom edge.

LEDGE CROP & OUTPUT SPEC:
2:1 wide aspect ratio, 900×450 px WebP. Only the upper bodies, heads, hats/scarves, and front paws of the four characters are visible; their lower bodies are cleanly cropped flush with the very bottom pixel edge (y = 450) so the image sits seamlessly on top of a 1px CSS horizontal rule. Isolated on a 100% solid pure white (#FFFFFF) background with ZERO background scenery and ZERO ground line drawn inside the image, ready for transparent-alpha WebP export.
```

---

## Phase 6 — Pricing, Split FAQ & Closing CTA Band

### `pricing.paperback` — Paperback Product Card Photo
**Export:** `1000 × 700 px` WebP (`10:7` landscape aspect ratio, opaque, `< 150 KB`).  
**Alt:** Hands holding a lightweight square paperback storybook titled Mia’s Kindness Quest in a sunlit living room.

```text
[PASTE GLOBAL STYLE BIBLE]

SUBJECT & COMPOSITION:
Warm, natural lifestyle product photograph in a sunlit Scandinavian-style nursery or living room. A pair of gentle adult hands holds a square softcover/paperback children’s picture book slightly flexed to show its lightweight, flexible glossy card cover. The cover painting shows Emma and the four companions (Hugo the hedgehog, Otto/Scott the otter in his coral beanie, Momo the mole in red glasses, and Scout the squirrel in his teal scarf) in a sunny woodland meadow, with a clean cream title area at the top. Soft out-of-focus houseplants and warm linen textures in the background.

OUTPUT SPEC:
10:7 landscape aspect ratio, 1000×700 px WebP, opaque background, shallow depth of field, warm natural daylight. Strictly NO AI-generated text or gibberish letters on the cover (leave the top cream title band blank so "Mia’s Kindness Quest" can be composited cleanly).
```

### `pricing.hardcover` — Hardcover Product Card Photo
**Export:** `1000 × 700 px` WebP (`10:7` landscape aspect ratio, opaque, `< 150 KB`).  
**Alt:** A thick heirloom hardcover storybook titled Leo’s Brighter Tomorrow resting on a sunlit wooden shelf.

```text
[PASTE GLOBAL STYLE BIBLE]

SUBJECT & COMPOSITION:
Warm, natural lifestyle product photograph of a thick, case-bound square heirloom hardcover children’s book standing at a slight angle on a pale oak wooden table in golden afternoon window light. The sturdy 3mm board edge, head-and-tail cloth spine band, and matte laminated cover texture are clearly visible. The cover painting shows Hugo the hedgehog, Otto/Scott the otter (coral beanie), Momo the mole (red glasses, yellow scarf), and Scout the squirrel (teal scarf) on a hilltop at sunrise. Soft out-of-focus greenery and ceramic props in the background.

OUTPUT SPEC:
10:7 landscape aspect ratio, 1000×700 px WebP, opaque background, shallow depth of field. Leave the top 22% cream sky band on the book cover free of letters so "Leo’s Brighter Tomorrow" can be composited cleanly.
```

### `cta.mascots` — Closing Terracotta Banner Mascots
**Export:** `900 × 450 px` transparent WebP (`2:1` wide aspect ratio, `< 110 KB`).  
**Alt:** Hugo, Otto, Momo, and Scout clustered together waving goodbye from the bottom edge of the banner.

```text
[PASTE GLOBAL STYLE BIBLE]

SUBJECT & COMPOSITION:
Wide horizontal cutout of the four studio mascots — Hugo the hedgehog (coral pencil behind ear), Otto/Scott the otter (coral-red beanie), Momo the mole (red glasses, mustard scarf), and Scout the squirrel (teal scarf, big bushy tail) — clustered cozily together on the right two-thirds of the frame, peeking up from the bottom edge with warm, inviting smiles and a friendly wave.

LEDGE CROP & OUTPUT SPEC:
2:1 wide aspect ratio, 900×450 px WebP. Characters are cropped flush along the bottom edge of the canvas (upper bodies, heads, and front paws visible) so they sit cleanly along the bottom border of the terracotta CTA banner. Leave the left 25% of the canvas empty for breathing room beside the CTA button. Isolated on a 100% solid pure white (#FFFFFF) background with no scenery and no drawn ground line, exported as a transparent-alpha WebP.
```
