/**
 * Edit events: what a chat turn changed on the book, in the terms the studio
 * animates.
 *
 * A turn changes the book through skills (`CommandDef.motion`) and through the
 * facts the interpreter writes ("Maya is 5", "watercolor", "square book"). Both
 * become the same thing here: an event with a motion kind, the part it lands on,
 * and the units it landed on, read from the book before and after. The studio's
 * choreographer plays them (travel, sweep, change, settle) and the guide's reply
 * carries them as its receipt, so every change, whatever made it, is shown the
 * same way. The language is docs/MOTION.md.
 *
 * Pure: the invariants run it offline.
 */
import { pagesOfOps, diffDesign, sameValue } from "../../book/changeLog";
import { illustrationUnits } from "../../book/units";
import { briefOf } from "../../story/brief";
import type { NormRect } from "../../design";
import { COVER_FRONT_ID, type Project } from "../../types";
import type { GuideCommandId } from "../agent/ids";
import type { CommandMotion, EditMotionKind, EditPart } from "../agent/motion";
import type { GuideSlotId } from "../slots";

/** One change to play. `units` empty means the whole book: the studio plays it on what is in view. */
export interface EditEvent {
  /** Unique within the turn; stable once stored on a message. */
  id: string;
  kind: Exclude<EditMotionKind, "none">;
  part: EditPart | null;
  /** Page and cover ids, or cast ids for people, the part landed on. */
  units: string[];
  /** Ids of the text boxes, shapes or images inside those units, when known. */
  elements?: string[];
  /**
   * Where those elements sat before and sit after, as fractions of their page: what lets the
   * studio move a snapshot of the old element to the new place. Missing `from` means it was
   * added, missing `to` that it was removed.
   */
  boxes?: EditBox[];
  /** What made it: a skill, or a fact the interpreter wrote. */
  source: { skill: GuideCommandId } | { fact: GuideSlotId } | { undo: true };
  /** Short words for the receipt ("Text size 18 → 22"), when the skill gave them. */
  label?: string;
}

/** A page element's place before and after a change, as fractions of its page. */
export interface EditBox {
  unit: string;
  id: string;
  from?: NormRect;
  to?: NormRect;
}

const COLLECTIONS = new Set(["textBoxes", "shapes", "images"]);

function rectOf(project: Project, unit: string, collection: string, id: string): NormRect | undefined {
  const page = project.design?.pages?.[unit] as unknown as Record<string, { id: string; rect?: NormRect }[] | undefined> | undefined;
  return page?.[collection]?.find((item) => item.id === id)?.rect;
}

/**
 * How each fact the interpreter writes is shown. Facts are not skills, but they
 * change the book just the same, so they take part in the same language.
 */
export const FACT_MOTION: Record<GuideSlotId, CommandMotion> = {
  storyMode: { kind: "choice", part: "setup" },
  heroes: { kind: "structure", part: "cast" },
  heroAges: { kind: "fact", part: "person" },
  castKinds: { kind: "fact", part: "person" },
  sameAge: { kind: "fact", part: "person" },
  relations: { kind: "fact", part: "person" },
  audience: { kind: "choice", part: "setup" },
  language: { kind: "choice", part: "setup" },
  storyIdea: { kind: "choice", part: "story" },
  storyText: { kind: "review", part: "story" },
  artStyle: { kind: "choice", part: "style" },
  castLooks: { kind: "fact", part: "person" },
  pagePlan: { kind: "structure", part: "pages" },
  pageArt: { kind: "picture", part: "art" },
  trim: { kind: "choice", part: "setup" },
  layout: { kind: "choice", part: "setup" },
};

const PAGE_PARTS = new Set<EditPart>(["pageText", "pageWords", "paper", "art", "elements"]);
const COVER_PARTS = new Set<EditPart>(["title", "subtitle", "author", "coverWords"]);
const PEOPLE_PARTS = new Set<EditPart>(["cast", "person", "portrait"]);

