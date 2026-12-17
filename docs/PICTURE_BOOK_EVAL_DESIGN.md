# Phase 1 design: the book evaluation harness

Status: proposal for review, nothing built. Implements `docs/PICTURE_BOOK_DESIGN_PLAN.md` section 3.1 commitment 1 and section 9 item 7. Written 2026-12-17 on `feature/picture-book-eval-harness`.

## 1. What it is for

One command turns a fixed set of stories into finished books, photographs every spread, scores them with code and with a vision critic, and compares the result with an earlier run. Every later phase, prompt change and model switch is judged by it. Two numbers matter most: how a run compares with the baseline, and how much two runs of the *same* pipeline differ (the noise floor). A change is adopted only when it beats the noise floor.

```bash
yarn eval:book                                  # every story, 1 book each, critic on
yarn eval:book --case squeak-underfoot          # one story
yarn eval:book --image-model openai/gpt-image-2.6 --label gpt26   # a candidate model
yarn eval:book --rescore <run dir>              # critic and metrics again, nothing drawn
yarn eval:book --compare <summary.json>         # deltas against a run
yarn eval:book --rate <run dir>                 # write the owner's rating page for a run
yarn eval:book --import-ratings <ratings.json>  # take the owner's ratings in
```

Like `eval:screenplay` it is live, costs money, and is never part of CI. It runs on the owner's computer (decided 2026-12-17), which has the provider keys and admin access; the default image model for runs is GPT Image 2.6 Flare (`gpt-image-2.6-flare`), quality `medium` for pages and sheets and `high` for the cover, complexity at its default.

## 2. The story set

**12 stories**, every age band and the cases that break pictures today. Seven exist already as `scripts/screenplay-eval/fixtures.ts` (story, cast with descriptions, heights, expectations); five are new.

| Story | Band | Probes | Source |
| --- | --- | --- | --- |
| grandma-cat | 3–5 | hidden character, reveals | existing |
| duck-bath | 2 y | one subject, repetition, toddler legibility | existing |
| lighthouse-lamp | 3–5 | night, light carrying the arc, wide places | existing |
| stomping-verse | 4–5 | rhyme, sound words, motion | existing |
| kite-journey | 6–7 | many places, travel, a dog | existing |
| fox-bedtime | 3 y | animals only, quiet ending | existing |
| opa-verstecken | 3–5, German | hiding game, non-English words over art | existing |
| squeak-underfoot | 3–5 | the reference failure: recurring object, invented props, same framing | `scripts/fixtures/squeak-underfoot.txt` |
| baby-goodnight | 12–23 m | single subject per page, very large text | new |
| market-search | 4–5 | busy scenes, many objects, text over busy art | new |
| two-languages | 4–5, en + de | twice the text room over pictures | new |
| dragon-library | 8–9 | longer text, bolder cameras, consistency over many pages | new |

**Stored** in `scripts/book-eval/stories.ts`, using the screenplay eval's `Fixture` shape plus what a whole book needs: art style id, format (trim, page count), spread usage and today's layout id. The seven existing ones are imported from `screenplay-eval/fixtures.ts`, not copied, so the two evals share one cast and one story text. The set is fixed: a story only changes with a note in the run history, because that resets comparisons.

Each story is drawn in **one art style** chosen to spread the styles across the set, so a run also covers the style prompts. The art styles come from the code's defaults (`ART_STYLE_PRESETS`: watercolor, papercut, crayon, flat-vector, storybook-classic), which the emulator serves when no admin catalogue is set; a story names one by id or takes the next enabled style in turn.

## 3. How a book is made and photographed without the UI

### Recommended: drive the real worker in the emulators

The harness does what a parent's client does, against the local emulator stack (`yarn dev:all`): it creates the project in the Firestore emulator for an eval user, runs story analysis, submits the anchors job, the screenplay job and the book job through the same endpoints, waits for them, then submits a render job for the ebook document. The real worker draws the book (planned sizes, references, recovery passes, wrap covers, lettering, ink, binding) and the real `/internal/render` page photographs it in headless Chrome with the components the editor uses.

