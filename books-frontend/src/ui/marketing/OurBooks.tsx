"use client";

import { useRef, type CSSProperties } from "react";
import { EditableImage } from "./EditableImage";
import { useEditMode } from "./editMode";
import { EditableText } from "./EditableText";
import { SectionEyebrow } from "./SectionEyebrow";
import { SITE_IMAGE_SLOT_META, type SiteImageSlot } from "@/core/config/siteImages";
import { useAppConfigStore } from "@/state/appConfigStore";
import type { SiteTextSlot } from "@/core/config/siteContent";
import type { SiteImagesMap, SiteTextMap } from "./content";
import { GSAP_BREAKPOINTS, gsap, useGSAP } from "./gsap";
import { BookCover, bookCoverRatio, type BookCoverFormat } from "../components/BookCover";
import { pageTrimInches } from "../../core/config/options";
import { SHELF_SCOPE_STYLE, SHELF_STAND, WoodShelf } from "../components/WoodShelf";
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
  /** Print format. The landing page only shows the square one. */
  format: BookCoverFormat;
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
    format: "square",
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
    format: "square",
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
    format: "square",
  },
];

/** Mobile: each book is one card wide; wider formats get proportionally wider cards (capped to the screen). */
const CARD_BASE_IN = 8.5;
const COLS_MOBILE = BOOKS.map(
  (b) => `min(calc(min(78vw, 21rem) * ${pageTrimInches(b.format).widthIn / CARD_BASE_IN}), 88vw)`,
).join(" ");
/** md+: columns are weighted by real trim width, so books stand at true relative scale. */
const COLS_DESKTOP = BOOKS.map((b) => `minmax(0, ${pageTrimInches(b.format).widthIn}fr)`).join(" ");

/**
 * Phase 4 — "Our books": a split header, then three front-on hardcovers
 * standing on one light-oak shelf, each with its value pillar underneath.
 *
 * - **Covers** are {@link BookCover}s: the admin uploads a flat image in the book's print format (square on the landing page),
 *   and the hardcover (rounded boards, hinge groove, sheen, shadows) is CSS.
 *   The title is crisp, editable HTML laid over the cover's reserved sky.
 * - **The shelf** is {@link WoodShelf}: one photographic oak board that spans
 *   all three books, with the books standing on its top face.
 * - One grid carries both layouts. Row 1 holds the books and the shelf (the
 *   shelf is a full-width grid item pinned to the row's bottom); row 2 holds
 *   the pillars. Below `md` the grid is wider than the screen and scrolls
 *   sideways with scroll-snap, so the board slides along with the books.
 * - GSAP sits on outer wrappers only; the hover (springy lift, cursor-follow
 *   tilt and highlight) is framer-motion on an inner element inside
 *   {@link BookCover}, so the two engines never fight over one transform.
 *   - Desktop (`lg+`): the board draws in, books are set down onto it,
 *     pillars follow.
 *   - Mobile/Tablet (`< lg`): header fade only. Reduced motion: static.
 */