/** The cast members that differ between two books, added and removed included. */
function changedPeople(before: Project, after: Project): string[] {
  const a = new Map((briefOf(before.config).cast ?? []).map((m) => [m.id, m]));
  const b = new Map((briefOf(after.config).cast ?? []).map((m) => [m.id, m]));
  const out: string[] = [];
  for (const id of new Set([...a.keys(), ...b.keys()])) if (!sameValue(a.get(id), b.get(id))) out.push(id);
  return out;
}

/** The places and objects that differ between two books. */
function changedPlaces(before: Project, after: Project): string[] {
  const a = new Map((before.anchors ?? []).map((m) => [m.id, m]));
  const b = new Map((after.anchors ?? []).map((m) => [m.id, m]));
  const out: string[] = [];
  for (const id of new Set([...a.keys(), ...b.keys()])) if (!sameValue(a.get(id), b.get(id))) out.push(id);
  return out;
}

/** Pages added, removed or moved: the ones whose place in the book changed. */
function changedPageOrder(before: Project, after: Project): string[] {
  const a = illustrationUnits(before).map((u) => u.id);
  const b = illustrationUnits(after).map((u) => u.id);
  const out = new Set<string>();
  for (const id of b) if (a.indexOf(id) === -1) out.add(id);
  for (const id of a) if (b.indexOf(id) === -1) out.add(id);
  // A page moved when its neighbor before it changed.
  b.forEach((id, i) => {
    const was = a.indexOf(id);
    if (was !== -1 && a[was - 1] !== b[i - 1]) out.add(id);
  });
  return [...out];
}

/** Where on the book a part changed between two books. */
export function landing(
  part: EditPart | null,
  before: Project,
  after: Project,
): { units: string[]; elements?: string[]; boxes?: EditBox[] } {
  if (!part) return { units: [] };
  if (PAGE_PARTS.has(part)) {
    const ops = diffDesign(before.design, after.design);
    const pages = pagesOfOps(ops).filter((id) => id !== "*");
    const boxes = new Map<string, EditBox>();
    for (const op of ops) {
      const [scope, unit, collection, seg] = op.path;
      if (scope !== "pages" || !unit || !collection || !COLLECTIONS.has(collection) || !seg?.startsWith("#")) continue;
      const id = seg.slice(1);
      const key = `${unit}\u0000${id}`;
      if (boxes.has(key)) continue;
      const from = rectOf(before, unit, collection, id);
      const to = rectOf(after, unit, collection, id);
      boxes.set(key, { unit, id, ...(from ? { from } : {}), ...(to ? { to } : {}) });
    }
    const list = [...boxes.values()];
    // A whole-book setting (a shared text style) lands on every page: the studio plays it on what is in view.
    return {
      units: pages,
      ...(list.length > 0 ? { elements: [...new Set(list.map((box) => box.id))], boxes: list } : {}),
    };
  }
  if (COVER_PARTS.has(part)) return { units: [COVER_FRONT_ID] };
  if (part === "pages") return { units: changedPageOrder(before, after) };
  if (PEOPLE_PARTS.has(part)) return { units: changedPeople(before, after) };
  if (part === "place") return { units: changedPlaces(before, after) };
  return { units: [] };
}

/** The event for one write, or null when its motion shows nothing on the book. */
export function editEventFor(args: {
  id: string;
  motion: CommandMotion;
  source: EditEvent["source"];
  before: Project;
  after: Project;
  label?: string;
}): EditEvent | null {
  const { motion } = args;
  if (motion.kind === "none" || motion.kind === "navigate") return null;
  const part = "part" in motion ? motion.part : null;
  const where = landing(part, args.before, args.after);
  return {
    id: args.id,
    kind: motion.kind,
    part,
    units: where.units,
    ...(where.elements ? { elements: where.elements } : {}),
    ...(where.boxes ? { boxes: where.boxes } : {}),
    source: args.source,
    ...(args.label ? { label: args.label } : {}),
  };
}

