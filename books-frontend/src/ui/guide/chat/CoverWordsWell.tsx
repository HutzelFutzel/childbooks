"use client";

/**
 * The cover card: what the front cover will say, shown as the cover reads,
 * with subtitle and author ideas one tap each. It is tap-only: picks save as
 * they are made and never add a message; "Looks good" is the one answer, and
 * it keeps what the card shows. Any custom title, subtitle or author in the
 * parent's own words is typed in the chat composer below.
 */
import { useEffect, useMemo, useRef } from "react";
import { Check } from "lucide-react";
import { coverLetteringAllowed } from "../../../core/book/coverLines";
import { authorIdeas, coverCardLines, subtitleIdeas } from "../../../core/guide/coverWords";
import type { Project } from "../../../core/types";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useAuthStore } from "../../../state/authStore";
import { useChatStudio } from "../../../state/chatStudio";
import { cn } from "../../lib/cn";
import { WellButton, WellHint } from "./wellKit";
import { confirmCoverWords, setAuthor, setCoverWrap, setSubtitle } from "../bookActions";
import { useGuideLabel, useGuideT } from "../intl";

export function CoverWordsWell({
  project,
  onDefault,
  embedded = false,
}: {
  project: Project;
  onDefault: (run: (() => void) | null) => void;
  /**
   * Part of the book setup card: picks still save as they are made, but that
   * card's one answer settles the cover, so this one has no button of its own.
   */
  embedded?: boolean;
}) {
  const t = useGuideT("chrome");
  const label = useGuideLabel();
  const tap = useChatStudio((s) => s.tap);
  const languages = useAppConfigStore((s) => s.bookLanguages);
  const lines = coverCardLines(project);
  const subtitles = useMemo(() => subtitleIdeas(project), [project]);
  const writer = useAuthStore((s) => (s.user?.isAnonymous ? "" : (s.user?.displayName ?? "")));
  const authors = useMemo(() => authorIdeas(project, writer), [project, writer]);
  const painted = coverLetteringAllowed(project.config.contentLocale, languages);

  const confirm = () =>
    void tap(label("coverLooksGood"), () => confirmCoverWords(), { undoable: true });
  const latest = useRef(confirm);
  latest.current = confirm;
  useEffect(() => {
    if (embedded) return;
    onDefault(() => latest.current());
    return () => onDefault(null);
  }, [onDefault, embedded]);

  const focusComposer = () => {
    useChatStudio.setState((state) => ({ composerFocus: state.composerFocus + 1 }));
  };

  return (
    <div className="flex w-full flex-col gap-3">
      <CoverPreview lines={lines} />

      <IdeaRow
        label={t("subtitle")}
        chosen={lines.subtitle}
        ideas={subtitles}
        none={t("coverNone")}
        onPick={(text) => {
          if (text !== lines.subtitle) void setSubtitle(text.trim().slice(0, 160));
        }}
      />

      <IdeaRow
        label={t("author")}
        chosen={lines.author}
        ideas={authors}
        none={t("coverNone")}
        onPick={(text) => {
          if (text !== lines.author) void setAuthor(text.trim().slice(0, 120));
        }}
      />

      <ChoiceRow
        label={t("coverWrap")}
        hint={t("coverWrapHint")}
        options={[
          { id: "wrap", text: t("coverWrapOn") },
          { id: "apart", text: t("coverWrapOff") },
        ]}
        chosen={project.config.coverWrap === false ? "apart" : "wrap"}
        onPick={(id) => {
          const on = id === "wrap";
          if (on !== (project.config.coverWrap !== false)) void setCoverWrap(on);
        }}
      />

      <WellHint onClick={focusComposer}>{t("coverTypeBelowHint")}</WellHint>

      {!embedded && <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 border-t border-dashed border-ink-900/10 pt-3">
        <WellButton kind="commit" onClick={() => latest.current()} icon={<Check className="size-4" aria-hidden />}>
          {label("coverLooksGood")}
        </WellButton>
        <span className="text-xs leading-snug text-ink-500">{painted ? t("coverPainted") : t("coverSet")}</span>
      </div>}
    </div>
  );
}

/** The three lines in the order and weight a cover gives them. */
function CoverPreview({
  lines,
}: {
  lines: { title: string; subtitle: string; author: string };
}) {
  return (
    <div className="relative mx-auto flex w-full max-w-72 flex-col items-center gap-1 overflow-hidden rounded-r-xl rounded-l-[4px] bg-linear-to-b from-paper-200 to-paper-400 px-5 pt-6 pb-5 text-center shadow-[0_10px_24px_-14px_rgba(20,22,58,0.45)] ring-1 ring-ink-900/8">
      {/* The spine: a soft fold down the left edge, so the preview reads as a book. */}
      <span aria-hidden className="absolute inset-y-0 left-0 w-2.5 bg-linear-to-r from-ink-900/12 via-ink-900/4 to-transparent" />
      <span className="max-w-full font-display text-xl leading-tight font-semibold text-balance text-ink-900">
        {lines.title}
      </span>
      {lines.subtitle && <span className="max-w-full text-sm leading-snug text-balance text-ink-700">{lines.subtitle}</span>}
      {lines.author && (
        <span className="mt-2 max-w-full text-xs font-medium tracking-[0.14em] text-ink-500 uppercase">
          {lines.author}
        </span>
      )}
    </div>
  );
}

/** A choice of a few, one always chosen (the wraparound is chosen until declined). */
function ChoiceRow({
  label,
  hint,
  options,
  chosen,
  onPick,
}: {
  label: string;
  hint: string;
  options: { id: string; text: string }[];
  chosen: string;
  onPick: (id: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="px-0.5 text-xs font-semibold tracking-[0.12em] text-ink-500 uppercase">{label}</span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={option.id === chosen}
            onClick={() => onPick(option.id)}
            className={chipClass(option.id === chosen)}
          >
            {option.text}
          </button>
        ))}
      </div>
      <span className="px-0.5 text-xs leading-snug text-ink-500">{hint}</span>
    </div>
  );
}

function chipClass(on: boolean): string {
  return cn(
    "max-w-full truncate rounded-full px-3 py-1.5 text-xs font-medium transition duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400",
    on ? "bg-magic-50 text-magic-900 ring-2 ring-magic-500" : "bg-white text-ink-700 ring-1 ring-ink-900/12 hover:text-ink-900 hover:ring-magic-300",
  );
}

/** One line's choices: the ideas or none. The current one is marked. */
function IdeaRow({
  label,
  chosen,
  ideas,
  none,
  onPick,
}: {
  label: string;
  chosen: string;
  ideas: string[];
  none: string;
  onPick: (text: string) => void;
}) {
  const shown = chosen && !ideas.includes(chosen) ? [chosen, ...ideas] : ideas;
  const chip = chipClass;
  return (
    <div className="flex flex-col gap-1.5">
      <span className="px-0.5 text-xs font-semibold tracking-[0.12em] text-ink-500 uppercase">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {shown.map((idea) => (
          <button key={idea} type="button" aria-pressed={idea === chosen} onClick={() => onPick(idea)} className={chip(idea === chosen)}>
            {idea}
          </button>
        ))}
        <button type="button" aria-pressed={!chosen} onClick={() => onPick("")} className={chip(!chosen)}>
          {none}
        </button>
      </div>
    </div>
  );
}
