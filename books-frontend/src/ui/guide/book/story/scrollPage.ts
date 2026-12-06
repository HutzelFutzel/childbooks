import { gsap, prefersReducedMotion } from "../../../lib/gsap";
import { DURATION, GSAP_EASE_TRAVEL } from "../../motion";

/**
 * Glide the page so `target` sits `at` of the way down the visible page
 * (0 = top). Resolves when the page has arrived.
 */
export function scrollPageTo(scroller: HTMLElement, target: Element, at = 0.3): Promise<void> {
  const box = scroller.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  const max = scroller.scrollHeight - scroller.clientHeight;
  const top = Math.max(0, Math.min(max, scroller.scrollTop + rect.top - box.top - scroller.clientHeight * at));
  return new Promise((resolve) => {
    if (Math.abs(top - scroller.scrollTop) < 2 || prefersReducedMotion()) {
      scroller.scrollTop = top;
      resolve();
      return;
    }
    gsap.to(scroller, { scrollTop: top, duration: DURATION.travel, ease: GSAP_EASE_TRAVEL, overwrite: true, onComplete: resolve });
  });
}
