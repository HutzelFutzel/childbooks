"use client";

/**
 * A card body that folds away under its title and opens again. Used when two
 * things share the space above the field (a question the guide asked, and the
 * person the reader picked): one is open, the other is its title strip,
 * always in view and a tap away. Nothing is ever hidden without a trace.
 *
 * The folded body stays mounted, so what was typed or picked in it is kept,
 * but it is `inert`: it can't be tabbed into, read out or answered by Enter
 * while folded.
 *
 * GSAP, one curve, base speed; reduced motion snaps to the end state.
 */
import { useRef, type ReactNode } from "react";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { DURATION, GSAP_EASE, GSAP_EASE_EXIT } from "../motion";

export function Fold({ open, children, id }: { open: boolean; children: ReactNode; id?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useGSAP(
    () => {
      const el = ref.current;
      if (!el) return;
      const instant = first.current || prefersReducedMotion();
      first.current = false;
      gsap.killTweensOf(el);
      if (open) {
        gsap.set(el, { display: "block" });
        if (instant) {
          gsap.set(el, { height: "auto", opacity: 1, y: 0, clearProps: "overflow" });
          return;
        }
        gsap.fromTo(
          el,
          { height: el.offsetHeight, opacity: 0, y: -4, overflow: "hidden" },
          {
            height: "auto",
            opacity: 1,
            y: 0,
            duration: DURATION.base,
            ease: GSAP_EASE,
            clearProps: "height,transform,overflow",
          },
        );
        return;
      }
      if (instant) {
        gsap.set(el, { height: 0, opacity: 0, display: "none" });
        return;
      }
      gsap.set(el, { overflow: "hidden" });
      gsap.to(el, {
        height: 0,
        opacity: 0,
        y: -4,
        duration: DURATION.fast + 0.06,
        ease: GSAP_EASE_EXIT,
        onComplete: () => {
          gsap.set(el, { display: "none" });
        },
      });
    },
    { dependencies: [open], scope: ref },
  );
  return (
    <div ref={ref} id={id} inert={!open} aria-hidden={!open}>
      {children}
    </div>
  );
}
