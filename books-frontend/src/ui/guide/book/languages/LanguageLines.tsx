"use client";

/**
 * The story in all its languages, line by line (docs/MULTI_LANGUAGE.md, "The
 * text editor"): each line in the main language, the others under it, smaller
 * and softer, each with its small tag (DE, EN, FR). The editor shows the
 * words, not the page arrangement: the same line is edited here and on the page.
 *
 * Every language is edited in place, as the reader: an edit in the main
 * language is followed by the others as far as it reaches; an edit in another
 * language is a hand fix (`state/languageFollow.ts` decides). Enter inside a
 * line is a soft break, never a new line (multi-language-books, rule 7).
 *
 * Above the lines, the checks in plain words per language; under a line, what
 * it says, when the parent asked for it; on a line being rewritten, the violet
 * working pill until it is done.
 */
import { COVER_WORDS } from "../../../../core/book/coverLanguages";
import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useLocale } from "next-intl";
import { getBookLanguage, type BookLanguageId } from "../../../../core/config/bookLanguages";
import { bookLanguagesOf, languageTag, leadLanguageOf, otherLanguagesOf } from "../../../../core/book/bookLanguages";
import { languageStatus, plainChecks, type CheckPart } from "../../../../core/book/languageChecks";
import { withLineTexts } from "../../../../core/book/languageEdits";
import { pageNumberOf } from "../../../../core/book/pageRefs";
import { SOFT_BREAK } from "../../../../core/book/storyLines";
import { translateUnitsOf, type TranslateUnit } from "../../../../core/pipeline/lineTranslate";
import type { Project, StoryLine } from "../../../../core/types";
import { useBookHistory } from "../../../../state/bookHistory";
import { saysFor, useBookLanguages } from "../../../../state/bookLanguageActions";
import { followLineKey, useLanguageFollow } from "../../../../state/languageFollow";
import { useProjectsStore } from "../../../../state/projectsStore";
import { segmentItemCompact, segmentThumb, segmentTrack } from "../../../layout/chrome";
import { cn } from "../../../lib/cn";
import { useGuideT } from "../../intl";
import { moveBase, workingBeat } from "../../motion";
import { AutoTextarea } from "../story/StoryEditPage";
import { PAGE_COLUMN, PAGE_TEXT_SOFT } from "../story/pageStyle";
import { CheckMark } from "./LanguageChips";
import { useLanguageView } from "../../../../state/languageView";

/** How long typing rests before a line is written into the book. */
const COMMIT_MS = 600;

const shown = (text: string | undefined) => (text ?? "").split(SOFT_BREAK).join("\n");
const stored = (text: string) => text.split("\n").join(SOFT_BREAK);

