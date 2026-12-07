"use client";

/**
 * The guide at work, in the conversation itself: what the parent is waiting
 * for appears where the answer will appear, shaped like it. Writing shows lines
 * sketching onto a page, planning shows pages filling in, reading shows a page
 * being scanned. A wait that runs long says so, so a quiet minute never reads
 * as a failure.
 */
import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import type { GuideActivity } from "../../../core/guide/activity";
import { poseForActivity } from "../../../core/guide/poses";
import { gsap } from "../../lib/gsap";
import { cn } from "../../lib/cn";
import { GuideCharacter } from "./GuideCharacter";
import { useGuideT } from "../intl";
import { DURATION, GSAP_EASE, GSAP_EASE_STEADY, GSAP_EASE_SWING, lineRise, WHILE_WORKING } from "../motion";

const SLOW_MS = 15_000;

type Shape = "lines" | "pages" | "scan";

function shapeOf(id: GuideActivity["id"]): Shape {
  if (id === "writingStory" || id === "revisingStory") return "lines";
  if (id === "planningPages" || id === "estimating" || id === "startingBook") return "pages";
  return "scan";
}

export function WorkingCard({ activity }: { activity: GuideActivity }) {
  const t = useGuideT("chrome");
  const reduce = useReducedMotion() ?? false;
  const root = useRef<HTMLDivElement>(null);
  const [slow, setSlow] = useState(false);
  const shape = shapeOf(activity.id);

  useEffect(() => {
    setSlow(false);
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => window.clearTimeout(timer);
  }, [activity.id]);

  useEffect(() => {
    const el = root.current;
    if (!el || reduce) return;
    const ctx = gsap.context(() => {
      if (shape === "lines") {
        const tl = gsap.timeline({ repeat: WHILE_WORKING, repeatDelay: 0.4 });
        tl.fromTo(
          "[data-line]",
          { scaleX: 0, transformOrigin: "0% 50%" },
          { scaleX: 1, duration: DURATION.slow, ease: GSAP_EASE_STEADY, stagger: 0.45 },
        ).to("[data-line]", { opacity: 0, duration: DURATION.base, stagger: 0.05 }, "+=0.6");
      } else if (shape === "pages") {
        const tl = gsap.timeline({ repeat: WHILE_WORKING, repeatDelay: 0.5 });
        tl.fromTo(
          "[data-page-fill]",
          { scaleY: 0, transformOrigin: "50% 100%" },
          { scaleY: 1, duration: DURATION.slow, ease: GSAP_EASE, stagger: 0.3 },
        )
          .fromTo("[data-page]", { y: 0 }, { y: -3, duration: DURATION.fast, yoyo: true, repeat: 1, stagger: 0.3 }, 0)
          .to("[data-page-fill]", { opacity: 0, duration: DURATION.base }, "+=0.5");
      } else {
        gsap.fromTo(
          "[data-scan]",
          { yPercent: -120 },
          { yPercent: 520, duration: DURATION.beat * 2, ease: GSAP_EASE_SWING, repeat: WHILE_WORKING, yoyo: true },
        );
      }
    }, el);
    return () => ctx.revert();
  }, [shape, reduce]);

  const counted = "total" in activity && activity.total > 0 ? activity : null;

  return (
    <motion.div
      ref={root}
      role="status"
      aria-live="polite"
      variants={lineRise}
      initial="hidden"
      animate="show"
      className="flex items-end gap-3"
    >
      <GuideCharacter pose={poseForActivity(activity)} size="md" className="shrink-0" />
      <div className="min-w-0 flex-1 rounded-2xl rounded-bl-md bg-white/95 px-4 py-3 shadow-soft ring-1 ring-ink-900/6">
        <div className="flex items-baseline justify-between gap-3">
          <p className="truncate font-display text-[14.5px] font-medium tracking-tight text-ink-900">{t(activity.id)}</p>
          {counted && (
            <span className="shrink-0 text-xs font-semibold tabular-nums text-magic-700">
              {counted.done}/{counted.total}
            </span>
          )}
        </div>
        {slow && <p className="mt-0.5 text-xs text-ink-500">{t("workingStill")}</p>}
        <div aria-hidden className="mt-2.5">
          {shape === "lines" && <SketchLines />}
          {shape === "pages" && <SketchPages />}
          {shape === "scan" && <SketchScan />}
        </div>
      </div>
    </motion.div>
  );
}

/** A page with lines being written onto it. */
function SketchLines() {
  return (
    <div className="space-y-2 rounded-lg bg-paper-100 px-3 py-3 ring-1 ring-inset ring-accent-900/8">
      {["w-[92%]", "w-[78%]", "w-[86%]", "w-[54%]"].map((width, i) => (
        <span key={i} className={cn("block h-1.5", width)}>
          <span data-line className="block h-full rounded-full bg-ink-900/12" />
        </span>
      ))}
    </div>
  );
}

/** A row of pages filling in, one after another. */
function SketchPages() {
  return (
    <div className="flex gap-2">
      {[0, 1, 2, 3].map((i) => (
        <span
          key={i}
          data-page
          className="relative aspect-[4/5] w-full max-w-14 overflow-hidden rounded-[4px] bg-paper-100 ring-1 ring-inset ring-accent-900/10"
        >
          <span
            data-page-fill
            className="absolute inset-x-1.5 top-1.5 bottom-3 rounded-[2px] bg-linear-to-b from-accent-100 to-magic-100"
          />
          <span className="absolute inset-x-2 bottom-1.5 h-0.5 rounded-full bg-ink-900/10" />
        </span>
      ))}
    </div>
  );
}

/** A page being read, a soft band moving down it. */
function SketchScan() {
  return (
    <div className="relative h-14 overflow-hidden rounded-lg bg-paper-100 px-3 py-2.5 ring-1 ring-inset ring-accent-900/8">
      <div className="space-y-2">
        {["w-[88%]", "w-[72%]", "w-[80%]"].map((width, i) => (
          <span key={i} className={cn("block h-1.5 rounded-full bg-ink-900/10", width)} />
        ))}
      </div>
      <span
        data-scan
        className="absolute inset-x-0 top-0 h-3 bg-linear-to-b from-transparent via-magic-300/35 to-transparent"
      />
    </div>
  );
}
