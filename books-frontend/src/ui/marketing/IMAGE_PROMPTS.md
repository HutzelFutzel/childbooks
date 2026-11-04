# Landing page roadmap & image prompts

Top-to-bottom implementation phases (with state-of-the-art responsive layout & GSAP rules) alongside paste-ready prompts for every homepage illustration.

Upload the finished files inline via **Edit page** on the landing page or in **Admin → Marketing → Homepage** (once built in Phase 0). Slot IDs below are the target IDs for the redesign.

Generate the **character sheet first** and attach it as a reference image on every later prompt that includes the hedgehog, bunny, fox, or child. That is what keeps the cast looking like one cohesive book.

Do **not** generate founder portraits. Those are real photographs.

---

## Global responsive & motion architecture (applies to every phase)

Before touching individual sections, every phase must adhere to these responsive and performance standards:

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
| **Phase 3** | **"How It Works" (01 · 02 · 03)** | Eyebrow + thin terracotta rule (`1px`). 3 columns, each with circled number badge (`01`, `02`, `03`), serif title, short copy, and transparent mascot cutout (`Pip`, `Lumen`, `Bramble`) anchored at the bottom. | Below `md`: 1-column vertical timeline cards where the number + text sit on the left and the mascot cutout sits on the right (or centered below on narrow `<400px` screens) so scrolling stays compact. | `how.step1`, `how.step2`, `how.step3` |
| **Phase 4** | **"Our Books" Showcase & Wooden Shelf** | Split header (left title, right subhead). 3 square covers resting on a tactile CSS/SVG wooden shelf ledge with cast shadows; 3 value pillars aligned underneath. | Below `md`: Horizontal CSS scroll-snap carousel (`snap-x snap-mandatory`) with peek of the next book, OR stacked showcase cards, each paired directly with its pillar caption so users don't lose context. | `books.cover1`, `books.cover2`, `books.cover3` |
| **Phase 5** | **"Our Story" + Customer Stories Strip** | Warm blush/peach band (`#F9EBE2`): left narrative (`5 cols`); right two framed 4:5 founder portraits with script `&` and botanical sprigs (`7 cols`). Below: Customer Stories bar with peeking mascot trio on the divider rule. | Founder story stacks: headline & copy first, followed by the two framed portraits side-by-side in a compact 2-col grid (even on mobile, with `&` centered between them). Peeking mascots scale down to `w-44` on mobile right-aligned on the rule. | `founder.photo1`, `founder.photo2` (real photos), `testimonials.mascots` |
| **Phase 6** | **Pricing, Split FAQ & Closing CTA Band** | **Pricing:** 5/7 split (left pitch + links; right 2 photo cards + digital ebook callout). **FAQ:** 4/8 split (left header + support link; right accordion). **CTA Band:** Terracotta banner with centered CTA button & peeking mascots on right. | **Pricing:** Pitch stacks above a 2-col (`sm`) or 1-col (`xs`) card grid. **FAQ:** Header stacks above full-width touch accordions. **CTA Band:** Centered button; mascots tuck into the bottom-right corner at reduced scale without overlapping the button. | `pricing.paperback`, `pricing.hardcover`, `cta.mascots` |

---

## How to export images

| Kind | Format | Notes |
|------|--------|--------|
| Scene, book, cover, photo | WebP, quality 82–85 | Opaque. Aim under 250 KB after export. |
| Mascot, gift stack, peeking trio | WebP with alpha, quality 85–90 | Transparent background. Aim under 150 KB. |
| Tiny feature thumbs | WebP, quality 80 | Can be crops of `familiar.spread`. Aim under 35 KB. |

- Generate on the model’s largest canvas that matches the aspect below, then export at the **final pixels**. Do not upload the raw model file if it is a PNG several megabytes wide.
- For cutouts: ask for a solid pure white background, remove it, and export alpha WebP. Do not ask the model for a checkerboard.
- Leave title and body text **blank** in the picture. Set real type afterwards in Fraunces (or the marketing serif) so spelling and tracking stay sharp across all screen sizes.
- Alt text in this file is a draft. Replace it in admin if the final picture differs.

## Style bible

Paste this at the start of every prompt, then the slot prompt.

