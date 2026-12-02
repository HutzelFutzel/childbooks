"use client";

import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { EditableLink } from "./EditableLink";
import { EditableText } from "./EditableText";
import { SectionEyebrow } from "./SectionEyebrow";
import type { SiteTextMap } from "./content";
import { SITE_TEXT_SLOT_META, type SiteTextSlot } from "@/core/config/siteContent";
import { GSAP_BREAKPOINTS, ScrollTrigger, gsap, useGSAP } from "../lib/gsap";
import { cn } from "../lib/cn";

const def = (slot: SiteTextSlot): string => SITE_TEXT_SLOT_META[slot].defaultValue;

function T({
  slot,
  text,
  as = "span",
  className,
  multiline,
}: {
  slot: SiteTextSlot;
  text: SiteTextMap;
  as?: "span" | "p" | "h2";
  className?: string;
  multiline?: boolean;
}) {
  return (
    <EditableText
      slotId={slot}
      as={as}
      multiline={multiline}
      defaultValue={def(slot)}
      serverValue={text[slot]}
      className={className}
    />
  );
}

/**
 * FAQ — an accordion over the questions the admin maintains in the SEO tab
 * (the same list that feeds the FAQPage structured data, so what visitors read
 * and what search engines index cannot drift apart).
 *
 * Answers are always in the DOM: the panel collapses with a CSS grid-row
 * transition and `inert`, so they stay indexable and closed ones leave the tab
 * order. The panel is CSS-only; GSAP owns just the row's entrance.
 */
export function Faq({
  items,
  text,
}: {
  items: { q: string; a: string }[];
  text: SiteTextMap;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const [open, setOpen] = useState<number | null>(0);

  useGSAP(
    () => {
      const root = sectionRef.current;
      if (!root) return;
      const mm = gsap.matchMedia();

      mm.add(GSAP_BREAKPOINTS.desktop, () => {
        const rule = root.querySelector("[data-eyebrow-rule]");
        if (rule) {
          gsap.from(rule, {
            scaleX: 0,
            duration: 0.9,
            ease: "power3.out",
            scrollTrigger: { trigger: rule, start: "top 90%", once: true },
          });
        }
        const copy = root.querySelectorAll("[data-faq-copy]");
        if (copy.length) {
          gsap.from(copy, {
            autoAlpha: 0,
            y: 26,
            duration: 0.8,
            stagger: 0.1,
            ease: "power3.out",
            scrollTrigger: { trigger: copy[0], start: "top 85%", once: true },
          });
        }
        const rows = root.querySelectorAll("[data-faq-item]");
        if (rows.length) {
          gsap.from(rows, {
            autoAlpha: 0,
            y: 28,
            duration: 0.7,
            stagger: 0.07,
            ease: "power3.out",
            scrollTrigger: { trigger: rows[0], start: "top 88%", once: true },
          });
        }
      });

      mm.add(GSAP_BREAKPOINTS.mobile, () => {
        root.querySelectorAll("[data-faq-copy]").forEach((el) =>
          gsap.from(el, {
            autoAlpha: 0,
            y: 22,
            duration: 0.7,
            ease: "power2.out",
            scrollTrigger: { trigger: el, start: "top 92%", once: true },
          }),
        );
        // The list is long and starts at the fold: one fade for the whole thing.
        const list = root.querySelector("[data-faq-list]");
        if (list) {
          gsap.from(list, {
            autoAlpha: 0,
            y: 22,
            duration: 0.7,
            ease: "power2.out",
            scrollTrigger: { trigger: list, start: "top 92%", once: true },
          });
        }
      });
    },
    { scope: sectionRef, dependencies: [items.length], revertOnUpdate: true },
  );

  if (items.length === 0) return null;

  return (
    <section
      ref={sectionRef}
      id="faq"
      aria-label="Frequently asked questions"
      className="py-editorial-section relative scroll-mt-20 overflow-x-clip bg-canvas"
    >
      <div className="mx-auto max-w-6xl px-6">
        <SectionEyebrow>
          <T slot="faq.eyebrow" text={text} />
        </SectionEyebrow>

        <div className="mt-10 grid gap-10 lg:grid-cols-12 lg:gap-14">
          <div className="lg:col-span-4">
            <div className="lg:sticky lg:top-28">
              <div data-faq-copy>
                <T
                  slot="faq.heading"
                  text={text}
                  as="h2"
                  multiline
                  className="text-editorial-h2 whitespace-pre-line font-bold text-ink-900"
                />
              </div>
              <div data-faq-copy className="mt-5">
                <T
                  slot="faq.subhead"
                  text={text}
                  as="p"
                  multiline
                  className="text-editorial-body max-w-sm whitespace-pre-line text-ink-700"
                />
              </div>
              <div data-faq-copy className="mt-6">
                <EditableLink
                  href="/contact"
                  className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-brand-700 underline-offset-4 hover:underline"
                >
                  <T slot="faq.supportLink" text={text} />
                </EditableLink>
              </div>
            </div>
          </div>

          <ul data-faq-list className="lg:col-span-8">
            {items.map((item, i) => {
              const isOpen = open === i;
              return (
                <li key={`${i}-${item.q}`} data-faq-item className="border-b border-ink-200 first:border-t">
                  <h3 className="m-0">
                    <button
                      type="button"
                      id={`faq-q-${i}`}
                      aria-expanded={isOpen}
                      aria-controls={`faq-a-${i}`}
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
                    id={`faq-a-${i}`}
                    role="region"
                    aria-labelledby={`faq-q-${i}`}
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
        </div>
      </div>
    </section>
  );
}
