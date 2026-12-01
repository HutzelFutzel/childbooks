"use client";

import Image from "next/image";
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "framer-motion";
import { useState, type ComponentProps, type PointerEvent, type ReactNode } from "react";
import { BOOK_SIZES, pageTrimInches, type BookSize } from "../../core/config/options";
import { cn } from "../lib/cn";

/** The print formats a cover can take: 8.5×8.5 `square`, 11×8.5 `landscape`, 8.5×11 `portrait`. */
export type BookCoverFormat = BookSize;
export const BOOK_COVER_FORMATS: readonly BookCoverFormat[] = BOOK_SIZES.map((b) => b.id);

/** Trim width ÷ height of a format, as a CSS `aspect-ratio` value (e.g. `"11 / 8.5"`). */
export function bookCoverRatio(format: BookCoverFormat): string {
  const { widthIn, heightIn } = pageTrimInches(format);
  return `${widthIn} / ${heightIn}`;
}

export interface BookCoverProps extends Omit<ComponentProps<"div">, "children"> {
  /**
   * Print format, which sets the cover's proportions. Defaults to `square`.
   * The artwork should be made for this format; it is cropped to fill the board.
   */
  format?: BookCoverFormat;
  /** URL of the cover artwork. It fills the whole front board. */
  src?: string | null;
  /** Alt text for the artwork. Pass `""` if the cover is decorative. */
  alt?: string;
  /** `sizes` hint for next/image. Defaults to a three-up shelf. */
  sizes?: string;
  /** Preload the artwork (above-the-fold covers only). */
  priority?: boolean;
  /**
   * Replaces the artwork entirely (placeholder, upload drop zone, …). The
   * hardcover finish and hover motion still apply.
   */
  media?: ReactNode;
  /**
   * Hover motion (lift, tilt, highlight). On by default; turn it off while
   * the cover hosts an editor so the book doesn't move under the cursor.
   * Always off for touch and when the user prefers reduced motion.
   */
  interactive?: boolean;
  /** Laid over the artwork, e.g. a live-text title. Sits under the cover finish's edge light. */
  children?: ReactNode;
}

/** Tilt follows the cursor with a little weight; the lift is slower and softer than the tilt. */
const TILT_SPRING = { stiffness: 190, damping: 20, mass: 0.7 };
const LIFT_SPRING = { stiffness: 150, damping: 17, mass: 0.8 };

/** Max tilt in degrees when the cursor reaches an edge. Books are face-on, so keep it subtle. */
const TILT_Y = 9;
const TILT_X = 6;

/**
 * Front-on hardcover, built from one image URL, in any supported print format
 * (square, landscape or portrait).
 *
 * The art is the only thing you supply. The object around it is CSS: softly
 * rounded boards, a cloth hinge groove near the spine, a diagonal sheen, a lit
 * edge, and a layered drop shadow. A contact shadow falls on whatever the book
 * stands on (it reads `--shelf-top` from {@link WoodShelf}'s scope, with a
 * sensible fallback elsewhere).
 *
 * ## Hover
 * On a mouse or pen the book is pulled off the shelf: it lifts and leans
 * toward the cursor, pivoting near its base, while a soft highlight tracks the
 * pointer and the shadows stretch away from the light. Everything is driven by
 * framer-motion springs (no CSS transitions), so it overshoots slightly and
 * settles, and interrupting it midway never snaps. Touch, reduced-motion and
 * the admin editor get no hover motion.
 *
 * The component is a plain block that fills its parent's width; its height
 * follows the format. To stand books of different formats side by side at true
 * relative scale, give each parent a width proportional to its trim width (see
 * `pageTrimInches`): equal heights per inch then fall out automatically. It is also a size container, so overlay content can use `cqw` units.
 * The hover transform lives on an inner element, so a parent can still tween
 * the outer one (e.g. GSAP entrance) without conflict.
 */
