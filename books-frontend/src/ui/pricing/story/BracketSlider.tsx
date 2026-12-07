"use client";

import { useId, useRef } from "react";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { cn } from "../../lib/cn";
import { formatMoney } from "../format";

export interface SliderBracket {
  minPages: number;
  maxPages: number;
  /** Per-copy price for a book in this bracket, in the page's currency. */
  price: number;
}

/**
 * The page-count slider, drawn as the price brackets it moves through.
 *
 * The track is split into one band per bracket, each labelled with its
 * per-copy price, so the reader can see before they drag that the price holds
 * flat for a while and then steps — the one thing a plain slider hides. The
 * bracket under the ribbon lights up, and crossing into a new one makes the
 * band pulse.
 *
 * Under the drawing is a real `<input type="range">` (invisible, full size), so
 * dragging, clicking, keyboard steps and screen readers all behave natively.
 */
export function BracketSlider({
  min,
  max,
  step,
  value,
  onChange,
  brackets,
  currency,
  className,
}: {
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (pages: number) => void;
  brackets: SliderBracket[];
  currency: string;
  className?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const hintId = useId();
  const span = Math.max(1, max - min);
  const at = (pages: number) => Math.min(1, Math.max(0, (pages - min) / span));

  // Bands meet halfway between one bracket's last page and the next one's first.
  const bands = brackets.map((b, i) => {
    const prev = brackets[i - 1];
    const next = brackets[i + 1];
    const start = prev ? (at(prev.maxPages) + at(b.minPages)) / 2 : 0;
    const end = next ? (at(b.maxPages) + at(next.minPages)) / 2 : 1;
    return { ...b, start, end };
  });
  const active = Math.max(
    0,
    bands.findIndex((b) => value >= b.minPages && value <= b.maxPages),
  );
  const current = bands[active];
  const pct = at(value) * 100;

  const lastActive = useRef(active);
  useGSAP(
    () => {
      if (lastActive.current === active) return;
      lastActive.current = active;
      if (prefersReducedMotion()) return;
      const band = root.current?.querySelector(`[data-band="${active}"]`);
      const ribbon = root.current?.querySelector("[data-ribbon]");
      if (band) {
        gsap.fromTo(band, { scaleY: 1.9 }, { scaleY: 1, duration: 0.7, ease: "elastic.out(1, 0.45)" });
      }
      if (ribbon) {
        gsap.fromTo(ribbon, { rotation: -14 }, { rotation: 0, duration: 0.8, ease: "elastic.out(1.2, 0.4)" });
      }
    },
    { scope: root, dependencies: [active] },
  );

  return (
    <div ref={root} className={cn("select-none", className)}>
      {/* Price labels, one above each band wide enough to hold one */}
      <div className="relative h-7" aria-hidden>
        {bands.map((b, i) => {
          const width = b.end - b.start;
          if (bands.length > 1 && width < 0.09 && i !== active) return null;
          // On a phone only the roomier bands (and the current one) keep a label.
          const cramped = bands.length > 1 && width < 0.2 && i !== active;
          return (
            <span
              key={`${b.minPages}-label`}
              className={cn(
                "absolute bottom-1 -translate-x-1/2 whitespace-nowrap text-xs tabular-nums transition-colors duration-300",
                cramped && "hidden sm:block",
                i === active ? "font-semibold text-accent-200" : "text-white/45",
              )}
              style={{ left: `${((b.start + b.end) / 2) * 100}%` }}
            >
              {formatMoney(b.price, currency)}
            </span>
          );
        })}
      </div>

      <div className="relative h-14">
        {/* Bands */}
        <div aria-hidden className="absolute inset-x-0 top-1/2 flex h-2.5 -translate-y-1/2 gap-[3px]">
          {bands.map((b, i) => (
            <span
              key={b.minPages}
              data-band={i}
              className={cn(
                "h-full origin-center rounded-full transition-colors duration-300",
                i === active
                  ? "bg-linear-to-r from-brand-500 to-accent-400 shadow-[0_0_18px_rgba(249,106,77,0.55)]"
                  : i < active
                    ? "bg-brand-300/45"
                    : "bg-white/15",
              )}
              style={{ flex: `${Math.max(0.001, b.end - b.start)} 1 0%` }}
            />
          ))}
        </div>

        {/* The ribbon bookmark marking the current length */}
        <div
          aria-hidden
          className="pointer-events-none absolute top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 transition-[left] duration-150 ease-out"
          style={{ left: `${pct}%` }}
        >
          <div data-ribbon className="origin-top">
            <svg viewBox="0 0 40 52" className="h-13 w-10 drop-shadow-[0_6px_10px_rgba(8,9,30,0.45)]">
              <path d="M4 3 Q4 0 7 0 H33 Q36 0 36 3 V49 L20 39 L4 49 Z" fill="#fff9eb" />
              <path d="M4 3 Q4 0 7 0 H33 Q36 0 36 3 V8 H4 Z" fill="#f96a4d" />
            </svg>
            <span className="absolute inset-x-0 top-[13px] text-center text-[13px] font-bold tabular-nums text-ink-900">
              {value}
            </span>
          </div>
        </div>

        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label="Number of pages"
          aria-valuetext={`${value} pages, ${formatMoney(current?.price ?? 0, currency)} per copy`}
          aria-describedby={hintId}
          className="bracket-range peer absolute inset-0 z-20 h-full w-full"
        />
        {/* Keyboard focus shows on the ribbon's band, not on an invisible thumb */}
        <span
          aria-hidden
          className="pointer-events-none absolute -inset-x-2 inset-y-1 rounded-2xl ring-brand-400 peer-focus-visible:ring-2"
        />
      </div>

      <div className="flex justify-between text-xs tabular-nums text-white/50" aria-hidden>
        <span>{min} pages</span>
        <span>{max} pages</span>
      </div>
      <p id={hintId} className="sr-only">
        Printing is priced in page brackets: the price per copy only changes when you cross into the next bracket.
      </p>
    </div>
  );
}
