"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type Ref } from "react";
import { Sparkles } from "lucide-react";
import { useSparksStore } from "../../../state/sparksStore";
import { AnimatedNumber } from "../../components/AnimatedNumber";
import { Skeleton } from "../../components/Skeleton";
import { cn } from "../../lib/cn";
import { gsap, prefersReducedMotion } from "../../lib/gsap";
import { dockDivider, dockItem, dockItemOpen } from "../chrome";

/** How long a "+40" stays out before folding back to the icon. */
const ARRIVAL_MS = 2800;
const LABEL_GAP = 6;

type Label = { key: string; node: React.ReactNode };

/**
 * The Sparks item of the account dock.
 *
 * `full` (library, landing page — where people plan): ✦ and the balance.
 *
 * `quiet` (inside a book — where people create): just the ✦, so nobody
 * watches a meter drain while their book is drawn. It opens up only when the
 * news is good or actionable:
 *   - Sparks arrive  → "+40" for a moment, then folds back;
 *   - not enough for the next page → amber "Top up", until it's fixed.
 * The full balance is always one click away in the Sparks menu.
 *
 * Every width change is a measured GSAP tween of the label (the capsule
 * simply follows), and the item itself unfolds from zero width when it first
 * appears, so nothing in the bar ever jumps.
 */
export function DockSparks({
  quiet,
  open,
  low,
  triggerProps,
}: {
  quiet: boolean;
  open: boolean;
  low: boolean;
  triggerProps: ButtonHTMLAttributes<HTMLButtonElement> & { ref: Ref<HTMLButtonElement> };
}) {
  const balance = useSparksStore((s) => s.balance);
  const loading = useSparksStore((s) => s.loading);

  const wrapRef = useRef<HTMLSpanElement>(null);
  const outerRef = useRef<HTMLSpanElement>(null);
  const innerRef = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);

  // Sparks arriving: glint the ✦ (both modes) and, when quiet, show "+N".
  const [glint, setGlint] = useState(0);
  const [arrival, setArrival] = useState<number | null>(null);
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (loading) return;
    const before = last.current;
    last.current = balance;
    if (before === null || balance <= before) return;
    setGlint((g) => g + 1);
    setArrival((a) => (a ?? 0) + (balance - before));
  }, [balance, loading]);
  useEffect(() => {
    if (arrival === null) return;
    const t = window.setTimeout(() => setArrival(null), ARRIVAL_MS);
    return () => window.clearTimeout(t);
  }, [arrival]);

  const label: Label | null = !quiet
    ? {
        key: "balance",
        node: loading ? (
          <Skeleton className="h-4 w-7" rounded="full" />
        ) : (
          <AnimatedNumber value={balance} className="tabular-nums" />
        ),
      }
    : low
      ? { key: "low", node: "Top up" }
      : arrival !== null
        ? { key: "arrival", node: <span className="tabular-nums">+{arrival.toLocaleString()}</span> }
        : null;

  // Keep the last label on stage while it folds away, so it doesn't vanish
  // before the width has closed over it.
  const lastLabel = useRef<Label | null>(label);
  if (label) lastLabel.current = label;
  const staged = label ?? lastLabel.current;
  const expanded = label !== null;

  // Unfold from nothing when the item first appears.
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || prefersReducedMotion()) return;
    gsap.from(wrap, {
      width: 0,
      autoAlpha: 0,
      duration: 0.45,
      ease: "power3.out",
      clearProps: "width,opacity,visibility",
    });
  }, []);

  // Open, close or re-fit the label: tween to the measured width.
  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    const to = {
      width: expanded ? inner.offsetWidth : 0,
      marginLeft: expanded ? LABEL_GAP : 0,
      autoAlpha: expanded ? 1 : 0,
    };
    if (!placed.current || prefersReducedMotion()) {
      placed.current = true;
      gsap.set(outer, to);
      return;
    }
    gsap.to(outer, { ...to, duration: expanded ? 0.45 : 0.4, ease: "power3.inOut", overwrite: "auto" });
  }, [expanded, staged?.key]);

  // Follow the label while it is open and its text changes width (a count
  // going up, the skeleton turning into a number, a font swapping in).
  useEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    const ro = new ResizeObserver(() => {
      if (!expanded) return;
      gsap.to(outer, { width: inner.offsetWidth, duration: 0.25, ease: "power2.out", overwrite: "auto" });
    });
    ro.observe(inner);
    return () => ro.disconnect();
  }, [expanded]);

  const title = loading
    ? "Your Sparks"
    : `${balance.toLocaleString()} Sparks${low ? " — running low" : ""}`;

  return (
    <span ref={wrapRef} data-dock-sparks className="inline-flex shrink-0 items-center gap-px overflow-hidden">
      <span aria-hidden className={dockDivider} />
      <button
        {...triggerProps}
        title={title}
        className={cn(
          dockItem,
          "gap-0 px-2",
          open && dockItemOpen,
          low && "bg-accent-50 text-accent-800 ring-1 ring-inset ring-accent-200 hover:bg-accent-100",
        )}
      >
        <span className="sr-only">{loading ? "Sparks" : `Sparks balance: ${balance.toLocaleString()}`}</span>
        <Sparkles
          key={glint}
          aria-hidden
          className={cn(
            "size-4 shrink-0 transition-colors duration-300",
            low ? "text-accent-600" : "text-magic-500",
            glint > 0 && "animate-glint",
          )}
        />
        <span ref={outerRef} aria-hidden className="inline-block overflow-hidden whitespace-nowrap">
          <span
            ref={innerRef}
            className={cn(
              "inline-flex items-center",
              staged?.key === "arrival" && "font-semibold text-magic-700",
              staged?.key === "low" && "font-semibold",
            )}
          >
            {staged?.node}
          </span>
        </span>
      </button>
    </span>
  );
}
