"use client";

/**
 * The violet line that says "the chat is talking about this person". It is
 * drawn around the portrait from the top, clockwise, when the person is linked
 * to the chat, and runs off the same way when they are let go. A small "In the
 * chat" badge lands with it. With reduced motion it simply appears.
 */
import { useEffect, useId, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import { cn } from "../../../lib/cn";
import { DURATION, GSAP_EASE, GSAP_EASE_EXIT, GSAP_EASE_TRAVEL } from "../../motion";

/** A rounded rectangle path that starts and ends at the top centre, so the line grows from there. */
function ringPath(w: number, h: number, r: number, inset: number) {
  const left = inset;
  const top = inset;
  const right = w - inset;
  const bottom = h - inset;
  const radius = Math.max(0, Math.min(r, (right - left) / 2, (bottom - top) / 2));
  return [
    `M ${w / 2} ${top}`,
    `H ${right - radius}`,
    `A ${radius} ${radius} 0 0 1 ${right} ${top + radius}`,
    `V ${bottom - radius}`,
    `A ${radius} ${radius} 0 0 1 ${right - radius} ${bottom}`,
    `H ${left + radius}`,
    `A ${radius} ${radius} 0 0 1 ${left} ${bottom - radius}`,
    `V ${top + radius}`,
    `A ${radius} ${radius} 0 0 1 ${left + radius} ${top}`,
    `H ${w / 2}`,
  ].join(" ");
}

export function ChatRing({
  active,
  label,
  radius,
  gap = 8,
  stroke = 2.5,
  className,
}: {
  active: boolean;
  /** The badge text, e.g. "In the chat". No badge without it. */
  label?: string;
  /** Corner radius of the portrait the ring goes around, in px. */
  radius: number;
  /** How far outside the portrait the line runs, in px. */
  gap?: number;
  stroke?: number;
  className?: string;
}) {
  const gradientId = useId();
  const wrap = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  // Starts "off" so a person who is already linked when the stage appears gets the line drawn in.
  const shown = useRef(false);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setBox((prev) =>
        prev && prev.w === Math.round(width) && prev.h === Math.round(height)
          ? prev
          : { w: Math.round(width), h: Math.round(height) },
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useGSAP(
    () => {
      if (!box) return;
      const line = wrap.current?.querySelector<SVGPathElement>("[data-ring-line]");
      const badge = wrap.current?.querySelector<HTMLElement>("[data-ring-badge]");
      if (!line) return;
      const changed = shown.current !== active;
      shown.current = active;
      const reduce = prefersReducedMotion();

      if (!changed || reduce) {
        gsap.set(line, { drawSVG: active ? "0% 100%" : "0% 0%", autoAlpha: active ? 1 : 0 });
        if (badge) gsap.set(badge, { autoAlpha: active ? 1 : 0, scale: 1, y: 0 });
        return;
      }

      const tl = gsap.timeline();
      if (active) {
        tl.set(line, { autoAlpha: 1 })
          .fromTo(line, { drawSVG: "0% 0%" }, { drawSVG: "0% 100%", duration: DURATION.travel, ease: GSAP_EASE_TRAVEL })
          .fromTo(
            badge ?? [],
            { autoAlpha: 0, scale: 0.9, y: 6 },
            { autoAlpha: 1, scale: 1, y: 0, duration: DURATION.slow, ease: GSAP_EASE },
            0.35,
          );
      } else {
        tl.to(badge ?? [], { autoAlpha: 0, scale: 0.8, duration: DURATION.fast, ease: GSAP_EASE_EXIT }, 0)
          .to(line, { drawSVG: "100% 100%", duration: DURATION.slow, ease: GSAP_EASE_EXIT }, 0)
          .set(line, { autoAlpha: 0 });
      }
    },
    { dependencies: [active, box?.w, box?.h], scope: wrap },
  );

  return (
    <span
      ref={wrap}
      aria-hidden
      className={cn("pointer-events-none absolute", className)}
      style={{ inset: -gap }}
    >
      {box && (
        <svg
          width={box.w}
          height={box.h}
          viewBox={`0 0 ${box.w} ${box.h}`}
          className="absolute inset-0 overflow-visible drop-shadow-[0_0_10px_rgb(139_92_246/0.45)]"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="var(--color-magic-400)" />
              <stop offset="55%" stopColor="var(--color-magic-600)" />
              <stop offset="100%" stopColor="var(--color-magic-400)" />
            </linearGradient>
          </defs>
          <path
            data-ring-line
            d={ringPath(box.w, box.h, radius + gap, stroke / 2)}
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth={stroke}
            strokeLinecap="round"
            style={{ visibility: "hidden" }}
          />
        </svg>
      )}
      {label && (
        <span
          data-ring-badge
          style={{ visibility: "hidden" }}
          className="absolute top-0 right-6 inline-flex -translate-y-1/2 items-center gap-1.5 rounded-full bg-gradient-to-r from-magic-500 to-magic-700 px-3 py-1 text-[11px] font-semibold tracking-wide text-white shadow-[0_6px_20px_-6px_rgb(124_58_237/0.7)]"
        >
          <Sparkles className="size-3" aria-hidden />
          {label}
        </span>
      )}
    </span>
  );
}
