"use client";

/**
 * Answer controls shared by every survey design: chips, a rating row, a text box.
 *
 * Chips rather than radios or a select: a select hides the options behind a tap,
 * which on a card people are one gesture from closing is a tap too many, and
 * native radios are small targets on touch. Six visible chips get answered.
 *
 * Two tones, because the spark design sits on a dark card and everything else on
 * paper. Each tap gets a small spring so the card feels like it noticed.
 */
import { useRef } from "react";
import { Check } from "lucide-react";
import type { SurveyAnswer, SurveyQuestion } from "../../core/config/surveys";
import { gsap, prefersReducedMotion } from "../lib/gsap";
import { cn } from "../lib/cn";
import type { SurveyT } from "./copy";

export type Tone = "paper" | "night";

/** A short spring on the element that was just tapped. */
export function pop(el: Element | null, strength = 1): void {
  if (!el || prefersReducedMotion()) return;
  gsap.fromTo(
    el,
    { scale: 1 - 0.08 * strength },
    { scale: 1, duration: 0.45, ease: "elastic.out(1.1, 0.45)", overwrite: "auto" },
  );
}

/**
 * Turn an option label into the middle of a sentence: "My grandchild" → "my
 * grandchild". Leaves "I …" and anything that looks like a name or an acronym
 * alone ("NYC", "iPad").
 */
export function inlineLabel(label: string): string {
  const t = label.trim();
  if (t.length < 2) return t;
  if (/^I\b/.test(t)) return t;
  if (t[1] === t[1].toUpperCase() && /[A-Z]/.test(t[1])) return t;
  return t[0].toLowerCase() + t.slice(1);
}

export function ChoiceChips({
  question,
  answer,
  onChange,
  onPicked,
  tone = "paper",
  t,
  size = "md",
}: {
  question: SurveyQuestion;
  answer: SurveyAnswer;
  onChange: (answer: SurveyAnswer) => void;
  /** Fired after a single-choice pick (not on clearing it) — designs auto-advance on it. */
  onPicked?: (optionId: string) => void;
  tone?: Tone;
  t: SurveyT;
  size?: "md" | "lg";
}) {
  const multi = question.kind === "multi";
  const chosen = new Set(answer.optionIds);
  const capped = multi && question.maxSelections > 0 && answer.optionIds.length >= question.maxSelections;

  const toggle = (optionId: string, el: HTMLElement) => {
    pop(el);
    if (!multi) {
      // Tapping the chosen option again clears it: an answer you can't take back is
      // how people end up leaving one they didn't mean.
      const clearing = chosen.has(optionId);
      onChange({ ...answer, optionIds: clearing ? [] : [optionId] });
      if (!clearing) onPicked?.(optionId);
      return;
    }
    if (chosen.has(optionId)) {
      onChange({ ...answer, optionIds: answer.optionIds.filter((id) => id !== optionId) });
      return;
    }
    if (capped) return;
    onChange({ ...answer, optionIds: [...answer.optionIds, optionId] });
  };

  return (
    <div>
      {multi && (
        <p className={cn("mb-2 text-xs", tone === "night" ? "text-white/55" : "text-ink-400")}>
          {question.maxSelections > 0 ? t("pickUpTo", { n: question.maxSelections }) : t("pickSeveral")}
        </p>
      )}
      <div role={multi ? "group" : "radiogroup"} aria-label={question.prompt} className="flex flex-wrap gap-2">
        {question.options.map((option) => {
          const active = chosen.has(option.id);
          return (
            <button
              key={option.id}
              type="button"
              role={multi ? "checkbox" : "radio"}
              aria-checked={active}
              data-chip
              onClick={(e) => toggle(option.id, e.currentTarget)}
              className={cn(
                "group/chip relative inline-flex items-center gap-1.5 rounded-full text-sm font-medium ring-1 ring-inset transition-colors duration-200 outline-none focus-visible:ring-2 pointer-coarse:min-h-11",
                size === "lg" ? "px-4 py-2.5" : "px-3.5 py-2",
                tone === "paper"
                  ? active
                    ? "bg-ink-900 text-white ring-ink-900 focus-visible:ring-brand-400"
                    : "bg-white text-ink-700 ring-ink-200 hover:bg-paper-100 hover:ring-ink-300 focus-visible:ring-brand-400"
                  : active
                    ? "bg-white text-ink-900 ring-white focus-visible:ring-accent-300"
                    : "bg-white/[0.06] text-white/85 ring-white/15 hover:bg-white/[0.12] hover:ring-white/30 focus-visible:ring-accent-300",
                !active && capped && "opacity-40",
              )}
            >
              {multi && (
                <span
                  aria-hidden
                  className={cn(
                    "flex size-4 items-center justify-center rounded-[5px] ring-1 ring-inset transition",
                    active
                      ? tone === "paper"
                        ? "bg-brand-500 ring-brand-500"
                        : "bg-accent-400 ring-accent-400"
                      : "ring-current/30",
                  )}
                >
                  {active && <Check className="size-3 text-white" strokeWidth={3} />}
                </span>
              )}
              {option.label}
            </button>
          );
        })}
      </div>
      {question.allowOther && (
        <OtherInput
          tone={tone}
          placeholder={t("somethingElse")}
          value={answer.text}
          onChange={(text) => onChange({ ...answer, text })}
        />
      )}
    </div>
  );
}

