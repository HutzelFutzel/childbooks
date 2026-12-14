"use client";

/**
 * The book's languages as a row of chips (docs/MULTI_LANGUAGE.md, "Adding and
 * removing languages"): `Deutsch ★ · English · + Add`. The star is the main
 * language. A chip's menu makes it the main language, switches rhyme or "stay
 * close" (rhyming books only), shows what it says, writes it again or takes it
 * off; "+ Add" picks a language in its own name, and for a rhyming book asks
 * the one question about rhyme. At three languages "+" goes away.
 *
 * Every action is the same one the chat's skills run (`state/bookLanguageActions.ts`),
 * with the same Undo. A language being written shows the violet working pill,
 * and stops when it is done; chips come and go with the studio's presence
 * motion (docs/MOTION.md).
 */
import { COVER_WORDS } from "../../../../core/book/coverLanguages";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown, Eye, EyeOff, Plus, RefreshCw, Search, Star, X } from "lucide-react";
import { useLocale } from "next-intl";
import { enabledBookLanguages, getBookLanguage, type BookLanguageId } from "../../../../core/config/bookLanguages";
import { bookLanguagesOf, leadLanguageOf, MAX_BOOK_LANGUAGES, otherLanguagesOf } from "../../../../core/book/bookLanguages";
import { readStyleCard } from "../../../../core/book/styleCard";
import { translateUnitsOf } from "../../../../core/pipeline/lineTranslate";
import type { LanguageRhymeMode, Project } from "../../../../core/types";
import { useAppConfigStore } from "../../../../state/appConfigStore";
import { useBookHistory } from "../../../../state/bookHistory";
import { useBookLanguages, type LanguageActionResult } from "../../../../state/bookLanguageActions";
import { quietWrites } from "../../../../state/projectsStore";
import { Popover } from "../../../components/Popover";
import { useMediaQuery } from "../../../hooks/useMediaQuery";
import { cn } from "../../../lib/cn";
import { notify } from "../../../lib/notify";
import { useGuideT } from "../../intl";
import { exitFast, moveBase, workingBeat } from "../../motion";
import { LanguageSheet } from "../StoryLanguageMenu";
import { useLanguageView } from "../../../../state/languageView";
import { InkDot, InkSwatches, useChipInks } from "./LanguageInk";
import { LanguagesPitch } from "./LanguagesPitch";

/** Whether the book's main language rhymes: only then is "rhyme or stay close" a question. */
export function bookRhymes(project: Project): boolean {
  const lines = translateUnitsOf(project).filter((unit) => unit.pageId !== COVER_WORDS).flatMap((unit) => unit.lines);
  return readStyleCard(project.config, lines).card.rhymes;
}

/** Say how an action went: a refusal as a note, a removal with its Undo. */
function report(result: LanguageActionResult, projectId: string, undoLabel?: string): void {
  if (!result.ok) {
    notify.info(result.message);
    return;
  }
  const changeId = result.changeId;
  if (undoLabel && changeId) {
    notify.undoable(result.message, () => void quietWrites(() => useBookHistory.getState().undoEntry(projectId, changeId)), undoLabel);
  }
}

