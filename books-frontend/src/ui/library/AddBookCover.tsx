"use client";

import { cn } from "../lib/cn";
import { BLANK_CLOTH } from "./libraryLayout";
import { clothSurface } from "./LinenCover";

/**
 * The unwritten volume: cream cloth with a hand-stitched frame and a "+"
 * pressed into it. It is the `media` of a {@link BookCover}, so it stands on
 * the shelf and tilts on hover like every other book.
 *
 * Parent hooks:
 * - a `group/new` ancestor turns the "+" a quarter and tightens the stitching on hover/focus;
 * - `[data-plus-stroke]` paths are drawn in by the library's page-load timeline.
 */
export function AddBookCover({ busy = false }: { busy?: boolean }) {
  return (
    <div className="relative size-full" style={clothSurface(BLANK_CLOTH)}>
      {/* Running stitch, set in from the hinge. */}
      <svg
        aria-hidden
        className="absolute inset-y-[8%] right-[8%] left-[16%] h-[84%] w-[76%] overflow-visible transition-transform duration-500 ease-out group-hover/new:scale-[0.975] group-focus-visible/new:scale-[0.975]"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
      >
        <rect
          x="0.5"
          y="0.5"
          width="99"
          height="99"
          rx="3"
          fill="none"
          vectorEffect="non-scaling-stroke"
          stroke="rgba(150,104,60,0.55)"
          strokeWidth="1.6"
          strokeDasharray="7 6"
          strokeLinecap="round"
          style={{ filter: "drop-shadow(0 1px 0 rgba(255,255,255,0.7))" }}
        />
      </svg>

      {/* The "+", pressed in: a lit lower lip and a shaded upper one. */}
      <div className="absolute inset-y-0 right-0 left-[8%] flex items-center justify-center">
        <svg
          aria-hidden
          viewBox="0 0 40 40"
          className={cn(
            "w-[26%] overflow-visible transition-transform duration-500 [transition-timing-function:cubic-bezier(.34,1.56,.64,1)]",
            "group-hover/new:rotate-90 group-focus-visible/new:rotate-90",
            busy && "animate-spin [animation-duration:1.6s]",
          )}
          style={{ filter: "drop-shadow(0 1px 0 rgba(255,255,255,0.8)) drop-shadow(0 -0.6px 0 rgba(90,30,10,0.35))" }}
        >
          {["M20 5v30", "M5 20h30"].map((d) => (
            <path
              key={d}
              data-plus-stroke
              d={d}
              pathLength={1}
              stroke="var(--color-brand-500)"
              strokeWidth="4.2"
              strokeLinecap="round"
              fill="none"
            />
          ))}
        </svg>
      </div>
    </div>
  );
}
