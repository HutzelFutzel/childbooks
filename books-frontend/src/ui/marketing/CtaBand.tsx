"use client";

import { useRef } from "react";
import { ArrowRight } from "lucide-react";
import { EditableImage } from "./EditableImage";
import { EditableLink } from "./EditableLink";
import { EditableText } from "./EditableText";
import { BotanicalSprig, StorybookSparkle } from "./BotanicalSprigs";
import { useEditMode } from "./editMode";
import { useSiteImageUrl } from "./useSiteImage";
import type { SiteImagesMap, SiteTextMap } from "./content";
import type { SiteImageSlot } from "@/core/config/siteImages";
import { SITE_TEXT_SLOT_META, type SiteTextSlot } from "@/core/config/siteContent";
import { GSAP_BREAKPOINTS, gsap, useGSAP } from "../lib/gsap";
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
 * The closing call to action: one terracotta band, one button into the studio.
 *
 * Deliberately no form. The studio already asks for the hero's name, so repeating
 * the field here only adds a step before the first click. `images` is optional so
 * pages without the landing image map (the blog) still get the band, just without
 * mascots.
 */
export function CtaBand({ text, images }: { text: SiteTextMap; images?: SiteImagesMap }) {
  const sectionRef = useRef<HTMLElement>(null);
  const editing = useEditMode((s) => s.enabled);
  const ctaUrl = useSiteImageUrl("cta.mascots", images);
  const sharedUrl = useSiteImageUrl("testimonials.mascots", images);

  // The dedicated closer group wins; until it's uploaded, reuse the testimonials
  // group. While editing, always offer the dedicated slot so it can be filled.
  const mascotSlot: SiteImageSlot | null = editing || ctaUrl ? "cta.mascots" : sharedUrl ? "testimonials.mascots" : null;
  const mascotUrl = mascotSlot === "testimonials.mascots" ? sharedUrl : ctaUrl;

  useGSAP(
    () => {
      const root = sectionRef.current;
      if (!root) return;
      const mm = gsap.matchMedia();

      mm.add(GSAP_BREAKPOINTS.desktop, () => {
        const tl = gsap.timeline({
          scrollTrigger: { trigger: root, start: "top 72%", once: true },
          defaults: { ease: "power3.out" },
        });
        tl.from("[data-cta-copy]", { autoAlpha: 0, y: 28, duration: 0.8, stagger: 0.12 });
        tl.from("[data-cta-mascots]", { autoAlpha: 0, y: 56, duration: 1 }, 0.35);
        tl.from("[data-cta-spark]", { autoAlpha: 0, scale: 0.4, duration: 0.7, stagger: 0.1 }, 0.5);
        // Fade only: the flipped sprig carries its own inline scaleX(-1), which a scale tween would fight.
        tl.from("[data-cta-sprig]", { autoAlpha: 0, duration: 1 }, 0.6);
      });

      mm.add(GSAP_BREAKPOINTS.mobile, () => {
        gsap.from("[data-cta-copy], [data-cta-mascots]", {
          autoAlpha: 0,
          y: 22,
          duration: 0.7,
          stagger: 0.1,
          ease: "power2.out",
          scrollTrigger: { trigger: root, start: "top 82%", once: true },
        });
      });
    },
    { scope: sectionRef, dependencies: [mascotSlot], revertOnUpdate: true },
  );

  return (
    <section ref={sectionRef} aria-labelledby="cta-title" className="px-4 pb-16 pt-6 sm:px-6 lg:pb-24 lg:pt-10">
      <div
        className={cn(
          "relative mx-auto max-w-6xl overflow-hidden rounded-[2rem] bg-linear-to-br from-brand-600 to-brand-700 px-7 pt-14 shadow-lifted sm:px-12 sm:pt-16 lg:px-16 lg:pt-20",
          mascotSlot ? "pb-36 sm:pb-40 lg:pb-20" : "pb-14 sm:pb-16 lg:pb-20",
        )}
      >
        {/* Inner keyline, so the band reads as a printed panel rather than a flat fill */}
        <div aria-hidden className="pointer-events-none absolute inset-3 rounded-[1.5rem] ring-1 ring-white/20 sm:inset-4" />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 size-80 rounded-full bg-white/10 blur-3xl"
        />

        {/* Right-hand botanicals: they sit just left of the mascots when there are some,
            and stand in for them (further right, taller) when there aren't. Never under the copy. */}
        <BotanicalSprig
          data-cta-sprig
          className={cn(
            "pointer-events-none absolute -bottom-3 hidden h-52 text-white/30 lg:block",
            mascotSlot ? "right-[25rem]" : "right-44 h-64",
          )}
        />
        <BotanicalSprig
          data-cta-sprig
          flip
          className={cn(
            "pointer-events-none absolute -bottom-3 hidden h-40 text-white/20 lg:block",
            mascotSlot ? "right-[29rem]" : "right-16 h-52",
          )}
        />
        <StorybookSparkle
          data-cta-spark
          className="pointer-events-none absolute right-8 top-8 size-7 text-accent-200 lg:right-1/3 lg:top-12 lg:size-9"
        />
        <StorybookSparkle
          data-cta-spark
          className="pointer-events-none absolute left-1/2 top-6 hidden size-5 text-white/70 lg:block"
        />

        <div className="relative max-w-xl">
          <div data-cta-copy id="cta-title">
            <T
              slot="cta.heading"
              text={text}
              as="h2"
              multiline
              className="text-editorial-h2 whitespace-pre-line font-bold text-white"
            />
          </div>
          <div data-cta-copy className="mt-4">
            <T
              slot="cta.subhead"
              text={text}
              as="p"
              multiline
              className="text-editorial-body whitespace-pre-line text-brand-50"
            />
          </div>
          <div data-cta-copy className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <EditableLink
              href="/studio"
              className="group inline-flex h-13 items-center gap-2.5 rounded-full bg-canvas px-7 text-base font-semibold text-brand-700 shadow-soft transition-all hover:bg-white hover:shadow-lifted focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white active:scale-[0.98]"
            >
              <T slot="cta.button" text={text} />
              <ArrowRight
                aria-hidden
                className="size-4.5 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transition-none"
              />
            </EditableLink>
            <T slot="cta.note" text={text} className="text-sm text-brand-100" />
          </div>
        </div>

        {mascotSlot ? (
          <div
            data-cta-mascots
            className="pointer-events-none absolute bottom-0 right-3 w-44 sm:right-8 sm:w-60 lg:right-14 lg:w-80"
          >
            <div className={editing ? "pointer-events-auto" : undefined}>
              <EditableImage
                slotId={mascotSlot}
                serverUrl={mascotUrl ?? undefined}
                alt={images?.[mascotSlot]?.alt}
                priority={false}
              />
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
