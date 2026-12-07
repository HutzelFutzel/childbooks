"use client";

import { useRef, useState } from "react";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { formatMoney } from "../format";

/**
 * A money amount that rolls to its next value instead of jumping.
 *
 * React renders the first value (so the server HTML carries the real price for
 * crawlers and no-JS readers); later values are written straight to the text
 * node by the tween, so GSAP never fights React's reconciliation. A rise gets a
 * small lift, a fall a small settle, so the direction of a change is felt
 * without reading the digits.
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
  const [initial] = useState(() => formatMoney(value, currency));

  useGSAP(
    () => {
      const el = ref.current;
      if (!el) return;
      const from = shown.current;
      // A currency switch is a different number, not a change in price: no roll.
      if (value === from || shownCurrency.current !== currency || prefersReducedMotion()) {
        shown.current = value;
        shownCurrency.current = currency;
        el.textContent = formatMoney(value, currency);
        return;
      }
      const counter = { n: from };
      const tween = gsap.to(counter, {
        n: value,
        duration: 0.7,
        ease: "power3.out",
        onUpdate: () => {
          shown.current = counter.n;
          el.textContent = formatMoney(Math.round(counter.n * 100) / 100, currency);
        },
        onComplete: () => {
          shown.current = value;
          el.textContent = formatMoney(value, currency);
        },
      });
      const lift = gsap.fromTo(
        el,
        { y: value > from ? 10 : -10 },
        { y: 0, duration: 0.6, ease: "back.out(2.4)" },
      );
      return () => {
        tween.kill();
        lift.kill();
      };
    },
    { dependencies: [value, currency] },
  );

  return (
    <span
      ref={ref}
      aria-live={ariaLive}
      className={className}
      style={{ display: "inline-block", fontVariantNumeric: "tabular-nums" }}
      suppressHydrationWarning
    >
      {initial}
    </span>
  );
}
