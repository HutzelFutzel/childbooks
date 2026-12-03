"use client";

/**
 * The guide character, alive: a full-body pose per studio state, crossfaded in
 * place, with the motion drawn around it by GSAP (breathing, a squash when the
 * pose changes, a hop to celebrate, thought dots, scribbles, sparkles).
 *
 * Poses come from the admin dashboard (`guidePose*` branding slots, see
 * `core/guide/poses.ts`). A missing pose uses the idle pose; with no poses at
 * all the character is the round avatar (or the built-in hedgehog) with the
 * same props around it, so every state still reads.
 *
 * Everything sits behind `pose`: callers say what the guide is doing, never how
 * it looks, so a richer character (e.g. a Rive file) can replace the inside
 * later without touching the chat.
 */
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { useAppConfigStore } from "../../../state/appConfigStore";
import {
  GUIDE_POSE_GROUND,
  GUIDE_POSE_ASPECT,
  guidePoseMotionUrls,
  guidePoseUrls,
  type GuidePose,
} from "../../../core/guide/poses";
import { gsap } from "../../lib/gsap";
import { cn } from "../../lib/cn";
import { DURATION, GSAP_EASE, GSAP_POP } from "../motion";
import { GuideAvatar } from "./GuideAvatar";

export type GuideCharacterSize = "xs" | "sm" | "md" | "lg" | "hero";

/** Height of the pose canvas, and diameter of the avatar fallback, in px. */
const SIZES: Record<GuideCharacterSize, { pose: number; avatar: number }> = {
  xs: { pose: 44, avatar: 28 },
  sm: { pose: 72, avatar: 40 },
  md: { pose: 104, avatar: 52 },
  lg: { pose: 140, avatar: 64 },
  hero: { pose: 210, avatar: 80 },
};

/** Below this the loop is noise: the still pose and the app's own motion read better. */
const MOTION_SIZES: ReadonlySet<GuideCharacterSize> = new Set(["sm", "md", "lg", "hero"]);

/** The configured pose URLs and animated loops (stable per branding change). */
export function useGuidePoses(): {
  urls: Partial<Record<GuidePose, string>>;
  motion: Partial<Record<GuidePose, string>>;
  hasPoses: boolean;
} {
  const branding = useAppConfigStore((s) => s.branding);
  return useMemo(() => {
    const urls = guidePoseUrls(branding);
    const motion = guidePoseMotionUrls(branding);
    return { urls, motion, hasPoses: Object.keys(urls).length > 0 || Object.keys(motion).length > 0 };
  }, [branding]);
}

