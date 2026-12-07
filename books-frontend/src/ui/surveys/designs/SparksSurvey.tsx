"use client";

/**
 * Design 3 — **the spark meter.**
 *
 * Why it gets answered: momentum and a visible finish. A meter with one cell per
 * question sits at the top; each answer ignites its cell with a little burst, and
 * "2 of 3 lit" is a sentence people want to complete. When a campaign pays for
 * answering, the reward sits locked beside the meter and unlocks on send — the
 * strongest version of this design. Without one, the lighting-up is its own small
 * reward.
 *
 * It's the one dark card in the product on purpose: on a bright confirmation
 * screen it reads as a different kind of thing from the receipt above it, not as
 * more small print.
 *
 * Motion: the glows drift; a newly answered question sends sparks to its cell;
 * the finish detonates from the button and the whole meter flares.
 */
import { useEffect, useRef } from "react";
import { Check, Sparkles } from "lucide-react";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { cn } from "../../lib/cn";
import { CloseButton, NeverAgainLink, RewardPill } from "../chrome";
import type { SurveyController } from "../controller";
import type { SurveyT } from "../copy";
import { AnswerControl, PrivacyNote } from "../parts";

const SPARK_COLORS = ["#ffcb4d", "#ff8266", "#c4b5fd", "#ffe08a", "#ffffff"];

