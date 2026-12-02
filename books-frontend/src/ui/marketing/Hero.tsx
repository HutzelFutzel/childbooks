"use client";

import Link from "next/link";
import { useRef } from "react";
import { ArrowRight } from "lucide-react";
import { BotanicalSprig, StorybookSparkle } from "./BotanicalSprigs";
import { EditableImage } from "./EditableImage";
import { EditableText } from "./EditableText";
import type { SiteImagesMap, SiteTextMap } from "./content";
import { GSAP_BREAKPOINTS, gsap, useGSAP } from "../lib/gsap";

/**
 * Phase 1 — Editorial Hero & Angled Spread Bridge.
 *
 * - Above the fold: 12-column asymmetric split on desktop (`lg+`). Left column
 *   holds the editorial serif H1, warm lead copy, single direct CTA pill
 *   (no name input), reassurance note, and the rotated handwritten annotation
 *   ("Big adventures for little people."). Right column displays the standing
 *   hardcover book (`hero.standingBook`, LCP image).
 * - Bridge below: the open storybook spread (`hero.openSpread`) sits at a
 *   gentle angle and overlaps into the next section (`-mb-10 lg:-mb-20`).
 * - Responsive GSAP (`gsap.matchMedia()`):
 *   - Desktop (`lg+`): subtle entrance stagger + scrubbed scroll parallax on
 *     the angled spread bridge as the visitor scrolls toward "A familiar face".
 *   - Mobile/Tablet (`< lg`): zero scroll-jacking; clean single-column flow
 *     with full-width touch CTA on narrow phones (`< sm`).
 */
