"use client";

/**
 * A book you turn like a real one.
 *
 * The book is modelled as it is bound: facing spreads, with a leaf between each
 * pair. Turning from spread `a` to spread `b` lifts one leaf about the spine —
 * its front is `a`'s right page and its back is `b`'s left page — while `a`'s left
 * page and `b`'s right page lie still underneath. Covers are boards: a closed book
 * shows only its cover, centred, and slides open as the board turns.
 *
 * Performance is the point of the design:
 *   - Every page of the spread on screen and of the spreads either side stays
 *     mounted (hidden when not in view), so a turn never waits for a page to be
 *     drawn; a page changes role (still / turning / hidden) without remounting.
 *   - A turn is one number, `p` (0 = the leaf lies right, 1 = it lies left),
 *     driven by GSAP or by the finger. Each frame writes transforms and opacities
 *     straight to a handful of elements — no React render per frame — and
 *     everything that moves is compositor-only (3D transforms, opacity), apart
 *     from the two small cast-shadow gradients.
 *   - Faces are hidden with `visibility` past the edge-on point rather than
 *     trusting `backface-visibility` alone, which some engines ignore for
 *     composited children such as canvases.
 *
 * The engine knows nothing about what is printed on a page: `renderPage` draws a
 * spread's left or right page (or `null` where there is no paper — beside a
 * closed cover). Navigation is controlled: the parent owns `index`; a drag or a
 * corner tap that completes a turn reports the new spread through `onIndex`.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import gsap from "gsap";
import { cn } from "../lib/cn";

export type BookSide = "left" | "right";

/** A turn in progress: the leaf between spreads `a` < `b`. */
interface Flip {
  a: number;
  b: number;
  /** A hover peek at the corner rather than a turn. */
  peek?: boolean;
  /** Turned by hand (drag, corner): its end is news to the parent. */
  manual?: boolean;
}

/** Fraction of the book width a closed cover is slid by, so it sits centred. */
const CLOSED_SHIFT = 25;
const TURN_SECONDS = 0.82;
const DRAG_THRESHOLD = 8;

const key = (spread: number, side: BookSide) => `${spread}:${side}`;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}

export interface FlipBookProps {
  /** How many spreads the book has (covers included). */
  count: number;
  /** The spread that should be open. Changing it turns the pages. */
  index: number;
  /** A turn the reader made by hand (drag, swipe, corner) has finished on this spread. */
  onIndex: (index: number) => void;
  /** Width ÷ height of one page. */
  pageAspect: number;
  /** One page of a spread; `null` where there is no paper (beside a closed cover). */
  renderPage: (spread: number, side: BookSide) => ReactNode | null;
  /** Spread 0 is the front cover alone: the book opens from closed. */
  closedFront?: boolean;
  /** The last spread is the back cover alone: the book closes at the end. */
  closedBack?: boolean;
  /** Drawn over the open spread once it has settled (hidden while a page turns). */
  overlay?: ReactNode;
  /** Drag or swipe to turn. Turn it off while the pages need the pointer for something else. */
  dragEnabled?: boolean;
  /** Dog-ear corners that lift on hover and turn on a tap. */
  cornerHints?: boolean;
  /** Pages show the paper block's thickness at their outer edges. */
  showThickness?: boolean;
  /** Dark stage: deeper shadows read better on a dark ground. */
  tone?: "light" | "dark";
  /** Room kept free around the book, in px. */
  inset?: number;
  className?: string;
  /** What the book is, for assistive technology. */
  label?: string;
}

