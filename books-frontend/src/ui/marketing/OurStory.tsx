"use client";

import { useRef } from "react";
import { EditableImage } from "./EditableImage";
import { EditableText } from "./EditableText";
import { useEditMode } from "./editMode";
import { PhotoFrame } from "../components/PhotoFrame";
import { SectionEyebrow } from "./SectionEyebrow";
import { BotanicalSprig, StorybookSparkle } from "./BotanicalSprigs";
import type { SiteImageSlot } from "@/core/config/siteImages";
import type { SiteTextSlot } from "@/core/config/siteContent";
import type { SiteImagesMap, SiteTextMap } from "./content";
import { GSAP_BREAKPOINTS, gsap, useGSAP } from "../lib/gsap";
import { cn } from "../lib/cn";

const FOUNDERS: {
  photoSlot: SiteImageSlot;
  nameSlot: SiteTextSlot;
  roleSlot: SiteTextSlot;
  quoteSlot: SiteTextSlot;
  defaultName: string;
  defaultRole: string;
  defaultQuote: string;
  /** How far the frame hangs off level, in degrees. The hover swings it straight. */
  rotate: number;
  /** Second frame hangs a little lower so the pair reads as hand-hung, not gridded. */
  offset: string;
}[] = [
  {
    photoSlot: "founder.photo1",
    nameSlot: "founder.founder1.name",
    roleSlot: "founder.founder1.role",
    quoteSlot: "founder.founder1.quote",
    defaultName: "David",
    defaultRole: "Co-founder",
    defaultQuote: "“Every child deserves to see themselves inside a story worth keeping.”",
    rotate: -1.8,
    offset: "",
  },
  {
    photoSlot: "founder.photo2",
    nameSlot: "founder.founder2.name",
    roleSlot: "founder.founder2.role",
    quoteSlot: "founder.founder2.quote",
    defaultName: "Sarah",
    defaultRole: "Co-founder",
    defaultQuote: "“Built for quiet bedtimes, curious questions, and years of re-reading.”",
    rotate: 1.6,
    offset: "mt-6 sm:mt-10",
  },
];

/**
 * Phase 5a — "Our story" on the blush band.
 *
 * - Left (5 cols, first on mobile): eyebrow + rule, serif headline, narrative.
 * - Right (7 cols): the two founders as real photographs in walnut picture
 *   frames ({@link PhotoFrame}: real wood, mat and glass, with a hover that
 *   swings the frame level; the sprigs and the script `&` are HTML/SVG, so the
 *   admin only ever uploads plain 4:5 portraits). The pair stays side by side
 *   even on a phone, with the `&` centred between them.
 * - Photos are real people, so the empty state is the standard placeholder and
 *   nothing is AI-generated.
 * - GSAP animates the outer `figure`; the frame's own hang angle and hover
 *   motion live inside {@link PhotoFrame}, so the tween never fights them.
 *   The caption sits straight under the frame, like a label.
 * - Responsive GSAP (`gsap.matchMedia()`):
 *   - Desktop (`lg+`): copy staggers in, frames are hung one after the other,
 *     the `&` pops in, sprigs fade up.
 *   - Mobile/Tablet (`< lg`): a single fade for copy and for the pair.
 *   - Reduced motion: static.
 */