```text
Children’s picture-book illustration, hand-painted gouache and soft colored pencil on warm cream paper. Gentle golden-hour light, heirloom storybook finish, cozy and calm, not cute-plastic, not 3D, not anime, not photoreal. Palette: cream paper #FDFBF7, terracotta #E04F2E, warm amber, sage green, soft navy, chestnut brown. Soft edges, visible paper grain, no harsh outlines, no glossy plastic, no text, no letters, no watermark, no signature, no border, no frame unless the prompt asks for one.

Cast, keep identical to the reference sheet:
- Pip, a small round hedgehog with warm chestnut spines, cream belly, rosy cheeks, and a chunky knitted terracotta scarf.
- Lumen, a cream rabbit with long soft ears, rosy cheeks, and a tiny oatmeal canvas satchel.
- Bramble, a small orange fox with a cream chest, a bushy tail, and a navy neckerchief.
- A child of about six with wavy chestnut hair, warm medium skin, and a mustard pinafore over a cream shirt. The same child on every page.
```

If a prompt says “no characters”, still use the style bible and ignore the cast paragraph.

---

## Phase 0 — Foundation & Reference Sheet

###Phase 0 build checklist
- Install `gsap` and `@gsap/react`.
- Expose `--font-editorial` (`Fraunces`) and `--font-hand` (`Caveat`) in `globals.css`.
- Register all 18 image slots in `src/core/config/siteImages.ts` and new copy slots in `src/core/config/siteContent.ts`.
- Add `HomepageTab.tsx` in **Admin → Marketing** so every image slot, alt text, and copy field can be managed in one dashboard view as well as inline on the page.

### `0. Character sheet` (reference only — do not upload)

Generate this once. Attach it to every later character prompt.

**Canvas:** square, as large as the model allows.  
**Export:** PNG for your own reference folder. Not a site slot.

```text
Character reference sheet on a warm cream background, four full-body characters standing in a row with even spacing, plus a smaller head study of each above them. Same size, same ground line, facing three-quarters toward the viewer, neutral friendly expressions, feet visible, no overlap.

Left to right: Pip the hedgehog in a terracotta knitted scarf; Lumen the cream rabbit with an oatmeal satchel; Bramble the orange fox with a navy neckerchief; a six-year-old child with wavy chestnut hair and a mustard pinafore.

Flat even lighting so the designs read clearly. Lots of empty cream around them. No scenery, no text, no labels.
```

---

## Phase 1 — Editorial Hero & Angled Spread Bridge

### Phase 1 responsive & motion notes
- **Desktop (`lg+`):** 12-column grid (`5 cols` left copy + CTA + handwritten note, `7 cols` right standing book). The angled open spread (`hero.openSpread`) sits below in a centered `max-w-4xl` wrapper with negative bottom margin (`-mb-20`) so it bridges into Phase 2. GSAP `ScrollTrigger` (`scrub: 0.6`, desktop only) gently rotates it from `-2.5deg` to `0deg` and lifts it slightly on scroll.
- **Mobile & Tablet (`< lg`):** Left-aligned or centered single column (`pt-24 pb-12`). CTA button is full-width on `< sm` (`h-13`), inline pill on `sm+`. `hero.standingBook` renders immediately below the CTA with `priority` + `fetchPriority="high"` and `sizes="(max-width: 1024px) 92vw, 580px"`. `hero.openSpread` tucks underneath (`-mt-4`) with static rotation (`-1.5deg`) and no scroll-jacking.

### `hero.standingBook`

Standing hardcover on a desk, the main hero LCP image.  
**Generate:** landscape, about 7:6. **Export:** 1400×1200 WebP.  
**Responsive `sizes`:** `(max-width: 640px) 92vw, (max-width: 1024px) 75vw, 580px`  
**Alt:** A cream hardcover picture book titled Emma’s Bravest Day, standing open on a sunlit wooden desk beside a small vase of flowers.

```text
A square cream hardcover children’s book standing upright on a pale oak desk, slightly open so a warm illustrated endpaper peeks out. The cover art is a sunlit meadow with the child, Pip, Lumen, and Bramble walking together, small wildflowers, soft sky. Cover title area is a blank cream band at the top — no letters. A linen bookmark ribbon in terracotta hangs from the top. Beside the book: a small ceramic bud vase with three wildflowers, two slim closed books stacked flat, a round wooden pencil cup. Soft window light from the left, shallow depth, cream wall behind. Photographed-as-illustration: the book is a real object, the cover art is painted. No readable words anywhere.
```

After export, set the cover title **Emma’s Bravest Day** in the blank band.

### `hero.openSpread`

