"use client";

import { useRef } from "react";
import { GSAP_BREAKPOINTS, gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { cn } from "../../lib/cn";

/** How many extra copies we draw behind the first; more reads as "a stack" anyway. */
const MAX_GHOSTS = 3;

/**
 * The book being priced, drawn in CSS 3D so it can change with the sentence:
 * the spine thickens as pages are added, the cover reshapes to the trim, a
 * change of binding spins it round to show the new cover, crossing into a new
 * price bracket gives it a little hop, and extra copies fan out behind it.
 *
 * Purely decorative (`aria-hidden`): the sentence and the price carry the
 * meaning. Server-rendered at its initial size, so there's no layout jump when
 * GSAP takes over.
 */
export function StoryBook({
  pages,
  maxPages,
  hard,
  aspect,
  copies,
  bracket,
  className,
}: {
  pages: number;
  /** Longest book in the catalog, so thickness is comparable across formats. */
  maxPages: number;
  /** Hardcover (boards, rich cloth cover) vs. paperback. */
  hard: boolean;
  /** Trim width / height. */
  aspect: number;
  copies: number;
  /** Index of the current price bracket; a change makes the book hop. */
  bracket: number;
  className?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const size = bookSize(aspect);
  const thickness = spineFor(pages, maxPages, hard);
  const ghosts = Math.min(MAX_GHOSTS, Math.max(0, copies - 1));

  // Remember what was drawn, so each effect only animates its own change.
  const last = useRef({ hard, bracket, w: size.w, h: size.h, t: thickness, ghosts });

  // Idle float + pointer tilt (desktop only), set up once.
  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      const book = el.querySelector<HTMLElement>("[data-book]");
      const tilt = el.querySelector<HTMLElement>("[data-tilt]");
      if (!book || !tilt) return;
      gsap.set(book, { rotationX: -6, rotationY: -36 });

      const mm = gsap.matchMedia();
      mm.add(GSAP_BREAKPOINTS.desktop, () => {
        gsap.to(tilt, { y: -8, duration: 2.6, ease: "sine.inOut", yoyo: true, repeat: -1 });
        const rx = gsap.quickTo(tilt, "rotationX", { duration: 0.8, ease: "power3.out" });
        const ry = gsap.quickTo(tilt, "rotationY", { duration: 0.8, ease: "power3.out" });
        const onMove = (e: PointerEvent) => {
          const r = el.getBoundingClientRect();
          const nx = (e.clientX - r.left) / r.width - 0.5;
          const ny = (e.clientY - r.top) / r.height - 0.5;
          ry(nx * 18);
          rx(-ny * 10);
        };
        const onLeave = () => {
          rx(0);
          ry(0);
        };
        el.addEventListener("pointermove", onMove);
        el.addEventListener("pointerleave", onLeave);
        return () => {
          el.removeEventListener("pointermove", onMove);
          el.removeEventListener("pointerleave", onLeave);
        };
      });
      mm.add(GSAP_BREAKPOINTS.mobile, () => {
        gsap.to(tilt, { y: -5, duration: 2.8, ease: "sine.inOut", yoyo: true, repeat: -1 });
      });
    },
    { scope: root },
  );

  // React to every change of the book itself.
  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      const books = el.querySelectorAll<HTMLElement>("[data-book], [data-ghost-book]");
      const book = el.querySelector<HTMLElement>("[data-book]");
      const prev = last.current;
      last.current = { hard, bracket, w: size.w, h: size.h, t: thickness, ghosts };
      const reduce = prefersReducedMotion();

      // Size and thickness: springy, so adding pages feels like the book swelling.
      gsap.to(books, {
        "--w": `${size.w}px`,
        "--h": `${size.h}px`,
        "--t": `${thickness}px`,
        duration: reduce ? 0 : thickness !== prev.t && size.w === prev.w ? 0.75 : 0.6,
        ease: thickness !== prev.t && size.w === prev.w ? "elastic.out(1, 0.55)" : "power3.out",
        overwrite: "auto",
      });

      if (!book || reduce) return;

      if (prev.hard !== hard) {
        // Spin a full turn to reveal the new cover.
        gsap.fromTo(
          book,
          { rotationY: -36 },
          { rotationY: 324, duration: 1.1, ease: "power3.inOut", overwrite: "auto" },
        );
      } else if (prev.bracket !== bracket) {
        // A new price bracket: a small hop, so the step in price is felt.
        gsap.fromTo(
          book,
          { y: 0 },
          { keyframes: [{ y: -16, duration: 0.18, ease: "power2.out" }, { y: 0, duration: 0.5, ease: "bounce.out" }] },
        );
      }

      if (prev.ghosts !== ghosts) {
        const all = el.querySelectorAll<HTMLElement>("[data-ghost]");
        all.forEach((g, i) => {
          const on = i < ghosts;
          gsap.to(g, {
            autoAlpha: on ? 1 - i * 0.18 : 0,
            x: on ? -(i + 1) * 28 : 0,
            y: on ? -(i + 1) * 10 : 0,
            z: on ? -(i + 1) * 40 : 0,
            rotation: on ? -(i + 1) * 4 : 0,
            duration: 0.55,
            delay: on ? (i - prev.ghosts) * 0.06 : 0,
            ease: on ? "back.out(1.6)" : "power2.in",
          });
        });
      }
    },
    { scope: root, dependencies: [hard, bracket, size.w, size.h, thickness, ghosts] },
  );

  const vars = {
    "--w": `${size.w}px`,
    "--h": `${size.h}px`,
    "--t": `${thickness}px`,
  } as React.CSSProperties;

  return (
    <div ref={root} aria-hidden className={cn("sb-scene relative flex items-center justify-center", className)}>
      <div data-tilt className="relative" style={{ transformStyle: "preserve-3d" }}>
        {/* Extra copies, fanned out behind. Always mounted so they can animate in and out. */}
        {Array.from({ length: MAX_GHOSTS }, (_, i) => (
          <div
            key={i}
            data-ghost
            className="absolute inset-0"
            style={{
              zIndex: -1 - i,
              opacity: i < ghosts ? 1 - i * 0.18 : 0,
              visibility: i < ghosts ? "visible" : "hidden",
              transformStyle: "preserve-3d",
              transform: i < ghosts ? `translate3d(${-(i + 1) * 28}px, ${-(i + 1) * 10}px, ${-(i + 1) * 40}px) rotate(${-(i + 1) * 4}deg)` : undefined,
            }}
          >
            <Book hard={hard} style={vars} ghost />
          </div>
        ))}
        <Book hard={hard} style={vars} />
        <div className="sb-shadow" />
      </div>
      {copies > 1 && (
        <span className="font-hand absolute bottom-0 right-[12%] rotate-[-4deg] text-2xl text-accent-200">
          × {copies} copies
        </span>
      )}
    </div>
  );
}

