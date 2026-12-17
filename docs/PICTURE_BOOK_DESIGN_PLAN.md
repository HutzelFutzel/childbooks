# Picture-book design plan: dynamic layouts and bestseller-quality pictures

Status: Phase 0 done; Phase 1 (evaluation harness) in progress. Phases reordered on 2026-12-17 (section 10). Written 2026-12-16 on `fix/illustration-variety-and-props`. The approach in section 3.1 was chosen on 2026-12-16. Phase 0 landed in develop on 2026-12-17: the illustration fixes (PR #24) and creative cover designs (PR #25).

## 1. Goal

A book made here should stand on a bookshop shelf next to professionally made picture books and not look out of place: every book with its own design, every page turn a new picture, pictures and layout tailored to the reader's age and to the story's mood.

Two things hold us back today:

- **Pictures.** A recurring subject is drawn on every page it is named, against its full place, at the same distance. Pages look alike and props appear that don't belong (the debug export of "Squeak Underfoot" is the reference case; its prompt-level fixes landed in Phase 0, PR #24).
- **Layout.** A book picks one of four fixed layouts (`outer-text`, `overlay-bottom`, `split-side`, `split-stack` in `books-frontend/src/core/book/layouts.ts`), and every page of the book has the same text box in the same place and one picture of the same shape. Professional books change the page design with the story: full-bleed spreads for the big moment, a small vignette on white for a quiet one, three small pictures for "hop, hop, THUMP", words set into the sky of the picture.

The plan replaces the fixed layouts with layouts designed for each book and each page, and links that design to how pictures are planned and generated.

**Covers are designed already** (`feature/creative-cover-designs`, merged in PR #25) and are not redesigned here. The evaluation harness does not draw or score them either (owner's decision, 2026-12-17). That work gives every book a cover design (one of 30 concepts with takes, a title place, one of 9 letterings and an occasional lead colour, picked so a reader's recent books don't repeat), paints wraparound covers as one picture across back, spine and front (`core/print/coverWrap.ts`), sets the spine title locally, and adds the Cover studio picker and the guide's `redesignCover` and `setCoverWrap` skills. This plan reads the cover design as an input to the interior's design (section 6.8) and reuses its pattern of a curated catalogue with a seeded pick (section 6.2).

## 2. Principles

1. **A reference sheet is for consistency, not for presence.** Anything drawn on two or more pages gets a sheet. What a page shows is a separate decision per page. A sheet is sent only for what is in that picture's frame.
2. **A book has one design language, and its pages vary within it.** Random layouts per page look chaotic. The designer invents a small family of page designs for this book (its grid, margins, type, how text meets pictures), then varies them page by page with the story.
3. **The model composes, the code measures.** A language model chooses the design in a small, structured vocabulary. Code turns it into exact rectangles that respect trim, bleed, safe area, binding gutter, minimum type size and the real width of the words. Nothing reaches print that code has not measured.
4. **Layout and picture are planned together.** The layout decides each picture's shape, whether it has a background, and where it must stay calm. The picture prompt is written from that. After the picture exists, the text is fine-tuned to where the picture actually left room.
5. **Repeat only on purpose.** The same framing three times with one thing changing is a classic device. Accidental sameness is a defect. The plan marks deliberate repeats; checks forbid the rest.
6. **Age decides the limits, the story decides the choices.** Each age band sets numbers (how many pictures on a page, how small text may be, how often a page may leave the hero out). Within them, the story's mood and pacing decide.

## 3. Chosen approach

### 3.1 The decision

Models are replaceable parts. The investment goes into what outlasts them: an evaluation loop, the book as structured data, code that measures, and a library of design taste. Seven commitments:

1. **The evaluation loop comes first.** A fixed set of 10–15 stories across age bands; every book from it rendered as thumbnails; a vision critic that scores variety, legibility of text over pictures, age fit, invented props and consistency; and the owner's own ratings now and then to keep the critic honest. Scores are kept per pipeline version and per model. A new model, a changed API or a prompt change is an experiment run against this set, adopted on evidence. Without it, an improvement can't be told from a regression.
2. **The book is structured data, owned by us.** Compositions in grid terms, text boxes, typography, picture briefs and the reference library are a stored format. Models read and write it; they never own it. An API change touches an adapter; a better model fills the same format better.
3. **Code does what can be measured; models do taste.** Print geometry, fit of the real words, contrast, minimum sizes and the gutter are deterministic code. It does not go stale and makes every model safe.
4. **Plan, draw, check, fix: a loop with a budget.** Each picture is planned, drawn, checked by a vision model against its plan, and fixed once where it fails (section 6.7). The budget starts small (best of two for the climax, one check on every other page) and grows as models get cheaper, without changing the system. The same loop later lets the designer look at finished pages and adjust their layout. Quality then no longer depends on any model getting everything right the first time.
5. **Taste is a craft library**, not one long prompt (section 3.2): small selectable cards and curated catalogues with a seeded pick, as the cover branch does. It survives model changes, admins can grow it, and the evaluation loop shows which cards help.
6. **What a model can do is data, and special tricks are extras.** Sizes, transparency, references, markup, how well a model keeps empty space: capability data, probed and corrected automatically. A provider-specific feature (OpenAI's `markup`) is an enhancement where it exists, never what the design depends on.
7. **Interior text is typeset, never painted.** Typed text is what makes translation, parent edits, several languages and print safety possible. Painted lettering stays on covers (and perhaps on display words later, behind a check).

**Deliberately not done**

- **One long prompt per step**: it breaks quietly when a model changes.
- **Fine-tuning our own model**: it ties the product to one provider and goes stale as base models improve.
- **A tool-calling agent as the foundation**: it behaves too differently across providers. It can be added later as an extra for models that do it well, behind the same schema (section 3.2).
- **Letting a model place exact coordinates**: the grid vocabulary and the code resolver keep the format stable.

### 3.2 How the knowledge is built, and why it survives a model change

Design taste, hard rules and measurement live in three different places, on purpose.

| Layer | What it holds | Where it lives | Depends on the model? |
|---|---|---|---|
| **Craft library** (taste) | How a picture-book designer and illustrator think: page families, signature devices, how to pace spreads, how text meets pictures, what works for each age | Data: small cards selected per book and page, injected into the prompt | Only in how well a model follows it |
| **Vocabulary and schema** (decisions) | What the model may decide: compositions, picture kinds, grounds, text roles, cameras | A short structured output (zod schema), the same for every provider | No: every model answers the same shape |
| **Resolver and measurement** (rules) | Print geometry, fit of the real words, minimum sizes, contrast, ink, busyness, gutter, model limits | Code (`core/book/*`, `regionAnalysis`, `bookInk`, `modelCapabilities`) | No: holds whatever the model returns |

**The craft library is the "skill" layer.** It follows patterns the code base already uses: `story/editCrafts.ts` picks only the craft briefs a request needs ("HOW A MASTER MAKES THIS KIND OF CHANGE"); `coverConcepts.ts` on the cover branch is a curated catalogue with a seeded pick; `audienceCatalog.ts` holds per-age guidance as sections that admins can edit. A design craft card has an id, when it applies (age bands, moods, page jobs, art style traits, language count, the image model's traits), a short brief in plain English and, where useful, one example. Code selects the 5–10 cards that apply to this book and page, so a prompt carries what matters instead of one essay that covers every case. Cards are admin-editable like prompt blocks and audience sections, and new cards reach saved configurations the way new prompt blocks do. Nothing in a card is provider-specific.

**Prompt templates stay thin**: they frame the task, include the selected cards, the age rules, the book's inputs and the output schema. Wording that only works for one model never goes into a template; when a provider needs framing, its adapter adds it (as the Google adapter already captions each reference image).

**Hard rules are never only in a prompt.** Fit, print safety, minimum type size, contrast, the gutter, picture aspect and size are checked and enforced in code. A weaker model makes plainer books, never broken ones. When a composition fails the checks, the model gets one repair round with the exact reasons; after that the deterministic composer builds a safe page.

**Switching models**

- **Text models** (visual plan, page plan, book designer): every call goes through the provider adapters' `generateStructured`, with reasoning and sampling parameters taken from `textModelCapabilities.ts`, and the model per action set in the admin's model configuration. Schemas are written to stay strict on OpenAI (required-but-nullable, no optional fields) and accepted by Gemini (flat objects, short enums, no recursion). The vocabulary is small enough for a mid-size model.
- **Image models**: the designer is told the drawing model's capabilities (`modelCapabilities.ts`): arbitrary sizes or ratio buckets, transparency, mask edits, reference limit, and how well it keeps empty space (`negativeSpaceControl`). A model that cannot cut out gets vignettes on the paper colour; one that keeps calm areas poorly gets text on paper instead of text over art. The OpenAI `markup` composition guide is an optional extra on models that support it; the prompt-only path is the baseline every model uses.
- **Every switch is measured.** The evaluation harness (section 9) runs the same stories through a candidate model and scores the books before an admin switches; scores are kept per model.

**Why not an agent that calls tools?** A designer that calls the resolver as a tool ("does this text fit here?") would catch problems earlier, but tool use varies more between providers and costs more calls and time. One structured answer, checked by code, plus one repair round, works the same on every model. A tool-calling designer can be added later for the models that do it well, behind the same schema.

## 4. The pipeline, end to end

| Stage | Today | Proposed |
|---|---|---|
| Story | Words only | Each page written as a new picture (started in Phase 0: `pictureBeats`, premise `pictures`) |
| Visual plan (new, one call) | none | Signature device, colour script, key images, page jobs, busy/quiet rhythm, side story |
| Page plan (screenplay) | Brief, camera, place view | Adds: subject in frame (with "part only"), background type, deliberate repeat, picture count, the page's job |
| Book design (new, one call) | One fixed layout picked in chat or studio | A book design system plus a composition for every page and spread |
| Resolver (code) | `planPageLayout` from a fixed spec | Turns compositions into exact geometry, validates, repairs or falls back |
| Pictures | One image per page, sheets for everything named | One image per picture element, sized to its frame, sheets only for what is in frame, calm zones from the text over it |
| After drawing | Calm-band retry | Text nudged into the picture's real calm area, variety check from subject boxes, best-of-two on key pages |

## 5. Page direction (from the previous brainstorm)

New fields on each screenplay spread (all required-but-nullable, so OpenAI strict output stays on):

- **`inFrame`**: who and what the picture shows, each with how much: `whole`, `part` (feet, hands, back view, silhouette, shadow, with a short note), `pov` (seen through someone's eyes, who is then out of frame). Replaces today's rule that anyone named on the page is drawn (`completeScreenplayCast` in `core/pipeline/screenplayCheck.ts` adds them; it would only add someone the brief shows, and never override `inFrame`). Generalises today's `hints`.
- **`ground`**: `scene` (the full place), `partial` (a corner, a patch of floor), `vignette` (figures and a few things on plain paper), `mood` (a flat colour or pattern that carries the feeling), `imagined` (what a character pictures). Only `scene` and `partial` send the place sheet; the others say "no place, no room drawn".
- **`repeatOf`**: the page whose framing this page deliberately repeats (one thing changes), or null. Exempts the pair from the sameness checks.
- **`job`**: `establish`, `build`, `turn`, `climax`, `rest`, `close`. Feeds the book designer.

Age limits, as numbers on each band (new `pictures` block in `core/config/audienceCatalog.ts`, enforced by `inspectScreenplay`):

| Band | Hero-less pages | Pages that are not `scene` | Shot mix | Pictures on one page |
|---|---|---|---|---|
| 0–23 months | none | most (simple grounds) | close, medium | 1 |
| 2–3 years | ≤ 1 in 6, never two in a row | up to half | mostly medium, close; a few wide | 1 (3y: up to 3 in a sequence) |
| 4–5 years | ≤ 1 in 4 | free | full range | up to 4 |
| 6+ years | free | free | full range, bolder angles | up to 4 |

## 6. Dynamic layout

### 6.1 The design vocabulary

The book designer writes compositions in this vocabulary. It is small on purpose: rich enough for every layout a picture book uses, small enough to validate.

**Surface**: a single page (left or right) or a double spread.

**Grid**: the safe area of the surface is a 12 × 12 grid (24 × 12 for a spread). Regions are given in grid cells, plus which outer edges they bleed off. Code converts cells to inches.

**Art elements** (1 to the age band's maximum):

| Kind | What it is | Background | Notes |
|---|---|---|---|
| `bleed` | A picture that runs off one or more edges | opaque | Full page, top half, the whole spread |
| `panel` | A framed picture inside the margins | opaque | Rectangle, rounded or oval frame |
| `vignette` | A figure group with no backdrop, sitting on the paper | transparent, or opaque on the exact paper colour | Quiet beats, character moments |
| `spot` | A small vignette, often several on a page | as `vignette` | Sequences ("hop, hop, THUMP"), lists, counting |
| `strip` | A row of equal panels | opaque | Time passing, three tries |

Each element carries: its region, `bleeds` (which edges), `frame` (none, rounded, oval, torn paper, …from a fixed set the renderer can draw), z-order, the picture brief it shows (an index into the page's pictures from the screenplay), and `focus` (where in the element the main subject should sit, in thirds).

**Text elements** (1 or more):

| Role | What it is |
|---|---|
| `story` | Lines of the page's words. The composition says which lines go in which box, so a page can open top-left and finish bottom-right, beside the moment each line describes |
| `display` | A word or two set large and playful: sound words ("SQUEAK!"), a shout, the last word of a refrain. Set by the renderer in a display font, never painted by the image model |
| `title` | Covers, title page |

Each text element has a region, alignment, a type scale step (from the book's type ramp), and a `ground`: `paper` (on the page colour), `art` (over a picture: the picture keeps a calm zone there), `scrim` (a soft panel behind the words, last resort).

**Page background**: paper colour from the book's palette, or a colour field (for `mood` grounds).

**Book design system** (once per book):

- the grid's margins and gutter, within code's minimums
- the type system and the ink (section 6.9)
- the paper colour
- 4 to 7 **page families**: named compositions invented for this book (for example "big moment: spread, text in the sky", "quiet: vignette on white, text below", "tries: strip of three, one line under each"). Each page uses a family and may vary it (mirror for the left page, move the text box, change the frame).

### 6.2 The book designer step

One text-model call after the screenplay (structured output, strict schema). Its input:

- format: trim size, page count, which pages are spreads, binding side
- the age band's design rules (6.4)
- the art style's design traits (6.5)
- each page's words with their line ids and word counts per language (a three-language book needs about three times the text room), the page's `job`, `ground`, `inFrame`, shot and how many pictures the screenplay asked for
- the visual plan (signature device, rhythm, key images)

Its output: the design system and one composition per page and spread, plus endpapers and a title page. Covers keep their own design from the cover branch.

**Catalogue plus invention, as covers do.** Left free, a language model converges on the same few ideas for every book; the cover branch solved this with a curated catalogue and a seeded pick that skips what the reader's recent books used. The interior does the same: a catalogue of signature devices (sound drawn as visible shapes, a cutaway, everything at floor height, a running frame motif, a map that grows…) and of page-family ideas (spread with text in the sky, vignette on white, strip of three, text that walks along a path, a page split by day and night…), each with takes. Code picks two or three candidates per book from the seed, avoiding the reader's recent books (the same per-user memory the cover branch keeps for cover designs); the designer chooses among them and invents the details. The catalogue is where taste lives and can grow; the model adapts it to the story.

Its prompt teaches design, not only the schema: page turns and where the eye lands last on a right-hand page, text placed beside the moment it describes, white space for quiet, bleed for energy, the climax on the biggest surface, rhythm of busy and quiet spreads, consistency through families, how the youngest readers need one picture and large text in a predictable place, how a sequence carries repetition.

### 6.3 The resolver (code)

`core/book/composition.ts` (new) replaces `planPageLayout` for new books. For each composition it:

1. Converts grid cells to page rectangles inside the safe area; bleeds extend to the bleed line (`core/book/format.ts` already computes margins, gutter and bleed).
2. Measures every text element with the real font and the real words, in every book language, using the existing fitting (`pageTextRoom`, `fitBookBodyText`, `core/book/languageLayout.ts`). A box that does not fit grows into its slack, then shrinks type down to the band's minimum, then fails.
3. Checks: no text or face across the binding gutter of a spread; no text in the bleed; minimum type size for the band; minimum picture size for print (the planned upscale must stay within `printPrep` limits); each picture's aspect within what the image model can draw (1:3 to 3:1 for GPT Image; Gemini's ratio buckets); overlap only where the composition says (text over `art` ground).
4. Derives for each picture: its pixel size (6.6), whether it is transparent, its calm zones (every `art`-ground text box over it, in the picture's own coordinates, plus the existing `calmOvershoot`), its focal zone, and which edges are bleed or binding.
5. On failure, returns the reasons to the designer for one repair call. If that fails too, a deterministic composer builds a plain, safe composition for that page from the family's defaults (and, last of all, the equivalent of today's `split-stack`), so a book never stalls.

The resolved geometry is written into `design.pages[pageId]` exactly as today (`TextBox` and `ImageElement` with rects), so the editor, ink, print, preflight and ebook renderers keep working on rectangles. What changes is where the rectangles come from. A page with several pictures has several `ImageElement`s, each with its own `illustrationId` (today one per page).

### 6.4 Age design rules

A new `design` block on each audience band (admin-editable, like `density`):

| Rule | 0–23 m | 2–3 y | 4–5 y | 6–7 y | 8+ y |
|---|---|---|---|---|---|
| Body type, minimum | 28 pt | 22 pt | 18 pt | 15 pt | 13 pt |
| Text boxes per page | 1 | 1–2 | 1–3 | 1–3 | 1–2 |
| Text position | same every page | mostly the same | free | free | free |
| Pictures per page | 1 | 1 (3 y: ≤ 3 spots) | ≤ 4 | ≤ 4 | ≤ 2 |
| Text over pictures | no | calm sky/floor only | yes | yes | yes |
| Display words | no | yes, ≤ 1 per page | yes | yes | rare |
| Spreads | none | 1–2 | 2–4 | as the story needs | as the story needs |

(Values are starting points to tune with real books.)

### 6.5 Art style design traits

Each art style gets design traits next to its prompt text (admin, `ArtStylesTab`): `edges` (crisp / soft / painterly: painterly styles suit vignettes that fade into paper), `cutouts` (works as transparent cutouts or not), `textOverArt` (does the style leave calm areas naturally), `paper` (the paper colour it looks best on). Style prompt text stops describing composition (today "Dreamy Minimal" asks for tiny figures in empty space on every page); composition comes from the page.

### 6.6 How the layout drives image generation

Based on the GPT Image docs (developers.openai.com/api/docs/models and the image-generation guide, read 2026-12-16) and our adapters (`core/providers/openai`, `core/config/modelCapabilities.ts`):

- **One image per picture element.** A page with three spots makes three images, each with the same references. This avoids asking a model to draw the same character three times in one picture, which today's duplicate-removal pass would fight.
- **Size from the element.** GPT Image 2.5/2.6 take custom sizes: both edges multiples of 16, ratio between 1:3 and 3:1, longest edge ≤ 3840, total 655,360 to 8,294,400 pixels; above 2560×1440 is labelled experimental on 2.5. `resolveArbitrary` already searches this space; its limits in `modelCapabilities.ts` (max edge 3824, budget about 3.69 MP) should be checked against the docs. Spots render small (cheap, fast); a spread renders at the largest stable size. Gemini snaps to its ratio buckets, so the designer is told the model's buckets when Gemini draws pictures.
- **Transparency per element.** `vignette` and `spot` request `background: "transparent"` with `output_format: "png"` or `"webp"` where the model supports it (the docs don't say per model; today only `gpt-image-2*` is marked as supporting it, so probe 2.5/2.6 once and record it in capabilities). Otherwise they render opaque on the exact paper colour, which reads the same in print. The existing cutout check (`isCutout`) and retry stay.
- **Calm zones and focus in the prompt**, in the picture's own frame: "the top third stays open sky; the main subject sits in the lower right third". Text over a picture is the only reason to ask for calm.
- **Composition guide (experiment).** The 2.5/2.6 edit endpoint accepts a `markup` layer: a transparent PNG drawn over the first input image (same size; not combinable with `mask`). Sending a blank canvas in the paper colour as the first image, with a markup sketch of the calm zone and the subject's place, may hold composition far better than words. Test it against prompt-only on 30 pages before adopting it.
- **Quality and complexity per element.** The `quality` levels are `low` to `max`; 2.6 adds `complexity` (`low`/`medium`/`high`, default `high`, no extra fee), which the guide says helps complex layouts but can add drift. Use higher quality for spreads and the cover, lower for spots. The Spark quote must price per element (`plannedRenderSize`, `generationQuotes`), which is a product change: follow the `product-changes` skill.
- **Best of two** on the climax: `n: 2`, then the check of section 6.7 picks the one that follows the brief and keeps the calm zone.
- **`safety_identifier`**: the guide recommends a hashed per-user id; send a hash of the uid, never the uid or email.

### 6.7 After the picture exists

1. **Fit text to the real picture.** For each text box over art, find the calmest region near the planned box (`core/book/regionAnalysis.ts` and `holdCalmArea` already measure busyness) and move the box within its allowed slack. Only if nothing fits: redraw once with the calm zone restated (today's `layoutCalmRetry`), then a scrim.
2. **Variety check from what we already store.** Each picture records where its subjects are (`depicted` boxes). If a page's main subject has the same place and size as on a neighbouring page that is not a deliberate `repeatOf`, redraw it once with a stronger camera instruction. No extra vision call.
3. **Ink**: every text box over a picture is measured and inked as section 6.9 describes.
4. **Check and fix, within the book's budget** (section 3.1, commitment 4). A vision model compares the finished picture with its plan: the subject in frame and how much of it, the background type, the camera, nothing invented, the calm area where text sits. A picture that fails gets one targeted redraw that names what was wrong. Pages whose plan marks them as key (the cover, the climax) are drawn twice and the better one kept. The budget per book (how many checks and redraws) is an admin setting, priced into the Spark quote, and raised as model prices fall.

### 6.8 One book, one design: interior and cover

The cover design is picked first (the cover branch stamps it on the screenplay's covers). The interior designer reads it and carries it inside:

- **Lettering**: the interior's display words (6.1) take a typeset face that matches the cover's lettering (chunky hand-lettering, classic serif, cut paper, bold graphic…), so "SQUEAK!" on page 6 looks like it belongs to the title.
- **Lead colour**: when the cover has a lead colour, it becomes the book's accent (paper tint, display-word colour, endpapers).
- **Concept echoes**: the title page reuses the cover concept small (a vignette of the same idea); endpapers continue the wraparound's world or pattern the book's motifs; the last spread may rhyme with the cover.
- **Geometry stays separate**: covers keep `coverWrap` and their lettering checks; the interior resolver (6.3) never lays out covers.

### 6.9 Type and ink

The design system includes the book's typography, and text over pictures gets its colour from the picture it sits on. Much of the measuring exists already and is kept: `chooseInk` (`core/book/regionAnalysis.ts`) judges contrast against the worst 10% of the pixels under the words, tries a dark and a light ink tinted toward the picture first, and grades the result none / shadow / scrim; `bookInkOf` (`core/book/bookInk.ts`) settles one ink for the whole book with a halo or a plate where a page needs it; `bookFonts.ts` checks that a font prints every letter of every book language. Today all of this is keyed to a fixed layout's slots (`IllustrationImage.textInk[slotId]`); it moves to text box ids so it works for any number of boxes.

**The type system (chosen by the designer, checked by code)**

- **Two faces at most**: one body face and one display face. The display face matches the cover's lettering (6.8).
- **Chosen from fonts we license and measure** (`check:book-fonts`), filtered before the designer sees them: every letter of every book language, legible at the band's minimum size, and suited to the band. For readers learning to read (about 4–7, reading alone or with help) prefer faces with a single-storey a and g, the shapes children are taught.
- **Sizes and spacing from the age rules** (6.4): body size, line height, line length (about 35–60 characters for young readers), ragged edges, never justified, no hyphenation for early readers.
- **Ink on paper**: a deep colour taken from the art style's palette or the cover's lead colour rather than pure black, checked for contrast against the paper colour.
- **Other languages**: the same face and ink, with the existing derived tone for the second and third language.

**Text over a picture: plan the tone, then measure, then treat**

1. **Decide the ink first, then ask the picture for the right ground.** The book's story ink is decided with the design (dark on most books). The prompt for a picture with words over it asks for a calm area *of the right tone* under them: "the top third is open, pale morning sky" for dark ink, "the lower third is deep, quiet night" for light ink. Asking only for calm leaves the tone to chance; asking for the tone makes one ink work across the book.
2. **Measure each box on the finished picture** with `chooseInk` and `regionBusyness`, in the picture's own coordinates, never across a spread's gutter.
3. **Keep story text consistent, let display words be lively.** Story words keep the book's one ink (`bookInkOf`); a page that differs looks like another book. Display words ("SQUEAK!") may take a colour from the picture's own palette that reaches the contrast target, with an outline or drop shadow from the cover lettering's style.
4. **Treat a box that does not read, lightest first**: a soft halo; move the box within its slack to a calmer, better-toned spot (6.7); soften the picture locally under the words only (a gentle blur and lift or deepen of busy detail, the treatment the cover branch built for the spine title); a plate in the book's one plate style; as a last resort, redraw the picture once with the calm area restated. Plates on more than a third of pages become the book's look, as `bookInkOf` already decides.
5. **Allow for print.** Ink and paper darken in print, so the targets carry a margin above screen contrast (4.5:1 for body text, 3:1 for display text of 24 pt and up, plus a margin to be tuned against printed proofs). Light text on dark art gets a minimum weight and size, because thin light letters fill in on press.
6. **The parent can always override.** A colour the parent chose is never changed again (`colorSource: "user"`, as today).

## 7. Removing the fixed layouts

- **Chat**: remove the layout question from book setup (`BookSetupWell.tsx`, `BookSetupChoices.tsx` `PageLayoutChoice`, `bookActions.chooseBookLayout`, the `layout` writer in `core/guide/patch.ts`, `slots.ts`, `journey.ts`, agent `requirements.ts`, `commands/book.ts`, `relevance.ts`). The chat's new storyboard and skills are in section 8.
- **Studio**: remove `LayoutQuestion` (`setupPickers.tsx`) and the schematic picker; add "Redesign page" and "Redesign book" actions, and keep free editing of boxes. `StudioContext` auto-relayout becomes "re-resolve this page's composition".
- **Admin**: `LayoutsTab` becomes "Book design rules": the age design rules (6.4), the composition QC settings that live on `LayoutsConfig` today (subject inset, calm overshoot, busyness threshold), frame styles, and display fonts. `appConfig/layouts` keeps its document for these. Premium layouts (`entitlements.layoutAllowed`) go; if a premium design tier is wanted, it gates features (spreads count, best-of-two) instead.
- **Screenplay**: `placementGuidance` from a layout is replaced by the age design rules and the planned picture count.
- **Stored data**: `BookConfig.layoutId`, `compositionMode`, `textBand` stay readable. New books get `config.design` (the design system) and `design.pages[*].composition` (the composition the geometry came from). `planBasis` and the print fingerprint hash the composition instead of `layoutId`.
- **Existing books keep their pages.** Their `design.pages` already hold concrete rectangles, so nothing has to be converted to keep them printable. A book on a legacy layout shows "Redesign book" to move to the new system; until then the old code path draws its new pages (kept behind the legacy ids, then retired once no active book uses it).

## 8. Chat and feedback

The biggest change for parents is when and at what level they give feedback. Today it comes after every picture is drawn and paid for, as corrections to pixels. With this plan most of it comes before drawing, free, as design decisions; after drawing, changes act on the book's design data, and only the pictures a change really affects are redrawn.

### 8.1 Today

- **Before drawing**: the setup card (`BookSetupWell`) asks for a format and one of four layouts, then the art style and the cover words. The draw card (`drawBook`) shows what goes into the book and its price. The parent never sees how a page will look until everything is drawn.
- **After drawing**: skills patch the result. `editPicture` changes something inside one picture or redraws it (mode `new`); `moveText` nudges text a step; `setTextColor`, `setTextFont`, `setTextSize`, `setTextAlign` restyle boxes; `setPagePicture` takes a picture off a page; `restorePicture` brings back an earlier version; `refreshPictures` redraws pictures after a character changed.
- **A layout change** (`changeBookSetup` with part `layout`) asks the four-layout question again and re-lays out every page; pictures drawn for the old shape may no longer fit.
- **The parent finds every defect** and names it page by page.
- **Nothing is learned**: a correction fixes one page; the next book starts from scratch.

### 8.2 With this plan

1. **A storyboard before drawing.** After the book designer runs, the chat shows the book as a flat plan: a wireframe of every spread (where the words sit, the picture shapes, which pages are double spreads) with a line on what each picture shows ("only her feet", "vignette, no room drawn"), and one sentence on the book's idea ("everything seen from floor height; the squeak drawn as a little swirl"). It costs one text call and no images, so every change made here is free. The main button stays "Looks good, draw it", so a parent who does not want to look is not slowed down. The studio shows the same storyboard as a view.
2. **Feedback in design terms, with its cost known before it happens.** Every request maps onto the stored format and is sorted by what it costs:
   - *Free and instant*, geometry only: "put the words at the top", "move the text next to her" (within the room the picture left); "bigger text everywhere", "a rounder font", "warmer text colour" (through the design system, so every page stays consistent).
   - *Redraws only the pictures affected*, price shown first: "make page 7 a double spread", "show only her feet here", "no background on this one".
   - *Takes*: "redesign this page" offers two or three wireframe alternatives to pick from, free, like the Cover studio's "Another take"; "redesign the book" does the same for the design system and its page families.
3. **Fewer defects to report.** The check-and-fix loop (6.7) catches invented props, the wrong subject in frame, ignored cameras and unreadable text before the parent sees a page, so the chat is left for taste.
4. **"It's boring" becomes actionable.** Each page stores its camera, background, what is in frame and where its subject landed, so the guide can diagnose and propose a concrete change ("page 5 repeats page 4's framing; I'll show it from floor height, only her feet and the board") instead of redrawing and hoping.
5. **The parent's own edits are kept.** A box the parent moved (`placedByReader`) or a colour they chose (`colorSource: "user"`) is locked; redesigning a page or the book works around it.
6. **Feedback teaches the system.**
   - *Per parent*: lasting preferences are remembered as fields ("text on plain paper", "larger type"), never as their words, and the next book starts from them, the way the cover branch remembers a reader's recent cover designs.
   - *Per design idea*: every redesign request, "not quite" reaction or reverted change is recorded against the craft card or catalogue idea that made the page. Ideas parents keep turning down leave the catalogue.
   - *For the critic*: an optional heart or "not quite" on each page calibrates the vision critic alongside the owner's ratings (3.1).

| | Today | With this plan |
|---|---|---|
| Layout choice | One of four, before drawing | None; the designer decides and the parent sees a storyboard |
| First look at the design | After everything is drawn and paid | Free storyboard before drawing |
| What feedback changes | Pixels, one page at a time | The book's design data; only the pictures affected are redrawn |
| Cost of a change | A redraw price per change | Free geometry changes, priced redraws, free takes |
| Book-wide changes | The layout question again; pictures may no longer fit | Through the design system, the same on every page |
| Who finds defects | The parent | The check-and-fix loop first, the parent for taste |
| Learning | None | Per-parent preferences, per-idea results, critic calibration |

### 8.3 Chat skills to add, change and remove

Every skill below is built as the `guide-agent-skills` skill describes: an id in `GUIDE_COMMAND_IDS`, a `CommandDef` with `motion`, `summary`, `args`, `examples`, `help`, `requires` and `suggest`, guide lines in English and German, a manual test in `docs/STUDIO-GUIDE-CHAT-AGENT-TESTS.md`, and `yarn check:guide` and `yarn check:motion` passing. Skills that redraw are `paid`; every write is `undoable`. Where a motion kind or part is missing, it is added to `motion.ts` together with its studio animation in the same change.

**New**

| Skill | What the parent says | What it changes | Cost | Motion |
|---|---|---|---|---|
| `reviewStoryboard` (a well, not a command) | "Show me how the pages will look" | Shows the storyboard before drawing; "Looks good" continues to `drawBook` | free | `navigate`; a new `storyboard` part |
| `changePageDesign` | "Make page 7 a double spread", "put three little pictures on this page", "more white space here" | The page's composition (surface, picture kinds and count, text roles) | free while not drawn; redraws affected pictures after | `reflow` on `art` and `pageText` |
| `placeText` | "Put the words at the top", "move the text next to her", "words on the paper, not on the picture" | Text regions and grounds of the page or the whole book | free; a redraw only when a picture must leave a new calm area | `reflow` on `pageText` |
| `changeInFrame` | "Show only her feet here", "show what she sees", "leave the dog out of this one" | The page's `inFrame` | redraws that picture | `picture` on `art` |
| `changeBackground` | "No background on this page", "make it just colour behind her", "show the whole hallway" | The page's `ground` | redraws that picture | `picture` on `art` |
| `redesignPage` | "Design this page again", "something more exciting here" | Offers two or three takes (wireframes) of the page's composition and direction | free to see; a pick redraws if pictures change | `choice` |
| `redesignBook` | "Design the whole book differently", "make it calmer" | Offers takes on the design system and page families; keeps the parent's locked edits | free to see; drawing follows the storyboard | `choice` |
| `changeTypography` | "A rounder font", "bigger text everywhere", "warmer text colour" | The book's type system and ink (6.9), every page at once | free | `property` on `pageText` |
| `reactToPage` | "I love this one", "not quite" (also a button on each page) | Records the reaction; "not quite" also offers `redesignPage` | free | `none` (records only) |

**Changed**

| Skill | Change |
|---|---|
| `changeBookSetup` (and `changeSize`) | Drops the `layout` part; keeps the format. "A different layout" now goes to `redesignBook`. |
| `editPicture` | Stays for changes inside a picture. Mode `new` reads the page's direction, so a fresh picture keeps its planned frame, background and camera unless the parent asks otherwise; it is routed to `changeInFrame` or `changeBackground` when that is what the parent means. |
| `moveText` | Moves the box within its allowed room first; beyond it, offers `placeText`. |
| `setTextFont`, `changeFont`, `setTextSize`, `largerText`, `smallerText`, `setTextColor`, `textColor` | A request for the whole book goes through the design system (`changeTypography`) so every page stays consistent; a request for one page or one language stays as today. |
| `setTextAlign`, `centerText` | Justify is refused for early readers (6.9), with the reason. |
| `setPagePicture` | Becomes one choice of `changeInFrame` ("no picture on this page"); kept as an alias so its phrasings still work. |
| `setLanguageLayout`, `languagesSideBySide` | Act on the page's text elements instead of a layout slot; "facing" can give each language its own text box. |
| `refreshPictures` | Also redraws pictures whose frame changed after a redesign. |
| `checkPrint` | Reports compositions the resolver had to fall back on, with "redesign this page" as the fix. |

**Removed**

- The layout question in the setup card (`BookSetupChoices` `PageLayoutChoice`, `bookActions.chooseBookLayout`) and the `layout` writer in `core/guide/patch.ts`, with their entries in `slots.ts`, `journey.ts`, agent `requirements.ts` and `relevance.ts`.

**Journey**

- The draw card follows the storyboard, and the storyboard follows the book designer.
- A parent who skips the storyboard draws as today; the storyboard stays available as a view.
- After drawing, the guide may raise at most one design observation on its own ("page 5 and 6 look alike; want me to show 6 from her feet?"), and only when the variety check found a problem it could not fix itself.

## 9. Other quality levers

1. **Visual plan** (section 4): one call before the page plan sets the signature device, colour script, key images, bookend images and rhythm. Its output feeds the screenplay and the designer.
2. **Display lettering** for sound words and refrains (6.1 `display`), set in type: the single biggest "real book" signal for ages 2–5.
3. **Endpapers, title page, dedication**: endpapers as a pattern of the book's motifs (one image, tiled or a single spread), a title-page vignette, the closing image on the back cover.
4. **Personal Easter eggs**: the chat asks for one thing the child loves (a teddy, a blanket) and the side story or the backgrounds hide it. Recurs, so it gets a sheet.
5. **Style descriptions** carry rendering only, plus design traits (6.5).
6. **Image quality settings**: dev currently renders pages, covers and sheets at `low` (admin generation tuning). Decide a default per element kind together with pricing.
7. **Evaluation harness** (section 3.1, commitment 1; phase 1): extend `scripts/screenplay-eval` with a book-level run over the fixed story set, render thumbnails of every spread, and score with a vision critic (variety, readability of text over art, age fit, invented props, consistency). The owner rates a sample now and then so the critic stays calibrated. Scores are stored per pipeline version and per model, and every change to prompts, craft cards, the designer or a model is judged against them before release.

## 10. Phases

| Phase | Scope | Outcome |
|---|---|---|
| 0 ✅ | Done: the prompt and analysis fixes (PR #24) and `feature/creative-cover-designs` (PR #25) are merged into develop | Fewer invented props, more varied pictures, designed covers |
| 1 | **Evaluation harness** (design: `docs/PICTURE_BOOK_EVAL_DESIGN.md`): the story set, book thumbnails, the vision critic, owner ratings for calibration, a baseline score of today's pipeline, runs per model. Runs on the owner's computer | Every later phase, prompt change and model switch is measured |
| 2 | **Concept first, then page direction, on today's layouts**: the visual plan (section 4: signature device, colour script, key images, busy/quiet rhythm) written before the page plan and read by it; `inFrame`, `ground`, `repeatOf`, `job`; sheets only for what is in frame; age picture limits; the first craft cards and catalogues (signature devices) with the seeded pick; best of two on the climax; text moved to the picture's real calm area (6.7, step 1); chat skills `changeInFrame`, `changeBackground`, and the `editPicture` and `setPagePicture` changes | Books planned top-down like an illustrator's; pictures without the hero or without a place, on purpose; parents see the gain without waiting for the new layouts |
| 3 | **Check and fix loop**: a vision check per picture against its plan (built from the Phase 1 critic) with one targeted redraw; a character-consistency check against the sheets; the variety check from `depicted` boxes; the budget per book (open decision 6); `reactToPage` and the learning from feedback (8.2) | Fewer defects reach the parent; quality no longer depends on a first draw |
| 4 | **Book format and code layer**: the composition vocabulary and resolver behind a flag, fed by a deterministic composer that reproduces today's four layouts; type and ink keyed by text box; capability probes (transparency and sizes on GPT Image 2.5/2.6) | The engine, print and editor run on compositions instead of fixed specs, with no change for parents yet |
| 5 | **Book designer**, shipped in steps, each measured first: (a) the design step with page-family catalogues, age design rules, art style traits and the type system, for new books behind a flag; (b) the storyboard and the chat skills `changePageDesign`, `placeText`, `redesignPage`, `redesignBook`, `changeTypography`, with the changed skills of 8.3; (c) removing the layout choice from chat, studio and admin. One image per picture element and several pictures on one page come last, and only once the evaluation shows characters stay consistent across separate images; they need per-element pricing | Every book designed for itself |
| 6 | **Finishing**: display lettering, endpapers and title page, Easter eggs, the markup composition experiment, transparency per element | The finishing that makes it look like a shop book |

The order was changed on 2026-12-17 so that the book is planned top-down (concept, then pages) from the first phase that changes pictures, and so that improvements parents can see (page direction, best of two, check and fix) come before the large layout rewrite, which has no visible effect until its designer ships.

Each phase ships on its own, keeps existing books printable, and is released only when the evaluation set scores at least as well as before.

After the merge, the page-only blocks of the page-illustration template (`camera`, `freshStaging`, `objectsInScene`, `setViewPart`, `styleNotFraming`) were checked to stay off covers: they are gated on `hasCamera`, `hasObjects` and `hasSetView`, which only a fresh page (`freshPage`, never a cover) sets, and `check:screenplay` now asserts it for a cover that carries a shot, an object and a set view.

## 11. Open decisions

1. Several pictures on one page cost more provider calls. Price per picture element, or keep a per-page price and absorb spots?
2. Should parents ever choose a design direction for the interior (for example "calm and airy" versus "bold and busy", or a few book-design takes to pick from, as the Cover studio offers cover ideas), or is it fully automatic with "Redesign" as the only control?
3. Display lettering: our licensed fonts only, or add a few hand-lettered display fonts to match the cover branch's nine letterings?
4. Is the markup composition experiment worth a provider-specific path, given Gemini has no equivalent?
5. Where legacy layouts end: keep the old path indefinitely for old books, or migrate them all with one "Redesign book" pass?
6. The check-and-fix budget per book: how many vision checks and redraws a book may spend, and whether it is priced into Sparks or absorbed.
7. Should the storyboard be shown to every parent before drawing, or only offered ("Want to see how the pages will look first?")?
