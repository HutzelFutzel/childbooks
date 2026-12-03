"use client";

/**
 * A book you turn like a real one.
 *
 * The book is modelled as it is bound: facing spreads, with a leaf between each
 * pair. Turning from spread `a` to spread `b` lifts one leaf about the spine — its
 * front is `a`'s right page and its back is `b`'s left page — while `a`'s left page
 * and `b`'s right page lie still underneath. Covers are boards: a closed book shows
 * only its cover, centred, and slides open as the board turns.
 *
 * Two ways a leaf can turn:
 *   - "curl" (paper): the leaf folds along a line, its corner travelling to the
 *     other side, as a page does when you pick it up by the corner. The fold is
 *     exact geometry — the part beyond the fold line is reflected across it, so the
 *     back of the page shows the next page's left side the right way round — drawn
 *     with clip-paths and one 2D matrix, with light along the fold and a shadow on
 *     the page it uncovers.
 *   - "hinge" (board): the leaf swings rigidly about the spine in 3D. Covers always
 *     turn this way; a board does not bend.
 *
 * Two layouts:
 *   - "spread": both pages of the open spread, as a book lies open on a table.
 *   - "single": one page at a time, for narrow or portrait screens. Moving from a
 *     left page to its right page slides along the spread; moving on from a right
 *     page turns the leaf. "auto" picks single when a page would be much larger
 *     alone than beside its partner.
 *
 * Performance is the point of the design:
 *   - Every page of the spread on screen and of the spreads either side stays
 *     mounted (hidden when not in view), so a turn never waits for a page to be
 *     drawn; a page changes role (still / turning / hidden) without remounting.
 *   - A turn is one number, `p` (0 = the leaf lies right, 1 = it lies left), or a
 *     corner point while a finger holds the page, driven by GSAP or the pointer.
 *     Each frame writes styles straight to a handful of elements — no React render
 *     per frame.
 *   - Faces are hidden with `visibility` rather than trusting `backface-visibility`
 *     alone, which some engines ignore for composited children such as canvases.
 *   - Elements are promoted to their own GPU layers only while a page turns, and the
 *     spreads beside a new one are mounted when the browser is idle, not on the
 *     frame a turn lands.
 *   - The book watches its own frame rate. When turns stutter (a weak phone, a
 *     laptop without GPU compositing, where every visible page canvas is copied
 *     each frame) it steps down — to stiff pages with lighter effects, then to a
 *     quick fade — and remembers that for the rest of the visit. Very weak devices
 *     (≤ 2 GB, ≤ 2 cores, data saver) start one step down.
 *
 * The engine knows nothing about what is printed on a page: `renderPage` draws a
 * spread's left or right page (or `null` where there is no paper — beside a closed
 * cover). Navigation is controlled: the parent owns `index` (the spread); a turn
 * made by hand reports the new spread through `onIndex`. Arrows and keys should
 * call the handle's `step`, which walks pages in single layout and spreads otherwise.
 */
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import gsap from "gsap";
import { cn } from "../lib/cn";

export type BookSide = "left" | "right";
export type TurnStyle = "curl" | "hinge";
export type BookLayout = "auto" | "spread" | "single";

export interface FlipBookHandle {
  /** The next (1) or previous (-1) page in single layout; the next or previous spread otherwise. */
  step: (dir: 1 | -1) => void;
}

/** A turn in progress: the leaf between spreads `a` < `b`. */
interface Flip {
  a: number;
  b: number;
  /** The page in view on `a` at p 0, and on `b` at p 1 (single layout). */
  sideA: BookSide;
  sideB: BookSide;
  /** Paper folding (curl) or a board swinging (hinge). */
  curl: boolean;
  /** Which corner a curl is lifted by. */
  grab: "top" | "bottom";
  /** A hover peek at the corner rather than a turn. */
  peek?: boolean;
  /** Turned by hand (drag, corner): its end is news to the parent. */
  manual?: boolean;
}

type Pt = [number, number];

/** Fraction of the book width a closed cover (or, in single layout, a page) is slid by. */
const HALF_SHIFT = 25;
const TURN_SECONDS = 0.82;
const DRAG_THRESHOLD = 8;
/** How far a curl's corner rises on its way over, as a fraction of the page height. */
const CURL_ARC = 0.3;
/** Single layout when a page alone would be this much larger than beside its partner. */
const SINGLE_WHEN = 0.62;

/**
 * How much a turn may cost. "full": the style asked for, every effect. "lite": stiff pages, shorter turns,
 * no moving shadows. "minimal": a quick fade between spreads.
 */
type Quality = "full" | "lite" | "minimal";
const QUALITY_KEY = "flipbook-quality-v2";
const LOWER: Record<Quality, Quality> = { full: "lite", lite: "minimal", minimal: "minimal" };
/** Shared by every book on the page: once the device has shown it struggles, all books turn lighter. */
let sessionQuality: Quality | null = null;
/**
 * Frame rates are only judged in production builds: a development build runs React in its slow checking mode,
 * so every device would look weak.
 */
const MEASURE = process.env.NODE_ENV === "production";

/** A quality pinned with `?flipbook=full|lite|minimal` in the address, for testing on a device. */
function pinnedQuality(): Quality | null {
  try {
    const value = new URLSearchParams(window.location.search).get("flipbook");
    return value === "full" || value === "lite" || value === "minimal" ? value : null;
  } catch {
    return null;
  }
}

function startingQuality(): Quality {
  const pinned = pinnedQuality();
  if (pinned) return pinned;
  if (sessionQuality) return sessionQuality;
  try {
    const stored = window.sessionStorage.getItem(QUALITY_KEY);
    if (stored === "lite" || stored === "minimal") return (sessionQuality = stored);
  } catch {
    // storage blocked: judge the device afresh
  }
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const weak = (nav.deviceMemory ?? 8) <= 2 || (nav.hardwareConcurrency ?? 8) <= 2 || nav.connection?.saveData === true;
  return (sessionQuality = weak ? "lite" : "full");
}

