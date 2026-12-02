"use client";

import type { RefObject } from "react";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";

/**
 * Keeps `box` exactly as wide as its `content` plus its own horizontal
 * padding/border, and eases between widths with GSAP whenever the content
 * changes size — new words, a spinner appearing, a web font swapping in.
 *
 * `content` must size to its own content (e.g. `inline-flex shrink-0
 * whitespace-nowrap`) so it can be measured independently of `box`. The first
 * measurement is applied instantly; reduced motion always snaps.
 */
export function useSmoothWidth(
  box: RefObject<HTMLElement | null>,
  content: RefObject<HTMLElement | null>,
): void {
  useGSAP(() => {
    const boxEl = box.current;
    const contentEl = content.current;
    if (!boxEl || !contentEl) return;

    let first = true;
    let last = -1;
    const apply = () => {
      const cs = getComputedStyle(boxEl);
      // Hidden at this breakpoint (display: none on an ancestor): skip, and
      // treat the next visible measurement as a fresh start.
      if (contentEl.offsetParent === null) {
        first = true;
        return;
      }
      const chrome =
        parseFloat(cs.paddingLeft) +
        parseFloat(cs.paddingRight) +
        parseFloat(cs.borderLeftWidth) +
        parseFloat(cs.borderRightWidth);
      const width = Math.ceil(contentEl.getBoundingClientRect().width + chrome);
      if (width === last) return;
      last = width;
      if (first || prefersReducedMotion()) {
        first = false;
        gsap.set(boxEl, { width });
      } else {
        gsap.to(boxEl, { width, duration: 0.45, ease: "power3.inOut", overwrite: "auto" });
      }
    };

    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(contentEl);
    return () => {
      ro.disconnect();
      gsap.set(boxEl, { clearProps: "width" });
    };
  }, []);
}
