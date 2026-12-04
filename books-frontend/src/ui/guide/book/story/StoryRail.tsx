"use client";

/**
 * The rail beside the page. Its geometry never changes; what it holds does:
 *
 *   head  — one fixed-height line saying what the page is doing right now
 *   body  — sections and notes while writing, placeholders while the guide
 *           works, one card per change while a review is open
 *
 * On a narrow page the rail folds away: the head becomes a slim line above the
 * page and the sections and notes open from the status bar.
 */
import { AnimatePresence, motion } from "framer-motion";
import { ListTree, Plus, Sparkles, TextQuote, TriangleAlert, X } from "lucide-react";
import type { StoryBeatItem } from "../../../../core/story/beats";
import { beatWordCount, defaultBeatLabel } from "../../../../core/story/beats";
import { markExcerpt } from "../../../../core/story/storyMark";
import { cn } from "../../../lib/cn";
import { useGuideT } from "../../intl";
import { NoteCard } from "./NoteCard";

export type RailHeadState =
  | { kind: "story"; sections: number; words: number }
  | { kind: "marked"; text: string; onClear: () => void }
  | { kind: "writing"; translating: boolean }
  | { kind: "revising"; instruction: string }
  | { kind: "review"; instruction: string; left: number; total: number; paused: boolean; onResume: () => void }
  | { kind: "error"; message: string; onDismiss: () => void };

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function RailHead({ state, compact = false }: { state: RailHeadState; compact?: boolean }) {
  const t = useGuideT("storyEditor");
  const tChrome = useGuideT("chrome");
  const key = state.kind === "review" ? `review-${state.paused}` : state.kind;

  let icon: React.ReactNode, title: React.ReactNode, meta: React.ReactNode, action: React.ReactNode = null;
  let tone: "plain" | "magic" | "warn" = "magic";
  switch (state.kind) {
    case "story":
      tone = "plain";
      icon = <ListTree className="size-4" aria-hidden />;
      title = t("headStory");
      meta = t("headStoryMeta", { sections: state.sections, words: state.words });
      break;
    case "marked":
      tone = "plain";
      icon = <TextQuote className="size-4" aria-hidden />;
      title = <span className="font-serif text-[14px] font-medium italic">“{markExcerpt(state.text, 60)}”</span>;
      meta = t("headMarkedMeta");
      action = <HeadButton label={tChrome("clearMark")} onClick={state.onClear} />;
      break;
    case "writing":
      icon = <Sparkles className="size-4" aria-hidden />;
      title = (
        <>
          {t(state.translating ? "headTranslating" : "headWriting")} <Dots />
        </>
      );
      meta = t("headWritingMeta");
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
          <button
            type="button"
            onClick={state.onResume}
            className="h-7 shrink-0 rounded-lg bg-ink-900 px-2.5 text-xs font-medium text-white transition hover:bg-ink-700"
          >
            {t("showChanges")}
          </button>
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
        "relative shrink-0 overflow-hidden border-b border-[#efe7db] bg-[#fffdf9]",
        compact ? "h-12 px-4" : "h-16 px-4",
      )}
    >
      <AnimatePresence initial={false} mode="popLayout">
        <motion.div
          key={key}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0, transition: { duration: 0.35, ease: EASE } }}
          exit={{ opacity: 0, y: -10, transition: { duration: 0.2, ease: "easeIn" } }}
          className="flex h-full items-center gap-2.5"
          aria-live="polite"
        >
          <span
            className={cn(
              "grid shrink-0 place-items-center rounded-[10px]",
              compact ? "size-7" : "size-[30px]",
              tone === "plain" && "bg-ink-50 text-ink-500",
              tone === "magic" && "bg-linear-to-br from-magic-100 to-magic-50 text-magic-700",
              tone === "warn" && "bg-amber-50 text-amber-700",
            )}
          >
            {icon}
          </span>
          <span className={cn("min-w-0 flex-1", compact && "flex items-baseline gap-2")}>
            <span className="block truncate text-[13px] font-semibold text-ink-900">{title}</span>
            <span className={cn("block truncate text-[11.5px] text-ink-400", !compact && "mt-0.5", compact && "hidden sm:block")}>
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

/** The story's sections: where you are, how long each is, and a way to add one. */
export function SectionOutline({
  sections,
  active,
  readOnly,
  onGo,
  onAdd,
}: {
  sections: StoryBeatItem[];
  active: number;
  readOnly: boolean;
  onGo: (index: number) => void;
  onAdd: () => void;
}) {
  const t = useGuideT("storyEditor");
  return (
    <div className="px-1">
      <span className="block px-2.5 pb-2 pt-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-ink-400">
        {t("sections")}
      </span>
      <ul className="relative">
        {sections.map((section, index) => (
          <li key={section.id} className="relative">
            {index === active && (
              <motion.span
                layoutId="story-outline-marker"
                transition={{ type: "tween", duration: 0.4, ease: EASE }}
                className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-ink-900"
              />
            )}
            <button
              type="button"
              onClick={() => onGo(index)}
              className={cn(
                "flex w-full items-baseline gap-2.5 rounded-[10px] py-2 pl-3.5 pr-2.5 text-left text-[13px] transition hover:bg-ink-900/[0.03]",
                index === active ? "font-medium text-ink-900" : "text-ink-600",
              )}
            >
              <span className="w-3.5 shrink-0 font-serif text-xs text-ink-400">{index + 1}</span>
              <span className="min-w-0 flex-1 truncate">{section.title.trim() || defaultBeatLabel(index)}</span>
              <span className="text-[11px] tabular-nums text-ink-400">{beatWordCount({ ...section, title: "" })}</span>
            </button>
          </li>
        ))}
      </ul>
      {!readOnly && (
        <button
          type="button"
          onClick={onAdd}
          className="ml-3 mt-1 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12.5px] text-ink-500 transition hover:bg-ink-900/[0.03] hover:text-ink-900"
        >
          <Plus className="size-3.5" aria-hidden />
          {t("addSection")}
        </button>
      )}
    </div>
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
      <p className="text-[13px] font-semibold text-ink-900">{t("lengthTitle", { band })}</p>
      <p className="mt-1 text-[12.5px] leading-snug text-ink-500">{text}</p>
      <div className="relative mt-3 h-1.5 rounded-full bg-ink-100">
        <span
          className="absolute inset-y-0 rounded-full bg-emerald-600/20"
          style={{ left: `${(min / cap) * 100}%`, width: `${((max - min) / cap) * 100}%` }}
        />
        <motion.span
          className="absolute -top-[3px] -ml-1.5 size-3 rounded-full bg-emerald-600 shadow-[0_0_0_3px_#fff]"
          animate={{ left: `${Math.min(words / cap, 1) * 100}%` }}
          transition={{ type: "tween", duration: 0.5, ease: EASE }}
        />
      </div>
      <div className="mt-2 flex justify-between text-[11px] tabular-nums text-ink-400">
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
