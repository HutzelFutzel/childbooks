"use client";

import { useEffect, useRef, useState } from "react";
import { BookHeart, Coins, Heart, Link2 } from "lucide-react";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";
import { HugoCourierSvg } from "../contact/ContactMascot";
import { cn } from "../lib/cn";
import { GSAP_BREAKPOINTS, gsap, useGSAP } from "../lib/gsap";
import type { ReferralStep, ReferralStepIcon } from "./content";

if (typeof window !== "undefined") gsap.registerPlugin(MotionPathPlugin);

const ICONS: Record<ReferralStepIcon, typeof Link2> = {
  link: Link2,
  heart: Heart,
  book: BookHeart,
  coins: Coins,
};

const TINTS = [
  "bg-brand-50 text-brand-600 ring-brand-100",
  "bg-accent-50 text-accent-700 ring-accent-100",
  "bg-paper-200 text-ink-700 ring-ink-900/10",
  "bg-success-50 text-success-700 ring-success-100",
];

/** Width of the line column: desktop centre column / mobile left gutter. */
const COL = { desktop: 96, mobile: 44 };

/**
 * A wobbly hand-inked line from x = w/2, top to bottom, in real pixels (so the
 * SVG never stretches and Hugo can ride it with MotionPathPlugin).
 */
function inkPath(width: number, height: number): string {
  const cx = width / 2;
  const amp = Math.min(16, width / 4);
  const seg = 170;
  const n = Math.max(1, Math.round(height / seg));
  const step = height / n;
  let d = `M${cx} 0`;
  for (let i = 0; i < n; i++) {
    const y = i * step;
    const a = i % 2 ? -amp : amp;
    d += ` C${cx + a} ${y + step * 0.33} ${cx + a} ${y + step * 0.66} ${cx} ${y + step}`;
  }
  return d;
}

/**
 * "Pass the story on": the referral journey as one inked line that draws
 * itself as you scroll, with Hugo (or the admin's `affiliateMascot`) riding it. Steps alternate
 * sides on desktop; on phones the line runs down the left gutter.
 *
 * All step copy is plain server-provided text in the DOM (it's what the page
 * ranks and gets quoted on); the line and Hugo are decoration (`aria-hidden`).
 */
