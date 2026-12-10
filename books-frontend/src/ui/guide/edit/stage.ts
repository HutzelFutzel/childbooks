/**
 * The edit choreography, on the page: how a change the reader asked for in the
 * chat is played where it landed. One sequence for every kind (docs/MOTION.md):
 *
 *   sweep   a violet band passes over the part: the guide is working here.
 *   change  the motion of the event's kind, from a picture of the book as it
 *           was (the "ghost") to the book as it is now.
 *   settle  a coral ring holds on the part, then fades (violet for a rewind).
 *
 * The pages are drawn on canvases, so there is no element per word or bubble
 * to move. Before a write, `capture` copies the canvases that are in view;
 * after it, pieces of that copy are laid over the new page and moved, faded,
 * struck or opened to show the change, using the places the change log says
 * each element had before and has now. Everything else (cards, fields, the
 * cast) is found by its `data-edit="<unit>:<part>"` hook.
 *
 * Only transform, opacity, clip-path and a mask move. Nothing bounces; nothing
 * stays once the ring has faded. With reduced motion the change is a short
 * crossfade and a still ring.
 */
import type { NormRect } from "../../../core/design";
import type { EditBox, EditEvent } from "../../../core/guide/edit/events";
import type { EditPart } from "../../../core/guide/agent/motion";
import { COVER_FRONT_ID } from "../../../core/types";
import { Flip, gsap } from "../../lib/gsap";
import {
  DURATION,
  EDIT_TONE,
  GSAP_EASE,
  GSAP_EASE_EXIT,
  GSAP_EASE_STEADY,
  GSAP_EASE_TRAVEL,
  STAGGER,
} from "../motion";

/** A rectangle in the coordinates of the book pane (the stage's root). */
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PageShot {
  unit: string;
  rect: Box;
  layers: { canvas: HTMLCanvasElement; rect: Box }[];
}

/** The book as it looked just before a write. */
export interface Snapshot {
  pages: PageShot[];
  flip: Flip.FlipState | null;
}

/** At most this many rings at once; more become one ring around all of them. */
const RING_BUDGET = 8;
/** Pieces of the old page moved at once; more and the page simply crossfades. */
const PIECE_BUDGET = 12;

export const PAGE_PARTS: ReadonlySet<EditPart> = new Set(["pageText", "pageWords", "paper", "art", "elements"]);
const COVER_PARTS: ReadonlySet<EditPart> = new Set(["title", "subtitle", "author", "coverWords"]);

/** Other hooks that can stand for a part when the part's own is not on screen. */
const STAND_INS: Partial<Record<EditPart, EditPart[]>> = {
  title: ["coverWords"],
  subtitle: ["coverWords"],
  author: ["coverWords"],
  portrait: ["person"],
  person: ["cast"],
  cast: ["person"],
};

// --- geometry ---------------------------------------------------------------

function boxOf(rect: DOMRect, root: DOMRect): Box {
  return { x: rect.left - root.left, y: rect.top - root.top, w: rect.width, h: rect.height };
}

function within(rect: DOMRect, outer: DOMRect): boolean {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  return cx >= outer.left && cx <= outer.right && cy >= outer.top && cy <= outer.bottom;
}

function onScreen(el: Element, root: DOMRect): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 2 && r.height > 2 && r.right > root.left && r.left < root.right && r.bottom > root.top && r.top < root.bottom;
}

function union(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const r = Math.max(...boxes.map((b) => b.x + b.w));
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  return { x, y, w: r - x, h: bottom - y };
}

function inPage(page: Box, rect: NormRect): Box {
  return { x: page.x + rect.x * page.w, y: page.y + rect.y * page.h, w: rect.w * page.w, h: rect.h * page.h };
}

function near(a: Box, b: Box): boolean {
  return Math.abs(a.x - b.x) < 3 && Math.abs(a.y - b.y) < 3 && Math.abs(a.w - b.w) < 3 && Math.abs(a.h - b.h) < 3;
}

// --- finding the parts --------------------------------------------------------

