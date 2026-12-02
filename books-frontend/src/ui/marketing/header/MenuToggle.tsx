"use client";

import { useRef } from "react";
import { cn } from "../../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";

/**
 * Table of Contents trigger: three uneven "lines of text" (like a page in a
 * picture book) that fold into an X when the sheet opens. 44×44 touch target.
 */
export function MenuToggle({
  open,
  onToggle,
  controls,
  className,
}: {
  open: boolean;
  onToggle: () => void;
  controls: string;
  className?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const tl = useRef<gsap.core.Timeline | null>(null);

  useGSAP(
    () => {
      tl.current = gsap
        .timeline({ paused: true, defaults: { duration: 0.32, ease: "power3.inOut" } })
        .to("[data-line='mid']", { scaleX: 0, autoAlpha: 0, duration: 0.18 }, 0)
        .to("[data-line='top']", { y: 6, rotate: 45, width: 20 }, 0.04)
        .to("[data-line='bot']", { y: -6, rotate: -45, width: 20 }, 0.04);
    },
    { scope: ref },
  );

  useGSAP(
    () => {
      const t = tl.current;
      if (!t) return;
      if (prefersReducedMotion()) t.progress(open ? 1 : 0).pause();
      else if (open) t.timeScale(1).play();
      else t.timeScale(1.25).reverse();
    },
    { dependencies: [open], scope: ref },
  );

  return (
    <button
      ref={ref}
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={controls}
      aria-label={open ? "Close contents" : "Open contents"}
      className={cn(
        "relative inline-flex size-11 items-center justify-center rounded-xl text-ink-800 transition-colors hover:bg-ink-900/[0.05] hover:text-ink-900",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900",
        className,
      )}
    >
      <span aria-hidden className="relative flex h-3.5 w-5 flex-col justify-between">
        <span data-line="top" className="block h-[2px] w-5 origin-center rounded-full bg-current" />
        <span data-line="mid" className="block h-[2px] w-3 origin-left rounded-full bg-current" />
        <span data-line="bot" className="block h-[2px] w-4 origin-center rounded-full bg-current" />
      </span>
    </button>
  );
}
