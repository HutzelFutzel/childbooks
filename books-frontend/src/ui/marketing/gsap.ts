"use client";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

/**
 * Shared client-only GSAP + ScrollTrigger setup for the marketing homepage.
 *
 * All section animations should use `useGSAP(..., { scope: containerRef })` and
 * `gsap.matchMedia()` with {@link GSAP_BREAKPOINTS} so:
 *   - Desktop (`lg+`) gets rich scrubbed parallax & staggered choreography.
 *   - Mobile/tablet (`< lg`) gets clean, lightweight scroll-in fades without
 *     stealing vertical scroll space.
 *   - `prefers-reduced-motion: reduce` renders immediately in its final state.
 */
if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger, useGSAP);
}

export const GSAP_BREAKPOINTS = {
  desktop: "(min-width: 1024px) and (prefers-reduced-motion: no-preference)",
  mobile: "(max-width: 1023px) and (prefers-reduced-motion: no-preference)",
  reduceMotion: "(prefers-reduced-motion: reduce)",
} as const;

export { gsap, ScrollTrigger, useGSAP };
