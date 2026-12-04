"use client";

import { forwardRef, useImperativeHandle, useRef, type ReactNode } from "react";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";

/** What the dialog asks of a skin once sign-in has worked. */
export interface SkinHandle {
  /** Play the success moment; resolves when the dialog may close. */
  celebrate: () => Promise<void>;
}

const DESKTOP = "(min-width: 1024px)";

/**
 * Concept A, "the book opens", for a guest keeping their book.
 *
 * Desktop: an open spread. The guest's own cover lies over the right-hand page
 * and swings open on its hinge; its inside becomes the left page (the pitch)
 * and the form is revealed underneath. On success the cover closes over the
 * form again: the book is theirs now.
 *
 * Phones: one page, the cover small at the top, a quick staggered entrance.
 * Reduced motion: everything starts where it ends.
 */
export const BookSpread = forwardRef<
  SkinHandle,
  { cover: ReactNode; pitch: ReactNode; children: ReactNode }
>(function BookSpread({ cover, pitch, children }, ref) {
  const root = useRef<HTMLDivElement>(null);
  const leaf = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const reduce = prefersReducedMotion();
      const desktop = window.matchMedia(DESKTOP).matches;
      if (desktop) {
        if (reduce) {
          gsap.set(leaf.current, { rotateY: -180 });
          return;
        }
        gsap
          .timeline({ delay: 0.25 })
          .fromTo(leaf.current, { rotateY: 0 }, { rotateY: -180, duration: 1.15, ease: "power3.inOut" })
          .from("[data-book-form] > *", { y: 12, autoAlpha: 0, duration: 0.45, stagger: 0.05, ease: "power2.out" }, 0.55);
        return;
      }
      if (reduce) return;
      gsap
        .timeline()
        .from("[data-book-mini]", { y: 16, rotate: -6, autoAlpha: 0, duration: 0.6, ease: "back.out(1.8)" })
        .from("[data-book-form] > *", { y: 10, autoAlpha: 0, duration: 0.4, stagger: 0.04, ease: "power2.out" }, 0.1);
    },
    { scope: root },
  );

  useImperativeHandle(ref, () => ({
    celebrate: () =>
      new Promise<void>((resolve) => {
        if (prefersReducedMotion() || !root.current) return resolve();
        if (window.matchMedia(DESKTOP).matches) {
          gsap
            .timeline({ onComplete: () => resolve() })
            .to(leaf.current, { rotateY: 0, duration: 0.6, ease: "power3.inOut" })
            .to(root.current, { scale: 1.02, duration: 0.15, yoyo: true, repeat: 1, ease: "power2.out" });
        } else {
          gsap.to(root.current.querySelector("[data-book-mini]"), {
            keyframes: [{ scale: 1.15, rotate: 4 }, { scale: 1, rotate: 0 }],
            duration: 0.5,
            ease: "power2.out",
            onComplete: () => resolve(),
          });
        }
      }),
  }));

  return (
    <div ref={root} className="p-2 sm:p-4 lg:p-6">
      <div className="relative" style={{ perspective: "2400px" }}>
        <div aria-hidden className="absolute inset-x-8 -bottom-5 hidden h-10 rounded-[50%] bg-ink-900/20 blur-2xl lg:block" />
        <div className="relative rounded-3xl bg-canvas shadow-lifted lg:grid lg:grid-cols-2 lg:rounded-none lg:bg-transparent lg:shadow-none">
          {/* Desktop left page: under the opened cover, whose inside is drawn on the leaf. */}
          <div aria-hidden className="hidden rounded-l-2xl bg-[linear-gradient(90deg,#fdfbf7_82%,#efe8da)] lg:block" />

          <div className="p-5 sm:p-7 lg:min-h-[540px] lg:rounded-r-2xl lg:bg-[linear-gradient(90deg,#efe8da,#fdfbf7_16%)] lg:px-10 lg:py-11">
            {/* Phones and tablets: one page, the cover small at the top. */}
            <div className="mb-5 flex items-center gap-4 pr-8 lg:hidden">
              <div data-book-mini className="w-16 shrink-0">
                {cover}
              </div>
              <div className="min-w-0 text-sm text-ink-700">{pitch}</div>
            </div>
            <div data-book-form>{children}</div>
          </div>

          {/* The cover: front = the guest's book, back = the left page. */}
          <div
            ref={leaf}
            className="pointer-events-none absolute inset-y-0 left-1/2 z-20 hidden w-1/2 origin-left [transform-style:preserve-3d] lg:block"
          >
            <div className="absolute inset-0 flex items-center justify-center rounded-r-2xl bg-[linear-gradient(90deg,#e9dfcc,#f6efe2_12%)] px-14 [backface-visibility:hidden]">
              <div className="w-full max-w-[300px]">{cover}</div>
            </div>
            <div className="absolute inset-0 flex flex-col justify-center rounded-l-2xl bg-[linear-gradient(270deg,#efe8da,#fdfbf7_18%)] px-11 py-12 [backface-visibility:hidden] [transform:rotateY(180deg)]">
              {pitch}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
