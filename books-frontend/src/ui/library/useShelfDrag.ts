"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { gsap, prefersReducedMotion } from "../lib/gsap";

/**
 * Drag a book along the shelves to rearrange the library.
 *
 * - **Mouse / pen:** press and move a few pixels. A plain click still opens the book.
 * - **Touch:** press and hold (~0.3 s) without moving; a quick swipe scrolls as usual.
 *
 * While dragging, a copy of the cover follows the pointer (lifted, leaning
 * with the movement) and the book's own slot stays as a faint ghost. The
 * library is re-ordered live as the pointer crosses slots, so the other books
 * slide aside (the caller animates that with Flip). On release the copy
 * settles into the slot; Escape puts everything back.
 *
 * The target slot comes from shelf geometry, not from the (moving) books:
 * pointer row → the nearest shelf, column → which of its equal slots.
 * Dragging stays within the current page.
 */

const MOUSE_SLOP = 6;
const TOUCH_HOLD_MS = 320;
const TOUCH_SLOP = 10;
const EDGE = 80;

export interface ShelfDragOptions {
  rootRef: RefObject<HTMLElement | null>;
  enabled: boolean;
  columns: number;
  /** The whole library in display order (ids). */
  ids: readonly string[];
  /** Index in `ids` of the first book on this page. */
  pageStart: number;
  /** Books on this page. */
  pageCount: number;
  /** The page's first slot holds the "+" volume (page 1). */
  leadingNew: boolean;
  /** Show this order while dragging (`null` = back to the saved order). */
  onPreview: (ids: string[] | null) => void;
  /** Keep this order. */
  onCommit: (ids: string[]) => void;
}

interface Session {
  id: string;
  pointerId: number;
  touch: boolean;
  startX: number;
  startY: number;
  x: number;
  y: number;
  lastX: number;
  active: boolean;
  holdTimer: number;
  clone: HTMLElement | null;
  offsetX: number;
  offsetY: number;
  startIds: string[];
  current: string[];
  raf: number;
  moveX?: (v: number) => void;
  moveY?: (v: number) => void;
  lean?: (v: number) => void;
}