/** The pages in view, by unit id: the per-page buttons over the open spread carry `data-edit-page`. */
function pagesInView(root: HTMLElement): Map<string, HTMLElement> {
  const frame = root.getBoundingClientRect();
  const out = new Map<string, HTMLElement>();
  for (const el of root.querySelectorAll<HTMLElement>("[data-edit-page]")) {
    const unit = el.dataset.editPage;
    if (unit && onScreen(el, frame)) out.set(unit, el);
  }
  return out;
}

/**
 * The canvases that draw a page: those centered inside its button, from the last drawing
 * surface in the document (the one on top: a flip book keeps the next page beneath).
 */
function canvasesOf(root: HTMLElement, pageEl: HTMLElement): HTMLCanvasElement[] {
  const area = pageEl.getBoundingClientRect();
  const shown = [...root.querySelectorAll("canvas")].filter((c) => {
    const r = c.getBoundingClientRect();
    return r.width > 2 && r.height > 2 && c.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) !== false;
  });
  const centered = shown.filter((c) => within(c.getBoundingClientRect(), area));
  // None of its own: one canvas the page is part of (the editor draws two facing pages on one).
  const all =
    centered.length > 0
      ? centered
      : shown.filter((c) => {
          const r = c.getBoundingClientRect();
          return within(area, r) && r.width >= area.width - 2 && r.height >= area.height - 2;
        });
  const top = all[all.length - 1];
  if (!top) return [];
  const surface = top.parentElement;
  return all.filter((c) => c.parentElement === surface);
}

/**
 * The page's place: its canvases, or the page's own share of a canvas that draws more than it
 * (two facing pages on one canvas in the editor).
 */
function pageArea(drawn: Box, page: Box): Box {
  if (drawn.w <= page.w * 1.25 && drawn.h <= page.h * 1.25) return drawn;
  const x = Math.max(drawn.x, page.x);
  const y = Math.max(drawn.y, page.y);
  const r = Math.min(drawn.x + drawn.w, page.x + page.w);
  const b = Math.min(drawn.y + drawn.h, page.y + page.h);
  return r > x && b > y ? { x, y, w: r - x, h: b - y } : page;
}

function pageBox(root: HTMLElement, pageEl: HTMLElement): Box {
  const frame = root.getBoundingClientRect();
  const layers = canvasesOf(root, pageEl);
  const own = boxOf(pageEl.getBoundingClientRect(), frame);
  return layers.length > 0 ? pageArea(union(layers.map((c) => boxOf(c.getBoundingClientRect(), frame))), own) : own;
}

type Target =
  | { kind: "page"; unit: string; page: Box; boxes: EditBox[] }
  | { kind: "dom"; el: HTMLElement; box: Box };

function hooks(root: HTMLElement, unit: string, part: EditPart): HTMLElement[] {
  const frame = root.getBoundingClientRect();
  const safe = CSS.escape(`${unit}:${part}`);
  return [...root.querySelectorAll<HTMLElement>(`[data-edit="${safe}"]`)].filter((el) => onScreen(el, frame));
}

/** Where an event can be shown right now. Empty when its part is not on screen. */
export function targetsOf(root: HTMLElement, event: EditEvent): Target[] {
  const part = event.part;
  if (!part) return [];
  const frame = root.getBoundingClientRect();
  const pages = pagesInView(root);
  const pageTarget = (unit: string): Target | null => {
    const el = pages.get(unit);
    if (!el) return null;
    return { kind: "page", unit, page: pageBox(root, el), boxes: (event.boxes ?? []).filter((b) => b.unit === unit) };
  };

  if (PAGE_PARTS.has(part)) {
    // A whole-book change (no units) is shown on the pages in view.
    const units = event.units.length > 0 ? event.units : [...pages.keys()];
    return units.map(pageTarget).filter((t): t is Target => t !== null);
  }

  const units = event.units.length > 0 ? event.units : ["*"];
  for (const name of [part, ...(STAND_INS[part] ?? [])]) {
    const found = units.flatMap((unit) => [...hooks(root, unit, name), ...(unit === "*" ? [] : hooks(root, "*", name))]);
    const unique = [...new Set(found)];
    if (unique.length > 0) return unique.map((el) => ({ kind: "dom", el, box: boxOf(el.getBoundingClientRect(), frame) }));
  }
  // The cover's words are also on the front cover, when the book shows it.
  if (COVER_PARTS.has(part)) {
    const cover = pageTarget(COVER_FRONT_ID);
    if (cover) return [cover];
  }
  // A page added or moved: the page itself, if it is open.
  if (part === "pages") return event.units.map(pageTarget).filter((t): t is Target => t !== null);
  return [];
}

