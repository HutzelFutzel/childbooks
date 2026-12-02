"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { cn } from "../../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { scrollToSectionInPlace, type NavItem } from "./navConfig";

/**
 * Desktop margin links. A single hand-inked coral underline inks itself in
 * under the first word you point at (like a pen in a picture book), then
 * glides between links (GSAP `quickTo` on x/width) while staying drawn.
 */
export function NavLinks({
  items,
  activeHref,
  className,
}: {
  items: readonly NavItem[];
  activeHref: string | null;
  className?: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLSpanElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const target = hovered ?? activeHref;

  // Long-lived tweens, created once: `quickTo` retargets the running tween
  // instead of stacking a new one per hover, so fast sweeps stay smooth.
  const glide = useRef<{ x: gsap.QuickToFunc; width: gsap.QuickToFunc } | null>(null);
  const draw = useRef<gsap.core.Tween | null>(null);
  const fade = useRef<gsap.core.Tween | null>(null);
  const shown = useRef(false);

  useGSAP(
    () => {
      const mark = markRef.current;
      if (!mark) return;
      glide.current = {
        x: gsap.quickTo(mark, "x", { duration: 0.35, ease: "power3.out" }),
        width: gsap.quickTo(mark, "width", { duration: 0.35, ease: "power3.out" }),
      };
    },
    { scope: wrapRef },
  );

  useGSAP(
    () => {
      const wrap = wrapRef.current;
      const mark = markRef.current;
      const path = pathRef.current;
      if (!wrap || !mark || !path || !glide.current) return;
      const reduce = prefersReducedMotion();

      const label = target
        ? wrap.querySelector<HTMLElement>(`[data-nav-href="${target}"] [data-nav-label]`)
        : null;

      fade.current?.kill();

      if (!label) {
        // Small delay so brushing past the edge of the row doesn't flicker.
        fade.current = gsap.to(mark, {
          autoAlpha: 0,
          duration: reduce ? 0 : 0.18,
          delay: reduce ? 0 : 0.12,
          onComplete: () => {
            shown.current = false;
          },
        });
        return;
      }

      const wrapBox = wrap.getBoundingClientRect();
      const box = label.getBoundingClientRect();
      const x = box.left - wrapBox.left;
      const width = box.width;

      if (!shown.current || reduce) {
        // Appearing: place it under the word, then ink the stroke in.
        shown.current = true;
        glide.current.x(x, x);
        glide.current.width(width, width);
        gsap.set(mark, { autoAlpha: 1 });
        draw.current?.kill();
        draw.current = gsap.fromTo(
          path,
          { strokeDashoffset: reduce ? 0 : 1 },
          { strokeDashoffset: 0, duration: reduce ? 0 : 0.45, ease: "power2.out" },
        );
      } else {
        // Already visible: glide, keeping the stroke fully drawn.
        gsap.set(mark, { autoAlpha: 1 });
        glide.current.x(x);
        glide.current.width(width);
      }
    },
    { dependencies: [target], scope: wrapRef },
  );

  // Keep the underline glued to its word when the row reflows (resize, font
  // swap) without re-drawing the stroke.
  useGSAP(
    () => {
      const wrap = wrapRef.current;
      const mark = markRef.current;
      if (!wrap || !mark) return;
      const ro = new ResizeObserver(() => {
        const current = wrap.querySelector<HTMLElement>(
          "[data-nav-lit] [data-nav-label]",
        );
        if (!current) return;
        const wrapBox = wrap.getBoundingClientRect();
        const box = current.getBoundingClientRect();
        const x = box.left - wrapBox.left;
        glide.current?.x(x, x);
        glide.current?.width(box.width, box.width);
      });
      ro.observe(wrap);
      return () => ro.disconnect();
    },
    { scope: wrapRef },
  );

  return (
    <div
      ref={wrapRef}
      onMouseLeave={() => setHovered(null)}
      className={cn("relative items-center gap-7", className)}
    >
      {items.map((item) => {
        const active = activeHref === item.href;
        const lit = target === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            data-nav-href={item.href}
            data-nav-lit={lit || undefined}
            aria-current={active ? (item.section ? "location" : "page") : undefined}
            onMouseEnter={() => setHovered(item.href)}
            onFocus={() => setHovered(item.href)}
            onBlur={() => setHovered(null)}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              if (scrollToSectionInPlace(item, prefersReducedMotion())) e.preventDefault();
            }}
            className={cn(
              "relative rounded-md py-2.5 font-display text-[15px] font-medium tracking-[-0.01em] transition-colors duration-200",
              "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink-900",
              lit || active ? "text-ink-900" : "text-ink-600 hover:text-ink-900",
            )}
          >
            <span data-nav-label>{item.label}</span>
          </Link>
        );
      })}

      {/* Hand-inked underline shared by all links */}
      <span
        ref={markRef}
        aria-hidden
        className="pointer-events-none invisible absolute bottom-0.5 left-0 h-2 w-0 opacity-0"
      >
        <svg viewBox="0 0 100 8" preserveAspectRatio="none" className="h-full w-full overflow-visible">
          <path
            ref={pathRef}
            d="M1.5 5.2 C 18 2.6, 34 6.4, 52 4.4 S 84 2.8, 98.5 4.6"
            pathLength={1}
            fill="none"
            stroke="var(--color-brand-600)"
            strokeWidth={2.25}
            strokeLinecap="round"
            strokeDasharray={1}
            strokeDashoffset={1}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </span>
    </div>
  );
}
