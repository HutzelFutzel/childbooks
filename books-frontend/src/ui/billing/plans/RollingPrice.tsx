"use client";

import { useRef, useState } from "react";
import { cn } from "../../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { formatMoney } from "../../pricing/format";

/**
 * A price that rolls to its new figure: the old one slips up and out, the new
 * one rises into place while counting over from the old amount. React renders
 * the first value; later ones are written by the tween so the two never fight.
 */
export function RollingPrice({
  amount,
  currency,
  className,
}: {
  amount: number;
  currency: string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(amount);
  const [initial] = useState(() => formatMoney(amount, currency));

  useGSAP(
    () => {
      const el = ref.current;
      if (!el) return;
      const from = shown.current;
      shown.current = amount;
      if (from === amount || prefersReducedMotion()) {
        el.textContent = formatMoney(amount, currency);
        return;
      }
      const counter = { n: from };
      gsap
        .timeline()
        .to(el, { yPercent: -60, autoAlpha: 0, duration: 0.16, ease: "power2.in" })
        .set(el, { yPercent: 60 })
        .to(el, { yPercent: 0, autoAlpha: 1, duration: 0.5, ease: "back.out(1.8)" })
        .to(
          counter,
          {
            n: amount,
            duration: 0.55,
            ease: "power2.out",
            onUpdate: () => {
              el.textContent = formatMoney(counter.n, currency);
            },
            onComplete: () => {
              el.textContent = formatMoney(amount, currency);
            },
          },
          "<",
        );
    },
    { dependencies: [amount, currency] },
  );

  return (
    <span className="inline-block overflow-hidden pb-1 align-bottom">
      <span ref={ref} className={cn("inline-block tabular-nums", className)} suppressHydrationWarning>
        {initial}
      </span>
    </span>
  );
}
