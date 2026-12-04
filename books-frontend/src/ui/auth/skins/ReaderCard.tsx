"use client";

import { forwardRef, useImperativeHandle, useRef, type ReactNode } from "react";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import type { SkinHandle } from "./BookSpread";

/**
 * Concept C, "the library card", for signing in (and resetting a password, or
 * signing up without a guest book to keep).
 *
 * The dialog is a reader's card: paper, a perforated top edge, a mono header
 * with a card number. It rises in with a slight lean, follows a mouse a few
 * degrees (never on touch or with reduced motion), and on success an ink stamp
 * lands on it before the dialog closes.
 */
export const ReaderCard = forwardRef<
  SkinHandle,
  { kicker: ReactNode; number: string; stampTop: string; stampBottom: string; children: ReactNode }
>(function ReaderCard({ kicker, number, stampTop, stampBottom, children }, ref) {
  const root = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const stamp = useRef<HTMLDivElement>(null);
  const tilt = useRef<{ x: (v: number) => void; y: (v: number) => void } | null>(null);

  const { contextSafe } = useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from(card.current, {
        y: 36,
        rotateX: 14,
        rotate: -1.5,
        autoAlpha: 0,
        duration: 0.7,
        ease: "expo.out",
        clearProps: "rotate",
      });
      gsap.from("[data-card-body] > *", { y: 8, autoAlpha: 0, duration: 0.35, stagger: 0.04, delay: 0.15, ease: "power2.out" });
      if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
        tilt.current = {
          x: gsap.quickTo(card.current, "rotateX", { duration: 0.6, ease: "power3" }),
          y: gsap.quickTo(card.current, "rotateY", { duration: 0.6, ease: "power3" }),
        };
      }
    },
    { scope: root },
  );

  const onPointerMove = contextSafe((e: React.PointerEvent) => {
    if (!tilt.current || !card.current || e.pointerType !== "mouse") return;
    const b = card.current.getBoundingClientRect();
    tilt.current.y(((e.clientX - b.left) / b.width - 0.5) * 6);
    tilt.current.x(-((e.clientY - b.top) / b.height - 0.5) * 4);
  });
  const onPointerLeave = contextSafe(() => {
    tilt.current?.x(0);
    tilt.current?.y(0);
  });

  useImperativeHandle(ref, () => ({
    celebrate: () =>
      new Promise<void>((resolve) => {
        if (!stamp.current || !card.current) return resolve();
        if (prefersReducedMotion()) {
          gsap.set(stamp.current, { autoAlpha: 0.9, rotate: -12 });
          window.setTimeout(resolve, 450);
          return;
        }
        tilt.current = null;
        gsap
          .timeline({ onComplete: () => resolve() })
          .to(card.current, { rotateX: 0, rotateY: 0, duration: 0.2 })
          .fromTo(
            stamp.current,
            { scale: 2.4, rotate: -36, y: -40, autoAlpha: 0 },
            { scale: 1, rotate: -12, y: 0, autoAlpha: 0.9, duration: 0.3, ease: "power4.in" },
          )
          .to(card.current, { keyframes: [{ y: 5, scale: 0.99 }, { y: 0, scale: 1 }], duration: 0.3, ease: "power2.out" })
          .to({}, { duration: 0.45 });
      }),
  }));

  return (
    <div ref={root} className="p-2 sm:p-3" style={{ perspective: "1400px" }}>
      <div
        ref={card}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
        className="relative overflow-hidden rounded-3xl bg-[#fffaf0] shadow-lifted ring-1 ring-[#ead9b8]"
      >
        {/* Perforated top edge, like a card torn from a pad. */}
        <div
          aria-hidden
          className="h-3 bg-[radial-gradient(circle_at_6px_0,transparent_4px,#f3e4c7_4.5px)] bg-[length:12px_12px] bg-repeat-x"
        />
        <div className="flex items-baseline justify-between gap-3 border-b border-dashed border-[#d9c6a0] px-6 pb-3 pt-4 pr-14 font-mono text-[11px] uppercase tracking-[0.18em] text-[#8a7350]">
          <span className="truncate">{kicker}</span>
          <span className="shrink-0 tabular-nums">No. {number}</span>
        </div>
        <div data-card-body className="px-6 pb-6 pt-5">
          {children}
        </div>

        <div
          ref={stamp}
          aria-hidden
          className="pointer-events-none invisible absolute right-6 top-14 flex size-36 flex-col items-center justify-center rounded-full border-[5px] border-brand-600 text-brand-600 opacity-0 mix-blend-multiply shadow-[inset_0_0_0_3px_#fffaf0,inset_0_0_0_6px_var(--color-brand-600)]"
        >
          <span className="font-mono text-[10px] tracking-[0.24em]">{stampTop}</span>
          <span className="font-editorial text-lg font-semibold leading-tight">No. {number}</span>
          <span className="font-mono text-[10px] tracking-[0.18em]">{stampBottom}</span>
        </div>
      </div>
    </div>
  );
});