function rememberQuality(next: Quality) {
  sessionQuality = next;
  try {
    window.sessionStorage.setItem(QUALITY_KEY, next);
  } catch {
    // storage blocked: it lasts as long as the page
  }
}

/** Whether a turn's frames came too slowly: mostly under ~36 fps, or many long stalls. */
function stuttered(deltas: number[]): boolean {
  // The first frames carry set-up; a gap of a second or more is a hidden tab, not jank. A turn drawn in only a
  // couple of frames is the worst case of all, so few frames still count. The median ignores a stray hitch
  // (a picture decoding, a garbage collection); only a turn that is slow throughout counts.
  const frames = (deltas.length > 6 ? deltas.slice(3) : deltas).filter((d) => d < 1000);
  if (frames.length < 2) return false;
  const sorted = [...frames].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  const stalls = frames.filter((d) => d > 50).length / frames.length;
  return median > 34 || stalls > 0.4;
}

const key = (spread: number, side: BookSide) => `${spread}:${side}`;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);
const px = (v: number) => `${v.toFixed(2)}px`;

/** The part of `poly` on one side of the line through `m` with normal `n` (Sutherland–Hodgman, one edge). */
function clipHalf(poly: Pt[], m: Pt, n: Pt, positive: boolean): Pt[] {
  const sign = positive ? 1 : -1;
  const d = (p: Pt) => ((p[0] - m[0]) * n[0] + (p[1] - m[1]) * n[1]) * sign;
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const dp = d(p);
    const dq = d(q);
    if (dp >= 0) out.push(p);
    if (dp >= 0 !== dq >= 0) {
      const t = dp / (dp - dq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

const polygon = (pts: Pt[]) =>
  pts.length < 3 ? "polygon(0px 0px, 0px 0px, 0px 0px)" : `polygon(${pts.map((p) => `${px(p[0])} ${px(p[1])}`).join(", ")})`;

/** Keep a held corner where a page bound at the spine can reach. Coordinates: spine at x 0, page to the right. */
function reachable(c: Pt, w: number, h: number, grab: "top" | "bottom"): Pt {
  const near: Pt = grab === "bottom" ? [0, h] : [0, 0];
  const far: Pt = grab === "bottom" ? [0, 0] : [0, h];
  let [x, y] = c;
  let d = Math.hypot(x - near[0], y - near[1]);
  if (d > w) {
    x = near[0] + ((x - near[0]) * w) / d;
    y = near[1] + ((y - near[1]) * w) / d;
  }
  const diag = Math.hypot(w, h);
  d = Math.hypot(x - far[0], y - far[1]);
  if (d > diag) {
    x = far[0] + ((x - far[0]) * diag) / d;
    y = far[1] + ((y - far[1]) * diag) / d;
  }
  return [x, y];
}

/** Lay a shading strip along a line: starting at `at`, running in direction `dir`, `width` wide. */
function placeStrip(el: HTMLElement, at: Pt, dir: Pt, width: number, span: number) {
  const w = px(width);
  const h = px(span);
  if (el.style.width !== w) el.style.width = w;
  if (el.style.height !== h) el.style.height = h;
  el.style.transform = `translate(${px(at[0])}, ${px(at[1])}) rotate(${Math.atan2(dir[1], dir[0]).toFixed(4)}rad) translate(0px, ${px(-span / 2)})`;
}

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
  /** A turn the reader made (drag, swipe, corner, `step`) has gone to this spread. */
  onIndex: (index: number) => void;
  /** Width ÷ height of one page. */
  pageAspect: number;
  /** One page of a spread; `null` where there is no paper (beside a closed cover). */
  renderPage: (spread: number, side: BookSide) => ReactNode | null;
  /** Pages single layout passes over (the plain inside of a cover board). */
  skipInSingle?: (spread: number, side: BookSide) => boolean;
  /** Spread 0 is the front cover alone: the book opens from closed. */
  closedFront?: boolean;
  /** The last spread is the back cover alone: the book closes at the end. */
  closedBack?: boolean;
  /** Paper pages curl from the corner, or swing stiffly like card. Covers always swing. */
  turnStyle?: TurnStyle;
  /** Both pages, one page, or whichever suits the space. */
  layout?: BookLayout;
  /** Drawn over the open spread once it has settled (hidden while a page turns). */
  overlay?: ReactNode;
  /** Drag or swipe to turn. Turn it off while the pages need the pointer for something else. */
  dragEnabled?: boolean;
  /** Dog-ear corners that lift on hover and turn on a tap (spread layout). */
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
  /** Told whether one page or the spread is on show. */
  onLayout?: (single: boolean) => void;
  ref?: Ref<FlipBookHandle>;
}

export function FlipBook({
  count,
  index,
  onIndex,
  pageAspect,
  renderPage,
  skipInSingle,
  closedFront = false,
  closedBack = false,
  turnStyle = "curl",
  layout = "auto",
  overlay,
  dragEnabled = true,
  cornerHints = true,
  showThickness = true,
  tone = "light",
  inset = 12,
  className,
  label = "Book",
  onLayout,
  ref,
}: FlipBookProps) {
  const last = Math.max(0, count - 1);
  const target = Math.min(Math.max(0, index), last);
  const reduceMotion = usePrefersReducedMotion();
  const [quality, setQuality] = useState<Quality>("full");
  const qualityRef = useRef<Quality>(quality);
  qualityRef.current = quality;
  useEffect(() => setQuality(startingQuality()), []);
  // Choosing soft pages again is a request for the curl: start afresh at full quality.
  const styleSeen = useRef(turnStyle);
  useEffect(() => {
    if (styleSeen.current === turnStyle) return;
    styleSeen.current = turnStyle;
    if (turnStyle === "curl" && !pinnedQuality()) {
      recent.current = [];
      rememberQuality("full");
      setQuality("full");
    }
  }, [turnStyle]);
  /** Turns without animation: asked for by the reader, or forced by a device that cannot keep up. */
  const instant = reduceMotion || quality === "minimal";
  /** How inside pages turn right now, and if not with a curl, why — on the element, and in development the console. */
  const turnMode = reduceMotion
    ? "off:reduce-motion"
    : quality !== "full"
      ? `off:quality-${quality}`
      : turnStyle !== "curl"
        ? "off:stiff-pages"
        : "curl";
  useEffect(() => {
    if (process.env.NODE_ENV === "production" || turnMode === "curl") return;
    const why: Record<string, string> = {
      "off:reduce-motion": "the system asks for reduced motion (macOS: Accessibility › Display › Reduce motion), so pages change without animation",
      "off:quality-lite": "turns stuttered on this device, so pages turn stiffly (add ?flipbook=full to the address to override)",
      "off:quality-minimal": "turns stuttered on this device, so pages change without animation (add ?flipbook=full to override)",
      "off:stiff-pages": "stiff pages were chosen",
    };
    console.info(`[FlipBook] page curl is off: ${why[turnMode] ?? turnMode}`);
  }, [turnMode]);
  /** Whether each of the last few turns stuttered. */
  const recent = useRef<boolean[]>([]);
  const turnsJudged = useRef(0);
  /**
   * Step down when three of the last four fair turns stuttered. A turn is fair when its pages were already
   * drawn; the first turn after opening is never judged (it carries the book's own set-up).
   */
  const judge = useCallback((deltas: number[], fair: boolean) => {
    if (!MEASURE || !fair || pinnedQuality()) return;
    turnsJudged.current += 1;
    if (turnsJudged.current === 1) return;
    recent.current = [...recent.current, stuttered(deltas)].slice(-4);
    if (recent.current.filter(Boolean).length >= 3 && qualityRef.current !== "minimal") {
      const next = LOWER[qualityRef.current];
      recent.current = [];
      rememberQuality(next);
      setQuality(next);
    }
  }, []);

  const [shown, setShown] = useState(target);
  const [side, setSideState] = useState<BookSide>("right");
  const [flip, setFlipState] = useState<Flip | null>(null);
  const flipRef = useRef<Flip | null>(null);
  const setFlip = useCallback((next: Flip | null) => {
    flipRef.current = next;
    setFlipState(next);
  }, []);
  const sideRef = useRef<BookSide>(side);
  const setSide = useCallback((next: BookSide) => {
    sideRef.current = next;
    setSideState(next);
  }, []);

  const progress = useRef({ p: 0 });
  /** Where a held (or released) curl's corner is, overriding `p`'s path. */
  const corner = useRef<Pt | null>(null);
  /** A finger or mouse is turning a page. */
  const dragging = useRef(false);
  const tween = useRef<gsap.core.Tween | null>(null);
  const panTween = useRef<gsap.core.Tween | null>(null);
  /** A tween to start once the flip's pages are in place (set before `setFlip`). */
  const pending = useRef<{ to: number; duration: number; ease: string; delay: number } | null>(null);
  /** The page to land on for the next turn the parent asks for (set by `step`). */
  const pendingSide = useRef<BookSide | null>(null);
  /** Where the book is going: the last spread and page asked for. */
  const dest = useRef<{ spread: number; side: BookSide }>({ spread: target, side });
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const countRef = useRef(count);
  countRef.current = count;
  const onIndexRef = useRef(onIndex);
  onIndexRef.current = onIndex;
  const renderRef = useRef(renderPage);
  renderRef.current = renderPage;
  const skipRef = useRef(skipInSingle);
  skipRef.current = skipInSingle;

  // Elements written to every frame.
  const rootRef = useRef<HTMLDivElement>(null);
  const shifterRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLDivElement>(null);
  const shadowLeftRef = useRef<HTMLDivElement>(null);
  const shadowRightRef = useRef<HTMLDivElement>(null);
  const curlShadowRef = useRef<HTMLDivElement>(null);
  const shiftNow = useRef(0);
  const slots = useRef(new Map<string, HTMLDivElement>());
  /** Each page's effect layers, looked up once rather than every frame. */
  const parts = useRef(new WeakMap<HTMLElement, { shade: HTMLElement | null; fold: HTMLElement | null }>());
  const partsOf = (el: HTMLElement) => {
    let found = parts.current.get(el);
    if (!found) {
      found = { shade: el.querySelector<HTMLElement>("[data-shade]"), fold: el.querySelector<HTMLElement>("[data-fold]") };
      parts.current.set(el, found);
    }
    return found;
  };
  const slotRef = (k: string) => (el: HTMLDivElement | null) => {
    if (el) slots.current.set(k, el);
    else slots.current.delete(k);
  };

  // ---- Geometry: the book is two pages wide, fitted into the space it is given.
  const [box, setBox] = useState<{ w: number; h: number; single: boolean } | null>(null);
  const boxRef = useRef(box);
  boxRef.current = box;
  const single = box?.single ?? false;
  const singleRef = useRef(single);
  singleRef.current = single;
  useLayoutEffect(() => {
    const host = rootRef.current;
    if (!host) return;
    const pa = Math.max(0.05, pageAspect);
    const update = () => {
      const cw = host.clientWidth - inset * 2;
      const ch = host.clientHeight - inset * 2;
      if (cw <= 0 || ch <= 0) return;
      const pageInSpread = Math.min(cw / 2, ch * pa);
      const pageAlone = Math.min(cw, ch * pa);
      const one = layout === "single" || (layout === "auto" && pageInSpread < pageAlone * SINGLE_WHEN);
      const pw = one ? pageAlone : pageInSpread;
      const next = { w: Math.max(2, Math.floor(pw) * 2), h: Math.max(1, Math.floor(pw / pa)), single: one };
      setBox((prev) => (prev && prev.w === next.w && prev.h === next.h && prev.single === next.single ? prev : next));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  }, [pageAspect, inset, layout]);
  useEffect(() => {
    onLayout?.(single);
  }, [single, onLayout]);

  const closedAt = useCallback(
    (spread: number): "front" | "back" | null =>
      closedFront && spread === 0 ? "front" : closedBack && spread === countRef.current - 1 && spread > 0 ? "back" : null,
    [closedFront, closedBack],
  );
  /** The pages single layout shows for a spread, in reading order. */
  const pagesOf = useCallback((spread: number): BookSide[] => {
    const paper = (["left", "right"] as const).filter((s) => renderRef.current(spread, s) != null);
    const shown_ = paper.filter((s) => !skipRef.current?.(spread, s));
    return shown_.length > 0 ? shown_ : paper.length > 0 ? paper : ["right"];
  }, []);
  /** How far the book slides so the right thing is centred, in % of its width. */
  const shiftFor = useCallback(
    (spread: number, page: BookSide) => {
      if (singleRef.current) return page === "left" ? HALF_SHIFT : -HALF_SHIFT;
      const closed = closedAt(spread);
      return closed === "front" ? -HALF_SHIFT : closed === "back" ? HALF_SHIFT : 0;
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

  const setShift = (x: number) => {
    shiftNow.current = x;
    if (shifterRef.current) shifterRef.current.style.transform = `translate3d(${x.toFixed(3)}%,0,0)`;
  };

  // ---- One frame.
  const apply = useCallback(
    (p: number) => {
      const f = flipRef.current;
      const base = baseRef.current;
      const hide = (el: HTMLElement | null) => el && (el.style.opacity = "0");
      if (!f) {
        // Settled: the book where it rests, every turning effect off.
        const spread = shownRef.current;
        const [l, r] = regionOf(spread);
        setShift(shiftFor(spread, sideRef.current));
        if (base) base.style.transform = `translate3d(${l}%,0,0) scaleX(${(r - l) / 100})`;
        hide(shadowLeftRef.current);
        hide(shadowRightRef.current);
        hide(curlShadowRef.current);
        for (const el of slots.current.values()) {
          el.style.clipPath = "";
          el.style.transformOrigin = "";
          const { shade, fold } = partsOf(el);
          hide(shade);
          hide(fold);
        }
        return;
      }
      const b = boxRef.current;
      const t = smooth(p);
      const cos = Math.cos(Math.PI * p); // projection of a hinged leaf: 1 right, -1 left
      setShift(lerp(shiftFor(f.a, f.sideA), shiftFor(f.b, f.sideB), t));
      if (base) {
        // Paper beside a closed cover appears only as far as the board has swung over.
        const l = closedAt(f.a) === "front" ? 50 - 50 * Math.max(0, -cos) : 0;
        const r = closedAt(f.b) === "back" ? 50 + 50 * Math.max(0, cos) : 100;
        base.style.transform = `translate3d(${l}%,0,0) scaleX(${(r - l) / 100})`;
      }
      const front = slots.current.get(key(f.a, "right"));
      const back = slots.current.get(key(f.b, "left"));

      if (!f.curl || !b) {
        // ---- A board swinging about the spine.
        hide(curlShadowRef.current);
        const theta = -180 * p;
        const lift = Math.sin(Math.PI * p); // 0 flat, 1 upright
        const effects = qualityRef.current === "full";
        if (front) {
          front.style.transform = `rotateY(${theta.toFixed(2)}deg)`;
          front.style.visibility = p < 0.5 ? "visible" : "hidden";
          const { shade } = partsOf(front);
          if (shade) shade.style.opacity = effects ? ((1 - Math.max(0, cos)) * 0.9 + lift * 0.1).toFixed(3) : "0";
        }
        if (back) {
          back.style.transform = `rotateY(${(theta + 180).toFixed(2)}deg)`;
          back.style.visibility = p >= 0.5 ? "visible" : "hidden";
          const { shade } = partsOf(back);
          if (shade) shade.style.opacity = effects ? ((1 - Math.max(0, -cos)) * 0.9 + lift * 0.1).toFixed(3) : "0";
        }
        // The lifted leaf throws a shadow just past its edge on the page it is leaving. Only its reach and
        // strength move (transform, opacity), so it is never repainted.
        const extent = Math.min(1, Math.abs(cos) + 0.28 * lift);
        const right = shadowRightRef.current;
        const left = shadowLeftRef.current;
        if (right) {
          right.style.opacity = effects && p < 0.5 ? lift.toFixed(3) : "0";
          right.style.transform = `scaleX(${extent.toFixed(4)})`;
        }
        if (left) {
          left.style.opacity = effects && p >= 0.5 ? lift.toFixed(3) : "0";
          left.style.transform = `scaleX(${extent.toFixed(4)})`;
        }
        return;
      }

      // ---- Paper: the leaf folds along a line, its corner carried across.
      // Page coordinates: the spine at x 0, the leaf lying to the right, y down.
      hide(shadowLeftRef.current);
      hide(shadowRightRef.current);
      const w = b.w / 2;
      const h = b.h;
      const ay = f.grab === "bottom" ? h : 0;
      const home: Pt = [w, ay];
      const rise = (f.grab === "bottom" ? -1 : 1) * Math.sin(Math.PI * p) * h * CURL_ARC;
      const c = reachable(corner.current ?? [w - 2 * w * p, ay + rise], w, h, f.grab);
      const dx = home[0] - c[0];
      const dy = home[1] - c[1];
      const len = Math.hypot(dx, dy);
      const span = 3 * (w + h);
      if (len < 0.5) {
        if (front) {
          front.style.clipPath = "";
          front.style.transform = "none";
          front.style.visibility = "visible";
        }
        if (back) back.style.visibility = "hidden";
        hide(curlShadowRef.current);
        return;
      }
      // The fold is the line every point of which is as far from the corner's home as from where it is now.
      const n: Pt = [dx / len, dy / len]; // towards the corner's home: the folded-over side
      const m: Pt = [(home[0] + c[0]) / 2, (home[1] + c[1]) / 2];
      const rect: Pt[] = [
        [0, 0],
        [w, 0],
        [w, h],
        [0, h],
      ];
      const stays = clipHalf(rect, m, n, false);
      const flap = clipHalf(rect, m, n, true);
      // How far over the page is (0 lying right … 1 lying left), and how strongly to light the fold.
      const over = clamp01((w - c[0]) / (2 * w));
      const strength = Math.pow(Math.sin(Math.PI * over), 0.6) * clamp01(len / (0.12 * w));

      if (front) {
        front.style.transform = "none";
        front.style.clipPath = polygon(stays);
        front.style.visibility = stays.length >= 3 ? "visible" : "hidden";
        const { fold } = partsOf(front);
        if (fold) {
          fold.style.opacity = strength.toFixed(3);
          placeStrip(fold, m, [-n[0], -n[1]], w * 0.16, span);
        }
      }
      if (back) {
        // The back of the leaf is the next left page. Its point (u, y) sits on the leaf at (w − u, y) and is
        // folded across the line: two reflections, so a rotation — the page reads the right way round.
        const [nx, ny] = n;
        const nm = nx * m[0] + ny * m[1];
        const a = -(1 - 2 * nx * nx);
        const bb = 2 * nx * ny;
        const cc = -2 * nx * ny;
        const d = 1 - 2 * ny * ny;
        const e = (1 - 2 * nx * nx) * w + 2 * nm * nx + w; // + w: the element starts at the book's left edge
        const ff = -2 * nx * ny * w + 2 * nm * ny;
        back.style.transformOrigin = "0 0";
        back.style.transform = `matrix(${a.toFixed(5)}, ${bb.toFixed(5)}, ${cc.toFixed(5)}, ${d.toFixed(5)}, ${e.toFixed(2)}, ${ff.toFixed(2)})`;
        back.style.clipPath = polygon(flap.map(([x, y]) => [w - x, y] as Pt));
        back.style.visibility = flap.length >= 3 ? "visible" : "hidden";
        const { fold } = partsOf(back);
        if (fold) {
          fold.style.opacity = strength.toFixed(3);
          placeStrip(fold, [w - m[0], m[1]], [-nx, ny], w * 0.55, span);
        }
      }
      // The lifted paper shades the page it uncovers, darkest along the fold.
      const under = curlShadowRef.current;
      if (under) {
        under.style.opacity = strength.toFixed(3);
        placeStrip(under, m, n, w * (0.12 + 0.2 * strength), span);
      }
    },
    [regionOf, shiftFor, closedAt],
  );

  /** A turn has come to rest at p 0 (on `a`) or p 1 (on `b`). */
  const land = useCallback(
    (end: number) => {
      const f = flipRef.current;
      if (!f) return;
      const landed = end >= 1 ? f.b : f.a;
      const before = shownRef.current;
      corner.current = null;
      setSide(end >= 1 ? f.sideB : f.sideA);
      setFlip(null);
      setShown(landed);
      dest.current = { spread: landed, side: end >= 1 ? f.sideB : f.sideA };
      // A turn the parent asked for is already its index; only a hand-made one is reported.
      if (f.manual && landed !== before) onIndexRef.current(landed);
    },
    [setFlip, setSide],
  );

  /** Run `p` to `to`; on arrival the turn ends on spread `a` (p 0) or `b` (p 1). */
  const runTo = useCallback(
    (to: number, duration: number, ease: string, delay = 0, fair = true) => {
      tween.current?.kill();
      const deltas: number[] = [];
      let lastFrame = 0;
      tween.current = gsap.to(progress.current, {
        p: to,
        duration: qualityRef.current === "lite" ? duration * 0.7 : duration,
        ease,
        delay,
        onUpdate: () => {
          const now = performance.now();
          if (lastFrame) deltas.push(now - lastFrame);
          lastFrame = now;
          apply(progress.current.p);
        },
        onComplete: () => {
          tween.current = null;
          const f = flipRef.current;
          if (!f) return;
          if (f.peek && to > 0 && to < 1) return; // a peek holds until the pointer leaves
          judge(deltas, fair);
          land(to);
        },
      });
    },
    [apply, land, judge],
  );

  /** Begin a turn between `from` and `to`, with `p` placed where `from` lies. */
  const begin = useCallback(
    (
      from: number,
      to: number,
      how: "auto" | "manual" | "peek",
      fromSide: BookSide,
      toSide: BookSide,
      grab: "top" | "bottom" = "bottom",
    ) => {
      const a = Math.min(from, to);
      const b = Math.max(from, to);
      const forward = from < to;
      corner.current = null;
      progress.current.p = forward ? 0 : 1;
      setFlip({
        a,
        b,
        sideA: forward ? fromSide : toSide,
        sideB: forward ? toSide : fromSide,
        // A board does not bend: a turn that moves a cover always swings.
        curl: turnStyle === "curl" && qualityRef.current === "full" && !closedAt(a) && !closedAt(b),
        grab,
        ...(how === "peek" ? { peek: true } : how === "manual" ? { manual: true } : {}),
      });
    },
    [setFlip, closedAt, turnStyle],
  );

  // Pages placed for a new flip (or settled): draw the current frame, start what is pending.
  useLayoutEffect(() => {
    apply(progress.current.p);
    const next = pending.current;
    if (flip && next) {
      pending.current = null;
      // A turn that had to wait for a spread to be drawn says nothing fair about the device.
      runTo(next.to, next.duration, next.ease, next.delay, next.delay === 0);
    }
  }, [flip, shown, side, box, apply, runTo]);

  // In single layout the page in view must be one it shows.
  useLayoutEffect(() => {
    if (!single || flipRef.current) return;
    const pages = pagesOf(shownRef.current);
    if (!pages.includes(sideRef.current)) setSide(pages[0]!);
  }, [single, shown, pagesOf, setSide]);

  // ---- The parent asked for another spread: turn to it.
  const mounted = useRef(new Set<number>());
  useEffect(() => {
    if (flip) {
      if (flip.peek && target !== shown) {
        // A peek gives way to a turn asked for elsewhere.
        tween.current?.kill();
        tween.current = null;
        corner.current = null;
        setFlip(null);
        return;
      }
      // Asked for another spread mid-turn: finish this one quickly, the next one follows.
      const heading = tween.current ? ((tween.current.vars as { p?: number }).p === 1 ? flip.b : flip.a) : null;
      if (heading !== null && target !== heading && tween.current) tween.current.timeScale(2.6);
      return;
    }
    if (target === shown || dragging.current) return;
    panTween.current?.kill();
    panTween.current = null;
    const forward = target > shown;
    const pages = pagesOf(target);
    const toSide = pendingSide.current ?? (forward ? pages[0]! : singleRef.current ? pages[pages.length - 1]! : pages[0]!);
    pendingSide.current = null;
    dest.current = { spread: target, side: toSide };
    if (instant) {
      setSide(toSide);
      setShown(target);
      // A gentle fade for readers who asked for less motion; a device that cannot keep up just changes page.
      const el = rootRef.current;
      if (el && reduceMotion) gsap.fromTo(el, { opacity: 0.4 }, { opacity: 1, duration: 0.18, ease: "power1.out" });
      return;
    }
    const far = Math.abs(target - shown) > 1;
    const fresh = !mounted.current.has(target);
    pending.current = {
      to: forward ? 1 : 0,
      duration: far ? TURN_SECONDS * 0.85 : TURN_SECONDS,
      ease: "power2.inOut",
      // A spread that was not mounted yet gets two frames to draw before it is revealed.
      delay: fresh ? 0.05 : 0,
    };
    begin(shown, target, "auto", sideRef.current, toSide);
  }, [target, shown, flip, instant, reduceMotion, begin, setFlip, setSide, pagesOf]);

  // The parent moved on its own (dots, a jump): steps count from there.
  useEffect(() => {
    if (dest.current.spread !== target) dest.current = { spread: target, side: pagesOf(target)[0]! };
  }, [target, pagesOf]);

  // A shorter book: never rest past its end.
  useEffect(() => {
    if (shown > last && !flipRef.current) setShown(last);
  }, [shown, last]);

  useEffect(
    () => () => {
      tween.current?.kill();
      panTween.current?.kill();
    },
    [],
  );

  // ---- Sliding along a spread (single layout).
  const panTo = useCallback(
    (to: BookSide, duration = 0.5) => {
      panTween.current?.kill();
      dest.current = { spread: shownRef.current, side: to };
      const goal = { x: shiftNow.current };
      const end = to === "left" ? HALF_SHIFT : -HALF_SHIFT;
      if (instant) {
        setSide(to);
        return;
      }
      panTween.current = gsap.to(goal, {
        x: end,
        duration,
        ease: "power3.out",
        onUpdate: () => setShift(goal.x),
        onComplete: () => {
          panTween.current = null;
          setSide(to);
        },
      });
    },
    [instant, setSide],
  );

  // ---- Arrows and keys.
  useImperativeHandle(
    ref,
    () => ({
      step: (dir: 1 | -1) => {
        const at = dest.current;
        if (!singleRef.current) {
          const to = Math.min(Math.max(0, at.spread + dir), countRef.current - 1);
          if (to !== at.spread) {
            dest.current = { spread: to, side: at.side };
            onIndexRef.current(to);
          }
          return;
        }
        const pages = pagesOf(at.spread);
        const i = Math.max(0, pages.indexOf(at.side));
        const next = pages[i + dir];
        if (next && at.spread === shownRef.current && !flipRef.current) {
          panTo(next);
          return;
        }
        if (next) return; // mid-turn: the turn lands first
        const to = at.spread + dir;
        if (to < 0 || to >= countRef.current) return;
        const toPages = pagesOf(to);
        const toSide = dir > 0 ? toPages[0]! : toPages[toPages.length - 1]!;
        pendingSide.current = toSide;
        dest.current = { spread: to, side: toSide };
        onIndexRef.current(to);
      },
    }),
    [pagesOf, panTo],
  );

  // ---- Turning by hand.
  const gesture = useRef<{
    id: number;
    x: number;
    y: number;
    dir: 0 | 1 | -1;
    mode: "turn" | "pan" | "none";
    /** Curl: the corner where the hold began, and the book's spine and top on screen. */
    from?: Pt;
    spineX?: number;
    top?: number;
    panFrom?: number;
    samples: { x: number; t: number }[];
  } | null>(null);
  const suppressClick = useRef(false);

  const pageWidth = () => (box ? box.w / 2 : 300);

  const onPointerDown = (event: React.PointerEvent) => {
    if (!dragEnabled || event.button !== 0 || count < 1) return;
    const f = flipRef.current;
    if (f && !f.peek) return; // a turn is already under way
    if (panTween.current) return;
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dir: 0, mode: "none", samples: [] };
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId) return;
    const dx = event.clientX - g.x;
    const dy = event.clientY - g.y;
    const b = boxRef.current;
    if (g.dir === 0) {
      if (Math.abs(dx) < DRAG_THRESHOLD || Math.abs(dx) < Math.abs(dy) * 1.2) {
        if (Math.abs(dy) > DRAG_THRESHOLD * 2) gesture.current = null; // a scroll, not a turn
        return;
      }
      const dir = dx < 0 ? 1 : -1;
      const here = shownRef.current;
      // Single layout: the other page of this spread is a slide away, not a turn.
      if (singleRef.current) {
        const pages = pagesOf(here);
        const next = pages[Math.max(0, pages.indexOf(sideRef.current)) + dir];
        if (next) {
          g.dir = dir;
          g.mode = "pan";
          g.panFrom = shiftNow.current;
          dragging.current = true;
          (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
          return;
        }
      }
      const to = here + dir;
      if (to < 0 || to >= countRef.current || !b) {
        gesture.current = null;
        return;
      }
      g.dir = dir;
      g.mode = "turn";
      dragging.current = true;
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
      tween.current?.kill();
      tween.current = null;
      if (!instant) {
        const rect = shifterRef.current?.getBoundingClientRect();
        const spineX = (rect?.left ?? 0) + b.w / 2;
        const top = rect?.top ?? 0;
        const grab: "top" | "bottom" = g.y - top < b.h * 0.5 ? "top" : "bottom";
        const toPages = pagesOf(to);
        const toSide = dir > 0 ? toPages[0]! : singleRef.current ? toPages[toPages.length - 1]! : toPages[0]!;
        const f = flipRef.current;
        const matches = f && f.peek && f.a === Math.min(here, to) && f.b === Math.max(here, to);
        if (matches) setFlip({ ...f, peek: undefined, manual: true, grab: f.curl ? grab : f.grab });
        else begin(here, to, "manual", sideRef.current, toSide, grab);
        g.spineX = spineX;
        g.top = top;
        const w = b.w / 2;
        const ay = grab === "bottom" ? b.h : 0;
        g.from = [dir > 0 ? w : -w, ay];
        dest.current = { spread: to, side: toSide };
      }
    }
    g.samples.push({ x: event.clientX, t: event.timeStamp });
    if (g.samples.length > 6) g.samples.shift();
    if (instant) return;
    if (g.mode === "pan" && b) {
      setShift(Math.max(-HALF_SHIFT, Math.min(HALF_SHIFT, (g.panFrom ?? 0) + (dx / b.w) * 100)));
      return;
    }
    const f = flipRef.current;
    if (f?.curl && g.from && b) {
      // The held corner follows the finger.
      const c = reachable([g.from[0] + dx * 1.25, g.from[1] + dy], b.w / 2, b.h, f.grab);
      corner.current = c;
      progress.current.p = clamp01((b.w / 2 - c[0]) / b.w);
      apply(progress.current.p);
      return;
    }
    // A stiff page follows the finger: a page-and-a-half of travel turns it all the way.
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
    const moved = (g.x - event.clientX) * g.dir;

    if (g.mode === "pan") {
      const pages = pagesOf(shownRef.current);
      const next = pages[Math.max(0, pages.indexOf(sideRef.current)) + g.dir]!;
      const go = !cancelled && (velocity > 0.25 || moved > pageWidth() * 0.3);
      if (instant) {
        if (go) panTo(next);
        return;
      }
      panTo(go ? next : sideRef.current, 0.35);
      return;
    }
    if (instant) {
      if (!cancelled && (moved > 40 || velocity > 0.3)) {
        const to = shownRef.current + g.dir;
        const pages = pagesOf(to);
        pendingSide.current = g.dir > 0 ? pages[0]! : pages[pages.length - 1]!;
        onIndexRef.current(to);
      }
      return;
    }
    const travel = g.dir > 0 ? progress.current.p : 1 - progress.current.p;
    const commit = !cancelled && (velocity > 0.25 ? travel > 0.03 : velocity < -0.25 ? false : travel > 0.4);
    const end = commit ? (g.dir > 0 ? 1 : 0) : g.dir > 0 ? 0 : 1;
    if (!commit) dest.current = { spread: shownRef.current, side: sideRef.current };
    const remaining = Math.abs(end - progress.current.p);
    const speed = Math.max(0.6, Math.min(2.2, Math.abs(velocity) * 1.6));
    const duration = Math.max(0.18, (TURN_SECONDS * remaining) / speed);
    const f = flipRef.current;
    const b = boxRef.current;
    if (f?.curl && corner.current && b) {
      // Let go of the corner: it carries on to where the page lies flat.
      const w = b.w / 2;
      const held = { x: corner.current[0], y: corner.current[1] };
      const ay = f.grab === "bottom" ? b.h : 0;
      tween.current?.kill();
      const deltas: number[] = [];
      let lastFrame = 0;
      tween.current = gsap.to(held, {
        x: w - 2 * w * end,
        y: ay,
        duration,
        ease: "power2.out",
        onUpdate: () => {
          const now = performance.now();
          if (lastFrame) deltas.push(now - lastFrame);
          lastFrame = now;
          corner.current = [held.x, held.y];
          progress.current.p = clamp01((w - held.x) / (2 * w));
          apply(progress.current.p);
        },
        onComplete: () => {
          tween.current = null;
          progress.current.p = end;
          judge(deltas, true);
          land(end);
        },
      });
      return;
    }
    runTo(end, duration, "power2.out");
  };

  // ---- Corners: lift a little on hover, turn on a tap.
  const peek = (dir: 1 | -1) => {
    if (instant || flipRef.current || dragging.current || singleRef.current) return;
    const to = shownRef.current + dir;
    if (to < 0 || to >= countRef.current) return;
    const pages = pagesOf(to);
    pending.current = { to: dir > 0 ? 0.05 : 0.95, duration: 0.42, ease: "power2.out", delay: 0 };
    begin(shownRef.current, to, "peek", sideRef.current, pages[0]!);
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
      setFlip({ ...f, peek: undefined, manual: true });
      dest.current = { spread: to, side: dir > 0 ? f.sideB : f.sideA };
      runTo(dir > 0 ? 1 : 0, TURN_SECONDS * 0.9, "power2.inOut");
      return;
    }
    dest.current = { spread: to, side: sideRef.current };
    onIndexRef.current(to);
  };

  // ---- Which pages are mounted, and what each is doing.
  // The spreads beside a newly opened one are mounted once the browser is idle, so drawing them never
  // lands on the frame a turn finishes (or the first frames of the next one).
  const [near, setNear] = useState(shown);
  useEffect(() => {
    if (near === shown) return;
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(() => setNear(shown), { timeout: 400 });
      return () => w.cancelIdleCallback?.(id);
    }
    const id = window.setTimeout(() => setNear(shown), 120);
    return () => window.clearTimeout(id);
  }, [shown, near]);

  const window_ = useMemo(() => {
    const set = new Set<number>();
    for (const s of [near - 1, near, near + 1, shown]) if (s >= 0 && s <= last) set.add(s);
    if (flip) {
      set.add(flip.a);
      set.add(flip.b);
    }
    return [...set].sort((x, y) => x - y);
  }, [shown, near, flip, last]);
  useEffect(() => {
    mounted.current = new Set(window_);
  }, [window_]);

  type Role = "left" | "right" | "front" | "back" | "hidden";
  const roleOf = (spread: number, page: BookSide): Role => {
    if (flip) {
      if (spread === flip.a && page === "right") return "front";
      if (spread === flip.b && page === "left") return "back";
      if (spread === flip.a && page === "left") return "left";
      if (spread === flip.b && page === "right") return "right";
      return "hidden";
    }
    if (spread === shown) return page;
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
      data-turn={turnMode}
      className={cn("relative flex size-full items-center justify-center select-none", className)}
      style={{ touchAction: dragEnabled ? "pan-y pinch-zoom" : undefined, overflowX: single ? "clip" : undefined }}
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
        <div
          ref={shifterRef}
          data-quality={quality}
          className={cn("relative shrink-0", (flip || single) && "will-change-transform")}
          style={{ width: box.w, height: box.h }}
        >
          <div
            className="absolute inset-0"
            style={{ perspective: `${Math.round(box.w * 2.4)}px`, perspectiveOrigin: "50% 45%" }}
          >
            {/* The book's footprint: its shadow on the table. */}
            <div
              ref={baseRef}
              aria-hidden
              className={cn("absolute inset-0 origin-left rounded-[3px]", flip && !flip.curl && "will-change-transform")}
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
              (["left", "right"] as const).map((page) => {
                const content = renderPage(spread, page);
                if (content === null || content === undefined) return null;
                const role = roleOf(spread, page);
                const turning = role === "front" || role === "back";
                const onLeft = page === "left";
                const cover = closedAt(spread) !== null;
                return (
                  <div
                    key={key(spread, page)}
                    ref={slotRef(key(spread, page))}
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
                    {/* Light on a swinging board: darker as it stands up from the page. */}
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
                    {/* Light along a curl's fold (placed each frame). */}
                    <div
                      data-fold
                      aria-hidden
                      className="pointer-events-none absolute top-0 left-0 origin-top-left"
                      style={{
                        opacity: 0,
                        background:
                          role === "back"
                            ? "linear-gradient(to right, rgba(15,14,30,0.22) 0%, rgba(255,255,255,0.30) 9%, rgba(255,255,255,0.10) 30%, rgba(255,255,255,0) 100%)"
                            : "linear-gradient(to right, rgba(15,14,30,0.30), rgba(15,14,30,0.10) 35%, rgba(15,14,30,0) 100%)",
                      }}
                    />
                  </div>
                );
              }),
            )}

            {/* Shadows thrown by a swinging board onto the page below it. */}
            <div
              ref={shadowRightRef}
              aria-hidden
              className={cn("pointer-events-none absolute inset-y-0 left-1/2 w-1/2 origin-left", flip && "will-change-[transform,opacity]")}
              style={{
                zIndex: 2,
                opacity: 0,
                background: "linear-gradient(to right, rgba(15,14,30,0.06) 0%, rgba(15,14,30,0.30) 78%, rgba(15,14,30,0) 100%)",
              }}
            />
            <div
              ref={shadowLeftRef}
              aria-hidden
              className={cn("pointer-events-none absolute inset-y-0 left-0 w-1/2 origin-right", flip && "will-change-[transform,opacity]")}
              style={{
                zIndex: 2,
                opacity: 0,
                background: "linear-gradient(to left, rgba(15,14,30,0.06) 0%, rgba(15,14,30,0.30) 78%, rgba(15,14,30,0) 100%)",
              }}
            />
            {/* The shadow of curling paper on the page it uncovers. */}
            <div aria-hidden className="pointer-events-none absolute inset-y-0 left-1/2 w-1/2 overflow-hidden" style={{ zIndex: 2 }}>
              <div
                ref={curlShadowRef}
                className={cn("absolute top-0 left-0 origin-top-left", flip?.curl && "will-change-transform")}
                style={{
                  opacity: 0,
                  background: "linear-gradient(to right, rgba(15,14,30,0.42), rgba(15,14,30,0.16) 30%, rgba(15,14,30,0) 100%)",
                }}
              />
            </div>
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

          {cornerHints && !instant && !single && (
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
function PageEdges({ side, px: width }: { side: BookSide; px: number }) {
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute top-[3px] bottom-[1px] transition-[width] duration-500 ease-out",
        side === "left" ? "right-full rounded-l-[3px]" : "left-full rounded-r-[3px]",
      )}
      style={{
        width,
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
