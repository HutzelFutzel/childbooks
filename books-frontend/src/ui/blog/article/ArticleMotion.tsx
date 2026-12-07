"use client";

import { useRef, type ReactNode } from "react";
import { GSAP_BREAKPOINTS, gsap, useGSAP } from "../../lib/gsap";
import { usePinboard } from "../board/usePinboard";

/**
 * Motion layer for an article page. Wraps the server-rendered page (which
 * stays fully readable without it) and adds:
 *
 * - the board's pinning choreography ({@link usePinboard}) for the header,
 *   the sheet's magnets and the "Keep reading" board,
 * - the reading ribbon: a coral bookmark ribbon on the sheet's edge that
 *   lengthens with reading progress (scrubbed ScrollTrigger). Without
 *   motion it stays a short bookmark tab.
 */
export function ArticleMotion({ children }: { children: ReactNode }) {
  const scope = useRef<HTMLDivElement>(null);
  const handlers = usePinboard(scope);

  useGSAP(
    () => {
      const root = scope.current;
      const sheet = root?.querySelector<HTMLElement>("[data-sheet]");
      const ribbon = root?.querySelector<HTMLElement>("[data-ribbon]");
      if (!sheet || !ribbon) return;
      const mm = gsap.matchMedia();
      const grow = () => {
        gsap.fromTo(
          ribbon,
          // Absolutely placed: growing it moves nothing else on the page.
          { height: 56 },
          {
            height: "100%",
            ease: "none",
            scrollTrigger: { trigger: sheet, start: "top 30%", end: "bottom 80%", scrub: 0.4 },
          },
        );
      };
      mm.add(GSAP_BREAKPOINTS.desktop, grow);
      mm.add(GSAP_BREAKPOINTS.mobile, grow);
    },
    { scope },
  );

  return (
    <div ref={scope} {...handlers}>
      {children}
    </div>
  );
}
