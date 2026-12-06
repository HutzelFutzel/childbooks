/**
 * Motion for the Chat studio. Quick, modern and quiet: motion explains a
 * change of place, size or presence and nothing bounces. The whole language,
 * its budget and what is never done are in docs/MOTION.md; `yarn check:motion`
 * holds the code to it.
 *
 * Reduced motion is handled at the studio root (`MotionConfig
 * reducedMotion="user"`): transforms are dropped and the same change plays as
 * a fade, which is "without the travel". The violet trace checks it directly
 * because it is a stroke animation, not a transform.
 */
import type { Transition, Variants } from "framer-motion";

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** A new line rises about 8px and fades in, about 200ms. */
export const lineRise: Variants = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT } },
};

/** The chat centering, the book arriving, the column settling left. */
export const layoutMove: Transition = { type: "tween", duration: 0.42, ease: EASE_OUT };

/** A view changing aspect. */
export const frameMove: Transition = { type: "tween", duration: 0.25, ease: EASE_OUT };

/** A new picture landing over the old one. */
export const crossfade: Transition = { duration: 0.35, ease: "easeOut" };

/** A well appearing above the field. */
export const wellIn: Variants = {
  hidden: { opacity: 0, y: 6, height: 0 },
  show: { opacity: 1, y: 0, height: "auto", transition: { duration: 0.22, ease: EASE_OUT } },
  exit: { opacity: 0, y: 4, height: 0, transition: { duration: 0.16, ease: "easeIn" } },
};

/** The book pane arriving from the right. */
export const paneIn: Variants = {
  hidden: { opacity: 0, x: 24 },
  show: { opacity: 1, x: 0, transition: layoutMove },
  exit: { opacity: 0, x: 24, transition: { duration: 0.2 } },
};

/** The one violet trace around the composer ring when work starts. */
export const traceDuration = 1.4;

/**
 * The same rules for GSAP. Interface motion uses one curve (≈ EASE_OUT, or
 * its in-out twin for something travelling across the screen) at three
 * speeds. `GSAP_POP` is being retired (docs/MOTION.md): nothing bounces. The guide's own acting
 * (breathing, hops, props) is character animation and keeps its own timing.
 * Every GSAP use checks reduced motion itself (`prefersReducedMotion`).
 */
export const GSAP_EASE = "power3.out";
export const GSAP_EASE_TRAVEL = "power3.inOut";
export const GSAP_POP = "back.out(3)";
export const DURATION = { fast: 0.16, base: 0.28, slow: 0.5 } as const;