export function OurBooks({ images, text }: { images: SiteImagesMap; text: SiteTextMap }) {
  const sectionRef = useRef<HTMLElement>(null);
  const editing = useEditMode((s) => s.enabled);
  // A just-uploaded image shows immediately; SSR's copy covers first paint.
  const storeImages = useAppConfigStore((s) => s.siteImages.images);

  useGSAP(
    () => {
      const root = sectionRef.current;
      if (!root) return;
      const mm = gsap.matchMedia();

      mm.add(GSAP_BREAKPOINTS.desktop, () => {
        const rule = root.querySelector("[data-eyebrow-rule]");
        const header = root.querySelectorAll("[data-books-header]");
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
        tl.from(
          ledges,
          { scaleX: 0, opacity: 0, duration: 0.8, ease: "power3.out", transformOrigin: "left center" },
          0,
        )
          // Set down onto the shelf from above; no overshoot, so a book never dips below the plank.
          .from(covers, { y: -34, opacity: 0, stagger: 0.14, duration: 0.8, ease: "power3.out" }, 0.3)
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

        {/* Shelf: a snap-scrolling track below md, three books on one board from md */}
        <div
          tabIndex={0}
          role="region"
          aria-label="Example storybooks"
          className={cn(
            "-mx-6 mt-10 snap-x snap-mandatory overflow-x-auto px-6 pb-6 pt-2 scroll-px-6",
            "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
            "md:mx-0 md:mt-14 md:overflow-visible md:px-0 md:pb-0 md:pt-0",
          )}
        >
          <div
            data-books-shelf
            role="list"
            style={
              {
                ...SHELF_SCOPE_STYLE,
                "--books-cols-mobile": COLS_MOBILE,
                "--books-cols-desktop": COLS_DESKTOP,
              } as CSSProperties
            }
            className="grid w-max grid-cols-(--books-cols-mobile) gap-x-5 md:w-auto md:grid-cols-(--books-cols-desktop) md:gap-x-[2.2%]"
          >
            {/* One board under all three books (row 1, pinned to the bottom of the row). */}
            <WoodShelf
              data-book-ledge
              className="self-end"
              style={{ gridColumn: "1 / -1", gridRow: 1 }}
            />

            {BOOKS.map((book, i) => {
              const asset = images[book.imageSlot];
              const url = storeImages[book.imageSlot]?.imageUrl ?? asset?.imageUrl ?? null;
              const alt =
                storeImages[book.imageSlot]?.alt ||
                asset?.alt ||
                SITE_IMAGE_SLOT_META[book.imageSlot]?.defaultAlt;
              const light = book.tone === "light";
              return (
                <div key={book.imageSlot} role="listitem" className="contents">
                  {/* Stage: bottom inset lowers the board's top face under the book's base. */}
                  <div
                    className="relative z-10 snap-start self-end"
                    style={{ gridColumn: i + 1, gridRow: 1, paddingBottom: SHELF_STAND }}
                  >
                    <BookCover
                      format={book.format}
                      data-book-cover
                      // The book holds still while an admin is dropping an image onto it.
                      interactive={!editing}
                      src={url}
                      alt={alt}
                      // Admins (and empty slots) get the upload drop zone / placeholder in the cover.
                      media={
                        editing || !url ? (
                          <EditableImage
                            slotId={book.imageSlot}
                            ratio={bookCoverRatio(book.format)}
                            serverUrl={asset?.imageUrl}
                            alt={asset?.alt}
                            // pt keeps the empty-slot placeholder label below the title overlay; the
                            // dimension hint is hidden there so a long label can't stretch the cover
                            className="rounded-none pt-[34%] [&>span:nth-child(3)]:hidden"
                          />
                        ) : undefined
                      }
                    >
                      <div
                        className={cn(
                          "pointer-events-none absolute inset-x-0 top-0 px-[9%] pt-[10%] text-center font-editorial leading-[1.05]",
                          light
                            ? "text-white [text-shadow:0_1px_10px_rgba(10,12,40,0.55)]"
                            : "text-ink-900 [text-shadow:0_1px_8px_rgba(255,255,255,0.6)]",
                        )}
                      >
                        <EditableText
                          slotId={book.titleSlot}
                          as="span"
                          defaultValue={book.defaultTitle}
                          serverValue={text[book.titleSlot]}
                          className="pointer-events-auto block text-[9cqw] font-bold"
                        />
                        <EditableText
                          slotId={book.subtitleSlot}
                          as="span"
                          defaultValue={book.defaultSubtitle}
                          serverValue={text[book.subtitleSlot]}
                          className="pointer-events-auto mt-[1.5cqw] block text-[5.4cqw] font-medium italic"
                        />
                      </div>
                    </BookCover>
                  </div>

                  {/* Value pillar */}
                  <div
                    data-book-pillar
                    className="mt-8 snap-start px-2 text-center md:px-5"
                    style={{ gridColumn: i + 1, gridRow: 2 }}
                  >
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
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
