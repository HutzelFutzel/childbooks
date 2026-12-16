"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type MouseEvent, type Ref } from "react";
import { Sparkles } from "lucide-react";
import { useSparksStore, type QueuedArrival } from "../../../state/sparksStore";
import { arrivalAnnouncement } from "../../../core/billing/sparkArrivals";
import { AnimatedNumber } from "../../components/AnimatedNumber";
import { Skeleton } from "../../components/Skeleton";
import { cn } from "../../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { ARRIVAL, DURATION, EDIT_TONE, GSAP_EASE, GSAP_EASE_TRAVEL } from "../../guide/motion";
import { dockDivider, dockItem, dockItemOpen } from "../chrome";

const LABEL_GAP = 6;
/** An arrival queued longer ago than this (on a page without this pill) is not played late. */
const ARRIVAL_STALE_MS = 20_000;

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
 * **Sparks arriving** (docs/MOTION.md) is driven by the wallet's ledger, not
 * the balance, so every source plays (a purchase, a gift, a grant, a refund)
 * even when a page was charged at the same moment. One calm sequence: a "+N"
 * chip rises in, is held, then goes into the balance while it counts up (or
 * the pill folds, when quiet), and the coral settle ring closes it around ✦.
 * A click on the pill finishes it at once.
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
  const next = useSparksStore((s) => s.arrivals[0] ?? null);
  const arrivalShown = useSparksStore((s) => s.arrivalShown);

  const wrapRef = useRef<HTMLSpanElement>(null);
  const outerRef = useRef<HTMLSpanElement>(null);
  const innerRef = useRef<HTMLSpanElement>(null);
  const numberRef = useRef<HTMLSpanElement>(null);
  const chipRef = useRef<HTMLSpanElement>(null);
  const ringRef = useRef<HTMLSpanElement>(null);
  const timeline = useRef<gsap.core.Timeline | null>(null);
  const placed = useRef(false);

  // ---- Sparks arriving ---------------------------------------------------------
  const [playing, setPlaying] = useState<QueuedArrival | null>(null);
  /** The chip is on stage (rising, held, travelling). */
  const [chip, setChip] = useState(false);
  /** The balance shown while the chip is held: the count starts when it goes in. */
  const [frozen, setFrozen] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");

  // Take the next arrival off the queue once the balance is known.
  useEffect(() => {
    if (playing || !next || loading) return;
    if (Date.now() - next.queuedAt > ARRIVAL_STALE_MS) {
      arrivalShown(next.id);
      return;
    }
    setPlaying(next);
    setChip(true);
    setFrozen(quiet ? null : Math.min(balance, next.balanceBefore));
    setAnnouncement(arrivalAnnouncement(next));
  }, [next, playing, loading, quiet, balance, arrivalShown]);

  // Mark it shown if the pill goes away mid-sequence, so it never replays.
  const playingId = useRef<string | null>(null);
  playingId.current = playing?.id ?? null;
  useEffect(
    () => () => {
      if (playingId.current) arrivalShown(playingId.current);
    },
    [arrivalShown],
  );

  useGSAP(
    () => {
      if (!playing) return;
      const chipEl = chipRef.current;
      const ring = ringRef.current;
      const id = playing.id;
      const done = () => {
        timeline.current = null;
        setChip(false);
        setFrozen(null);
        setPlaying(null);
        arrivalShown(id);
      };
      const tl = gsap.timeline({ onComplete: done });
      timeline.current = tl;
      if (prefersReducedMotion()) {
        // The still version: chip and ring shown together, crossfaded in and out.
        tl.add(() => setFrozen(null))
          .fromTo([chipEl, ring], { autoAlpha: 0 }, { autoAlpha: 1, duration: DURATION.fast, ease: GSAP_EASE })
          .to([chipEl, ring], { autoAlpha: 0, duration: DURATION.fast, ease: GSAP_EASE }, `+=${ARRIVAL.reducedHold}`);
        return;
      }
      // Rise in, about 8px, at the base speed.
      tl.fromTo(chipEl, { y: 8, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: DURATION.base, ease: GSAP_EASE });
      // Held, then into the balance: the count runs while the chip travels.
      tl.add(() => setFrozen(null), `+=${ARRIVAL.hold}`);
      const number = numberRef.current;
      if (!quiet && number && chipEl) {
        const from = chipEl.getBoundingClientRect();
        const to = number.getBoundingClientRect();
        const dx = to.left + to.width / 2 - (from.left + from.width / 2);
        tl.to(chipEl, { x: dx, scale: 0.6, autoAlpha: 0, duration: DURATION.slow, ease: GSAP_EASE_TRAVEL }, "<");
      } else {
        tl.to(chipEl, { autoAlpha: 0, duration: DURATION.base, ease: GSAP_EASE }, "<");
      }
      // The chip leaves the stage (the pill closes over it), and the ring settles.
      tl.add(() => setChip(false));
      tl.fromTo(ring, { autoAlpha: 0, scale: 0.8 }, { autoAlpha: 1, scale: 1, duration: DURATION.fast, ease: GSAP_EASE }, "<");
      tl.to(ring, { autoAlpha: 0, duration: DURATION.base, ease: GSAP_EASE }, `+=${DURATION.settle}`);
    },
    { scope: wrapRef, dependencies: [playing?.id] },
  );

  // The reader always wins: a click finishes the running sequence at once.
  const [finish, setFinish] = useState(0);
  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (timeline.current) {
      timeline.current.progress(1);
      setFinish((n) => n + 1);
    }
    triggerProps.onClick?.(e);
  };

  const shownBalance = frozen ?? balance;
  const chipNode = chip && playing ? (
    <span ref={chipRef} className={cn("inline-block font-semibold tabular-nums text-magic-700 opacity-0", !quiet && "ml-1")}>
      +{playing.amount.toLocaleString()}
    </span>
  ) : null;

  const label: Label | null = !quiet
    ? {
        key: "balance",
        node: loading ? (
          <Skeleton className="h-4 w-7" rounded="full" />
        ) : (
          <>
            <span ref={numberRef} className="inline-block">
              <AnimatedNumber value={shownBalance} finish={finish} className="tabular-nums" />
            </span>
            {chipNode}
          </>
        ),
      }
    : chipNode
      ? { key: "arrival", node: chipNode }
      : low
        ? { key: "low", node: "Top up" }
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
      duration: DURATION.slow,
      ease: GSAP_EASE,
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
    gsap.to(outer, { ...to, duration: expanded ? DURATION.slow : DURATION.base, ease: GSAP_EASE_TRAVEL, overwrite: "auto" });
  }, [expanded, staged?.key]);

  // Follow the label while it is open and its text changes width (a count
  // going up, the chip coming and going, the skeleton turning into a number).
  useEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    const ro = new ResizeObserver(() => {
      if (!expanded) return;
      if (prefersReducedMotion()) gsap.set(outer, { width: inner.offsetWidth });
      else gsap.to(outer, { width: inner.offsetWidth, duration: DURATION.base, ease: GSAP_EASE, overwrite: "auto" });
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
        onClick={onClick}
        title={title}
        className={cn(
          dockItem,
          "gap-0 px-2",
          open && dockItemOpen,
          low && !chip && "bg-accent-50 text-accent-800 ring-1 ring-inset ring-accent-200 hover:bg-accent-100",
        )}
      >
        <span className="sr-only">{loading ? "Sparks" : `Sparks balance: ${balance.toLocaleString()}`}</span>
        <span className="relative inline-flex shrink-0">
          <Sparkles
            aria-hidden
            className={cn("size-4 shrink-0 transition-colors duration-300", low && !chip ? "text-accent-600" : "text-magic-500")}
          />
          <span
            ref={ringRef}
            aria-hidden
            className="pointer-events-none absolute -inset-1 rounded-full border-2 opacity-0"
            style={{ borderColor: EDIT_TONE.landed }}
          />
        </span>
        <span ref={outerRef} aria-hidden className="inline-block overflow-hidden whitespace-nowrap">
          <span
            ref={innerRef}
            className={cn("inline-flex items-center", staged?.key === "low" && "font-semibold")}
          >
            {staged?.node}
          </span>
        </span>
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
    </span>
  );
}
