"use client";

/**
 * A language being written, shown on the page itself (docs/MULTI_LANGUAGE.md,
 * "Adding and removing languages"): while `writeLanguage` runs, every page's
 * words in the Book tab carry the guide's violet working state, so a parent
 * who asked "add French" from the book sees where it is going, not only the
 * chat's mascot and the Story tab's chips.
 *
 * Over each box of story words: a faint violet wash, a soft band of light
 * that sweeps across it at a steady pace (`GSAP_EASE_STEADY`, docs/MOTION.md:
 * the one kind of loop allowed, work in progress, stopped when the work
 * stops) and a small pill naming the language with a breathing dot. Each page
 * starts its sweep a little after the one before, so the spread reads as
 * being written through. When the language lands the wash lifts and a coral
 * ring settles once around the words. With reduced motion: the wash and the
 * pill, still, and no ring.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { getBookLanguage, type BookLanguageId } from "../../../../core/config/bookLanguages";
import { storyBoxOf } from "../../../../core/book/storyBox";
import type { NormRect } from "../../../../core/design";
import type { Project } from "../../../../core/types";
import { useBookLanguages } from "../../../../state/bookLanguageActions";
import { gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import { useGuideList, useGuideT } from "../../intl";
import { DURATION, EDIT_TONE, exitFast, GSAP_EASE, GSAP_EASE_STEADY, GSAP_EASE_SWING, moveBase, WHILE_WORKING, workingBeat } from "../../motion";

const NONE: readonly BookLanguageId[] = [];

/** Where a page's words are: the boxes with lines of the book bound to them, else its story box. */
export function wordRects(project: Project, unitId: string): NormRect[] {
  const page = project.design?.pages[unitId];
  if (!page) return [];
  const bound = page.textBoxes.filter((box) => !box.hidden && box.paragraphs.some((p) => p.spans.some((span) => span.source)));
  if (bound.length > 0) return bound.map((box) => box.rect);
  const story = storyBoxOf(page);
  return typeof story === "string" ? [] : [story.rect];
}

export function LanguageWriting({ project, unitId, order = 0 }: { project: Project; unitId: string; order?: number }) {
  const writing = useBookLanguages((s) => s.writing[project.id] ?? NONE);
  const rects = useMemo(() => wordRects(project, unitId), [project, unitId]);
  const t = useGuideT("languages");
  const list = useGuideList();
  const label = writing.length > 0 ? t("writingOnPage", { languages: list(writing.map((lang) => getBookLanguage(lang).endonym)) }) : "";
  // When the last language lands, one coral ring settles on the words (not with reduced motion).
  const [landed, setLanded] = useState(0);
  const was = useRef(writing.length);
  useEffect(() => {
    if (was.current > 0 && writing.length === 0 && !prefersReducedMotion()) setLanded((n) => n + 1);
    was.current = writing.length;
  }, [writing.length]);

  return (
    <>
      <AnimatePresence>
        {writing.length > 0 &&
          rects.map((rect, i) => (
            <WritingBox key={`${i}:${rect.x}:${rect.y}`} rect={rect} label={i === 0 ? label : null} delay={(order + i) * 0.18} />
          ))}
      </AnimatePresence>
      {landed > 0 && writing.length === 0 && rects.map((rect, i) => <LandedRing key={`${landed}:${i}`} rect={rect} delay={(order + i) * 0.08} />)}
    </>
  );
}

function boxStyle(rect: NormRect): React.CSSProperties {
  return { left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` };
}

function LandedRing({ rect, delay }: { rect: NormRect; delay: number }) {
  const ring = useRef<HTMLSpanElement>(null);
  useGSAP(() => {
    gsap.fromTo(
      ring.current,
      { opacity: 0, scale: 0.97 },
      { keyframes: [{ opacity: 1, scale: 1, duration: DURATION.base, ease: GSAP_EASE }, { opacity: 0, duration: DURATION.settle, ease: GSAP_EASE }], delay },
    );
  });
  return (
    <span aria-hidden className="pointer-events-none absolute z-[5]" style={boxStyle(rect)}>
      <span ref={ring} className="absolute -inset-1 rounded-xl opacity-0" style={{ boxShadow: `0 0 0 2px ${EDIT_TONE.landed}` }} />
    </span>
  );
}

function WritingBox({ rect, label, delay }: { rect: NormRect; label: string | null; delay: number }) {
  const root = useRef<HTMLSpanElement>(null);

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.fromTo(
        "[data-sweep]",
        { xPercent: -120 },
        { xPercent: 260, duration: DURATION.beat * 1.6, ease: GSAP_EASE_STEADY, repeat: WHILE_WORKING, repeatDelay: 0.35, delay },
      );
      gsap.fromTo("[data-breath]", { opacity: 0.35, scale: 0.8 }, { opacity: 1, scale: 1, duration: DURATION.beat / 2, ease: GSAP_EASE_SWING, yoyo: true, repeat: WHILE_WORKING });
      gsap.from("[data-wash]", { opacity: 0, duration: DURATION.slow, ease: GSAP_EASE, delay });
    },
    { scope: root },
  );

  return (
    <motion.span
      aria-hidden
      ref={root}
      className="pointer-events-none absolute z-[5]"
      style={boxStyle(rect)}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: moveBase }}
      exit={{ opacity: 0, transition: { ...exitFast, delay: DURATION.fast } }}
    >
      <span data-wash className="absolute -inset-1 overflow-hidden rounded-xl" style={{ background: `${EDIT_TONE.working}14`, boxShadow: `inset 0 0 0 1px ${EDIT_TONE.working}40` }}>
        <span
          data-sweep
          className="absolute inset-y-0 left-0 w-2/5"
          style={{ background: `linear-gradient(90deg, transparent, ${EDIT_TONE.working}2e, transparent)` }}
        />
      </span>
      {label && (
        <span className="absolute -top-3 left-1 inline-flex h-6 items-center gap-1.5 rounded-full bg-white/95 px-2.5 text-xs font-medium whitespace-nowrap text-magic-700 shadow-soft ring-1 ring-magic-200">
          <span data-breath className="size-1.5 rounded-full bg-magic-500" />
          {label}
        </span>
      )}
    </motion.span>
  );
}

/** The same working state as a pill, for views whose canvas has no page overlay (Edit's bar). */
export function LanguageWritingPill({ project, className }: { project: Project; className?: string }) {
  const writing = useBookLanguages((s) => s.writing[project.id] ?? NONE);
  const t = useGuideT("languages");
  const list = useGuideList();
  return (
    <AnimatePresence initial={false}>
      {writing.length > 0 && (
        <motion.span
          key="writing"
          role="status"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0, transition: moveBase }}
          exit={{ opacity: 0, transition: exitFast }}
          className={`inline-flex h-8 items-center gap-1.5 rounded-full bg-magic-50 px-3 text-xs font-medium text-magic-700 ring-1 ring-magic-200 ${className ?? ""}`}
        >
          <motion.span
            aria-hidden
            className="size-1.5 rounded-full bg-magic-500"
            animate={{ opacity: [0.4, 1, 0.4] }}
            transition={workingBeat}
          />
          {t("writingOnPage", { languages: list(writing.map((lang) => getBookLanguage(lang).endonym)) })}
        </motion.span>
      )}
    </AnimatePresence>
  );
}
