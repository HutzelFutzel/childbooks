"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { cn } from "../../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { scrollToSectionInPlace, type NavItem } from "./navConfig";
import { MobileAccountCard } from "./MobileAccountCard";

/**
 * Mobile / tablet Table of Contents (< lg).
 *
 * Opens like a page being turned down from the header: a GSAP clip-path wipe,
 * then the chapter entries settle in with their page numbers while the dotted
 * leaders ink themselves from left to right. Always mounted so it can animate
 * out; `inert` keeps it out of the tab order and accessibility tree when closed.
 */
export function ContentsSheet({
  id,
  open,
  onClose,
  primary,
  secondary,
  activeHref,
  topOffset,
}: {
  id: string;
  open: boolean;
  onClose: () => void;
  primary: readonly NavItem[];
  secondary: readonly NavItem[];
  activeHref: string | null;
  /** CSS length for the space the header occupies above the sheet. */
  topOffset: string;
}) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const tl = useRef<gsap.core.Timeline | null>(null);

  useGSAP(
    () => {
      const sheet = sheetRef.current;
      if (!sheet) return;
      const m = prefersReducedMotion() ? 0 : 1;

      gsap.set(sheet, { opacity: 0, clipPath: "inset(0% 0% 100% 0%)" });
      tl.current = gsap
        .timeline({ paused: true })
        .to(sheet, {
          opacity: 1,
          clipPath: "inset(0% 0% 0% 0%)",
          duration: 0.55 * m,
          ease: "power4.inOut",
        })
        .fromTo(
          "[data-toc-entry]",
          { y: 18, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.45 * m, stagger: 0.06 * m, ease: "power3.out" },
          0.22 * m,
        )
        .fromTo(
          "[data-toc-leader]",
          { scaleX: 0 },
          { scaleX: 1, duration: 0.5 * m, stagger: 0.06 * m, ease: "power2.out" },
          0.32 * m,
        )
        .fromTo(
          "[data-toc-foot]",
          { y: 16, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.4 * m, stagger: 0.06 * m, ease: "power3.out" },
          0.42 * m,
        );
    },
    { scope: sheetRef },
  );

  useEffect(() => {
    const t = tl.current;
    if (!t) return;
    if (open) t.timeScale(1).play();
    else t.timeScale(1.9).reverse();
  }, [open]);

  const handleItem = (item: NavItem) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    onClose();
    if (scrollToSectionInPlace(item, prefersReducedMotion())) e.preventDefault();
  };

  return (
    <div
      ref={sheetRef}
      id={id}
      role="dialog"
      aria-modal="true"
      aria-label="Site contents"
      inert={!open}
      style={{ paddingTop: topOffset }}
      className="fixed inset-0 opacity-0 [clip-path:inset(0_0_100%_0)] z-[46] overflow-y-auto overscroll-contain bg-canvas lg:hidden"
    >
      {/* Faint paper grain: a soft coral wash in the corner */}
      <div
        aria-hidden
        className="pointer-events-none absolute -right-24 -bottom-24 size-80 rounded-full bg-brand-100/50 blur-3xl"
      />

      <div className="relative mx-auto flex min-h-full max-w-xl flex-col px-6 pt-8 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-8">
        <p
          data-toc-entry
          className="font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-ink-400"
        >
          Contents
        </p>

        <nav aria-label="Mobile contents" className="mt-3">
          <ol className="flex flex-col">
            {primary.map((item, i) => {
              const active = activeHref === item.href;
              return (
                <li key={item.href} data-toc-entry>
                  <Link
                    href={item.href}
                    onClick={handleItem(item)}
                    aria-current={active ? (item.section ? "location" : "page") : undefined}
                    className="group flex items-baseline gap-3 rounded-lg py-3.5 text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900"
                  >
                    <span className="w-6 shrink-0 font-display text-xs font-semibold tabular-nums text-ink-400 transition-colors group-hover:text-brand-600">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span
                      className={cn(
                        "font-display text-[28px] font-semibold leading-none tracking-tight transition-colors group-hover:text-brand-600 sm:text-[32px]",
                        active && "text-brand-600",
                      )}
                    >
                      {item.label}
                    </span>
                    <span
                      aria-hidden
                      data-toc-leader
                      className="mx-1 flex-1 origin-left translate-y-[-3px] border-b-2 border-dotted border-ink-900/15"
                    />
                    <ArrowUpRight
                      aria-hidden
                      className="size-4 shrink-0 self-center text-ink-300 transition-[color,transform] duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-brand-600"
                    />
                  </Link>
                </li>
              );
            })}
          </ol>
        </nav>

        <div
          data-toc-foot
          className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-ink-900/[0.08] pt-5"
        >
          {secondary.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={handleItem(item)}
              className="inline-flex min-h-11 items-center font-display text-[15px] font-medium text-ink-600 transition-colors hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-ink-900"
            >
              {item.label}
            </Link>
          ))}
        </div>

        <div data-toc-foot className="mt-auto pt-10">
          <MobileAccountCard onNavigate={onClose} />
        </div>
      </div>
    </div>
  );
}
