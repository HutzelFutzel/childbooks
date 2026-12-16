"use client";

/**
 * The rail beside the page. Its geometry never changes; what it holds does:
 *
 *   head  — one fixed-height line saying what the page is doing right now
 *   body  — notes while writing, placeholders while the guide
 *           works, one card per change while a review is open
 *
 * On a narrow page the rail folds away: the head becomes a slim line above the
 * page and the notes open from the status bar.
 */
import { AnimatePresence, motion } from "framer-motion";
import { FileText, Sparkles, TextQuote, TriangleAlert, X } from "lucide-react";
import { markExcerpt } from "../../../../core/story/storyMark";
import { cn } from "../../../lib/cn";
import { useGuideT } from "../../intl";
import { exitFast, layoutMove, moveBase } from "../../motion";
import { NoteCard } from "./NoteCard";
import type { PolishReason } from "../../../../core/pipeline/storyDraft";
import type { PolishSummary } from "../../../../core/pipeline/storySteps";
import { Button } from "../../../components/Button";

export type RailHeadState =
  | { kind: "story"; words: number; polished?: PolishSummary }
  | { kind: "marked"; text: string; onClear: () => void }
  | { kind: "writing"; translating: boolean; polishing?: boolean; reason?: PolishReason | null; idea?: string; ideaLang?: string }
  | { kind: "revising"; instruction: string }
  | { kind: "review"; instruction: string; left: number; total: number; paused: boolean; onResume: () => void }
  | { kind: "error"; message: string; onDismiss: () => void };

export function RailHead({ state, compact = false }: { state: RailHeadState; compact?: boolean }) {
  const t = useGuideT("storyEditor");
  const tChrome = useGuideT("chrome");
  const key = state.kind === "review" ? `review-${state.paused}` : state.kind;

  let icon: React.ReactNode, title: React.ReactNode, meta: React.ReactNode, action: React.ReactNode = null;
  let tone: "plain" | "magic" | "warn" = "magic";
  switch (state.kind) {
    case "story":
      tone = "plain";
      icon = <FileText className="size-4" aria-hidden />;
      title = t("headStory");
      meta = [t("words", { count: state.words }), ...polishParts(state.polished, t)].join(" · ");
      break;
    case "marked":
      tone = "plain";
      icon = <TextQuote className="size-4" aria-hidden />;
      title = <span className="font-serif text-sm font-medium italic">“{markExcerpt(state.text, 60)}”</span>;
      meta = t("headMarkedMeta");
      action = <HeadButton label={tChrome("clearMark")} onClick={state.onClear} />;
      break;
    case "writing":
      icon = <Sparkles className="size-4" aria-hidden />;
      title = (
        <>
          {t(state.translating ? "headTranslating" : state.polishing ? "headPolishing" : "headWriting")} <Dots />
        </>
      );
      meta = state.polishing
        ? t(state.reason ? `polish_${state.reason}` : "headPolishingMeta")
        : state.idea
          ? // The idea is in the book's language, the words around it in the app's: quoted, and marked as such.
            t.rich("headIdeaMeta", {
              idea: state.idea,
              q: (chunks) => (
                <q lang={state.ideaLang} className="italic">
                  {chunks}
                </q>
              ),
            })
          : t("headWritingMeta");
      break;
    case "revising":
      icon = <Sparkles className="size-4" aria-hidden />;
      title = state.instruction;
      meta = (
        <>
          {t("headRevising")} <Dots />
        </>
      );
      break;
    case "review":
      tone = "plain";
      icon = <Sparkles className="size-4" aria-hidden />;
      title = state.instruction;
      meta = state.paused
        ? t("headPaused", { count: state.left })
        : state.left
          ? t("headReviewLeft", { left: state.left, total: state.total })
          : t("headReviewDone");
      if (state.paused)
        action = (
          <Button
            type="button"
            onClick={state.onResume}
            variant="dark" size="xs" className="shrink-0"
          >
            {t("showChanges")}
          </Button>
        );
      break;
    case "error":
      tone = "warn";
      icon = <TriangleAlert className="size-4" aria-hidden />;
      title = state.message;
      meta = t("errorMeta");
      action = <HeadButton label={t("dismiss")} onClick={state.onDismiss} />;
      break;
  }

  return (
    <div
      className={cn(
        "relative shrink-0 overflow-hidden border-b border-paper-300 bg-paper-50",
        compact ? "h-12 px-4" : "h-16 px-4",
      )}
    >
      <AnimatePresence initial={false} mode="popLayout">
        <motion.div
          key={key}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0, transition: moveBase }}
          exit={{ opacity: 0, y: -10, transition: exitFast }}
          className="flex h-full items-center gap-2.5"
          aria-live="polite"
        >
          <span
            className={cn(
              "grid shrink-0 place-items-center rounded-xl",
              compact ? "size-7" : "size-[30px]",
              tone === "plain" && "bg-ink-50 text-ink-500",
              tone === "magic" && "bg-linear-to-br from-magic-100 to-magic-50 text-magic-700",
              tone === "warn" && "bg-accent-50 text-accent-700",
            )}
          >
            {icon}
          </span>
          <span className={cn("min-w-0 flex-1", compact && "flex items-baseline gap-2")}>
            <span className="block truncate text-sm font-semibold text-ink-900">{title}</span>
            <span className={cn("block truncate text-xs text-ink-400", !compact && "mt-0.5", compact && "hidden sm:block")}>
              {meta}
            </span>
          </span>
          {action}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function HeadButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      // Keep a selection in the page alive.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid size-7 shrink-0 place-items-center rounded-lg text-ink-400 transition hover:bg-ink-50 hover:text-ink-800"
    >
      <X className="size-3.5" aria-hidden />
    </button>
  );
}