- **Why**: the book-job orchestration (task order and dependencies, lead pages, wrap decisions, size planner, recovery passes) lives in `functions/src/jobs.ts` and is tied to Firestore. An in-process harness would have to reimplement or extract it and could drift from what parents get. Driven through the emulators, the harness measures the product itself, and there is nothing to keep in sync.
- **Thumbnails**: the render job's ebook rasters (one per page and the covers), downscaled to 800 px on the long edge for the critic, and joined into one contact sheet per book (sharp, spreads in reading order with page turns marked).
- **Admin config**: the emulator's `appConfig` is what the run uses. Prompts, audience and craft catalogues, generation tuning and model slots are seeded from the code defaults (as `eval:screenplay` does: it measures this checkout). What has no code default (the art style catalogue, frames, the cost table) comes from a committed snapshot, `scripts/book-eval/config-snapshot.json`, exported from production's admin settings. `--config <export.json>` instead loads a full production snapshot, to measure the product as configured.
- **Sparks and gates**: the eval user is created by the harness with an admin grant, so quotes and feature gates run as for a parent but never block.
- **Cost**: the eval gets the usage the worker already records per step (`usage.ts`); the harness reads it from the emulator instead of estimating.

### Alternative: in-process (not recommended)

Call `renderAnchor` / `generateScreenplay` / `renderIllustration` directly with a file-backed `PipelineEnv` (blobs on disk, `functions/src/imaging.ts` for compositing), and photograph pages from a dev-only Next route. Faster to start and no emulators, but the job orchestration above would first have to move out of `jobs.ts` into `core`. Worth doing one day for speed; not as the first harness.

### Cheaper partial runs

