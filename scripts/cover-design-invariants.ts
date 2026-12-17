/**
 * Invariants for cover designs (`core/book/coverConcepts.ts`): a reader's books
 * should not all get the same cover, and the same idea should not come out the
 * same twice.
 *
 * - the catalogue: 30 ideas, each with several takes and title places, letterings
 *   that exist, and no art style named;
 * - the pick is stable for a book, spreads over the catalogue, skips the reader's
 *   recent ideas, letterings and colors, and gives an idea that comes back
 *   another take;
 * - "another take" keeps the idea and changes the take; "Surprise me" and the
 *   chat's "change the cover entirely" never return the idea being replaced;
 *   a lettering-only change keeps the picture's idea;
 * - a designed front is told its idea, take, color and lettering and NOT the old
 *   fixed palette; a cover without a design keeps the old wording; a design
 *   chosen after the scene was written says so; the back follows the design,
 *   also when continued across the spine;
 * - wraparound covers (`core/print/coverWrap.ts`): for every format, the back
 *   cut from the painting is in the shape every cover is drawn in, its inner
 *   edge meets the spine band, the band meets the front exactly where the
 *   printed front begins, and the front's pixels pasted are the ones printed
 *   there; the front's whole picture is on the canvas when it is painted as
 *   one; the canvas shapes the image models offer can paint it; the painted
 *   spine is only used while the front is the one it was painted against; a
 *   back takes the front's painting once, and only that front's; the painter
 *   is told where the spine falls and that the brief is the front's; the
 *   chat's choice sets the book's.
 *
 * Offline and deterministic.
 */
import {
  COVER_COLORS,
  COVER_CONCEPTS,
  COVER_LETTERINGS,
  coverLetteringById,
  pickCoverDesign,
  sameCoverDesign,
  type CoverDesign,
} from "../books-frontend/src/core/book/coverConcepts";
import { coverSpread } from "../books-frontend/src/core/book/units";
import { buildCoverContinuationPrompt, buildIllustrationPrompt } from "../books-frontend/src/core/pipeline/illustration";
import { nextCoverDesign } from "../books-frontend/src/core/guide/agent/commands/design";
import { COVER_BACK_ID, COVER_FRONT_ID, type BookConfig, type CoverSpec, type Project } from "../books-frontend/src/core/types";
import {
  MAX_CANVAS_STRETCH,
  coverWrapAspect,
  coverWrapLayout,
  planCoverWrap,
  foldBackPlan,
  paintedSpineIn,
  printableCoverWrap,
  wrapLetteringMarks,
  wrapSpineRows,
} from "../books-frontend/src/core/print/coverWrap";
import { coverMarginPercent, edgesCrossed, judgeLettering } from "../books-frontend/src/core/pipeline/coverLettering";
import { spineTextOf } from "../books-frontend/src/core/book/coverLines";
import { coverCropRect } from "../books-frontend/src/core/imageGeometry";
import {
  SPINE_BUSY_FROM,
  SPINE_BUSY_FULL,
  SPINE_DARK_INK,
  SPINE_HALO_MAX,
  SPINE_LIGHT_INK,
  SPINE_MIN_CONTRAST,
  spineCalmBlurPx,
  spineStripBusyness,
  spineTitleTreatment,
} from "../books-frontend/src/core/print/coverColors";
import { contrastRatio, parseHexColor, relativeLuminance } from "../books-frontend/src/core/book/regionAnalysis";
import { BOOK_PRODUCTS } from "../books-frontend/src/core/fulfillment";
import { spineWidthIn } from "../books-frontend/src/core/book/format";
import { capabilitiesFor, resolveImageSize } from "../books-frontend/src/core/config/modelCapabilities";
import { GUIDE_COMMANDS } from "../books-frontend/src/core/guide/agent/registry";
import { addVersion, createVersionTree } from "../books-frontend/src/core/versioning";
import { adoptWrapBack } from "../books-frontend/src/core/pipeline/illustrationRun";

const failures: string[] = [];
let count = 0;
function check(condition: boolean, message: string): void {
  count++;
  if (!condition) failures.push(message);
}

