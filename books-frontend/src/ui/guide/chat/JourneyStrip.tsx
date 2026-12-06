"use client";

/**
 * Where the book is, as a short road with the guide walking it: your family →
 * story → pictures → book. The chapters come from the journey's phase, which
 * is derived from the book, so the strip never claims progress the book hasn't
 * made. The guide stands on the current chapter, walks to the next one when it
 * opens, and celebrates on arrival.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { Check } from "lucide-react";
import type { JourneyPhase } from "../../../core/guide/journey";
import type { GuidePose } from "../../../core/guide/poses";
import { gsap } from "../../lib/gsap";
import { cn } from "../../lib/cn";
import { GuideCharacter } from "./GuideCharacter";
import { useGuideT } from "../intl";
import { DURATION, GSAP_EASE, GSAP_EASE_TRAVEL } from "../motion";

const CHAPTERS = [
  { phase: "intake", key: "chapterIntake" },
  { phase: "story", key: "chapterStory" },
  { phase: "pages", key: "chapterPages" },
  { phase: "order", key: "chapterOrder" },
] as const satisfies readonly { phase: JourneyPhase; key: string }[];

/** How long the guide cheers after a chapter opens. */
const CELEBRATE_MS = 2400;

export function chapterIndex(phase: JourneyPhase): number {
  return CHAPTERS.findIndex((chapter) => chapter.phase === phase);
}

/**
 * True for a moment after the journey moves to a later chapter (never on the
 * first render, so reopening a book doesn't throw a party).
 */
export function useChapterArrival(phase: JourneyPhase): boolean {
  const index = chapterIndex(phase);
  const last = useRef(index);
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    const previous = last.current;
    last.current = index;
    if (index <= previous || previous < 0) return;
    setArrived(true);
    const timer = window.setTimeout(() => setArrived(false), CELEBRATE_MS);
    return () => window.clearTimeout(timer);
  }, [index]);
  return arrived;
}

export function JourneyStrip({
  phase,
  pose,
  className,
}: {
  phase: JourneyPhase;
  pose: GuidePose;
  className?: string;
}) {
  const t = useGuideT("chrome");
  const reduce = useReducedMotion() ?? false;
  const current = chapterIndex(phase);
  const track = useRef<HTMLOListElement>(null);
  const walker = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);

  // The guide stands over the current stop; the road fills up to it.
  useLayoutEffect(() => {
    const list = track.current;
    const guide = walker.current;
    if (!list || !guide || current < 0) return;
    const place = (animate: boolean) => {
      const stop = list.querySelectorAll<HTMLElement>("[data-stop-dot]")[current];
      if (!stop) return;
      const box = list.getBoundingClientRect();
      const dot = stop.getBoundingClientRect();
      const x = dot.left + dot.width / 2 - box.left - guide.offsetWidth / 2;
      const width = Math.max(0, dot.left + dot.width / 2 - box.left - box.width * 0.1);
      if (!animate || reduce) {
        gsap.set(guide, { x });
        gsap.set(fill.current, { width });
        return;
      }
      // A walk: a few small hops along the road, then settle.
      const from = Number(gsap.getProperty(guide, "x")) || 0;
      const hops = Math.max(2, Math.round(Math.abs(x - from) / 40));
      const tl = gsap.timeline();
      tl.to(guide, { x, duration: DURATION.fast * (hops + 1), ease: GSAP_EASE_TRAVEL }, 0)
        .to(
          guide,
          { y: -5, duration: DURATION.fast * 0.5, ease: GSAP_EASE, yoyo: true, repeat: hops * 2 - 1 },
          0,
        )
        .to(fill.current, { width, duration: DURATION.fast * hops + DURATION.base, ease: GSAP_EASE_TRAVEL }, 0);
    };
    place(placed.current);
    placed.current = true;
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => place(false)) : null;
    observer?.observe(list);
    return () => observer?.disconnect();
  }, [current, reduce]);

  if (current < 0) return null;

  return (
    <nav aria-label={t("journey")} className={cn("relative px-4 pt-14 pb-2", className)}>
      <div ref={walker} className="pointer-events-none absolute top-0 left-4 z-10 flex h-[48px] items-end will-change-transform">
        <GuideCharacter pose={pose} size="xs" />
      </div>
      <ol ref={track} className="relative flex items-start justify-between">
        <span aria-hidden className="absolute top-[5px] right-[10%] left-[10%] h-0.5 rounded-full bg-ink-900/8" />
        <span
          ref={fill}
          aria-hidden
          className="absolute top-[5px] left-[10%] h-0.5 max-w-[80%] rounded-full bg-linear-to-r from-accent-300 to-magic-400"
          style={{ width: 0 }}
        />
        {CHAPTERS.map((chapter, index) => {
          const done = index < current;
          const now = index === current;
          const label = t(chapter.key);
          return (
            <li
              key={chapter.phase}
              aria-current={now ? "step" : undefined}
              aria-label={done ? t("chapterDone", { chapter: label }) : now ? t("chapterNow", { chapter: label }) : label}
              className="relative flex w-1/4 flex-col items-center gap-1.5"
            >
              <span
                data-stop-dot
                aria-hidden
                className={cn(
                  "relative z-[1] flex size-3 items-center justify-center rounded-full transition-colors duration-500",
                  done && "bg-accent-400 text-white",
                  now && "bg-white ring-2 ring-magic-500",
                  !done && !now && "bg-white ring-1 ring-ink-900/15",
                )}
              >
                {done && <Check className="size-2" strokeWidth={4} />}
              </span>
              <span
                className={cn(
                  "truncate text-[11px] leading-none tracking-tight transition-colors duration-500",
                  now ? "font-display font-semibold text-ink-900" : done ? "text-ink-600" : "text-ink-400",
                )}
              >
                {label}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
