"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { cn } from "../../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { scrollToSectionInPlace, type NavItem } from "./navConfig";

/**
 * Desktop margin links. A single hand-inked coral underline glides between
 * links (GSAP `quickTo` on x/width) and re-draws its stroke every time it
 * lands, like a pen underlining a word in a picture book.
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

  useGSAP(
    () => {
      const wrap = wrapRef.current;
      const mark = markRef.current;
      const path = pathRef.current;
      if (!wrap || !mark || !path) return;
      const reduce = prefersReducedMotion();

      const label = target
        ? wrap.querySelector<HTMLElement>(`[data-nav-href="${target}"] [data-nav-label]`)
        : null;

      if (!label) {
        gsap.to(mark, { autoAlpha: 0, duration: reduce ? 0 : 0.2, overwrite: "auto" });
        return;
      }

      const wrapBox = wrap.getBoundingClientRect();
      const box = label.getBoundingClientRect();
      const x = box.left - wrapBox.left;
      const width = box.width;
      const hidden = gsap.getProperty(mark, "autoAlpha") === 0;

      if (hidden || reduce) {
        gsap.set(mark, { x, width });
        gsap.to(mark, { autoAlpha: 1, duration: reduce ? 0 : 0.15, overwrite: "auto" });
      } else {
        gsap.to(mark, {
          x,
          width,
          autoAlpha: 1,
          duration: 0.5,
          ease: "power3.out",
          overwrite: "auto",
        });
      }

      gsap.fromTo(
        path,
        { strokeDashoffset: reduce ? 0 : 1 },
        { strokeDashoffset: 0, duration: reduce ? 0 : 0.55, ease: "power2.inOut", delay: hidden ? 0 : 0.08 },
      );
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
        gsap.set(mark, { x: box.left - wrapBox.left, width: box.width });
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