Angled open book that overlaps the next section.  
**Generate:** landscape 16:9. **Export:** 1600×900 WebP (transparent if the desk should disappear; otherwise opaque on `#FDFBF7`).  
**Responsive `sizes`:** `(max-width: 1024px) 94vw, 860px`  
**Alt:** An open picture book showing a child and animal friends in a sunlit treehouse story.

```text
An open children’s picture book lying at a gentle angle, seen from slightly above. Left page: a full painted scene of a cozy treehouse in a flowering tree, the child reading on a cushion, Pip, Lumen, and Bramble beside them, warm late-afternoon light. Right page: the same painting style continuing into a quiet garden path. Text areas are blank cream rectangles, no letters. Thick cream paper, visible gutter, soft shadow under the book on a plain cream surface. No hands. No border.
```

---

## Phase 2 — "A familiar face. On every page."

### Phase 2 responsive & motion notes
- **Desktop (`lg+`):** 12-column grid (`7 cols` left `familiar.spread`, `5 cols` right heading, body, and 3 stacked horizontal feature cards).
- **Mobile & Tablet (`< lg`):** Heading and intro paragraph render first, followed by `familiar.spread`, followed by the 3 horizontal feature cards (`grid-cols-[72px_1fr]` on mobile, `grid-cols-[88px_1fr]` on `sm+`) so each thumbnail stays crisp beside its title and one-liner.

### `familiar.spread`

Large open book, left column.  
**Generate:** 4:3 landscape. **Export:** 1400×1050 WebP.  
**Responsive `sizes`:** `(max-width: 1024px) 92vw, 620px`  
**Alt:** An open storybook spread of a child and three animal friends outside a storybook house.

```text
Open picture book lying flat, viewed from above, both pages fully visible. Left page: the child and Pip on a doorstep of a warm cottage, looking toward a starry window. Right page: Lumen and Bramble in a flower garden with the cottage behind them. Same characters as the reference sheet. Blank cream text boxes, no letters. Soft shadow in the gutter only. Cream table, no other props.
```

### `familiar.thumb1` `familiar.thumb2` `familiar.thumb3`

Prefer **crops** of `familiar.spread` so the face matches. Generate these only if a crop is too tight.

**Export each:** 640×480 WebP (displayed near 80×60).  
**Responsive `sizes`:** `96px`  
**Alts:**

- thumb1: Close portrait of the child from the storybook, rosy and calm.
- thumb2: Pip, Lumen, and Bramble together in the same painted style.
- thumb3: A small storybook landscape with cottage, garden, and warm sky.

```text
Three separate small paintings, same style and same characters as the open spread, each on its own cream square, no text:
1. Head-and-shoulders portrait of the child, gentle smile, mustard pinafore visible, soft garden behind.
2. Pip, Lumen, and Bramble sitting together, full faces visible, no child.
3. Wide cottage-and-garden landscape, no close-up faces, same light as the spread.
```

---

## Phase 3 — "How it works" (01 · 02 · 03)

### Phase 3 responsive & motion notes
- **Desktop (`md+`):** 3 equal columns under the `HOW IT WORKS` eyebrow and `1px` terracotta rule. Each column aligns the circled step badge + title + copy at the top and the transparent mascot cutout (`aspect-[6/5]`) along a shared baseline at the bottom.
- **Mobile (`< md`):** Stacks into 3 compact cards with subtle bottom dividers. The step badge + title + body sit above a centered `max-w-[240px]` mascot illustration so the user never has to scroll past giant full-width mascots on a phone.

Cutouts. White background, then remove it.  
**Generate each:** square. **Export:** 900×750 transparent WebP, subject sitting in the lower two-thirds.  
**Responsive `sizes`:** `(max-width: 768px) 240px, 320px`

### `how.step1`

**Alt:** Pip the hedgehog writing in a small notebook with a pencil.

```text
Pip the hedgehog alone, sitting, writing in a small cream notebook with a short pencil. Terracotta scarf. Isolated on a solid pure white background. Full body visible, centered, soft contact shadow only. No desk, no scenery, no text, no other characters.
```

### `how.step2`

**Alt:** Lumen the rabbit holding an open picture book that shows the child’s portrait.

```text
Lumen the rabbit alone, standing, holding an open picture book toward the viewer. The visible page is a simple painted portrait of the child, no letters. Oatmeal satchel at the hip. Isolated on a solid pure white background. Full body visible, soft contact shadow only. No scenery, no text, no other characters.
```