// Catalogue
check(COVER_CONCEPTS.length >= 30, `only ${COVER_CONCEPTS.length} cover ideas`);
for (const c of COVER_CONCEPTS) {
  check(c.scenes.length >= 3, `${c.id}: fewer than three takes`);
  check(c.zones.length >= 2, `${c.id}: one title place only`);
  check(c.letterings.length > 0 && c.letterings.every((id) => coverLetteringById(id)), `${c.id}: names a lettering that does not exist`);
  check(!/watercolou?r|crayon|pencil|anime|\b3D\b|photo/i.test([c.composition, ...c.scenes, c.back].join(" ")), `${c.id}: names an art style`);
}
check(new Set(COVER_CONCEPTS.map((c) => c.id)).size === COVER_CONCEPTS.length, "idea ids repeat");
check(new Set(COVER_LETTERINGS.map((l) => l.id)).size === COVER_LETTERINGS.length, "lettering ids repeat");
check(COVER_LETTERINGS.every((l) => COVER_CONCEPTS.some((c) => c.letterings.includes(l.id))), "a lettering no idea suggests");
const combos = COVER_CONCEPTS.reduce((n, c) => n + c.scenes.length * c.zones.length * c.letterings.length, 0) * COVER_COLORS.length;
check(combos > 9_000, `only ${combos} distinct designs`);
// A lead color is a variation: about one pick in three, the rest from the story.
const led = Array.from({ length: 300 }, (_, i) => pickCoverDesign({ seed: `led-${i}` })).filter((d) => d.colorId).length;
check(led > 60 && led < 140, `${led} of 300 covers have a lead color, not about a third`);

// Pick
const a = pickCoverDesign({ seed: "book-1", ageRangeId: "4-5" });
check(sameCoverDesign(a, pickCoverDesign({ seed: "book-1", ageRangeId: "4-5" })), "the pick is not stable for a book");
const seen = new Set(Array.from({ length: 200 }, (_, i) => pickCoverDesign({ seed: `book-${i}`, ageRangeId: "6-8" }).conceptId));
check(seen.size >= COVER_CONCEPTS.length - 3, `200 books use only ${seen.size} ideas`);
const young = new Set(Array.from({ length: 100 }, (_, i) => pickCoverDesign({ seed: `b${i}`, ageRangeId: "0-2" }).conceptId));
check([...young].every((id) => (COVER_CONCEPTS.find((c) => c.id === id)!.minAge ?? 0) <= 0), "a baby book gets an idea for older readers");

// A reader making book after book: no idea repeats until all fit ideas are used, and nothing repeats whole.
const shelf: CoverDesign[] = [];
const fits = COVER_CONCEPTS.filter((c) => (c.minAge ?? 0) <= 6).length;
for (let i = 0; i < fits; i++) {
  const next = pickCoverDesign({ seed: `shelf-${i}`, ageRangeId: "6-8", recent: shelf });
  check(!shelf.some((d) => d.conceptId === next.conceptId), `book ${i + 1} repeats idea ${next.conceptId}`);
  if (shelf[0]) {
    check(next.letteringId !== shelf[0].letteringId, `book ${i + 1} repeats the last book's lettering`);
    check(!(next.colorId && shelf[0].colorId), `books ${i} and ${i + 1} both have a lead color`);
    check(!next.colorId || !shelf.slice(0, 6).some((d) => d.colorId === next.colorId), `book ${i + 1} repeats a recent lead color`);
  }
  shelf.unshift(next);
}
for (let i = 0; i < 20; i++) {
  const later = pickCoverDesign({ seed: `shelf-next-${i}`, ageRangeId: "6-8", recent: shelf });
  check(!shelf.slice(0, 5).some((d) => d.conceptId === later.conceptId), "with every idea used, one of the last five comes back");
  const before = shelf.find((d) => d.conceptId === later.conceptId);
  check(!before || before.scene !== later.scene, `idea ${later.conceptId} comes back with the same take`);
}

// Within an idea
const peek = pickCoverDesign({ seed: "peek", conceptId: "peek-through" });
const takes = Array.from({ length: 20 }, (_, i) => pickCoverDesign({ seed: `peek-${i}`, conceptId: "peek-through", recent: [peek] }));
check(takes.every((t) => t.conceptId === "peek-through"), "another take leaves the idea");
check(takes.every((t) => t.scene !== peek.scene), "another take keeps the same take");
check(new Set(takes.map((t) => `${t.scene}/${t.zone}/${t.letteringId}/${t.colorId}`)).size >= 8, "takes on one idea barely vary");
for (let i = 0; i < 30; i++) {
  const r = pickCoverDesign({ seed: `reroll-${i}`, exclude: a.conceptId, recent: [a] });
  check(r.conceptId !== a.conceptId, "Surprise me returns the same idea");
}

