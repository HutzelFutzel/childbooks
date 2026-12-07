"use client";

/**
 * Design 2 — **fill in the story.**
 *
 * Why it gets answered: it doesn't look like a survey. Every pick-one question
 * becomes a blank in a short paragraph — "This book is for ___. The occasion is
 * ___." — and answering writes the word into the line in handwriting. The
 * customer just made a picture book; finishing a sentence about it is a
 * continuation of that, not a chore bolted onto it. A half-finished sentence also
 * pulls at people in a way an unanswered form field never does.
 *
 * Questions that can't be a blank (ratings, free text, pick-several) follow as a
 * P.S. underneath, in the ordinary controls.
 *
 * Motion: the active blank breathes; a picked word is written in left to right
 * with its underline drawn after it; the word tray slides to the next blank. The
 * finish stamps "The end" across the corner.
 */
// The handwriting and the storybook serif aren't in the app shell's font set.
import "@fontsource/caveat/600.css";
import "@fontsource/fraunces/500.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { PenLine, Send } from "lucide-react";
import type { SurveyQuestion } from "../../../core/config/surveys";
import { Button } from "../../components/Button";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { cn } from "../../lib/cn";
import { CloseButton, DrawnCheck, NeverAgainLink, RewardPill } from "../chrome";
import type { SurveyController } from "../controller";
import type { SurveyT } from "../copy";
import { AnswerControl, OtherInput, PrivacyNote, inlineLabel, pop } from "../parts";

/** A question that reads as a blank in the story: one pick, from a list. */
function isBlank(q: SurveyQuestion): boolean {
  return q.kind === "single" && q.options.length > 0;
}

/** "Who is this book for?" with no lead set reads as itself, then the blank. */
function leadFor(q: SurveyQuestion): string {
  return (q.storyLead || q.prompt).trim();
}

