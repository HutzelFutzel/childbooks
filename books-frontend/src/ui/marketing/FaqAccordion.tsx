"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { ScrollTrigger } from "../lib/gsap";
import { cn } from "../lib/cn";

/**
 * The editorial FAQ list: numbered rows, a serif question and a round "+" that
 * turns into "×". Shared by the landing page and `/pricing` so the two FAQs
 * read as one design.
 *
 * Answers are always in the DOM: the panel collapses with a CSS grid-row
 * transition and `inert`, so they stay indexable and closed ones leave the tab
 * order. Rows carry `data-faq-item` for the parent section's GSAP entrance.
 */
export function FaqAccordion({
  items,
  className,
  idPrefix = "faq",
  initiallyOpen = 0,
}: {
  items: { q: string; a: string }[];
  className?: string;
  /** Prefix for the question/answer ids, unique per page. */
  idPrefix?: string;
  initiallyOpen?: number | null;
}) {
  const [open, setOpen] = useState<number | null>(initiallyOpen);
  return (
    <ul data-faq-list className={className}>
      {items.map((item, i) => {
        const isOpen = open === i;
        return (
          <li key={`${i}-${item.q}`} data-faq-item className="border-b border-ink-200 first:border-t">
            <h3 className="m-0">
              <button
                type="button"
                id={`${idPrefix}-q-${i}`}
                aria-expanded={isOpen}
                aria-controls={`${idPrefix}-a-${i}`}
                onClick={() => setOpen(isOpen ? null : i)}
                className="group flex w-full items-start gap-4 py-5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 sm:gap-6 sm:py-6"
              >
                <span
                  aria-hidden
                  className="font-editorial w-6 shrink-0 pt-1 text-sm font-semibold tabular-nums text-brand-600"
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="font-editorial flex-1 text-[1.1rem] font-semibold leading-snug text-ink-900 sm:text-[1.25rem]">
                  {item.q}
                </span>
                <span
                  aria-hidden
                  className={cn(
                    "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border transition-colors duration-300",
                    isOpen
                      ? "border-brand-500 bg-brand-500 text-white"
                      : "border-ink-200 text-ink-600 group-hover:border-brand-400 group-hover:text-brand-600",
                  )}
                >
                  <Plus
                    className={cn(
                      "size-4 transition-transform duration-300 motion-reduce:transition-none",
                      isOpen && "rotate-45",
                    )}
                  />
                </span>
              </button>
            </h3>
            <div
              id={`${idPrefix}-a-${i}`}
              role="region"
              aria-labelledby={`${idPrefix}-q-${i}`}
              inert={!isOpen}
              onTransitionEnd={(e) => {
                // Opening or closing moves everything below; keep later triggers accurate.
                if (e.target === e.currentTarget && e.propertyName === "grid-template-rows") {
                  ScrollTrigger.refresh();
                }
              }}
              className={cn(
                "grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none",
                isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
              )}
            >
              <div className="overflow-hidden">
                <p className="whitespace-pre-line pb-6 pl-10 pr-10 text-[15px] leading-relaxed text-ink-700 sm:pl-12 sm:pr-14 sm:text-base">
                  {item.a}
                </p>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
