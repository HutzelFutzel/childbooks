/**
 * Motion for the Chat studio: the tokens every animation in `ui/guide` uses.
 * Quick, modern and quiet: motion explains a change of place, size or presence
 * and nothing bounces. The whole language, its budget and what is never done
 * are in docs/MOTION.md; `yarn check:motion` holds the code to it, so a
 * component never writes an ease or a duration by hand.
 *
 * Reduced motion is handled at the studio root (`MotionConfig
 * reducedMotion="user"`): transforms are dropped and the same change plays as
 * a fade, which is "without the travel". Every GSAP use checks it itself
 * (`prefersReducedMotion`).
 *
 * The guide's own acting (breathing, hops, props, painting) is character
 * animation and keeps its own timing in its own files.
 */
import type { Transition, Variants } from "framer-motion";

type Bezier = [number, number, number, number];

/** Everything that arrives or settles (≈ GSAP `power3.out`). */
export const EASE_OUT: Bezier = [0.22, 1, 0.36, 1];
/** Something crossing the screen: travel, reflow, a page moving (≈ GSAP `power3.inOut`). */
export const EASE_TRAVEL: Bezier = [0.65, 0, 0.35, 1];
/** Something leaving: it accelerates away (≈ GSAP `power2.in`). */
export const EASE_EXIT: Bezier = [0.55, 0, 1, 0.45];

/**
 * The speeds, in seconds. `fast`, `base` and `slow` are the interface's three;
 * `travel` and `settle` belong to the edit choreography; `beat` is one cycle of
 * a loop that shows work in progress.
 */
export const DURATION = { fast: 0.16, base: 0.28, slow: 0.5, travel: 0.6, settle: 1.4, beat: 1.1 } as const;

/**
 * Sparks arriving in the navbar (docs/MOTION.md, "Sparks arriving"): how long
 * the "+N" chip is held before it goes into the balance, and how long the still
 * version stays when motion is reduced. In seconds.
 */
export const ARRIVAL = { hold: 1.2, reducedHold: 2 } as const;

/** Stagger between items of one group, in seconds. */
export const STAGGER = { tight: 0.03, base: 0.06 } as const;

/**
 * The repeat count of a loop that shows work in progress (a pulse, dots, a
 * sketch). The only kind of loop allowed: the component stops it when the work
 * stops, and nothing loops once it has settled.
 */
export const WHILE_WORKING = Infinity;

/** The same curves for GSAP. */
export const GSAP_EASE = "power3.out";
export const GSAP_EASE_TRAVEL = "power3.inOut";
export const GSAP_EASE_EXIT = "power2.in";
/** Steady progress: typing, a stroke drawn at an even pace, a sweep. Never for arrival. */
export const GSAP_EASE_STEADY = "none";
/** A loop's in-and-out swing (work in progress only). */
export const GSAP_EASE_SWING = "sine.inOut";

// --- framer-motion transitions -------------------------------------------------

export const fadeFast: Transition = { duration: DURATION.fast, ease: EASE_OUT };
export const moveBase: Transition = { duration: DURATION.base, ease: EASE_OUT };
export const moveSlow: Transition = { duration: DURATION.slow, ease: EASE_OUT };
export const exitFast: Transition = { duration: DURATION.fast, ease: EASE_EXIT };
/** One beat of a work-in-progress loop; stop it when the work stops. */
export const workingBeat: Transition = { duration: DURATION.beat, ease: "easeInOut", repeat: WHILE_WORKING };

/** A new line rises about 8px and fades in. */
export const lineRise: Variants = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: { duration: DURATION.fast, ease: EASE_OUT } },
};

/** The chat centering, the book arriving, the column settling left. */
export const layoutMove: Transition = { type: "tween", duration: DURATION.slow, ease: EASE_OUT };

/** A view changing aspect. */
export const frameMove: Transition = { type: "tween", duration: DURATION.base, ease: EASE_OUT };

/** A new picture landing over the old one. */
export const crossfade: Transition = { duration: DURATION.base, ease: EASE_OUT };

/** A well appearing above the field. */
export const wellIn: Variants = {
  hidden: { opacity: 0, y: 6, height: 0 },
  show: { opacity: 1, y: 0, height: "auto", transition: { duration: DURATION.base, ease: EASE_OUT } },
  exit: { opacity: 0, y: 4, height: 0, transition: { duration: DURATION.fast, ease: EASE_EXIT } },
};

/** The book pane arriving from the right. */
export const paneIn: Variants = {
  hidden: { opacity: 0, x: 24 },
  show: { opacity: 1, x: 0, transition: layoutMove },
  exit: { opacity: 0, x: 24, transition: { duration: DURATION.fast, ease: EASE_EXIT } },
};

/** The one violet trace around the composer ring when work starts. */
export const traceDuration = DURATION.settle;

/**
 * The two accents of the edit choreography: violet while the guide works on a
 * part (and for a rewind), coral for a change that has landed.
 */
export const EDIT_TONE = { working: "#8b5cf6", landed: "#f96a4d" } as const;