// The chat's redesign
const cur: CoverDesign = { conceptId: "peek-through", letteringId: "in-world", scene: 3, zone: 0, colorId: "teal" };
for (let i = 0; i < 20; i++) {
  check(nextCoverDesign(cur, {}, `x${i}`).conceptId !== cur.conceptId, "'change the cover entirely' keeps the idea");
  const take = nextCoverDesign(cur, { keep: "idea" }, `y${i}`);
  check(take.conceptId === cur.conceptId && take.scene !== cur.scene, "'another version' changes the idea or keeps the take");
}
check(nextCoverDesign(cur, { idea: "map" }, "m").conceptId === "map", "a named idea is not used");
const bold = nextCoverDesign(cur, { lettering: "bold-graphic" }, "l");
check(bold.letteringId === "bold-graphic" && bold.conceptId === cur.conceptId && bold.scene === cur.scene, "a lettering change redesigns the picture");
const red = nextCoverDesign(cur, { color: "tomato" }, "c");
check(red.colorId === "tomato" && red.conceptId === cur.conceptId && red.letteringId === cur.letteringId, "a color change redesigns more than the color");

// Prompts
const config = { artStyle: "watercolor", ageRangeId: "4-5", contentLocale: "en-US" } as unknown as BookConfig;
const design: CoverDesign = { conceptId: "vignette", letteringId: "cut-paper", scene: 1, zone: 1, colorId: "mustard" };
const front: CoverSpec = { title: "Hush at the Fence", subtitle: "", illustration: "Two children with a drum by the fence.", anchorIds: [], bakeText: true, design, briefFor: "vignette" };
const promptOf = (spec: CoverSpec, id = COVER_FRONT_ID) => {
  const spread = coverSpread(id, spec);
  return buildIllustrationPrompt({ spread, config, referencedAnchors: [], bakeText: spread.bakeText, coverTitle: spread.coverTitle, isCover: true } as unknown as Parameters<typeof buildIllustrationPrompt>[0]);
};
const designed = promptOf(front);
check(/classic picture-book vignette/.test(designed), "a designed front is not told its idea");
check(/small and centered, a quiet still moment/.test(designed), "a designed front is not told its take");
check(/warm mustard yellow/.test(designed), "a designed front is not told its color");
check(/cut or torn from colored paper/.test(designed) && /below the vignette/.test(designed), "a designed front is not told its lettering and place");
check(!/deep plum, forest green or charcoal/.test(designed), "a designed front is still told the fixed lettering palette");
const unled = promptOf({ ...front, design: { ...design, colorId: undefined } });
check(!/Let one color lead/.test(unled) && /classic picture-book vignette/.test(unled), "a cover without a lead color is still told one");
check(!/written for an earlier cover design/.test(designed), "a fresh brief is called stale");
check(/written for an earlier cover design/.test(promptOf({ ...front, briefFor: "close-up" })), "a brief for another idea is not called stale");
const plain = promptOf({ ...front, design: undefined, briefFor: undefined });
check(/deep plum, forest green or charcoal/.test(plain) && !/COVER DESIGN/.test(plain), "a cover without a design changed its wording");
const back = promptOf({ ...front, title: "", bakeText: false }, COVER_BACK_ID);
check(/smaller vignette/.test(back) && !/cut or torn/.test(back), "the back is not told the design's back, or is told the lettering");
check(/smaller vignette/.test(buildCoverContinuationPrompt({ config, design })), "a continued back is not told the design's back");
check(!/carry out the cover's design/.test(buildCoverContinuationPrompt({ config })), "a continued back without a design changed");
check(/lower third/.test(coverSpread(COVER_FRONT_ID, { ...front, bakeText: false }).layoutNote), "an editable title set low does not keep the lower third calm");
check(!/lower third/.test(coverSpread(COVER_FRONT_ID, { ...front, bakeText: false, design: { ...design, zone: 0 } }).layoutNote), "an editable title set high keeps the lower third calm");

// ---- Wraparound covers -------------------------------------------------------

const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;
const shapes = { "the whole wrap": 0, "3:2": 1.5, "16:9": 16 / 9, "2:1": 2, "21:9": 21 / 9 };
for (const product of BOOK_PRODUCTS) {
  for (const pages of [product.minPages, 120]) {
    const name = `${product.sku} at ${pages} pages`;
    const layout = coverWrapLayout({
      trimWidthIn: product.trim.widthIn,
      trimHeightIn: product.trim.heightIn,
      bleedIn: product.bleedIn,
      bandIn: spineWidthIn(product.binding, pages),
    });
    // The print frames each cover's picture this way (CompositedPage, focus at the top).
    const imgW = 1000 * layout.imageAspect;
    const crop = coverCropRect(imgW, 1000, layout.frameWidthIn, layout.frameHeightIn, 1, { x: 0.5, y: 0 });
    for (const [shape, given] of Object.entries(shapes)) {
      const full = coverWrapAspect(layout);
      const aspect = given || full;
      const plan = planCoverWrap(layout, aspect);
      if (!plan) {
        check(aspect < full / MAX_CANVAS_STRETCH, `${name}: no wraparound on a ${shape} canvas`);
        continue;
      }
      const label = `${name}, ${shape} canvas`;
      const W = plan.canvas.widthIn;
      const H = plan.canvas.heightIn;
      check(near(W / H, aspect, 1e-9), `${label}: the canvas is not the shape the model paints`);
      check(H <= layout.picture.height * MAX_CANVAS_STRETCH + 1e-9, `${label}: the covers take too little of the canvas`);
      // The back's cut is in the cover's own shape, from the canvas's corner.
      check(near((plan.back.w * W) / (plan.back.h * H), layout.imageAspect), `${label}: the back is not cut in a cover's shape`);
      check(near(plan.back.x, 0) && near(plan.back.y, 0), `${label}: the back is not cut from the canvas's corner`);
      // Where the back's printed (inner, trim) edge falls on the canvas: the spine starts there.
      const backInner = plan.back.x + ((crop.x + crop.width) / imgW) * plan.back.w;
      check(near(backInner, plan.spine.x), `${label}: the spine does not start at the back's printed edge`);
      check(near(plan.spine.w * W, layout.bandIn), `${label}: the spine is not the band's width`);
      check(near(plan.spine.h * H, layout.frameHeightIn), `${label}: the spine is not as tall as a cover's frame`);
      // The front's whole picture is on the canvas, at the back's scale, and its
      // printed edge (inside its picture) is where the band ends.
      const fp = plan.frontPicture;
      check(fp.x + fp.w <= 1 + 1e-9 && fp.y + fp.h <= 1 + 1e-9, `${label}: the front's picture runs off the canvas`);
      check(near((fp.w * W) / (fp.h * H), layout.imageAspect) && near(fp.w, plan.back.w), `${label}: the front is not cut in a cover's shape, at the back's scale`);
      check(near(fp.x + (crop.x / imgW) * fp.w, plan.spine.x + plan.spine.w), `${label}: the front's printed edge is not where the band ends`);
      // When the back is painted around the front: the pixels pasted are the ones printed there.
      check(near(plan.front.x, plan.spine.x + plan.spine.w), `${label}: the front is not pasted where the band ends`);
      check(near(plan.frontSource.x, crop.x / imgW), `${label}: the pasted pixels are not the front's printed edge`);
      check(near(plan.front.w, plan.frontSource.w * fp.w) && plan.frontSource.x + plan.frontSource.w <= 1 + 1e-9, `${label}: the front's pixels are stretched or run past its picture`);
      // The words are placed on the front, not the canvas: their middle is the
      // front picture's, and their stretch stays clear of the spine.
      const words = wrapLetteringMarks(plan, 0.2);
      check(Math.abs(words.center / 100 - (fp.x + fp.w / 2)) <= 0.006, `${label}: the words' middle is not the front's`);
      check(words.from / 100 >= plan.spine.x + plan.spine.w && words.to <= 100 && words.from < words.center && words.center < words.to, `${label}: the words' stretch reaches the spine or runs off the canvas`);
    }
    // The models we paint with offer a canvas that holds it (whole sizes round it a little).
    for (const selection of [
      { provider: "openai", id: "gpt-image-2" },
      { provider: "google", id: "gemini-3-pro-image-preview" },
    ]) {
      const caps = capabilitiesFor(selection as Parameters<typeof capabilitiesFor>[0]);
      const [w, h] = resolveImageSize(caps, coverWrapAspect(layout)).size.split("x").map(Number);
      check(planCoverWrap(layout, w / h) !== null, `${name}: ${selection.id} can't paint a wraparound (${w}x${h})`);
    }
  }
}

// The painted spine sits at the frame's rows; on a hardcover the wrap is carried on above and below.
const rows = wrapSpineRows({ coverHeightIn: 11.75, trimHeightIn: 10, bleedIn: 0.125 });
check(near(rows.topIn, 0.75) && near(rows.heightIn, 10.25), "the painted spine is not placed at the covers' rows on a hardcover");
const paperRows = wrapSpineRows({ coverHeightIn: 10.25, trimHeightIn: 10, bleedIn: 0.125 });
check(near(paperRows.topIn, 0) && near(paperRows.heightIn, 10.25), "the painted spine is not the whole height of a paperback");

// The painted spine is printed only while the back belongs to the front it was painted against.
const wrapped = {
  illustrations: {
    [COVER_BACK_ID]: createVersionTree({
      blobId: "back-1",
      mimeType: "image/png",
      wrap: { frontBlobId: "front-1", spineBlobId: "spine-1", spineMime: "image/png", bandIn: 0.25, bleedIn: 0.125 },
    }),
  },
} as unknown as Pick<Project, "illustrations">;
check(printableCoverWrap(wrapped, "front-1", "back-1")?.spineBlobId === "spine-1", "a wraparound's spine is not printed");
check(printableCoverWrap(wrapped, "front-2", "back-1") === null, "a spine is printed against a front it was not painted with");
check(printableCoverWrap(wrapped, "front-1", "back-2") === null, "a spine is printed with a back drawn on its own");

// A back takes the wraparound its front was painted with, once, and only that front's.
{
  const backSpread = { id: COVER_BACK_ID, kind: "single", text: "", illustration: "", anchorIds: [], textMode: "overlay" } as unknown as Parameters<typeof adoptWrapBack>[1];
  const wrapBack = { blobId: "back-w", mimeType: "image/png", spineBlobId: "spine-w", spineMime: "image/png", bandIn: 0.25, bleedIn: 0.125 };
  const withFront = (content: Record<string, unknown>) =>
    ({ illustrations: { [COVER_FRONT_ID]: createVersionTree({ blobId: "front-w", mimeType: "image/png", ...content }) } }) as unknown as Project;
  const taken = adoptWrapBack(withFront({ wrapBack }), backSpread);
  check(taken?.blobId === "back-w" && taken.wrap?.frontBlobId === "front-w" && taken.wrap.spineBlobId === "spine-w", "a back does not take its front's wraparound");
  check(adoptWrapBack(withFront({}), backSpread) === null, "a back takes a wraparound its front was not painted with");
  const already = withFront({ wrapBack });
  (already.illustrations as Record<string, unknown>)[COVER_BACK_ID] = createVersionTree({ blobId: "back-w", mimeType: "image/png" });
  check(adoptWrapBack(already, backSpread) === null, "a back redrawn on its own takes the same painting again");
  const older = withFront({ wrapBack });
  const tree = (older.illustrations as Record<string, Parameters<typeof addVersion>[0]>)[COVER_FRONT_ID];
  (older.illustrations as Record<string, unknown>)[COVER_FRONT_ID] = addVersion(tree, { blobId: "front-2", mimeType: "image/png" });
  check(adoptWrapBack(older, backSpread) === null, "a back takes the wraparound of a front that is no longer the current one");
}

// A front painted as the whole wraparound is told the brief is the front's, and where.
{
  const spread = coverSpread(COVER_FRONT_ID, front);
  const told = buildIllustrationPrompt({ spread, config, referencedAnchors: [], bakeText: true, coverTitle: spread.coverTitle, isCover: true, wrap: { backEnd: 48, frontStart: 51, back: "a calm stretch of the same place." } } as unknown as Parameters<typeof buildIllustrationPrompt>[0]);
  check(/^WRAPAROUND COVER/.test(told), "a wraparound front is not told first that the canvas is the whole cover");
  check(/from 51% to the right edge/.test(told) && /means the front cover part only/.test(told), "a wraparound front is not told where the front is");
  check(/On the back: a calm stretch of the same place\./.test(told) && /no face, character, hand/.test(told), "a wraparound front is not told the back and the spine");
  check(/Do not letter the spine and do not paint it as a book spine/.test(told), "a wraparound front is not told to keep the spine's middle calm for the title");
  check(!/WRAPAROUND/.test(designed), "a front drawn on its own is told about a wraparound");
  // Where its words go, in the canvas's own percentages.
  const placed = buildIllustrationPrompt({ spread, config, referencedAnchors: [], bakeText: true, coverTitle: spread.coverTitle, isCover: true, wrap: { backEnd: 48, frontStart: 51, back: "x.", words: { center: 76, from: 61, to: 91 } } } as unknown as Parameters<typeof buildIllustrationPrompt>[0]);
  check(/front cover's middle is at 76% of the canvas width/.test(placed) && /between 61% and 91% of the canvas width/.test(placed), "a wraparound front is not told where on the canvas its words go");
  check(placed.indexOf("WHERE THE WORDS GO") > placed.indexOf("safe area"), "the words' place on the wraparound comes before the lettering it corrects");
  check(!/WHERE THE WORDS GO/.test(told), "a wraparound front without placed words is told where they go");
  const unbaked = buildIllustrationPrompt({ spread, config, referencedAnchors: [], bakeText: false, isCover: true, wrap: { backEnd: 48, frontStart: 51, back: "x.", words: { center: 76, from: 61, to: 91 } } } as unknown as Parameters<typeof buildIllustrationPrompt>[0]);
  check(!/WHERE THE WORDS GO/.test(unbaked), "a wraparound front without painted words is told where words go");
  // A book with no spine (stapled or coiled): back and front meet at a fold.
  const fold = buildIllustrationPrompt({ spread, config, referencedAnchors: [], bakeText: true, coverTitle: spread.coverTitle, isCover: true, wrap: { backEnd: 50, frontStart: 50, back: "x.", spine: false } } as unknown as Parameters<typeof buildIllustrationPrompt>[0]);
  check(/^WRAPAROUND COVER/.test(fold) && /meeting at the fold with no spine/.test(fold) && /over the fold/.test(fold), "a spineless wraparound front is not told its covers meet at a fold");
  check(!/SPINE|spine band|across the spine/.test(fold), "a spineless wraparound front is told about a spine");
  // A spine thin enough to round to one percentage is still a spine.
  const thin = buildIllustrationPrompt({ spread, config, referencedAnchors: [], bakeText: true, coverTitle: spread.coverTitle, isCover: true, wrap: { backEnd: 50, frontStart: 50, back: "x.", spine: true } } as unknown as Parameters<typeof buildIllustrationPrompt>[0]);
  check(/SPINE/.test(thin) && !/meeting at the fold/.test(thin), "a thin spine that rounds to one percentage is treated as a fold");
}

// A line past the safe area says which edge it crosses, so a redraw knows which way to move it.
{
  const safe = { x: 0.15, y: 0.15, w: 0.7, h: 0.7 };
  check(edgesCrossed({ x: 0.01, y: 0.2, w: 0.9, h: 0.1 }, safe).join() === "left,right", "a line wider than the safe area is not past both side edges");
  check(edgesCrossed({ x: 0.2, y: 0.2, w: 0.5, h: 0.1 }, safe).length === 0, "a line inside the safe area is past an edge");
  const verdict = judgeLettering(
    { title: "Room for Hugo", subtitle: "", author: "" },
    { lines: { title: { found: true, text: "Room for Hugo", box: { x: 0.01, y: 0.1, w: 0.6, h: 0.1 } } }, other: [] },
    safe,
  );
  check(verdict.blocking.length === 0 && /^title outside the safe area \(it runs past the left and top edges/.test(verdict.problems[0] ?? ""), `a misplaced title does not name its edges: ${verdict.problems.join("; ")}`);
  check(coverMarginPercent(safe) >= 15, "the prompt's margin is smaller than the check's");
}

// The spine is painted for the widest format this book can still be printed in,
// so print only ever narrows it.
{
  for (const product of BOOK_PRODUCTS) {
    for (const pages of [product.minPages, 40, 84, 120, 300]) {
      if (pages > product.maxPages) continue;
      const painted = paintedSpineIn(product, pages);
      const own = spineWidthIn(product.binding, Math.max(product.minPages, pages));
      const label = `${product.sku} at ${pages} pages`;
      if (own <= 0) {
        check(painted === 0, `${label}: a book with no spine is painted with one`);
        continue;
      }
      // Every format of this size that can take the book prints no wider.
      for (const other of BOOK_PRODUCTS) {
        if (other.trim.widthIn !== product.trim.widthIn || other.trim.heightIn !== product.trim.heightIn || pages > other.maxPages) continue;
        const printed = spineWidthIn(other.binding, Math.max(other.minPages, pages));
        check(printed <= painted + 1e-9, `${label}: as ${other.binding} it prints a ${printed}" spine, wider than the ${painted}" painted`);
      }
      check(painted >= own, `${label}: painted narrower than its own spine`);
    }
  }
}

// The spine carries the title the cover carries, not the page plan's suggestion.
{
  const plan = createVersionTree({ spreads: [], spine: { text: "Not Another Ribbon!" } } as never, { label: "Initial" });
  const titled = { title: "No Ribbon Thief!", screenplay: plan, config: {} } as unknown as Project;
  check(spineTextOf(titled) === "No Ribbon Thief!", `the spine says "${spineTextOf(titled)}", not the cover's title`);
  const untitled = { title: "", screenplay: plan, config: {} } as unknown as Project;
  check(spineTextOf(untitled) === "Not Another Ribbon!", "a book with no title yet has no spine words");
}

// A wraparound painted with a spine, ordered without one: the back is rebuilt to
// meet the untouched front at the fold. Model the painting so each pixel is its
// own position (inches across the canvas) and follow the rebuilt back's pixels.
{
  for (const product of BOOK_PRODUCTS) {
    const bandIn = 0.25;
    const layout = coverWrapLayout({ trimWidthIn: product.trim.widthIn, trimHeightIn: product.trim.heightIn, bleedIn: product.bleedIn, bandIn });
    const plan = planCoverWrap(layout, coverWrapAspect(layout))!;
    const W = 1600;
    const H = Math.round(W / layout.imageAspect);
    const canvasW = plan.canvas.widthIn;
    const fold = foldBackPlan({ trimWidthIn: product.trim.widthIn, trimHeightIn: product.trim.heightIn, bleedIn: product.bleedIn, bandIn, width: W, height: H });
    const label = `${product.sku}: the rebuilt back`;
    if (!fold) {
      check(false, `${label} has no plan`);
      continue;
    }
    // Canvas inches a pixel of the rebuilt back shows.
    const backLeftIn = plan.back.x * canvasW;
    const spineLeftIn = plan.spine.x * canvasW;
    const at = (x: number) => {
      if (x >= fold.spine.x && x < fold.spine.x + fold.spine.w) return spineLeftIn + ((x - fold.spine.x) / fold.spine.w) * bandIn;
      return backLeftIn + ((x - fold.back.x) / fold.back.w) * (plan.back.w * canvasW);
    };
    const frontEdgeIn = (plan.spine.x + plan.spine.w) * canvasW;
    const backEdgeIn = plan.spine.x * canvasW;
    // Its printed (inner) edge shows what was painted at the front's printed edge: no jump at the fold.
    check(near(at(fold.edgeX - 1e-6), frontEdgeIn, 1e-3), `${label} does not meet the front at the fold (${at(fold.edgeX - 1e-6)} vs ${frontEdgeIn})`);
    // Without it, the back's edge shows the band's other side: a band-wide jump.
    check(near(frontEdgeIn - backEdgeIn, bandIn), `${label}: the jump it removes is not the band`);
    // It runs on unbroken where the back and the spine meet.
    check(near(at(fold.spine.x - 1e-6), at(fold.spine.x + 1e-6), 2e-3), `${label} breaks where the spine joins the back (${at(fold.spine.x - 1e-6)} vs ${at(fold.spine.x + 1e-6)})`);
    // Same size, nothing scaled: the picture still fills its frame and bleed; only the outer band's width is dropped.
    check(fold.back.w === W && fold.back.h === H && near(fold.back.x, -(bandIn * W) / layout.picture.width, 0.5), `${label} is scaled or shifted by more than the band (${fold.back.x})`);
    check(near(at(0), backLeftIn + bandIn, 1e-3), `${label} does not drop exactly the band's width at its outer edge`);
  }
  check(foldBackPlan({ trimWidthIn: 8.5, trimHeightIn: 8.5, bleedIn: 0.125, bandIn: 0, width: 100, height: 100 }) === null, "a fold-painted cover is rebuilt");
}

// The painter is told where the back ends and the front begins.
{
  const product = BOOK_PRODUCTS.find((p) => spineWidthIn(p.binding, 120) > 0)!;
  const layout = coverWrapLayout({ trimWidthIn: product.trim.widthIn, trimHeightIn: product.trim.heightIn, bleedIn: product.bleedIn, bandIn: 0.5 });
  const plan = planCoverWrap(layout, coverWrapAspect(layout))!;
  const told = buildCoverContinuationPrompt({ config, design, plan });
  const start = Math.round(plan.spine.x * 100);
  check(new RegExp(`left ${start}% of the width`).test(told) && /SPINE/.test(told), "the painter is not told where the spine falls");
  check(/No face, character/.test(told) && /ONE continuous scene/.test(told), "the painter is not told to keep faces off the spine and paint one scene");
  check(/Do not letter the spine and do not paint it as a book spine/.test(told), "the painter is not told to keep the spine's middle calm for the title");
  check(!/do NOT draw a distinct or different scene/.test(told), "the old edge-strip wording is still sent");
  const folded = planCoverWrap(coverWrapLayout({ ...layout, bandIn: 0 }), 2)!;
  const fold = buildCoverContinuationPrompt({ config, plan: folded });
  check(/meeting at the fold/.test(fold) && !/SPINE/.test(fold), "a book without a spine is told about one");
}

// The chat's choice is the book's: a wraparound unless declined.
{
  const run = GUIDE_COMMANDS.setCoverWrap.run;
  const project = { config: { ...config } } as unknown as Project;
  const apart = run(project, { mode: "apart" }, {} as never) as { kind: string; project?: Project };
  check(apart.kind === "write" && apart.project?.config.coverWrap === false, "'front and back apart' does not set the book's cover");
  check((run(project, { mode: "wrap" }, {} as never) as { kind: string }).kind === "noop", "a wraparound is not the default");
}

// The spine title reads on the painting with the lightest touch that does it.
{
  const strip = (w: number, h: number, at: (x: number, y: number) => [number, number, number]) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const [r, g, b] = at(x, y);
        const i = (y * w + x) * 4;
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = 255;
      }
    }
    return data;
  };
  const inkLum = (hex: string) => {
    const [r, g, b] = parseHexColor(hex)!;
    return relativeLuminance(r, g, b);
  };
  /** The contrast the treated title reaches on 95% of the strip. */
  const treatedContrast = (data: Uint8ClampedArray, t: ReturnType<typeof spineTitleTreatment>) => {
    const total = t.halo ? 1 - (1 - t.bandAlpha) * (1 - t.halo.alpha) : 0;
    const halo = t.halo ? parseHexColor(t.halo.color)! : [0, 0, 0];
    const values: number[] = [];
    for (let i = 0; i < data.length; i += 4) {
      const c = [0, 1, 2].map((k) => Math.round(data[i + k] + (halo[k] - data[i + k]) * total));
      values.push(contrastRatio(relativeLuminance(c[0], c[1], c[2]), inkLum(t.ink)));
    }
    values.sort((a, b) => a - b);
    return values[Math.floor(values.length * 0.05)];
  };
  const W = 60;
  const H = 400;
  const sky = strip(W, H, () => [30, 60, 110]);
  const calm = spineTitleTreatment(sky, { busyness: spineStripBusyness(sky, W, H) });
  check(calm.ink === SPINE_LIGHT_INK && !calm.halo && calm.bandAlpha === 0, "a title on a calm deep sky gets more than cream ink");
  const meadow = strip(W, H, () => [238, 226, 160]);
  const pale = spineTitleTreatment(meadow);
  check(pale.ink === SPINE_DARK_INK && !pale.halo, "a title on pale art is not set in dark ink alone");
  const mid = strip(W, H, () => [128, 128, 128]);
  const grey = spineTitleTreatment(mid);
  check(Boolean(grey.halo) && grey.bandAlpha === 0 && treatedContrast(mid, grey) >= SPINE_MIN_CONTRAST, "a title on mid tones is not lifted by a glow alone");
  const stripes = strip(W, H, (x, y) => (Math.floor(y / 6) % 2 ? [250, 250, 245] : [15, 20, 30]));
  const busy = spineStripBusyness(stripes, W, H);
  check(busy > SPINE_BUSY_FULL, "hard stripes do not count as busy");
  check(spineStripBusyness(sky, W, H) === 0 && spineCalmBlurPx(0, 150) === 0, "flat art is calmed");
  check(spineCalmBlurPx(busy, 150) > 0 && spineCalmBlurPx(busy, 150) <= 9 && spineCalmBlurPx(SPINE_BUSY_FROM - 0.001, 150) === 0, "busy art is not calmed, or calmed past recognition");
  const hard = spineTitleTreatment(stripes, { busyness: busy });
  check(hard.bandAlpha > 0 && hard.halo?.alpha === SPINE_HALO_MAX, "a title on hard stripes gets no band under it");
  check(treatedContrast(stripes, hard) >= SPINE_MIN_CONTRAST - 0.05, "a title on hard stripes still does not read");
  const leaves = strip(W, H, (x, y) => (((x * 7 + y * 13) % 11) < 5 ? [60, 120, 50] : [150, 190, 90]));
  const leafy = spineTitleTreatment(leaves, { busyness: spineStripBusyness(leaves, W, H) });
  check(treatedContrast(leaves, leafy) >= SPINE_MIN_CONTRAST - 0.05, "a title on foliage does not read");
  check(leafy.bandAlpha < hard.bandAlpha, "soft foliage gets as heavy a band as hard stripes");
  // Random art: whatever the painting, the treated title reads.
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let n = 0; n < 40; n++) {
    const base = [rand() * 255, rand() * 255, rand() * 255];
    const spread = rand() * 200;
    const art = strip(24, 120, () => base.map((c) => c + (rand() - 0.5) * spread) as [number, number, number]);
    const t = spineTitleTreatment(art, { busyness: spineStripBusyness(art, 24, 120) });
    check(treatedContrast(art, t) >= SPINE_MIN_CONTRAST - 0.05, `a spine title does not read on random art ${n}`);
  }
}

if (failures.length) {
  console.error(`${failures.length} of ${count} cover design checks failed:\n- ${failures.join("\n- ")}`);
  process.exitCode = 1;
} else {
  console.log(`Cover designs: ${count} checks hold.`);
}
