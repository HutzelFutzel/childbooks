"use client";

/**
 * What a picture's frame shows while the picture is drawn: what will happen
 * there, who will be in it, and where it stands (waiting its turn, waiting for
 * someone's character sheet, being drawn, landing). It sits in the frame only;
 * the words and everything else on the page stay as they are and stay usable.
 *
 * Animated with GSAP: a sheen while it is drawn, a slow breath while it waits,
 * and a reveal when the picture lands. Reduced motion gets none of the loops
 * and a plain fade for the reveal.
 */
import { useRef } from "react";
import { AlertTriangle, Clock, Paintbrush, Sparkles, Users } from "lucide-react";
import { cleanScene } from "../../../core/book/pagePlan";
import { effectiveAnchorIds } from "../../../core/book/anchorRefs";
import { spreadsById } from "../../../core/book/units";
import { anchorThumbBlobId } from "../../../core/pipeline/provenance";
import type { Anchor } from "../../../core/types";
import { useProjectsStore } from "../../../state/projectsStore";
import { useBlobUrl } from "../../hooks/useBlobUrl";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { cn } from "../../lib/cn";
import type { ArtSlotProps } from "../../studio/artSlot";
import { characterAvatarBlobId } from "./CharacterAvatar";
import { useGuideList, useGuideT } from "../intl";

/** How many faces the placeholder shows; more are counted. */
const FACES = 4;

const SPARKS = 8;