### `how.step3`

**Alt:** Bramble the fox tying a ribbon around a small stack of picture books.

```text
Bramble the fox alone, sitting, tying a terracotta ribbon around a stack of three cream picture books. Navy neckerchief. Isolated on a solid pure white background. Full body and the book stack visible, soft contact shadow only. No gift wrap pattern, no scenery, no text, no other characters.
```

---

## Phase 4 — "Our books" Showcase & Wooden Shelf

### Phase 4 responsive & motion notes
- **Desktop (`md+`):** Split header (`h2` left, descriptive lead right). Below: 3 square covers (`1:1`) sitting on a full-bleed warm oak shelf ledge (`h-5` wood grain gradient + soft drop shadow underneath), followed by a 3-column caption strip (`Timeless themes`, `Personalized for your child`, `Beautifully illustrated`).
- **Mobile (`< md`):** Each book cover pairs directly with its corresponding pillar caption in a clean vertical stack (or a swipeable `snap-x` shelf carousel with `82vw` cards and a mini wooden ledge under each book) so captions are never orphaned far below the covers.

Three **flat square covers**. The wooden shelf is built in the page, not in these files. No spine, no 3D mockup, no title type.

**Generate each:** square. **Export:** 1000×1000 WebP. Leave a blank cream title band at the bottom, about 18% of the height.  
**Responsive `sizes`:** `(max-width: 768px) 82vw, 340px`

### `books.cover1`

Title to set later: **Oliver and the Missing Star**.  
**Alt:** Picture-book cover of a child and animal friends under a night sky, searching for a missing star.

```text
Square picture-book cover illustration, full bleed. Night meadow, deep indigo sky, one bright missing gap among soft stars. The child, Pip, Lumen, and Bramble looking up, curious and calm, not scared. Firefly light, cream wildflowers. Blank cream title band across the bottom. No letters, no logo, no barcode.
```

### `books.cover2`

Title to set later: **Sophia’s Big Adventure**.  
**Alt:** Picture-book cover of a child and animal friends starting a sunny walk toward a distant castle.

```text
Square picture-book cover illustration, full bleed. Bright morning, rolling green hills, a tiny faraway castle, wildflowers. The child with a small satchel walking ahead, Pip, Lumen, and Bramble alongside, joyful but quiet. Blank cream title band across the bottom. No letters, no logo, no barcode.
```

### `books.cover3`

Title to set later: **Noah Makes a Difference**.  
**Alt:** Picture-book cover of a child and animal friends beside a coastal lighthouse at golden hour.

```text
Square picture-book cover illustration, full bleed. Coastal path, warm lighthouse, gentle sea, late golden light. The child and Pip, Lumen, and Bramble helping a small boat of flowers toward the path, kind and unhurried. Blank cream title band across the bottom. No letters, no logo, no barcode.
```

---

## Phase 5 — "Our story" and Customer Stories

### Phase 5 responsive & motion notes
- **Our Story (`FounderStory.tsx`):** Warm blush background band (`#F9EBE2`). On `lg+`, 5 columns left story text, 7 columns right for the two framed `4:5` portraits with the script `&` between them. On `< lg`, the story text stacks above the two portraits, which remain side-by-side (`grid-cols-[1fr_auto_1fr]`, `gap-3 sm:gap-6`) so the "David & Sarah" duo visual stays intact even on a `375px` phone.
- **Customer Stories (`CustomerStories.tsx`):** Below the blush band, a clean cream strip with the `CUSTOMER STORIES` eyebrow and terracotta rule. `testimonials.mascots` sits anchored to the right of the rule (`w-40 sm:w-56 lg:w-64`), with its bottom edge resting directly on the line.

### Founder portraits — photographs, not prompts

`founder.photo1` and `founder.photo2`  
**Export:** 800×1000 WebP, 4:5, face in the upper half, plain warm wall, soft window light.  
**Responsive `sizes`:** `(max-width: 640px) 42vw, 220px`  
Frames, the “&”, and the sprigs are SVG on the page. Do not generate faces of real people.

### `testimonials.mascots`

Peeking over the divider.  
**Generate:** wide 2:1. **Export:** 900×450 transparent WebP. Feet and lower bodies must be cut off by the bottom edge so they can sit on the rule.  
**Responsive `sizes`:** `(max-width: 640px) 160px, 260px`  
**Alt:** Pip, Lumen, and Bramble peeking over the edge of the page.

