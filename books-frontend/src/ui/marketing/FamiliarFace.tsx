"use client";

import { useRef } from "react";
import { EditableImage } from "./EditableImage";
import { EditableText } from "./EditableText";
import type { SiteImageSlot } from "@/core/config/siteImages";
import type { SiteTextSlot } from "@/core/config/siteContent";
import type { SiteImagesMap, SiteTextMap } from "./content";
import { GSAP_BREAKPOINTS, gsap, useGSAP } from "../lib/gsap";

const CARDS: {
  thumbSlot: SiteImageSlot;
  titleSlot: SiteTextSlot;
  bodySlot: SiteTextSlot;
  defaultTitle: string;
  defaultBody: string;
}[] = [
  {
    thumbSlot: "familiar.thumb1",
    titleSlot: "familiar.card1.title",
    bodySlot: "familiar.card1.body",
    defaultTitle: "Your child’s name and appearance",
    defaultBody: "A story that feels truly theirs.",
  },
  {
    thumbSlot: "familiar.thumb2",
    titleSlot: "familiar.card2.title",
    bodySlot: "familiar.card2.body",
    defaultTitle: "Consistent, professional illustrations",
    defaultBody: "Every character looks the same on every page.",
  },
  {
    thumbSlot: "familiar.thumb3",
    titleSlot: "familiar.card3.title",
    bodySlot: "familiar.card3.body",
    defaultTitle: "High-quality, storybook print",
    defaultBody: "A keepsake to treasure for years.",
  },
];

/**
 * Phase 2 — "A familiar face. On every page."
 *
 * - Desktop (`lg+`): 12-column asymmetric split (`7 cols` left open storybook
 *   spread `familiar.spread`; `5 cols` right editorial headline, narrative
 *   copy, and 3 horizontal feature cards with 80×60 thumbnail vignettes).
 * - Mobile & Tablet (`< lg`): Headline and intro copy sit at the top, followed
 *   immediately by the open storybook spread so visitors see the artwork first,
 *   then the 3 horizontal feature cards (`76px` / `88px` thumbnail on the left,
 *   title + subtitle on the right).
 * - Responsive GSAP (`gsap.matchMedia()`):
 *   - Desktop (`lg+`): subtle scroll-triggered lift on the open book spread and
 *     staggered entrance on the 3 horizontal feature cards.
 *   - Mobile/Tablet (`< lg`): lightweight scroll-in fade (`once: true`).
 */