// --- the picture before ---------------------------------------------------------

function copyOf(canvas: HTMLCanvasElement): HTMLCanvasElement | null {
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  const ctx = copy.getContext("2d");
  if (!ctx || canvas.width === 0 || canvas.height === 0) return null;
  ctx.drawImage(canvas, 0, 0);
  return copy;
}

/** Keep the pages in view and the place of every hooked part, as they are now. */
export function capture(root: HTMLElement): Snapshot {
  const frame = root.getBoundingClientRect();
  const pages: PageShot[] = [];
  for (const [unit, el] of pagesInView(root)) {
    const layers = canvasesOf(root, el)
      .map((canvas) => ({ canvas: copyOf(canvas), rect: boxOf(canvas.getBoundingClientRect(), frame) }))
      .filter((l): l is { canvas: HTMLCanvasElement; rect: Box } => l.canvas !== null);
    if (layers.length > 0) pages.push({ unit, rect: pageArea(union(layers.map((l) => l.rect)), boxOf(el.getBoundingClientRect(), frame)), layers });
  }
  const hooked = [...root.querySelectorAll<HTMLElement>("[data-edit]")].filter((el) => onScreen(el, frame));
  return { pages, flip: hooked.length > 0 ? Flip.getState(hooked) : null };
}

// --- the pieces laid over the page --------------------------------------------------

function div(layer: HTMLElement, box: Box, style: Partial<CSSStyleDeclaration> = {}): HTMLDivElement {
  const el = document.createElement("div");
  Object.assign(el.style, {
    position: "absolute",
    left: `${box.x}px`,
    top: `${box.y}px`,
    width: `${box.w}px`,
    height: `${box.h}px`,
    pointerEvents: "none",
    ...style,
  });
  layer.appendChild(el);
  return el;
}

/** A piece of the old page, cut out at `area` (or the whole page). */
function ghost(layer: HTMLElement, shot: PageShot, area: Box = shot.rect): HTMLDivElement {
  const piece = div(layer, area, { overflow: "hidden", willChange: "transform, opacity" });
  for (const { canvas, rect } of shot.layers) {
    const copy = canvas.cloneNode(false) as HTMLCanvasElement;
    copy.getContext("2d")?.drawImage(canvas, 0, 0);
    Object.assign(copy.style, {
      position: "absolute",
      left: `${rect.x - area.x}px`,
      top: `${rect.y - area.y}px`,
      width: `${rect.w}px`,
      height: `${rect.h}px`,
    });
    piece.appendChild(copy);
  }
  return piece;
}

function alpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

const RADIUS = "10px";
const PAD = 4;

function padded(box: Box): Box {
  return { x: box.x - PAD, y: box.y - PAD, w: box.w + PAD * 2, h: box.h + PAD * 2 };
}

/** The violet band that passes over a part while the guide works on it. */
function sweep(tl: gsap.core.Timeline, layer: HTMLElement, box: Box, at: number): void {
  const frame = div(layer, padded(box), { overflow: "hidden", borderRadius: RADIUS });
  const width = Math.max(48, box.w * 0.55);
  const band = div(frame, { x: -width, y: 0, w: width, h: box.h + PAD * 2 }, {
    background: `linear-gradient(90deg, transparent, ${alpha(EDIT_TONE.working, 0.2)}, transparent)`,
  });
  tl.to(band, { x: box.w + width + PAD * 2, duration: DURATION.slow, ease: GSAP_EASE_STEADY }, at);
  tl.call(() => frame.remove(), undefined, at + DURATION.slow);
}

