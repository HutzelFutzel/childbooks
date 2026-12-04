/**
 * Invariants for the book while it is being drawn: where each picture stands
 * (`core/jobs/unitProgress`) and what may not change under it (`core/book/drawLock`).
 *
 * Pure functions only: no network, no model call.
 */
import assert from "node:assert/strict";
import { unitProgressOf, sameUnitProgress } from "../books-frontend/src/core/jobs/unitProgress";
import { drawLockFor, drawLockViolations, drawingUnitIds, type DrawingNow } from "../books-frontend/src/core/book/drawLock";
import { insertPage, removePage, setPageCast, setPageHasPicture, setPageScene, setPageWords } from "../books-frontend/src/core/book/pagePlan";
import { orderTasksForDispatch } from "../books-frontend/src/core/jobs/dispatchOrder";
import type { TaskDoc } from "../books-frontend/src/core/jobs/types";
import type { Project, ScreenplayDoc, ScreenplaySpread } from "../books-frontend/src/core/types";
import { createVersionTree } from "../books-frontend/src/core/versioning";

let passed = 0;
function check(condition: unknown, message: string): void {
  assert.ok(condition, message);
  passed += 1;
}
function section(name: string): void {
  console.log(`  ${name}`);
}

// ---------------------------------------------------------------------------------------------
section("each picture of a running job says where it stands");

function task(id: string, status: TaskDoc["status"], extra: Partial<TaskDoc> = {}): TaskDoc {
  return { id, jobId: "book-q1", uid: "u", kind: "refresh", status, dependsOn: [], updatedAt: 1, ...extra } as TaskDoc;
}

{
  const tasks = [
    task("sheet-mia", "running", { kind: "anchors", firstClaimedAt: 50 }),
    task("s1", "pending", { dependsOn: ["sheet-mia"] }),
    task("s2", "pending"),
    task("s3", "running", { firstClaimedAt: 100 }),
    task("s4", "done", { result: {} as TaskDoc["result"] }),
    task("s5", "pending", { dependsOn: ["sheet-done"] }),
    task("sheet-done", "done", { kind: "anchors" }),
    task("plan", "running", { kind: "screenplay" }),
  ];
  const live = new Set(["sheet-mia", "s1", "s2", "s3", "s4", "s5", "plan"]);
  const progress = unitProgressOf(tasks, live);
  check(progress.s1?.phase === "waiting" && progress.s1.waitingFor.join() === "sheet-mia", "a page waits for the sheet it depends on");
  check(progress.s2?.phase === "queued", "a page with nothing to wait for is queued");
  check(progress.s3?.phase === "drawing" && progress.s3.startedAt === 100, "a running page is drawing, from when it was taken on");
  check(progress.s4?.phase === "landing", "a finished page still being put in the book is landing");
  check(progress.s5?.phase === "queued", "a page whose sheets are done is queued, not waiting");
  check(!progress.plan, "the page plan is not a picture");
  check(!progress["sheet-done"], "a unit no longer live gets no entry");

  // The newest attempt at a unit decides.
  const retried = unitProgressOf(
    [task("s2", "error", { updatedAt: 1 }), task("s2", "running", { updatedAt: 5, jobId: "book-q2" })],
    new Set(["s2"]),
  );
  check(retried.s2?.phase === "drawing" && retried.s2.jobId === "book-q2", "the newest attempt at a page decides its phase");

  check(sameUnitProgress(progress, unitProgressOf(tasks, live)), "the same tasks give the same progress");
  check(!sameUnitProgress(progress, unitProgressOf([...tasks.slice(0, 2), task("s2", "running")], live)), "a change of phase is a change");
}

// ---------------------------------------------------------------------------------------------
section("nothing a picture being drawn depends on can change under it");

function book(): Project {
  const spreads: ScreenplaySpread[] = [1, 2, 3, 4].map((n) => ({
    id: `s${n}`,
    kind: "single",
    text: `Words ${n}`,
    illustration: `Scene ${n}`,
    layoutNote: "",
    anchorIds: n === 3 ? ["a1"] : ["a1", "a2"],
  }));
  const doc = {
    notes: "",
    spreads,
    frontCover: { illustration: "The cover scene", title: "T", anchorIds: ["a1"] },
    backCover: { illustration: "" },
  } as unknown as ScreenplayDoc;
  return {
    id: "p",
    title: "T",
    config: {
      artStyle: { presetId: "watercolor" },
      storyBrief: {
        cast: [
          { id: "c1", name: "Arthur", age: 6 },
          { id: "c2", name: "Mina", age: 4 },
        ],
      },
    },
    anchors: [
      { id: "a1", name: "Arthur", type: "character", castId: "c1", description: "A boy with red hair", include: true },
      { id: "a2", name: "Mina", type: "character", castId: "c2", description: "A girl with a blue hat", include: true },
    ],
    // Page 1 already has its picture; the rest are still to come.
    illustrations: { s1: createVersionTree({ blobId: "blob-1" }) },
    screenplay: createVersionTree(doc),
  } as unknown as Project;
}

const idle: DrawingNow = { units: new Set(), bookRunning: false };
const redrawingS2: DrawingNow = { units: new Set(["s2"]), bookRunning: false };
const bookRun: DrawingNow = { units: new Set(), bookRunning: true };
const bookRunKnown: DrawingNow = { units: new Set(["s3"]), bookRunning: true, bookUnitsKnown: true };

