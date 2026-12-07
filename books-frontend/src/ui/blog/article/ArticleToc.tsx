"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";

export interface TocItem {
  id: string;
  label: string;
}

/**
 * "On this page": an index card pinned beside the article sheet (desktop).
 * Plain in-page links; the section being read is marked by a coral chalk dot
 * that glides between entries (GSAP), found with an IntersectionObserver.
 */
export function ArticleToc({ items }: { items: TocItem[] }) {
  const listRef = useRef<HTMLOListElement>(null);
  const dotRef = useRef<HTMLSpanElement>(null);
  const [active, setActive] = useState<string | null>(items[0]?.id ?? null);

  useEffect(() => {
    const targets = items
      .map((i) => document.getElementById(i.id))
      .filter((el): el is HTMLElement => !!el);
    if (!targets.length) return;
    const visible = new Map<string, boolean>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) visible.set(e.target.id, e.isIntersecting);
        // The first heading inside the reading band wins; else keep the last one passed.
        const inBand = targets.find((t) => visible.get(t.id));
        if (inBand) return setActive(inBand.id);
        const passed = targets.filter((t) => t.getBoundingClientRect().top < window.innerHeight * 0.25);
        if (passed.length) setActive(passed[passed.length - 1].id);
      },
      { rootMargin: "-18% 0px -68% 0px" },
    );
    targets.forEach((t) => io.observe(t));
    return () => io.disconnect();
  }, [items]);

  useGSAP(
    () => {
      const list = listRef.current;
      const dot = dotRef.current;
      const link = list?.querySelector<HTMLElement>(`[data-toc="${CSS.escape(active ?? "")}"]`);
      if (!list || !dot || !link) return;
      const y = link.offsetTop + link.offsetHeight / 2 - 4;
      if (prefersReducedMotion()) gsap.set(dot, { y, autoAlpha: 1 });
      else gsap.to(dot, { y, autoAlpha: 1, duration: 0.5, ease: "back.out(2)" });
    },
    { dependencies: [active], scope: listRef },
  );

  if (items.length < 2) return null;

  return (
    <nav aria-label="On this page" className="index-card pinned-shadow relative rotate-[1.2deg] px-5 pb-5 pt-3 [--rule-top:2.9rem]">
      <span aria-hidden className="magnet" data-color="coral" style={{ left: "calc(50% - 11px)", top: -9 }} />
      <p className="flex h-[calc(2.9rem-0.75rem)] items-center font-hand text-[1.45rem] font-bold leading-none text-ink-800">
        On this page
      </p>
      <ol ref={listRef} className="relative mt-3 list-none space-y-0 p-0 pl-4">
        <span
          ref={dotRef}
          aria-hidden
          className="invisible absolute left-0 top-0 size-2 rounded-full bg-brand-500 shadow-[0_0_0_3px_rgba(249,106,77,0.18)]"
        />
        {items.map((item) => (
          <li key={item.id}>
            <a
              href={`#${item.id}`}
              data-toc={item.id}
              aria-current={active === item.id ? "location" : undefined}
              className={cn(
                "block py-[0.3rem] text-[13.5px] leading-[1.3] transition-colors",
                active === item.id ? "font-semibold text-ink-900" : "text-ink-500 hover:text-ink-800",
              )}
            >
              {item.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