export function OtherInput({
  value,
  onChange,
  placeholder,
  tone = "paper",
  autoFocus,
  onEnter,
}: {
  value: string;
  onChange: (text: string) => void;
  placeholder: string;
  tone?: Tone;
  autoFocus?: boolean;
  onEnter?: () => void;
}) {
  return (
    <input
      autoFocus={autoFocus}
      className={cn(
        "mt-2.5 w-full rounded-xl px-3.5 py-2.5 text-sm transition outline-none pointer-coarse:text-base",
        tone === "paper"
          ? "border border-ink-200 bg-white text-ink-800 placeholder:text-ink-400 focus:border-brand-400 focus:ring-4 focus:ring-brand-100"
          : "border border-white/15 bg-white/[0.06] text-white placeholder:text-white/60 focus:border-accent-300/60 focus:ring-4 focus:ring-accent-300/15",
      )}
      placeholder={placeholder}
      maxLength={200}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && onEnter) {
          e.preventDefault();
          onEnter();
        }
      }}
    />
  );
}

/**
 * A rating as a row of tiles that fill up to the one you're on, so the scale
 * reads as "how much" before the numbers are read at all.
 */
export function ScaleRow({
  question,
  answer,
  onChange,
  onPicked,
  tone = "paper",
}: {
  question: SurveyQuestion;
  answer: SurveyAnswer;
  onChange: (answer: SurveyAnswer) => void;
  onPicked?: (value: number) => void;
  tone?: Tone;
}) {
  const values = Array.from({ length: question.scaleMax }, (_, i) => i + 1);
  const row = useRef<HTMLDivElement>(null);
  return (
    <div>
      <div
        ref={row}
        role="radiogroup"
        aria-label={question.prompt}
        className="grid gap-1"
        style={{ gridTemplateColumns: `repeat(${values.length}, minmax(0, 1fr))` }}
      >
        {values.map((value) => {
          const active = answer.value === value;
          const filled = answer.value > 0 && value <= answer.value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={(e) => {
                pop(e.currentTarget, 1.5);
                const next = answer.value === value ? 0 : value;
                onChange({ ...answer, value: next });
                if (next) onPicked?.(next);
              }}
              className={cn(
                "h-10 min-w-0 rounded-xl text-sm pointer-coarse:h-11 font-semibold tabular-nums ring-1 ring-inset transition-colors duration-200 outline-none focus-visible:ring-2",
                tone === "paper"
                  ? filled
                    ? active
                      ? "bg-brand-500 text-white ring-brand-500"
                      : "bg-brand-100 text-brand-700 ring-brand-200"
                    : "bg-white text-ink-500 ring-ink-200 hover:bg-paper-100"
                  : filled
                    ? active
                      ? "bg-accent-400 text-ink-900 ring-accent-400"
                      : "bg-accent-300/25 text-accent-100 ring-accent-300/30"
                    : "bg-white/[0.06] text-white/70 ring-white/15 hover:bg-white/[0.12]",
              )}
            >
              {value}
            </button>
          );
        })}
      </div>
      {(question.scaleLowLabel || question.scaleHighLabel) && (
        <div
          className={cn(
            "mt-1.5 flex justify-between gap-4 text-xs",
            tone === "paper" ? "text-ink-400" : "text-white/50",
          )}
        >
          <span>{question.scaleLowLabel}</span>
          <span className="text-right">{question.scaleHighLabel}</span>
        </div>
      )}
    </div>
  );
}

export function TextAnswer({
  question,
  answer,
  onChange,
  tone = "paper",
}: {
  question: SurveyQuestion;
  answer: SurveyAnswer;
  onChange: (answer: SurveyAnswer) => void;
  tone?: Tone;
}) {
  return (
    <div className="relative">
      <textarea
        rows={3}
        aria-label={question.prompt}
        maxLength={question.maxLength}
        placeholder={question.placeholder}
        value={answer.text}
        onChange={(e) => onChange({ ...answer, text: e.target.value })}
        className={cn(
          "w-full resize-none rounded-xl px-3.5 py-3 text-sm leading-relaxed transition outline-none pointer-coarse:text-base",
          tone === "paper"
            ? "border border-ink-200 bg-white text-ink-800 placeholder:text-ink-400 focus:border-brand-400 focus:ring-4 focus:ring-brand-100"
            : "border border-white/15 bg-white/[0.06] text-white placeholder:text-white/60 focus:border-accent-300/60 focus:ring-4 focus:ring-accent-300/15",
        )}
      />
      {answer.text.length > question.maxLength * 0.8 && (
        <span
          className={cn(
            "absolute right-3 bottom-2.5 text-xs tabular-nums",
            tone === "paper" ? "text-ink-300" : "text-white/40",
          )}
        >
          {question.maxLength - answer.text.length}
        </span>
      )}
    </div>
  );
}

/** Whichever control fits the question. */
export function AnswerControl(props: {
  question: SurveyQuestion;
  answer: SurveyAnswer;
  onChange: (answer: SurveyAnswer) => void;
  onPicked?: () => void;
  tone?: Tone;
  t: SurveyT;
  size?: "md" | "lg";
}) {
  const { question } = props;
  if (question.kind === "single" || question.kind === "multi") {
    return <ChoiceChips {...props} onPicked={props.onPicked ? () => props.onPicked?.() : undefined} />;
  }
  if (question.kind === "scale") {
    return <ScaleRow {...props} onPicked={props.onPicked ? () => props.onPicked?.() : undefined} />;
  }
  return <TextAnswer {...props} />;
}

/** "Optional, and it stays between us" — and the reward, when there is one. */
export function PrivacyNote({ t, tone = "paper" }: { t: SurveyT; tone?: Tone }) {
  return (
    <p className={cn("text-xs leading-snug", tone === "paper" ? "text-ink-400" : "text-white/50")}>
      {t("privacyNote")}
    </p>
  );
}