/** The ring that holds on a part once its change has landed. */
function ring(tl: gsap.core.Timeline, layer: HTMLElement, box: Box, tone: string, at: number, reduced: boolean): void {
  const el = div(layer, padded(box), {
    borderRadius: RADIUS,
    boxShadow: `0 0 0 2px ${tone}`,
    background: alpha(tone, 0.07),
    opacity: "0",
  });
  if (reduced) {
    tl.set(el, { opacity: 1 }, at);
    tl.to(el, { opacity: 0, duration: DURATION.fast, ease: GSAP_EASE }, at + DURATION.settle + 0.6);
    return;
  }
  tl.fromTo(el, { opacity: 0, scale: 1.02 }, { opacity: 1, scale: 1, duration: DURATION.base, ease: GSAP_EASE }, at);
  tl.to(el, { opacity: 0, duration: DURATION.base, ease: GSAP_EASE_EXIT }, at + DURATION.base + DURATION.settle);
}

/** A soft violet wash where words were written, fading as they settle. */
function wash(tl: gsap.core.Timeline, layer: HTMLElement, box: Box, at: number): void {
  const el = div(layer, padded(box), { borderRadius: RADIUS, background: alpha(EDIT_TONE.working, 0.14) });
  tl.fromTo(el, { opacity: 1 }, { opacity: 0, duration: DURATION.slow, ease: GSAP_EASE }, at);
}

// --- the change, per kind --------------------------------------------------------------

/** Moves an old piece onto the new place while it fades: the value or place easing across. */
function morph(tl: gsap.core.Timeline, piece: HTMLElement, from: Box, to: Box, at: number, travel: boolean): void {
  tl.to(
    piece,
    {
      x: to.x - from.x,
      y: to.y - from.y,
      scaleX: to.w / Math.max(1, from.w),
      scaleY: to.h / Math.max(1, from.h),
      transformOrigin: "0 0",
      opacity: 0,
      duration: travel ? DURATION.slow : DURATION.base,
      ease: travel ? GSAP_EASE_TRAVEL : GSAP_EASE,
    },
    at,
  );
}

function crossfade(tl: gsap.core.Timeline, layer: HTMLElement, shot: PageShot, at: number, reduced: boolean): void {
  const piece = ghost(layer, shot);
  tl.to(piece, { opacity: 0, duration: reduced ? DURATION.fast : DURATION.base, ease: GSAP_EASE }, at);
}

