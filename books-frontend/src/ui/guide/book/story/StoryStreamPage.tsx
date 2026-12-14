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
import { AnimatePresence, motion } from "framer-motion";
import { useLocale } from "next-intl";
import { Check, Minus, Sparkles } from "lucide-react";
import type { PolishReason } from "../../../../core/pipeline/storyDraft";
import type { BookLanguageDefinition } from "../../../../core/config/bookLanguages";
import { advanceReveal, type RevealState } from "../../../../core/story/streamReveal";
import { gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import type { StreamStep } from "../../../../state/storyStream";
import { cn } from "../../../lib/cn";
import { useGuideT } from "../../intl";
import { DURATION, GSAP_EASE, exitFast, moveBase, moveSlow } from "../../motion";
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
  thought = "",
}: {
  text: string;
  /** What the writer is working on while it thinks, shown until its first words. */
  thought?: string;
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
      <div className="relative">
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
      {view.shown === 0 && <WriterThought thought={thought} />}
      </div>
    </div>
  );
}

/**
 * While the writer thinks before its first words (minutes, for a rhyming
 * book), one short line says what it is working on, from the model's own
 * summary of its thinking. It arrives in the reader's interface language (the
 * backend translates it for anyone not reading in English).
 */
function WriterThought({ thought }: { thought: string }) {
  const t = useGuideT("storyEditor");
  const locale = useLocale();
  if (!thought) return null;
  return (
    <div className="absolute inset-x-0 top-12 flex items-start gap-2 text-sm text-ink-500" aria-live="polite">
      <Sparkles className="mt-0.5 size-4 shrink-0 text-magic-500" aria-hidden />
      <span className="sr-only">{t("thinkingLabel")}</span>
      <AnimatePresence initial={false} mode="wait">
        <motion.span
          key={thought}
          lang={locale}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0, transition: moveBase }}
          exit={{ opacity: 0, y: -6, transition: exitFast }}
          className="italic"
        >
          {thought}…
        </motion.span>
      </AnimatePresence>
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
  steps = [],
  language,
  scrollerRef,
}: {
  previous: string;
  reason: PolishReason | null;
  /** The polish steps running side by side (the editor, the age check, every line, the rhymes, a rewrite). */
  steps?: readonly StreamStep[];
  language: BookLanguageDefinition;
  scrollerRef: React.RefObject<HTMLDivElement | null>;
}) {
  const t = useGuideT("storyEditor");
  useEffect(() => {
    scrollerRef.current?.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [scrollerRef]);
  const label = t(reason ? `polish_${reason}` : "headPolishingMeta");
  return (
    // The reading band sweeps the editor's full width, not only the text column; clipped (not
    // hidden) so the status above and the steps below stay sticky in the scroller.
    <div className="relative overflow-clip">
      <span aria-hidden className="story-polish-sweep pointer-events-none absolute inset-x-0 top-0 h-40" />
    <div className={PAGE_COLUMN}>
      {/* Sits in the page's top margin, so the words stay exactly where they were; stays in view on scroll. */}
      <div className="sticky top-8 z-10 h-0">
        <motion.p
          role="status"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0, transition: { ...moveSlow, delay: 0.15 } }}
          className="absolute inset-x-0 -top-7 mx-auto flex w-fit max-w-full items-center gap-2 rounded-full bg-white/95 px-3.5 py-1.5 text-xs font-medium text-magic-700 shadow-soft ring-1 ring-magic-200 backdrop-blur-sm"
        >
          <Sparkles className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{label}</span>
        </motion.p>
      </div>
      <motion.div
        aria-hidden
        initial={{ opacity: 1 }}
        animate={{ opacity: 0.36, transition: moveSlow }}
        className="relative"
      >
        <div
          lang={language.id}
          dir={language.direction}
          style={{ ...pageFont, minHeight: `${10 * 1.85}em` }}
          className={cn(PAGE_TEXT, "cursor-default select-none")}
        >
          {previous}
        </div>
      </motion.div>
      {/* After the draft, so its words stay where they were; held in view at the bottom while the draft is long. */}
      {steps.length > 1 && <PolishSteps steps={steps} />}
    </div>
    </div>
  );
}

/**
 * The steps working on the draft at the same time, one small pill each: a
 * violet dot while it works, a check once it is done. A pill rises in when its
 * step starts and its check fades in when it ends; nothing moves after that.
 * Shown only when more than one step runs, where a single line could not say
 * why the wait is longer. With reduced motion everything simply appears.
 */
function PolishSteps({ steps }: { steps: readonly StreamStep[] }) {
  const t = useGuideT("storyEditor");
  const scope = useRef<HTMLUListElement>(null);
  const seen = useRef(new Set<string>());
  useGSAP(
    () => {
      const root = scope.current;
      if (!root) return;
      const fresh: HTMLElement[] = [];
      const ticks: Element[] = [];
      root.querySelectorAll<HTMLElement>("[data-step]").forEach((el) => {
        const id = el.dataset.step ?? "";
        const state = el.dataset.state ?? "";
        if (!seen.current.has(id)) {
          seen.current.add(id);
          fresh.push(el);
        }
        if (state === "running") {
          seen.current.delete(`${id}:ended`);
        } else if (!seen.current.has(`${id}:ended`)) {
          seen.current.add(`${id}:ended`);
          const tick = el.querySelector("[data-tick]");
          if (tick) ticks.push(tick);
        }
      });
      if (prefersReducedMotion()) return;
      if (fresh.length) gsap.from(fresh, { opacity: 0, y: 8, duration: DURATION.base, ease: GSAP_EASE, stagger: 0.06 });
      if (ticks.length) gsap.from(ticks, { opacity: 0, scale: 0.6, duration: DURATION.fast, ease: GSAP_EASE });
    },
    { scope, dependencies: [steps] },
  );
  return (
    <div className="sticky bottom-6 z-10 mt-6 flex justify-center">
      <ul ref={scope} aria-label={t("stepsLabel")} aria-live="polite" className="flex flex-wrap justify-center gap-1.5 rounded-full bg-white/90 p-1.5 shadow-soft ring-1 ring-ink-900/5">
        {steps.map(({ step, state }) => {
          const name = t(`step_${step}`);
          return (
            <li
              key={step}
              data-step={step}
              data-state={state}
              aria-label={t(state === "running" ? "stepRunning" : state === "done" ? "stepDone" : "stepFailed", { step: name })}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 transition-colors",
                state === "running" ? "bg-magic-50/95 text-magic-800 ring-magic-200" : "bg-white/95 text-ink-600 ring-ink-900/10",
              )}
            >
              {state === "running" ? (
                <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-magic-500 motion-reduce:animate-none" />
              ) : state === "done" ? (
                <Check data-tick aria-hidden className="size-3 text-magic-600" />
              ) : (
                <Minus data-tick aria-hidden className="size-3 text-ink-400" />
              )}
              <span aria-hidden>{name}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
