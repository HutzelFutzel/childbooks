import { cn } from "../../lib/cn";

/**
 * Chalk drawings for the board: hand-drawn SVG strokes in the `.chalk` dust
 * (they inherit the chalk colour through `currentColor`). Every stroke carries
 * `data-chalk-draw`, so the board's GSAP timeline can draw it on with
 * DrawSVG; without JS they are simply there. All decorative (`aria-hidden`).
 */

/** A wobbly underline, slightly rising to the right, with a flick at the end. */
export function ChalkUnderline({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 300 22" preserveAspectRatio="none" aria-hidden className={cn("chalk overflow-visible", className)}>
      <path
        data-chalk-draw
        className="chalk-line"
        strokeWidth="3.4"
        d="M3 15c38-4 84-8 132-9 52-1 104 0 158-6M188 17c30-3 62-4 96-5"
      />
    </svg>
  );
}

/** A loose ellipse drawn around a word, the stroke overshooting where it closes. */
export function ChalkCircle({ className, active }: { className?: string; active?: boolean }) {
  return (
    <svg
      viewBox="0 0 120 50"
      preserveAspectRatio="none"
      aria-hidden
      data-chalk-circle
      data-active={active ? "" : undefined}
      className={cn("chalk chalk-coral pointer-events-none absolute -inset-x-3 -inset-y-2 overflow-visible", className)}
      style={{ width: "calc(100% + 1.5rem)", height: "calc(100% + 1rem)", opacity: active ? 1 : 0 }}
    >
      <path
        className="chalk-line"
        strokeWidth="2.6"
        d="M70 4C38 1 6 9 4 25c-2 15 30 22 60 21 30-1 54-9 52-24C114 8 88 2 52 6"
      />
    </svg>
  );
}

const DOODLES = {
  star: (
    <>
      <path data-chalk-draw d="M24 4l5 13 14 1-11 9 4 14-12-8-12 8 4-14-11-9 14-1z" />
      <path data-chalk-draw d="M48 6l2 5M52 18l4-1M44 2l-1-1" />
    </>
  ),
  moon: (
    <>
      <path data-chalk-draw d="M34 6C22 8 14 18 16 30s14 19 26 17c-14-6-18-28-8-41z" />
      <path data-chalk-draw d="M6 12l2 2M10 40l1 3M48 18l3-1" />
    </>
  ),
  arrow: (
    <path data-chalk-draw d="M4 40C18 22 36 12 62 12M50 4l13 8-11 10" />
  ),
  book: (
    <>
      <path data-chalk-draw d="M32 12C24 6 12 6 4 9v30c8-3 20-3 28 3 8-6 20-6 28-3V9c-8-3-20-3-28 3zM32 12v30" />
      <path data-chalk-draw d="M10 17c5-1 11-1 16 2M38 19c5-3 11-3 16-2" />
    </>
  ),
  heart: (
    <path data-chalk-draw d="M28 44C10 32 4 22 8 13c4-8 15-8 20 1 5-9 16-9 20-1 4 9-2 19-20 31z" />
  ),
  spark: (
    <>
      <path data-chalk-draw d="M24 4v12M24 32v12M4 24h12M32 24h12" />
      <path data-chalk-draw d="M11 11l5 5M32 32l5 5M37 11l-5 5M16 32l-5 5" />
    </>
  ),
} as const;

export type DoodleName = keyof typeof DOODLES;

export function ChalkDoodle({ name, className }: { name: DoodleName; className?: string }) {
  return (
    <svg
      viewBox="0 0 66 50"
      aria-hidden
      className={cn("chalk pointer-events-none absolute overflow-visible", className)}
    >
      <g className="chalk-line" strokeWidth="2.4">
        {DOODLES[name]}
      </g>
    </svg>
  );
}