```text
Pip, Lumen, and Bramble in a row, peeking up over an invisible bottom edge. Only heads, shoulders, and front paws visible; bodies continue past the bottom of the frame and are cropped. They look toward the viewer, calm smiles. A little space between them. Isolated on a solid pure white background. No scenery, no text, no ground line.
```

---

## Phase 6 — Pricing, Split FAQ, and Closing Band

### Phase 6 responsive & motion notes
- **Pricing (`Pricing.tsx`):** `lg+` uses a 12-col split (`5 cols` left headline + `Compare options ->` + membership link; `7 cols` right 2 product cards + digital eBook callout bar). Below `lg`, the left column stacks above a `sm:grid-cols-2` card grid (`1 col` on `< 520px` so prices and photos never cramp).
- **FAQ (`Faq.tsx`):** `lg+` uses a 12-col split (`4 cols` sticky-feel left header + `Contact our support team ->` + botanical sprig SVG; `8 cols` right clean border-b accordions). Below `lg`, header stacks cleanly above full-width accordions with `min-h-12` tap targets.
- **Closing Band (`CtaBand.tsx`):** Full-width warm terracotta banner (`#D96B4E`). On `lg+`, left headline/subhead, center white pill button (`Create their storybook ->`), right peeking mascot trio (`cta.mascots`). On `< lg`, text and button center-stack with generous padding, and `cta.mascots` scales down (`w-44 sm:w-56`) pinned to the bottom-right edge below the button so it never overlaps interactive controls.

### `pricing.paperback`

**Generate:** about 3:2 landscape. **Export:** 1000×700 WebP.  
**Responsive `sizes`:** `(max-width: 640px) 90vw, (max-width: 1024px) 45vw, 320px`  
**Alt:** Hands holding an open paperback picture book in a sunny room.

```text
A pair of adult hands with warm medium skin holding an open paperback picture book above a soft linen lap. The pages show a painted picnic scene with the child, Pip, Lumen, and Bramble, blank text areas, no letters. The book is clearly a flexible paperback, not a thick hardcover. Natural window light, cream interior, shallow depth. No face of the adult, no readable words.
```

Set **Mia’s Kindness Quest** only if a cover is also visible. If the book is open, skip title type.

### `pricing.hardcover`

**Generate:** about 3:2 landscape. **Export:** 1000×700 WebP.  
**Responsive `sizes`:** `(max-width: 640px) 90vw, (max-width: 1024px) 45vw, 320px`  
**Alt:** A cream hardcover picture book standing on a wooden shelf in warm light.

```text
A square cream hardcover standing upright on a pale oak shelf, one book only. Cover painting: the child, Pip, Lumen, and Bramble on a hill at sunrise, hopeful and quiet. Blank cream title band. A little shelf visible above and below, soft shadow. No other books, no letters, no hands.
```

Set the title **Leo’s Brighter Tomorrow** in the blank band.

### `cta.mascots`

Same pose family as the testimonial trio, slightly larger and overlapping, for the terracotta band. You can reuse `testimonials.mascots` until this exists.

**Generate:** wide 2:1. **Export:** 900×450 transparent WebP.  
**Responsive `sizes`:** `(max-width: 640px) 176px, 280px`  
**Alt:** Pip, Lumen, and Bramble peeking up from the corner of the banner.

```text
Pip, Lumen, and Bramble grouped closer together on the right side of a wide frame, peeking up, cropped at the bottom edge. Pip slightly in front, Lumen and Bramble tucked behind. Isolated on a solid pure white background. No scenery, no text. Leave the left half of the frame empty.
```

---

## Do not generate

These stay as SVG or CSS so they stay sharp and tiny on every screen density:

- handwritten note “Big adventures for little people”
- botanical sprigs and leaves
- section rules and eyebrows
- wooden shelf, bookends, and plant (unless a later pass wants one shelf photo behind the three covers)
- founder frames and the script “&”
- nav, footer, logo, favicon, and the social share card (those stay in Branding)

## Suggested generation order

1. Character sheet, then correct anything that drifts before continuing.
2. `familiar.spread` (the likeness anchor for interiors).
3. Hero book and hero spread, using the sheet plus the spread as references.
4. How-it-works cutouts.
5. Three covers.
6. Peeking trios.
7. Pricing photos last, with the covers as reference so the objects match.
