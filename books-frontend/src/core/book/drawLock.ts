/**
 * What may not change while a picture is being drawn.
 *
 * A job draws from a snapshot of the book taken when it started. A change to
 * what a picture is asked to show (its scene, who is on it, the book's look, a
 * person's looks, the layout it is composed for) made while it is drawn means
 * the picture that lands no longer matches the book, and the reader has paid
 * for a picture that is out of date the moment it arrives. Changes that do not
 * touch any of that (the words on a page, moving or adding text and stickers,
 * moving a picture's frame) stay open the whole time.
 *
 * One rule, two uses:
 *   - `drawLockFor` answers before a change, so a control can be disabled with
 *     its reason ("Page 4 is being drawn right now").
 *   - `drawLockViolations` compares the book before and after a change, so every
 *     door that writes the book (the page editor, the chat) can refuse a change
 *     no control anticipated.
 *
 * Pure: the caller passes what is being drawn (`DrawingNow`).
 */
import { COVER_BACK_ID, COVER_FRONT_ID, type Anchor, type Project, type ScreenplaySpread, type StoryCastMember } from "../types";
import type { LayoutsConfig } from "../config/layouts";
import { illustrationUnits } from "./units";
import { effectiveAnchorIds } from "./anchorRefs";
import { pageNumberOf } from "./pageRefs";
import { isRemovedPage } from "./pagePlan";
import { unitNeedsArtwork } from "./pageCompletion";
import { briefOf, namedCast } from "../story/brief";
import { resolveLayoutPlan } from "../pipeline/illustrationRun";

/** What is being drawn right now. */
export interface DrawingNow {
  /** Units a live job works on (`jobsStore.activeUnitIds`): pages, covers, sheets, portraits. */
  units: ReadonlySet<string>;
  /** Draw the book is running: every page and cover it has not drawn yet is still to come. */
  bookRunning: boolean;
  /**
   * The running book's own tasks have arrived, so `units` names exactly what it
   * still draws. Until then every page and cover without a picture counts.
   */
  bookUnitsKnown?: boolean;
}

export type DrawLockReason =
  /** A page or cover is being drawn; `page` is its inside page number (null for a cover). */
  | { code: "page"; unitId: string; page: number | null; cover: "front" | "back" | null }
  /** The book's look, shape or layout: every picture being drawn depends on it. */
  | { code: "book" }
  /** Someone's looks: a picture of them is being drawn. */
  | { code: "person"; name: string };

/** What a reader is about to do, for `drawLockFor`. */
export type DrawLockAction =
  /** Change what a page or cover shows: its scene, who is on it, whether it has a picture, remove it. */
  | { kind: "pictureOf"; unitId: string }
  /** Change the book's look, shape, size, layout or language. */
  | { kind: "bookLook" }
  /** Change how someone looks (age, appearance, photo, drawing), or remove them. */
  | { kind: "looksOf"; castId?: string; anchorId?: string }
  /** Add someone to the book. */
  | { kind: "addPerson" }
  /** Change the words on the front cover (painted into the cover picture, when it is). */
  | { kind: "coverWords" };

const NOTHING: DrawingNow = { units: new Set(), bookRunning: false };

export function isDrawingAnything(drawing: DrawingNow): boolean {
  return drawing.bookRunning || drawing.units.size > 0;
}

function hasArt(project: Project, unitId: string): boolean {
  const tree = project.illustrations?.[unitId];
  return Boolean(tree && Object.keys(tree.nodes ?? {}).length > 0);
}

/**
 * The pages and covers being drawn now: what a live job works on, and while
 * Draw the book runs, every page and cover that has no picture yet.
 */
export function drawingUnitIds(project: Project, drawing: DrawingNow): Set<string> {
  const units = illustrationUnits(project);
  const out = new Set<string>();
  const guess = drawing.bookRunning && !drawing.bookUnitsKnown;
  for (const unit of units) {
    if (drawing.units.has(unit.id) || (guess && unitNeedsArtwork(unit) && !hasArt(project, unit.id))) out.add(unit.id);
  }
  return out;
}