export function LanguageChips({ project, withLead = false }: { project: Project; withLead?: boolean }) {
  const t = useGuideT("languages");
  const lead = leadLanguageOf(project.config);
  const others = otherLanguagesOf(project.config);
  const writing = useBookLanguages((s) => s.writing[project.id]);
  const enabled = useAppConfigStore((s) => s.bookLanguages);
  const inBook = bookLanguagesOf(project.config);
  // "+" only while there is room and a language the studio offers that the book is not in yet. A drawn
  // book takes a language too: the pictures never change, the words go on the pages by the book's layout.
  const canAdd = inBook.length < MAX_BOOK_LANGUAGES && enabledBookLanguages(enabled).some((language) => !inBook.includes(language.id));
  const several = others.length > 0;
  const chipInks = useChipInks(project);

  return (
    <div role="group" aria-label={t("row")} className="flex flex-wrap items-center gap-1.5">
      <AnimatePresence initial={false} mode="popLayout">
        {(several || withLead) && (
          <motion.span
            key={lead}
            layout
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0, transition: moveBase }}
            exit={{ opacity: 0, transition: exitFast }}
          >
            {several ? (
              <LeadChip project={project} ink={chipInks.ink(lead)} />
            ) : (
              <span
                aria-label={t("mainStar", { language: getBookLanguage(lead).endonym })}
                className="inline-flex h-7 items-center gap-1 rounded-full bg-ink-900 px-2.5 text-xs font-medium text-white pointer-coarse:h-11"
              >
                {getBookLanguage(lead).endonym}
              </span>
            )}
          </motion.span>
        )}
        {others.map((lang) => (
          <motion.span
            key={lang}
            layout
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0, transition: moveBase }}
            exit={{ opacity: 0, transition: exitFast }}
          >
            <OtherChip project={project} lang={lang} writing={writing?.includes(lang) ?? false} ink={chipInks.ink(lang)} />
          </motion.span>
        ))}
        {canAdd && (
          <motion.span key="add" layout initial={{ opacity: 0 }} animate={{ opacity: 1, transition: moveBase }} exit={{ opacity: 0, transition: exitFast }}>
            <AddChip project={project} label={several ? t("addShort") : t("add")} />
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}

function ChipShell({ open, children, working }: { open: boolean; children: React.ReactNode; working?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium ring-1 transition pointer-coarse:h-11",
        working ? "bg-magic-50 text-magic-700 ring-magic-200" : "text-ink-700 ring-ink-200 group-hover:bg-ink-50 group-hover:ring-ink-300",
        "group-focus-visible:ring-2 group-focus-visible:ring-ink-400",
        open && "bg-ink-50 ring-ink-300",
      )}
    >
      {children}
    </span>
  );
}

function Menu({ trigger, children }: { trigger: (open: boolean) => React.ReactNode; children: (close: () => void) => React.ReactNode }) {
  const narrow = useMediaQuery("(max-width: 639px)");
  if (narrow) return <LanguageSheet trigger={trigger}>{children}</LanguageSheet>;
  return (
    <Popover align="start" panelClassName="w-[19rem] overflow-hidden p-0" trigger={trigger}>
      {children}
    </Popover>
  );
}

/** Change a language's color and say so; the change has its own Undo. */
function pickColor(project: Project, lang: BookLanguageId, color: string | null): void {
  void useBookLanguages.getState().setLanguageColor(lang, color).then((result) => {
    if (!result.ok) notify.info(result.message);
  });
}

function LeadChip({ project, ink }: { project: Project; ink: string }) {
  const t = useGuideT("languages");
  const lead = leadLanguageOf(project.config);
  const name = getBookLanguage(lead).endonym;
  return (
    <Menu
      trigger={(open) => (
        <span aria-label={t("mainStar", { language: name })} className="group inline-flex">
          <span
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-full bg-ink-900 px-2.5 text-xs font-medium text-white ring-ink-400 transition pointer-coarse:h-11",
              "group-hover:bg-ink-800 group-focus-visible:ring-2",
              open && "bg-ink-800",
            )}
          >
            <InkDot color={ink} className="ring-1 ring-white/60 rounded-full" />
            {name}
            <Star className="size-3 fill-current" aria-hidden />
          </span>
        </span>
      )}
    >
      {(close) => (
        <div className="p-1.5" role="menu" aria-label={t("menuFor", { language: name })}>
          <p className="px-3 pt-2 text-xs text-ink-500">{t("mainHint")}</p>
          <InkSwatches
            project={project}
            lang={lead}
            name={name}
            onPick={(color) => {
              close();
              pickColor(project, lead, color);
            }}
          />
        </div>
      )}
    </Menu>
  );
}

