"use client";

/**
 * A language's color in the studio (docs/MULTI_LANGUAGE.md, "Colors per
 * language"): the ink dot on its chip. The color itself is chosen on the
 * pages, in the text toolbar (`ui/design/LanguageInkFields.tsx`).
 *
 * The dot is the same ink the pages print the language in (`languageInk`), so
 * the chip and the page agree. When the color changes, the dot eases from the
 * old ink to the new one and a coral ring settles once around it: a
 * `property` change in the studio's motion language (docs/MOTION.md). The page
 * itself plays the edit choreography through `setLanguageColor`.
 */
import { useMemo, useRef } from "react";
import type { BookLanguageId } from "../../../../core/config/bookLanguages";
import { leadLanguageOf, otherLanguagesOf } from "../../../../core/book/bookLanguages";
import { defaultLanguageInk, languageInk, type LanguageInks } from "../../../../core/book/languageTone";
import { storyBoxOf } from "../../../../core/book/storyBox";
import { COVER_BACK_ID, COVER_FRONT_ID, type Project } from "../../../../core/types";
import { cn } from "../../../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import { DURATION, EDIT_TONE, GSAP_EASE } from "../../motion";

const PAPER_INK = { color: "#1f1a17" } as const;

/** The book's story box as most pages show it: what the chips color their dots by. */
function storyBoxLook(project: Project): { color: string; fill?: string } {
  for (const [pageId, page] of Object.entries(project.design?.pages ?? {})) {
    if (pageId === COVER_FRONT_ID || pageId === COVER_BACK_ID) continue;
    const box = storyBoxOf(page);
    if (typeof box !== "string") return box.fill ? { color: box.color, fill: box.fill } : { color: box.color };
  }
  return PAPER_INK;
}

/** Each of the book's languages in the ink it prints in, and in its default ink (no chosen color). */
export function useChipInks(project: Project): { ink: (lang: BookLanguageId) => string; fallback: (lang: BookLanguageId) => string } {
  const { config } = project;
  const box = useMemo(() => storyBoxLook(project), [project]);
  return useMemo(() => {
    const inks: LanguageInks = { lead: leadLanguageOf(config), others: otherLanguagesOf(config), colors: config.languages?.colors };
    return {
      ink: (lang) => languageInk(lang, box, inks),
      fallback: (lang) => defaultLanguageInk(lang, box, inks),
    };
  }, [config, box]);
}

/** A language's ink as a small dot; eases to a new ink and rings once when it changes. */
export function InkDot({ color, className }: { color: string; className?: string }) {
  const dot = useRef<HTMLSpanElement>(null);
  const ring = useRef<HTMLSpanElement>(null);
  const shown = useRef<string | null>(null);

  useGSAP(
    () => {
      const el = dot.current;
      if (!el) return;
      const before = shown.current;
      shown.current = color;
      if (before === null || before === color || prefersReducedMotion()) {
        gsap.set(el, { backgroundColor: color });
        return;
      }
      const tl = gsap.timeline();
      tl.fromTo(el, { backgroundColor: before }, { backgroundColor: color, duration: DURATION.slow, ease: GSAP_EASE }, 0);
      tl.fromTo(el, { scale: 1 }, { scale: 1.35, duration: DURATION.fast, ease: GSAP_EASE, yoyo: true, repeat: 1 }, 0);
      if (ring.current) {
        tl.fromTo(
          ring.current,
          { opacity: 0.9, scale: 0.6 },
          { opacity: 0, scale: 2.2, duration: DURATION.settle, ease: GSAP_EASE },
          DURATION.fast,
        );
      }
    },
    { dependencies: [color] },
  );

  return (
    <span aria-hidden className={cn("relative inline-flex size-2.5 shrink-0", className)}>
      <span ref={ring} className="absolute inset-0 rounded-full opacity-0" style={{ boxShadow: `0 0 0 1.5px ${EDIT_TONE.landed}` }} />
      <span ref={dot} className="relative size-full rounded-full ring-1 ring-black/10" />
    </span>
  );
}
