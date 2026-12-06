"use client";

/**
 * The story check's answer, in the thread under the guide's line.
 *
 * Deliberately no red and no warning triangle: the gentlest verdict gets the
 * quietest treatment. This is a friendly second opinion, not a grade. The
 * words are the checker's own; the labels around them are trusted UI copy.
 * Only the newest card about the current text offers to act on it, so an old
 * card never holds a live button.
 */
import { CheckCircle2, Feather, Lightbulb, Wand2 } from "lucide-react";
import type { StoryFitCard as FitCard } from "../../../core/guide/session";
import { storyTextHash } from "../../../core/story/revision";
import { useChatStudio } from "../../../state/chatStudio";
import { cn } from "../../lib/cn";
import { useGuideT } from "../intl";
import { WellButton } from "./wellKit";

const VERDICTS = {
  good: { icon: CheckCircle2, edge: "from-success-300 to-success-500", badge: "bg-success-50 text-success-600 ring-success-900/10" },
  minor: { icon: Lightbulb, edge: "from-accent-300 to-accent-500", badge: "bg-accent-50 text-accent-600 ring-accent-900/10" },
  mismatch: { icon: Feather, edge: "from-info-300 to-info-500", badge: "bg-info-50 text-info-600 ring-info-900/10" },
} as const;

export function StoryFitCard({
  fit,
  storyText,
  actionable,
}: {
  fit: FitCard;
  storyText: string;
  /** The newest card, in a book that can still be changed. */
  actionable: boolean;
}) {
  const t = useGuideT("storyTools");
  const tap = useChatStudio((s) => s.tap);
  const runSkill = useChatStudio((s) => s.runSkill);
  const sending = useChatStudio((s) => s.sending);
  const verdict = VERDICTS[fit.verdict];
  const Icon = verdict.icon;
  const current = storyTextHash(storyText) === fit.textHash;
  const canAdjust = actionable && current && fit.verdict !== "good" && fit.band !== "";
  const hasBody = fit.notes.length > 0 || fit.dimensions.length > 0;

  return (
    <div
      className={cn(
        "relative flex max-w-[58ch] flex-col gap-2.5 overflow-hidden rounded-2xl bg-[linear-gradient(180deg,#fff_0%,#fffdf9_100%)] py-3 pr-4 pl-4.5 text-ink-800 shadow-soft ring-1 ring-ink-900/8",
        !current && "opacity-70",
      )}
    >
      <span aria-hidden className={cn("absolute inset-y-3 left-0 w-[3px] rounded-r-full bg-linear-to-b", verdict.edge)} />
      <div className="flex items-start gap-2.5">
        <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full ring-1", verdict.badge)}>
          <Icon className="size-3.5" aria-hidden />
        </span>
        <div className="min-w-0 space-y-1.5 pt-0.5">
          <p className="font-display text-[14.5px] font-semibold tracking-tight text-ink-900">{t(`verdict_${fit.verdict}`)}</p>
          {hasBody && (
            <>
              {fit.notes.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-4 text-[13px] leading-relaxed text-ink-700 marker:text-ink-300">
                  {fit.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              )}
              {fit.dimensions.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {fit.dimensions.map((d) => (
                    <span key={d.label} className="rounded-full bg-paper-100 px-2 py-0.5 text-[11px] font-medium text-ink-700 ring-1 ring-inset ring-accent-900/8">
                      {d.label}: {d.fit === "lighter" ? t("lighterThanUsual") : t("richerThanUsual")}
                    </span>
                  ))}
                </div>
              )}
            </>
          )}
          <p className="text-[11px] font-medium text-ink-400">
            {current ? t("friendlyTake") : t("noteEarlierVersion")}
          </p>
        </div>
      </div>
      {canAdjust && (
        <WellButton
          kind="option"
          size="sm"
          className="w-fit"
          disabled={sending}
          icon={<Wand2 className="size-3.5 text-magic-600" aria-hidden />}
          onClick={() =>
            void tap(t("fitAdjust", { band: fit.band }), () =>
              runSkill({ id: "reviseStory", args: { instruction: t("fitAdjustInstruction", { band: fit.band }) } }),
            )
          }
        >
          {t("fitAdjust", { band: fit.band })}
        </WellButton>
      )}
    </div>
  );
}
