"use client";

import { useId, useRef } from "react";
import { cn } from "../lib/cn";
import { GSAP_BREAKPOINTS, gsap, useGSAP } from "../lib/gsap";

/**
 * The "your letter is on its way" moment shared by the contact and affiliate
 * forms: a sheet slides into an envelope, the flap folds shut, a wax seal
 * presses on, a stamp lands and gets postmarked, then the envelope breathes.
 *
 * Pure inline SVG + one GSAP timeline. With reduced motion it renders sealed.
 */
export function SealedEnvelope({
  initial = "H",
  className,
}: {
  /** One character pressed into the wax seal. */
  initial?: string;
  className?: string;
}) {
  const root = useRef<SVGSVGElement>(null);
  const clipId = `env-mouth-${useId().replace(/:/g, "")}`;

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      const q = gsap.utils.selector(root);

      mm.add(GSAP_BREAKPOINTS.reduceMotion, () => {
        gsap.set(q("[data-flap-open]"), { autoAlpha: 0 });
      });

      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
        tl.from(root.current, { y: 24, autoAlpha: 0, scale: 0.94, duration: 0.5, transformOrigin: "50% 100%" })
          .from(q("[data-sheet]"), { y: -72, duration: 0.75, ease: "power2.inOut" }, "-=0.1")
          .to(q("[data-flap-open]"), { scaleY: 0, svgOrigin: "120 74", duration: 0.28, ease: "power2.in" })
          .set(q("[data-flap-open]"), { autoAlpha: 0 })
          .from(q("[data-flap]"), { scaleY: 0, svgOrigin: "120 74", duration: 0.32, ease: "back.out(1.6)" })
          .from(q("[data-seal]"), { scale: 0, svgOrigin: "120 124", duration: 0.45, ease: "back.out(2.4)" }, "-=0.05")
          .from(
            q("[data-stamp]"),
            { y: -60, x: 20, rotation: 28, autoAlpha: 0, svgOrigin: "190 104", duration: 0.55, ease: "bounce.out" },
            "-=0.15",
          )
          .from(q("[data-postmark]"), { drawSVG: 0, duration: 0.6, stagger: 0.08, ease: "power1.inOut" }, "-=0.2")
          .to(root.current, { y: -6, duration: 1.8, ease: "sine.inOut", yoyo: true, repeat: -1 });
      });

      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <svg
      ref={root}
      viewBox="0 0 240 180"
      fill="none"
      aria-hidden="true"
      className={cn("h-auto w-full max-w-[16rem] overflow-visible drop-shadow-[0_18px_28px_rgba(20,22,58,0.14)]", className)}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="0" y="-60" width="240" height="134" />
          <path d="M24 74 L120 128 L216 74 L216 170 L24 170 Z" />
        </clipPath>
      </defs>

      {/* Back of the envelope */}
      <rect x="24" y="74" width="192" height="96" rx="8" fill="var(--color-paper-400)" />

      {/* Open flap (behind the sheet) */}
      <path
        data-flap-open
        d="M24 74 L120 20 L216 74 Z"
        fill="var(--color-paper-300)"
        stroke="var(--color-ink-900)"
        strokeOpacity="0.12"
        strokeLinejoin="round"
      />

      {/* The letter sheet, clipped so it disappears into the pocket */}
      <g clipPath={`url(#${clipId})`}>
        <g data-sheet>
          <rect x="44" y="80" width="152" height="84" rx="4" fill="#fff" stroke="var(--color-ink-900)" strokeOpacity="0.1" />
          <path d="M58 94 H140" stroke="var(--color-brand-500)" strokeWidth="3" strokeLinecap="round" />
          {[106, 116, 126, 136, 146].map((y, i) => (
            <path key={y} d={`M58 ${y} H${i % 2 ? 168 : 182}`} stroke="var(--color-ink-300)" strokeWidth="2" strokeLinecap="round" />
          ))}
        </g>
      </g>

      {/* Front pocket */}
      <path
        d="M24 82 Q24 74 32 78 L120 128 L208 78 Q216 74 216 82 L216 162 Q216 170 208 170 L32 170 Q24 170 24 162 Z"
        fill="var(--color-paper-200)"
        stroke="var(--color-ink-900)"
        strokeOpacity="0.1"
      />
      <path d="M24 170 L104 116 M216 170 L136 116" stroke="var(--color-ink-900)" strokeOpacity="0.08" strokeWidth="1.5" />

      {/* Closed flap */}
      <path
        data-flap
        d="M24 74 L120 128 L216 74 Z"
        fill="var(--color-paper-300)"
        stroke="var(--color-ink-900)"
        strokeOpacity="0.14"
        strokeLinejoin="round"
      />

      {/* Wax seal */}
      <g data-seal>
        <path
          d="M120 108 c6 -2 10 2 13 6 c4 2 6 7 4 12 c1 6 -3 10 -8 12 c-4 4 -10 4 -14 1 c-6 0 -10 -5 -10 -10 c-3 -5 -1 -11 4 -14 c2 -5 7 -8 11 -7 Z"
          fill="var(--color-brand-600)"
        />
        <circle cx="120" cy="124" r="10.5" fill="var(--color-brand-500)" stroke="var(--color-brand-700)" strokeOpacity="0.5" />
        <text
          x="120"
          y="128.5"
          textAnchor="middle"
          fontFamily="var(--font-editorial)"
          fontSize="13"
          fontWeight="700"
          fill="var(--color-brand-50)"
        >
          {initial.slice(0, 1).toUpperCase()}
        </text>
      </g>

      {/* Stamp + postmark */}
      <g data-stamp>
        <rect x="174" y="88" width="30" height="34" rx="2" fill="#fff" stroke="var(--color-ink-900)" strokeOpacity="0.15" strokeDasharray="2 2" />
        <rect x="178" y="92" width="22" height="26" rx="1.5" fill="var(--color-accent-200)" />
        <circle cx="189" cy="101" r="5" fill="var(--color-accent-500)" />
        <path d="M180 116 L186 108 L191 113 L195 109 L199 116 Z" fill="var(--color-brand-500)" />
      </g>
      <g stroke="var(--color-ink-700)" strokeOpacity="0.55" strokeWidth="1.5" strokeLinecap="round" fill="none">
        <circle data-postmark cx="168" cy="106" r="13" />
        <path data-postmark d="M150 100 q8 -4 16 0 t16 0 t16 0" />
        <path data-postmark d="M150 107 q8 -4 16 0 t16 0 t16 0" />
        <path data-postmark d="M150 114 q8 -4 16 0 t16 0 t16 0" />
      </g>
    </svg>
  );
}