export function GuideCharacter({
  pose,
  size = "md",
  className,
  label,
  urls: urlsOverride,
  motion: motionOverride,
}: {
  pose: GuidePose;
  size?: GuideCharacterSize;
  className?: string;
  /** Accessible name; without one the character is decorative. */
  label?: string;
  /** Explicit pose URLs (admin preview); defaults to the configured ones. */
  urls?: Partial<Record<GuidePose, string>>;
  /** Explicit animated loops (admin preview); defaults to the configured ones. */
  motion?: Partial<Record<GuidePose, string>>;
}) {
  const configured = useGuidePoses();
  const urls = urlsOverride ?? configured.urls;
  const loops = motionOverride ?? configured.motion;
  const reduce = useReducedMotion() ?? false;
  const root = useRef<HTMLSpanElement>(null);
  const mounted = useRef(false);

  // The animated loop for this pose, where one exists and the size can carry it.
  const loopUrl = !reduce && MOTION_SIZES.has(size) ? loops[pose] ?? null : null;
  // Loops are fetched only once their pose is shown, and kept mounted after.
  const [seenLoops, setSeenLoops] = useState<string[]>([]);
  const [loadedLoops, setLoadedLoops] = useState<string[]>([]);
  if (loopUrl && !seenLoops.includes(loopUrl)) setSeenLoops([...seenLoops, loopUrl]);
  const looping = Boolean(loopUrl && loadedLoops.includes(loopUrl));

  // Missing pose → idle → any uploaded pose → (a loop) → the avatar. A loop
  // still loading shows its still pose first, then crossfades in.
  const stillUrl = urls[pose] ?? urls.idle ?? Object.values(urls)[0] ?? null;
  const activeUrl = looping ? loopUrl : stillUrl;
  const mode: "pose" | "avatar" = activeUrl || loopUrl ? "pose" : "avatar";
  // Every uploaded pose stays mounted (stacked, invisible), so a switch is a
  // crossfade of an already-loaded image rather than a blank frame.
  const layers = useMemo(
    () => [...new Set([...(Object.values(urls).filter(Boolean) as string[]), ...seenLoops])],
    [urls, seenLoops],
  );

  const dims = SIZES[size];
  const height = mode === "pose" ? dims.pose : dims.avatar;
  const width = mode === "pose" ? Math.round(dims.pose * GUIDE_POSE_ASPECT) : dims.avatar;

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const first = !mounted.current;
    mounted.current = true;

    // The crossfade lives outside the context: reverting the previous pose's
    // loops must not snap the images back to their initial opacity.
    el.querySelectorAll<HTMLElement>("[data-pose-layer]").forEach((img) => {
      const on = img.dataset.poseLayer === activeUrl;
      if (first || reduce) gsap.set(img, { opacity: on ? 1 : 0 });
      else gsap.to(img, { opacity: on ? 1 : 0, duration: DURATION.base, ease: GSAP_EASE, overwrite: "auto" });
    });

    const ctx = gsap.context(() => {
      const props = gsap.utils.toArray<SVGElement>("[data-prop]");
      if (reduce) {
        // Still: the prop says what is happening, nothing moves.
        gsap.set(props, { opacity: 1 });
        return;
      }

      // A small squash-and-settle marks the change of pose.
      if (!first) {
        gsap.fromTo(
          "[data-squash]",
          { scaleX: 1.05, scaleY: 0.93 },
          { scaleX: 1, scaleY: 1, duration: DURATION.slow, ease: GSAP_POP },
        );
      }

      // A drawn loop carries its own motion; the app's would fight it.
      if (looping) {
        gsap.set(props, { opacity: 0 });
        return;
      }

      // Breathing, from the feet up, all the time.
      gsap.to("[data-breathe]", {
        scaleY: 1.025,
        scaleX: 0.992,
        duration: pose === "thinking" ? 2.2 : 1.7,
        ease: "sine.inOut",
        yoyo: true,
        repeat: -1,
      });

      switch (pose) {
        case "idle": {
          // A slow look-around every few seconds, and a sparkle now and then.
          const tl = gsap.timeline({ repeat: -1, repeatDelay: 3.5, delay: 2 });
          tl.to("[data-sway]", { rotation: 2.5, duration: 0.6, ease: "sine.inOut" })
            .to("[data-sway]", { rotation: -1.5, duration: 0.8, ease: "sine.inOut" })
            .to("[data-sway]", { rotation: 0, duration: 0.6, ease: "sine.inOut" })
            .fromTo(
              props,
              { opacity: 0, scale: 0.2, rotation: -40, transformOrigin: "50% 50%" },
              { opacity: 1, scale: 1, rotation: 0, duration: 0.35, ease: "back.out(3)" },
              "-=1.4",
            )
            .to(props, { opacity: 0, scale: 0.4, duration: 0.4 }, "+=0.3");
          break;
        }
        case "listening": {
          gsap.to("[data-sway]", { rotation: 3, duration: 0.45, ease: "power2.out" });
          gsap.fromTo(
            props,
            { opacity: 0, scale: 0.7, transformOrigin: "0% 50%" },
            { opacity: 1, scale: 1, duration: 0.5, ease: "sine.out", stagger: { each: 0.18, repeat: -1, yoyo: true } },
          );
          break;
        }
        case "thinking": {
          gsap.to("[data-sway]", { rotation: -1.5, duration: 2.2, ease: "sine.inOut", yoyo: true, repeat: -1 });
          const tl = gsap.timeline({ repeat: -1, repeatDelay: 0.4 });
          tl.fromTo(
            props,
            { opacity: 0, y: 4, scale: 0.5, transformOrigin: "50% 50%" },
            { opacity: 1, y: 0, scale: 1, duration: 0.32, ease: "back.out(2.5)", stagger: 0.22 },
          ).to(props, { opacity: 0, y: -3, duration: 0.35, stagger: 0.08 }, "+=0.5");
          break;
        }
        case "writing": {
          gsap.to("[data-sway]", { rotation: 1.2, duration: 0.5, ease: "sine.inOut", yoyo: true, repeat: -1 });
          const tl = gsap.timeline({ repeat: -1, repeatDelay: 0.3 });
          tl.set(props, { opacity: 1, strokeDashoffset: 1 })
            .to(props, { strokeDashoffset: 0, duration: 0.55, ease: "power1.inOut", stagger: 0.35 })
            .to(props, { opacity: 0, duration: 0.3 }, "+=0.4");
          break;
        }
        case "drawing": {
          gsap.to("[data-sway]", { rotation: 1.8, duration: 0.7, ease: "sine.inOut", yoyo: true, repeat: -1 });
          props.forEach((spark, i) => {
            gsap.fromTo(
              spark,
              { opacity: 0, scale: 0.1, rotation: -60, transformOrigin: "50% 50%" },
              {
                opacity: 1,
                scale: 1,
                rotation: 0,
                duration: 0.45,
                ease: "back.out(3)",
                yoyo: true,
                repeat: -1,
                repeatDelay: 0.5 + i * 0.15,
                delay: i * 0.35,
              },
            );
          });
          break;
        }
        case "celebrating": {
          const tl = gsap.timeline({ repeat: -1, repeatDelay: 1.6 });
          tl.to("[data-squash]", { y: -height * 0.14, duration: 0.24, ease: "power2.out" })
            .to("[data-shadow]", { scale: 0.7, opacity: 0.5, duration: 0.24, ease: "power2.out" }, "<")
            .to("[data-squash]", { y: 0, duration: 0.3, ease: "bounce.out" })
            .to("[data-shadow]", { scale: 1, opacity: 1, duration: 0.3 }, "<")
            .fromTo(
              props,
              { opacity: 1, scale: 0.2, x: 0, y: 0, transformOrigin: "50% 50%" },
              {
                opacity: 0,
                scale: 1,
                x: (i) => Math.cos((i / props.length) * Math.PI * 2) * 30,
                y: (i) => Math.sin((i / props.length) * Math.PI * 2) * 30 - 8,
                duration: 0.8,
                ease: "power2.out",
              },
              0.1,
            );
          break;
        }
        case "oops": {
          gsap.fromTo(
            "[data-sway]",
            { x: 0 },
            { keyframes: { x: [0, -2.5, 2.5, -1.5, 1.5, 0] }, duration: 0.5, ease: "none" },
          );
          gsap.fromTo(props, { opacity: 0, y: 4 }, { opacity: 1, y: 0, duration: 0.35, delay: 0.3, ease: "back.out(2)" });
          gsap.to(props, { y: -2, duration: 1.1, delay: 0.7, ease: "sine.inOut", yoyo: true, repeat: -1 });
          break;
        }
      }
    }, el);
    return () => ctx.revert();
  }, [pose, activeUrl, mode, reduce, height, layers, looping]);

  return (
    <span
      ref={root}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-pose={pose}
      className={cn("relative inline-block shrink-0 select-none", className)}
      style={{ width, height }}
    >
      {mode === "pose" && (
        <span
          data-shadow
          className="absolute left-1/2 h-[6%] w-[48%] -translate-x-1/2 rounded-[50%] bg-ink-900/15 blur-[2px]"
          style={{ top: `${GUIDE_POSE_GROUND * 100 - 3}%` }}
        />
      )}
      <span data-squash className="absolute inset-0 block" style={{ transformOrigin: `50% ${GUIDE_POSE_GROUND * 100}%` }}>
        <span data-sway className="absolute inset-0 block" style={{ transformOrigin: `50% ${GUIDE_POSE_GROUND * 100}%` }}>
          <span data-breathe className="absolute inset-0 block" style={{ transformOrigin: `50% ${GUIDE_POSE_GROUND * 100}%` }}>
            {mode === "pose" ? (
              layers.map((url) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={url}
                  src={url}
                  alt=""
                  draggable={false}
                  data-pose-layer={url}
                  decoding="async"
                  onLoad={
                    seenLoops.includes(url) && !loadedLoops.includes(url)
                      ? () => setLoadedLoops((loaded) => (loaded.includes(url) ? loaded : [...loaded, url]))
                      : undefined
                  }
                  className="absolute inset-0 size-full object-contain opacity-0"
                />
              ))
            ) : (
              <GuideAvatar size="sm" className="size-full" />
            )}
          </span>
        </span>
      </span>
      <PoseProps key={pose} pose={pose} mode={mode} />
    </span>
  );
}

