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
 *   also when continued across the spine.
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
import { COVER_BACK_ID, COVER_FRONT_ID, type BookConfig, type CoverSpec } from "../books-frontend/src/core/types";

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

if (failures.length) {
  console.error(`${failures.length} of ${count} cover design checks failed:\n- ${failures.join("\n- ")}`);
  process.exitCode = 1;
} else {
  console.log(`Cover designs: ${count} checks hold.`);
}
