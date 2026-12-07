"use client";

/**
 * What a picture's frame shows while the picture is drawn: the guide (Hugo)
 * standing in the frame and painting it. Soft watercolour washes appear stroke
 * by stroke where his brush goes, with what will happen on the page and who
 * will be in it on a small card. The words and everything else on the page
 * stay as they are and stay usable; only the frame is taken.
 *
 *   queued   Hugo waits, the picture is a faint pencil sketch
 *   waiting  Hugo thinks: someone's character sheet has to be drawn first
 *   drawing  Hugo paints, the washes go down one after another
 *   landing  he paints faster, the picture fills up
 *   failed   Hugo's "oops"
 *   arriving Hugo cheers, the paint floods the frame and opens onto the picture
 *
 * Animated with GSAP (DrawSVG for the strokes, MotionPath for the paint drop
 * that leads each one). Reduced motion keeps every state readable with nothing
 * moving, and the reveal is a plain fade.
 */
import { useLayoutEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";
import { cleanScene } from "../../../core/book/pagePlan";
import { effectiveAnchorIds } from "../../../core/book/anchorRefs";
import { spreadsById } from "../../../core/book/units";
import { GUIDE_POSE_ASPECT, type GuidePose } from "../../../core/guide/poses";
import { anchorThumbBlobId } from "../../../core/pipeline/provenance";
import type { Anchor } from "../../../core/types";
import { useProjectsStore } from "../../../state/projectsStore";
import { useBlobUrl } from "../../hooks/useBlobUrl";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { cn } from "../../lib/cn";
import type { ArtSlotProps } from "../../studio/artSlot";
import { GuideCharacter, type GuideCharacterSize } from "../chat/GuideCharacter";
import { characterAvatarBlobId } from "./CharacterAvatar";
import { useGuideList, useGuideT } from "../intl";

if (typeof window !== "undefined") gsap.registerPlugin(MotionPathPlugin);

/** How many faces the card shows; more are counted. */
const FACES = 4;
const SPARKS = 10;

/**
 * The picture Hugo paints, in a 200×150 box drawn over the whole frame: a sky,
 * a sun, two hills, a path and a flourish. Each wash is a wide soft stroke with
 * a narrower, deeper one inside it, which reads as watercolour at any size.
 * The strokes start near his brush (bottom left) and travel up and right.
 */
const WASHES: { d: string; width: number; color: string }[] = [
  { d: "M18 34 C58 18 104 40 142 22 S192 26 206 16", width: 30, color: "#9fd3f0" }, // sky
  { d: "M150 40 c10 -14 30 -8 30 6 c0 14 -22 18 -30 6 c-4 -6 0 -12 6 -14", width: 11, color: "#ffc964" }, // sun
  { d: "M-6 104 C30 76 64 70 98 88 S150 112 206 82", width: 30, color: "#a9dca0" }, // far hill
  { d: "M-6 132 C40 112 84 120 120 108 S176 98 206 118", width: 26, color: "#7cc58f" }, // near hill
  { d: "M70 152 C82 132 96 120 120 112", width: 9, color: "#e8b98a" }, // path
  { d: "M40 60 c6 -10 18 -10 22 0 c4 10 16 10 22 0", width: 6, color: "#f4a6c0" }, // flourish (a bird, a kite)
];

/** Hugo's size for a frame of this size (null: the frame is too small for him). */
function hugoSize(width: number, height: number): GuideCharacterSize | null {
  const fits = (h: number) => h <= height * 0.52 && h * GUIDE_POSE_ASPECT <= width * 0.42;
  if (fits(168)) return "lg";
  if (fits(132)) return "md";
  if (fits(96)) return "sm";
  if (fits(52)) return "xs";
  return null;
}

function poseFor(kind: ArtSlotProps["state"]["kind"], arriving: boolean): GuidePose {
  if (arriving) return "celebrating";
  switch (kind) {
    case "drawing":
    case "landing":
      return "drawing";
    case "waiting":
      return "thinking";
    case "failed":
      return "oops";
    default:
      return "idle";
  }
}

export function ArtSlot({ unitId, state, arriving, onArrived }: ArtSlotProps) {
  const t = useGuideT("chrome");
  const list = useGuideList();
  const project = useProjectsStore((s) => s.current());
  const unit = project ? spreadsById(project).get(unitId) : undefined;
  const scene = unit ? cleanScene(unit.illustration ?? "") : "";
  const anchors: Anchor[] = project && unit
    ? effectiveAnchorIds(project.anchors, unit)
        .map((id) => project.anchors?.find((anchor) => anchor.id === id))
        .filter((anchor): anchor is Anchor => Boolean(anchor && anchor.include !== false))
    : [];
  const label =
    state.kind === "waiting" && state.names.length > 0
      ? t("slotWaitingFor", { names: list(state.names) })
      : state.kind === "drawing"
        ? t("slotDrawing")
        : state.kind === "landing"
          ? t("slotLanding")
          : state.kind === "failed"
            ? t("slotFailed")
            : t("slotQueued");
  return (
    <HugoCanvas
      id={unitId}
      kind={state.kind === "idle" ? "queued" : state.kind}
      label={label}
      hint={state.kind === "waiting" && state.names.length > 0 ? t("slotWaitingHint") : undefined}
      detail={scene || undefined}
      faces={
        anchors.length > 0 ? (
          <>
            {anchors.slice(0, FACES).map((anchor, i) => (
              <Face key={anchor.id} anchor={anchor} overlap={i > 0} />
            ))}
            {anchors.length > FACES && (
              <span className="-ml-1.5 flex size-6 items-center justify-center rounded-full bg-white text-[10px] font-semibold text-ink-500 ring-2 ring-white">
                +{anchors.length - FACES}
              </span>
            )}
          </>
        ) : undefined
      }
      arriving={arriving}
      onArrived={onArrived}
    />
  );
}

export type HugoCanvasKind = "queued" | "waiting" | "drawing" | "landing" | "failed";

/**
 * Hugo painting in a frame, for any picture: a page, a cover or a portrait.
 * The frame is the positioned parent; this fills it.
 */
export function HugoCanvas({
  id,
  kind,
  label,
  hint,
  detail,
  faces,
  arriving,
  onArrived,
  className,
}: {
  /** Unique on the page (the watercolour filter is named after it). */
  id: string;
  kind: HugoCanvasKind;
  /** What is happening, on the card. */
  label: string;
  /** A line under it when there is room: why it waits, where the picture comes from. */
  hint?: string;
  /** What the picture will show, in italics. */
  detail?: string;
  /** Who will be in it. */
  faces?: React.ReactNode;
  /** The picture landed: play the reveal, then call `onArrived`. */
  arriving: boolean;
  onArrived: () => void;
  className?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const filterId = `wash-${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => setBox({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const painting = kind === "drawing" || kind === "landing";
  const sketch = !painting && !arriving && kind !== "failed";
  const hugo = hugoSize(box.width, box.height);
  const roomy = box.width >= 220 && box.height >= 170;

  // Hugo paints: each wash is drawn behind a drop of its colour, one after
  // another, the picture holds for a moment, then dries away and he starts
  // again. Landing paints the same picture faster and keeps it.
  useGSAP(
    () => {
      if (arriving) return;
      const washes = gsap.utils.toArray<SVGPathElement>("[data-wash]", root.current);
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        if (!painting) {
          gsap.set(washes, { drawSVG: "0%" });
          return;
        }
        const landing = kind === "landing";
        const drop = root.current?.querySelector<SVGCircleElement>("[data-drop]");
        const tl = gsap.timeline({ repeat: landing ? 0 : -1, repeatDelay: 0.3 });
        tl.set(washes, { drawSVG: "0%", opacity: 1 });
        WASHES.forEach((wash, i) => {
          const group = washes.filter((path) => path.dataset.wash === String(i));
          const duration = Math.max(0.7, wash.width > 20 ? 1.5 : 1.0);
          tl.to(group, { drawSVG: "100%", duration, ease: "power1.inOut" }, i === 0 ? 0 : ">-0.15");
          if (drop) {
            tl.set(drop, { attr: { fill: wash.color }, opacity: 1 }, "<");
            tl.to(
              drop,
              { motionPath: { path: wash.d, autoRotate: false }, duration, ease: "power1.inOut" },
              "<",
            );
            tl.to(drop, { opacity: 0, duration: 0.15 }, ">-0.1");
          }
        });
        if (!landing) {
          tl.to({}, { duration: 1.4 });
          tl.to(washes, { opacity: 0, duration: 0.9, ease: "sine.in", stagger: 0.06 });
        }
        tl.timeScale(landing ? 2.4 : 1);
      });
      mm.add("(prefers-reduced-motion: reduce)", () => {
        // Still: half a picture says "being painted" without anything moving.
        gsap.set(washes, { drawSVG: painting ? "60%" : "0%", opacity: 1 });
      });
      // The waiting dots.
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        if (painting || kind === "failed") return;
        gsap.to("[data-slot-dot]", {
          opacity: 0.2,
          duration: 0.8,
          ease: "sine.inOut",
          stagger: { each: 0.25, repeat: -1, yoyo: true },
        });
      });
      return () => mm.revert();
    },
    { scope: root, dependencies: [painting, kind, arriving], revertOnUpdate: true },
  );

  // The picture landed: Hugo cheers, the paint floods the frame, the frame
  // opens onto the real picture, then lets go.
  useGSAP(
    () => {
      const el = root.current;
      if (!arriving || !el) return;
      if (prefersReducedMotion()) {
        gsap.to(el, { opacity: 0, duration: 0.25, delay: 0.3, ease: "power1.out", onComplete: onArrived });
        return;
      }
      const tl = gsap.timeline({ onComplete: onArrived });
      tl.to("[data-wash]", { drawSVG: "100%", opacity: 1, duration: 0.45, ease: "power2.out", stagger: 0.04 }, 0)
        .to("[data-wash-group]", { scale: 1.35, transformOrigin: "30% 80%", duration: 0.9, ease: "power2.inOut" }, 0.15)
        .to("[data-slot-card]", { y: -8, opacity: 0, duration: 0.3, ease: "power2.in" }, 0.1)
        .fromTo(
          "[data-slot-spark]",
          { scale: 0, opacity: 1, x: 0, y: 0 },
          {
            scale: () => gsap.utils.random(0.6, 1.3),
            opacity: 0,
            x: () => gsap.utils.random(-90, 90),
            y: () => gsap.utils.random(-80, 50),
            duration: 0.8,
            ease: "power2.out",
            stagger: 0.025,
          },
          0.35,
        )
        .fromTo(
          el,
          // Closes toward Hugo: the picture appears from the far corner, he goes last.
          { clipPath: "circle(150% at 16% 84%)" },
          { clipPath: "circle(0% at 16% 84%)", duration: 0.8, ease: "power3.inOut" },
          1.0,
        );
    },
    { scope: root, dependencies: [arriving] },
  );

  return (
    <div
      ref={root}
      role="status"
      aria-live="polite"
      aria-label={detail ? `${label}. ${detail}` : label}
      className={cn(
        "absolute inset-0 overflow-hidden",
        className,
        "bg-paper-200 [background-image:radial-gradient(rgba(120,100,80,0.07)_1px,transparent_1px)] [background-size:14px_14px]",
        "ring-1 ring-inset",
        painting ? "ring-magic-300/60" : kind === "failed" ? "ring-accent-300" : "ring-ink-900/10",
      )}
    >
      {/* The picture being painted. */}
      <svg
        viewBox="0 0 200 150"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 size-full"
        fill="none"
        aria-hidden
      >
        <defs>
          {/* Ragged, pooled edges: what makes a stroke read as watercolour. */}
          <filter id={filterId} x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves="2" seed="7" />
            <feDisplacementMap in="SourceGraphic" scale="5" />
          </filter>
        </defs>
        {/* The sketch he works from, while he waits. */}
        <g
          className={cn("transition-opacity duration-500", sketch ? "opacity-100" : "opacity-0")}
          stroke="#8a7f70"
          strokeOpacity={0.28}
          strokeWidth={0.8}
          strokeDasharray="3 3"
          strokeLinecap="round"
        >
          {WASHES.map((wash, i) => (
            <path key={i} d={wash.d} />
          ))}
        </g>
        <g data-wash-group filter={`url(#${filterId})`} strokeLinecap="round" style={{ mixBlendMode: "multiply" }}>
          {WASHES.map((wash, i) => (
            <g key={i}>
              <path data-wash={i} d={wash.d} stroke={wash.color} strokeWidth={wash.width} strokeOpacity={0.45} opacity={0} />
              <path data-wash={i} d={wash.d} stroke={wash.color} strokeWidth={wash.width * 0.45} strokeOpacity={0.55} opacity={0} />
            </g>
          ))}
        </g>
        <circle data-drop r={3.2} cx={0} cy={0} opacity={0} />
      </svg>

      {/* Hugo, standing in the frame with his brush toward the picture. */}
      {hugo && (
        <span className="absolute bottom-[4%] left-[5%]">
          <GuideCharacter pose={poseFor(kind, arriving)} size={hugo} />
        </span>
      )}

      {/* What is happening, what the picture will show, and who will be in it. */}
      <div
        data-slot-card
        className={cn(
          "absolute flex flex-col items-center gap-1.5 text-center",
          hugo ? cn("right-[5%] top-[7%] items-end text-right", roomy ? "max-w-[58%]" : "max-w-[66%]") : "inset-x-2 top-1/2 -translate-y-1/2",
        )}
      >
        <span
          className={cn(
            "inline-flex items-center gap-1.5 bg-white/90 font-display font-medium leading-tight text-ink-800 shadow-soft ring-1 backdrop-blur-sm",
            roomy ? "rounded-2xl px-2.5 py-1 text-[13px]" : "rounded-xl px-2 py-1 text-[10px]",
            painting ? "ring-magic-200" : kind === "failed" ? "ring-accent-200" : "ring-ink-900/8",
          )}
        >
          {label}
          {!painting && kind !== "failed" && (
            <span aria-hidden className="inline-flex gap-0.5">
              {[0, 1, 2].map((i) => (
                <span key={i} data-slot-dot className="size-1 rounded-full bg-ink-400" />
              ))}
            </span>
          )}
        </span>

        {roomy && hint && (
          <span className="max-w-[16rem] rounded-lg bg-white/75 px-2 py-1 text-[11px] leading-snug text-ink-500 backdrop-blur-sm">
            {hint}
          </span>
        )}

        {roomy && detail && (
          <span className="max-w-[18rem] rounded-lg bg-white/75 px-2.5 py-1.5 text-[11px] italic leading-snug text-ink-600 backdrop-blur-sm">
            <span className="line-clamp-3">{detail}</span>
          </span>
        )}

        {box.width >= 150 && faces && (
          <span className="flex items-center" aria-hidden>
            {faces}
          </span>
        )}
      </div>

      {/* Sparks for the reveal; still until then. */}
      <span aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 z-20">
        {Array.from({ length: SPARKS }, (_, i) => (
          <Sparkles
            key={i}
            data-slot-spark
            className={cn(
              "absolute -ml-1.5 -mt-1.5 size-3 opacity-0",
              ["text-accent-400", "text-magic-400", "text-danger-400", "text-info-400"][i % 4],
            )}
          />
        ))}
      </span>
    </div>
  );
}

/** A face on the card: the person's portrait, else their sheet, else an initial. */
function Face({ anchor, overlap }: { anchor: Anchor; overlap: boolean }) {
  const project = useProjectsStore((s) => s.current());
  const portrait = project && anchor.castId ? characterAvatarBlobId(project, anchor.castId) : undefined;
  const url = useBlobUrl(portrait ?? anchorThumbBlobId(anchor), "thumb");
  return (
    <span
      title={anchor.name}
      className={cn(
        "inline-flex size-6 items-center justify-center overflow-hidden rounded-full bg-paper-300 shadow-soft ring-2 ring-white",
        overlap && "-ml-1.5",
      )}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="size-full object-cover object-top" />
      ) : (
        <span className="text-[10px] font-semibold text-ink-500">{anchor.name.trim().charAt(0).toLocaleUpperCase()}</span>
      )}
    </span>
  );
}
