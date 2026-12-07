"use client";

/**
 * Design 1 — **the card deck.** One question at a time.
 *
 * Why it gets answered: a form shows its whole length up front, and the length is
 * what people decide to skip on. A deck shows one card and the thinning edge of
 * the rest, so the first tap costs nothing and every tap after it is visibly
 * "nearly done". Picking an answer on a pick-one card flies it away and the next
 * one rises — three taps, not a form.
 *
 * Motion: the card leaves with a flick in the direction of travel and the next one
 * settles up out of the stack; the ghost cards behind re-stack as it thins. The
 * finish turns the last card over to a drawn check.
 */
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Send } from "lucide-react";
import { estimateSeconds } from "../../../core/config/surveys";
import { Button } from "../../components/Button";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { cn } from "../../lib/cn";
import { CloseButton, DrawnCheck, NeverAgainLink, RewardPill } from "../chrome";
import type { SurveyController } from "../controller";
import type { SurveyT } from "../copy";
import { AnswerControl, PrivacyNote, pop } from "../parts";

const ADVANCE_MS = 420;

export function DeckSurvey({ c, t }: { c: SurveyController; t: SurveyT }) {
  const root = useRef<HTMLElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  const [index, setIndex] = useState(0);
  const direction = useRef<1 | -1>(1);
  const advanceTimer = useRef<number | null>(null);
  const questions = c.survey.questions;
  const total = questions.length;
  const question = questions[Math.min(index, total - 1)];
  const last = index >= total - 1;
  const remaining = Math.max(0, total - index - 1);
  // Tap-to-advance cards are quicker than the generic estimate, which assumes a
  // form read top to bottom.
  const seconds = Math.max(5, Math.round(estimateSeconds(c.survey) * 0.6));

  useEffect(() => () => {
    if (advanceTimer.current) window.clearTimeout(advanceTimer.current);
  }, []);

  // Entrance: the deck deals itself onto the page.
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap
        .timeline()
        .from(root.current, { y: 24, opacity: 0, duration: 0.6, ease: "expo.out" })
        .from("[data-ghost]", { y: 0, scale: 1, duration: 0.6, ease: "back.out(1.6)", stagger: 0.06 }, 0.15)
        .from("[data-deck-head] > *", { y: 8, opacity: 0, duration: 0.4, stagger: 0.05, ease: "power2.out" }, 0.1);
    },
    { scope: root },
  );

  // Each new card rises out of the stack.
  useGSAP(
    () => {
      if (prefersReducedMotion() || !card.current) return;
      gsap.fromTo(
        card.current,
        { y: 14 * direction.current, scale: 0.965, rotate: 0, opacity: 0 },
        { y: 0, scale: 1, opacity: 1, duration: 0.5, ease: "expo.out" },
      );
      gsap.from(card.current.querySelectorAll("[data-chip], [data-card-body] > *"), {
        y: 8,
        opacity: 0,
        duration: 0.35,
        stagger: 0.025,
        ease: "power2.out",
        delay: 0.08,
      });
    },
    { scope: root, dependencies: [index] },
  );

  const { contextSafe } = useGSAP({ scope: root });

  const go = contextSafe((next: number) => {
    if (advanceTimer.current) window.clearTimeout(advanceTimer.current);
    if (next < 0 || next >= total || next === index) return;
    direction.current = next > index ? 1 : -1;
    if (prefersReducedMotion() || !card.current) {
      setIndex(next);
      return;
    }
    gsap.to(card.current, {
      x: direction.current * -56,
      y: -10,
      rotate: direction.current * -5,
      opacity: 0,
      duration: 0.26,
      ease: "power2.in",
      onComplete: () => {
        gsap.set(card.current, { x: 0, rotate: 0 });
        setIndex(next);
      },
    });
  });

  const picked = () => {
    if (last) {
      // Nothing to fly to: draw the eye to Send instead of sending for them — the
      // last tap might have been a slip, and "Send" is theirs to press.
      window.setTimeout(() => pop(sendRef.current, 1.6), 120);
      return;
    }
    if (question.kind !== "single" && question.kind !== "scale") return;
    // Picking a chip is an answer; only someone mid-way through typing "something
    // else" is still busy with this card.
    if (c.answerFor(question.id).text.trim()) return;
    advanceTimer.current = window.setTimeout(() => go(index + 1), ADVANCE_MS);
  };

  const finish = contextSafe(async () => {
    if (!prefersReducedMotion() && card.current) {
      await gsap.to(card.current, { rotateX: 90, opacity: 0.4, duration: 0.25, ease: "power2.in" });
    }
    await c.send();
  });

  if (c.thanks) return <DeckThanks c={c} t={t} />;

  return (
    <section
      ref={root}
      aria-label={c.survey.intro}
      className="relative rounded-[28px] bg-gradient-to-b from-paper-100 to-paper-50 p-4 ring-1 ring-paper-400/80 sm:p-5"
    >
      <div data-deck-head className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-ink-900 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-white uppercase">
              <span className="size-1.5 animate-pulse rounded-full bg-brand-400" />
              {t("kicker")}
            </span>
            {/* Only when it's an encouragement. "About 40 seconds" is a reason to skip. */}
            {seconds <= 30 && (
              <span className="text-[11.5px] text-ink-400 tabular-nums">
                {t("seconds", { s: seconds })}
              </span>
            )}
          </div>
          <p className="mt-2.5 font-display text-[17px] leading-snug font-medium text-ink-900 sm:text-lg">
            {c.survey.intro}
          </p>
          {c.reward && (
            <div className="mt-2">
              <RewardPill reward={c.reward} unlocked={false} t={t} />
            </div>
          )}
        </div>
        <CloseButton onClick={c.skip} label={t("noThanks")} disabled={c.busy} />
      </div>

      {/* Progress: one segment per card, filled as they're answered. */}
      <div className="mt-4 flex gap-1" aria-hidden>
        {questions.map((q, i) => (
          <span key={q.id} className="relative h-1 flex-1 overflow-hidden rounded-full bg-ink-900/8">
            <span
              className={cn(
                "absolute inset-y-0 left-0 rounded-full transition-[width,background-color] duration-500 ease-out",
                c.isAnswered(q.id) ? "w-full bg-brand-500" : i === index ? "w-1/3 bg-brand-300" : "w-0",
              )}
            />
          </span>
        ))}
      </div>

      {/* The deck. Ghost cards peek out underneath, one per card still to come. */}
      <div className="relative mt-4" style={{ perspective: "1200px", paddingBottom: Math.min(remaining, 2) * 9 }}>
        {[...Array(Math.min(remaining, 2))].map((_, i) => (
          <div
            key={`ghost-${i}`}
            data-ghost
            aria-hidden
            className="absolute inset-x-0 top-0 rounded-[22px] bg-white shadow-[0_6px_16px_-10px_rgba(20,22,58,0.25)] ring-1 ring-ink-900/[0.07]"
            style={{
              bottom: Math.min(remaining, 2) * 9,
              transform: `translateY(${(i + 1) * 9}px) scale(${1 - (i + 1) * 0.045})`,
              transformOrigin: "50% 100%",
              zIndex: 1 - i,
              opacity: 1 - (i + 1) * 0.22,
            }}
          />
        ))}
        <div
          ref={card}
          key={question.id}
          className="relative z-10 rounded-[22px] bg-white p-4 shadow-[0_1px_2px_rgba(20,22,58,0.05),0_14px_32px_-14px_rgba(224,79,46,0.28)] ring-1 ring-ink-900/[0.06] sm:p-5"
          style={{ transformOrigin: "50% 100%" }}
        >
          <div data-card-body>
            <p className="text-[11px] font-semibold tracking-wider text-brand-600 uppercase tabular-nums">
              {t("progress", { n: index + 1, total })}
            </p>
            <h3 className="mt-1.5 font-display text-[19px] leading-snug font-medium text-ink-900">
              {question.prompt}
              {question.required && <span className="ml-1 text-brand-500">*</span>}
            </h3>
            {question.hint && <p className="mt-1 text-[12.5px] leading-snug text-ink-400">{question.hint}</p>}
          </div>
          <div className="mt-4">
            <AnswerControl
              question={question}
              answer={c.answerFor(question.id)}
              onChange={c.setAnswer}
              onPicked={picked}
              t={t}
              size="lg"
            />
          </div>
          {c.errors[question.id] && c.isAnswered(question.id) && (
            <p className="mt-2 text-xs text-danger-600">{c.errors[question.id]}</p>
          )}
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2">
        {index > 0 ? (
          <Button variant="ghost" size="sm" onClick={() => go(index - 1)} disabled={c.busy}>
            <ArrowLeft className="size-4" /> {t("back")}
          </Button>
        ) : (
          <NeverAgainLink c={c} t={t} />
        )}
        <span className="flex-1" />
        {!last ? (
          <Button
            variant={c.isAnswered(question.id) ? "primary" : "ghost"}
            size="sm"
            onClick={() => go(index + 1)}
          >
            {c.isAnswered(question.id) ? t("next") : t("skip")} <ArrowRight className="size-4" />
          </Button>
        ) : (
          <Button
            ref={sendRef}
            size="sm"
            loading={c.busy}
            disabled={c.busy || !c.canSend}
            onClick={() => void finish()}
          >
            {t("send")} <Send className="size-3.5" />
          </Button>
        )}
      </div>
      <div className="mt-3 border-t border-ink-900/5 pt-2.5">
        <PrivacyNote t={t} />
      </div>
    </section>
  );
}

function DeckThanks({ c, t }: { c: SurveyController; t: SurveyT }) {
  const root = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap
        .timeline()
        .from(root.current, { rotateX: -90, opacity: 0, duration: 0.55, ease: "back.out(1.4)", transformOrigin: "50% 0%" })
        .from("[data-thanks-line]", { y: 8, opacity: 0, duration: 0.4, stagger: 0.08, ease: "power2.out" }, 0.3);
    },
    { scope: root },
  );
  return (
    <div style={{ perspective: "1200px" }}>
      <div
        ref={root}
        role="status"
        className="flex items-center gap-4 rounded-[28px] bg-gradient-to-br from-success-50 to-paper-50 p-5 ring-1 ring-success-200"
      >
        <DrawnCheck className="size-11 shrink-0 text-success-600" />
        <div className="min-w-0">
          <p data-thanks-line className="font-display text-lg leading-snug font-medium text-ink-900">
            {c.thanks}
          </p>
          {c.reward && (
            <div data-thanks-line className="mt-1.5">
              <RewardPill reward={c.reward} unlocked t={t} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
