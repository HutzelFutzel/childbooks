"use client";

import { useRef, useState } from "react";
import { cn } from "../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { formatMoney } from "../pricing/format";

/**
 * A money amount that rolls to its next value instead of jumping. The one
 * price animation of the site: the plan cards (Monthly ↔ Yearly) and the
 * pricing page's book calculator both use it.
 *
 * A change slips the old figure out and brings the new one in from the other
 * side while the digits count over: up for a rise, down for a fall, so the
 * direction is felt without reading the numbers. When values arrive faster
 * than that (dragging the calculator's slider) it doesn't slip again; it keeps
 * counting from wherever it is with a small lift, so it never flickers.
 *
 * React renders the first value (so the server HTML carries the real price for
 * crawlers and no-JS readers); later values are written straight to the text
 * node by the tween, so GSAP never fights React's reconciliation.
 */
export function RollingPrice({
  value,
  currency,
  className,
  "aria-live": ariaLive,
}: {
  value: number;
  currency: string;
  className?: string;
  "aria-live"?: "polite" | "off";
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  const shownCurrency = useRef(currency);
  const rolling = useRef(false);
  const [initial] = useState(() => formatMoney(value, currency));

  useGSAP(
    () => {
      const el = ref.current;
      if (!el) return;
      const from = shown.current;
      const write = (n: number) => {
        el.textContent = formatMoney(Math.round(n * 100) / 100, currency);
      };
      // A currency switch is a different number, not a change in price: no roll.
      if (value === from || shownCurrency.current !== currency || prefersReducedMotion()) {
        shown.current = value;
        shownCurrency.current = currency;
        rolling.current = false;
        gsap.set(el, { clearProps: "transform,opacity,visibility" });
        write(value);
        return;
      }

      const dir = value > from ? 1 : -1;
      const counter = { n: from };
      const count = {
        n: value,
        duration: 0.6,
        ease: "power3.out",
        onUpdate: () => {
          shown.current = counter.n;
          write(counter.n);
        },
        onComplete: () => {
          shown.current = value;
          rolling.current = false;
          write(value);
        },
      };

      const tl = gsap.timeline();
      if (rolling.current) {
        // Interrupted mid-roll: carry on from the figure on screen.
        tl.fromTo(el, { yPercent: 18 * dir, autoAlpha: 1 }, { yPercent: 0, duration: 0.45, ease: "power2.out" })
          .to(counter, count, 0);
      } else {
        tl.to(el, { yPercent: -60 * dir, autoAlpha: 0, duration: 0.16, ease: "power2.in" })
          .set(el, { yPercent: 60 * dir })
          .to(el, { yPercent: 0, autoAlpha: 1, duration: 0.5, ease: "back.out(1.8)" })
          .to(counter, count, "<");
      }
      rolling.current = true;
      return () => {
        tl.kill();
      };
    },
    { dependencies: [value, currency] },
  );

  return (
    <span className="inline-block overflow-hidden pb-1 align-bottom">
      <span
        ref={ref}
        aria-live={ariaLive}
        className={cn("inline-block tabular-nums", className)}
        suppressHydrationWarning
      >
        {initial}
      </span>
    </span>
  );
}
