"use client";

import { Flip } from "gsap/Flip";
import { gsap, prefersReducedMotion } from "../lib/gsap";

/**
 * GSAP choreography for the studio library. GSAP only moves the outer
 * wrappers (`[data-lib-*]`); each book's hover is framer-motion inside
 * BookCover, so the two never fight over one transform.
 *
 * Every function is a no-op (or resolves at once) under reduced motion.
 */

if (typeof window !== "undefined") gsap.registerPlugin(Flip);

const INTRO_KEY = "studio-library-intro";

/** The full page-load sequence plays once per browser session; later visits only fade in. */
export function introAlreadyPlayed(): boolean {
  try {
    return sessionStorage.getItem(INTRO_KEY) === "1";
  } catch {
    return true;
  }
}

function markIntroPlayed() {
  try {
    sessionStorage.setItem(INTRO_KEY, "1");
  } catch {
    /* private mode: replaying it is harmless */
  }
}

const q = (root: Element, sel: string) => Array.from(root.querySelectorAll<HTMLElement>(sel));

/**
 * Builds the page-load timeline, paused, with everything already in its
 * start state (so nothing flashes while covers load). Call `.play()` once
 * the covers are ready.
 *
 * 1. Heading rises out of its mask, subtitle follows.
 * 2. Each board grows out from its centre, shelf by shelf.
 * 3. Books are set down onto it left to right, tipping upright as they land.
 * 4. The "+" draws itself; one sweep of light runs over each cover.
 * 5. Labels, then the page controls.
 */
export function buildIntro(root: HTMLElement, full: boolean): gsap.core.Timeline | null {
  if (prefersReducedMotion()) return null;
  const tl = gsap.timeline({ paused: true, onComplete: markIntroPlayed });

  if (!full) {
    tl.from(q(root, "[data-lib-head]"), { opacity: 0, y: 8, duration: 0.35, ease: "power2.out", stagger: 0.05 }, 0)
      .from(q(root, "[data-lib-book]"), { opacity: 0, y: 10, duration: 0.4, ease: "power2.out", stagger: 0.03 }, 0.05)
      .from(q(root, "[data-lib-label], [data-lib-tail]"), { opacity: 0, duration: 0.35, stagger: 0.02 }, 0.15);
    return tl;
  }

  const headMask = q(root, "[data-lib-head-mask]");
  const heads = q(root, "[data-lib-head]");
  if (headMask.length) tl.from(headMask, { yPercent: 115, duration: 1, ease: "power4.out" }, 0);
  tl.from(heads, { opacity: 0, y: 14, duration: 0.8, ease: "power3.out", stagger: 0.08 }, 0.15);

  const underline = q(root, "[data-lib-underline]");
  underline.forEach((path) => gsap.set(path, { strokeDasharray: 1, strokeDashoffset: 1 }));

  q(root, "[data-lib-shelf]").forEach((shelf, i) => {
    // Shelves below the fold barely wait: the visible ones set the pace.
    const t0 = 0.25 + Math.min(i, 2) * 0.14;
    const board = q(shelf, "[data-lib-board]");
    const books = q(shelf, "[data-lib-book]");
    const labels = q(shelf, "[data-lib-label]");
    const glints = q(shelf, "[data-foil-glint]");
    const strokes = q(shelf, "[data-plus-stroke]");

    tl.from(board, { scaleX: 0.55, opacity: 0, duration: 1, ease: "power3.out", transformOrigin: "50% 50%" }, t0);
    tl.from(
      books,
      {
        y: -56,
        opacity: 0,
        // Each book comes down slightly tipped and rights itself on the board, pivoting on its base.
        rotation: (j: number) => (j % 2 === 0 ? -3.5 : 2.5),
        transformOrigin: "50% 100%",
        duration: 0.7,
        ease: "power3.out",
        stagger: 0.08,
      },
      t0 + 0.25,
    );
    if (strokes.length) {
      gsap.set(strokes, { strokeDasharray: 1, strokeDashoffset: 1 });
      tl.to(strokes, { strokeDashoffset: 0, duration: 0.5, ease: "power2.inOut", stagger: 0.12 }, t0 + 0.6);
    }
    if (glints.length) {
      tl.fromTo(
        glints,
        { x: "-120%", skewX: -18, opacity: 0 },
        {
          keyframes: [
            { opacity: 1, duration: 0.15 },
            { x: "260%", duration: 1.05, ease: "power2.inOut" },
            { opacity: 0, duration: 0.2 },
          ],
          stagger: 0.12,
        },
        t0 + 0.8,
      );
    }
    tl.from(labels, { y: 12, opacity: 0, duration: 0.55, ease: "power3.out", stagger: 0.08 }, t0 + 0.5);
  });

  if (underline.length) tl.to(underline, { strokeDashoffset: 0, duration: 0.8, ease: "power2.inOut" }, 0.9);
  tl.from(q(root, "[data-lib-tail]"), { opacity: 0, y: 10, duration: 0.5, ease: "power3.out", stagger: 0.08 }, 1.0);
  return tl;
}