export function useShelfDrag(opts: ShelfDragOptions) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const session = useRef<Session | null>(null);

  // Latest handlers, behind stable listener functions (so they can be removed again).
  const onMoveRef = useRef<(e: PointerEvent) => void>(() => {});
  const onUpRef = useRef<(e: PointerEvent) => void>(() => {});
  const onCancelRef = useRef<(e: PointerEvent) => void>(() => {});
  const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  const listeners = useRef({
    move: (e: PointerEvent) => onMoveRef.current(e),
    up: (e: PointerEvent) => onUpRef.current(e),
    cancel: (e: PointerEvent) => onCancelRef.current(e),
    key: (e: KeyboardEvent) => onKeyRef.current(e),
  }).current;

  const targetIndex = useCallback((s: Session): number | null => {
    const { rootRef, columns, pageStart, pageCount, leadingNew } = optsRef.current;
    const root = rootRef.current;
    if (!root) return null;
    const shelves = Array.from(root.querySelectorAll<HTMLElement>("[data-lib-shelf]"));
    if (!shelves.length) return null;
    let row = 0;
    let best = Infinity;
    shelves.forEach((shelf, i) => {
      const r = shelf.getBoundingClientRect();
      const d = s.y < r.top ? r.top - s.y : s.y > r.bottom ? s.y - r.bottom : 0;
      if (d < best) {
        best = d;
        row = i;
      }
    });
    const r = shelves[row].getBoundingClientRect();
    const col = Math.min(columns - 1, Math.max(0, Math.floor(((s.x - r.left) / r.width) * columns)));
    const lead = leadingNew ? 1 : 0;
    const onPage = Math.min(pageCount - 1, Math.max(0, row * columns + col - lead));
    return pageStart + onPage;
  }, []);

  const reorderTo = useCallback(
    (s: Session) => {
      const to = targetIndex(s);
      if (to === null) return;
      const from = s.current.indexOf(s.id);
      if (from < 0 || from === to) return;
      const next = [...s.current];
      next.splice(from, 1);
      next.splice(to, 0, s.id);
      s.current = next;
      optsRef.current.onPreview(next);
    },
    [targetIndex],
  );

  const scroller = () => optsRef.current.rootRef.current?.closest("main") ?? null;

  const autoScroll = useCallback(() => {
    const s = session.current;
    if (!s?.active) return;
    const main = scroller();
    if (main) {
      const r = main.getBoundingClientRect();
      const up = s.y < r.top + EDGE ? (r.top + EDGE - s.y) / EDGE : 0;
      const down = s.y > r.bottom - EDGE ? (s.y - (r.bottom - EDGE)) / EDGE : 0;
      const speed = (down - up) * 16;
      if (speed !== 0) {
        main.scrollTop += speed;
        reorderTo(s);
      }
    }
    s.raf = requestAnimationFrame(autoScroll);
  }, [reorderTo]);

  const cleanup = useCallback(() => {
    const s = session.current;
    if (!s) return;
    window.clearTimeout(s.holdTimer);
    cancelAnimationFrame(s.raf);
    window.removeEventListener("pointermove", listeners.move);
    window.removeEventListener("pointerup", listeners.up);
    window.removeEventListener("pointercancel", listeners.cancel);
    window.removeEventListener("keydown", listeners.key);
    touchDragActive = false;
    document.removeEventListener("touchmove", blockTouch);
    document.removeEventListener("contextmenu", blockMenu, true);
    document.body.style.removeProperty("user-select");
    document.body.style.removeProperty("cursor");
    session.current = null;
  }, [listeners]);

  const begin = useCallback(
    (s: Session) => {
      const root = optsRef.current.rootRef.current;
      const cover = root?.querySelector<HTMLElement>(`[data-lib-book][data-lib-key="${CSS.escape(s.id)}"] [data-lib-cover]`);
      if (!cover) return;
      s.active = true;
      const rect = cover.getBoundingClientRect();
      s.offsetX = s.startX - rect.left;
      s.offsetY = s.startY - rect.top;

      const clone = document.createElement("div");
      clone.setAttribute("aria-hidden", "true");
      Object.assign(clone.style, {
        position: "fixed",
        left: "0px",
        top: "0px",
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        zIndex: "80",
        pointerEvents: "none",
        willChange: "transform",
        borderRadius: "3px 5px 5px 3px",
      } satisfies Partial<CSSStyleDeclaration>);
      const copy = cover.cloneNode(true) as HTMLElement;
      copy.style.margin = "0";
      clone.appendChild(copy);
      document.body.appendChild(clone);
      s.clone = clone;

      gsap.set(clone, { x: rect.left, y: rect.top, transformOrigin: `${s.offsetX}px ${s.offsetY}px` });
      const reduce = prefersReducedMotion();
      gsap.to(clone, {
        scale: reduce ? 1 : 1.07,
        filter: "drop-shadow(0 22px 26px rgba(44,23,7,0.32)) drop-shadow(0 6px 8px rgba(44,23,7,0.2))",
        duration: 0.25,
        ease: "power2.out",
      });
      s.moveX = gsap.quickTo(clone, "x", { duration: reduce ? 0 : 0.16, ease: "power3.out" });
      s.moveY = gsap.quickTo(clone, "y", { duration: reduce ? 0 : 0.16, ease: "power3.out" });
      s.lean = gsap.quickTo(clone, "rotation", { duration: 0.35, ease: "power2.out" });

      document.body.style.userSelect = "none";
      document.body.style.cursor = "grabbing";
      if (s.touch) {
        touchDragActive = true;
        navigator.vibrate?.(8);
      }
      setDraggingId(s.id);
      s.raf = requestAnimationFrame(autoScroll);
    },
    [autoScroll],
  );

  const finish = useCallback(
    (commit: boolean) => {
      const s = session.current;
      if (!s) return;
      const wasActive = s.active;
      const clone = s.clone;
      const id = s.id;
      const changed = s.current.join("|") !== s.startIds.join("|");
      cleanup();
      if (!wasActive) return;

      // The pointerup of a drag must not also count as a click on the book.
      const swallow = (e: Event) => {
        e.stopPropagation();
        e.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener("click", swallow, true), 80);

      if (commit && changed) optsRef.current.onCommit(s.current);
      else optsRef.current.onPreview(null);

      // Fly the copy into the book's (new or original) slot, then reveal the book.
      requestAnimationFrame(() => {
        const book = optsRef.current.rootRef.current?.querySelector<HTMLElement>(
          `[data-lib-book][data-lib-key="${CSS.escape(id)}"]`,
        );
        if (book) {
          gsap.killTweensOf(book);
          gsap.set(book, { x: 0, y: 0 });
        }
        const cover = book?.querySelector<HTMLElement>("[data-lib-cover]");
        const done = () => {
          clone?.remove();
          setDraggingId(null);
        };
        if (!clone || !cover || prefersReducedMotion()) return done();
        const r = cover.getBoundingClientRect();
        gsap.killTweensOf(clone);
        gsap.to(clone, {
          x: r.left,
          y: r.top,
          scale: 1,
          rotation: 0,
          filter: "drop-shadow(0 2px 3px rgba(44,23,7,0.2))",
          transformOrigin: "50% 50%",
          duration: 0.42,
          ease: "power3.out",
          onComplete: done,
        });
      });
    },
    [cleanup],
  );

  onMoveRef.current = (e: PointerEvent) => {
    const s = session.current;
    if (!s || e.pointerId !== s.pointerId) return;
    s.x = e.clientX;
    s.y = e.clientY;
    if (!s.active) {
      const dist = Math.hypot(s.x - s.startX, s.y - s.startY);
      if (s.touch) {
        // Moving before the hold completes means the user is scrolling.
        if (dist > TOUCH_SLOP) cleanup();
        return;
      }
      if (dist < MOUSE_SLOP) return;
      begin(s);
      if (!s.active) return cleanup();
    }
    e.preventDefault();
    s.moveX?.(s.x - s.offsetX);
    s.moveY?.(s.y - s.offsetY);
    const vx = s.x - s.lastX;
    s.lastX = s.x;
    s.lean?.(Math.max(-9, Math.min(9, vx * 0.7)));
    reorderTo(s);
  };
  onUpRef.current = (e: PointerEvent) => {
    if (session.current && e.pointerId === session.current.pointerId) finish(true);
  };
  onCancelRef.current = (e: PointerEvent) => {
    const s = session.current;
    if (!s || e.pointerId !== s.pointerId) return;
    // A cancel before the drag began is just the browser taking over (scrolling).
    if (!s.active) cleanup();
    else finish(true);
  };
  onKeyRef.current = (e: KeyboardEvent) => {
    if (e.key === "Escape" && session.current?.active) {
      session.current.current = [...session.current.startIds];
      finish(false);
    }
  };

  const onBookPointerDown = useCallback(
    (e: ReactPointerEvent, id: string) => {
      const o = optsRef.current;
      if (!o.enabled || session.current || (e.pointerType === "mouse" && e.button !== 0)) return;
      const touch = e.pointerType === "touch";
      const s: Session = {
        id,
        pointerId: e.pointerId,
        touch,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        lastX: e.clientX,
        active: false,
        holdTimer: 0,
        clone: null,
        offsetX: 0,
        offsetY: 0,
        startIds: [...o.ids],
        current: [...o.ids],
        raf: 0,
      };
      session.current = s;
      window.addEventListener("pointermove", listeners.move, { passive: false });
      window.addEventListener("pointerup", listeners.up);
      window.addEventListener("pointercancel", listeners.cancel);
      window.addEventListener("keydown", listeners.key);
      if (touch) {
        document.addEventListener("touchmove", blockTouch, { passive: false });
        document.addEventListener("contextmenu", blockMenu, true);
        s.holdTimer = window.setTimeout(() => {
          if (session.current === s) begin(s);
        }, TOUCH_HOLD_MS);
      }
    },
    [begin, listeners],
  );

  useEffect(() => () => {
    session.current?.clone?.remove();
    cleanup();
  }, [cleanup]);

  return { draggingId, onBookPointerDown };
}

let touchDragActive = false;

/** Once a touch drag has begun, the finger moves the book, not the page. */
function blockTouch(e: TouchEvent) {
  if (touchDragActive && e.cancelable) e.preventDefault();
}

/** The long-press must not open the browser's link menu. */
function blockMenu(e: Event) {
  e.preventDefault();
}
