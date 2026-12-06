/**
 * Edit events as data: their shape, and how a guide message keeps them as its
 * receipt. Kept apart from `./events` (which reads the change log) so the
 * session, and the backend that reads sessions, need nothing more than this.
 */
import type { GuideCommandId } from "../agent/ids";
import type { EditMotionKind, EditPart } from "../agent/motion";
import type { NormRect } from "../../design";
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
