"use client";

import { useRef, useState } from "react";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";

const format = (n: number) => Math.round(n).toLocaleString();

/**
 * A number that counts up with GSAP when it grows (Sparks arriving, a top-up
 * landing) and simply updates when it shrinks — animating every deduction
 * would turn a balance into a meter the reader watches drain.
 *
 * React renders the first value once; later values are written straight to
 * the text node so the tween never fights React's reconciliation.
 */
export function AnimatedNumber({
  value,
  className,
  countDown = false,
}: {
  value: number;
  className?: string;
  /** Also animate decreases. Off by default. */
  countDown?: boolean;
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
        duration: Math.min(1.4, 0.45 + Math.abs(value - from) / 500),
        ease: "power2.out",
        onUpdate: () => {
          shown.current = counter.n;
          el.textContent = format(counter.n);
        },
        onComplete: () => {
          shown.current = value;
          el.textContent = format(value);
        },
      });
      if (grows) {
        gsap.fromTo(el, { scale: 1.12 }, { scale: 1, duration: 0.6, ease: "elastic.out(1, 0.5)" });
      }
    },
    { dependencies: [value, countDown] },
  );

  return (
    <span ref={ref} className={className} style={{ display: "inline-block" }} suppressHydrationWarning>
      {initial}
    </span>
  );
}