export function BookCover({
  format = "square",
  src,
  alt = "",
  sizes = "(max-width: 768px) 78vw, 380px",
  priority,
  media,
  interactive: interactiveProp = true,
  className,
  children,
  onPointerEnter,
  onPointerMove,
  onPointerLeave,
  ...rest
}: BookCoverProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = !media && src && src !== failedSrc;

  const reduce = useReducedMotion();
  const interactive = !reduce && interactiveProp;

  // Pointer position over the cover (0..1) and hover amount (0..1), all sprung.
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const hover = useMotionValue(0);
  const sx = useSpring(px, TILT_SPRING);
  const sy = useSpring(py, TILT_SPRING);
  const lift = useSpring(hover, LIFT_SPRING);

  const rotateY = useTransform(sx, [0, 1], [-TILT_Y, TILT_Y]);
  const rotateX = useTransform(sy, [0, 1], [TILT_X, -TILT_X]);
  const y = useTransform(lift, [0, 1], [0, -11]);
  const scale = useTransform(lift, [0, 1], [1, 1.03]);

  // Light comes from the top left, so shadows lengthen as the book rises and
  // slide away from the side the cursor leans toward.
  const boxShadow = useTransform([lift, sx, sy] as const, ([l, x, yy]: number[]) => {
    const dx = (0.5 - x) * 18 * l;
    const dy = (0.5 - yy) * 8 * l;
    return [
      `0 1px 1px rgba(44,23,7,${0.4 - l * 0.1})`,
      `${1 + dx * 0.3}px ${3 + l * 6 + dy * 0.3}px ${4 + l * 8}px rgba(44,23,7,${0.16 + l * 0.05})`,
      `${5 + dx}px ${9 + l * 20 + dy}px ${14 + l * 20}px -3px rgba(44,23,7,${0.2 + l * 0.1})`,
    ].join(", ");
  });

  // Highlight follows the cursor (soft-light, so it brightens the art without washing it out).
  const glowX = useTransform(sx, (v) => v * 100);
  const glowY = useTransform(sy, (v) => v * 100);
  const glowOpacity = useTransform(lift, [0, 1], [0, 0.55]);
  const glow = useMotionTemplate`radial-gradient(70% 70% at ${glowX}% ${glowY}%, rgba(255,255,255,0.95), rgba(255,255,255,0) 70%)`;

  // Contact shadow: as the book rises, the shadow thins, softens and spreads.
  const contactOpacity = useTransform(lift, [0, 1], [1, 0.5]);
  const contactScaleX = useTransform(lift, [0, 1], [1, 1.04]);
  const contactBlur = useTransform(lift, [0, 1], [3, 7]);
  const contactFilter = useMotionTemplate`blur(${contactBlur}px)`;

  const track = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    px.set(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
    py.set(Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)));
  };
  const hoverable = (e: PointerEvent<HTMLDivElement>) => interactive && e.pointerType !== "touch";

  return (
    <div
      className={cn("relative", className)}
      onPointerEnter={(e) => {
        onPointerEnter?.(e);
        if (!hoverable(e)) return;
        track(e);
        // Jump the tilt springs to the entry point so the book doesn't swing in from the centre.
        sx.jump(px.get());
        sy.jump(py.get());
        hover.set(1);
      }}
      onPointerMove={(e) => {
        onPointerMove?.(e);
        if (hoverable(e)) track(e);
      }}
      onPointerLeave={(e) => {
        onPointerLeave?.(e);
        px.set(0.5);
        py.set(0.5);
        hover.set(0);
      }}
      {...rest}
    >
      {/* Contact shadow on the shelf, just under the base. */}
      <motion.span
        aria-hidden
        className="pointer-events-none absolute inset-x-[1%] top-full -mt-px bg-[#2c1707]/50"
        style={{
          height: "calc(var(--shelf-top, 8px) * 0.55)",
          borderRadius: "0 0 50% 50% / 0 0 100% 100%",
          opacity: contactOpacity,
          scaleX: contactScaleX,
          filter: contactFilter,
        }}
      />

      <motion.div
        className="relative overflow-hidden bg-[#f6efe2] [container-type:inline-size]"
        style={{
          aspectRatio: bookCoverRatio(format),
          borderRadius: "3px 5px 5px 3px",
          boxShadow,
          y,
          scale,
          rotateX,
          rotateY,
          // Pivot near the base, as if leaning on the shelf; perspective is per-element so
          // three books don't share a vanishing point.
          transformPerspective: 1000,
          transformOrigin: "50% 85%",
          willChange: "transform",
        }}
      >
        {media ??
          (showImage ? (
            <Image
              src={src}
              alt={alt}
              fill
              priority={priority}
              sizes={sizes}
              onError={() => setFailedSrc(src)}
              className="object-cover"
            />
          ) : (
            <div aria-hidden className="size-full bg-linear-to-br from-[#f3e7d3] to-[#e4d2b6]" />
          ))}

        {children}

        {/* Cloth hinge: a dark spine edge, a lit shoulder, the groove, then a soft rise back to the board. */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-0 w-[11%]"
          style={{
            background:
              "linear-gradient(90deg, rgba(0,0,0,0.26) 0%, rgba(0,0,0,0.1) 7%, rgba(255,255,255,0.26) 17%, rgba(255,255,255,0.04) 31%, rgba(0,0,0,0.24) 47%, rgba(255,255,255,0.18) 62%, rgba(255,255,255,0) 100%)",
          }}
        />
        {/* Sheen: the cover is laminated, so light rolls across it. */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "linear-gradient(118deg, rgba(255,255,255,0.2) 0%, rgba(255,255,255,0) 34%, rgba(255,255,255,0) 64%, rgba(0,0,0,0.09) 100%)",
          }}
        />
        {/* Cursor highlight (hover only). */}
        {interactive && (
          <motion.span
            aria-hidden
            className="pointer-events-none absolute inset-0 mix-blend-soft-light"
            style={{ backgroundImage: glow, opacity: glowOpacity }}
          />
        )}
        {/* Board edge: lit along the top, shaded along the bottom and fore-edge. */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-[inherit]"
          style={{
            boxShadow:
              "inset 0 0 0 1px rgba(255,255,255,0.16), inset 0 1px 0 rgba(255,255,255,0.45), inset -1px 0 0 rgba(0,0,0,0.14), inset 0 -2px 3px rgba(0,0,0,0.12)",
          }}
        />
      </motion.div>
    </div>
  );
}
