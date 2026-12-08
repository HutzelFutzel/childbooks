"use client";

/**
 * The bits every design shares: the close button, the quiet line a skip leaves
 * behind, the drawn check of a finished card, the reward pill.
 */
import { useRef } from "react";
import { Gift, LockKeyhole, Unlock, X } from "lucide-react";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { cn } from "../lib/cn";
import type { SurveyController } from "./controller";
import type { SurveyT } from "./copy";
import type { Tone } from "./parts";

export function CloseButton({
  onClick,
  label,
  tone = "paper",
  disabled,
}: {
  onClick: () => void;
  label: string;
  tone?: Tone;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        "-mt-1 -mr-1 flex size-8 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-full transition outline-none focus-visible:ring-2",
        tone === "paper"
          ? "text-ink-300 hover:bg-ink-900/5 hover:text-ink-600 focus-visible:ring-brand-300"
          : "text-white/40 hover:bg-white/10 hover:text-white focus-visible:ring-accent-300",
      )}
    >
      <X className="size-4" />
    </button>
  );
}

/**
 * Skipped. The card collapses to one quiet line that says what just happened and
 * offers the way out — which is the moment it's worth offering, and the only one.
 */
export function SkippedLine({ c, t }: { c: SurveyController; t: SurveyT }) {
  const root = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from(root.current, { height: 0, opacity: 0, y: -6, duration: 0.45, ease: "power3.out" });
    },
    { scope: root },
  );
  return (
    <div
      ref={root}
      role="status"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 overflow-hidden rounded-2xl border border-ink-100 bg-paper-50/80 px-4 py-2.5"
    >
      <p className="text-xs text-ink-400">
        {c.survey.trigger === "signup" ? t("skippedSignup") : t("skipped")}
      </p>
      <button
        type="button"
        onClick={c.neverAgain}
        className="text-xs font-medium text-ink-500 underline pointer-coarse:min-h-11 decoration-ink-200 underline-offset-2 transition hover:text-ink-700"
      >
        {t("neverAgain")}
      </button>
    </div>
  );
}

/** Only from the second ask on — someone asked once has no reason to want out yet. */
export function NeverAgainLink({ c, t, tone = "paper" }: { c: SurveyController; t: SurveyT; tone?: Tone }) {
  if (!c.offerNeverAgain) return null;
  return (
    <button
      type="button"
      onClick={c.neverAgain}
      disabled={c.busy}
      className={cn(
        "text-xs underline underline-offset-2 transition pointer-coarse:min-h-11",
        tone === "paper"
          ? "text-ink-400 decoration-ink-200 hover:text-ink-600"
          : "text-white/45 decoration-white/20 hover:text-white/80",
      )}
    >
      {t("neverAgain")}
    </button>
  );
}

/** A check that draws itself — the finish of the deck and story designs. */
export function DrawnCheck({ className, stroke = "currentColor" }: { className?: string; stroke?: string }) {
  const root = useRef<SVGSVGElement>(null);
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap
        .timeline()
        .from("[data-ring]", { drawSVG: "0%", duration: 0.55, ease: "power2.inOut" })
        .from("[data-tick]", { drawSVG: "0%", duration: 0.35, ease: "power3.out" }, "-=0.15")
        .from(root.current, { scale: 0.6, duration: 0.6, ease: "back.out(2.2)", transformOrigin: "50% 50%" }, 0);
    },
    { scope: root },
  );
  return (
    <svg ref={root} viewBox="0 0 48 48" className={className} aria-hidden fill="none">
      <circle data-ring cx="24" cy="24" r="21" stroke={stroke} strokeWidth="3" strokeLinecap="round" />
      <path data-tick d="M15 24.5 21.5 31 33.5 18" stroke={stroke} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The campaign's promise for answering, locked until the card is sent. */
export function RewardPill({
  reward,
  unlocked,
  t,
  tone = "paper",
}: {
  reward: string;
  unlocked: boolean;
  t: SurveyT;
  tone?: Tone;
}) {
  const Icon = unlocked ? Unlock : tone === "night" ? LockKeyhole : Gift;
  return (
    <span
      data-reward
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
        tone === "paper"
          ? "bg-success-50 text-success-800 ring-1 ring-success-200 ring-inset"
          : unlocked
            ? "bg-accent-300 text-ink-900"
            : "bg-white/10 text-accent-200 ring-1 ring-accent-300/30 ring-inset",
      )}
    >
      <Icon className="size-3.5 shrink-0" />
      {tone === "night" && !unlocked && <span className="hidden shrink-0 font-medium opacity-70 sm:inline">{t("sparksUnlock")} ·</span>}
      {unlocked && <span className="font-medium opacity-70">{t("rewardEarned")} ·</span>}
      <span className="truncate">{reward}</span>
    </span>
  );
}
