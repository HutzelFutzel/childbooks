"use client";

import { useRef } from "react";
import { EditableImage } from "./EditableImage";
import { EditableText } from "./EditableText";
import { SectionEyebrow } from "./SectionEyebrow";
import type { SiteImageSlot } from "@/core/config/siteImages";
import type { SiteTextSlot } from "@/core/config/siteContent";
import type { SiteImagesMap, SiteTextMap } from "./content";
import { GSAP_BREAKPOINTS, gsap, useGSAP } from "../lib/gsap";

const STEPS: {
  number: string;
  imageSlot: SiteImageSlot;
  titleSlot: SiteTextSlot;
  bodySlot: SiteTextSlot;
  defaultTitle: string;
  defaultBody: string;
}[] = [
  {
    number: "01",
    imageSlot: "how.step1",
    titleSlot: "how.step1.title",
    bodySlot: "how.step1.body",
    defaultTitle: "Shape your story",
    defaultBody:
      "Write every word yourself, or give the AI a few guardrails and let it draft. Your child, friends and family can all star in the tale.",
  },
  {
    number: "02",
    imageSlot: "how.step2",
    titleSlot: "how.step2.title",
    bodySlot: "how.step2.body",
    defaultTitle: "Make it yours",
    defaultBody:
      "Design your characters once, then illustrate every page in the style you love. Preview the whole book before you order.",
  },
  {
    number: "03",
    imageSlot: "how.step3",
    titleSlot: "how.step3.title",
    bodySlot: "how.step3.body",
    defaultTitle: "Print & cherish",
    defaultBody: "We’ll beautifully print and deliver your book, ready for a lifetime of storytime.",
  },
];

/**
 * Phase 3 — "How it works" (01 · 02 · 03).
 *
 * - Eyebrow + hairline rule (the eyebrow is the section's `h2`; the sketch has
 *   no larger headline here), then three equal columns. Each column is a
 *   circled step number beside a serif title, a short paragraph, and the
 *   transparent mascot cutout (Hugo, Momo & Otto, Scout) anchored to a shared
 *   baseline with `mt-auto`.
 * - Below `md` the columns stack into compact cards; the cutout is capped at
 *   240px and centred so a phone never scrolls past three giant mascots.
 * - Responsive GSAP (`gsap.matchMedia()`):
 *   - Desktop (`lg+`): the rule draws in, then the three columns stagger left
 *     to right with a small pop on each number badge.
 *   - Mobile/Tablet (`< lg`): each step reveals on its own as it scrolls in,
 *     so nothing waits on content that is still below the fold.
 *   - Reduced motion: neither branch runs, the section simply renders.
 */
export function HowItWorks({ images, text }: { images: SiteImagesMap; text: SiteTextMap }) {
  const sectionRef = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const root = sectionRef.current;
      if (!root) return;
      const mm = gsap.matchMedia();

      mm.add(GSAP_BREAKPOINTS.desktop, () => {
        const rule = root.querySelector("[data-eyebrow-rule]");
        const steps = root.querySelectorAll("[data-how-step]");
        const badges = root.querySelectorAll("[data-how-badge]");

        if (rule) {
          gsap.from(rule, {
            scaleX: 0,
            duration: 0.9,
            ease: "power3.out",
            scrollTrigger: { trigger: rule, start: "top 90%", once: true },
          });
        }

        const tl = gsap.timeline({
          scrollTrigger: { trigger: root.querySelector("[data-how-grid]"), start: "top 82%", once: true },
        });
        tl.from(steps, { y: 26, opacity: 0, stagger: 0.14, duration: 0.7, ease: "power3.out" }).from(
          badges,
          { scale: 0.6, opacity: 0, stagger: 0.14, duration: 0.5, ease: "back.out(1.8)" },
          0.1,
        );
      });

      mm.add(GSAP_BREAKPOINTS.mobile, () => {
        root.querySelectorAll("[data-how-step]").forEach((step) => {
          gsap.from(step, {
            y: 18,
            opacity: 0,
            duration: 0.6,
            ease: "power2.out",
            scrollTrigger: { trigger: step, start: "top 90%", once: true },
          });
        });
      });
    },
    { scope: sectionRef },
  );

  return (
    <section
      ref={sectionRef}
      id="how-it-works"
      aria-labelledby="how-it-works-title"
      className="py-editorial-section scroll-mt-20 overflow-x-clip bg-canvas"
    >
      <div className="mx-auto max-w-6xl px-6">
        <SectionEyebrow as="h2" id="how-it-works-title">
          <EditableText
            slotId="how.eyebrow"
            as="span"
            defaultValue="HOW IT WORKS"
            serverValue={text["how.eyebrow"]}
          />
        </SectionEyebrow>

        <ol data-how-grid className="mt-10 grid gap-10 md:grid-cols-3 md:gap-8 lg:gap-12 lg:mt-12">
          {STEPS.map(({ number, imageSlot, titleSlot, bodySlot, defaultTitle, defaultBody }) => {
            const asset = images[imageSlot];
            return (
              <li key={number} data-how-step className="flex h-full flex-col">
                <div className="flex items-start gap-4">
                  <span
                    data-how-badge
                    aria-hidden
                    className="flex size-11 shrink-0 items-center justify-center rounded-full border border-brand-500/70 font-editorial text-sm font-semibold tabular-nums text-brand-600"
                  >
                    {number}
                  </span>
                  <div className="min-w-0">
                    <EditableText
                      slotId={titleSlot}
                      as="h3"
                      defaultValue={defaultTitle}
                      serverValue={text[titleSlot]}
                      className="text-editorial-h3 font-bold text-ink-900"
                    />
                    <EditableText
                      slotId={bodySlot}
                      as="p"
                      multiline
                      defaultValue={defaultBody}
                      serverValue={text[bodySlot]}
                      className="mt-2 max-w-sm text-[15px] leading-relaxed text-ink-700"
                    />
                  </div>
                </div>

                {/* Mascot cutout, pinned to the shared baseline of the row */}
                <div className="mt-auto pt-8">
                  <div className="mx-auto w-full max-w-60 md:max-w-80">
                    <EditableImage
                      slotId={imageSlot}
                      serverUrl={asset?.imageUrl}
                      alt={asset?.alt}
                    />
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
