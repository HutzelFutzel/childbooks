"use client";

import { useRef, type ReactNode } from "react";
import { SplitText } from "gsap/SplitText";
import { GSAP_BREAKPOINTS, ScrollTrigger, gsap, useGSAP } from "../lib/gsap";

if (typeof window !== "undefined") gsap.registerPlugin(SplitText);

/**
 * A client wrapper that choreographs server-rendered markup by data attributes,
 * so a page's copy stays in the HTML (crawlers, AI answer engines, no-JS) and
 * only the motion is client-side:
 *
 * - `data-split`    headline: words rise in one by one (SplitText keeps an
 *                   `aria-label` with the full text for screen readers).
 * - `data-rise`     fades up in document order after the headline.
 * - `data-draw`     SVG stroke inks itself in (DrawSVG).
 * - `data-float`    drifts gently, forever.
 * - `data-reveal`   (below the fold) fades up as it scrolls into view;
 *                   children marked `data-reveal-item` stagger.
 *
 * Reduced motion: nothing runs, everything is simply there.
 */
export function MotionScope({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const root = ref.current;
      if (!root) return;
      const q = gsap.utils.selector(root);
      const mm = gsap.matchMedia();

      mm.add(
        { desktop: GSAP_BREAKPOINTS.desktop, mobile: GSAP_BREAKPOINTS.mobile },
        (ctx) => {
          const { desktop } = ctx.conditions as { desktop: boolean };
          const intro = gsap.timeline({ defaults: { ease: "power3.out" } });

          const splits: SplitText[] = [];
          q("[data-split]").forEach((el) => {
            const split = SplitText.create(el, { type: "words", mask: "words", aria: "auto" });
            splits.push(split);
            intro.from(split.words, { yPercent: 110, duration: 0.8, stagger: 0.06 }, 0.05);
          });

          const rise = q("[data-rise]");
          if (rise.length) {
            intro.from(rise, { y: 22, autoAlpha: 0, duration: 0.7, stagger: 0.08 }, splits.length ? 0.35 : 0);
          }

          const draw = q("[data-draw]");
          if (draw.length) intro.from(draw, { drawSVG: 0, duration: 1.1, stagger: 0.15, ease: "power2.inOut" }, 0.5);

          q("[data-float]").forEach((el, i) => {
            gsap.to(el, {
              y: desktop ? -10 : -6,
              rotation: i % 2 ? -1.5 : 1.5,
              duration: 2.6 + i * 0.4,
              ease: "sine.inOut",
              yoyo: true,
              repeat: -1,
              delay: i * 0.3,
            });
          });

          q("[data-reveal]").forEach((section) => {
            const items = section.querySelectorAll("[data-reveal-item]");
            const targets = items.length ? items : [section];
            gsap.from(targets, {
              y: desktop ? 36 : 20,
              autoAlpha: 0,
              duration: 0.75,
              ease: "power3.out",
              stagger: desktop ? 0.09 : 0.06,
              scrollTrigger: { trigger: section, start: "top 82%", once: true },
            });
          });

          return () => splits.forEach((s) => s.revert());
        },
      );

      // Fonts settle after first paint; re-measure trigger positions once they do.
      document.fonts?.ready.then(() => ScrollTrigger.refresh());

      return () => mm.revert();
    },
    { scope: ref },
  );

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
