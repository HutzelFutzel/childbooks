"use client";

import { useRef, type CSSProperties } from "react";
import { EditableImage } from "./EditableImage";
import { EditableText } from "./EditableText";
import { SectionEyebrow } from "./SectionEyebrow";
import type { SiteImageSlot } from "@/core/config/siteImages";
import type { SiteTextSlot } from "@/core/config/siteContent";
import type { SiteImagesMap, SiteTextMap } from "./content";
import { GSAP_BREAKPOINTS, gsap, useGSAP } from "./gsap";
import { cn } from "../lib/cn";

type Tone = "light" | "dark";

const BOOKS: {
  imageSlot: SiteImageSlot;
  titleSlot: SiteTextSlot;
  subtitleSlot: SiteTextSlot;
  pillarTitleSlot: SiteTextSlot;
  pillarBodySlot: SiteTextSlot;
  defaultTitle: string;
  defaultSubtitle: string;
  defaultPillarTitle: string;
  defaultPillarBody: string;
  /** Colour of the HTML title laid over the cover's reserved sky area. */
  tone: Tone;
  /** Spine fabric colour: the cover is a flat upload, the spine is CSS. */
  spine: string;
  /** Resting rotation (deg) so each book shows a little of its spine. */
  tilt: number;
}[] = [
  {
    imageSlot: "books.cover1",
    titleSlot: "books.cover1.title",
    subtitleSlot: "books.cover1.subtitle",
    pillarTitleSlot: "books.pillar1.title",
    pillarBodySlot: "books.pillar1.body",
    defaultTitle: "Oliver",
    defaultSubtitle: "and the Missing Star",
    defaultPillarTitle: "Timeless themes",
    defaultPillarBody: "Bravery, kindness, friendship, and more.",
    tone: "light", // deep indigo night sky
    spine: "#2b3068",
    tilt: 17,
  },
  {
    imageSlot: "books.cover2",
    titleSlot: "books.cover2.title",
    subtitleSlot: "books.cover2.subtitle",
    pillarTitleSlot: "books.pillar2.title",
    pillarBodySlot: "books.pillar2.body",
    defaultTitle: "Sophia’s",
    defaultSubtitle: "Big Adventure",
    defaultPillarTitle: "Personalized for your child",
    defaultPillarBody: "Their name, appearance, and a story made just for them.",
    tone: "dark", // bright morning sky
    spine: "#4e7a47",
    tilt: 13,
  },
  {
    imageSlot: "books.cover3",
    titleSlot: "books.cover3.title",
    subtitleSlot: "books.cover3.subtitle",
    pillarTitleSlot: "books.pillar3.title",
    pillarBodySlot: "books.pillar3.body",
    defaultTitle: "Noah",
    defaultSubtitle: "Makes a Difference",
    defaultPillarTitle: "Beautifully illustrated",
    defaultPillarBody: "Professional, consistent artwork throughout every page.",
    tone: "dark", // golden-hour sunset sky
    spine: "#2f7380",
    tilt: 16,
  },
];

/** Wood tone shared by the shelf's frame posts. */
const WOOD = "#a47849";

/**
 * Phase 4 — "Our books": a split header and a wooden bookcase with three
 * standing books, each with its value pillar underneath.
 *
 * - **Books are real 3D objects built in CSS.** The admin still uploads a flat
 *   square cover; we mount it as the front face of a `preserve-3d` box and add
 *   a fabric spine and a cream page-block edge, then turn the book ~15° so the
 *   thickness reads. Any cover that is uploaded gets the same treatment. The
 *   title/subtitle is crisp, editable HTML over the cover's reserved sky area.
 * - **The bookcase is CSS too** (`.shelf-cavity`, `.shelf-plank-*` in
 *   globals.css): a recessed back panel with inner shadows, wooden posts, and a
 *   plank with a lit top surface and a front lip. Each book casts a contact
 *   shadow onto the plank. On `md+` the three compartments form one case; on
 *   mobile every card is its own little cabinet.
 * - Below `md` the row is a horizontal scroll-snap carousel (next book peeks
 *   in); every card carries its pillar so context never separates from the
 *   cover. The track is focusable for keyboard scrolling.
 * - GSAP sits on an outer wrapper only; the 3D tilt/hover is plain CSS on the
 *   inner element, so a transition never fights a tween.
 *   - Desktop (`lg+`): the case fades in, planks draw, books are set down onto
 *     the shelf, pillars follow.
 *   - Mobile/Tablet (`< lg`): header fade only. Reduced motion: static.
 */