/** The change on one page, from the old picture of it. Returns when it is done, relative to `at`. */
function changePage(
  tl: gsap.core.Timeline,
  layer: HTMLElement,
  event: EditEvent,
  page: Box,
  boxes: readonly EditBox[],
  shot: PageShot,
  at: number,
): number {
  const old = (rect: NormRect) => inPage(shot.rect, rect);
  const now = (rect: NormRect) => inPage(page, rect);
  const kind = event.kind;
  if (boxes.length > PIECE_BUDGET || (boxes.length === 0 && kind !== "surface")) {
    if (kind === "picture") return 0; // The picture's frame plays its own painting (ArtSlot).
    crossfade(tl, layer, shot, at, false);
    return DURATION.base;
  }

  if (kind === "surface") {
    // The new paper floods out from the words: a hole in the old page grows from their middle.
    const words = boxes.find((b) => b.to)?.to;
    const piece = ghost(layer, shot);
    const center = words ? now(words) : page;
    const cx = center.x + center.w / 2 - shot.rect.x;
    const cy = center.y + center.h / 2 - shot.rect.y;
    const reach = Math.hypot(Math.max(cx, shot.rect.w - cx), Math.max(cy, shot.rect.h - cy)) + 32;
    const mask = `radial-gradient(circle at ${cx}px ${cy}px, transparent var(--edit-r), #000 calc(var(--edit-r) + 32px))`;
    piece.style.setProperty("--edit-r", "0px");
    piece.style.maskImage = mask;
    piece.style.webkitMaskImage = mask;
    tl.to(piece, { "--edit-r": `${reach}px`, duration: DURATION.slow, ease: GSAP_EASE }, at);
    return DURATION.slow;
  }

  let end = 0;
  boxes.forEach((box, i) => {
    const t = at + i * STAGGER.tight;
    if (box.from && box.to && kind !== "words") {
      // A value or a place changed: the old element eases onto the new one.
      const from = old(box.from);
      morph(tl, ghost(layer, shot, from), from, now(box.to), t, kind === "reflow" || kind === "rewind");
      end = Math.max(end, i * STAGGER.tight + (kind === "reflow" || kind === "rewind" ? DURATION.slow : DURATION.base));
    } else if (box.from && box.to) {
      // Words rewritten: the old ones are struck through and lift away, the new ones are washed in.
      const from = old(box.from);
      const piece = ghost(layer, shot, from);
      const strike = div(piece, { x: from.w * 0.04, y: from.h / 2 - 1, w: from.w * 0.92, h: 2 }, { background: EDIT_TONE.landed });
      tl.fromTo(strike, { scaleX: 0, transformOrigin: "0 50%" }, { scaleX: 1, duration: DURATION.base, ease: GSAP_EASE_STEADY }, t);
      tl.to(piece, { y: -8, opacity: 0, duration: DURATION.base, ease: GSAP_EASE_EXIT }, t + DURATION.base);
      wash(tl, layer, now(box.to), t + DURATION.base);
      end = Math.max(end, i * STAGGER.tight + DURATION.base * 2);
    } else if (box.to) {
      // Added: the old page covers the spot and opens from its middle, so the new element grows in.
      const cover = ghost(layer, shot, now(box.to));
      tl.fromTo(
        cover,
        { clipPath: "inset(0% 0% 0% 0%)" },
        { clipPath: "inset(50% 50% 50% 50%)", duration: DURATION.base, ease: GSAP_EASE },
        t,
      );
      end = Math.max(end, i * STAGGER.tight + DURATION.base);
    } else if (box.from) {
      // Removed: it lifts off and fades.
      const piece = ghost(layer, shot, old(box.from));
      tl.to(piece, { y: -6, scale: 0.96, opacity: 0, duration: DURATION.base, ease: GSAP_EASE_EXIT }, t);
      end = Math.max(end, i * STAGGER.tight + DURATION.base);
    }
  });
  return end;
}

/** Where the ring goes on a page: around what changed, or the whole page. */
function landedOn(page: Box, boxes: readonly EditBox[]): Box[] {
  const places = boxes.map((b) => b.to ?? b.from).filter((r): r is NormRect => Boolean(r));
  if (places.length === 0) return [page];
  return places.map((r) => inPage(page, r));
}

// --- the whole play ----------------------------------------------------------------------

export interface PlayOptions {
  snapshot: Snapshot | null;
  direction: "forward" | "rewind";
  reduced: boolean;
  settleOnly?: boolean;
}

/**
 * Play a turn's events on what is in view. Returns the timeline (so a new play or the reader
 * can finish it at once), or null when none of it is on screen.
 */
