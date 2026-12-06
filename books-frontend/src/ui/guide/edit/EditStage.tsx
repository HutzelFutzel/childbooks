"use client";

/**
 * Where a change asked for in the chat is shown on the book. Mounted once over
 * the book pane: it keeps the "before" picture when a turn writes, takes each
 * play off the queue, brings the part into view if it is not (travel), and
 * plays sweep, change and settle on it (./stage.ts). While a receipt in the
 * chat is hovered it outlines the part and draws a line to it from the chat.
 *
 * One play at a time: a new one, or the reader typing, clicking or scrolling,
 * finishes the current one at once. The language is docs/MOTION.md.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { EditEvent } from "../../../core/guide/edit/events";
import type { EditPart } from "../../../core/guide/agent/motion";
import type { BookViewId } from "../../../core/guide/journey";
import { COVER_FRONT_ID } from "../../../core/types";
import { useChatStudio } from "../../../state/chatStudio";
import { registerEditCapture, useEditStage, type EditPlay } from "../../../state/editStage";
import { useProjectsStore } from "../../../state/projectsStore";
import { DrawSVGPlugin, gsap, prefersReducedMotion } from "../../lib/gsap";
import { DURATION, EDIT_TONE, GSAP_EASE, GSAP_EASE_EXIT } from "../motion";
import { PAGE_PARTS, capture, cover, outline, playEdits, targetsOf, type Snapshot } from "./stage";

void DrawSVGPlugin;

/** The tab each part lives on, when it is not in view. */
const VIEW_OF: Partial<Record<EditPart, BookViewId>> = {
  pageText: "pages",
  pageWords: "pages",
  paper: "pages",
  art: "pages",
  elements: "pages",
  pages: "pages",
  cast: "cast",
  person: "cast",
  portrait: "cast",
  place: "cast",
  style: "style",
  story: "story",
  title: "story",
  subtitle: "story",
  author: "story",
  coverWords: "story",
};

/** How long a turn may take from asking for a change to writing it (the guide thinks first). */
const ARMED_MS = 90_000;
/** The longest the cover waits for its play after the write; then the change crossfades in. */
const COVER_MAX_MS = 6000;

const COVER_PARTS = new Set<EditPart>(["title", "subtitle", "author", "coverWords"]);

function frame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/** Wait until the part is on screen and has stopped moving (a page turn, a tab arriving). */
async function arrived(root: HTMLElement, event: EditEvent, limitMs: number): Promise<boolean> {
  const until = performance.now() + limitMs;
  let last = "";
  let still = 0;
  while (performance.now() < until) {
    await frame();
    const targets = targetsOf(root, event);
    if (targets.length === 0) {
      still = 0;
      continue;
    }
    const key = targets.map((t) => JSON.stringify(t.kind === "page" ? t.page : t.box)).join("|");
    still = key === last ? still + 1 : 0;
    last = key;
    if (still >= 3) return true;
  }
  return false;
}

/** Take the book to where an event landed. False when it cannot or should not move. */
function travelTo(event: EditEvent): boolean {
  const chat = useChatStudio.getState();
  // While the reader reviews the story, the book stays where it is.
  if (chat.storyFocus || !event.part) return false;
  const locked = Boolean(useProjectsStore.getState().current()?.authoringState?.lockedAt);
  const part = event.part;
  // Once the book is drawn, its words live on the cover.
  if (COVER_PARTS.has(part) && locked) {
    chat.setView("pages");
    chat.jumpToPage(COVER_FRONT_ID);
    return true;
  }
  const view = VIEW_OF[part];
  if (!view) return false;
  chat.setView(view);
  if (view === "pages") {
    const unit = PAGE_PARTS.has(part) || part === "pages" ? event.units[0] : undefined;
    if (unit) chat.jumpToPage(unit);
  }
  return true;
}