function Book({ hard, style, ghost = false }: { hard: boolean; style: React.CSSProperties; ghost?: boolean }) {
  return (
    <div
      {...(ghost ? { "data-ghost-book": "" } : { "data-book": "" })}
      data-binding={hard ? "hard" : "soft"}
      className="sb-book"
      style={style}
    >
      <div className={cn("sb-face sb-front", hard ? "bg-[#2b2f6b]" : "bg-paper-100")}>
        <Cover hard={hard} untitled={ghost} />
      </div>
      <div className={cn("sb-face sb-back", hard ? "bg-[#23275c]" : "bg-paper-200")} />
      <div
        className={cn(
          "sb-face sb-spine",
          hard ? "bg-linear-to-r from-[#1d2050] via-[#33387a] to-[#1d2050]" : "bg-linear-to-r from-brand-600 via-brand-500 to-brand-600",
        )}
      />
      <div className="sb-face sb-pages" />
      <div className="sb-face sb-top" />
      <div className="sb-face sb-bottom" />
    </div>
  );
}

/** A small storybook cover: night sky for the hardcover, a warm sun for the paperback. */
function Cover({ hard, untitled = false }: { hard: boolean; untitled?: boolean }) {
  if (hard) {
    return (
      <div className="relative h-full w-full">
        <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
          <defs>
            <radialGradient id="sb-moon-glow" cx="70%" cy="30%" r="45%">
              <stop offset="0%" stopColor="#ffe08a" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#ffe08a" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="100" height="100" fill="url(#sb-moon-glow)" />
          <circle cx="70" cy="30" r="9" fill="#ffe08a" />
          <circle cx="74" cy="27" r="8" fill="#2b2f6b" />
          {[
            [20, 18, 1.1],
            [34, 30, 0.7],
            [48, 14, 0.9],
            [86, 52, 0.7],
            [14, 44, 0.6],
            [58, 40, 0.5],
          ].map(([x, y, r]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="#fff9eb" />
          ))}
          <path d="M0 82 C 22 70, 42 76, 60 72 S 90 66, 100 70 L100 100 L0 100Z" fill="#1d2050" />
          <path d="M0 90 C 26 82, 52 88, 100 80 L100 100 L0 100Z" fill="#14163a" />
        </svg>
        {/* Foil-stamped frame and title */}
        <div className="absolute inset-[9%] rounded-[3px] border border-accent-300/50" />
        <p hidden={untitled} className="font-editorial absolute inset-x-0 top-[56%] text-center text-[clamp(13px,1.1vw,17px)] italic leading-tight text-accent-200">
          Your story
        </p>
      </div>
    );
  }
  return (
    <div className="relative h-full w-full">
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
        <rect width="100" height="100" fill="#fbf8f2" />
        <circle cx="50" cy="44" r="16" fill="#ffb31f" />
        <circle cx="50" cy="44" r="22" fill="none" stroke="#ffcb4d" strokeWidth="1" strokeDasharray="2 3" />
        <path d="M0 78 C 20 64, 40 70, 56 68 S 86 60, 100 64 L100 100 L0 100Z" fill="#f96a4d" />
        <path d="M0 88 C 30 78, 60 86, 100 76 L100 100 L0 100Z" fill="#e04f2e" />
      </svg>
      <p hidden={untitled} className="font-editorial absolute inset-x-0 top-[9%] text-center text-[clamp(13px,1.1vw,17px)] italic leading-tight text-ink-800">
        Your story
      </p>
      {/* A soft sheen along the hinge, like a paperback's scored fold. */}
      <div className="absolute inset-y-0 left-[5%] w-px bg-ink-900/10" />
    </div>
  );
}

/** Cover size in px for a trim aspect, within a fixed box so every shape reads at the same weight. */
function bookSize(aspect: number): { w: number; h: number } {
  const box = 220;
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  return a >= 1 ? { w: box, h: Math.round(box / a) } : { w: Math.round(box * a), h: box };
}

/**
 * Spine thickness in px: a slim minimum, growing with the page count, plus
 * boards for a hardcover. On a square-root curve, because catalogs run from
 * 24-page picture books to 800-page novels: linear, every picture book would be
 * a sliver and only the extremes would visibly change.
 */
function spineFor(pages: number, maxPages: number, hard: boolean): number {
  const share = Math.sqrt(Math.min(1, Math.max(0, pages / Math.max(1, maxPages))));
  return Math.round(6 + share * 54 + (hard ? 6 : 0));
}
