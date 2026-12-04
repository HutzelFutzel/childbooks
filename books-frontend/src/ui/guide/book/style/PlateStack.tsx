"use client";

/**
 * A look's pictures as a small hand of printed plates: one in front, the rest
 * peeking out behind it to the right.
 *
 * The stack is controlled: `front` says which picture leads, and the others
 * keep their natural order behind it. Changing `front` plays a shuffle: the
 * chosen plate slides out from under the stack, comes over the top and settles
 * in front while the rest step back. `fanned` opens the hand a little (the
 * card is hovered or focused).
 *
 * Pointer rules, so hovering never fights clicking:
 *   - mouse: resting on a peeking plate brings it forward; any click chooses
 *     the look (the card decides what that means);
 *   - touch/pen: tapping a peeking plate brings it forward; tapping the front
 *     plate chooses the look.
 * Keyboard users cycle with the arrow keys on the card's own button, so the
 * plates themselves are not focusable.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { Sparkles } from "lucide-react";
import { gsap, prefersReducedMotion } from "../../../lib/gsap";
import { cn } from "../../../lib/cn";

interface Pose {
  xPercent: number;
  rotation: number;
  scale: number;
  zIndex: number;
}

/**
 * Resting poses by how many plates there are, slot 0 being the front. Plates
 * are anchored at the stage's left edge and scale from their right edge, so a
 * smaller plate further back still shows a clean sliver to the right.
 */
const POSES: Record<number, Pose[]> = {
  1: [{ xPercent: 28, rotation: -1.5, scale: 1, zIndex: 30 }],
  2: [
    { xPercent: 12, rotation: -2, scale: 1, zIndex: 30 },
    { xPercent: 46, rotation: 3, scale: 0.9, zIndex: 20 },
  ],
  3: [
    { xPercent: 0, rotation: -2, scale: 1, zIndex: 30 },
    { xPercent: 34, rotation: 2.5, scale: 0.9, zIndex: 20 },
    { xPercent: 56, rotation: 5.5, scale: 0.8, zIndex: 10 },
  ],
};

/** How far the hand opens when the card is hovered, per slot. */
const FAN: Pose[] = [
  { xPercent: -2, rotation: -1, scale: 0.01, zIndex: 0 },
  { xPercent: 5, rotation: 1.5, scale: 0, zIndex: 0 },
  { xPercent: 9, rotation: 2.5, scale: 0, zIndex: 0 },
];

/** The most plates a stack shows. */
export const MAX_PLATES = 3;

/** After a shuffle, entries caused by plates moving under a still pointer are ignored. */
const SHUFFLE_LOCK_MS = 650;
/** A pointer must rest this long on a peeking plate before it comes forward. */
const HOVER_INTENT_MS = 140;

function poseFor(count: number, slot: number, fanned: boolean): Pose {
  const base = POSES[Math.min(Math.max(count, 1), MAX_PLATES)]![slot]!;
  if (!fanned || count === 1) return base;
  const fan = FAN[slot]!;
  return {
    xPercent: base.xPercent + fan.xPercent,
    rotation: base.rotation + fan.rotation,
    scale: base.scale + fan.scale,
    zIndex: base.zIndex,
  };
}

/** Plate order: the front one, then the rest as they come. */
export function plateOrder(count: number, front: number): number[] {
  const rest = Array.from({ length: count }, (_, i) => i).filter((i) => i !== front);
  return [front, ...rest];
}

