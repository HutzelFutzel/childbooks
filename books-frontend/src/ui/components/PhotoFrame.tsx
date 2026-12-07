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
import { useState, type ComponentProps, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { cn } from "../lib/cn";
import { MouldingBar, PAPER_FIBRE as PAPER, WOODS, type PhotoFrameWood } from "./woodMoulding";

export type { PhotoFrameWood };


export interface PhotoFrameProps extends Omit<ComponentProps<"div">, "children"> {
  /** URL of the photograph. It fills the window of the mat, cropped to {@link PhotoFrameProps.ratio}. */
  src?: string | null;
  /** Alt text for the photograph. */
  alt?: string;
  /** `sizes` hint for next/image. */
  sizes?: string;
  /** Preload the photograph (above-the-fold frames only). */
  priority?: boolean;
  /**
   * Replaces the photograph (placeholder, upload drop zone, …). The frame,
   * glass and hover motion still apply.
   */
  media?: ReactNode;
  /** Aspect ratio of the photo window as a CSS `aspect-ratio` value. Defaults to portrait `"4 / 5"`. */
  ratio?: string;
  /** Wood of the moulding. Defaults to `walnut`. */
  wood?: PhotoFrameWood;
  /** Cream mat with a bevelled opening between the moulding and the photo. On by default. */
  mat?: boolean;
  /**
   * How far the frame hangs off level, in degrees (clockwise is positive). A
   * hung frame is never perfectly straight, so pairs look better with small,
   * different angles. The hover swings it level.
   */
  rotate?: number;
  /**
   * Hover motion. On by default; turn it off while the frame hosts an editor
   * so it doesn't move under the cursor. Always off for touch and when the user
   * prefers reduced motion.
   */
  interactive?: boolean;
}

/** Wood and bar thickness, in container-query width units so the frame scales as one object. */
const SIZE_VARS = {
  "--pf-wood": "6.4cqw",
  "--pf-mat": "7.2cqw",
  "--pf-bevel": "0.95cqw",
} as CSSProperties;

/** The swing back to level is underdamped on purpose: a hung frame overshoots a hair and settles. */
const LIFT_SPRING = { stiffness: 135, damping: 12.5, mass: 0.9 };
/** The lean follows the cursor with some weight. */
const TILT_SPRING = { stiffness: 170, damping: 20, mass: 0.7 };

/** Max lean in degrees when the cursor reaches an edge. A frame on a wall only leans a little. */
const TILT_Y = 6;
const TILT_X = 4.5;



/**
 * A wall-hung picture frame: real wood moulding with mitred corners, a cream
 * mat with a bevelled opening, and glass over the photograph.
 *
 * ## Construction
 * - **Moulding:** four bars, each a trapezoid clipped from a strip of a CC0
 *   walnut or oak veneer scan, with the grain running along the bar like a real
 *   frame. A cross-section gradient (outer chamfer, face, groove, inner lip) is
 *   lit from the top left, so the top and left bars read lighter than the
 *   bottom and right ones.
 * - **Mat:** paper with a faint fibre, a rabbet shadow from the moulding, and a
 *   45° bevel around the opening (shaded on its top and left, bright on its
 *   bottom and right).
 * - **Photo:** sits below the mat, so the bevel shades its top and left edges;
 *   glass adds a soft diagonal sheen.
 * - Everything is sized in `cqw`, so the whole frame scales as one object with
 *   its container. The component fills its parent's width; its height follows
 *   {@link PhotoFrameProps.ratio}.
 *
 * ## Hover
 * The frame hangs from a nail at its top centre. On a mouse or pen it swings
 * level (a touch past, then back), lifts off the wall and leans toward the
 * cursor in 3D. Glare tracks the cursor across the glass, the photo shifts a
 * little behind the mat for depth, and the wall shadow grows and slides away
 * from the light. All of it is framer-motion springs, so interrupting a hover
 * never snaps. Touch, reduced-motion and the admin editor get none of it.
 *
 * The motion lives on an inner element and the pointer handlers on the static
 * outer one, so a parent can still tween the outer element (e.g. a GSAP
 * entrance) and the frame can't flicker as it moves out from under the cursor.
 */
export function PhotoFrame({
  src,
  alt = "",
  sizes = "(max-width: 640px) 42vw, 280px",
  priority,
  media,
  ratio = "4 / 5",
  wood = "walnut",
  mat = true,
  rotate = 0,
  interactive: interactiveProp = true,
  className,
  style,
  onPointerEnter,
  onPointerMove,
  onPointerLeave,
  ...rest
}: PhotoFrameProps) {
  const spec = WOODS[wood];
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = !media && src && src !== failedSrc;

  const reduce = useReducedMotion();
  const interactive = !reduce && interactiveProp;

  // Pointer position over the frame (0..1) and hover amount (0..1), all sprung.
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const hover = useMotionValue(0);
  const sx = useSpring(px, TILT_SPRING);
  const sy = useSpring(py, TILT_SPRING);
  const lift = useSpring(hover, LIFT_SPRING);

  const rotateY = useTransform(sx, [0, 1], [-TILT_Y, TILT_Y]);
  const rotateX = useTransform(sy, [0, 1], [TILT_X, -TILT_X]);
  // Level is an unstable rest for a hung frame, so it overshoots (the spring is underdamped) and settles.
  const rotateZ = useTransform(lift, [0, 1], [rotate, rotate * 0.12]);
  const y = useTransform(lift, [0, 1], [0, -6]);
  const scale = useTransform(lift, [0, 1], [1, 1.03]);

  // Light comes from the top left: the further the frame leaves the wall, the
  // longer and softer its shadow, sliding away from the side the cursor leans toward.
  const boxShadow = useTransform([lift, sx, sy] as const, ([l, x, yy]: number[]) => {
    const dx = (0.5 - x) * 14 * l;
    const dy = (0.5 - yy) * 6 * l;
    return [
      `0 1px 1px rgba(40,22,8,${0.38 - l * 0.12})`,
      `${1 + dx * 0.3}px ${3 + l * 5}px ${5 + l * 7}px rgba(40,22,8,${0.2 + l * 0.05})`,
      `${5 + dx}px ${10 + l * 18 + dy}px ${16 + l * 22}px -4px rgba(40,22,8,${0.27 + l * 0.1})`,
    ].join(", ");
  });

  // Glare on the glass follows the cursor; a broad sheen drifts the other way.
  const gx = useTransform(sx, (v) => v * 100);
  const gy = useTransform(sy, (v) => v * 100);
  const glareOpacity = useTransform(lift, [0, 1], [0, 0.62]);
  const glare = useMotionTemplate`radial-gradient(58% 58% at ${gx}% ${gy}%, rgba(255,255,255,0.9), rgba(255,255,255,0) 66%)`;
  const sheenX = useTransform(sx, [0, 1], ["18%", "-18%"]);
  const sheenOpacity = useTransform(lift, [0, 1], [0.55, 1]);

  // The photo sits behind the mat, so it slides a hair against the lean: parallax.
  const photoX = useTransform([lift, sx] as const, ([l, x]: number[]) => (0.5 - x) * 7 * l);
  const photoY = useTransform([lift, sy] as const, ([l, yy]: number[]) => (0.5 - yy) * 7 * l);
  const photoScale = useTransform(lift, [0, 1], [1, 1.045]);

  const track = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    px.set(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
    py.set(Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)));
  };
  const hoverable = (e: PointerEvent<HTMLDivElement>) => interactive && e.pointerType !== "touch";

  return (
    <div
      className={cn("relative", className)}
      style={{ containerType: "inline-size", ...style }}
      onPointerEnter={(e) => {
        onPointerEnter?.(e);
        if (!hoverable(e)) return;
        track(e);
        // Jump the lean springs to the entry point so the frame doesn't swing in from the centre.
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
      <motion.div
        className="relative"
        style={{
          ...SIZE_VARS,
          // The moulding and mat are drawn behind; the in-flow content box is the photo window.
          padding: mat ? "calc(var(--pf-wood) + var(--pf-mat))" : "var(--pf-wood)",
          backgroundColor: spec.joint,
          borderRadius: 1,
          boxShadow,
          y,
          scale,
          rotateX,
          rotateY,
          rotateZ,
          // Hangs from a nail at the top centre; perspective is per element so neighbours don't share a vanishing point.
          transformPerspective: 900,
          transformOrigin: "50% 3%",
          willChange: "transform",
        }}
      >
        {/* Mat: paper, the rabbet's shadow along its top and left, then the bevelled opening. */}
        {mat && (
          <>
            <span
              aria-hidden
              className="pointer-events-none absolute"
              style={{
                inset: "var(--pf-wood)",
                backgroundColor: "#f3ebdd",
                backgroundImage: `${PAPER}, linear-gradient(135deg, rgba(255,255,255,0.35), rgba(120,90,50,0.07))`,
                boxShadow:
                  "inset 0 0 0 1px rgba(60,38,16,0.28), inset 3px 4px 7px -1px rgba(30,15,0,0.5), inset -1px -1px 2px rgba(255,255,255,0.35)",
              }}
            />
            <span
              aria-hidden
              className="pointer-events-none absolute"
              style={{
                inset: "calc(var(--pf-wood) + var(--pf-mat) - var(--pf-bevel))",
                border: "var(--pf-bevel) solid",
                // top right bottom left: the cut faces the light on its bottom and right.
                borderColor: "#e2d5bf #fffdf8 #fffdf8 #e2d5bf",
                boxShadow: "0 0 0 0.5px rgba(70,48,22,0.3)",
              }}
            />
          </>
        )}

        <MouldingBar side="left" wood={spec} />
        <MouldingBar side="right" wood={spec} />
        <MouldingBar side="top" wood={spec} />
        <MouldingBar side="bottom" wood={spec} />

        {/* Photo window */}
        <div className="relative z-10 overflow-hidden bg-[#d8ccb8]" style={{ aspectRatio: ratio }}>
          <motion.div className="size-full" style={{ x: photoX, y: photoY, scale: photoScale }}>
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
                <div aria-hidden className="size-full bg-linear-to-br from-[#efe4d2] to-[#ddcdb4]" />
              ))}
          </motion.div>

          {/* Glass: a drifting sheen, then glare under the cursor. */}
          <motion.span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 -left-1/4 w-[150%]"
            style={{
              x: sheenX,
              opacity: sheenOpacity,
              background:
                "linear-gradient(115deg, rgba(255,255,255,0) 22%, rgba(255,255,255,0.2) 38%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0) 62%)",
            }}
          />
          {interactive && (
            <motion.span
              aria-hidden
              className="pointer-events-none absolute inset-0 mix-blend-soft-light"
              style={{ backgroundImage: glare, opacity: glareOpacity }}
            />
          )}
          {/* The photo is recessed: the mat's bevel shades its top and left edges. */}
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{
              boxShadow:
                "inset 0 0 0 1px rgba(0,0,0,0.3), inset 2px 3px 5px rgba(0,0,0,0.38), inset -1px -1px 2px rgba(0,0,0,0.12)",
            }}
          />
        </div>
      </motion.div>
    </div>
  );
}
