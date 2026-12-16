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
 * A new line starts with Enter at the end of a line, or "Add a line": an empty
 * row whose tag picks the language it is written in (the row's own language
 * first). It becomes a line of the story when it is left or Enter is pressed;
 * the other languages, the main one included, are then written from it
 * (`docs/MULTI_LANGUAGE.md`, "New lines").
 *
 * Above the lines, the checks in plain words per language; under a line, what
 * it says, when the parent asked for it; on a line being rewritten, the violet
 * working pill until it is done.
 */
import { COVER_WORDS } from "../../../../core/book/coverLanguages";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Plus } from "lucide-react";
import { motion } from "framer-motion";
import { useLocale } from "next-intl";
import { getBookLanguage, type BookLanguageId } from "../../../../core/config/bookLanguages";
import { bookLanguagesOf, languageTag, leadLanguageOf, otherLanguagesOf } from "../../../../core/book/bookLanguages";
import { languageStatus, plainChecks, type CheckPart } from "../../../../core/book/languageChecks";
import { withLineTexts } from "../../../../core/book/languageEdits";
import { pageNumberOf } from "../../../../core/book/pageRefs";
import { SOFT_BREAK, isWaiting, plainLine } from "../../../../core/book/storyLines";
import { translateUnitsOf, type TranslateUnit } from "../../../../core/pipeline/lineTranslate";
import type { Project, StoryLine } from "../../../../core/types";
import { useBookHistory } from "../../../../state/bookHistory";
import { saysFor, useBookLanguages } from "../../../../state/bookLanguageActions";
import { followLineKey, useLanguageFollow, writeWaitingLines } from "../../../../state/languageFollow";
import { useProjectsStore } from "../../../../state/projectsStore";
import { segmentItemCompact, segmentThumb, segmentTrack } from "../../../layout/chrome";
import { cn } from "../../../lib/cn";
import { useGuideT } from "../../intl";
import { moveBase, workingBeat } from "../../motion";
import { AutoTextarea } from "../story/StoryEditPage";
import { PAGE_COLUMN, PAGE_TEXT_SOFT } from "../story/pageStyle";
import { CheckMark } from "./LanguageChips";
import { useLanguageView } from "../../../../state/languageView";
import { Button } from "../../../components/Button";
import { notify } from "../../../lib/notify";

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

/** Where a new line is being written: after which line of which page, in which language. */
interface NewLineSpot {
  pageId: string | null;
  after: string | null;
  lang: BookLanguageId;
  /** A new row each time, so a second new line starts empty. */
  key: number;
}

export function LanguageLines({ project, readOnly }: { project: Project; readOnly: boolean }) {
  const t = useGuideT("languages");
  const lead = leadLanguageOf(project.config);
  const show = useLanguageView((s) => s.show[project.id] ?? "all");
  const units = translateUnitsOf(project);
  const langs = show === "all" ? bookLanguagesOf(project.config) : [show];
  const [spot, setSpot] = useState<NewLineSpot | null>(null);
  const heading = (pageId: string | null, n: number | null) =>
    pageId === COVER_WORDS ? t("coverHeading") : n ? t("pageHeading", { n }) : t("storyHeading");
  const openAt = (pageId: string | null, after: string | null, lang: BookLanguageId) =>
    setSpot((was) => ({ pageId, after, lang: show === "all" ? lang : show, key: (was?.key ?? 0) + 1 }));
  const newRow = (unit: TranslateUnit, after: string | null) =>
    spot && !readOnly && spot.pageId === unit.pageId && spot.after === after ? (
      <NewLineRow
        key={spot.key}
        project={project}
        spot={spot}
        onLang={(lang) => setSpot((was) => (was ? { ...was, lang } : was))}
        onDone={(next) => setSpot((was) => (next && was ? { ...was, after: next, key: was.key + 1 } : null))}
      />
    ) : null;

  return (
    <div className={cn(PAGE_COLUMN, "space-y-8 pb-10")}>
      {units.map((unit) => {
        const n = unit.pageId ? pageNumberOf(project, unit.pageId) : null;
        // The cover's title and subtitle are not story lines: no new line there.
        const canAdd = !readOnly && unit.pageId !== COVER_WORDS;
        return (
          <section key={unit.pageId ?? "story"} aria-label={heading(unit.pageId, n)} className="space-y-4">
            {units.length > 1 && <h3 className="font-display text-xs font-medium uppercase tracking-wide text-ink-400">{heading(unit.pageId, n)}</h3>}
            {newRow(unit, null)}
            {unit.lines.map((line, index) => (
              <div key={line.id} className="space-y-4">
                <div className="group/lines relative space-y-1.5">
                  {langs.map((lang) => (
                    <LineRow
                      key={lang}
                      project={project}
                      unit={unit}
                      line={line}
                      lang={lang}
                      lead={lang === lead}
                      index={index}
                      readOnly={readOnly}
                      onNewLine={canAdd ? (from) => openAt(unit.pageId, line.id, from) : undefined}
                    />
                  ))}
                  {canAdd && (
                    // Between two lines, on hover: a new line right here (touch uses Enter or "Add a line").
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label={t("addLineHere")}
                      title={t("addLineHere")}
                      onClick={() => openAt(unit.pageId, line.id, line.waiting && !plainLine(line.text[lead]) ? line.waiting : lead)}
                      className="absolute -bottom-4 -left-10 hidden opacity-0 transition-opacity group-hover/lines:opacity-100 focus-visible:opacity-100 pointer-fine:inline-flex"
                    >
                      <Plus aria-hidden className="size-3.5" />
                    </Button>
                  )}
                </div>
                {newRow(unit, line.id)}
              </div>
            ))}
            {canAdd && (
              <Button
                variant="ghost"
                size="xs"
                leftIcon={<Plus aria-hidden className="size-3.5" />}
                onClick={() => openAt(unit.pageId, unit.lines.at(-1)?.id ?? null, lead)}
                className="-ml-2"
              >
                {t("addLine")}
              </Button>
            )}
          </section>
        );
      })}
    </div>
  );
}

