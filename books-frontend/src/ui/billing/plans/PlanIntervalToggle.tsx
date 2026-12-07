"use client";

import { useRef, useState } from "react";
import type { BillingInterval } from "../../../core/config/plans";
import { cn } from "../../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";

/**
 * Monthly / Yearly switch for the plan screens outside the account (which uses
 * its own InkTabs). A paper thumb glides to the chosen side; the yearly side
 * carries the real saving ("Save 20%"), never a hard-coded figure.
 */
export function PlanIntervalToggle({
  value,
  onChange,
  savingLabel,
  className,
}: {
  value: BillingInterval;
  onChange: (interval: BillingInterval) => void;
  savingLabel: string | null;
  className?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  // Until the thumb is measured (server render, first paint) the chosen
  // button wears the paper itself, so the choice is never invisible.
  const [placed, setPlaced] = useState(false);
  const valueRef = useRef(value);
  valueRef.current = value;

  useGSAP(
    () => {
      const track = trackRef.current;
      const thumb = thumbRef.current;
      const target = track?.querySelector<HTMLElement>(`[data-interval="${value}"]`);
      if (!track || !thumb || !target) return;
      const place = { x: target.offsetLeft, width: target.offsetWidth };
      if (!placed || prefersReducedMotion()) {
        gsap.set(thumb, { ...place, autoAlpha: 1 });
        setPlaced(true);
        return;
      }
      gsap.to(thumb, { ...place, duration: 0.45, ease: "power3.out" });
    },
    { dependencies: [value, savingLabel], scope: trackRef },
  );

  // Padding changes at the `sm` breakpoint: keep the thumb under its button.
  useGSAP(
    () => {
      const track = trackRef.current;
      if (!track || typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(() => {
        const target = track.querySelector<HTMLElement>(`[data-interval="${valueRef.current}"]`);
        if (target && thumbRef.current && !gsap.isTweening(thumbRef.current))
          gsap.set(thumbRef.current, { x: target.offsetLeft, width: target.offsetWidth });
      });
      observer.observe(track);
      return () => observer.disconnect();
    },
    { scope: trackRef },
  );

  const options: { id: BillingInterval; label: string }[] = [
    { id: "month", label: "Monthly" },
    { id: "year", label: "Yearly" },
  ];

  return (
    <div
      ref={trackRef}
      role="group"
      aria-label="Billing period"
      className={cn("relative inline-flex items-center rounded-full bg-ink-100 p-1 shadow-inner", className)}
    >
      <span
        ref={thumbRef}
        aria-hidden
        className="invisible absolute top-1 bottom-1 left-0 rounded-full bg-white shadow-soft"
      />
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            data-interval={option.id}
            aria-pressed={selected}
            onClick={() => onChange(option.id)}
            className={cn(
              "relative inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 sm:px-5",
              selected ? "text-ink-900" : "text-ink-600 hover:text-ink-900",
              selected && !placed && "bg-white shadow-soft",
            )}
          >
            {option.label}
            {option.id === "year" && savingLabel && (
              <span className="rounded-full bg-success-50 px-2 py-0.5 text-xs font-bold text-success-700">
                {savingLabel}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