- `--reuse-sheets <run>`: keep a run's character and place sheets, redraw only pages (isolates page-prompt changes, saves about a quarter of the images).
- `--reuse-plans <run>`: keep the page plans too, redraw only pictures (isolates image-model or image-prompt changes from plan noise).
- `--reuse-pictures <run>`: keep the pictures, lay out and photograph again (for Phase 4's resolver: layout changes for free).
- `--pages 1-6`: first pages only, for a quick look.

## 4. Scoring

### 4.1 Code metrics (free, every run)

Measured from the stored book, no model involved:

| Metric | From |
| --- | --- |
| Text that fails the contrast target; share of boxes needing shadow, halo or plate | `textInk` grades (`chooseInk`) per text box |
| Neighbouring pages whose main subject has the same place and size (not a planned repeat) | `depicted` boxes |
| Calm-band retries, cutout failures, recovery passes, failed tasks | job and task records |
| Shot-size variety and same-shot neighbours | the page plan (as `eval:screenplay`) |
| Cost per book and per image; wall time | worker usage records × the cost table |

### 4.2 The vision critic

A picture-book art director, run on a vision-capable text model of **a different provider from the image model** (so a model never grades its own pictures), through `getTextProvider(...).generateStructured` with `images`, exactly as the binding pass sends pictures today. No provider-specific call.

**Two passes per book:**

1. **Per spread** (one call each): the spread's thumbnail, the reference sheets of whoever the plan puts in it, the page's words and its plan (brief, camera, who is drawn, who is hidden). Scores:
   - `legibility` — can the words be read where they sit, at the size printed?
   - `followsPlan` — the subject, the camera and who is (and isn't) in the picture.
   - `inventedProps` — things drawn that are not in the brief, the place or the cast and matter to the reader (a stray balloon, a second cat). Listed, not only scored.
   - `consistency` — characters and places match their sheets.
   - `ageFit` — clarity and busyness for the band.
   - `craft` — would this spread look at home in a shop-bought picture book?
2. **Per book** (one call): the contact sheet, the art direction notes and the band. Scores `variety` (framing, distance, viewpoint across pages), `rhythm` (busy and quiet, room for the high point), `consistency` across the book, and `overall` (covers are not judged, section 9).

**Rubric style**: the same as `screenplay-eval/judge.ts`: 1–5 with written anchors (3 = competent but generic, 5 = what an award-winning picture book does), evidence that names page numbers, and for every score below 3 a structured defect `{ page, kind, note }`. Defects are counted (invented props per 10 pages, legibility failures per book), because counts move more reliably than averages.

**Pairwise mode** (`--compare-pairs <run A> <run B>`): for each story the critic sees the two books' contact sheets side by side, in random order, and says which is better on each book-level criterion and why. Language-model judges are steadier at "which is better" than at absolute scores, so a model switch or a big prompt change is decided by pairwise wins, with the absolute scores as the explanation.

**Output** per book: `critic.json` (scores, evidence, defects, the critic model and its prompt hash) and a section of the run's `report.md` / `report.html`.

### 4.3 The owner's ratings and calibration

`yarn eval:book --rate <run>` writes one self-contained HTML page (images inlined, opens from disk anywhere, no server): every spread large, one at a time, **blind** (the critic's scores hidden), with the same per-spread criteria as 1–5 buttons, defect tags and a note; then the book-level criteria on the contact sheet. Ratings are kept in the browser as you go and exported with one button to `ratings.json`; `--import-ratings` takes them in. A pairwise page does the same for A/B runs ("which book is better?").

**How much to rate**: about 20 spreads and 3 books per session is enough to keep the critic honest. The rating page picks a mix: spreads where the critic was very sure, and spreads where it was unsure or where the code metrics disagree with it.

**Calibration**: for every criterion the report shows agreement between your ratings and the critic's (rank correlation, mean difference and its direction). A criterion whose agreement falls below a threshold is marked *uncalibrated* in every report, and its score doesn't count towards adopting a change until the critic prompt is fixed. Your rated spreads also become the critic's anchors: a few of them (image, your score, your note) go into its prompt as worked examples, chosen per criterion, so the critic learns your taste rather than a generic one.

Ratings are stored by run id, page and an image hash, so they stay valid when the critic is rerun on the same pictures.

## 5. Where scores are kept

- **Per run** (gitignored, like `screenplay-eval/results/`): `scripts/book-eval/results/<time>-<label>/` with each book's project JSON, pictures, thumbnails, contact sheets, `critic.json`, usage, `summary.json`, `report.md` and `report.html`.
- **History** (committed): `scripts/book-eval/history.jsonl`, one line per run: run id and date; git commit (and whether the tree was dirty); a **pipeline version** = hash of the resolved prompt templates, audience and craft catalogues and generation tuning the run used (so two runs on the same commit with a changed admin config are told apart); every model by action with its parameters (text, image, cover, sheets, critic); per-criterion means; code metrics; defect counts; cost; calibration agreement. A pull request that changes the pipeline adds its run line, so its effect is reviewable in the diff.
- **Ratings** (committed): `scripts/book-eval/ratings.jsonl`, small text only.
- **Pictures stay local** (decided 2026-12-17): a run's pictures, contact sheets and reports stay in the gitignored results folder on the owner's computer. Nothing is uploaded, and only the text lines in `history.jsonl` and `ratings.jsonl` are committed.

"Per model" is a filter over history: every line names its models, and `--image-model` / `--text-model` / `--critic-model` choose them for a run without touching admin settings.

## 6. Cost per run

Measured from the worker's usage records once running; until then an estimate from the shape of a book (about 14 pages, 3–4 sheets, front and back cover or a wraparound, binding-pass vision calls, a few calm retries ≈ 22–26 images and 30–40 text calls per book):

| Part | Per book | 12-book run |
| --- | --- | --- |
| Images at low quality | ≈ $0.30–0.60 | ≈ $4–7 |
| Images at medium quality | ≈ $1.00–1.80 | ≈ $12–22 |
| Text (analysis, plan with review, binding, lettering) | ≈ $0.10–0.30 | ≈ $1–4 |
| Critic (≈ 15 spread calls + 1 book call, with images) | ≈ $0.20–0.50 | ≈ $3–6 |

So a full run is roughly **$8–30** depending on image quality, and about 40–70 minutes wall time with the worker's normal concurrency. These are planning numbers from public price levels; the real figure comes from the admin cost table (`appConfig/modelCosts`) times recorded usage, and every report prints it. `--rescore` costs only the critic (≈ $3–6); `--reuse-plans` saves the text; `--reuse-sheets` saves about a quarter of the images. A `--max-cost <usd>` guard stops a run before it passes a limit.

The noise floor needs the baseline run twice (≈ 2 × the above) once, and again when a model changes.

## 7. What is reused and what is new

**Reused**: from `scripts/screenplay-eval` the key loading, provider HTTP with per-call parameters (`applyTextParams`), the call log, the worker pool, the summary/compare/report structure and the judge's rubric style; the fixtures themselves. These move into `scripts/eval-common/` so both evals share them, and `eval:screenplay` keeps working unchanged (its output is checked to be identical before and after).

**New**:
- `scripts/book-eval/`: stories, the emulator driver (seed eval user and config, submit jobs, wait, fetch rasters), thumbnails and contact sheets, code metrics, the critic, ratings page and import, history.
- `scripts/run-book-eval.mjs` and `yarn eval:book`, bundled with esbuild like the screenplay eval.
- ~~A `vision` flag in `textModelCapabilities.ts`~~: dropped when built. Every model family in that table reads images, so the flag would only ever say yes; a critic model that refuses images fails on its first call, before any book is judged.
- No change to the product's behaviour.

**Not in Phase 1**: the check-and-fix loop (Phase 3) will reuse the per-spread critic's prompt and schema, but runs inside the worker; nothing here is wired into production.

## 8. Delivery steps

1. Shared eval module; `eval:screenplay` unchanged.
2. Story set (12 stories) and the emulator driver; one book end to end, `--no-critic`.
3. Thumbnails, contact sheets, code metrics, cost.
4. The critic (both passes), pairwise mode, reports.
5. Rating page, import, calibration report.
6. History, the baseline of today's pipeline run twice (noise floor), and a second image model for "runs per model".

## 9. As built (2026-12-17)

What differs from the plan above, and how to run it.

### Running it on your computer

1. Once: `functions/.env.local` needs `OPENAI_API_KEY`, `GEMINI_API_KEY` (for the critic, which defaults to Google when the pictures are OpenAI), `PUBLIC_APP_URL=http://localhost:1420` and `USE_STORAGE_EMULATOR=true`. `books-frontend/.env.local` needs `NEXT_PUBLIC_USE_STORAGE_EMULATOR=true`. Both files are gitignored.
2. Start the stack: `yarn dev:all` (emulators with storage, the worker and the app on port 1420).
3. Chrome or Chromium must be installed; `RENDER_CHROME_PATH` points at it if it is somewhere unusual.
4. `yarn eval:book --label baseline` for the whole set, or `yarn eval:book --case duck-bath` for one book. Every option is listed at the top of `scripts/book-eval/eval.ts`.

A full run takes about two hours. On a Mac, keep the computer awake for it with `caffeinate -i yarn eval:book --label baseline`: while it sleeps the worker draws nothing, and after 15 minutes without any change the harness gives up on that book. A book that fails keeps its task errors in `errors.json`, and `yarn eval:book --resume <run folder>` makes only the missing books, with the run's own settings, into the same run.

The harness seeds the model and tuning settings into the emulator (`--image-model`, `--quality`, `--text-provider`), so it does not use whatever the emulator held before.

### How a book is made

- The harness writes the project with the story's fixed cast (no story analysis or casting: a run measures pictures, not casting), runs the page-plan job, applies the plan, then runs the book job with the anchor and refresh tasks the studio would submit.
- The worker never writes into the project; the studio applies finished tasks and lays out the design, and that needs a browser canvas. So the harness opens the book in the real studio in headless Chrome, signed in as the eval user, and waits until every task is applied and the project stops changing.
- The pictures are taken from the ebook PDF the real renderer makes (rasters are deleted once the PDF is built), the pages in order.
- **Covers are not drawn, judged or scored** (owner's decision, 2026-12-17: the cover work on develop is finished). The book job leaves out the cover tasks; the renderer's blank cover pages are dropped from the contact sheet, the critic and the rating page. The book critic has no `cover` criterion any more. A run of the baseline made before this (with covers) can be judged again the same way with `--rescore`, which also redraws its contact sheet without them.
- Each run uses a new eval user, so earlier books never influence a new one.

### Cost

The emulator has no cost table, so the harness prices the worker's usage records with `scripts/book-eval/model-costs.json`. It holds only rates taken from the provider's published price page (GPT Image 2.6 Flare and Sunburst: $8 per million image input tokens, $30 per million output tokens). Text calls stay "unpriced" until rates are added there, and the report says how many there were.

First measured book (baby-goodnight, 8 pages, GPT Image 2.6 Flare, sheets and pages medium, cover high): 13 images for $0.93, 25 text calls unpriced, 3 minutes to draw and 1 more for the critic. That suggests a 12-book run at about $15–25 for the pictures.

### Not built yet

(Uploading pictures is not planned: they stay local, section 5.)

- The partial-run flags (`--reuse-sheets`, `--reuse-plans`, `--reuse-pictures`, `--pages`). `--rescore` exists and judges a run again without drawing anything.
- `report.html`: the report is Markdown with the contact sheets linked, and opens in any Markdown viewer.
- Translation lines for the two-languages story: its second language is set, but the run does not translate yet, so it is a one-language book for now.