function OtherChip({ project, lang, writing, ink }: { project: Project; lang: BookLanguageId; writing: boolean; ink: string }) {
  const t = useGuideT("languages");
  const locale = useLocale();
  const name = getBookLanguage(lang).endonym;
  const actions = useBookLanguages.getState();
  const explaining = useBookLanguages((s) => s.explaining[project.id]?.includes(lang) ?? false);
  const explained = useLanguageView((s) => s.explained[project.id]?.includes(lang) ?? false);
  const rhymes = useMemo(() => bookRhymes(project), [project]);
  const mode: LanguageRhymeMode = project.config.languages?.rhyme?.[lang] ?? "rhyme";

  const item = "flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm text-ink-700 hover:bg-ink-50 focus-visible:bg-ink-50 focus-visible:outline-2 focus-visible:outline-ink-400";
  return (
    <Menu
      trigger={(open) => (
        <span aria-label={t("menuFor", { language: name })} className="group inline-flex">
          <ChipShell open={open} working={writing}>
            {writing ? (
              <>
                <motion.span aria-hidden className="size-1.5 rounded-full bg-magic-500" animate={{ opacity: [0.4, 1, 0.4] }} transition={workingBeat} />
                <span>{name}</span>
                <span className="sr-only">{t("writing")}</span>
              </>
            ) : (
              <>
                <InkDot color={ink} />
                <span>{name}</span>
                <ChevronDown className={cn("size-3 text-ink-400 transition-transform", open && "rotate-180")} aria-hidden />
              </>
            )}
          </ChipShell>
        </span>
      )}
    >
      {(close) => (
        <div className="p-1.5" role="menu" aria-label={t("menuFor", { language: name })}>
          <button
            type="button"
            role="menuitem"
            data-row
            className={item}
            onClick={() => {
              close();
              void actions.makeLead(lang).then((result) => report(result, project.id));
            }}
          >
            <Star className="size-4 text-ink-400" aria-hidden />
            {t("makeMain")}
          </button>
          {rhymes && (
            <button
              type="button"
              role="menuitem"
              data-row
              className={item}
              onClick={() => {
                close();
                void actions.setRhymeMode(lang, mode === "rhyme" ? "close" : "rhyme").then((result) => report(result, project.id));
              }}
            >
              <RefreshCw className="size-4 text-ink-400" aria-hidden />
              {mode === "rhyme" ? t("rhymeOff") : t("rhymeOn", { language: name })}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            data-row
            className={item}
            onClick={() => {
              close();
              const view = useLanguageView.getState();
              if (explained) return view.setExplained(project.id, lang, false);
              view.setExplained(project.id, lang, true);
              void actions.explain(lang, locale).then((result) => {
                if (!result.ok) notify.info(result.message);
              });
            }}
          >
            {explained ? <EyeOff className="size-4 text-ink-400" aria-hidden /> : <Eye className="size-4 text-ink-400" aria-hidden />}
            {explaining ? t("explaining") : explained ? t("hideWhatItSays") : t("whatItSays")}
          </button>
          <button
            type="button"
            role="menuitem"
            data-row
            className={item}
            onClick={() => {
              close();
              void actions.writeLanguage(lang).then((result) => report(result, project.id));
            }}
          >
            <RefreshCw className="size-4 text-ink-400" aria-hidden />
            {t("writeAgain")}
          </button>
          <div className="my-1 h-px bg-ink-100" />
          <InkSwatches
            project={project}
            lang={lang}
            name={name}
            onPick={(color) => {
              close();
              pickColor(project, lang, color);
            }}
          />
          <div className="my-1 h-px bg-ink-100" />
          <button
            type="button"
            role="menuitem"
            data-row
            className={cn(item, "text-danger-700")}
            onClick={() => {
              close();
              void actions.removeLanguage(lang).then((result) =>
                report(result.ok ? { ...result, message: t("removed", { language: name }) } : result, project.id, "Undo"),
              );
            }}
          >
            <X className="size-4" aria-hidden />
            {t("remove", { language: name })}
          </button>
        </div>
      )}
    </Menu>
  );
}

function AddChip({ project, label }: { project: Project; label: string }) {
  return (
    <Menu
      trigger={(open) => (
        <span aria-label={label} className="group inline-flex">
          <ChipShell open={open}>
            <Plus className="size-3.5 text-ink-500" aria-hidden />
            <span>{label}</span>
          </ChipShell>
        </span>
      )}
    >
      {(close) => <AddPanel project={project} onDone={close} />}
    </Menu>
  );
}

function AddPanel({ project, onDone }: { project: Project; onDone: () => void }) {
  const t = useGuideT("languages");
  const config = useAppConfigStore((s) => s.bookLanguages);
  const [query, setQuery] = useState("");
  const [asking, setAsking] = useState<BookLanguageId | null>(null);
  const rhymes = useMemo(() => bookRhymes(project), [project]);
  const inBook = bookLanguagesOf(project.config);
  // The book's first extra language: the panel says what more languages do before the list.
  const first = inBook.length === 1;
  const fold = (text: string) => text.toLocaleLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const choices = enabledBookLanguages(config)
    .filter((language) => !inBook.includes(language.id))
    .filter((language) => !query.trim() || [language.endonym, language.englishName, language.id].some((name) => fold(name).includes(fold(query.trim()))));

  const add = (lang: BookLanguageId, rhyme?: LanguageRhymeMode) => {
    onDone();
    void useBookLanguages.getState().addLanguage(lang, rhyme ? { rhyme } : {}).then((result) => report(result, project.id));
  };

  if (asking) {
    const name = getBookLanguage(asking).endonym;
    const option = "flex w-full flex-col gap-0.5 rounded-2xl px-3 py-2.5 text-left ring-1 ring-ink-200 hover:bg-ink-50 hover:ring-ink-300 focus-visible:outline-2 focus-visible:outline-ink-400";
    return (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0, transition: moveBase }} className="space-y-2 p-3">
        <p className="text-sm font-medium text-ink-900">{t("rhymeQuestion", { language: name })}</p>
        <button type="button" data-row className={option} onClick={() => add(asking, "rhyme")}>
          <span className="text-sm font-medium text-ink-900">{t("rhymeYes")}</span>
          <span className="text-xs text-ink-500">{t("rhymeYesHint")}</span>
        </button>
        <button type="button" data-row className={option} onClick={() => add(asking, "close")}>
          <span className="text-sm font-medium text-ink-900">{t("rhymeNo")}</span>
          <span className="text-xs text-ink-500">{t("rhymeNoHint")}</span>
        </button>
      </motion.div>
    );
  }

  return (
    <div className={cn("flex flex-col", first ? "max-h-[36rem]" : "max-h-[26rem]")}>
      <div className={cn("space-y-2 p-3 pb-2", first && "overflow-y-auto")}>
        <p className="text-sm font-medium text-ink-900">{first ? t("pitch.title") : t("addTitle")}</p>
        {first ? <LanguagesPitch /> : <p className="text-xs text-ink-500">{t("addHint")}</p>}
        <label className="flex h-9 items-center gap-2 rounded-xl px-2.5 ring-1 ring-ink-200 focus-within:ring-2 focus-within:ring-ink-400">
          <Search className="size-3.5 text-ink-400" aria-hidden />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("search")}
            aria-label={t("search")}
            className="w-full bg-transparent text-sm text-ink-900 placeholder:text-ink-400 focus:outline-none"
          />
        </label>
      </div>
      <ul className="overflow-y-auto px-1.5 pb-1.5" role="listbox" aria-label={t("addTitle")}>
        {choices.map((language) => (
          <li key={language.id}>
            <button
              type="button"
              role="option"
              aria-selected={false}
              data-row
              onClick={() => (rhymes ? setAsking(language.id) : add(language.id))}
              className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-sm text-ink-800 hover:bg-ink-50 focus-visible:bg-ink-50 focus-visible:outline-2 focus-visible:outline-ink-400"
            >
              <span>{language.endonym}</span>
              <span className="text-xs text-ink-400">{language.regionShort}</span>
            </button>
          </li>
        ))}
        {choices.length === 0 && query.trim() && <li className="px-3 py-2.5 text-sm text-ink-500">{t("noMatch", { query })}</li>}
      </ul>
    </div>
  );
}

/** The marker that a language is up to date, for the checks. */
export function CheckMark({ ok }: { ok: boolean }) {
  return ok ? <Check className="size-3.5 shrink-0 text-success-600" aria-hidden /> : <span aria-hidden className="mt-1 size-1.5 shrink-0 rounded-full bg-accent-500" />;
}
