"use client";

/**
 * A book's languages on its pages (docs/MULTI_LANGUAGE.md, "Pages, layouts and
 * print", "When a layout cannot hold the text"): the layout picker, and what
 * the pages need: which are too full (with the fixes that apply), and which
 * keep the parent's own arrangement (with "Lay out again").
 *
 * Every action is the one the chat's skills run (`setLanguageLayout`,
 * `moveLine`, through `state/bookLanguageActions.ts`), with the same Undo.
 * A layout the book cannot hold is shown with its reason, never offered
 * silently; the one that fits is suggested only when the chosen one cannot.
 */
import { useMemo } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, BookText, Check, ChevronDown, Columns2, Info, LayoutList, Rows3, Type } from "lucide-react";
import { useLocale } from "next-intl";
import { bookLanguagesOf, isMultiLanguage } from "../../../../core/book/bookLanguages";
import { fontGaps } from "../../../../core/book/bookFonts";
import { coverLanguagesOf } from "../../../../core/book/coverLanguages";
import { getBookLanguage } from "../../../../core/config/bookLanguages";
import { useAppConfigStore } from "../../../../state/appConfigStore";
import { nearestCoveringFont } from "../../../typography/fonts";
import { isLayoutOwned, LANGUAGE_LAYOUTS, languageLayoutOf, layoutLimit, layoutThatFits, type LayoutFacts } from "../../../../core/book/languageLayout";
import { layoutFactsOf, overflowingPages } from "../../../../core/book/pageOverflow";
import { pageNumbersOf } from "../../../../core/book/languageChecks";
import { resolveAudienceProfile } from "../../../../core/config/audience";
import type { LanguageLayoutId, Project } from "../../../../core/types";
import { getCursor } from "../../../../core/versioning";
import { useBookLanguages, type LanguageActionResult } from "../../../../state/bookLanguageActions";
import { bookFitFor } from "../../../../state/chatPipeline";
import { useBookHistory } from "../../../../state/bookHistory";
import { quietWrites } from "../../../../state/projectsStore";
import { Button } from "../../../components/Button";
import { Popover } from "../../../components/Popover";
import { useMediaQuery } from "../../../hooks/useMediaQuery";
import { cn } from "../../../lib/cn";
import { notify } from "../../../lib/notify";
import { useStudio } from "../../../studio/StudioContext";
import { useGuideT } from "../../intl";
import { exitFast, moveBase } from "../../motion";
import { LanguageSheet } from "../StoryLanguageMenu";
import { ChipShell } from "./LanguageChips";

const ICONS: Record<LanguageLayoutId, typeof Rows3> = {
  paragraphs: LayoutList,
  sentences: Rows3,
  facing: Columns2,
  "main-subtitle": Type,
};

function report(result: LanguageActionResult, projectId: string): void {
  if (!result.ok) {
    notify.info(result.message);
    return;
  }
  const changeId = result.changeId;
  if (changeId) notify.undoable(result.message, () => void quietWrites(() => useBookHistory.getState().undoEntry(projectId, changeId)));
}

function useFacts(project: Project): LayoutFacts {
  return useMemo(() => layoutFactsOf(project, resolveAudienceProfile(project.config.ageRangeId).maxMonths), [project]);
}

/**
 * One thing the pages need, laid out like the language checks above it: a 16px icon
 * column, then the words and their buttons on a row as tall as the buttons.
 */
const ROW = "flex items-start gap-2 text-xs";
const ROW_BODY = "flex min-h-8 min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1";

function RowIcon({ tone }: { tone: "warn" | "info" }) {
  const Icon = tone === "warn" ? AlertTriangle : Info;
  return (
    <span aria-hidden className="grid h-8 w-4 shrink-0 place-items-center">
      <Icon className={cn("size-3.5", tone === "warn" ? "text-danger-600" : "text-ink-400")} />
    </span>
  );
}

