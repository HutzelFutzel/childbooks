"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { cn } from "../../lib/cn";
import { prefersReducedMotion } from "../../lib/gsap";
import { InkUnderline, useInkUnderline } from "../../components/InkUnderline";
import { scrollToSectionInPlace, type NavItem } from "./navConfig";

/**
 * Desktop margin links, marked by the shared hand-inked coral underline
 * (`useInkUnderline`), which follows hover and the active/scroll-spy link.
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
  const [hovered, setHovered] = useState<string | null>(null);
  const target = hovered ?? activeHref;
  const { markRef, pathRef } = useInkUnderline(
    wrapRef,
    target ? `[data-nav-href="${target}"] [data-nav-label]` : null,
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
      <InkUnderline markRef={markRef} pathRef={pathRef} />
    </div>
  );
}
