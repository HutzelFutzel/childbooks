"use client";

/**
 * The first thing a parent sees: the guide standing beside the book they are
 * about to make. The book is the same linen hardcover the library shelf shows,
 * with "Your story" stamped in foil, so the promise on screen one is the book
 * that will stand on their shelf. A soft spotlight, a drawn swoosh from the guide to
 * the book and a few doodles give it the warmth of a sketchbook page.
 *
 * Decorative only: the conversation below carries the words.
 */
import { useLayoutEffect, useRef } from "react";
import { useReducedMotion } from "framer-motion";
import { BookCover } from "../../components/BookCover";
import { clothFor } from "../../library/libraryLayout";
import { LinenCover } from "../../library/LinenCover";
import { gsap } from "../../lib/gsap";
import { useGuideT } from "../intl";
import { GuideAvatar } from "./GuideAvatar";
import { GuideCharacter, useGuidePoses } from "./GuideCharacter";

const BOOK_WIDTH = 156;
/** The same linen and foil every visit: the opening's book is always the same blank volume. */
const OPENING_CLOTH = clothFor("opening-book");

export function OpeningScene() {
  const t = useGuideT("chrome");
  const reduce = useReducedMotion() ?? false;
  const { hasPoses } = useGuidePoses();
  const root = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el || reduce) return;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
      tl.from("[data-glow]", { opacity: 0, scale: 0.85, duration: 0.8 })
        .from("[data-book]", { y: 22, rotation: 4, opacity: 0, duration: 0.7 }, 0.1)
        .from("[data-guide]", { y: 14, opacity: 0, duration: 0.6, ease: "back.out(1.8)" }, 0.3)
        .fromTo(
          "[data-swoosh]",
          { strokeDashoffset: 1 },
          { strokeDashoffset: 0, duration: 0.9, ease: "power2.inOut" },
          0.55,
        )
        .from("[data-doodle]", { opacity: 0, scale: 0.4, duration: 0.45, ease: "back.out(3)", stagger: 0.12 }, 0.8);
      // Then everything drifts a little, each at its own pace.
      gsap.utils.toArray<HTMLElement>("[data-doodle]").forEach((doodle, i) => {
        gsap.to(doodle, {
          y: i % 2 ? -5 : 4,
          rotation: i % 2 ? 6 : -5,
          duration: 2.4 + i * 0.5,
          ease: "sine.inOut",
          yoyo: true,
          repeat: -1,
          delay: 1.4,
        });
      });
    }, el);
    return () => ctx.revert();
  }, [reduce]);

  return (
    <div aria-hidden className="flex flex-1 items-end justify-center overflow-hidden px-6 pt-6 pb-4">
      <div ref={root} className="relative h-[284px] w-[380px] shrink-0 origin-bottom max-[420px]:scale-[0.8] sm:h-[300px] sm:w-[430px]">
        {/* Spotlight and floor */}
        <span
          data-glow
          className="absolute inset-x-0 top-2 bottom-6 rounded-[50%] bg-[radial-gradient(closest-side,rgba(253,230,138,0.45),rgba(221,214,254,0.28)_55%,transparent)]"
        />
        <span className="absolute right-10 bottom-3 left-10 h-6 rounded-[50%] bg-[radial-gradient(closest-side,rgba(20,22,58,0.12),transparent)]" />

        {/* The swoosh from the guide to the book, drawn once */}
        <svg viewBox="0 0 380 250" className="absolute inset-0 size-full overflow-visible" fill="none">
          <path
            data-swoosh
            d="M128 74 C 170 28, 232 22, 262 58"
            pathLength={1}
            strokeDasharray="1 1"
            strokeDashoffset={0}
            className="stroke-magic-300"
            strokeWidth={2}
            strokeLinecap="round"
          />
          <path d="M255 50 l8 9 l-11 3" className="stroke-magic-300" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </svg>

        {/* Doodles */}
        <Doodle className="top-4 left-[54%]">
          <path d="M8 1 L10 6 L15 8 L10 10 L8 15 L6 10 L1 8 L6 6 Z" className="fill-accent-300" />
        </Doodle>
        <Doodle className="top-14 right-4">
          <path d="M8 13 C 2 9, 1 5, 4 3 C 6 2, 8 3, 8 5 C 8 3, 10 2, 12 3 C 15 5, 14 9, 8 13 Z" className="fill-danger-300" />
        </Doodle>
        <Doodle className="top-24 left-3">
          <path d="M2 14 L11 5 L14 8 L5 17 L1 18 Z" className="fill-accent-200 stroke-accent-500" strokeWidth={1.2} strokeLinejoin="round" />
          <path d="M11 5 L13 3 L16 6 L14 8" className="fill-danger-300 stroke-danger-400" strokeWidth={1.2} strokeLinejoin="round" />
        </Doodle>
        <Doodle className="right-[30%] bottom-[46%]">
          <circle cx="8" cy="8" r="2.5" className="fill-magic-300" />
        </Doodle>

        {/* The book */}
        <div data-book className="absolute right-6 bottom-6 sm:right-10" style={{ width: BOOK_WIDTH }}>
          <BookCover
            format="square"
            media={
              <LinenCover
                title={t("openingCoverTitle")}
                format="square"
                cloth={OPENING_CLOTH.cloth}
                foil={OPENING_CLOTH.foil}
              />
            }
          />
        </div>

        {/* The guide */}
        <div data-guide className="absolute bottom-2 left-6 z-10 sm:left-10">
          {hasPoses ? (
            <GuideCharacter pose="idle" size="hero" />
          ) : (
            <div className="mb-8 ml-6">
              <GuideAvatar size="lg" className="ring-4 ring-white shadow-[0_10px_24px_-8px_rgba(20,22,58,0.3)]" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Doodle({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span data-doodle className={`absolute block size-4 ${className}`}>
      <svg viewBox="0 0 16 18" className="size-full overflow-visible">
        {children}
      </svg>
    </span>
  );
}
