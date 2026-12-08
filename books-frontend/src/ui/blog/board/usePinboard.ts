"use client";

import type { MouseEvent, PointerEvent, RefObject } from "react";
import { GSAP_BREAKPOINTS, ScrollTrigger, gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";

/**
 * The chalkboard's shared GSAP choreography, for any element holding pinned
 * papers (`[data-pin]` with `[data-magnet]`s and a `data-tilt`) and chalk
 * (`[data-chalk-write]` lettering, `[data-chalk-draw]` strokes).
 *
 * - Chalk lettering is written on left to right; chalk strokes draw on.
 * - Papers already on screen are never hidden (that would flash after
 *   hydration): they swing into their tilt from a bigger lean and their
 *   magnets click down. Papers further down are pinned in batches as they
 *   scroll into view.
 * - Hover (mouse/pen) lifts a paper off the slate and swings it level on its
 *   magnet; a click on its link lifts the magnet off as the page changes.
 *
 * Everything is skipped under `prefers-reduced-motion`.
 */
export function usePinboard(scope: RefObject<HTMLElement | null>) {
  const { contextSafe } = useGSAP(
    () => {
      const root = scope.current;
      if (!root) return;
      const mm = gsap.matchMedia();
      mm.add(`${GSAP_BREAKPOINTS.desktop}, ${GSAP_BREAKPOINTS.mobile}`, () => {
        const fold = window.innerHeight * 0.92;
        const above = (el: Element) => el.getBoundingClientRect().top < fold;

        // Chalk: written and drawn where it is on screen, else when it arrives.
        gsap.utils.toArray<HTMLElement>("[data-chalk-write]", root).forEach((el) => {
          gsap.fromTo(
            el,
            { clipPath: "inset(-25% 100% -25% 0)" },
            {
              clipPath: "inset(-25% 0% -25% 0)",
              duration: 0.9,
              ease: "power1.inOut",
              scrollTrigger: above(el) ? undefined : { trigger: el, start: "top 88%", once: true },
            },
          );
        });
        gsap.utils.toArray<SVGElement>("[data-chalk-draw]", root).forEach((el, i) => {
          gsap.from(el, {
            drawSVG: "0%",
            duration: 0.6,
            delay: above(el) ? 0.5 + (i % 6) * 0.08 : 0.2,
            ease: "power1.inOut",
            scrollTrigger: above(el) ? undefined : { trigger: el, start: "top 90%", once: true },
          });
        });

        const cards = gsap.utils.toArray<HTMLElement>("[data-pin]", root).filter((c) => c.offsetParent);
        const onScreen = cards.filter(above);
        const later = cards.filter((c) => !onScreen.includes(c));

        onScreen.forEach((card, i) => {
          const tilt = Number(card.dataset.tilt) || 0;
          gsap.from(card, {
            rotation: tilt + (tilt < 0 ? -7 : 7),
            y: -10,
            duration: 1.5,
            delay: 0.15 + i * 0.07,
            ease: "elastic.out(1, 0.35)",
          });
          gsap.from(card.querySelectorAll("[data-magnet]"), {
            scale: 1.8,
            y: -14,
            autoAlpha: 0,
            duration: 0.45,
            delay: 0.1 + i * 0.07,
            ease: "back.out(3)",
          });
        });

        if (later.length) {
          // Opacity only: `visibility: hidden` would drop these links from the tab order.
          gsap.set(later, { opacity: 0, y: -50, rotation: (_i, el: HTMLElement) => (Number(el.dataset.tilt) || 0) + 8 });
          ScrollTrigger.batch(later, {
            start: "top 92%",
            once: true,
            onEnter: (batch) => {
              gsap.to(batch, {
                opacity: 1,
                y: 0,
                rotation: (_i, el: HTMLElement) => Number(el.dataset.tilt) || 0,
                duration: 0.9,
                ease: "back.out(1.5)",
                stagger: 0.09,
              });
              gsap.from(
                batch.flatMap((el) => [...(el as HTMLElement).querySelectorAll("[data-magnet]")]),
                { scale: 1.8, y: -14, autoAlpha: 0, duration: 0.45, delay: 0.3, stagger: 0.09, ease: "back.out(3)" },
              );
            },
          });
        }
      });
    },
    { scope },
  );

  const lift = contextSafe((card: HTMLElement, on: boolean) => {
    const tilt = Number(card.dataset.tilt) || 0;
    gsap.to(card, {
      rotation: on ? tilt * 0.1 : tilt,
      y: on ? -7 : 0,
      scale: on ? 1.025 : 1,
      duration: on ? 1.1 : 0.9,
      ease: "elastic.out(1, 0.42)",
      overwrite: "auto",
    });
  });

  const unpin = contextSafe((card: HTMLElement) => {
    gsap.to(card.querySelectorAll("[data-magnet]"), { y: -22, scale: 1.25, autoAlpha: 0, duration: 0.3, ease: "power2.out" });
    gsap.to(card, { y: -12, scale: 1.04, rotation: 0, duration: 0.35, ease: "power2.out", overwrite: "auto" });
  });

  const cardFrom = (target: EventTarget | null) =>
    target instanceof Element ? target.closest<HTMLElement>("[data-pin]") : null;
  const hoverable = (e: PointerEvent) => e.pointerType !== "touch" && !prefersReducedMotion();

  /** Spread onto the scope element: delegated hover + click for every pinned paper. */
  return {
    onPointerOver: (e: PointerEvent) => {
      const card = cardFrom(e.target);
      if (!card || card.hasAttribute("data-static") || !hoverable(e) || card.contains(e.relatedTarget as Node | null)) return;
      lift(card, true);
    },
    onPointerOut: (e: PointerEvent) => {
      const card = cardFrom(e.target);
      if (!card || card.hasAttribute("data-static") || !hoverable(e) || card.contains(e.relatedTarget as Node | null)) return;
      lift(card, false);
    },
    onClick: (e: MouseEvent) => {
      if (!(e.target instanceof Element)) return;
      const link = e.target.closest("a[data-pin-link]");
      const card = link && cardFrom(link);
      if (card && !prefersReducedMotion()) unpin(card);
    },
  };
}