{
  const p = book();

  // Which pictures count as being drawn.
  check(drawingUnitIds(p, idle).size === 0, "nothing is drawn when no job runs");
  check([...drawingUnitIds(p, redrawingS2)].join() === "s2", "a single redraw locks only its page");
  const running = drawingUnitIds(p, bookRun);
  check(running.has("s2") && running.has("s4") && running.has("cover-front") && !running.has("s1"), "before its tasks arrive, a running book locks every page without a picture");
  check([...drawingUnitIds(p, bookRunKnown)].join() === "s3", "once its tasks are known, the book locks exactly what it still draws");

  // Nothing is locked when nothing is drawn.
  check(drawLockViolations(p, setPageScene(p, "s2", "Something else"), idle).length === 0, "with nothing drawn, any change is fine");

  // Words are free; what the picture shows is not.
  check(drawLockViolations(p, setPageWords(p, "s2", "New words for page two."), redrawingS2).length === 0, "the words of a page being drawn can change");
  const scene = drawLockViolations(p, setPageScene(p, "s2", "Something else"), redrawingS2);
  check(scene.length === 1 && scene[0]!.code === "page" && scene[0]!.code === "page" && scene[0]!.page === 2, "the scene of a page being drawn can't change, and the reason names page 2");
  check(drawLockViolations(p, setPageCast(p, "s2", ["a1"]), redrawingS2).length === 1, "who is on a page being drawn can't change");
  check(drawLockViolations(p, setPageHasPicture(p, "s2", false), redrawingS2).length === 1, "a page being drawn can't lose its picture");
  check(drawLockViolations(p, removePage(p, "s2"), redrawingS2).length === 1, "a page being drawn can't be removed");
  check(drawLockViolations(p, setPageScene(p, "s1", "Something else"), redrawingS2).length === 0, "another page's scene can change");
  check(drawLockViolations(p, setPageWords(p, "s2", ""), redrawingS2).length === 1, "taking every word off a page being drawn changes its composition");

  // The book's look and its people.
  const restyled = { ...p, config: { ...p.config, artStyle: { presetId: "crayon" } } } as Project;
  check(drawLockViolations(p, restyled, redrawingS2).some((r) => r.code === "book"), "the book's look can't change while a picture is drawn");
  check(drawLockViolations(p, restyled, idle).length === 0, "the book's look can change when nothing is drawn");
  const relooked = {
    ...p,
    anchors: p.anchors!.map((a) => (a.id === "a2" ? { ...a, description: "A girl with a red hat" } : a)),
  } as Project;
  const person = drawLockViolations(p, relooked, redrawingS2);
  check(person.length === 1 && person[0]!.code === "person" && person[0]!.name === "Mina", "the looks of someone on a page being drawn can't change");
  const renamed = { ...p, anchors: p.anchors!.map((a) => (a.id === "a2" ? { ...a, name: "Minnie" } : a)) } as Project;
  check(drawLockViolations(p, renamed, redrawingS2).length === 0, "a new name is not a new look");
  const onlyS3: DrawingNow = { units: new Set(["s3"]), bookRunning: false };
  check(drawLockViolations(p, relooked, onlyS3).length === 0, "the looks of someone not in any picture being drawn can change");
  const older = {
    ...p,
    config: { ...p.config, storyBrief: { cast: [{ id: "c1", name: "Arthur", age: 6 }, { id: "c2", name: "Mina", age: 7 }] } },
  } as Project;
  check(drawLockViolations(p, older, bookRun).some((r) => r.code === "person"), "nobody's age changes while the book is drawn");

  // Pages that move change which side a page being drawn is on, when the book has a layout.
  check(drawLockViolations(p, insertPage(p, 0, {}).project, idle).length === 0, "a page can be added when nothing is drawn");

  // Asking before acting.
  check(drawLockFor(p, { kind: "pictureOf", unitId: "s2" }, redrawingS2)?.code === "page", "a control for a page being drawn is told why it is off");
  check(drawLockFor(p, { kind: "pictureOf", unitId: "s3" }, redrawingS2) === null, "a control for another page stays on");
  check(drawLockFor(p, { kind: "bookLook" }, bookRun)?.code === "book", "the book's look is off while the book is drawn");
  check(drawLockFor(p, { kind: "addPerson" }, redrawingS2) === null, "someone can be added while one page is redrawn");
  check(drawLockFor(p, { kind: "looksOf", castId: "c2" }, redrawingS2)?.code === "person", "the looks of someone being drawn are off");
  check(drawLockFor(p, { kind: "coverWords" }, bookRun) === null, "cover words set as text stay open while the cover is drawn");
}

// ---------------------------------------------------------------------------------------------
section("what the reader sees first is sent first");

{
  const ids = ["cover-back", "s3", "sheet-place", "s1", "cover-front", "s2", "sheet-mia"];
  const order = orderTasksForDispatch(ids, {
    pageOrder: ["s1", "s2", "s3"],
    sheetsFor: (id) => (id === "cover-front" || id === "s1" ? ["sheet-mia"] : id === "s3" ? ["sheet-place"] : []),
  });
  check(order[0] === "sheet-mia", "the sheet the cover and page 1 need goes first");
  check(order.indexOf("cover-front") < order.indexOf("s1") && order.indexOf("s1") < order.indexOf("s2"), "then the front cover, then the pages in order");
  check(order.indexOf("sheet-place") === order.indexOf("s3") - 1 && order.indexOf("s2") < order.indexOf("sheet-place"), "a sheet goes just before the first picture that needs it, not ahead of pages that need nothing");
  check(order[order.length - 1] === "cover-back", "the back cover goes last");
  check(order.length === ids.length && new Set(order).size === ids.length, "every task is sent exactly once");
  check(orderTasksForDispatch(["x", "y"], { pageOrder: [], sheetsFor: () => [] }).join() === "x,y", "tasks the order does not know keep their order");
}

console.log(`\n${passed} checks passed.`);