export function OurBooks({ images, text }: { images: SiteImagesMap; text: SiteTextMap }) {
  const sectionRef = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const root = sectionRef.current;
      if (!root) return;
      const mm = gsap.matchMedia();

      mm.add(GSAP_BREAKPOINTS.desktop, () => {
        const rule = root.querySelector("[data-eyebrow-rule]");
        const header = root.querySelectorAll("[data-books-header]");
        const frames = root.querySelectorAll("[data-book-frame]");
        const covers = root.querySelectorAll("[data-book-cover]");
        const ledges = root.querySelectorAll("[data-book-ledge]");
        const pillars = root.querySelectorAll("[data-book-pillar]");

        if (rule) {
          gsap.from(rule, {
            scaleX: 0,
            duration: 0.9,
            ease: "power3.out",
            scrollTrigger: { trigger: rule, start: "top 90%", once: true },
          });
        }
        gsap.from(header, {
          y: 22,
          opacity: 0,
          stagger: 0.12,
          duration: 0.7,
          ease: "power3.out",
          scrollTrigger: { trigger: header[0], start: "top 88%", once: true },
        });

        const tl = gsap.timeline({
          scrollTrigger: { trigger: root.querySelector("[data-books-shelf]"), start: "top 80%", once: true },
        });
        tl.from(frames, { opacity: 0, duration: 0.5, ease: "power1.out" })
          .from(
            ledges,
            { scaleX: 0, opacity: 0, duration: 0.7, ease: "power3.out", transformOrigin: "left center" },
            0,
          )
          // Set down onto the shelf from above; no overshoot, so a book never dips below the plank.
          .from(covers, { y: -34, opacity: 0, stagger: 0.14, duration: 0.8, ease: "power3.out" }, 0.25)
          .from(pillars, { y: 14, opacity: 0, stagger: 0.1, duration: 0.55, ease: "power2.out" }, 0.7);
      });

      mm.add(GSAP_BREAKPOINTS.mobile, () => {
        const header = root.querySelectorAll("[data-books-header]");
        gsap.from(header, {
          y: 16,
          opacity: 0,
          stagger: 0.1,
          duration: 0.6,
          ease: "power2.out",
          scrollTrigger: { trigger: header[0], start: "top 90%", once: true },
        });
      });
    },
    { scope: sectionRef },
  );

  return (
    <section
      ref={sectionRef}
      id="our-books"
      aria-labelledby="our-books-heading"
      className="py-editorial-section scroll-mt-20 overflow-x-clip bg-canvas"
    >
      <div className="mx-auto max-w-6xl px-6">
        <SectionEyebrow>
          <EditableText
            slotId="books.eyebrow"
            as="span"
            defaultValue="OUR BOOKS"
            serverValue={text["books.eyebrow"]}
          />
        </SectionEyebrow>

        {/* Split header: headline left, lead copy right */}
        <div className="mt-8 grid items-end gap-4 md:grid-cols-12 md:gap-10">
          <div data-books-header className="md:col-span-8">
            <EditableText
              slotId="books.heading"
              as="h2"
              multiline
              defaultValue={"Different stories.\nThe same magic ingredients."}
              serverValue={text["books.heading"]}
              className="text-editorial-h2 text-balance whitespace-pre-line font-bold text-ink-900"
            />
          </div>
          <div data-books-header className="md:col-span-4 md:pb-1">
            <EditableText
              slotId="books.subhead"
              as="p"
              multiline
              defaultValue="Heart-warming adventures, beautifully illustrated, and personalized for your child."
              serverValue={text["books.subhead"]}
              className="text-editorial-body max-w-md text-ink-700 md:ml-auto"
            />
          </div>
        </div>

        {/* Bookcase: scroll-snap carousel below md, one three-compartment case from md */}
        <ul
          data-books-shelf
          tabIndex={0}
          aria-label="Example storybooks"
          className={cn(
            "-mx-6 mt-10 flex snap-x snap-mandatory gap-5 overflow-x-auto px-6 pb-6 pt-2 scroll-px-6",
            "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
            "md:mx-0 md:mt-14 md:grid md:grid-cols-3 md:gap-0 md:overflow-visible md:px-0 md:pb-0 md:pt-0",
          )}
        >
          {BOOKS.map((book, i) => {
            const asset = images[book.imageSlot];
            const light = book.tone === "light";
            const first = i === 0;
            const last = i === BOOKS.length - 1;
            return (
              <li
                key={book.imageSlot}
                className="group w-[78vw] max-w-85 shrink-0 snap-start md:w-auto md:max-w-none"
              >
                {/* Compartment: wooden posts + recessed back panel. z-10 so the book can overhang the plank. */}
                <div
                  data-book-frame
                  style={{ borderColor: WOOD }}
                  className={cn(
                    "relative z-10 rounded-t-lg border-x-10 border-t-10",
                    "md:rounded-none md:border-l-7 md:border-r-7",
                    // Outer posts are drawn as an outward shadow (not extra border) so all three
                    // compartments keep identical inner widths and the planks stay level.
                    first && "md:rounded-tl-2xl md:shadow-[-7px_0_0_0_#a47849]",
                    last && "md:rounded-tr-2xl md:shadow-[7px_0_0_0_#a47849]",
                  )}
                >
                  <div className="shelf-cavity px-[10%] pt-7 md:pt-10">
                    {/* Book area: bottom margin pulls the plank up under the book's base */}
                    <div className="relative -mb-3">
                      {/* Contact shadow on the plank */}
                      <span
                        aria-hidden
                        className="pointer-events-none absolute -bottom-1 left-[4%] right-[-4%] h-4 rounded-[50%] bg-[rgba(28,15,4,0.5)] blur-md"
                      />
                      {/* GSAP owns this wrapper; the 3D tilt/hover lives on the inner elements. */}
                      <div data-book-cover className="relative">
                        <div className="[container-type:inline-size] [perspective:1100px]">
                          <div
                            style={
                              {
                                "--ry": `${book.tilt}deg`,
                                "--d": "9cqw",
                                transformStyle: "preserve-3d",
                                transform: "rotateY(var(--ry))",
                              } as CSSProperties
                            }
                            className="relative transition-transform duration-500 ease-out md:group-hover:[--ry:6deg]"
                          >
                            {/* Front: the uploaded flat cover + HTML title */}
                            <div
                              className="relative"
                              style={{ transform: "translateZ(calc(var(--d) / 2))" }}
                            >
                              <EditableImage
                                slotId={book.imageSlot}
                                serverUrl={asset?.imageUrl}
                                alt={asset?.alt}
                                // pt keeps the empty-slot placeholder label below the title overlay; the
                                // dimension hint is hidden there so a long label can't stretch the cover
                                className="rounded-l-[3px] rounded-r-md bg-[#fbf3ec] pt-[34%] [&>span:nth-child(3)]:hidden"
                              />
                              {/* Hinge groove near the spine + top scrim for title legibility */}
                              <span
                                aria-hidden
                                className="pointer-events-none absolute inset-y-0 left-0 w-[5%] rounded-l-[3px] bg-linear-to-r from-black/25 via-white/10 to-transparent"
                              />
                              <span
                                aria-hidden
                                className={cn(
                                  "pointer-events-none absolute inset-x-0 top-0 h-2/5 rounded-tr-md bg-linear-to-b to-transparent",
                                  light ? "from-black/30" : "from-white/35",
                                )}
                              />
                              <div
                                className={cn(
                                  "pointer-events-none absolute inset-x-0 top-0 px-[8%] pt-[7%] text-center font-editorial leading-[1.05]",
                                  light
                                    ? "text-white [text-shadow:0_1px_8px_rgba(10,12,40,0.5)]"
                                    : "text-ink-900 [text-shadow:0_1px_6px_rgba(255,255,255,0.55)]",
                                )}
                              >
                                <EditableText
                                  slotId={book.titleSlot}
                                  as="span"
                                  defaultValue={book.defaultTitle}
                                  serverValue={text[book.titleSlot]}
                                  className="pointer-events-auto block text-[clamp(1.2rem,5vw,1.7rem)] font-bold"
                                />
                                <EditableText
                                  slotId={book.subtitleSlot}
                                  as="span"
                                  defaultValue={book.defaultSubtitle}
                                  serverValue={text[book.subtitleSlot]}
                                  className="pointer-events-auto mt-1 block text-[clamp(0.8rem,3.2vw,1rem)] font-medium italic"
                                />
                              </div>
                            </div>

                            {/* Spine: fabric with two gilt bands, hinged to the front's left edge */}
                            <span
                              aria-hidden
                              className="pointer-events-none absolute left-0 top-0 h-full"
                              style={{
                                width: "var(--d)",
                                transformOrigin: "left center",
                                transform: "translateZ(calc(var(--d) / 2)) rotateY(90deg)",
                                background: `linear-gradient(180deg, transparent 9%, rgba(236,201,120,.85) 9% 10.5%, transparent 10.5% 89.5%, rgba(236,201,120,.85) 89.5% 91%, transparent 91%), linear-gradient(90deg, rgba(0,0,0,.28), rgba(255,255,255,.12) 45%, rgba(0,0,0,.22)), ${book.spine}`,
                              }}
                            />
                            {/* Page block: cream stacked sheets on the fore-edge */}
                            <span
                              aria-hidden
                              className="pointer-events-none absolute right-0 top-[1.4%] h-[97.2%]"
                              style={{
                                width: "var(--d)",
                                transformOrigin: "right center",
                                transform: "translateZ(calc(var(--d) / 2 - 1px)) rotateY(-90deg)",
                                background:
                                  "repeating-linear-gradient(90deg, #f7eedb 0 2px, #e4d4b4 2px 3px)",
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Plank: lit top surface + front lip */}
                <div
                  data-book-ledge
                  aria-hidden
                  className={cn("relative z-0", first && "md:-ml-[7px]", last && "md:-mr-[7px]")}
                >
                  <div className="shelf-plank-top h-5" />
                  <div className="shelf-plank-front h-3.5 rounded-b-sm" />
                </div>

                {/* Value pillar */}
                <div data-book-pillar className="mt-7 px-2 text-center md:px-5">
                  <EditableText
                    slotId={book.pillarTitleSlot}
                    as="h3"
                    defaultValue={book.defaultPillarTitle}
                    serverValue={text[book.pillarTitleSlot]}
                    className="text-editorial-h3 font-bold text-ink-900"
                  />
                  <EditableText
                    slotId={book.pillarBodySlot}
                    as="p"
                    multiline
                    defaultValue={book.defaultPillarBody}
                    serverValue={text[book.pillarBodySlot]}
                    className="mx-auto mt-2 max-w-xs text-[15px] leading-relaxed text-ink-700"
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