export function Hero({ images, text }: { images: SiteImagesMap; text: SiteTextMap }) {
  const sectionRef = useRef<HTMLElement>(null);
  const standingRef = useRef<HTMLDivElement>(null);
  const bridgeRef = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLDivElement>(null);

  // Fall back to legacy `hero.main` if `hero.standingBook` hasn't been uploaded yet.
  const standingAsset = images["hero.standingBook"] ?? images["hero.main"];
  const spreadAsset = images["hero.openSpread"];

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add(GSAP_BREAKPOINTS.desktop, () => {
        // Gentle entrance for the standing book and handwritten note
        if (standingRef.current) {
          gsap.from(standingRef.current, {
            y: 22,
            opacity: 0,
            duration: 0.85,
            ease: "power3.out",
          });
        }
        if (noteRef.current) {
          gsap.from(noteRef.current, {
            y: 12,
            opacity: 0,
            rotation: -10,
            duration: 0.7,
            delay: 0.2,
            ease: "back.out(1.6)",
          });
        }

        // Scrubbed scroll bridge on the angled open spread
        if (bridgeRef.current) {
          gsap.fromTo(
            bridgeRef.current,
            { y: 18, rotation: -2.2, scale: 0.985 },
            {
              y: -14,
              rotation: -0.4,
              scale: 1,
              ease: "none",
              scrollTrigger: {
                trigger: bridgeRef.current,
                start: "top 88%",
                end: "bottom 35%",
                scrub: 0.6,
              },
            },
          );
        }
      });

      mm.add(GSAP_BREAKPOINTS.mobile, () => {
        if (bridgeRef.current) {
          gsap.from(bridgeRef.current, {
            y: 20,
            opacity: 0,
            duration: 0.65,
            ease: "power2.out",
            scrollTrigger: {
              trigger: bridgeRef.current,
              start: "top 90%",
              once: true,
            },
          });
        }
      });
    },
    { scope: sectionRef },
  );

  return (
    <section
      ref={sectionRef}
      className="relative overflow-x-clip bg-canvas pt-24 pb-10 sm:pt-28 lg:pt-32 lg:pb-16"
    >
      {/* Warm sunlight wash behind the hero desk */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-136 bg-[radial-gradient(55rem_34rem_at_72%_18%,color-mix(in_srgb,var(--color-accent-200)_38%,transparent),transparent_70%),radial-gradient(45rem_30rem_at_18%_12%,color-mix(in_srgb,var(--color-brand-200)_28%,transparent),transparent_68%)]"
      />

      {/* Decorative botanical sprig on the far left margin (desktop/tablet) */}
      <BotanicalSprig
        className="pointer-events-none absolute left-2 top-64 hidden h-28 w-16 text-accent-700/35 md:block lg:left-6 lg:top-72"
      />

      <div className="mx-auto max-w-6xl px-6">
        {/* Top 12-col split: Left Editorial Pitch · Right Standing Hardcover */}
        <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left column (5 cols on lg) */}
          <div className="relative z-10 text-left lg:col-span-5">
            <EditableText
              slotId="hero.title"
              as="h1"
              multiline
              defaultValue={"Their world.\nBound in a book."}
              serverValue={text["hero.title"]}
              className="text-editorial-h1 font-bold tracking-tight text-ink-900 whitespace-pre-line"
            />

            <EditableText
              slotId="hero.subtitle"
              as="p"
              multiline
              defaultValue="Create a personalized picture book, starring your child."
              serverValue={text["hero.subtitle"]}
              className="text-editorial-body mt-5 max-w-md text-ink-700"
            />

            {/* Direct CTA button — no name input required */}
            <div className="mt-8 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
              <Link
                href="/studio"
                className="group inline-flex min-h-13 items-center justify-center gap-2.5 rounded-xl bg-brand-600 px-7 py-3.5 text-base font-semibold text-(--color-brand-foreground) [text-shadow:0_1px_1.5px_rgba(20,22,58,0.18)] shadow-soft transition-all duration-200 hover:bg-brand-700 hover:shadow-lifted active:scale-[0.99] sm:w-auto"
              >
                <EditableText
                  slotId="hero.ctaPrimary"
                  as="span"
                  defaultValue="Create their storybook"
                  serverValue={text["hero.ctaPrimary"]}
                />
                <ArrowRight className="size-4.5 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
            </div>

            {/* Quiet reassurance line */}
            <EditableText
              slotId="hero.note"
              as="p"
              defaultValue="Free to create and preview. No commitment."
              serverValue={text["hero.note"]}
              className="mt-3.5 text-xs font-medium tracking-wide text-ink-500 sm:text-[13px]"
            />

            {/* Handwritten margin note ("Big adventures for little people.") */}
            <div
              ref={noteRef}
              className="mt-8 inline-flex -rotate-6 items-start gap-2 select-none sm:mt-10 lg:mt-12 lg:ml-3"
            >
              <StorybookSparkle className="mt-1 size-4 shrink-0 text-accent-600/75" />
              <EditableText
                slotId="hero.handwrittenNote"
                as="p"
                multiline
                defaultValue={"Big adventures\nfor little people."}
                serverValue={text["hero.handwrittenNote"]}
                className="font-hand text-2xl leading-[1.08] font-semibold text-ink-700 whitespace-pre-line sm:text-[28px]"
              />
            </div>
          </div>

          {/* Right column: Standing hardcover book on sunlit desk (7 cols on lg) */}
          <div ref={standingRef} className="relative lg:col-span-7">
            <div className="relative mx-auto max-w-xl lg:max-w-none">
              <EditableImage
                slotId="hero.standingBook"
                serverUrl={standingAsset?.imageUrl}
                alt={standingAsset?.alt}
                priority
                className="drop-shadow-[0_22px_38px_rgba(32,24,16,0.16)]"
              />
            </div>
          </div>
        </div>

        {/* Overlapping Angled Open Spread Bridge */}
        <div
          ref={bridgeRef}
          className="relative z-20 mx-auto mt-6 max-w-4xl -rotate-1 sm:mt-8 lg:-mt-10 lg:-mb-20"
        >
          <EditableImage
            slotId="hero.openSpread"
            serverUrl={spreadAsset?.imageUrl}
            alt={spreadAsset?.alt}
            transparent
            className="drop-shadow-[0_24px_44px_rgba(32,24,16,0.18)]"
          />
        </div>
      </div>
    </section>
  );
}
