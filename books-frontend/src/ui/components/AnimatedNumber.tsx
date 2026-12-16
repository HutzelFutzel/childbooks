"use client";

import { useEffect, useRef, useState } from "react";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { DURATION, GSAP_EASE } from "../guide/motion";

const format = (n: number) => Math.round(n).toLocaleString();

/**
 * A number that counts up with GSAP when it grows (Sparks arriving, a top-up
 * landing) and simply updates when it shrinks — animating every deduction
 * would turn a balance into a meter the reader watches drain. The count is
 * the whole motion: one calm curve, no pop (docs/MOTION.md).
 *
 * React renders the first value once; later values are written straight to
 * the text node so the tween never fights React's reconciliation.
 */
export function AnimatedNumber({
  value,
  className,
  countDown = false,
  finish = 0,
}: {
  value: number;
  className?: string;
  /** Also animate decreases. Off by default. */
  countDown?: boolean;
  /** Change it to land a running count at once (the reader tapped). */
  finish?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  const tween = useRef<gsap.core.Tween | null>(null);
  const [initial] = useState(() => format(value));

  useGSAP(
    () => {
      const el = ref.current;
      if (!el) return;
      tween.current?.kill();
      tween.current = null;
      const from = shown.current;
      const grows = value > from;
      if (value === from) {
        el.textContent = format(value);
        return;
      }
      if (prefersReducedMotion() || (!grows && !countDown)) {
        shown.current = value;
        el.textContent = format(value);
        return;
      }
      const counter = { n: from };
      tween.current = gsap.to(counter, {
        n: value,
        // Longer for a bigger jump, never longer than the settle.
        duration: Math.min(DURATION.settle, DURATION.slow + Math.abs(value - from) / 500),
        ease: GSAP_EASE,
        onUpdate: () => {
          shown.current = counter.n;
          el.textContent = format(counter.n);
        },
        onComplete: () => {
          shown.current = value;
          el.textContent = format(value);
        },
      });
    },
    { dependencies: [value, countDown] },
  );

  useEffect(() => {
    if (finish > 0) tween.current?.progress(1);
  }, [finish]);

  return (
    <span ref={ref} className={className} style={{ display: "inline-block" }} suppressHydrationWarning>
      {initial}
    </span>
  );
}