export function EditStage() {
  const layer = useRef<HTMLDivElement>(null);
  const hover = useRef<HTMLDivElement>(null);
  const held = useRef<HTMLDivElement>(null);
  const heldTimer = useRef<number | undefined>(undefined);
  const running = useRef<gsap.core.Timeline | null>(null);
  const draining = useRef(false);
  const waiting = useEditStage((s) => s.queue.length);
  const pointing = useEditStage((s) => s.pointing);
  const releaseHeld = useRef<(fade: boolean) => void>(() => {});
  /** The "before" picture the cover is showing right now, if any. */
  const covering = useRef<Snapshot | null>(null);
  const [tether, setTether] = useState<{ d: string } | null>(null);
  const path = useRef<SVGPathElement>(null);

  // Keep the picture before each write.
  useEffect(() => {
    registerEditCapture(() => {
      const root = layer.current?.parentElement;
      return root ? capture(root) : null;
    });
    return () => {
      registerEditCapture(null);
      running.current?.progress(1);
    };
  }, []);

  // The moment the book's pages change, keep showing them as they were until the change is played
  // from there: otherwise the new page shows first and the animation then starts over from the old.
  useEffect(() => {
    const release = (fade: boolean) => {
      window.clearTimeout(heldTimer.current);
      // From here the book shows the change: no play may start again from the picture before it.
      covering.current = null;
      const el = held.current;
      if (!el || el.childElementCount === 0) return;
      if (!fade || prefersReducedMotion()) {
        el.replaceChildren();
        return;
      }
      gsap.to([...el.children], {
        opacity: 0,
        duration: DURATION.base,
        ease: GSAP_EASE_EXIT,
        onComplete: () => el.replaceChildren(),
      });
    };
    releaseHeld.current = release;
    const unsubscribe = useProjectsStore.subscribe((state, previous) => {
      const now = state.projects.find((p) => p.id === state.currentId);
      const before = previous.projects.find((p) => p.id === previous.currentId);
      if (!now || now === before || state.currentId !== previous.currentId) return;
      const stage = useEditStage.getState();
      const el = held.current;
      const root = el?.parentElement;
      if (!el || !root || !stage.armed || performance.now() - stage.armedAt > ARMED_MS) return;
      // Already covered by an earlier write of the same turn: that picture is the "before".
      if (el.childElementCount > 0) return;
      // The book has changed in the store but not yet on screen (React draws it next): the picture
      // taken now is exactly the book before this write, however long the turn took to get here.
      let snapshot: Snapshot;
      try {
        snapshot = capture(root);
      } catch {
        return;
      }
      stage.keep(snapshot);
      if (!cover(root, el, snapshot)) return;
      covering.current = snapshot;
      // A write whose play never comes (or comes late) still lands: as a crossfade.
      window.clearTimeout(heldTimer.current);
      heldTimer.current = window.setTimeout(() => release(true), COVER_MAX_MS);
    });
    return () => {
      unsubscribe();
      window.clearTimeout(heldTimer.current);
    };
  }, []);

  // The reader acting again finishes what is playing: they never wait for an animation.
  useEffect(() => {
    const finish = () => running.current?.progress(1);
    const options = { capture: true, passive: true } as const;
    window.addEventListener("pointerdown", finish, options);
    window.addEventListener("keydown", finish, options);
    window.addEventListener("wheel", finish, options);
    return () => {
      window.removeEventListener("pointerdown", finish, options);
      window.removeEventListener("keydown", finish, options);
      window.removeEventListener("wheel", finish, options);
    };
  }, []);

  useEffect(() => {
    if (waiting === 0 || draining.current) return;
    draining.current = true;
    const perform = async (play: EditPlay) => {
      running.current?.progress(1);
      const el = layer.current;
      const root = el?.parentElement;
      if (!el || !root) return;
      // Let the new book draw before reading where things are now.
      await frame();
      await frame();
      const first = play.events.find((e) => e.part);
      let snapshot = play.before as Snapshot | null;
      // The changed pages were already on screen (no cover held them): playing from the old picture
      // would show the change a second time. They settle, and only moved boxes still morph.
      if (snapshot && covering.current !== snapshot) snapshot = { ...snapshot, pages: [] };
      if (play.travel && first && targetsOf(root, first).length === 0 && travelTo(first)) {
        // The cover is of the page being left: let the book turn.
        releaseHeld.current(false);
        // The picture kept was of another page or tab: the change is shown by its settle alone.
        snapshot = null;
        const landed = await arrived(root, first, (DURATION.travel + DURATION.settle) * 1000);
        if (!landed) return;
      }
      running.current = playEdits(root, el, play.events, {
        snapshot,
        direction: play.direction,
        reduced: prefersReducedMotion(),
        settleOnly: play.settleOnly,
      });
      // The play's own pieces of the old page are laid now, in the same task: the cover can go.
      // If nothing could be played here, the change still lands, as a crossfade.
      releaseHeld.current(running.current === null);
    };
    void (async () => {
      try {
        for (let play = useEditStage.getState().take(); play; play = useEditStage.getState().take()) {
          await perform(play);
        }
      } finally {
        draining.current = false;
      }
    })();
  }, [waiting]);

  // A receipt hovered in the chat: outline the part and draw a line to it.
  useEffect(() => {
    const el = hover.current;
    const root = el?.parentElement;
    if (!el || !root) return;
    el.replaceChildren();
    setTether(null);
    if (!pointing) return;
    const boxes = outline(root, el, pointing.event);
    const target = boxes[0];
    if (!target) return;
    const from = pointing.anchor.getBoundingClientRect();
    const sx = from.right + 6;
    const sy = from.top + from.height / 2;
    const ex = target.left;
    const ey = target.top + Math.min(target.height / 2, 40);
    const bend = Math.max(40, (ex - sx) * 0.45);
    setTether({ d: `M ${sx} ${sy} C ${sx + bend} ${sy}, ${ex - bend} ${ey}, ${ex} ${ey}` });
  }, [pointing]);

  useEffect(() => {
    if (!tether || !path.current || prefersReducedMotion()) return;
    const tween = gsap.fromTo(path.current, { drawSVG: "0%" }, { drawSVG: "100%", duration: DURATION.base, ease: GSAP_EASE });
    return () => {
      tween.kill();
    };
  }, [tether]);

  return (
    <>
      <div ref={layer} aria-hidden className="pointer-events-none absolute inset-0 z-30 overflow-hidden" />
      <div ref={held} aria-hidden className="pointer-events-none absolute inset-0 z-30 overflow-hidden" />
      <div ref={hover} aria-hidden className="pointer-events-none absolute inset-0 z-30 overflow-hidden" />
      {tether &&
        typeof document !== "undefined" &&
        createPortal(
          <svg aria-hidden className="pointer-events-none fixed inset-0 z-[60] h-full w-full">
            <path ref={path} d={tether.d} fill="none" stroke={EDIT_TONE.landed} strokeWidth={1.5} strokeLinecap="round" opacity={0.8} />
          </svg>,
          document.body,
        )}
    </>
  );
}