export function ReferralPath({
  steps,
  riderUrl,
  riderAlt,
}: {
  steps: ReferralStep[];
  /** Admin-configured rider (`branding.affiliateMascot`, else `contactMascot`); null = built-in Hugo. */
  riderUrl?: string | null;
  riderAlt?: string;
}) {
  const root = useRef<HTMLOListElement>(null);
  const [box, setBox] = useState<{ h: number; desktop: boolean } | null>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const measure = () => setBox({ h: Math.round(el.offsetHeight), desktop: mq.matches });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    mq.addEventListener("change", measure);
    return () => {
      ro.disconnect();
      mq.removeEventListener("change", measure);
    };
  }, []);

  const width = box?.desktop ? COL.desktop : COL.mobile;
  const d = box ? inkPath(width, box.h) : "";

  useGSAP(
    () => {
      if (!box) return;
      const el = root.current!;
      const q = gsap.utils.selector(el);
      const mm = gsap.matchMedia();

      mm.add(
        { desktop: GSAP_BREAKPOINTS.desktop, mobile: GSAP_BREAKPOINTS.mobile },
        (ctx) => {
          const { desktop } = ctx.conditions as { desktop: boolean };
          const line = el.querySelector<SVGPathElement>("[data-ink-line]")!;
          const hugo = q("[data-hugo]")[0];

          const ride = { path: line, align: line, alignOrigin: [0.5, 0.5] };
          gsap.set(hugo, { motionPath: { ...ride, end: 0 } });

          const tl = gsap.timeline({
            defaults: { ease: "none" },
            scrollTrigger: { trigger: el, start: "top 70%", end: "bottom 60%", scrub: 0.8 },
          });
          tl.fromTo(line, { drawSVG: "0%" }, { drawSVG: "100%" }, 0).to(
            hugo,
            { motionPath: ride },
            0,
          );

          q("[data-step]").forEach((step) => {
            const badge = step.querySelector("[data-step-badge]");
            const card = step.querySelector("[data-step-card]");
            const note = step.querySelector("[data-step-note]");
            const fromLeft = step.getAttribute("data-side") === "left";
            const st = { trigger: step, start: "top 78%", once: true };
            if (badge) gsap.from(badge, { scale: 0, rotation: -25, duration: 0.6, ease: "back.out(2.2)", scrollTrigger: st });
            if (card)
              gsap.from(card, {
                x: desktop ? (fromLeft ? -40 : 40) : 24,
                autoAlpha: 0,
                duration: 0.8,
                ease: "power3.out",
                scrollTrigger: st,
              });
            if (note) gsap.from(note, { autoAlpha: 0, rotation: -6, y: 10, duration: 0.7, delay: 0.25, scrollTrigger: st });
          });
        },
      );

      mm.add(GSAP_BREAKPOINTS.reduceMotion, () => {
        const line = el.querySelector<SVGPathElement>("[data-ink-line]");
        const hugo = q("[data-hugo]")[0];
        if (line && hugo) gsap.set(hugo, { motionPath: { path: line, align: line, alignOrigin: [0.5, 0.5], end: 1 } });
      });

      return () => mm.revert();
    },
    { scope: root, dependencies: [d], revertOnUpdate: true },
  );

  return (
    <ol ref={root} className="relative">
      {/* The inked line + Hugo (decoration only) */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 lg:left-1/2 lg:-translate-x-1/2"
        style={{ width }}
      >
        {box && (
          <svg width={width} height={box.h} viewBox={`0 0 ${width} ${box.h}`} fill="none" className="overflow-visible">
            <path d={d} stroke="var(--color-ink-200)" strokeWidth="2" strokeDasharray="2 8" strokeLinecap="round" />
            <path
              data-ink-line
              d={d}
              stroke="var(--color-brand-500)"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </svg>
        )}
        <div data-hugo className="absolute left-0 top-0 size-14 lg:size-[4.5rem]">
          {riderUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={riderUrl}
              alt={riderAlt ?? ""}
              className="size-full object-contain drop-shadow-[0_6px_12px_rgba(20,22,58,0.18)]"
            />
          ) : (
            <HugoCourierSvg className="size-full drop-shadow-[0_6px_12px_rgba(20,22,58,0.18)]" />
          )}
        </div>
      </div>

      {steps.map((step, i) => {
        const Icon = ICONS[step.icon];
        const left = i % 2 === 0;
        return (
          <li
            key={step.title}
            data-step
            data-side={left ? "left" : "right"}
            className={cn(
              "relative grid grid-cols-[44px_1fr] gap-x-5 pb-14 last:pb-2 lg:grid-cols-[1fr_96px_1fr] lg:gap-x-10 lg:pb-24",
            )}
          >
            {/* Number badge on the line */}
            <div className="relative z-10 flex justify-center pt-1 lg:col-start-2 lg:row-start-1">
              <span
                data-step-badge
                className="flex size-11 items-center justify-center rounded-full border-2 border-brand-500 bg-canvas font-editorial text-lg font-bold text-brand-600 shadow-soft lg:size-12"
              >
                {i + 1}
              </span>
            </div>

            {/* The step card */}
            <div
              data-step-card
              className={cn(
                "lg:row-start-1",
                left ? "lg:col-start-1 lg:text-right" : "lg:col-start-3",
              )}
            >
              <div
                className={cn(
                  "relative rounded-3xl border border-ink-900/[0.07] bg-white p-6 shadow-soft sm:p-7",
                  left ? "lg:ml-auto" : "",
                  "max-w-md",
                )}
              >
                <span
                  className={cn(
                    "mb-4 inline-flex size-12 items-center justify-center rounded-2xl ring-1",
                    TINTS[i % TINTS.length],
                  )}
                >
                  <Icon className="size-6" strokeWidth={1.75} />
                </span>
                <h3 className="font-editorial text-xl font-semibold leading-snug text-ink-900 sm:text-2xl">
                  {step.title}
                </h3>
                <p className="mt-2 text-[15px] leading-relaxed text-ink-600">{step.body}</p>
              </div>
            </div>

            {/* Handwritten margin note on the empty side (desktop) */}
            <p
              data-step-note
              aria-hidden
              className={cn(
                "hidden self-center font-hand text-2xl text-brand-600 lg:row-start-1 lg:block",
                left ? "lg:col-start-3 -rotate-3" : "lg:col-start-1 rotate-2 text-right",
              )}
            >
              {left ? "← " : ""}
              {step.note}
              {left ? "" : " →"}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