/** Books and labels slide away in the direction of travel (dir = +1 for the next page). */
export function leavePage(root: HTMLElement, dir: 1 | -1): Promise<void> {
  if (prefersReducedMotion()) return Promise.resolve();
  const targets = q(root, "[data-lib-shelf] [data-lib-book], [data-lib-shelf] [data-lib-label]");
  return new Promise((resolve) => {
    gsap.to(targets, {
      x: -dir * 48,
      opacity: 0,
      duration: 0.3,
      ease: "power2.in",
      stagger: 0.02,
      onComplete: () => resolve(),
    });
  });
}

/** The new page's books slide in from the side they come from. */
export function enterPage(root: HTMLElement, dir: 1 | -1) {
  if (prefersReducedMotion()) return;
  const books = q(root, "[data-lib-shelf] [data-lib-book]");
  const labels = q(root, "[data-lib-shelf] [data-lib-label]");
  gsap.fromTo(books, { x: dir * 56, opacity: 0 }, { x: 0, opacity: 1, duration: 0.6, ease: "power3.out", stagger: 0.045 });
  gsap.fromTo(labels, { x: dir * 32, opacity: 0 }, { x: 0, opacity: 1, duration: 0.55, ease: "power3.out", stagger: 0.045, delay: 0.08 });
  const boards = q(root, "[data-lib-board]");
  gsap.fromTo(boards, { opacity: 0.6 }, { opacity: 1, duration: 0.4 });
}

/**
 * The chosen book comes off the shelf and its front board swings open on the
 * hinge, showing the pages; the rest of the shelf steps back. Resolves when
 * it is open enough to hand over to the studio.
 */
export function openBook(root: HTMLElement | null, book: HTMLElement | null): Promise<void> {
  if (!book || prefersReducedMotion()) return Promise.resolve();
  const cover = book.querySelector<HTMLElement>("[data-lib-cover]");
  const pages = book.querySelector<HTMLElement>("[data-lib-pages]");
  const others = root ? q(root, "[data-lib-book], [data-lib-label]").filter((el) => el !== book) : [];
  return new Promise((resolve) => {
    const tl = gsap.timeline({ onComplete: () => resolve() });
    tl.to(book, { y: -14, scale: 1.04, duration: 0.35, ease: "power2.out", zIndex: 30 }, 0)
      .to(others, { opacity: 0.35, duration: 0.35, ease: "power1.out" }, 0);
    if (pages) tl.set(pages, { opacity: 1 }, 0.08);
    if (cover) {
      tl.to(
        cover,
        {
          rotationY: -105,
          transformPerspective: 2600,
          transformOrigin: "0% 50%",
          // Past edge-on the board's back would show the art mirrored; let it vanish instead.
          backfaceVisibility: "hidden",
          duration: 0.6,
          ease: "power2.inOut",
        },
        0.1,
      );
    }
    // Hand over a touch before the swing ends; the studio's loader takes it from there.
    tl.call(() => resolve(), [], 0.55);
  });
}

/** Undo {@link openBook} when the hand-over fails (e.g. creating a book errored). */
export function closeBook(root: HTMLElement | null, book: HTMLElement | null) {
  if (!book) return;
  const cover = book.querySelector<HTMLElement>("[data-lib-cover]");
  const pages = book.querySelector<HTMLElement>("[data-lib-pages]");
  const others = root ? q(root, "[data-lib-book], [data-lib-label]") : [];
  gsap.to(others, { opacity: 1, duration: 0.3 });
  gsap.to(book, { y: 0, scale: 1, duration: 0.4, ease: "power2.out", clearProps: "zIndex" });
  if (cover) gsap.to(cover, { rotationY: 0, duration: 0.5, ease: "power2.out" });
  if (pages) gsap.to(pages, { opacity: 0, delay: 0.45, duration: 0.1 });
}

/** The deleted book tips forward off the board. */
export function tipOff(root: HTMLElement, key: string): Promise<void> {
  const els = q(root, `[data-lib-key="${CSS.escape(key)}"]`);
  if (!els.length || prefersReducedMotion()) return Promise.resolve();
  const [book, ...rest] = els;
  return new Promise((resolve) => {
    const tl = gsap.timeline({ onComplete: () => resolve() });
    tl.to(rest, { opacity: 0, duration: 0.2 }, 0).to(
      book,
      {
        rotationX: -80,
        y: 24,
        opacity: 0,
        transformPerspective: 700,
        transformOrigin: "50% 100%",
        duration: 0.5,
        ease: "power2.in",
      },
      0,
    );
  });
}

/** Snapshot of where every book and label is, so a reflow can be animated with {@link flipFrom}. */
export function captureShelves(root: HTMLElement): Flip.FlipState | null {
  if (prefersReducedMotion()) return null;
  return Flip.getState(q(root, "[data-flip-id]"));
}

/**
 * Books slide to their new places; books new to this page fade in. `quick`
 * is for live reordering under a dragged book, where it must keep up.
 */
export function flipFrom(state: Flip.FlipState | null, root: HTMLElement, quick = false) {
  if (!state) return;
  Flip.from(state, {
    targets: q(root, "[data-flip-id]"),
    duration: quick ? 0.38 : 0.65,
    ease: quick ? "power3.out" : "power3.inOut",
    stagger: quick ? 0 : 0.02,
    onEnter: (els) => gsap.fromTo(els, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.5, delay: 0.25 }),
  });
}