/** The layout picker: the four arrangements, each with what it is for, and why one cannot hold this book. */
export function LanguageLayoutPicker({ project }: { project: Project }) {
  const t = useGuideT("languages");
  const narrow = useMediaQuery("(max-width: 639px)");
  const facts = useFacts(project);
  const current = languageLayoutOf(project.config);
  const better = layoutLimit(current, facts) ? layoutThatFits(facts, current) : null;
  const cover = coverLanguagesOf(project);
  const Icon = ICONS[current];

  const trigger = (open: boolean) => (
    <ChipShell open={open}>
      <Icon className="size-3.5" aria-hidden />
      <span>
        <span className="sr-only sm:not-sr-only">{t("layout")}: </span>
        {t(`layouts.${current}`)}
      </span>
      <ChevronDown className={cn("size-3 text-ink-400 transition-transform", open && "rotate-180")} aria-hidden />
    </ChipShell>
  );

  const body = (close: () => void) => (
    <div className="p-1.5" role="menu" aria-label={t("layoutFor")}>
      <p className="px-3 pb-1 pt-2 text-xs font-medium text-ink-500">{t("layoutFor")}</p>
      {LANGUAGE_LAYOUTS.map((layout) => {
        const limit = layoutLimit(layout, facts);
        const ItemIcon = ICONS[layout];
        const chosen = layout === current;
        return (
          <button
            key={layout}
            type="button"
            role="menuitemradio"
            aria-checked={chosen}
            disabled={Boolean(limit) && !chosen}
            onClick={() => {
              close();
              if (!chosen) void useBookLanguages.getState().setLayout(layout).then((result) => report(result, project.id));
            }}
            className="flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm text-ink-700 hover:bg-ink-50 focus-visible:bg-ink-50 focus-visible:outline-2 focus-visible:outline-ink-400 disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:bg-transparent pointer-coarse:min-h-11"
          >
            <ItemIcon className="mt-0.5 size-4 shrink-0 text-ink-500" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{t(`layouts.${layout}`)}</span>
              <span className="block text-xs text-ink-500">{limit ? t(`limits.${limit}`) : t(`layoutHints.${layout}`)}</span>
            </span>
            {chosen && <Check className="mt-0.5 size-4 shrink-0 text-ink-700" aria-hidden />}
          </button>
        );
      })}
      {better && (
        <p className="mx-3 mb-2 mt-1 rounded-xl bg-accent-50 px-3 py-2 text-xs text-ink-700">
          {t("fitsBetter", { layout: t(`layouts.${better}`) })}
        </p>
      )}
      <div className="mx-3 my-1 h-px bg-ink-100" />
      <p className="px-3 pb-1 pt-2 text-xs font-medium text-ink-500">{t("coverFor")}</p>
      {(["all", "lead"] as const).map((choice) => {
        const chosen = cover === choice;
        return (
          <button
            key={choice}
            type="button"
            role="menuitemradio"
            aria-checked={chosen}
            onClick={() => {
              close();
              if (!chosen) void useBookLanguages.getState().setCoverLanguages(choice).then((result) => report(result, project.id));
            }}
            className="flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm text-ink-700 hover:bg-ink-50 focus-visible:bg-ink-50 focus-visible:outline-2 focus-visible:outline-ink-400 pointer-coarse:min-h-11"
          >
            <BookText className="mt-0.5 size-4 shrink-0 text-ink-500" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{t(choice === "all" ? "coverAll" : "coverLead")}</span>
              <span className="block text-xs text-ink-500">{t(choice === "all" ? "coverAllHint" : "coverLeadHint")}</span>
            </span>
            {chosen && <Check className="mt-0.5 size-4 shrink-0 text-ink-700" aria-hidden />}
          </button>
        );
      })}
    </div>
  );

  if (narrow) return <LanguageSheet trigger={trigger}>{body}</LanguageSheet>;
  return (
    <Popover align="start" panelClassName="w-[21rem] overflow-hidden p-0" trigger={trigger}>
      {body}
    </Popover>
  );
}

/**
 * What the pages need, once they exist: the pages that are too full (each with
 * its fixes), the pages the parent arranged (with "Lay out again"), and the
 * layout that fits when the chosen one cannot hold the book. Nothing when all is well.
 */