export function FamiliarFace({
  images,
  text,
}: {
  images: SiteImagesMap;
  text: SiteTextMap;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const spreadRef = useRef<HTMLDivElement>(null);
  const cardsRef = useRef<HTMLDivElement>(null);

  const spreadAsset = images["familiar.spread"];

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add(GSAP_BREAKPOINTS.desktop, () => {
        if (spreadRef.current) {
          gsap.from(spreadRef.current, {
            y: 28,
            opacity: 0,
            duration: 0.8,
            ease: "power3.out",
            scrollTrigger: {
              trigger: spreadRef.current,
              start: "top 82%",
              once: true,
            },
          });
        }

        if (cardsRef.current) {
          const items = cardsRef.current.querySelectorAll("[data-familiar-card]");
          if (items.length > 0) {
            gsap.from(items, {
              y: 20,
              opacity: 0,
              stagger: 0.12,
              duration: 0.65,
              ease: "power2.out",
              scrollTrigger: {
                trigger: cardsRef.current,
                start: "top 84%",
                once: true,
              },
            });
          }
        }
      });

      mm.add(GSAP_BREAKPOINTS.mobile, () => {
        if (spreadRef.current) {
          gsap.from(spreadRef.current, {
            y: 18,
            opacity: 0,
            duration: 0.6,
            ease: "power2.out",
            scrollTrigger: {
              trigger: spreadRef.current,
              start: "top 88%",
              once: true,
            },
          });
        }

        if (cardsRef.current) {
          const items = cardsRef.current.querySelectorAll("[data-familiar-card]");
          if (items.length > 0) {
            gsap.from(items, {
              y: 14,
              opacity: 0,
              stagger: 0.08,
              duration: 0.55,
              ease: "power2.out",
              scrollTrigger: {
                trigger: cardsRef.current,
                start: "top 90%",
                once: true,
              },
            });
          }
        }
      });
    },
    { scope: sectionRef },
  );

  return (
    <section
      ref={sectionRef}
      id="familiar-face"
      aria-labelledby="familiar-face-heading"
      className="py-editorial-section relative overflow-x-clip bg-canvas lg:pt-28"
    >
      <div className="mx-auto max-w-6xl px-6">
        <div className="grid items-center gap-8 lg:grid-cols-12 lg:gap-12">
          {/* Heading + intro paragraph: first on mobile, top of right column on desktop */}
          <div className="order-1 lg:order-2 lg:col-span-5 lg:self-end">
            <EditableText
              slotId="familiar.heading"
              as="h2"
              multiline
              defaultValue={"A familiar face.\nOn every page."}
              serverValue={text["familiar.heading"]}
              className="text-editorial-h2 font-bold text-ink-900 whitespace-pre-line"
            />
            <EditableText
              slotId="familiar.body"
              as="p"
              multiline
              defaultValue="Your child is the heart of the story, and every character looks just the same from the first page to the last: same face, same style. One beautifully illustrated adventure, made just for them."
              serverValue={text["familiar.body"]}
              className="text-editorial-body mt-4 max-w-xl text-ink-700"
            />
          </div>

          {/* Left column (7 cols on lg, spans both right-side rows): Large Open Spread */}
          <div
            ref={spreadRef}
            className="order-2 lg:order-1 lg:col-span-7 lg:row-span-2"
          >
            <div className="relative mx-auto max-w-2xl lg:max-w-none">
              <EditableImage
                slotId="familiar.spread"
                serverUrl={spreadAsset?.imageUrl}
                alt={spreadAsset?.alt}
                className="drop-shadow-[0_20px_38px_rgba(32,24,16,0.14)]"
              />
            </div>
          </div>

          {/* 3 Horizontal Feature Cards with 80×60 thumbnail previews */}
          <div
            ref={cardsRef}
            className="order-3 space-y-3.5 lg:order-3 lg:col-span-5 lg:self-start"
          >
            {CARDS.map(({ thumbSlot, titleSlot, bodySlot, defaultTitle, defaultBody }) => {
              const thumbAsset = images[thumbSlot];
              return (
                <div
                  key={thumbSlot}
                  data-familiar-card
                  className="grid grid-cols-[76px_1fr] items-center gap-3.5 rounded-2xl border border-ink-200/70 bg-white/85 p-2.5 shadow-[0_2px_10px_-4px_rgba(20,22,58,0.06)] backdrop-blur-2xs transition-colors hover:border-ink-300/80 sm:grid-cols-[88px_1fr] sm:gap-4 sm:p-3"
                >
                  <EditableImage
                    slotId={thumbSlot}
                    serverUrl={thumbAsset?.imageUrl}
                    alt={thumbAsset?.alt}
                    ratio="4/3"
                    fit="cover"
                    sizes="96px"
                    className="rounded-xl ring-1 ring-ink-900/8"
                  />
                  <div className="min-w-0 pr-1">
                    <EditableText
                      slotId={titleSlot}
                      as="h3"
                      defaultValue={defaultTitle}
                      serverValue={text[titleSlot]}
                      className="font-editorial text-sm font-bold leading-snug text-ink-900 sm:text-[15px]"
                    />
                    <EditableText
                      slotId={bodySlot}
                      as="p"
                      defaultValue={defaultBody}
                      serverValue={text[bodySlot]}
                      className="mt-0.5 text-xs leading-relaxed text-ink-600 sm:text-[13px]"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
