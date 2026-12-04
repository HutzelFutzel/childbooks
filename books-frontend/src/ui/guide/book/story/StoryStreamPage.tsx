"use client";

/**
 * The page while the guide writes the story: the words appear one after
 * another, in the same type and place the finished story will stand in, so
 * nothing moves when the draft lands and the page becomes editable.
 *
 * The pace is the page's own (`core/story/streamReveal.ts`), not the network's.
 * The newest words settle in with a short fade; a soft caret waits where the
 * next one goes. The page follows the writing down while the reader is at the
 * bottom, and stays put once they scroll up to read. With reduced motion the
 * finished words simply appear as they arrive.
 *
 * Nothing here is editable and nothing is saved: the words are the stream's
 * (`state/storyStream.ts`) until the finished draft replaces them.
 */
import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Sparkles } from "lucide-react";
import type { PolishReason } from "../../../../core/pipeline/storyDraft";
import type { BookLanguageDefinition } from "../../../../core/config/bookLanguages";
import { advanceReveal, type RevealState } from "../../../../core/story/streamReveal";
import { prefersReducedMotion } from "../../../lib/gsap";
import { cn } from "../../../lib/cn";
import { useGuideT } from "../../intl";
import { PAGE_COLUMN, PAGE_TEXT, pageFont } from "./pageStyle";

/** How long a new word takes to settle in; it joins the plain text after. */
const SETTLE_MS = 420;
/** Closer than this to the bottom, the page follows the writing. */
const FOLLOW_SLACK_PX = 56;

interface Fresh {
  start: number;
  end: number;
  at: number;
}

export function StoryStreamPage({
  text,
  complete = false,
  onRevealed,
  language,
  scrollerRef,
}: {
  text: string;
  /** The text is whole (a first draft being polished): its last word may show too. */
  complete?: boolean;
  /**
   * The text is the finished draft, already in the book: called once its last
   * word is on the page, or when the page goes away first. The editable story
   * takes over then, in exactly the same place.
   */
  onRevealed?: () => void;
  language: BookLanguageDefinition;
  scrollerRef: React.RefObject<HTMLDivElement | null>;
}) {
  const t = useGuideT("storyEditor");
  const textRef = useRef(text);
  textRef.current = text;
  const completeRef = useRef(complete);
  completeRef.current = complete;
  const revealedRef = useRef(onRevealed);
  revealedRef.current = onRevealed;
  const [view, setView] = useState<{ shown: number; fresh: Fresh[] }>({ shown: 0, fresh: [] });

  // One frame loop for the page's lifetime: advance, let settled words join the text.
  useEffect(() => {
    const reduced = prefersReducedMotion();
    let reveal: RevealState = { shown: 0, carry: 0 };
    let fresh: Fresh[] = [];
    let previous = "";
    let last = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const current = textRef.current;
      const before = reveal.shown;
      // Reduced motion: every finished word at once, no pace and no fade.
      reveal = advanceReveal(reveal, current, previous, reduced ? Number.MAX_SAFE_INTEGER : now - last, completeRef.current);
      last = now;
      previous = current;
      let changed = false;
      if (reveal.shown < before) {
        fresh = [];
        changed = true;
      } else if (reveal.shown > before) {
        if (!reduced) fresh = [...fresh, { start: before, end: reveal.shown, at: now }];
        changed = true;
      }
      const settled = fresh.filter((piece) => now - piece.at < SETTLE_MS);
      if (settled.length !== fresh.length) {
        fresh = settled;
        changed = true;
      }
      if (changed) setView({ shown: reveal.shown, fresh });
      // The whole finished draft is on the page and its last word has settled.
      if (revealedRef.current && completeRef.current && current && reveal.shown >= current.length && fresh.length === 0) {
        revealedRef.current();
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      // Leaving before the end (another tab, another book): nothing is left half shown.
      revealedRef.current?.();
    };
  }, []);

  // Follow the writing down, unless the reader has scrolled up to read.
  const following = useRef(true);
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const onScroll = () => {
      following.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < FOLLOW_SLACK_PX;
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [scrollerRef]);
  const caretRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const scroller = scrollerRef.current, caret = caretRef.current;
    if (!scroller || !caret || !following.current) return;
    const s = scroller.getBoundingClientRect(), c = caret.getBoundingClientRect();
    // Keep the caret in the lower third of the view, never past the bottom edge.
    const overshoot = c.bottom - (s.top + scroller.clientHeight * 0.72);
    if (overshoot > 0) scroller.scrollTop += overshoot;
  }, [view.shown, scrollerRef]);

  const shownText = text.slice(0, view.shown);
  const plainEnd = view.fresh[0]?.start ?? view.shown;
  return (
    <div className={PAGE_COLUMN}>
      <p className="sr-only" role="status">
        {t("headWriting")}
      </p>
      <div
        lang={language.id}
        dir={language.direction}
        aria-hidden
        style={{ ...pageFont, minHeight: `${10 * 1.85}em` }}
        className={cn(PAGE_TEXT, "cursor-default select-none")}
      >
        {shownText.slice(0, plainEnd)}
        {view.fresh.map((piece) => (
          <span key={piece.start} className="story-word-in">
            {text.slice(piece.start, piece.end)}
          </span>
        ))}
        <span
          ref={caretRef}
          className="story-caret ml-0.5 inline-block h-[1.05em] w-[2px] translate-y-[0.18em] rounded-full bg-magic-500"
        />
      </div>
    </div>
  );
}

/**
 * The first draft missed the age group's rules and is being written once more.
 * Until the new version has its first words, the first one stays where it was,
 * dimmed so it is not read as the finished story, and the page glides back to
 * the top where the new one will begin. A small line says why, in plain words;
 * a soft light passes down the page while the guide works.
 */
export function StoryPolishPage({
  previous,
  reason,
  language,
  scrollerRef,
}: {
  previous: string;
  reason: PolishReason | null;
  language: BookLanguageDefinition;
  scrollerRef: React.RefObject<HTMLDivElement | null>;
}) {
  const t = useGuideT("storyEditor");
  useEffect(() => {
    scrollerRef.current?.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [scrollerRef]);
  const label = t(reason ? `polish_${reason}` : "headPolishingMeta");
  return (
    <div className={PAGE_COLUMN}>
      {/* Sits in the page's top margin, so the words stay exactly where they were; stays in view on scroll. */}
      <div className="sticky top-8 z-10 h-0">
        <motion.p
          role="status"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0, transition: { duration: 0.4, delay: 0.15, ease: [0.22, 1, 0.36, 1] } }}
          className="absolute inset-x-0 -top-7 mx-auto flex w-fit max-w-full items-center gap-2 rounded-full bg-white/95 px-3.5 py-1.5 text-[12.5px] font-medium text-magic-700 shadow-soft ring-1 ring-magic-200 backdrop-blur-sm"
        >
          <Sparkles className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{label}</span>
        </motion.p>
      </div>
      <motion.div
        aria-hidden
        initial={{ opacity: 1 }}
        animate={{ opacity: 0.36, transition: { duration: 0.7, ease: "easeOut" } }}
        className="relative overflow-hidden"
      >
        <div
          lang={language.id}
          dir={language.direction}
          style={{ ...pageFont, minHeight: `${10 * 1.85}em` }}
          className={cn(PAGE_TEXT, "cursor-default select-none")}
        >
          {previous}
        </div>
        <span className="story-polish-sweep pointer-events-none absolute inset-x-0 top-0 h-40" />
      </motion.div>
    </div>
  );
}
