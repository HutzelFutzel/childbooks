"use client";

import gsap from "gsap";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { Flip } from "gsap/Flip";
import { Observer } from "gsap/Observer";
import { ScrollToPlugin } from "gsap/ScrollToPlugin";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

/**
 * Shared client-only GSAP + ScrollTrigger setup (marketing sections, site
 * chrome such as the header, and the studio's cast sheet).
 *
 * All animations should use `useGSAP(..., { scope: containerRef })` and
 * `gsap.matchMedia()` with {@link GSAP_BREAKPOINTS} so:
 *   - Desktop (`lg+`) gets rich scrubbed parallax & staggered choreography.
 *   - Mobile/tablet (`< lg`) gets clean, lightweight scroll-in fades without
 *     stealing vertical scroll space.
 *   - `prefers-reduced-motion: reduce` renders immediately in its final state.
 */
if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger, ScrollToPlugin, Flip, Observer, DrawSVGPlugin, useGSAP);
}

export const GSAP_BREAKPOINTS = {
  desktop: "(min-width: 1024px) and (prefers-reduced-motion: no-preference)",
  mobile: "(max-width: 1023px) and (prefers-reduced-motion: no-preference)",
  reduceMotion: "(prefers-reduced-motion: reduce)",
} as const;

/** Synchronous reduced-motion check for one-off tweens outside `matchMedia`. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia(GSAP_BREAKPOINTS.reduceMotion).matches
  );
}

export { gsap, DrawSVGPlugin, Flip, Observer, ScrollToPlugin, ScrollTrigger, useGSAP };