function pageReason(project: Project, unitId: string): DrawLockReason {
  const cover = unitId === COVER_FRONT_ID ? "front" : unitId === COVER_BACK_ID ? "back" : null;
  return { code: "page", unitId, page: cover ? null : pageNumberOf(project, unitId), cover };
}

/** The anchors drawn now, directly (a sheet) or on a page or cover being drawn. */
function anchorsInPlay(project: Project, drawing: DrawingNow, units: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  const anchors = project.anchors ?? [];
  if (drawing.bookRunning) {
    for (const anchor of anchors) out.add(anchor.id);
    return out;
  }
  for (const anchor of anchors) if (drawing.units.has(anchor.id)) out.add(anchor.id);
  for (const unit of illustrationUnits(project)) {
    if (!units.has(unit.id)) continue;
    for (const id of effectiveAnchorIds(anchors, unit)) out.add(id);
  }
  return out;
}

function personInPlay(
  project: Project,
  drawing: DrawingNow,
  units: ReadonlySet<string>,
  ids: { castId?: string; anchorId?: string },
): boolean {
  if (drawing.bookRunning) return true;
  if (ids.castId && drawing.units.has(ids.castId)) return true;
  const inPlay = anchorsInPlay(project, drawing, units);
  const anchors = project.anchors ?? [];
  if (ids.anchorId && inPlay.has(ids.anchorId)) return true;
  if (ids.castId) return anchors.some((anchor) => anchor.castId === ids.castId && inPlay.has(anchor.id));
  return false;
}

function nameOf(project: Project, ids: { castId?: string; anchorId?: string }): string {
  const member = ids.castId ? namedCast(briefOf(project.config)).find((m) => m.id === ids.castId) : undefined;
  const anchor = ids.anchorId ? (project.anchors ?? []).find((a) => a.id === ids.anchorId) : undefined;
  return (member?.name ?? anchor?.name ?? "").trim();
}

/** Why `action` may not happen now, or null when it may. */
export function drawLockFor(project: Project, action: DrawLockAction, drawing: DrawingNow = NOTHING): DrawLockReason | null {
  if (!isDrawingAnything(drawing)) return null;
  const units = drawingUnitIds(project, drawing);
  switch (action.kind) {
    case "pictureOf":
      return units.has(action.unitId) ? pageReason(project, action.unitId) : null;
    case "bookLook":
      return units.size > 0 || drawing.bookRunning ? { code: "book" } : null;
    case "addPerson":
      return drawing.bookRunning ? { code: "book" } : null;
    case "looksOf":
      return personInPlay(project, drawing, units, action) ? { code: "person", name: nameOf(project, action) } : null;
    case "coverWords": {
      // Words set on the cover as text are not part of its picture; painted ones are (`coverSpread`).
      const front = illustrationUnits(project).find((unit) => unit.id === COVER_FRONT_ID);
      return units.has(COVER_FRONT_ID) && front?.bakeText ? pageReason(project, COVER_FRONT_ID) : null;
    }
  }
}

// --- Comparing two versions of the book ---------------------------------------

/** The config fields every picture is drawn from. */
const BOOK_LOOK_KEYS = [
  "artStyle",
  "contentLocale",
  "imageModel",
  "anchorImageModel",
  "ageRangeId",
  "productSku",
  "bookSize",
  "graphicsDensity",
  "spreadUsage",
  "textHandling",
  "textPlacement",
  "layoutId",
  "compositionMode",
] as const;

/** Everything about a page's plan its picture is drawn from: all of it but its words, unless they are painted in. */
function pictureInputsOf(spread: ScreenplaySpread): string {
  const { text, ...rest } = spread;
  return JSON.stringify(rest.bakeText ? { ...rest, text } : rest);
}

/** The composition a page's picture is drawn for: layout, mode, side, and whether it has words at all. */
function compositionOf(project: Project, spread: ScreenplaySpread, layouts?: LayoutsConfig | null): string {
  const plan = resolveLayoutPlan(project, spread, layouts);
  const wordless = !(spread.text ?? "").trim() && !spread.blankCanvas;
  return plan ? `${plan.layoutId}|${plan.mode}|${plan.side}|${wordless}` : `none|${wordless}`;
}