export function PlateStack({
  images,
  front,
  fanned,
  onPromote,
  onChoose,
  enterDelay = 0,
  onImageError,
  className,
}: {
  images: readonly string[];
  front: number;
  fanned: boolean;
  /** Bring plate `index` (an index into `images`) to the front. */
  onPromote: (index: number) => void;
  /** The reader chose the look from the stack itself. */
  onChoose: () => void;
  /** Seconds before the hand deals itself out on first show. */
  enterDelay?: number;
  /** A picture would not load: the caller drops it from the hand. */
  onImageError?: (url: string) => void;
  className?: string;
}) {
  const plates = useRef<(HTMLDivElement | null)[]>([]);
  const timeline = useRef<gsap.core.Timeline | null>(null);
  const shown = useRef<{ front: number; count: number } | null>(null);
  const lockedUntil = useRef(0);
  const intent = useRef<number | null>(null);
  const pointerType = useRef<string>("mouse");
  const count = Math.min(images.length, MAX_PLATES);
  const empty = count === 0;
  const slots = Math.max(count, 1);

  useLayoutEffect(() => {
    const els = plates.current.slice(0, slots).filter((el): el is HTMLDivElement => Boolean(el));
    if (els.length === 0) return;
    const order = plateOrder(slots, Math.min(front, slots - 1));
    const target = (index: number) => poseFor(slots, order.indexOf(index), fanned);
    const reduce = prefersReducedMotion();
    const previous = shown.current;
    shown.current = { front, count: slots };
    timeline.current?.kill();

    // First show, or the pictures changed: deal the hand out from one pile.
    if (!previous || previous.count !== slots) {
      els.forEach((el, i) => gsap.set(el, { ...target(i), yPercent: -50, opacity: 1, transformOrigin: "100% 50%" }));
      if (reduce) return;
      // Pictures that arrive later (a reader's own covers) deal in again, at once.
      const pile = poseFor(slots, 0, false);
      timeline.current = gsap.timeline({ delay: previous ? 0 : enterDelay });
      els.forEach((el, i) => {
        const pose = target(i);
        timeline.current!.fromTo(
          el,
          { xPercent: pile.xPercent, rotation: 0, scale: 0.96, opacity: 0 },
          {
            xPercent: pose.xPercent,
            rotation: pose.rotation,
            scale: pose.scale,
            opacity: 1,
            duration: 0.6,
            ease: "power3.out",
            immediateRender: true,
          },
          (els.length - 1 - i) * 0.06,
        );
      });
      return;
    }

    if (reduce) {
      els.forEach((el, i) => gsap.set(el, { ...target(i), opacity: 1 }));
      if (previous.front !== front && els[front]) {
        gsap.fromTo(els[front], { opacity: 0.35 }, { opacity: 1, duration: 0.25, ease: "power1.out" });
      }
      return;
    }

    // Only the fan changed: everyone eases to their new rest.
    if (previous.front === front) {
      timeline.current = gsap.timeline().to(els, {
        xPercent: (i: number) => target(i).xPercent,
        rotation: (i: number) => target(i).rotation,
        scale: (i: number) => target(i).scale,
        opacity: 1,
        duration: 0.45,
        ease: "power3.out",
        overwrite: "auto",
      });
      return;
    }

    // A shuffle: the chosen plate slips out to the right from under the hand,
    // comes over the top at the turn and lands in front; the rest step back.
    lockedUntil.current = Date.now() + SHUFFLE_LOCK_MS;
    const promoted = els[front];
    const tl = gsap.timeline({ defaults: { overwrite: "auto" } });
    tl.set(els, { opacity: 1 }, 0);
    els.forEach((el, i) => {
      if (i === front) return;
      const pose = target(i);
      tl.set(el, { zIndex: pose.zIndex }, 0)
        .to(
          el,
          { xPercent: pose.xPercent, rotation: pose.rotation, scale: pose.scale, duration: 0.5, ease: "power3.inOut" },
          0.04,
        )
        // A small dip as it is pushed back, like a card nudged under the hand.
        .to(el, { yPercent: -46, duration: 0.25, ease: "sine.out", yoyo: true, repeat: 1 }, 0.04);
    });
    if (promoted) {
      const from = Number(gsap.getProperty(promoted, "xPercent"));
      const land = target(front);
      tl.to(promoted, {
        xPercent: from + 26,
        yPercent: -56,
        rotation: 9,
        scale: Math.max(Number(gsap.getProperty(promoted, "scale")), 0.92),
        duration: 0.2,
        ease: "power2.out",
      })
        .set(promoted, { zIndex: 50 })
        .to(promoted, {
          xPercent: land.xPercent,
          yPercent: -50,
          rotation: land.rotation,
          scale: land.scale,
          duration: 0.42,
          ease: "power3.inOut",
        })
        .set(promoted, { zIndex: land.zIndex });
    }
    timeline.current = tl;
  }, [front, fanned, slots, enterDelay]);

  useEffect(
    () => () => {
      timeline.current?.kill();
      if (intent.current !== null) window.clearTimeout(intent.current);
    },
    [],
  );

  const clearIntent = () => {
    if (intent.current === null) return;
    window.clearTimeout(intent.current);
    intent.current = null;
  };

  return (
    <div className={cn("relative", className)} aria-hidden>
      {Array.from({ length: slots }, (_, index) => {
        const url = images[index];
        const isFront = index === front || empty;
        return (
          <div
            key={index}
            ref={(el) => {
              plates.current[index] = el;
            }}
            onPointerDown={(event) => {
              pointerType.current = event.pointerType;
            }}
            onPointerEnter={(event) => {
              if (event.pointerType !== "mouse" || isFront) return;
              if (Date.now() < lockedUntil.current) return;
              clearIntent();
              intent.current = window.setTimeout(() => {
                intent.current = null;
                onPromote(index);
              }, HOVER_INTENT_MS);
            }}
            onPointerLeave={clearIntent}
            onClick={(event) => {
              event.stopPropagation();
              clearIntent();
              if (pointerType.current !== "mouse" && !isFront) onPromote(index);
              else onChoose();
            }}
            className={cn(
              "absolute top-1/2 left-0 w-[64%] cursor-pointer rounded-[6px] bg-white p-[2.2%] will-change-transform",
              "shadow-[0_1px_2px_rgb(20_22_58/0.08),0_10px_24px_-10px_rgb(20_22_58/0.35)] ring-1 ring-ink-900/5",
            )}
          >
            <div className="relative aspect-4/3 overflow-hidden rounded-[3px] bg-ink-100">
              {url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={url}
                  alt=""
                  draggable={false}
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
        );
      })}
    </div>
  );
}