export function playEdits(
  root: HTMLElement,
  layer: HTMLElement,
  events: readonly EditEvent[],
  options: PlayOptions,
): gsap.core.Timeline | null {
  const { snapshot, reduced, settleOnly } = options;
  const resolved = events.map((event) => ({ event, targets: targetsOf(root, event) })).filter((e) => e.targets.length > 0);
  if (resolved.length === 0) return null;

  layer.replaceChildren();
  const tl = gsap.timeline({ onComplete: () => layer.replaceChildren(), onInterrupt: () => layer.replaceChildren() });
  const rings: { box: Box; tone: string; at: number }[] = [];
  let flipped = false;

  resolved.forEach(({ event, targets }, index) => {
    const tone = options.direction === "rewind" || event.kind === "rewind" ? EDIT_TONE.working : EDIT_TONE.landed;
    const start = reduced || settleOnly ? 0 : index * STAGGER.base;
    for (const target of targets) {
      // The sweep passes over what changes: the elements, or the whole page for its paper or picture.
      const area =
        target.kind === "dom"
          ? target.box
          : event.part === "paper" || event.part === "art" || target.boxes.length === 0
            ? target.page
            : union(landedOn(target.page, target.boxes));
      if (settleOnly) {
        for (const box of target.kind === "page" ? landedOn(target.page, target.boxes) : [target.box]) rings.push({ box, tone, at: 0 });
        continue;
      }
      if (!reduced) sweep(tl, layer, area, start);
      const changeAt = reduced ? 0 : start + DURATION.fast;
      let took = 0;
      if (target.kind === "page") {
        const shot = snapshot?.pages.find((p) => p.unit === target.unit);
        if (shot && near(shot.rect, target.page)) {
          if (reduced) {
            if (event.kind !== "picture") crossfade(tl, layer, shot, 0, true);
          } else {
            took = changePage(tl, layer, event, target.page, target.boxes, shot, changeAt);
          }
        }
        for (const box of landedOn(target.page, target.boxes)) rings.push({ box, tone, at: changeAt + took });
      } else {
        if (!reduced && (event.kind === "words" || event.kind === "fact")) {
          wash(tl, layer, target.box, changeAt);
          took = DURATION.base;
        }
        if (!reduced && !flipped && snapshot?.flip && (event.kind === "structure" || event.kind === "rewind")) {
          // A collection changed: everything hooked moves from where it was to where it is.
          flipped = true;
          const now = [...root.querySelectorAll<HTMLElement>("[data-edit]")];
          tl.add(
            Flip.from(snapshot.flip, {
              targets: now,
              duration: DURATION.slow,
              ease: GSAP_EASE_TRAVEL,
              absolute: false,
              onEnter: (els) =>
                gsap.fromTo(els, { opacity: 0, scale: 0.96 }, { opacity: 1, scale: 1, duration: DURATION.base, ease: GSAP_EASE }),
            }),
            0,
          );
          took = DURATION.slow;
        }
        rings.push({ box: target.box, tone, at: changeAt + took });
      }
    }
  });

  // The budget: a change that lands in many places gets one ring around all of them.
  const shown =
    rings.length > RING_BUDGET
      ? [{ box: union(rings.map((r) => r.box)), tone: rings[0]!.tone, at: Math.max(...rings.map((r) => r.at)) }]
      : rings;
  for (const r of shown) ring(tl, layer, r.box, r.tone, reduced ? 0 : r.at, reduced);
  return tl;
}

/** A still outline on a part while its receipt in the chat is hovered. Returns the boxes, in page coordinates. */
export function outline(root: HTMLElement, layer: HTMLElement, event: EditEvent): DOMRect[] {
  const frame = root.getBoundingClientRect();
  const boxes = targetsOf(root, event).flatMap((t) => (t.kind === "page" ? landedOn(t.page, t.boxes) : [t.box]));
  const shown = boxes.length > RING_BUDGET ? [union(boxes)] : boxes;
  const out: DOMRect[] = [];
  for (const box of shown) {
    const el = div(layer, padded(box), { borderRadius: RADIUS, boxShadow: `0 0 0 2px ${EDIT_TONE.landed}`, opacity: "0" });
    el.dataset.editOutline = "";
    gsap.to(el, { opacity: 1, duration: DURATION.fast, ease: GSAP_EASE });
    out.push(new DOMRect(box.x + frame.left - PAD, box.y + frame.top - PAD, box.w + PAD * 2, box.h + PAD * 2));
  }
  return out;
}

/**
 * Cover the pages in view with the picture of them from just before a write, the moment the book
 * changes, so the reader never sees the new page before its change is played from the old one.
 * `playEdits` lays its own pieces in the same task as the cover is cleared, so nothing flashes.
 * Returns whether anything was covered.
 */
export function cover(root: HTMLElement, layer: HTMLElement, snapshot: Snapshot): boolean {
  const pages = pagesInView(root);
  layer.replaceChildren();
  for (const shot of snapshot.pages) {
    const el = pages.get(shot.unit);
    if (el && near(shot.rect, pageBox(root, el))) ghost(layer, shot);
  }
  return layer.childElementCount > 0;
}