/** The events for the facts a turn wrote. Facts that changed nothing on the book are left out. */
export function factEvents(applied: readonly GuideSlotId[], before: Project, after: Project, idPrefix: string): EditEvent[] {
  const out: EditEvent[] = [];
  for (const fact of applied) {
    const event = editEventFor({ id: `${idPrefix}:${fact}`, motion: FACT_MOTION[fact], source: { fact }, before, after });
    if (event) out.push(event);
  }
  return out;
}

/**
 * What an undo or redo changed, as rewind events: the same places a forward change would have
 * landed on, read from the book before and after, so taking something back is shown where it
 * happens, in reverse.
 */
export function rewindEvents(before: Project, after: Project, idPrefix: string): EditEvent[] {
  const out: EditEvent[] = [];
  const source = { undo: true } as const;
  const page = landing("pageText", before, after);
  if (page.units.length > 0) {
    out.push({
      id: `${idPrefix}:page`,
      kind: "rewind",
      part: "pageText",
      units: page.units,
      ...(page.elements ? { elements: page.elements } : {}),
      ...(page.boxes ? { boxes: page.boxes } : {}),
      source,
    });
  }
  const order = changedPageOrder(before, after);
  if (order.length > 0) out.push({ id: `${idPrefix}:order`, kind: "rewind", part: "pages", units: order, source });
  const people = changedPeople(before, after);
  if (people.length > 0) out.push({ id: `${idPrefix}:people`, kind: "rewind", part: "person", units: people, source });
  if (before.title !== after.title) out.push({ id: `${idPrefix}:title`, kind: "rewind", part: "title", units: [COVER_FRONT_ID], source });
  return out;
}

const KINDS = new Set<string>([
  "property", "reflow", "surface", "words", "element", "structure", "picture", "review", "fact", "choice", "rewind",
]);
const PARTS = new Set<string>([
  "title", "subtitle", "author", "coverWords", "pageWords", "pageText", "paper", "art", "elements", "pages", "story",
  "cast", "person", "portrait", "place", "style", "setup",
]);
const MAX_STORED = 12;
const MAX_UNITS = 40;

/** Events as a message keeps them: places, not geometry, and a bounded number. */
export function storedEdits(events: readonly EditEvent[]): EditEvent[] {
  return events.slice(0, MAX_STORED).map(({ boxes: _boxes, ...event }) => {
    void _boxes;
    return {
      ...event,
      units: event.units.slice(0, MAX_UNITS),
      ...(event.elements ? { elements: event.elements.slice(0, MAX_UNITS) } : {}),
    };
  });
}

/** Read stored events back, dropping anything malformed. */
export function normalizeEdits(input: unknown): EditEvent[] {
  if (!Array.isArray(input)) return [];
  const out: EditEvent[] = [];
  for (const raw of input.slice(0, MAX_STORED)) {
    if (!raw || typeof raw !== "object") continue;
    const e = raw as Partial<EditEvent>;
    if (typeof e.id !== "string" || typeof e.kind !== "string" || !KINDS.has(e.kind)) continue;
    const part = typeof e.part === "string" && PARTS.has(e.part) ? (e.part as EditPart) : null;
    const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, MAX_UNITS) : []);
    const src = e.source as Record<string, unknown> | undefined;
    const source: EditEvent["source"] =
      src && typeof src.skill === "string"
        ? { skill: src.skill as GuideCommandId }
        : src && typeof src.fact === "string"
          ? { fact: src.fact as GuideSlotId }
          : { undo: true };
    const elements = strings(e.elements);
    out.push({
      id: e.id.slice(0, 80),
      kind: e.kind as EditEvent["kind"],
      part,
      units: strings(e.units),
      ...(elements.length > 0 ? { elements } : {}),
      source,
      ...(typeof e.label === "string" && e.label ? { label: e.label.slice(0, 120) } : {}),
    });
  }
  return out;
}
