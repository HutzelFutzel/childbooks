"use client";

import { useId } from "react";
import { prefersReducedMotion } from "../../lib/gsap";

/** Paper tones shared by the sheet, the curl and the stack beneath it. */
export const PAPER = {
  sheet: "#fffdf9",
  under1: "#f8f2e7",
  under2: "#f2eadb",
} as const;

/**
 * The lifted bottom-right corner of the footer's "last page".
 *
 * Everything lives in one 100×100 box anchored to the sheet's corner, so the
 * whole curl grows and shrinks from that corner with a single transform:
 *
 *   1. the uncovered wedge: the next page down, darkened near the fold where
 *      the lifted paper shades it;
 *   2. a blurred contact shadow the flap casts back onto the sheet;
 *   3. the flap itself: the back of the paper, lit with a highlight band
 *      across the roll and darkening into the crease, with a rim of light on
 *      its outer edge.
 *
 * The outer element is scrubbed by the footer's GSAP timeline (`data-curl`);
 * the inner one lifts further on hover, so the two transforms never fight.
 * It doubles as a quiet "back to page one" control.
 */
export function PageCurl() {
  const uid = useId().replace(/:/g, "");
  const id = (name: string) => `${name}-${uid}`;

  const backToTop = () => {
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  };

  // Fold line: where the paper leaves the page, bowed slightly toward the corner.
  const fold = "M0 100 C30 93 93 30 100 0";
  // The rolled flap: from B back to A over a softly rounded tip (the old corner).
  const rim = "C84 9 60 25 47 37 C41 43 39 45 35 51 C24 66 11 85 0 100";
  const flap = `${fold} ${rim} Z`;
  const wedge = `${fold} L100 100 Z`;

  return (
    <div
      data-curl
      className="pointer-events-none absolute right-0 bottom-0 z-20 size-[var(--curl)] origin-bottom-right"
    >
      <button
        type="button"
        onClick={backToTop}
        aria-label="Back to the first page"
        className="group/curl pointer-events-none absolute inset-0 cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 focus-visible:ring-offset-4 focus-visible:ring-offset-transparent"
      >
        <span className="absolute inset-0 block origin-bottom-right transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/curl:scale-[1.16] group-focus-visible/curl:scale-[1.16] motion-reduce:transition-none">
          <svg
            viewBox="0 0 100 100"
            className="pointer-events-none absolute inset-0 size-full overflow-visible"
            aria-hidden
          >
            <defs>
              <linearGradient id={id("wedge")} gradientUnits="userSpaceOnUse" x1="62" y1="62" x2="100" y2="100">
                <stop offset="0" stopColor="#3a2a14" stopOpacity="0.26" />
                <stop offset="0.22" stopColor="#3a2a14" stopOpacity="0.1" />
                <stop offset="0.65" stopColor="#3a2a14" stopOpacity="0.025" />
                <stop offset="1" stopColor="#3a2a14" stopOpacity="0" />
              </linearGradient>
              {/* Across the roll: shaded rim, a bright band where the curve meets the light, then into the crease */}
              <linearGradient id={id("flap")} gradientUnits="userSpaceOnUse" x1="40" y1="40" x2="64" y2="64">
                <stop offset="0" stopColor="#e3d5bc" />
                <stop offset="0.14" stopColor="#efe4d1" />
                <stop offset="0.36" stopColor="#fffcf6" />
                <stop offset="0.5" stopColor="#fbf4e8" />
                <stop offset="0.78" stopColor="#e9dcc4" />
                <stop offset="1" stopColor="#cdbb9b" />
              </linearGradient>
              {/* Along the roll: the flap tightens toward its tip, so it darkens a touch there */}
              <radialGradient id={id("tip")} gradientUnits="userSpaceOnUse" cx="38" cy="47" r="30">
                <stop offset="0" stopColor="#14163a" stopOpacity="0.08" />
                <stop offset="1" stopColor="#14163a" stopOpacity="0" />
              </radialGradient>
              <filter id={id("blur")} x="-40%" y="-40%" width="180%" height="180%">
                <feGaussianBlur stdDeviation="3.2" />
              </filter>
            </defs>

            {/* 1 — the next page, revealed and shaded by the lifted corner */}
            <path d={wedge} fill={PAPER.under1} className="pointer-events-auto" />
            <path d={wedge} fill={`url(#${id("wedge")})`} />
            {/* the page beneath that one, just visible along the very edge */}
            <path d="M100 100 L100 96.5 L96.5 100 Z" fill={PAPER.under2} opacity="0.9" />

            {/* 2 — contact shadow the flap throws back onto the sheet */}
            <path
              d={flap}
              transform="translate(-4 -3)"
              fill="#2a1f12"
              opacity="0.2"
              filter={`url(#${id("blur")})`}
            />
            <path d={flap} transform="translate(-1.2 -0.8)" fill="#2a1f12" opacity="0.09" />

            {/* 3 — the flap: the back of the paper, rolled toward the reader */}
            <path d={flap} fill={`url(#${id("flap")})`} className="pointer-events-auto" />
            <path d={flap} fill={`url(#${id("tip")})`} />
            <path
              d={`M100 0 ${rim}`}
              fill="none"
              stroke="#ffffff"
              strokeOpacity="0.85"
              strokeWidth="0.7"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={fold}
              fill="none"
              stroke="#14163a"
              strokeOpacity="0.1"
              strokeWidth="0.75"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </span>
      </button>
    </div>
  );
}
