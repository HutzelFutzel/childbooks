"use client";

import { useRef } from "react";
import Link from "next/link";
import { InkUnderline, useInkUnderline } from "../components/InkUnderline";
import { cn } from "../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";

export interface ContentsItem {
  id: string;
  label: string;
  numeral: string;
}

const INK_PATH = "M1.5 5.2 C 18 2.6, 34 6.4, 52 4.4 S 84 2.8, 98.5 4.6";

/**
 * The account's table of contents (desktop): chapter numerals beside each
 * section, and the brand's coral ink underline under the current chapter. It
 * inks itself in once, then glides (x, y and width) to the new chapter when the
 * section changes. It marks only where you are: following the pointer made it
 * trail across entries nobody was pointing at. Hover is a quiet nudge instead.
 */
export function ContentsNav({ items, active }: { items: ContentsItem[]; active: string }) {
  const navRef = useRef<HTMLElement>(null);
  const markRef = useRef<HTMLSpanElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const target = active;
  const targetRef = useRef(target);
  const glide = useRef<{ x: gsap.QuickToFunc; y: gsap.QuickToFunc; width: gsap.QuickToFunc } | null>(null);
  const shown = useRef(false);

  // Added up to the nav rather than read off the label alone: the account's
  // opening animation leaves a transform on each entry, which makes the entry
  // the label's offset parent. Offsets also ignore transforms still running.
  const measure = (label: HTMLElement) => {
    let x = 0;
    let y = 0;
    let el: HTMLElement | null = label;
    while (el && el !== navRef.current) {
      x += el.offsetLeft;
      y += el.offsetTop;
      el = el.offsetParent as HTMLElement | null;
    }
    return { x, y: y + label.offsetHeight - 3, width: label.offsetWidth };
  };

  // Keep the mark glued to its word when fonts load or the column reflows.
  useGSAP(
    () => {
      const nav = navRef.current;
      if (!nav) return;
      const ro = new ResizeObserver(() => {
        const label = nav.querySelector<HTMLElement>(`[data-toc-label="${targetRef.current}"]`);
        if (label && markRef.current && shown.current) gsap.set(markRef.current, measure(label));
      });
      ro.observe(nav);
      return () => {
        ro.disconnect();
        // useGSAP reverts every tween on unmount, the glide included: start
        // fresh (and ink in again) if the nav mounts again (Strict Mode, HMR).
        glide.current = null;
        shown.current = false;
      };
    },
    { scope: navRef },
  );

  useGSAP(
    () => {
      targetRef.current = target;
      const nav = navRef.current;
      const mark = markRef.current;
      const path = pathRef.current;
      if (!nav || !mark || !path) return;
      const label = nav.querySelector<HTMLElement>(`[data-toc-label="${target}"]`);
      if (!label) return;
      const reduce = prefersReducedMotion();
      const to = measure(label);

      if (!glide.current) {
        glide.current = {
          x: gsap.quickTo(mark, "x", { duration: 0.42, ease: "power3.out" }),
          y: gsap.quickTo(mark, "y", { duration: 0.42, ease: "power3.out" }),
          width: gsap.quickTo(mark, "width", { duration: 0.42, ease: "power3.out" }),
        };
      }

      if (!shown.current || reduce) {
        shown.current = true;
        gsap.set(mark, { ...to, autoAlpha: 1 });
        gsap.fromTo(
          path,
          { strokeDashoffset: reduce ? 0 : 1 },
          { strokeDashoffset: 0, duration: reduce ? 0 : 0.55, ease: "power2.out", delay: reduce ? 0 : 0.45 },
        );
        return;
      }
      glide.current.x(to.x);
      glide.current.y(to.y);
      glide.current.width(to.width);
    },
    { dependencies: [target, items.length], scope: navRef },
  );

  return (
    <nav
      ref={navRef}
      aria-label="Account"
      className="relative flex flex-col"
    >
      {items.map((item) => {
        const current = item.id === active;
        return (
          <Link
            key={item.id}
            href={`/account/${item.id}`}
            aria-current={current ? "page" : undefined}
            data-toc-item
            className="group flex items-baseline gap-4 rounded-lg py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-brand-400/40"
          >
            <span
              className={cn(
                "w-6 shrink-0 font-editorial text-sm font-semibold tabular-nums transition-colors",
                current ? "text-brand-600" : "text-ink-400 group-hover:text-ink-600",
              )}
            >
              {item.numeral}
            </span>
            <span
              data-toc-label={item.id}
              className={cn(
                "text-base transition-colors",
                current
                  ? "font-semibold text-ink-900"
                  : "font-medium text-ink-500 transition-[color,translate] duration-300 group-hover:translate-x-1 group-hover:text-ink-900 group-focus-visible:translate-x-1",
              )}
            >
              {item.label}
            </span>
          </Link>
        );
      })}
      <span
        ref={markRef}
        aria-hidden
        className="pointer-events-none invisible absolute top-0 left-0 h-2 w-0 opacity-0"
      >
        <svg viewBox="0 0 100 8" preserveAspectRatio="none" className="h-full w-full overflow-visible">
          <path
            ref={pathRef}
            d={INK_PATH}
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
    </nav>
  );
}

/** The same contents as a scrollable row of chapters, for phones and tablets. */
export function ContentsChips({ items, active }: { items: ContentsItem[]; active: string }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const { markRef, pathRef } = useInkUnderline(rowRef, `[data-toc-chip="${active}"]`);

  // Bring the current chapter into view when it is off the edge of the row.
  useGSAP(
    () => {
      const row = rowRef.current;
      const chip = row?.querySelector<HTMLElement>(`[data-toc-chip="${active}"]`);
      if (!row || !chip) return;
      const left = chip.offsetLeft - 16;
      const right = chip.offsetLeft + chip.offsetWidth + 16 - row.clientWidth;
      if (left < row.scrollLeft) row.scrollTo({ left, behavior: "smooth" });
      else if (right > row.scrollLeft) row.scrollTo({ left: right, behavior: "smooth" });
    },
    { dependencies: [active], scope: rowRef },
  );

  return (
    <nav aria-label="Account" className="-mx-4 sm:-mx-6">
      <div ref={rowRef} className="relative flex gap-1 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:px-6">
        {items.map((item) => {
          const current = item.id === active;
          return (
            <Link
              key={item.id}
              href={`/account/${item.id}`}
              aria-current={current ? "page" : undefined}
              className="flex shrink-0 items-baseline gap-1.5 rounded-lg px-2.5 py-2 outline-none focus-visible:ring-2 focus-visible:ring-brand-400/40"
            >
              <span className={cn("font-editorial text-xs font-semibold", current ? "text-brand-600" : "text-ink-400")}>
                {item.numeral}
              </span>
              <span
                data-toc-chip={item.id}
                className={cn("text-sm whitespace-nowrap", current ? "font-semibold text-ink-900" : "font-medium text-ink-500")}
              >
                {item.label}
              </span>
            </Link>
          );
        })}
        <InkUnderline markRef={markRef} pathRef={pathRef} className="bottom-2.5" />
      </div>
    </nav>
  );
}
