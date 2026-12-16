"use client";

/**
 * The line under the page: how long the story is and whether it is ready, or
 * how far the review has got with its decisions. Fixed height; its content
 * changes in place.
 */
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Check, CheckCheck, ChevronLeft, ChevronRight, LoaderCircle, PenLine, Square, X } from "lucide-react";
import type { StoryRevisionDecision } from "../../../../core/story/revision";
import { Button } from "../../../components/Button";
import { cn } from "../../../lib/cn";
import { useGuideT } from "../../intl";
import { exitFast, moveBase } from "../../motion";
import type { ChangeView } from "./reviewModel";

export type StatusState =
  | {
      kind: "edit";
      words: number;
      readiness: "empty" | "short" | "ready";
      narrow: boolean;
      onOpenNotes: () => void;
      /** The own-words step: hand the story to the guide. */
      handOver?: { label: string; hint: string; waiting: boolean; onClick: () => void };
    }
  | {
      kind: "writing";
      translating: boolean;
      polishing?: boolean;
      /** The whole draft is on screen and only being polished: Stop keeps it as it is. */
      keeps?: boolean;
      onStop?: () => void;
    }
  | { kind: "revising" }
  | {
      kind: "review";
      views: ChangeView[];
      decisions: Record<string, StoryRevisionDecision> | undefined;
      unresolvedConflicts: number;
      saving: boolean;
      narrow: boolean;
      onAcceptAll: () => void;
      onRejectAll: () => void;
      onPause: () => void;
      onStep: (direction: 1 | -1) => void;
    };

export function StoryStatusBar({ state }: { state: StatusState }) {
  return (
    <footer className="relative h-[54px] shrink-0 overflow-hidden border-t border-paper-300 bg-paper-50">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.div
          key={state.kind}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0, transition: { ...moveBase, delay: 0.05 } }}
          exit={{ opacity: 0, y: -14, transition: exitFast }}
          className="flex h-full items-center gap-3 pl-5 pr-3 sm:pl-7"
        >
          <StatusContent state={state} />
        </motion.div>
      </AnimatePresence>
    </footer>
  );
}

function StatusContent({ state }: { state: StatusState }) {
  const t = useGuideT("storyEditor");
  const tTools = useGuideT("storyTools");
  switch (state.kind) {
    case "writing":
    case "revising":
      return (
        <>
          <span className="flex min-w-0 items-center gap-2.5 text-xs text-ink-500">
            <LoaderCircle className="size-4 shrink-0 animate-spin text-magic-600" aria-hidden />
            <span className="truncate">
              {state.kind === "revising"
                ? t("revisingStatus")
                : t(state.translating ? "translatingStatus" : state.polishing ? "polishingStatus" : "writingStatus")}
            </span>
          </span>
          {state.kind === "writing" && state.onStop && (
            <button
              type="button"
              onClick={state.onStop}
              className="ml-auto inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-ink-600 transition hover:bg-ink-900/[0.05] hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-300"
            >
              {state.keeps ? <Check className="size-3.5" aria-hidden /> : <Square className="size-3 fill-current" aria-hidden />}
              {t(state.keeps ? "keepDraft" : "stopWriting")}
            </button>
          )}
        </>
      );
    case "edit":
      return (
        <>
          <span className="flex min-w-0 items-center gap-2.5 whitespace-nowrap text-xs text-ink-500">
            <span className="tabular-nums">{t("words", { count: state.words })}</span>
            {state.readiness === "ready" ? (
              <span className="hidden items-center gap-1 font-medium text-success-700 sm:inline-flex">
                <Check className="size-3.5" strokeWidth={3} aria-hidden />
                {t("statusReady")}
              </span>
            ) : (
              <span className={cn("hidden sm:inline", state.readiness === "short" ? "text-accent-700" : "text-ink-400")}>
                {t(state.readiness === "short" ? "statusShort" : "statusWaiting")}
              </span>
            )}
          </span>
          <span className="ml-auto flex min-w-0 items-center gap-2">
            {state.narrow ? (
              <button
                type="button"
                onClick={state.onOpenNotes}
                className="h-8 rounded-xl px-2.5 text-xs font-medium text-ink-600 transition hover:bg-ink-900/[0.04] hover:text-ink-900"
              >
                {t("notes")}
              </button>
            ) : null}
            {state.handOver && (
              <>
                <span className="hidden min-w-0 truncate text-xs text-ink-500 xl:inline">{state.handOver.hint}</span>
                <Button
                  size="sm"
                  onClick={state.handOver.onClick}
                  disabled={state.handOver.waiting}
                  rightIcon={<ArrowRight className="size-4" aria-hidden />}
                >
                  {state.handOver.label}
                </Button>
              </>
            )}
          </span>
        </>
      );
    case "review": {
      const total = state.views.length;
      const done = state.views.filter((view) => state.decisions?.[view.id]).length;
      return (
        <>
          <span className="flex min-w-0 items-center gap-2.5 whitespace-nowrap text-xs text-ink-500">
            <span className="hidden gap-1 sm:flex" aria-hidden>
              {state.views.map((view) => (
                <span
                  key={view.id}
                  className={cn(
                    "h-1.5 w-[18px] rounded-full transition-colors duration-300",
                    state.decisions?.[view.id] === "accepted"
                      ? "bg-success-600"
                      : state.decisions?.[view.id]
                        ? "bg-ink-400"
                        : "bg-ink-200",
                  )}
                />
              ))}
            </span>
            <span className="tabular-nums">{t("reviewed", { done, total })}</span>
          </span>
          <span className="ml-auto flex items-center gap-1">
            {state.narrow && (
              <>
                <IconButton label={t("previousChange")} onClick={() => state.onStep(-1)}>
                  <ChevronLeft className="size-4" aria-hidden />
                </IconButton>
                <IconButton label={t("nextChange")} onClick={() => state.onStep(1)}>
                  <ChevronRight className="size-4" aria-hidden />
                </IconButton>
              </>
            )}
            {!state.narrow && (
              <IconButton label={t("pauseReview")} onClick={state.onPause}>
                <PenLine className="size-3.5" aria-hidden />
              </IconButton>
            )}
            <button
              type="button"
              disabled={state.saving}
              onClick={state.onRejectAll}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-ink-600 transition hover:bg-ink-900/[0.04] hover:text-ink-900 disabled:opacity-45"
            >
              <X className="size-3.5" aria-hidden />
              <span className="hidden sm:inline">{t("rejectAll")}</span>
            </button>
            <Button
              size="sm"
              variant="magic"
              loading={state.saving}
              disabled={state.saving || state.unresolvedConflicts > 0}
              leftIcon={<CheckCheck className="size-3.5" aria-hidden />}
              onClick={state.onAcceptAll}
              className="h-8 text-xs"
            >
              {state.unresolvedConflicts > 0
                ? tTools("resolveConflicts", { count: state.unresolvedConflicts })
                : t("acceptAll")}
            </Button>
          </span>
        </>
      );
    }
  }
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid size-8 place-items-center rounded-xl text-ink-500 transition hover:bg-ink-900/[0.04] hover:text-ink-900"
    >
      {children}
    </button>
  );
}