export function SparksSurvey({ c, t }: { c: SurveyController; t: SurveyT }) {
  const root = useRef<HTMLElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  const lit = useRef(new Set<string>());
  const questions = c.survey.questions;
  const total = questions.length;
  const done = c.answeredCount;
  const finished = c.thanks !== null;

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap
        .timeline()
        .from(root.current, { y: 26, scale: 0.98, opacity: 0, duration: 0.7, ease: "expo.out" })
        .from("[data-cell]", { scaleX: 0, transformOrigin: "0% 50%", duration: 0.45, stagger: 0.07, ease: "power3.out" }, 0.2)
        .from("[data-q]", { y: 12, opacity: 0, duration: 0.45, stagger: 0.08, ease: "power2.out" }, 0.3);
      // The glows drift, slowly enough to read as light rather than motion.
      gsap.to("[data-orb='a']", { x: 40, y: 18, duration: 7, ease: "sine.inOut", yoyo: true, repeat: -1 });
      gsap.to("[data-orb='b']", { x: -30, y: -22, duration: 9, ease: "sine.inOut", yoyo: true, repeat: -1 });
      gsap.to("[data-spark-icon]", { rotate: 14, scale: 1.08, duration: 1.6, ease: "sine.inOut", yoyo: true, repeat: -1 });
    },
    { scope: root },
  );

  // Once there's something to send, a sheen runs across the button.
  useGSAP(
    () => {
      if (!c.canSend || prefersReducedMotion()) return;
      gsap.fromTo(
        "[data-sheen]",
        { xPercent: -150 },
        { xPercent: 450, duration: 1.4, ease: "power2.inOut", repeat: -1, repeatDelay: 1.2 },
      );
    },
    { scope: root, dependencies: [c.canSend], revertOnUpdate: true },
  );

  const { contextSafe } = useGSAP({ scope: root });

  /** Fling `count` sparks out of `from`, optionally toward `to`. */
  const burst = contextSafe((from: Element | null, count: number, opts: { to?: Element | null; spread?: number } = {}) => {
    if (!from || !layer.current || !root.current || prefersReducedMotion()) return;
    const box = root.current.getBoundingClientRect();
    const a = from.getBoundingClientRect();
    const ax = a.left + a.width / 2 - box.left;
    const ay = a.top + a.height / 2 - box.top;
    const target = opts.to?.getBoundingClientRect();
    const spread = opts.spread ?? 70;
    for (let i = 0; i < count; i++) {
      const dot = document.createElement("span");
      const size = 3 + Math.random() * 5;
      Object.assign(dot.style, {
        position: "absolute",
        left: `${ax}px`,
        top: `${ay}px`,
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: "999px",
        background: SPARK_COLORS[i % SPARK_COLORS.length],
        boxShadow: `0 0 ${size * 2}px ${SPARK_COLORS[i % SPARK_COLORS.length]}`,
        pointerEvents: "none",
      });
      layer.current.appendChild(dot);
      const angle = Math.random() * Math.PI * 2;
      const dist = spread * (0.4 + Math.random() * 0.6);
      const tx = target ? target.left + target.width / 2 - box.left - ax : Math.cos(angle) * dist;
      const ty = target ? target.top + target.height / 2 - box.top - ay : Math.sin(angle) * dist;
      gsap
        .timeline({ onComplete: () => dot.remove() })
        .to(dot, {
          keyframes: target
            ? [
                { x: Math.cos(angle) * 24, y: Math.sin(angle) * 24, duration: 0.25, ease: "power2.out" },
                { x: tx, y: ty, scale: 0.4, duration: 0.45 + Math.random() * 0.2, ease: "power2.in" },
              ]
            : [{ x: tx, y: ty + 20, duration: 0.7 + Math.random() * 0.4, ease: "power3.out" }],
        })
        .to(dot, { opacity: 0, duration: 0.25 }, "-=0.25");
    }
  });

  const ignite = contextSafe((questionId: string) => {
    const cell = root.current?.querySelector(`[data-cell="${questionId}"]`) ?? null;
    const q = root.current?.querySelector(`[data-q="${questionId}"] [data-badge]`) ?? null;
    burst(q, 10, { to: cell });
    if (cell && !prefersReducedMotion()) {
      gsap.fromTo(cell, { scaleY: 1.9 }, { scaleY: 1, duration: 0.6, ease: "elastic.out(1, 0.4)", delay: 0.55 });
    }
  });

  // Light a cell the moment its question gets an answer, whichever control did it.
  useEffect(() => {
    for (const q of questions) {
      const answered = c.isAnswered(q.id);
      if (answered && !lit.current.has(q.id)) {
        lit.current.add(q.id);
        ignite(q.id);
      } else if (!answered) {
        lit.current.delete(q.id);
      }
    }
  });

  const finish = contextSafe(async () => {
    burst(sendRef.current, 28, { spread: 160 });
    await c.send();
  });

  // The finale, once the thank-you is in.
  useGSAP(
    () => {
      if (!finished || prefersReducedMotion()) return;
      gsap
        .timeline()
        .to("[data-cell]", { boxShadow: "0 0 18px 2px rgba(255,203,77,0.8)", duration: 0.25, stagger: 0.05 })
        .to("[data-cell]", { boxShadow: "0 0 6px 0 rgba(255,203,77,0.4)", duration: 0.6 })
        .from("[data-thanks]", { y: 10, opacity: 0, scale: 0.96, duration: 0.5, ease: "back.out(2)" }, 0.1)
        .fromTo("[data-reward]", { scale: 0.8 }, { scale: 1, duration: 0.6, ease: "elastic.out(1, 0.45)" }, 0.3);
      const center = root.current?.querySelector("[data-thanks]") ?? null;
      burst(center, 34, { spread: 190 });
    },
    { scope: root, dependencies: [finished] },
  );

  return (
    <section
      ref={root}
      aria-label={c.survey.intro}
      className="relative isolate overflow-hidden rounded-[28px] bg-[linear-gradient(150deg,#1b1d4a_0%,#14163a_45%,#2a1858_100%)] p-5 text-white shadow-[0_24px_60px_-24px_rgba(76,29,149,0.65)] ring-1 ring-white/10 sm:p-6"
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div data-orb="a" className="absolute -top-16 -left-10 size-56 rounded-full bg-magic-500/35 blur-3xl" />
        <div data-orb="b" className="absolute -right-12 -bottom-20 size-64 rounded-full bg-brand-500/25 blur-3xl" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.07)_1px,transparent_0)] [background-size:18px_18px]" />
      </div>
      <div ref={layer} aria-hidden className="pointer-events-none absolute inset-0 z-20" />

      <div className="flex items-start gap-3">
        <span className="relative flex size-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-accent-300 to-brand-500 shadow-[0_0_24px_rgba(255,179,31,0.45)]">
          <Sparkles data-spark-icon className="size-5 text-ink-900" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-[17px] leading-snug font-medium sm:text-lg">{c.survey.intro}</p>
          {c.reward && (
            <div className="mt-2">
              <RewardPill reward={c.reward} unlocked={finished} t={t} tone="night" />
            </div>
          )}
        </div>
        {!finished && <CloseButton onClick={c.skip} label={t("noThanks")} tone="night" disabled={c.busy} />}
      </div>

      {/* The meter. */}
      <div className="mt-5">
        <div className="flex gap-1.5" aria-hidden>
          {questions.map((q) => {
            const on = finished || c.isAnswered(q.id);
            return (
              <span
                key={q.id}
                data-cell={q.id}
                className={cn(
                  "h-2 flex-1 rounded-full transition-[background-color,box-shadow] duration-500",
                  on
                    ? "bg-gradient-to-r from-accent-300 to-brand-400 shadow-[0_0_10px_rgba(255,179,31,0.55)]"
                    : "bg-white/10",
                )}
              />
            );
          })}
        </div>
        <p className="mt-1.5 text-[11.5px] font-medium text-white/55 tabular-nums" aria-live="polite">
          {finished || done === total ? t("sparksAllLit") : t("sparksLit", { n: done, total })}
        </p>
      </div>

      {finished ? (
        <div data-thanks role="status" className="mt-5 flex items-center gap-3 rounded-2xl bg-white/[0.07] p-4 ring-1 ring-white/10">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent-300 text-ink-900">
            <Check className="size-5" strokeWidth={3} />
          </span>
          <p className="font-display text-[17px] leading-snug">{c.thanks}</p>
        </div>
      ) : (
        <>
          <ol className="mt-5 space-y-5">
            {questions.map((q, i) => {
              const answered = c.isAnswered(q.id);
              return (
                <li key={q.id} data-q={q.id} className="flex gap-3">
                  <span
                    data-badge
                    aria-hidden
                    className={cn(
                      "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums transition-colors duration-300",
                      answered ? "bg-accent-300 text-ink-900" : "bg-white/10 text-white/60 ring-1 ring-white/15",
                    )}
                  >
                    {answered ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14.5px] leading-snug font-medium text-white">
                      {q.prompt}
                      {q.required && <span className="ml-1 text-accent-300">*</span>}
                    </p>
                    {q.hint && <p className="mt-0.5 text-xs text-white/50">{q.hint}</p>}
                    <div className="mt-2.5">
                      <AnswerControl question={q} answer={c.answerFor(q.id)} onChange={c.setAnswer} tone="night" t={t} />
                    </div>
                    {c.errors[q.id] && answered && <p className="mt-1.5 text-xs text-danger-300">{c.errors[q.id]}</p>}
                  </div>
                </li>
              );
            })}
          </ol>

          <button
            ref={sendRef}
            type="button"
            disabled={c.busy || !c.canSend}
            onClick={() => void finish()}
            className={cn(
              "group relative mt-6 flex w-full items-center justify-center gap-2 overflow-hidden rounded-2xl py-3 text-sm font-semibold transition outline-none focus-visible:ring-2 focus-visible:ring-accent-300",
              c.canSend
                ? "bg-gradient-to-r from-accent-300 via-accent-400 to-brand-400 text-ink-900 shadow-[0_10px_30px_-10px_rgba(255,179,31,0.7)] hover:brightness-105 active:scale-[0.99]"
                : "cursor-not-allowed bg-white/10 text-white/40",
            )}
          >
            {c.canSend && (
              <span
                aria-hidden
                data-sheen
                className="absolute inset-y-0 left-0 w-1/3 skew-x-[-20deg] bg-white/40 blur-md"
              />
            )}
            <Sparkles className="relative size-4" />
            <span className="relative">{c.busy ? "…" : t("send")}</span>
          </button>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <PrivacyNote t={t} tone="night" />
            <NeverAgainLink c={c} t={t} tone="night" />
          </div>
        </>
      )}
    </section>
  );
}
