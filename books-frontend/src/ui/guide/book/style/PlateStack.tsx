"use client";

/**
 * A look's pictures as a small hand of printed plates: one in front, the rest
 * peeking out behind it to the right.
 *
 * When the card is `active` (hovered, keyboard-focused, or on a touch screen
 * scrolled to the middle of the view) the hand spreads out into a tidy sheet
 * so every picture shows whole: the plates straighten, their white borders
 * thin, and they settle into an aligned layout (the front picture large on
 * the left, exactly as tall as the other two stacked on the right; two
 * pictures sit side by side). Pictures always keep their 4:3 shape. Nothing
 * overlaps once spread, and nothing ever changes stacking order, so nothing
 * can jump.
 *
 * The spread is one paused timeline with linear segments. Opening and closing
 * tween that timeline's progress with an easing that slows into its end, so
 * both directions settle softly (reversing an eased timeline would instead
 * start gently and stop hard), and a change of mind mid-way turns around from
 * wherever the hand is.
 *
 * Each plate is layered so no two animations touch the same properties: the
 * outer layer holds the pose (rest or spread), the inner one plays the
 * deal-in when the pictures first appear, and inside it the white border is
 * its own "mat" behind the picture, so it can thin without the picture
 * changing size.
 */
import { useRef } from "react";
import { Sparkles } from "lucide-react";
import { gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import { cn } from "../../../lib/cn";
import { DURATION, GSAP_EASE, GSAP_EASE_STEADY } from "../../motion";

interface Pose {
  /** Horizontal offset, as a share of the plate's own width. */
  xPercent: number;
  /** Vertical offset, as a share of the plate's own height (-50 centres it). */
  yPercent: number;
  rotation: number;
  scale: number;
}

/**
 * The hand at rest and spread out, by how many plates there are (plate 0 is
 * the front).
 *
 * Geometry, in shares of the stage width S (the stage is 16:10, so 0.625 S
 * tall). A plate's box is its 4:3 picture, 0.64 S wide and 0.48 S tall; the
 * white mat sits just outside it. The box is anchored at the stage's left
 * edge and pivots on the middle of its right edge, so its right edge sits at
 * (1 + xPercent/100) × 0.64 S and scaling shrinks it toward that edge;
 * yPercent moves it by shares of its unscaled height.
 *
 * Spread, three plates, inside 0.01 S … 0.99 S with a gap g = 0.035 S: the
 * small pictures are t wide and the large one is exactly as tall as both
 * small ones plus the gap, which makes it 2t + g/0.75 wide. Filling the width
 * gives t = 0.2994 S and a large picture of 0.6455 S (scale 1.0086, 0.484 S
 * tall); the small ones are at scale 0.4678 (0.2246 S tall), centred 0.1298 S
 * above and below the middle. Two plates: side by side, 0.4725 S wide each
 * (scale 0.7383). One plate: centred and as large as the stage's height
 * allows with its mat, 0.8 S wide (scale 1.25).
 */
const HANDS: Record<number, { rest: Pose[]; spread: Pose[] }> = {
  1: {
    rest: [{ xPercent: 28, yPercent: -50, rotation: -1.5, scale: 1 }],
    spread: [{ xPercent: 40.63, yPercent: -50, rotation: 0, scale: 1.25 }],
  },
  2: {
    rest: [
      { xPercent: 12, yPercent: -50, rotation: -2, scale: 1 },
      { xPercent: 40, yPercent: -50, rotation: 3, scale: 0.9 },
    ],
    spread: [
      { xPercent: -24.61, yPercent: -50, rotation: 0, scale: 0.7383 },
      { xPercent: 54.69, yPercent: -50, rotation: 0, scale: 0.7383 },
    ],
  },
  3: {
    rest: [
      { xPercent: 0, yPercent: -50, rotation: -2, scale: 1 },
      { xPercent: 24, yPercent: -50, rotation: 2.5, scale: 0.9 },
      { xPercent: 40, yPercent: -50, rotation: 5, scale: 0.8 },
    ],
    spread: [
      { xPercent: 2.42, yPercent: -50, rotation: 0, scale: 1.0086 },
      { xPercent: 54.69, yPercent: -77.04, rotation: 0, scale: 0.4678 },
      { xPercent: 54.69, yPercent: -22.96, rotation: 0, scale: 0.4678 },
    ],
  },
};

/** The mat is 3% of the picture's width all round at rest; spread, about 1.7%. */
const MAT_SPREAD_SCALE = 1.034 / 1.06;

/** Spreading: quick to answer the pointer, long soft landing. */
export const SPREAD_IN = { duration: DURATION.slow, ease: GSAP_EASE } as const;
/** Gathering back: a touch slower, so the hand settles rather than snaps shut. */
export const SPREAD_OUT = { duration: DURATION.travel, ease: GSAP_EASE } as const;

/** The most plates a stack shows. */
export const MAX_PLATES = 3;

export function PlateStack({
  images,
  active = false,
  enterDelay = 0,
  onImageError,
  className,
}: {
  images: readonly string[];
  /** Spread the hand out so every picture shows. */
  active?: boolean;
  /** Seconds before the hand deals itself out on first show. */
  enterDelay?: number;
  /** A picture would not load: the caller drops it from the hand. */
  onImageError?: (url: string) => void;
  className?: string;
}) {
  const root = useRef<HTMLDivElement | null>(null);
  const poses = useRef<(HTMLDivElement | null)[]>([]);
  const deals = useRef<(HTMLDivElement | null)[]>([]);
  const mats = useRef<(HTMLSpanElement | null)[]>([]);
  const spread = useRef<gsap.core.Timeline | null>(null);
  const dealt = useRef(false);
  const activeNow = useRef(active);
  activeNow.current = active;
  const count = Math.min(images.length, MAX_PLATES);
  const slots = Math.max(count, 1);

  // Lay the hand out, build its spread, and deal it in. Rebuilt when the number
  // of pictures changes (a reader's own covers can arrive late).
  useGSAP(
    () => {
      const outer = poses.current.slice(0, slots).filter((el): el is HTMLDivElement => Boolean(el));
      const inner = deals.current.slice(0, slots).filter((el): el is HTMLDivElement => Boolean(el));
      const mat = mats.current.slice(0, slots).filter((el): el is HTMLSpanElement => Boolean(el));
      if (outer.length !== slots || inner.length !== slots || mat.length !== slots) return;
      const hand = HANDS[slots]!;
      const reduce = prefersReducedMotion();

      outer.forEach((el, i) => gsap.set(el, { ...hand.rest[i], transformOrigin: "100% 50%" }));

      // The spread, as linear segments: its progress is what gets eased.
      const tl = gsap.timeline({ paused: true, defaults: { ease: GSAP_EASE_STEADY } });
      outer.forEach((el, i) => tl.fromTo(el, { ...hand.rest[i] }, { ...hand.spread[i], immediateRender: false }, 0));
      tl.fromTo(mat, { scale: 1 }, { scale: MAT_SPREAD_SCALE, immediateRender: false }, 0);
      tl.progress(activeNow.current && !reduce ? 1 : 0);
      spread.current = tl;

      if (reduce) return;
      // Deal out from one pile, back plates first. The inner layer starts
      // where the front plate lies and comes home to its own plate's pose.
      const deal = gsap.timeline({ delay: dealt.current ? 0 : enterDelay });
      dealt.current = true;
      inner.forEach((el, i) => {
        const pose = hand.rest[i]!;
        deal.fromTo(
          el,
          {
            xPercent: (hand.rest[0]!.xPercent - pose.xPercent) / pose.scale,
            rotation: hand.rest[0]!.rotation - pose.rotation,
            scale: 0.96,
            opacity: 0,
          },
          { xPercent: 0, rotation: 0, scale: 1, opacity: 1, duration: DURATION.slow, ease: GSAP_EASE },
          (slots - 1 - i) * 0.07,
        );
      });
    },
    { scope: root, dependencies: [slots], revertOnUpdate: true },
  );

  // Spread or gather the hand by easing the timeline's progress.
  useGSAP(
    () => {
      const tl = spread.current;
      if (!tl) return;
      if (prefersReducedMotion()) {
        tl.progress(0);
        return;
      }
      gsap.to(tl, { progress: active ? 1 : 0, ...(active ? SPREAD_IN : SPREAD_OUT), overwrite: true });
    },
    { scope: root, dependencies: [active] },
  );

  return (
    <div ref={root} aria-hidden className={cn("relative", className)}>
      {Array.from({ length: slots }, (_, index) => {
        const url = images[index];
        return (
          <div
            key={index}
            ref={(el) => {
              poses.current[index] = el;
            }}
            // Fixed stacking: the front plate is always on top.
            style={{ zIndex: 30 - index * 10 }}
            className="absolute top-1/2 left-0 w-[64%] will-change-transform"
          >
            <div
              ref={(el) => {
                deals.current[index] = el;
              }}
              // A size container, so the mat's border can be a share of the picture's width.
              className="relative @container"
            >
              {/* The white mat: 3% of the picture's width on every side, behind it. */}
              <span
                ref={(el) => {
                  mats.current[index] = el;
                }}
                className="absolute inset-[-3cqw] rounded-[6px] bg-white shadow-[0_1px_2px_rgb(20_22_58/0.08),0_10px_24px_-10px_rgb(20_22_58/0.3)] ring-1 ring-ink-900/5"
              />
              <div className="relative aspect-4/3 overflow-hidden rounded-[3px] bg-ink-100">
                {url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={url}
                    alt=""
                    draggable={false}
                    decoding="async"
                    loading={index === 0 ? "eager" : "lazy"}
                    onError={() => onImageError?.(url)}
                    className="size-full object-cover select-none"
                  />
                ) : (
                  <span className="flex size-full items-center justify-center bg-linear-to-br from-magic-50 via-white to-ink-100 text-magic-400">
                    <Sparkles className="size-7" />
                  </span>
                )}
                {/* A whisper of print gloss so the picture reads as paper, not a screen. */}
                <span className="pointer-events-none absolute inset-0 bg-linear-to-br from-white/15 via-transparent to-ink-900/5" />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