function Dots() {
  return (
    <span className="ml-0.5 inline-flex gap-[3px] align-middle" aria-hidden>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="size-[5px] animate-pulse rounded-full bg-magic-500 motion-reduce:animate-none"
          style={{ animationDelay: `${i * 150}ms` }}
        />
      ))}
    </span>
  );
}

/** The story's length against what suits the age group. */
export function LengthNote({ words, min, max, band }: { words: number; min: number; max: number; band: string }) {
  const t = useGuideT("storyEditor");
  const tTools = useGuideT("storyTools");
  if (words === 0) return null;
  const cap = Math.max(max * 1.25, words * 1.05);
  const text =
    words < min
      ? tTools("shortLengthHint", { band, min, max })
      : words > max
        ? tTools("longLengthHint", { band, min, max })
        : t("lengthGood");
  return (
    <NoteCard>
      <p className="text-sm font-semibold text-ink-900">{t("lengthTitle", { band })}</p>
      <p className="mt-1 text-xs leading-snug text-ink-500">{text}</p>
      <div className="relative mt-3 h-1.5 rounded-full bg-ink-100">
        <span
          className="absolute inset-y-0 rounded-full bg-success-600/20"
          style={{ left: `${(min / cap) * 100}%`, width: `${((max - min) / cap) * 100}%` }}
        />
        <motion.span
          className="absolute -top-[3px] -ml-1.5 size-3 rounded-full bg-success-600 shadow-[0_0_0_3px_#fff]"
          animate={{ left: `${Math.min(words / cap, 1) * 100}%` }}
          transition={layoutMove}
        />
      </div>
      <div className="mt-2 flex justify-between text-xs tabular-nums text-ink-400">
        <span>{t("words", { count: words })}</span>
        <span>{t("lengthRange", { min, max })}</span>
      </div>
    </NoteCard>
  );
}

export function RailPlaceholders({ heights }: { heights: number[] }) {
  return (
    <>
      {heights.map((height, index) => (
        <div
          key={index}
          style={{ height, animationDelay: `${index * 120}ms` }}
          className="animate-pulse rounded-2xl bg-linear-to-r from-white via-magic-50 to-white shadow-[0_0_0_1px_rgba(20,22,58,0.05)] motion-reduce:animate-none"
        />
      ))}
    </>
  );
}

/** What the polish changed, in a few words each, for the story's head line. Nothing when it changed nothing. */
function polishParts(summary: PolishSummary | undefined, t: ReturnType<typeof useGuideT>): string[] {
  if (!summary) return [];
  const parts: string[] = [];
  if (summary.revised) parts.push(t("summaryRevised"));
  if (summary.editorFixes > 0) parts.push(t("summaryEditor", { count: summary.editorFixes }));
  if (summary.verseFixes > 0) parts.push(t("summaryRhymes", { count: summary.verseFixes }));
  const lines = summary.lineEdits + summary.reviewFixes;
  if (lines > 0) parts.push(t("summaryLines", { count: lines }));
  return parts;
}