/**
 * An empty row for a new line: its tag is a choice of the book's languages
 * (one tap switches before or while typing), and the words become a line of
 * the story when the row is left or Enter is pressed at its end. Esc, or
 * leaving it empty, takes it away.
 */
function NewLineRow({
  project,
  spot,
  onLang,
  onDone,
}: {
  project: Project;
  spot: NewLineSpot;
  onLang: (lang: BookLanguageId) => void;
  /** Done: with a line id, the next new row starts after that line. */
  onDone: (next?: string) => void;
}) {
  const t = useGuideT("languages");
  const all = bookLanguagesOf(project.config);
  const language = getBookLanguage(spot.lang);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const row = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    field.current?.focus();
  }, []);

  const save = async (more: boolean) => {
    if (saving.current) return;
    const words = stored(text).trim();
    if (!plainLine(words)) {
      onDone();
      return;
    }
    saving.current = true;
    setBusy(true);
    const result = await useBookLanguages.getState().insertLine({ pageId: spot.pageId, after: spot.after, lang: spot.lang, text: words });
    setBusy(false);
    if (!result.ok) {
      saving.current = false;
      notify.info(result.message);
      return;
    }
    onDone(more ? result.lineId : undefined);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      saving.current = true;
      onDone();
      return;
    }
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    const el = event.currentTarget;
    if (el.selectionStart !== el.value.length || el.selectionEnd !== el.value.length) return;
    event.preventDefault();
    void save(true);
  };

  return (
    <motion.div
      ref={row}
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0, transition: moveBase }}
      className="-mx-1 flex items-start gap-2.5 rounded-md bg-white/70 px-1"
      onBlur={(event) => {
        // Moving between the language tags and the field stays in the row.
        if (event.relatedTarget instanceof Node && row.current?.contains(event.relatedTarget)) return;
        void save(false);
      }}
    >
      <div role="radiogroup" aria-label={t("newLineLanguage")} className="mt-1.5 flex shrink-0 flex-col gap-1">
        {all.map((lang) => {
          const chosen = lang === spot.lang;
          return (
            <button
              key={lang}
              type="button"
              role="radio"
              aria-checked={chosen}
              aria-label={getBookLanguage(lang).endonym}
              title={getBookLanguage(lang).endonym}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onLang(lang);
                field.current?.focus();
              }}
              className={cn(
                "inline-flex h-5 min-w-7 items-center justify-center rounded-md px-1 font-display text-xs font-medium transition-colors pointer-coarse:h-11 pointer-coarse:min-w-11",
                chosen ? "bg-ink-900 text-white" : "bg-ink-900/[0.04] text-ink-400 hover:text-ink-700",
              )}
            >
              {languageTag(lang)}
            </button>
          );
        })}
      </div>
      <div className="min-w-0 flex-1">
        <AutoTextarea
          ref={field}
          value={text}
          readOnly={busy}
          lang={spot.lang}
          dir={language.direction}
          minRows={1}
          aria-label={t("newLineIn", { language: language.endonym })}
          placeholder={t("newLinePlaceholder", { language: language.endonym })}
          className={spot.lang === leadLanguageOf(project.config) ? "text-ink-900" : PAGE_TEXT_SOFT}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
    </motion.div>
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
  onNewLine,
}: {
  project: Project;
  unit: TranslateUnit;
  line: StoryLine;
  lang: BookLanguageId;
  lead: boolean;
  index: number;
  readOnly: boolean;
  /** Enter at the end of the line: a new line after it, starting in this row's language. */
  onNewLine?: (lang: BookLanguageId) => void;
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
  const leadLang = leadLanguageOf(project.config);
  // A new line started in another language, not written in this one yet and not being written now.
  const notWritten = isWaiting(line, leadLang) && line.waiting !== lang && !plainLine(book) && !updating;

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
          onKeyDown={(event) => {
            // Enter at the very end of a line starts a new line; inside it (or with Shift) it stays a soft break.
            if (readOnly || !onNewLine || event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            const el = event.currentTarget;
            if (el.selectionStart !== el.value.length || el.selectionEnd !== el.value.length) return;
            event.preventDefault();
            if (draft !== null && stored(draft) !== (book ?? "")) commit(draft);
            onNewLine(lang);
          }}
        />
        {notWritten && (
          <span className="mt-0.5 inline-flex flex-wrap items-center gap-x-2 text-xs text-ink-500">
            {t("notWrittenYet", { language: language.endonym })}
            {!readOnly && (
              <Button variant="ghost" size="xs" onClick={() => writeWaitingLines(project.id)} className="-my-1">
                {t("tryAgain")}
              </Button>
            )}
          </span>
        )}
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
