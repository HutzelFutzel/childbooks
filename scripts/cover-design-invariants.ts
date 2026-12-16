/**
 * Invariants for cover designs (`core/book/coverConcepts.ts`): a reader's books
 * should not all get the same cover.
 *
 * - every concept names letterings that exist, and the overlay title goes top or bottom;
 * - the pick is stable for a book, spreads over the catalogue across books, and
 *   skips the concepts of the reader's recent books while others remain;
 * - "Surprise me" never returns the concept being replaced;
 * - a designed front cover is told its composition and lettering and NOT the old
 *   fixed palette; a cover without a design keeps the old wording; the back is
 *   told the concept's back, also when continued from the front.
 *
 * Offline and deterministic.
 */
import {
  COVER_CONCEPTS,
  COVER_LETTERINGS,
  coverLetteringById,
  pickCoverDesign,
} from "../books-frontend/src/core/book/coverConcepts";
import { coverSpread } from "../books-frontend/src/core/book/units";
import { buildCoverContinuationPrompt, buildIllustrationPrompt } from "../books-frontend/src/core/pipeline/illustration";
import { COVER_BACK_ID, COVER_FRONT_ID, type BookConfig, type CoverSpec } from "../books-frontend/src/core/types";

const failures: string[] = [];
let count = 0;
function check(condition: boolean, message: string): void {
  count++;
  if (!condition) failures.push(message);
}

// Catalogue
for (const c of COVER_CONCEPTS) {
  check(c.letterings.length > 0 && c.letterings.every((id) => coverLetteringById(id)), `${c.id}: names a lettering that does not exist`);
  check(c.overlayTitle === "top" || c.overlayTitle === "bottom", `${c.id}: overlay title is neither top nor bottom`);
  check(!/watercolou?r|crayon|pencil|anime|3D|photo/i.test(c.composition + c.plan + c.back), `${c.id}: names an art style`);
}
check(new Set(COVER_CONCEPTS.map((c) => c.id)).size === COVER_CONCEPTS.length, "concept ids repeat");
check(new Set(COVER_LETTERINGS.map((l) => l.id)).size === COVER_LETTERINGS.length, "lettering ids repeat");
check(
  COVER_LETTERINGS.every((l) => COVER_CONCEPTS.some((c) => c.letterings.includes(l.id))),
  "a lettering no concept suggests",
);

// Pick
const a = pickCoverDesign({ seed: "book-1", ageRangeId: "4-5" });
check(JSON.stringify(a) === JSON.stringify(pickCoverDesign({ seed: "book-1", ageRangeId: "4-5" })), "the pick is not stable for a book");
const seen = new Set(Array.from({ length: 60 }, (_, i) => pickCoverDesign({ seed: `book-${i}`, ageRangeId: "4-5" }).conceptId));
check(seen.size >= COVER_CONCEPTS.length - 2, `60 books use only ${seen.size} concepts`);
const young = new Set(Array.from({ length: 60 }, (_, i) => pickCoverDesign({ seed: `b${i}`, ageRangeId: "0-2" }).conceptId));
check([...young].every((id) => (COVER_CONCEPTS.find((c) => c.id === id)!.minAge ?? 0) <= 0), "a baby book gets a concept for older readers");

// A reader making book after book never repeats a concept until the catalogue runs out.
const shelf: { conceptId: string; letteringId: string }[] = [];
for (let i = 0; i < COVER_CONCEPTS.length; i++) {
  const next = pickCoverDesign({ seed: `shelf-${i}`, ageRangeId: "6-8", recent: shelf });
  check(!shelf.some((d) => d.conceptId === next.conceptId), `book ${i + 1} repeats concept ${next.conceptId}`);
  if (shelf[0]) check(next.letteringId !== shelf[0].letteringId, `book ${i + 1} repeats the last book's lettering`);
  shelf.unshift(next);
}
const after = pickCoverDesign({ seed: "shelf-next", ageRangeId: "6-8", recent: shelf });
check(!shelf.slice(0, 3).some((d) => d.conceptId === after.conceptId), "with every concept used, one of the last three comes back");
for (let i = 0; i < 30; i++) {
  const r = pickCoverDesign({ seed: `reroll-${i}`, exclude: a.conceptId, recent: [a] });
  check(r.conceptId !== a.conceptId, "Surprise me returns the same concept");
}

// Prompts
const config = { artStyle: "watercolor", ageRangeId: "4-5", contentLocale: "en-US" } as unknown as BookConfig;
const design = { conceptId: "vignette", letteringId: "cut-paper" };
const front: CoverSpec = { title: "Hush at the Fence", subtitle: "", illustration: "Two children with a drum by the fence.", anchorIds: [], bakeText: true, ...design };
const plainFront: CoverSpec = { ...front, conceptId: undefined, letteringId: undefined };
const promptOf = (spec: CoverSpec, id = COVER_FRONT_ID) => {
  const spread = coverSpread(id, spec);
  return buildIllustrationPrompt({
    spread,
    config,
    referencedAnchors: [],
    bakeText: spread.bakeText,
    coverTitle: spread.coverTitle,
    isCover: true,
  } as unknown as Parameters<typeof buildIllustrationPrompt>[0]);
};
const designed = promptOf(front);
check(/classic picture-book vignette/.test(designed), "a designed front is not told its composition");
check(/cut or torn from colored paper/.test(designed), "a designed front is not told its lettering");
check(!/deep plum, forest green or charcoal/.test(designed), "a designed front is still told the fixed lettering palette");
check(/"Hush at the Fence"/.test(designed), "a designed front loses its title");
const plain = promptOf(plainFront);
check(/deep plum, forest green or charcoal/.test(plain) && !/COVER DESIGN/.test(plain), "a cover without a design changed its wording");
const back = promptOf({ ...front, title: "", bakeText: false }, COVER_BACK_ID);
check(/smaller vignette/.test(back) && !/cut or torn/.test(back), "the back is not told the concept's back, or is told the lettering");
check(/smaller vignette/.test(buildCoverContinuationPrompt({ config, design })), "a continued back is not told the concept's back");
check(!/carry out the cover's design/.test(buildCoverContinuationPrompt({ config })), "a continued back without a design changed");
const bottomOverlay = coverSpread(COVER_FRONT_ID, { ...front, bakeText: false });
check(/lower third/.test(bottomOverlay.layoutNote), "an editable-title vignette cover does not keep the lower third calm");

if (failures.length) {
  console.error(`${failures.length} of ${count} cover design checks failed:\n- ${failures.join("\n- ")}`);
  process.exitCode = 1;
} else {
  console.log(`Cover designs: ${count} checks hold.`);
}