export function LanguagePages({ project }: { project: Project }) {
  const t = useGuideT("languages");
  const locale = useLocale();
  const { pages } = useStudio();
  const facts = useFacts(project);
  const current = languageLayoutOf(project.config);
  const aspects = useMemo(() => new Map(pages.map((page) => [page.id, page.aspect] as const)), [pages]);
  const overflow = useMemo(() => overflowingPages(project, facts, (id) => aspects.get(id)) ?? [], [project, aspects, facts]);
  const arranged = useMemo(() => {
    const doc = project.screenplay ? getCursor(project.screenplay).content : null;
    const ids = (doc?.spreads ?? []).filter((spread) => spread.lines && project.design?.pages[spread.id] && !isLayoutOwned(project.design.pages[spread.id])).map((spread) => spread.id);
    return { ids, numbers: pageNumbersOf(project, ids) };
  }, [project]);
  const languagePolicy = useAppConfigStore((state) => state.bookLanguages);
  const gaps = useMemo(
    () =>
      fontGaps(project).flatMap((gap) => {
        const nearest = nearestCoveringFont(gap.family, bookLanguagesOf(project.config), languagePolicy);
        return nearest ? [{ ...gap, nearest: nearest.family }] : [];
      }),
    [project, languagePolicy],
  );
  // Before a page is drawn, the book's pages and text size answer for room (one line above, `BookFitNotice`):
  // the page-by-page fixes and layout tips only come once the pages cannot move, or when nothing else is offered.
  const bookWide = Boolean(bookFitFor(project)?.ask);
  const limit = layoutLimit(current, facts);
  const better = limit && !bookWide ? layoutThatFits(facts, current) : null;
  const actions = useBookLanguages.getState();
  if (!isMultiLanguage(project.config) || !project.design) return null;
  const list = (numbers: number[]) => new Intl.ListFormat(locale, { type: "conjunction" }).format(numbers.map(String));

  return (
    <ul className="space-y-1.5 empty:hidden" aria-live="polite" aria-label={t("pagesTitle")}>
      <AnimatePresence initial={false}>
        {better && (
          <motion.li key="better" layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0, transition: moveBase }} exit={{ opacity: 0, transition: exitFast }} className={ROW}>
            <RowIcon tone="info" />
            <span className={ROW_BODY}>
              <span className="text-ink-600">{t("fitsBetter", { layout: t(`layouts.${better}`) })}</span>
              <Button size="xs" variant="secondary" onClick={() => void actions.setLayout(better).then((result) => report(result, project.id))}>
                {t("useIt")}
              </Button>
            </span>
          </motion.li>
        )}
        {gaps.map((gap) => (
          <motion.li
            key={`font:${gap.family}`}
            layout
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0, transition: moveBase }}
            exit={{ opacity: 0, transition: exitFast }}
            className={ROW}
          >
            <RowIcon tone="warn" />
            <span className={ROW_BODY}>
              <span className="font-medium text-danger-700">
                {t("fontGap", { font: gap.family, languages: new Intl.ListFormat(locale, { type: "conjunction" }).format(gap.langs.map((lang) => getBookLanguage(lang).endonym)) })}
              </span>
              <Button size="xs" variant="secondary" onClick={() => void actions.switchFont(gap.family, gap.nearest).then((result) => report(result, project.id))}>
                {t("switchTo", { font: gap.nearest })}
              </Button>
            </span>
          </motion.li>
        ))}
        {(bookWide ? [] : overflow).map((page) => (
          <motion.li
            key={page.pageId}
            layout
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0, transition: moveBase }}
            exit={{ opacity: 0, transition: exitFast }}
            className={ROW}
          >
            <RowIcon tone="warn" />
            <span className={ROW_BODY}>
              <span className="font-medium text-danger-700" title={t("tooFullHint")}>
                {t("tooFull", { page: page.number })}
              </span>
              {page.fixes.map((fix) =>
                fix.kind === "smaller" ? (
                  <Button key="smaller" size="xs" variant="secondary" onClick={() => void actions.smallerWords(page.pageId, fix.toPct).then((result) => report(result, project.id))}>
                    {t("smaller")}
                  </Button>
                ) : (
                  <Button key={fix.layout} size="xs" variant="secondary" onClick={() => void actions.setLayout(fix.layout).then((result) => report(result, project.id))}>
                    {t("tryLayout", { layout: t(`layouts.${fix.layout}`) })}
                  </Button>
                ),
              )}
            </span>
          </motion.li>
        ))}
        {arranged.numbers.length > 0 && (
          <motion.li key="arranged" layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0, transition: moveBase }} exit={{ opacity: 0, transition: exitFast }} className={ROW}>
            <RowIcon tone="info" />
            <span className={ROW_BODY}>
              <span className="text-ink-500">{t("arranged", { count: arranged.numbers.length, list: list(arranged.numbers) })}</span>
              <Button size="xs" variant="ghost" onClick={() => void actions.layOutAgain(arranged.ids).then((result) => report(result, project.id))}>
                {t("layOutAgain")}
              </Button>
            </span>
          </motion.li>
        )}
      </AnimatePresence>
    </ul>
  );
}