/** How a person looks: everything about them but what they are called. */
function looksOfMember(member: StoryCastMember): string {
  const { name: _name, aliases: _aliases, role: _role, ...rest } = member;
  return JSON.stringify(rest);
}

/** How a sheet's subject looks: its description and references, not its name or its drawn sheets. */
function looksOfAnchor(anchor: Anchor): string {
  return JSON.stringify({
    type: anchor.type,
    description: anchor.description,
    ageYears: anchor.ageYears,
    bodyPlan: anchor.bodyPlan,
    heightCm: anchor.heightCm,
    mode: anchor.mode,
    userGuidance: anchor.userGuidance,
    likenessPhoto: anchor.likenessPhoto,
    sourceArt: anchor.sourceArt,
    lookFromArt: anchor.lookFromArt,
    include: anchor.include,
    containedIds: anchor.containedIds,
  });
}

/**
 * Every reason the change from `before` to `after` may not be made now, or an
 * empty list when it may. Only what `before` was drawing counts.
 */
export function drawLockViolations(
  before: Project,
  after: Project,
  drawing: DrawingNow,
  layouts?: LayoutsConfig | null,
): DrawLockReason[] {
  if (!isDrawingAnything(drawing) || before === after) return [];
  const out: DrawLockReason[] = [];
  const units = drawingUnitIds(before, drawing);

  // The book's look and shape.
  if (units.size > 0 || drawing.bookRunning) {
    const changed = BOOK_LOOK_KEYS.some(
      (key) => JSON.stringify(before.config[key] ?? null) !== JSON.stringify(after.config[key] ?? null),
    );
    if (changed) out.push({ code: "book" });
  }

  // The pages and covers being drawn.
  const afterUnits = new Map(illustrationUnits(after).map((unit) => [unit.id, unit]));
  for (const unit of illustrationUnits(before)) {
    if (!units.has(unit.id)) continue;
    const next = afterUnits.get(unit.id);
    const gone = !next || isRemovedPage(after, unit.id);
    if (
      gone ||
      pictureInputsOf(unit) !== pictureInputsOf(next) ||
      compositionOf(before, unit, layouts) !== compositionOf(after, next, layouts)
    ) {
      out.push(pageReason(before, unit.id));
    }
  }
  // People: their looks, and who is in the book while it is drawn.
  const beforeCast = namedCast(briefOf(before.config));
  const afterCast = new Map(namedCast(briefOf(after.config)).map((member) => [member.id, member]));
  for (const member of beforeCast) {
    const next = afterCast.get(member.id);
    if (next && looksOfMember(member) === looksOfMember(next)) continue;
    if (personInPlay(before, drawing, units, { castId: member.id })) {
      out.push({ code: "person", name: member.name.trim() });
    }
  }
  if (drawing.bookRunning && namedCast(briefOf(after.config)).some((m) => !beforeCast.some((b) => b.id === m.id))) {
    if (!out.some((reason) => reason.code === "book")) out.push({ code: "book" });
  }
  const afterAnchors = new Map((after.anchors ?? []).map((anchor) => [anchor.id, anchor]));
  const inPlay = anchorsInPlay(before, drawing, units);
  for (const anchor of before.anchors ?? []) {
    if (!inPlay.has(anchor.id)) continue;
    const next = afterAnchors.get(anchor.id);
    if (next && looksOfAnchor(anchor) === looksOfAnchor(next)) continue;
    const name = anchor.name.trim();
    if (!out.some((reason) => reason.code === "person" && reason.name === name)) out.push({ code: "person", name });
  }
  return out;
}

/** The reason in plain English, for the chat and logs (the studio says it in the reader's language). */
export function drawLockMessage(reason: DrawLockReason): string {
  switch (reason.code) {
    case "page":
      return reason.cover
        ? `The ${reason.cover} cover is being drawn right now. You can change what it shows once it has landed.`
        : `Page ${reason.page ?? ""} is being drawn right now. You can change what it shows once its picture has landed.`.replace("Page  ", "This page ");
    case "book":
      return "The book is being drawn right now. Its look, shape and cast can change once the pictures have landed.";
    case "person":
      return `${reason.name || "Someone"} is being drawn right now. Their looks can change once those pictures have landed.`;
  }
}