export function OurStory({ images, text }: { images: SiteImagesMap; text: SiteTextMap }) {
  const sectionRef = useRef<HTMLElement>(null);
  const editing = useEditMode((s) => s.enabled);

  useGSAP(
    () => {
      const root = sectionRef.current;
      if (!root) return;
      const mm = gsap.matchMedia();

      mm.add(GSAP_BREAKPOINTS.desktop, () => {
        const rule = root.querySelector("[data-eyebrow-rule]");
        const copy = root.querySelectorAll("[data-story-copy]");
        const frames = root.querySelectorAll("[data-story-frame]");
        const amp = root.querySelector("[data-story-amp]");
        const decor = root.querySelectorAll("[data-story-decor]");

        if (rule) {
          gsap.from(rule, {
            scaleX: 0,
            duration: 0.9,
            ease: "power3.out",
            scrollTrigger: { trigger: rule, start: "top 90%", once: true },
          });
        }
        gsap.from(copy, {
          y: 24,
          opacity: 0,
          stagger: 0.12,
          duration: 0.7,
          ease: "power3.out",
          scrollTrigger: { trigger: copy[0], start: "top 85%", once: true },
        });

        const tl = gsap.timeline({
          scrollTrigger: { trigger: root.querySelector("[data-story-frames]"), start: "top 80%", once: true },
        });
        tl.from(frames, { y: 44, opacity: 0, stagger: 0.2, duration: 0.85, ease: "power3.out" });
        if (amp) tl.from(amp, { scale: 0.3, opacity: 0, duration: 0.55, ease: "back.out(2)" }, 0.55);
        tl.from(decor, { opacity: 0, y: 12, stagger: 0.12, duration: 0.6, ease: "power2.out" }, 0.6);
      });

      mm.add(GSAP_BREAKPOINTS.mobile, () => {
        const copy = root.querySelectorAll("[data-story-copy]");
        gsap.from(copy, {
          y: 16,
          opacity: 0,
          stagger: 0.1,
          duration: 0.6,
          ease: "power2.out",
          scrollTrigger: { trigger: copy[0], start: "top 90%", once: true },
        });
        gsap.from(root.querySelector("[data-story-frames]"), {
          y: 18,
          opacity: 0,
          duration: 0.7,
          ease: "power2.out",
          scrollTrigger: { trigger: root.querySelector("[data-story-frames]"), start: "top 90%", once: true },
        });
      });
    },
    { scope: sectionRef },
  );

  return (
    <section
      ref={sectionRef}
      id="our-story"
      aria-label="Our story"
      className="bg-blush-band py-editorial-section relative scroll-mt-20 overflow-x-clip"
    >
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 lg:grid-cols-12 lg:gap-10">
        {/* Narrative */}
        <div className="lg:col-span-5">
          <SectionEyebrow>
            <EditableText
              slotId="founder.eyebrow"
              as="span"
              defaultValue="OUR STORY"
              serverValue={text["founder.eyebrow"]}
            />
          </SectionEyebrow>
          <div data-story-copy className="mt-8">
            <EditableText
              slotId="founder.heading"
              as="h2"
              multiline
              defaultValue={"A small studio.\nA very personal\nbeginning."}
              serverValue={text["founder.heading"]}
              className="text-editorial-h2 whitespace-pre-line font-bold text-ink-900"
            />
          </div>
          <div data-story-copy className="mt-5">
            <EditableText
              slotId="founder.body"
              as="p"
              multiline
              defaultValue="We started Childbook Studio because we believe every child’s story matters. Our mission is to create beautiful, meaningful books that celebrate what makes each child unique."
              serverValue={text["founder.body"]}
              className="text-editorial-body max-w-md text-ink-700"
            />
          </div>
        </div>

        {/* Two framed portraits with a script ampersand between them */}
        <div className="lg:col-span-7">
          <div data-story-frames className="relative mx-auto max-w-xl lg:max-w-none">
            <div className="grid grid-cols-2 gap-x-6 sm:gap-x-14 lg:px-6">
              {FOUNDERS.map((f) => {
                const asset = images[f.photoSlot];
                return (
                  <figure key={f.photoSlot} data-story-frame className={cn("relative", f.offset)}>
                    <PhotoFrame
                      rotate={f.rotate}
                      // Hold still while an admin is dropping a photo onto it.
                      interactive={!editing}
                      media={
                        <EditableImage
                          slotId={f.photoSlot}
                          serverUrl={asset?.imageUrl}
                          alt={asset?.alt}
                          className="rounded-none"
                        />
                      }
                    />
                    <figcaption className="mt-5 text-center">
                      <EditableText
                        slotId={f.quoteSlot}
                        as="p"
                        multiline
                        defaultValue={f.defaultQuote}
                        serverValue={text[f.quoteSlot]}
                        className="font-hand mx-auto max-w-[17ch] text-[1.15rem] leading-[1.15] text-ink-800 sm:max-w-[22ch] sm:text-[1.45rem]"
                      />
                      <p className="mt-2 text-[13px] text-ink-600">
                        <EditableText
                          slotId={f.nameSlot}
                          as="span"
                          defaultValue={f.defaultName}
                          serverValue={text[f.nameSlot]}
                          className="font-editorial font-bold text-ink-900"
                        />
                        <span aria-hidden> · </span>
                        <EditableText
                          slotId={f.roleSlot}
                          as="span"
                          defaultValue={f.defaultRole}
                          serverValue={text[f.roleSlot]}
                        />
                      </p>
                    </figcaption>
                  </figure>
                );
              })}
            </div>

            {/* Script ampersand: centred on the gutter, level with the photos */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-[26%] flex justify-center sm:top-[30%]"
            >
              <span
                data-story-amp
                className="font-hand block text-5xl leading-none text-brand-600 sm:text-6xl lg:text-7xl [text-shadow:0_0_10px_#f9ebe2,0_0_4px_#f9ebe2]"
              >
                &amp;
              </span>
            </div>

            {/* Botanical accents (decorative only) */}
            <BotanicalSprig
              data-story-decor
              className="pointer-events-none absolute -bottom-4 -left-3 w-9 -rotate-12 text-[#7f9468] sm:-left-6 sm:w-14"
            />
            <BotanicalSprig
              data-story-decor
              flip
              className="pointer-events-none absolute -right-2 -top-6 w-9 rotate-12 text-[#7f9468] sm:-right-5 sm:w-14"
            />
            <StorybookSparkle
              data-story-decor
              className="pointer-events-none absolute -top-3 left-[6%] size-5 text-brand-600 sm:size-6"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