/** The filter: all languages, or one. */
export function LanguageFilter({ project }: { project: Project }) {
  const t = useGuideT("languages");
  const show = useLanguageView((s) => s.show[project.id] ?? "all");
  const setShow = useLanguageView((s) => s.setShow);
  const options: ("all" | BookLanguageId)[] = ["all", ...bookLanguagesOf(project.config)];
  return (
    <div role="radiogroup" aria-label={t("show")} className={segmentTrack}>
      {options.map((option) => {
        const active = option === show;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setShow(project.id, option)}
            aria-label={option === "all" ? t("showAll") : getBookLanguage(option).endonym}
            className={cn(segmentItemCompact, active ? "text-ink-900" : "text-ink-500 hover:text-ink-800")}
          >
            {active && <motion.span layoutId={`language-filter-${project.id}`} className={segmentThumb} transition={moveBase} />}
            {/* Short on a phone (All · DE · EN), so the filter fits beside the chips. */}
            <span aria-hidden className="relative sm:hidden">{option === "all" ? t("showAllShort") : languageTag(option)}</span>
            <span aria-hidden className="relative hidden sm:inline">{option === "all" ? t("showAll") : getBookLanguage(option).endonym}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The checks in plain words, one row per other language. */
export function LanguageChecks({ project }: { project: Project }) {
  const t = useGuideT("languages");
  const locale = useLocale();
  const writing = useBookLanguages((s) => s.writing[project.id]);
  const statuses = useMemo(
    () => otherLanguagesOf(project.config).map((lang) => ({ lang, check: plainChecks(project, languageStatus(project, lang), writing?.includes(lang)) })),
    [project, writing],
  );
  const list = (numbers: number[], cover?: boolean) => {
    if (numbers.length === 0) return cover ? t("theCover") : t("theStory");
    const pages = t("pageList", { count: numbers.length, list: new Intl.ListFormat(locale, { type: "conjunction" }).format(numbers.map(String)) });
    return cover ? new Intl.ListFormat(locale, { type: "conjunction" }).format([t("theCover"), pages]) : pages;
  };
  const say = (part: CheckPart) => {
    switch (part.key) {
      case "missing":
      case "behind":
        return t(`check.${part.key}`, { pages: list(part.pages, part.cover) });
      case "unnamed":
        return t("check.unnamed", { names: new Intl.ListFormat(locale, { type: "conjunction" }).format(part.names), pages: list(part.pages) });
      case "handFixes":
        return t("check.handFixes", { count: part.count });
      default:
        return t(`check.${part.key}`);
    }
  };
  if (statuses.length === 0) return null;
  return (
    <ul className="space-y-1" aria-live="polite">
      {statuses.map(({ lang, check }) => (
        <li key={lang} className="flex items-start gap-2 text-xs text-ink-500">
          <CheckMark ok={check.ok} />
          <span>
            <span className="font-medium text-ink-700">{getBookLanguage(lang).endonym}</span>
            {": "}
            {check.parts.map(say).join(" · ")}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function LanguageLines({ project, readOnly }: { project: Project; readOnly: boolean }) {
  const t = useGuideT("languages");
  const lead = leadLanguageOf(project.config);
  const show = useLanguageView((s) => s.show[project.id] ?? "all");
  const units = translateUnitsOf(project);
  const langs = show === "all" ? bookLanguagesOf(project.config) : [show];
  const heading = (pageId: string | null, n: number | null) =>
    pageId === COVER_WORDS ? t("coverHeading") : n ? t("pageHeading", { n }) : t("storyHeading");

  return (
    <div className={cn(PAGE_COLUMN, "space-y-8 pb-10")}>
      {units.map((unit) => {
        const n = unit.pageId ? pageNumberOf(project, unit.pageId) : null;
        return (
          <section key={unit.pageId ?? "story"} aria-label={heading(unit.pageId, n)} className="space-y-4">
            {units.length > 1 && <h3 className="font-display text-xs font-medium uppercase tracking-wide text-ink-400">{heading(unit.pageId, n)}</h3>}
            {unit.lines.map((line, index) => (
              <div key={line.id} className="space-y-1.5">
                {langs.map((lang) => (
                  <LineRow key={lang} project={project} unit={unit} line={line} lang={lang} lead={lang === lead} index={index} readOnly={readOnly} />
                ))}
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}

function LineRow({
  project,
  unit,
  line,
  lang,
  lead,
  index,
  readOnly,
}: {
  project: Project;
  unit: TranslateUnit;
  line: StoryLine;
  lang: BookLanguageId;
  lead: boolean;
  index: number;
  readOnly: boolean;
}) {
  const t = useGuideT("languages");
  const language = getBookLanguage(lang);
  const book = line.text[lang];
  const [draft, setDraft] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  // Only the lines that changed are written again, and not in the language the change was made in.
  const followFrom = useLanguageFollow((s) => s.updating[project.id]?.[followLineKey(unit.pageId, line.id)]);
  const writing = useBookLanguages((s) => s.writing[project.id]?.includes(lang) ?? false);
  // A change made in another language rewrites the main one's line too.
  const updating = (!lead && writing) || (followFrom !== undefined && followFrom !== lang);
  const explained = useLanguageView((s) => s.explained[project.id]?.includes(lang) ?? false);
  const says = useBookLanguages((s) => (explained ? saysFor(s, project.id, lang, line.id, book) : null));
  const hand = !lead && line.made?.[lang]?.hand === true;

  // A new text from the book (a follow-up, Undo) replaces the draft once the parent stopped typing.
  useEffect(() => {
    if (draft !== null && stored(draft) === (book ?? "")) setDraft(null);
  }, [book, draft]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const commit = (text: string) => {
    window.clearTimeout(timer.current);
    const before = useProjectsStore.getState().current();
    if (!before || before.id !== project.id) return;
    const current = before;
    const leadNow = leadLanguageOf(current.config);
    void useProjectsStore
      .getState()
      .patchCurrent((latest) =>
        withLineTexts(latest, [
          {
            pageId: unit.pageId,
            lineId: line.id,
            lang,
            text: stored(text),
            by: "reader",
            ...(lang === leadNow ? {} : { from: findLine(latest, unit.pageId, line.id)?.text[leadNow] ?? "" }),
          },
        ]),
      )
      .then(() => {
        const after = useProjectsStore.getState().current();
        if (after && after !== before) {
          useBookHistory.getState().recordPlan({ projectId: after.id, source: "editor", label: `Edited the ${language.englishName}`, before, after });
        }
      });
  };

  return (
    <div className="group/line -mx-1 flex items-start gap-2.5 rounded-md px-1 transition-colors focus-within:bg-white/70">
      <span
        title={hand ? t("handFix") : language.endonym}
        className={cn(
          "mt-1.5 inline-flex h-5 min-w-7 shrink-0 items-center justify-center rounded-md px-1 font-display text-xs font-medium",
          lead ? "bg-ink-900/[0.06] text-ink-700" : "bg-ink-900/[0.04] text-ink-400",
          hand && "ring-1 ring-inset ring-ink-300",
        )}
      >
        {languageTag(lang)}
      </span>
      <div className="min-w-0 flex-1">
        <AutoTextarea
          value={draft ?? shown(book)}
          readOnly={readOnly}
          lang={lang}
          dir={language.direction}
          minRows={1}
          aria-label={t("editLine", { language: language.endonym, n: index + 1 })}
          className={lead ? "text-ink-900" : PAGE_TEXT_SOFT}
          onChange={(event) => {
            if (readOnly) return;
            const text = event.target.value;
            setDraft(text);
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => commit(text), COMMIT_MS);
          }}
          onBlur={() => {
            if (draft !== null && stored(draft) !== (book ?? "")) commit(draft);
          }}
        />
        {updating && (
          <span className="mt-0.5 inline-flex items-center gap-1.5 rounded-full bg-magic-50 px-2 py-0.5 text-xs font-medium text-magic-700">
            <motion.span aria-hidden className="size-1.5 rounded-full bg-magic-500" animate={{ opacity: [0.4, 1, 0.4] }} transition={workingBeat} />
            {t("updating")}
          </span>
        )}
        {says && (
          <motion.p initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0, transition: moveBase }} className="mt-0.5 text-xs italic text-ink-400">
            <span className="not-italic">{t("says")}</span> {says}
          </motion.p>
        )}
      </div>
    </div>
  );
}

function findLine(project: Project, pageId: string | null, lineId: string): StoryLine | undefined {
  return translateUnitsOf(project)
    .find((unit) => unit.pageId === pageId)
    ?.lines.find((line) => line.id === lineId);
}