export function StorySurvey({ c, t }: { c: SurveyController; t: SurveyT }) {
  const root = useRef<HTMLElement>(null);
  const tray = useRef<HTMLDivElement>(null);
  const blanks = useMemo(() => c.survey.questions.filter(isBlank), [c.survey.questions]);
  const extras = useMemo(() => c.survey.questions.filter((q) => !isBlank(q)), [c.survey.questions]);
  const firstOpen = blanks.find((q) => !c.isAnswered(q.id))?.id ?? null;
  const [active, setActive] = useState<string | null>(firstOpen);
  const [typing, setTyping] = useState(false);
  const written = useRef(new Set<string>());
  const allBlanksFilled = blanks.every((q) => c.isAnswered(q.id));

  // Entrance: paper settles, then the sentence writes itself in, lead by lead.
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap
        .timeline()
        .from(root.current, { y: 22, rotate: -0.6, opacity: 0, duration: 0.7, ease: "expo.out" })
        .from("[data-story-head] > *", { y: 6, opacity: 0, duration: 0.4, stagger: 0.06, ease: "power2.out" }, 0.1)
        .from("[data-lead]", { opacity: 0, y: 6, duration: 0.45, stagger: 0.12, ease: "power2.out" }, 0.25)
        .from("[data-blank]", { scaleX: 0, transformOrigin: "0% 50%", duration: 0.4, stagger: 0.12, ease: "power3.out" }, 0.4);
    },
    { scope: root },
  );

  // The tray changes to the next blank's words.
  useGSAP(
    () => {
      if (prefersReducedMotion() || !tray.current) return;
      gsap.from(tray.current.querySelectorAll("[data-chip], [data-tray-label]"), {
        y: 10,
        opacity: 0,
        duration: 0.35,
        stagger: 0.03,
        ease: "back.out(2)",
      });
    },
    { scope: root, dependencies: [active, allBlanksFilled] },
  );

  // The active blank breathes, so the eye knows where the pen is.
  useGSAP(
    () => {
      if (prefersReducedMotion() || !active) return;
      gsap.to(`[data-blank-line="${active}"]`, {
        opacity: 0.35,
        duration: 0.8,
        ease: "sine.inOut",
        yoyo: true,
        repeat: -1,
      });
    },
    { scope: root, dependencies: [active], revertOnUpdate: true },
  );

  const { contextSafe } = useGSAP({ scope: root });

  /** Write a just-picked word in, left to right, then draw its underline. */
  const ink = contextSafe((questionId: string) => {
    if (prefersReducedMotion()) return;
    const word = root.current?.querySelector(`[data-word="${questionId}"]`);
    const line = root.current?.querySelector(`[data-blank-line="${questionId}"]`);
    if (!word || !line) return;
    gsap.killTweensOf(line);
    gsap
      .timeline()
      .fromTo(
        word,
        { clipPath: "inset(0 100% 0 0)", y: 2 },
        // The script's last stroke overhangs its box, so the mask comes off once
        // the word is written rather than clipping it for good.
        { clipPath: "inset(0 -12% 0 0)", y: 0, duration: 0.55, ease: "power2.out", clearProps: "clipPath" },
      )
      .fromTo(line, { scaleX: 0, opacity: 1 }, { scaleX: 1, opacity: 1, duration: 0.35, ease: "power2.out", transformOrigin: "0% 50%" }, "-=0.25");
  });

  // Ink a word the first time it appears, whichever path filled it.
  useEffect(() => {
    for (const q of blanks) {
      if (c.isAnswered(q.id) && !written.current.has(q.id)) {
        written.current.add(q.id);
        ink(q.id);
      } else if (!c.isAnswered(q.id)) {
        written.current.delete(q.id);
      }
    }
  });

  const moveOn = (from: string) => {
    setTyping(false);
    const next = blanks.find((q) => q.id !== from && !c.isAnswered(q.id));
    window.setTimeout(() => setActive(next?.id ?? null), 320);
  };

  const activeQ = blanks.find((q) => q.id === active) ?? null;

  if (c.thanks) return <StoryThanks c={c} t={t} blanks={blanks} />;

  return (
    <section
      ref={root}
      aria-label={c.survey.intro}
      className="relative overflow-hidden rounded-[28px] bg-paper-50 p-5 ring-1 ring-paper-400 sm:p-6"
      style={{
        backgroundImage:
          "repeating-linear-gradient(to bottom, transparent 0 39px, color-mix(in srgb, var(--color-info-300) 22%, transparent) 39px 40px)",
        backgroundPosition: "0 22px",
      }}
    >
      {/* Margin rule, like an exercise book. */}
      <span aria-hidden className="absolute inset-y-0 left-3 w-px bg-brand-200 sm:left-4" />

      <div data-story-head className="relative flex items-start gap-3 pl-2">
        <div className="min-w-0 flex-1">
          <p className="inline-flex items-center gap-1.5 font-hand text-[22px] leading-none text-brand-600">
            <PenLine className="size-4" /> {t("storyKicker")}
          </p>
          <p className="mt-1.5 text-[13px] leading-snug text-ink-500">{c.survey.intro}</p>
          {c.reward && (
            <div className="mt-2">
              <RewardPill reward={c.reward} unlocked={false} t={t} />
            </div>
          )}
        </div>
        <CloseButton onClick={c.skip} label={t("noThanks")} disabled={c.busy} />
      </div>

      {blanks.length > 0 && (
        <p className="relative mt-5 pl-2 font-editorial text-[clamp(1.15rem,1rem+0.8vw,1.45rem)] leading-[40px] text-ink-800">
          {blanks.map((q, i) => {
            const answer = c.answerFor(q.id);
            const option = q.options.find((o) => o.id === answer.optionIds[0]);
            const word = option ? inlineLabel(option.label) : answer.text.trim();
            const isActive = q.id === active;
            return (
              <span key={q.id}>
                {i > 0 && " "}
                <span data-lead>{leadFor(q)}</span>{" "}
                <button
                  type="button"
                  data-blank
                  onClick={(e) => {
                    pop(e.currentTarget, 0.6);
                    setTyping(false);
                    setActive(q.id);
                  }}
                  aria-label={`${q.prompt}${word ? ` — ${word}` : ""}`}
                  aria-pressed={isActive}
                  className={cn(
                    "relative inline-block min-w-[5.5ch] rounded-md px-1 text-left align-baseline outline-none focus-visible:ring-2 focus-visible:ring-brand-300",
                    isActive && !word && "bg-brand-50/70",
                  )}
                >
                  {word ? (
                    <span data-word={q.id} className="inline-block pr-1 font-hand text-[1.45em] leading-none font-semibold text-brand-700">
                      {word}
                    </span>
                  ) : (
                    <span className="inline-block w-[5.5ch]">&nbsp;</span>
                  )}
                  <span
                    data-blank-line={q.id}
                    aria-hidden
                    className={cn(
                      "absolute inset-x-1 -bottom-0.5 h-[2px] rounded-full",
                      word ? "bg-brand-300" : isActive ? "bg-brand-500" : "bg-ink-300",
                    )}
                  />
                </button>
                .
              </span>
            );
          })}
        </p>
      )}

      {/* The word tray for whichever blank has the pen. */}
      <div ref={tray} className="relative mt-4 pl-2">
        {activeQ && (
          <div key={activeQ.id}>
            <p data-tray-label className="mb-2 text-[11.5px] font-semibold tracking-wide text-ink-400 uppercase">
              {activeQ.prompt}
            </p>
            <div className="flex flex-wrap gap-2">
              {activeQ.options.map((o) => {
                const chosen = c.answerFor(activeQ.id).optionIds[0] === o.id;
                return (
                  <button
                    key={o.id}
                    type="button"
                    data-chip
                    onClick={(e) => {
                      pop(e.currentTarget);
                      c.setAnswer({ ...c.answerFor(activeQ.id), optionIds: [o.id], text: "" });
                      moveOn(activeQ.id);
                    }}
                    className={cn(
                      "rounded-full px-3.5 py-2 text-[13px] font-medium ring-1 ring-inset transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand-400",
                      chosen
                        ? "bg-brand-600 text-white ring-brand-600"
                        : "bg-white text-ink-700 shadow-[0_1px_0_rgba(20,22,58,0.05)] ring-ink-200 hover:-translate-y-px hover:ring-brand-300",
                    )}
                  >
                    {o.label}
                  </button>
                );
              })}
              {activeQ.allowOther && !typing && (
                <button
                  type="button"
                  data-chip
                  onClick={() => setTyping(true)}
                  className="rounded-full border border-dashed border-ink-300 bg-white/60 px-3.5 py-2 text-[13px] font-medium text-ink-500 transition hover:border-brand-300 hover:text-ink-800"
                >
                  {t("somethingElse")}
                </button>
              )}
            </div>
            {typing && (
              <div className="flex items-center gap-2">
                <OtherInput
                  autoFocus
                  placeholder={t("somethingElse")}
                  value={c.answerFor(activeQ.id).text}
                  onChange={(text) => c.setAnswer({ ...c.answerFor(activeQ.id), optionIds: [], text })}
                  onEnter={() => moveOn(activeQ.id)}
                />
                <Button size="sm" variant="secondary" className="mt-2.5" onClick={() => moveOn(activeQ.id)}>
                  {t("done")}
                </Button>
              </div>
            )}
          </div>
        )}
        {!activeQ && blanks.length > 0 && !allBlanksFilled && (
          <p data-tray-label className="text-[12px] text-ink-400">{t("storyHint")}</p>
        )}
      </div>

      {extras.length > 0 && (allBlanksFilled || blanks.length === 0) && (
        <div className="relative mt-5 space-y-5 pl-2">
          {blanks.length > 0 && <p className="font-hand text-2xl leading-none text-ink-500">{t("storyPs")}</p>}
          {extras.map((q) => (
            <div key={q.id}>
              <p className="text-[14px] font-medium text-ink-800">
                {q.prompt}
                {q.required && <span className="ml-1 text-brand-500">*</span>}
              </p>
              {q.hint && <p className="mt-0.5 text-xs text-ink-400">{q.hint}</p>}
              <div className="mt-2">
                <AnswerControl question={q} answer={c.answerFor(q.id)} onChange={c.setAnswer} t={t} />
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="relative mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 pl-2">
        <div className="min-w-0 flex-1">
          <PrivacyNote t={t} />
          <div className="mt-0.5">
            <NeverAgainLink c={c} t={t} />
          </div>
        </div>
        <Button
          size="sm"
          loading={c.busy}
          disabled={c.busy || !c.canSend}
          onClick={() => void c.send()}
          className={cn(allBlanksFilled && c.canSend && "shadow-lifted")}
        >
          {t("send")} <Send className="size-3.5" />
        </Button>
      </div>
    </section>
  );
}

function StoryThanks({ c, t, blanks }: { c: SurveyController; t: SurveyT; blanks: SurveyQuestion[] }) {
  const root = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap
        .timeline()
        .from(root.current, { scale: 0.97, opacity: 0, duration: 0.45, ease: "power3.out" })
        .from("[data-end]", { scale: 2.4, rotate: -24, opacity: 0, duration: 0.5, ease: "back.out(2.2)" }, 0.15)
        .from("[data-recap] [data-word]", { color: "var(--color-ink-800)", duration: 0.5, stagger: 0.12 }, 0.4)
        .from("[data-thanks-line]", { y: 8, opacity: 0, duration: 0.4, ease: "power2.out" }, 0.45);
    },
    { scope: root },
  );
  const words = blanks
    .map((q) => {
      const a = c.answerFor(q.id);
      const o = q.options.find((x) => x.id === a.optionIds[0]);
      return o ? inlineLabel(o.label) : a.text.trim();
    })
    .filter(Boolean);
  return (
    <div
      ref={root}
      role="status"
      className="relative overflow-hidden rounded-[28px] bg-paper-50 p-5 ring-1 ring-paper-400 sm:p-6"
    >
      <span
        data-end
        aria-hidden
        className="absolute top-3 right-4 rotate-[-8deg] rounded-lg border-2 border-brand-500/70 px-2.5 py-0.5 font-hand text-2xl text-brand-600"
      >
        {t("storyEnd")}
      </span>
      <div className="flex items-center gap-3 pr-24">
        <DrawnCheck className="size-10 shrink-0 text-success-600" />
        <p data-thanks-line className="font-display text-lg leading-snug font-medium text-ink-900">
          {c.thanks}
        </p>
      </div>
      {words.length > 0 && (
        <p data-recap className="mt-3 font-editorial text-[15px] text-ink-500">
          {words.map((w, i) => (
            <span key={i}>
              {i > 0 && " · "}
              <span data-word className="font-hand text-xl text-brand-700">
                {w}
              </span>
            </span>
          ))}
        </p>
      )}
      {c.reward && (
        <div data-thanks-line className="mt-3">
          <RewardPill reward={c.reward} unlocked t={t} />
        </div>
      )}
    </div>
  );
}
