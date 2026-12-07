/**
 * The hand-off between a chat turn's writes and the studio's edit choreography.
 *
 * Whatever writes the book for a turn (a skill, a fact the interpreter heard, an
 * undo) calls `capture()` just before the write, so the studio can keep a
 * picture of the book as it was, and `play(events)` once it is written. The
 * studio's `EditStage` (ui/guide/edit) registers the capturer and plays the
 * queue: travel, sweep, change, settle, as docs/MOTION.md describes. Nothing
 * here knows how anything looks.
 */
import { create } from "zustand";
import { rewindEvents, type EditEvent } from "../core/guide/edit/events";
import { useProjectsStore } from "./projectsStore";

export interface EditPlay {
  id: number;
  events: EditEvent[];
  /** `rewind` plays the change backwards: an undo or a redo. */
  direction: "forward" | "rewind";
  /** Bring the change into view first. False for changes nobody asked to see right now. */
  travel: boolean;
  /** The picture of the book the studio kept just before the write (opaque here). */
  before: unknown;
  /** Only travel and settle: a past change shown again, not played again. */
  settleOnly?: boolean;
}

type Capturer = () => unknown;
let capturer: Capturer | null = null;
let next = 1;

/** Whether a studio that plays edits is on screen. */
export function editStageActive(): boolean {
  return capturer !== null;
}

/** The studio registers how to keep the "before" picture; null when it unmounts. */
export function registerEditCapture(fn: Capturer | null): void {
  capturer = fn;
}

interface EditStageState {
  queue: EditPlay[];
  /** The latest "before" picture, waiting for the play it belongs to. */
  held: unknown;
  /** When it was taken (performance.now()). */
  heldAt: number;
  /**
   * A write is on its way and its play has not come yet. The studio then takes the "before" picture
   * again at the very moment the book changes (the screen still shows the old book then), and keeps
   * that picture over the book until the play starts from it: the change is never shown twice.
   */
  armed: boolean;
  /** When it was armed (performance.now()). */
  armedAt: number;
  /** Keep the book as it looks now: the "before" of the next play. Call before a write. */
  capture: () => void;
  /** The studio's picture taken at the moment of the write. */
  keep: (held: unknown) => void;
  play: (events: readonly EditEvent[], options?: { direction?: EditPlay["direction"]; travel?: boolean }) => void;
  /** The studio takes the next play off the queue. */
  take: () => EditPlay | undefined;
  /** A receipt being hovered: the studio draws a line from it to the part it names. */
  pointing: { event: EditEvent; anchor: HTMLElement } | null;
  point: (event: EditEvent | null, anchor?: HTMLElement) => void;
  /** Bring a past change back into view and settle on it again, without replaying it. */
  reveal: (event: EditEvent) => void;
}

export const useEditStage = create<EditStageState>((set, get) => ({
  queue: [],
  held: null,
  heldAt: 0,
  armed: false,
  armedAt: 0,
  keep: (held) => set({ held, heldAt: performance.now() }),
  capture: () => {
    if (!capturer) return;
    let held: unknown = null;
    try {
      held = capturer();
    } catch {
      // A snapshot that cannot be taken only costs the morph: the change still settles.
    }
    const now = performance.now();
    set({ held, heldAt: now, armed: true, armedAt: now });
  },
  play: (events, options = {}) => {
    // Only the Chat studio plays edits; elsewhere (the classic editor) there is nobody to show them.
    if (!capturer) return;
    const before = get().held;
    if (events.length === 0) {
      set({ armed: false });
      return;
    }
    const play: EditPlay = {
      id: next++,
      events: [...events],
      direction: options.direction ?? "forward",
      travel: options.travel ?? true,
      before,
    };
    // The picture belongs to this play: a later write takes its own.
    set({ queue: [...get().queue, play], held: null, armed: false });
  },
  pointing: null,
  point: (event, anchor) => set({ pointing: event && anchor ? { event, anchor } : null }),
  reveal: (event) => {
    if (!capturer) return;
    const play: EditPlay = { id: next++, events: [event], direction: "forward", travel: true, before: null, settleOnly: true };
    set({ queue: [...get().queue, play] });
  },
  take: () => {
    const [first, ...rest] = get().queue;
    if (first) set({ queue: rest });
    return first;
  },
}));

let rewindDepth = 0;

/**
 * Run an undo or a redo and show what it changed, in reverse, where it happened. Nested calls
 * (an undo that undoes through others) play once, for the whole of it.
 */
export async function rewinding<T>(run: () => Promise<T>): Promise<T> {
  const outer = rewindDepth === 0;
  const before = outer ? useProjectsStore.getState().current() : null;
  if (outer) useEditStage.getState().capture();
  rewindDepth += 1;
  try {
    return await run();
  } finally {
    rewindDepth -= 1;
    const after = outer ? useProjectsStore.getState().current() : null;
    if (before && after && before !== after) {
      useEditStage.getState().play(rewindEvents(before, after, `${Date.now()}`), { direction: "rewind" });
    }
    else if (outer) useEditStage.getState().play([]);
  }
}