export function ArtSlot({ unitId, state, arriving, onArrived }: ArtSlotProps) {
  const t = useGuideT("chrome");
  const list = useGuideList();
  const root = useRef<HTMLDivElement>(null);
  const project = useProjectsStore((s) => s.current());
  const unit = project ? spreadsById(project).get(unitId) : undefined;
  const scene = unit ? cleanScene(unit.illustration ?? "") : "";
  const anchors: Anchor[] = project && unit
    ? effectiveAnchorIds(project.anchors, unit)
        .map((id) => project.anchors?.find((anchor) => anchor.id === id))
        .filter((anchor): anchor is Anchor => Boolean(anchor && anchor.include !== false))
    : [];

  const active = state.kind === "drawing" || state.kind === "landing";
  const label =
    state.kind === "waiting"
      ? state.names.length > 0
        ? t("slotWaitingFor", { names: list(state.names) })
        : t("slotQueued")
      : state.kind === "drawing"
        ? t("slotDrawing")
        : state.kind === "landing"
          ? t("slotLanding")
          : state.kind === "failed"
            ? t("slotFailed")
            : t("slotQueued");
  const Icon = state.kind === "failed" ? AlertTriangle : active ? Paintbrush : state.kind === "waiting" ? Users : Clock;

  // The loop for the current phase. Rebuilt (and the last one reverted) when the phase changes.
  useGSAP(
    () => {
      if (arriving) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        if (active) {
          gsap.fromTo(
            "[data-slot-sheen]",
            { xPercent: -160 },
            { xPercent: 260, duration: 2.6, ease: "sine.inOut", repeat: -1, repeatDelay: 0.5 },
          );
          gsap.to("[data-slot-icon]", {
            rotate: 10,
            y: -2,
            duration: 0.9,
            ease: "sine.inOut",
            yoyo: true,
            repeat: -1,
            transformOrigin: "70% 80%",
          });
          gsap.to("[data-slot-glow]", { opacity: 0.85, scale: 1.06, duration: 1.6, ease: "sine.inOut", yoyo: true, repeat: -1 });
        } else if (state.kind !== "failed") {
          gsap.to("[data-slot-dot]", {
            opacity: 0.2,
            duration: 0.8,
            ease: "sine.inOut",
            stagger: { each: 0.25, repeat: -1, yoyo: true },
          });
        }
      });
      return () => mm.revert();
    },
    { scope: root, dependencies: [active, state.kind, arriving], revertOnUpdate: true },
  );

  // The picture landed: open the frame onto it, then let go.
  useGSAP(
    () => {
      const el = root.current;
      if (!arriving || !el) return;
      if (prefersReducedMotion()) {
        gsap.to(el, { opacity: 0, duration: 0.25, ease: "power1.out", onComplete: onArrived });
        return;
      }
      const tl = gsap.timeline({ onComplete: onArrived });
      tl.to("[data-slot-content]", { scale: 0.85, opacity: 0, duration: 0.25, ease: "power2.in" })
        .fromTo(
          "[data-slot-spark]",
          { scale: 0, opacity: 1, x: 0, y: 0 },
          {
            scale: () => gsap.utils.random(0.6, 1.2),
            opacity: 0,
            x: () => gsap.utils.random(-70, 70),
            y: () => gsap.utils.random(-60, 60),
            duration: 0.7,
            ease: "power2.out",
            stagger: 0.02,
          },
          0.1,
        )
        .fromTo(
          el,
          { clipPath: "circle(75% at 50% 50%)" },
          { clipPath: "circle(0% at 50% 50%)", duration: 0.75, ease: "power3.inOut" },
          0.15,
        );
    },
    { scope: root, dependencies: [arriving] },
  );

  return (
    <div
      ref={root}
      role="status"
      aria-live="polite"
      aria-label={scene ? `${label}. ${scene}` : label}
      className={cn(
        "@container absolute inset-0 flex items-center justify-center overflow-hidden",
        "bg-[#f4efe6] [background-image:radial-gradient(rgba(120,100,80,0.08)_1px,transparent_1px)] [background-size:14px_14px]",
        "ring-1 ring-inset",
        active ? "ring-magic-300/70" : state.kind === "failed" ? "ring-amber-300" : "ring-ink-900/10",
      )}
    >
      {/* A soft light behind the content while it is drawn. */}
      <span
        data-slot-glow
        aria-hidden
        className={cn(
          "absolute left-1/2 top-1/2 size-[70%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-magic-200/50 opacity-0 blur-2xl",
          active && "opacity-60",
        )}
      />
      {active && (
        <span
          data-slot-sheen
          aria-hidden
          className="absolute inset-y-0 left-0 w-1/3 -skew-x-12 bg-gradient-to-r from-transparent via-white/60 to-transparent"
        />
      )}

      <div data-slot-content className="relative z-10 flex max-w-[88%] flex-col items-center gap-2 text-center">
        <span
          className={cn(
            "flex size-9 items-center justify-center rounded-full bg-white/90 shadow-soft ring-1 @[10rem]:size-11",
            active ? "ring-magic-200 text-magic-600" : state.kind === "failed" ? "ring-amber-200 text-amber-600" : "ring-ink-900/8 text-ink-400",
          )}
        >
          <Icon data-slot-icon className="size-4 @[10rem]:size-5" aria-hidden />
        </span>

        <span className="flex items-center gap-1.5 font-display text-[11px] font-medium text-ink-800 @[10rem]:text-[13px]">
          {label}
          {!active && state.kind !== "failed" && (
            <span aria-hidden className="inline-flex gap-0.5">
              {[0, 1, 2].map((i) => (
                <span key={i} data-slot-dot className="size-1 rounded-full bg-ink-400" />
              ))}
            </span>
          )}
        </span>

        {state.kind === "waiting" && state.names.length > 0 && (
          <span className="hidden max-w-[16rem] text-[11px] leading-snug text-ink-500 @[14rem]:block">{t("slotWaitingHint")}</span>
        )}

        {scene && (
          <span className="hidden max-w-[18rem] text-[11px] italic leading-snug text-ink-600 @[11rem]:line-clamp-3 @[16rem]:text-xs">
            {scene}
          </span>
        )}

        {anchors.length > 0 && (
          <span className="hidden items-center @[9rem]:flex" aria-hidden>
            {anchors.slice(0, FACES).map((anchor, i) => (
              <Face key={anchor.id} anchor={anchor} overlap={i > 0} />
            ))}
            {anchors.length > FACES && (
              <span className="-ml-1.5 flex size-6 items-center justify-center rounded-full bg-white text-[10px] font-semibold text-ink-500 ring-2 ring-white">
                +{anchors.length - FACES}
              </span>
            )}
          </span>
        )}
      </div>

      {/* Sparks for the reveal; still until then. */}
      <span aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 z-20">
        {Array.from({ length: SPARKS }, (_, i) => (
          <Sparkles key={i} data-slot-spark className="absolute -ml-1.5 -mt-1.5 size-3 text-magic-400 opacity-0" />
        ))}
      </span>
    </div>
  );
}

/** A face on the placeholder: the person's portrait, else their sheet, else an initial. */
function Face({ anchor, overlap }: { anchor: Anchor; overlap: boolean }) {
  const project = useProjectsStore((s) => s.current());
  const portrait = project && anchor.castId ? characterAvatarBlobId(project, anchor.castId) : undefined;
  const url = useBlobUrl(portrait ?? anchorThumbBlobId(anchor), "thumb");
  return (
    <span
      title={anchor.name}
      className={cn(
        "inline-flex size-6 items-center justify-center overflow-hidden rounded-full bg-[#eee8de] ring-2 ring-white @[14rem]:size-7",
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