/**
 * The motion around the character, drawn over a box a little larger than it
 * (props may stray outside). Shapes start hidden; the timelines show them.
 * Coordinates: the character occupies 25..125 of a 150 viewBox.
 */
function PoseProps({ pose, mode }: { pose: GuidePose; mode: "pose" | "avatar" }) {
  // Full-body poses have room above the head; the round avatar is all head.
  const top = mode === "pose" ? 30 : 22;
  const common = { "data-prop": true, opacity: 0 } as const;
  return (
    <svg
      viewBox="0 0 150 150"
      className="pointer-events-none absolute -inset-1/4 size-[150%] overflow-visible"
      fill="none"
      aria-hidden
    >
      {pose === "idle" && <Spark {...common} x={118} y={top} r={6} className="fill-amber-300" />}
      {pose === "listening" && (
        <g strokeLinecap="round" className="stroke-magic-400" strokeWidth={3}>
          <path {...common} d={`M118 ${top + 22} q6 6 0 12`} />
          <path {...common} d={`M125 ${top + 17} q10 11 0 22`} />
        </g>
      )}
      {pose === "thinking" && (
        <g className="fill-ink-300">
          <circle {...common} cx={110} cy={top + 6} r={3.2} />
          <circle {...common} cx={119} cy={top - 2} r={4.2} />
          <circle {...common} cx={130} cy={top - 11} r={5.4} />
        </g>
      )}
      {pose === "writing" && (
        <g strokeLinecap="round" strokeLinejoin="round" className="stroke-ink-400" strokeWidth={2.6}>
          <path {...common} pathLength={1} strokeDasharray="1 1" d={`M112 ${top - 4} q4 -5 8 0 t8 0 t8 0`} />
          <path {...common} pathLength={1} strokeDasharray="1 1" d={`M112 ${top + 5} q4 -5 8 0 t8 0`} />
        </g>
      )}
      {pose === "drawing" && (
        <g>
          <Spark {...common} x={120} y={top - 4} r={6} className="fill-amber-300" />
          <Spark {...common} x={134} y={top + 14} r={4.5} className="fill-rose-300" />
          <Spark {...common} x={112} y={top + 22} r={3.5} className="fill-magic-300" />
        </g>
      )}
      {pose === "celebrating" && (
        <g>
          {Array.from({ length: 8 }, (_, i) => (
            <Spark
              key={i}
              {...common}
              x={75}
              y={top - 2}
              r={i % 2 ? 4.5 : 6.5}
              className={["fill-amber-400", "fill-magic-400", "fill-rose-400", "fill-sky-400"][i % 4]}
            />
          ))}
        </g>
      )}
      {pose === "oops" && (
        <text
          {...common}
          x={116}
          y={top + 4}
          className="fill-ink-400 font-display"
          fontSize={22}
          fontWeight={700}
        >
          ?
        </text>
      )}
    </svg>
  );
}

/** A four-point storybook sparkle centered on (x, y). */
function Spark({
  x,
  y,
  r,
  className,
  ...rest
}: { x: number; y: number; r: number; className?: string } & React.SVGProps<SVGPathElement>) {
  const k = r * 0.28;
  return (
    <path
      {...rest}
      className={className}
      d={`M${x} ${y - r} L${x + k} ${y - k} L${x + r} ${y} L${x + k} ${y + k} L${x} ${y + r} L${x - k} ${y + k} L${x - r} ${y} L${x - k} ${y - k} Z`}
    />
  );
}