export function FlipBook({
  count,
  index,
  onIndex,
  pageAspect,
  renderPage,
  closedFront = false,
  closedBack = false,
  overlay,
  dragEnabled = true,
  cornerHints = true,
  showThickness = true,
  tone = "light",
  inset = 12,
  className,
  label = "Book",
}: FlipBookProps) {
  const last = Math.max(0, count - 1);
  const target = Math.min(Math.max(0, index), last);
  const reduceMotion = usePrefersReducedMotion();

  const [shown, setShown] = useState(target);
  const [flip, setFlipState] = useState<Flip | null>(null);
  const flipRef = useRef<Flip | null>(null);
  const setFlip = useCallback((next: Flip | null) => {
    flipRef.current = next;
    setFlipState(next);
  }, []);

  const progress = useRef({ p: 0 });
  /** A finger or mouse is turning a page. */
  const dragging = useRef(false);
  const tween = useRef<gsap.core.Tween | null>(null);
  /** A tween to start once the flip's pages are in place (set before `setFlip`). */
  const pending = useRef<{ to: number; duration: number; ease: string; delay: number } | null>(null);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const countRef = useRef(count);
  countRef.current = count;
  const onIndexRef = useRef(onIndex);
  onIndexRef.current = onIndex;

  // Elements written to every frame.
  const rootRef = useRef<HTMLDivElement>(null);
  const shifterRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLDivElement>(null);
  const shadowLeftRef = useRef<HTMLDivElement>(null);
  const shadowRightRef = useRef<HTMLDivElement>(null);
  const slots = useRef(new Map<string, HTMLDivElement>());
  const slotRef = (k: string) => (el: HTMLDivElement | null) => {
    if (el) slots.current.set(k, el);
    else slots.current.delete(k);
  };

  // ---- Geometry: the book is two pages wide, fitted into the space it is given.
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const host = rootRef.current;
    if (!host) return;
    const aspect = Math.max(0.05, pageAspect * 2);
    const update = () => {
      const pw = host.clientWidth - inset * 2;
      const ph = host.clientHeight - inset * 2;
      if (pw <= 0 || ph <= 0) return;
      let w = pw;
      let h = w / aspect;
      if (h > ph) {
        h = ph;
        w = h * aspect;
      }
      setBox((prev) => {
        const next = { w: Math.max(1, Math.floor(w)), h: Math.max(1, Math.floor(h)) };
        return prev && prev.w === next.w && prev.h === next.h ? prev : next;
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  }, [pageAspect, inset]);

  const closedAt = useCallback(
    (spread: number): "front" | "back" | null =>
      closedFront && spread === 0 ? "front" : closedBack && spread === countRef.current - 1 && spread > 0 ? "back" : null,
    [closedFront, closedBack],
  );
  const shiftOf = useCallback(
    (spread: number) => {
      const closed = closedAt(spread);
      return closed === "front" ? -CLOSED_SHIFT : closed === "back" ? CLOSED_SHIFT : 0;
    },
    [closedAt],
  );
  /** The part of the book's box with paper in it, in % of its width. */
  const regionOf = useCallback(
    (spread: number): [number, number] => {
      const closed = closedAt(spread);
      return closed === "front" ? [50, 100] : closed === "back" ? [0, 50] : [0, 100];
    },
    [closedAt],
  );

  // ---- One frame of a turn.
  const apply = useCallback(
    (p: number) => {
      const f = flipRef.current;
      const shifter = shifterRef.current;
      const base = baseRef.current;
      if (!f) {
        // Settled: the book where it rests.
        const spread = shownRef.current;
        const [l, r] = regionOf(spread);
        if (shifter) shifter.style.transform = `translate3d(${shiftOf(spread)}%,0,0)`;
        if (base) base.style.transform = `translate3d(${l}%,0,0) scaleX(${(r - l) / 100})`;
        if (shadowLeftRef.current) shadowLeftRef.current.style.opacity = "0";
        if (shadowRightRef.current) shadowRightRef.current.style.opacity = "0";
        return;
      }
      const theta = -180 * p;
      const lift = Math.sin(Math.PI * p); // 0 flat, 1 upright
      const cos = Math.cos(Math.PI * p); // projection of the leaf: 1 right, -1 left
      const front = slots.current.get(key(f.a, "right"));
      const back = slots.current.get(key(f.b, "left"));
      if (front) {
        front.style.transform = `rotateY(${theta}deg)`;
        front.style.visibility = p < 0.5 ? "visible" : "hidden";
        const shade = front.querySelector<HTMLElement>("[data-shade]");
        if (shade) shade.style.opacity = String((1 - Math.max(0, cos)) * 0.9 + lift * 0.1);
      }
      if (back) {
        back.style.transform = `rotateY(${theta + 180}deg)`;
        back.style.visibility = p >= 0.5 ? "visible" : "hidden";
        const shade = back.querySelector<HTMLElement>("[data-shade]");
        if (shade) shade.style.opacity = String((1 - Math.max(0, -cos)) * 0.9 + lift * 0.1);
      }
      // The lifted leaf throws a shadow just past its edge on the page it is leaving.
      const reach = Math.abs(cos);
      const spread = Math.min(1, reach + 0.28 * lift);
      const edge = spread > 0 ? (reach / spread) * 100 : 0;
      const strength = (0.16 + 0.22 * lift).toFixed(3);
      const gradient = (dir: "right" | "left") =>
        `linear-gradient(to ${dir}, rgba(15,14,30,${(0.08 * lift).toFixed(3)}) 0%, rgba(15,14,30,${strength}) ${edge.toFixed(1)}%, rgba(15,14,30,0) 100%)`;
      const right = shadowRightRef.current;
      const left = shadowLeftRef.current;
      if (right) {
        right.style.opacity = p < 0.5 ? String(lift) : "0";
        right.style.transform = `scaleX(${spread})`;
        right.style.background = gradient("right");
      }
      if (left) {
        left.style.opacity = p >= 0.5 ? String(lift) : "0";
        left.style.transform = `scaleX(${spread})`;
        left.style.background = gradient("left");
      }
      // A cover board opening or closing slides the whole book to stay centred.
      const t = smooth(p);
      if (shifter) shifter.style.transform = `translate3d(${lerp(shiftOf(f.a), shiftOf(f.b), t)}%,0,0)`;
      if (base) {
        // Paper beside a closed cover appears only as far as the board has swung over.
        const l = closedAt(f.a) === "front" ? 50 - 50 * Math.max(0, -cos) : 0;
        const r = closedAt(f.b) === "back" ? 50 + 50 * Math.max(0, cos) : 100;
        base.style.transform = `translate3d(${l}%,0,0) scaleX(${(r - l) / 100})`;
      }
    },
    [regionOf, shiftOf, closedAt],
  );

  /** Run `p` to `to`; on arrival the turn ends on spread `a` (p 0) or `b` (p 1). */
  const runTo = useCallback(
    (to: number, duration: number, ease: string, delay = 0) => {
      tween.current?.kill();
      tween.current = gsap.to(progress.current, {
        p: to,
        duration,
        ease,
        delay,
        onUpdate: () => apply(progress.current.p),
        onComplete: () => {
          tween.current = null;
          const f = flipRef.current;
          if (!f) return;
          if (f.peek && to > 0 && to < 1) return; // a peek holds until the pointer leaves
          const landed = to >= 1 ? f.b : f.a;
          const before = shownRef.current;
          setFlip(null);
          setShown(landed);
          // A turn the parent asked for is already its index; only a hand-made one is reported.
          if (f.manual && landed !== before) onIndexRef.current(landed);
        },
      });
    },
    [apply, setFlip],
  );

  /** Begin a turn between `from` and `to`, with `p` placed where `from` lies. */
  const begin = useCallback(
    (from: number, to: number, how: "auto" | "manual" | "peek" = "auto") => {
      const a = Math.min(from, to);
      const b = Math.max(from, to);
      progress.current.p = from < to ? 0 : 1;
      setFlip({ a, b, ...(how === "peek" ? { peek: true } : how === "manual" ? { manual: true } : {}) });
    },
    [setFlip],
  );

  // Pages placed for a new flip (or settled): draw the current frame, start what is pending.
  useLayoutEffect(() => {
    apply(progress.current.p);
    const next = pending.current;
    if (flip && next) {
      pending.current = null;
      runTo(next.to, next.duration, next.ease, next.delay);
    }
  }, [flip, shown, box, apply, runTo]);

  // ---- The parent asked for another spread: turn to it.
  const mounted = useRef(new Set<number>());
  useEffect(() => {
    if (flip) {
      if (flip.peek && target !== shown) {
        // A peek becomes the turn it was hinting at, or gives way to a jump.
        tween.current?.kill();
        tween.current = null;
        setFlip(null);
        return;
      }
      // Asked for another spread mid-turn: finish this one quickly, the next one follows.
      const dest = progress.current.p > 0.5 || pending.current?.to === 1 ? flip.b : flip.a;
      const heading = tween.current ? ((tween.current.vars as { p?: number }).p === 1 ? flip.b : flip.a) : dest;
      if (target !== heading && tween.current) tween.current.timeScale(2.6);
      return;
    }
    if (target === shown || dragging.current) return;
    if (reduceMotion) {
      setShown(target);
      const el = shifterRef.current;
      if (el) gsap.fromTo(el, { opacity: 0.4 }, { opacity: 1, duration: 0.18, ease: "power1.out" });
      return;
    }
    const far = Math.abs(target - shown) > 1;
    const fresh = !mounted.current.has(target);
    pending.current = {
      to: target > shown ? 1 : 0,
      duration: far ? TURN_SECONDS * 0.85 : TURN_SECONDS,
      ease: "power2.inOut",
      // A spread that was not mounted yet gets two frames to draw before it is revealed.
      delay: fresh ? 0.05 : 0,
    };
    begin(shown, target);
  }, [target, shown, flip, reduceMotion, begin, setFlip]);

  // A shorter book: never rest past its end.
  useEffect(() => {
    if (shown > last && !flipRef.current) setShown(last);
  }, [shown, last]);

  useEffect(() => () => void tween.current?.kill(), []);

  // ---- Turning by hand.
  const gesture = useRef<{
    id: number;
    x: number;
    y: number;
    dir: 0 | 1 | -1;
    samples: { x: number; t: number }[];
  } | null>(null);
  const suppressClick = useRef(false);

  const pageWidth = () => (box ? box.w / 2 : 300);

  const onPointerDown = (event: React.PointerEvent) => {
    if (!dragEnabled || event.button !== 0 || count < 2) return;
    const f = flipRef.current;
    if (f && !f.peek) return; // a turn is already under way
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dir: 0, samples: [] };
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId) return;
    const dx = event.clientX - g.x;
    const dy = event.clientY - g.y;
    if (g.dir === 0) {
      if (Math.abs(dx) < DRAG_THRESHOLD || Math.abs(dx) < Math.abs(dy) * 1.2) {
        if (Math.abs(dy) > DRAG_THRESHOLD * 2) gesture.current = null; // a scroll, not a turn
        return;
      }
      const dir = dx < 0 ? 1 : -1;
      const to = shownRef.current + dir;
      if (to < 0 || to >= countRef.current) {
        gesture.current = null;
        return;
      }
      g.dir = dir;
      dragging.current = true;
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
      tween.current?.kill();
      tween.current = null;
      const f = flipRef.current;
      const matches = f && f.peek && f.a === Math.min(shownRef.current, to) && f.b === Math.max(shownRef.current, to);
      if (!reduceMotion) {
        if (matches) setFlip({ a: f.a, b: f.b, manual: true });
        else begin(shownRef.current, to, "manual");
      }
    }
    g.samples.push({ x: event.clientX, t: event.timeStamp });
    if (g.samples.length > 6) g.samples.shift();
    if (reduceMotion) return;
    // The page follows the finger: a full page-and-a-half of travel turns it all the way.
    const travel = clamp01((-dx * g.dir) / (pageWidth() * 1.5));
    const p = g.dir > 0 ? travel : 1 - travel;
    progress.current.p = p;
    apply(p);
  };

  const endGesture = (event: React.PointerEvent, cancelled: boolean) => {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId) return;
    gesture.current = null;
    if (g.dir === 0) return;
    dragging.current = false;
    suppressClick.current = true;
    window.setTimeout(() => (suppressClick.current = false), 0);
    const first = g.samples[0];
    const lastSample = g.samples[g.samples.length - 1];
    const dt = first && lastSample ? Math.max(1, lastSample.t - first.t) : 1;
    const velocity = first && lastSample ? ((first.x - lastSample.x) * g.dir) / dt : 0; // px/ms toward the turn
    if (reduceMotion) {
      const moved = (g.x - event.clientX) * g.dir;
      if (!cancelled && (moved > 40 || velocity > 0.3)) onIndexRef.current(shownRef.current + g.dir);
      return;
    }
    const travel = g.dir > 0 ? progress.current.p : 1 - progress.current.p;
    const commit = !cancelled && (velocity > 0.25 ? travel > 0.04 : velocity < -0.25 ? false : travel > 0.45);
    const end = commit ? (g.dir > 0 ? 1 : 0) : g.dir > 0 ? 0 : 1;
    const remaining = Math.abs(end - progress.current.p);
    const speed = Math.max(0.6, Math.min(2.2, Math.abs(velocity) * 1.6));
    runTo(end, Math.max(0.16, (TURN_SECONDS * remaining) / speed), "power2.out");
  };

  // ---- Corners: lift a little on hover, turn on a tap.
  const peek = (dir: 1 | -1) => {
    if (reduceMotion || flipRef.current || dragging.current) return;
    const to = shownRef.current + dir;
    if (to < 0 || to >= countRef.current) return;
    pending.current = { to: dir > 0 ? 0.05 : 0.95, duration: 0.42, ease: "power2.out", delay: 0 };
    begin(shownRef.current, to, "peek");
  };
  const unpeek = () => {
    const f = flipRef.current;
    if (!f?.peek || dragging.current) return;
    const home = shownRef.current === f.a ? 0 : 1;
    tween.current?.kill();
    tween.current = gsap.to(progress.current, {
      p: home,
      duration: 0.3,
      ease: "power2.out",
      onUpdate: () => apply(progress.current.p),
      onComplete: () => {
        tween.current = null;
        if (flipRef.current?.peek) setFlip(null);
      },
    });
  };
  const turnFromCorner = (dir: 1 | -1) => {
    if (suppressClick.current) return;
    const to = shownRef.current + dir;
    if (to < 0 || to >= countRef.current) return;
    const f = flipRef.current;
    if (f?.peek) {
      setFlip({ a: f.a, b: f.b, manual: true });
      runTo(dir > 0 ? 1 : 0, TURN_SECONDS * 0.9, "power2.inOut");
      return;
    }
    onIndexRef.current(to);
  };

  // ---- Which pages are mounted, and what each is doing.
  const window_ = useMemo(() => {
    const set = new Set<number>();
    for (const s of [shown - 1, shown, shown + 1]) if (s >= 0 && s <= last) set.add(s);
    if (flip) {
      set.add(flip.a);
      set.add(flip.b);
    }
    return [...set].sort((x, y) => x - y);
  }, [shown, flip, last]);
  useEffect(() => {
    mounted.current = new Set(window_);
  }, [window_]);

  type Role = "left" | "right" | "front" | "back" | "hidden";
  const roleOf = (spread: number, side: BookSide): Role => {
    if (flip) {
      if (spread === flip.a && side === "right") return "front";
      if (spread === flip.b && side === "left") return "back";
      if (spread === flip.a && side === "left") return "left";
      if (spread === flip.b && side === "right") return "right";
      return "hidden";
    }
    if (spread === shown) return side;
    return "hidden";
  };

  const dark = tone === "dark";
  const leavesLeft = shown;
  const leavesRight = last - shown;
  const closedNow = closedAt(shown);
  const thickness = (leaves: number) => (showThickness && !closedNow ? Math.min(7, Math.ceil(leaves * 0.7)) : 0);
  const [regionL, regionR] = regionOf(shown);

  return (
    <div
      ref={rootRef}
      role="region"
      aria-roledescription="book"
      aria-label={label}
      className={cn("relative flex size-full items-center justify-center select-none", className)}
      style={{ touchAction: dragEnabled ? "pan-y pinch-zoom" : undefined }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => endGesture(e, false)}
      onPointerCancel={(e) => endGesture(e, true)}
      onClickCapture={(event) => {
        if (suppressClick.current) {
          event.stopPropagation();
          event.preventDefault();
        }
      }}
    >
      {box && (
        <div ref={shifterRef} className="relative will-change-transform" style={{ width: box.w, height: box.h }}>
          <div
            className="absolute inset-0"
            style={{ perspective: `${Math.round(box.w * 2.4)}px`, perspectiveOrigin: "50% 45%" }}
          >
            {/* The book's footprint: its shadow on the table. */}
            <div
              ref={baseRef}
              aria-hidden
              className="absolute inset-0 origin-left rounded-[3px]"
              style={{
                boxShadow: dark
                  ? "0 30px 60px -18px rgba(0,0,0,0.65), 0 8px 18px -6px rgba(0,0,0,0.45)"
                  : "0 26px 50px -20px rgba(20,22,58,0.38), 0 6px 14px -6px rgba(20,22,58,0.18)",
              }}
            />

            {/* The page block's edges, thicker on the side with more pages. */}
            <PageEdges side="left" px={thickness(leavesLeft)} />
            <PageEdges side="right" px={thickness(leavesRight)} />

            {window_.flatMap((spread) =>
              (["left", "right"] as const).map((side) => {
                const content = renderPage(spread, side);
                if (content === null || content === undefined) return null;
                const role = roleOf(spread, side);
                const turning = role === "front" || role === "back";
                const onLeft = side === "left";
                const cover = closedAt(spread) !== null;
                return (
                  <div
                    key={key(spread, side)}
                    ref={slotRef(key(spread, side))}
                    aria-hidden={role === "hidden" || undefined}
                    className={cn(
                      "absolute top-0 h-full w-1/2 overflow-hidden bg-white",
                      onLeft ? "left-0 origin-right" : "left-1/2 origin-left",
                      cover
                        ? onLeft
                          ? "rounded-l-[5px]"
                          : "rounded-r-[5px]"
                        : onLeft
                          ? "rounded-l-[2px]"
                          : "rounded-r-[2px]",
                      turning && "will-change-transform",
                    )}
                    style={{
                      zIndex: turning ? 3 : role === "hidden" ? 0 : 1,
                      visibility: role === "hidden" ? "hidden" : turning ? undefined : "visible",
                      transform: turning ? undefined : "none",
                      backfaceVisibility: "hidden",
                      WebkitBackfaceVisibility: "hidden",
                    }}
                  >
                    {content}
                    {/* The fold: paper curving down into the spine. */}
                    <div
                      aria-hidden
                      className={cn("pointer-events-none absolute inset-y-0 w-[14%]", onLeft ? "right-0" : "left-0")}
                      style={{
                        background: cover
                          ? `linear-gradient(to ${onLeft ? "left" : "right"}, rgba(0,0,0,0.28), rgba(0,0,0,0.08) 22%, rgba(255,255,255,0.10) 34%, rgba(0,0,0,0) 60%)`
                          : `linear-gradient(to ${onLeft ? "left" : "right"}, rgba(15,14,30,0.26), rgba(15,14,30,0.10) 30%, rgba(15,14,30,0.03) 60%, rgba(15,14,30,0) 100%)`,
                      }}
                    />
                    {/* Light on the turning leaf: darker as it stands up from the page. */}
                    <div
                      data-shade
                      aria-hidden
                      className="pointer-events-none absolute inset-0"
                      style={{
                        opacity: 0,
                        background: onLeft
                          ? "linear-gradient(to right, rgba(15,14,30,0.20) 0%, rgba(255,255,255,0.10) 18%, rgba(15,14,30,0.04) 45%, rgba(15,14,30,0.28) 100%)"
                          : "linear-gradient(to left, rgba(15,14,30,0.20) 0%, rgba(255,255,255,0.10) 18%, rgba(15,14,30,0.04) 45%, rgba(15,14,30,0.28) 100%)",
                      }}
                    />
                  </div>
                );
              }),
            )}

            {/* Shadows thrown by a lifted leaf onto the page below it. */}
            <div
              ref={shadowRightRef}
              aria-hidden
              className="pointer-events-none absolute inset-y-0 left-1/2 w-1/2 origin-left"
              style={{ zIndex: 2, opacity: 0 }}
            />
            <div
              ref={shadowLeftRef}
              aria-hidden
              className="pointer-events-none absolute inset-y-0 left-0 w-1/2 origin-right"
              style={{ zIndex: 2, opacity: 0 }}
            />
          </div>

          {overlay && (
            <div
              className={cn(
                "absolute inset-y-0 z-20 transition-opacity duration-150",
                flip ? "pointer-events-none opacity-0" : "opacity-100",
              )}
              style={{ left: `${regionL}%`, width: `${regionR - regionL}%` }}
            >
              {overlay}
            </div>
          )}

          {cornerHints && !reduceMotion && (
            <>
              {shown < last && (
                <Corner side="right" region={[regionL, regionR]} onEnter={() => peek(1)} onLeave={unpeek} onTurn={() => turnFromCorner(1)} />
              )}
              {shown > 0 && (
                <Corner side="left" region={[regionL, regionR]} onEnter={() => peek(-1)} onLeave={unpeek} onTurn={() => turnFromCorner(-1)} />
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** The stacked edges of the pages not on show, beside the outer edge of a page. */
function PageEdges({ side, px }: { side: BookSide; px: number }) {
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute top-[3px] bottom-[1px] transition-[width] duration-500 ease-out",
        side === "left" ? "right-full rounded-l-[3px]" : "left-full rounded-r-[3px]",
      )}
      style={{
        width: px,
        background:
          "repeating-linear-gradient(to right, #ece7dc 0px, #ece7dc 1px, #fbf8f2 1px, #fbf8f2 2px)",
        boxShadow: "0 1px 0 rgba(15,14,30,0.12), inset 0 0 0 0.5px rgba(15,14,30,0.10)",
      }}
    />
  );
}

/** A dog-ear at a page's bottom outer corner. */
function Corner({
  side,
  region,
  onEnter,
  onLeave,
  onTurn,
}: {
  side: BookSide;
  region: [number, number];
  onEnter: () => void;
  onLeave: () => void;
  onTurn: () => void;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden
      onPointerEnter={(e) => e.pointerType === "mouse" && onEnter()}
      onPointerLeave={(e) => e.pointerType === "mouse" && onLeave()}
      onClick={onTurn}
      className="group/corner absolute bottom-0 z-30 aspect-square w-[min(72px,11%)] cursor-pointer"
      style={side === "right" ? { right: `${100 - region[1]}%` } : { left: `${region[0]}%` }}
    >
      <span
        className={cn(
          "absolute bottom-0 size-3/5 opacity-60 transition-opacity duration-200 group-hover/corner:opacity-0",
          side === "right" ? "right-0" : "left-0",
        )}
        style={{
          background:
            side === "right"
              ? "linear-gradient(135deg, rgba(0,0,0,0) 50%, rgba(15,14,30,0.10) 50%, rgba(255,255,255,0.75) 72%, rgba(15,14,30,0.14) 100%)"
              : "linear-gradient(225deg, rgba(0,0,0,0) 50%, rgba(15,14,30,0.10) 50%, rgba(255,255,255,0.75) 72%, rgba(15,14,30,0.14) 100%)",
        }}
      />
    </button>
  );
}

/** The inside of a cover board: the decorated paper glued to it. */
export function Endpaper({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn("absolute inset-0", className)}
      style={{
        backgroundColor: "#efe8da",
        backgroundImage:
          "radial-gradient(circle at 25% 25%, rgba(120,92,60,0.10) 0 1.2px, transparent 1.6px), radial-gradient(circle at 75% 75%, rgba(120,92,60,0.08) 0 1px, transparent 1.4px), linear-gradient(160deg, rgba(255,255,255,0.35), rgba(255,255,255,0) 60%)",
        backgroundSize: "18px 18px, 18px 18px, 100% 100%",
      }}
    />
  );
}
