"use client";

/**
 * The language chip beside the title: the language the story is written in,
 * and the way to translate it.
 *
 * The chip says so (`文A English · US`), and the menu is in two parts: the
 * story's language, with its regions as chips (another region adapts spelling
 * and words), and "Translate to" with every other language. A language is
 * named in its own words, never by a flag; flags only mark regions, where they
 * mean a place. A language with several regions opens on the likely one, so a
 * translation is one tap more, never a submenu.
 *
 * Before the story exists a pick just sets the language ("Write in"). Once it
 * is written a pick translates it: the same people, plot and tone in new words
 * (the `setBookLanguage` skill, the same one the chat uses, so both ask and undo
 * the same way). A language already written is kept, so switching back is
 * instant and free, and the menu says so. It stays open until the pages are
 * drawn; after that, or while the story is being written or translated, it is
 * only a label.
 *
 * Advanced, but quiet: hovering a language shows its "Once upon a time…";
 * typing filters the list; ↑/↓ move between languages and ←/→ between regions;
 * on a phone the menu is a bottom sheet.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown, Languages, Search, X } from "lucide-react";
import {
  detectDefaultBookLanguage,
  enabledBookLanguages,
  getBookLanguage,
  type BookLanguageDefinition,
} from "../../../core/config/bookLanguages";
import {
  groupBookLanguages,
  groupMatches,
  languageCode,
  preferredVariant,
  type BookLanguageGroup,
} from "../../../core/config/bookLanguageGroups";
import { languageStatus, type LanguageStatus } from "../../../core/guide/storyVersions";
import type { Project } from "../../../core/types";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useChatStudio } from "../../../state/chatStudio";
import { resolveShipCountry, useShipCountryStore } from "../../../state/shipCountryStore";
import { Popover } from "../../components/Popover";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { cn } from "../../lib/cn";
import { useGuideT } from "../intl";
import { DURATION, EASE_EXIT, exitFast, moveBase } from "../motion";

export function StoryLanguageMenu({
  project,
  locked,
  busy,
}: {
  project: Project;
  /** The pages are drawn: the language is fixed. */
  locked: boolean;
  /** The story is being written or translated. */
  busy: boolean;
}) {
  const t = useGuideT("chrome");
  const config = useAppConfigStore((s) => s.bookLanguages);
  const current = getBookLanguage(project.config.contentLocale);
  const narrow = useMediaQuery("(max-width: 639px)");
  const groups = useMemo(() => groupBookLanguages(enabledBookLanguages(config)), [config]);
  // The region only says something when the language comes in more than one.
  const showRegion = (groups.find((group) => group.code === languageCode(current.id))?.variants.length ?? 1) > 1;

  const run = project.authoringState?.storyRun;
  const translatingTo =
    busy && run?.status === "running" && run.translating ? (run.targetLocale ? getBookLanguage(run.targetLocale) : null) : undefined;

  if (locked || busy) {
    if (translatingTo !== undefined) {
      return (
        <span
          aria-live="polite"
          className="inline-flex h-8 max-w-[16rem] items-center gap-1.5 rounded-full bg-magic-50 px-2.5 py-0 text-xs font-medium text-magic-700 ring-1 ring-magic-200 motion-safe:animate-pulse"
        >
          <Languages className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">
            {translatingTo ? t("storyLanguageTranslating", { language: translatingTo.endonym }) : t("storyLanguageTranslatingShort")}
          </span>
        </span>
      );
    }
    return (
      <span
        aria-label={t("storyLanguage", { language: current.endonym })}
        title={locked ? t("storyLanguageLocked") : current.endonym}
        className="inline-flex items-center gap-1.5 px-1 text-xs font-medium text-ink-500"
      >
        <Languages className="size-3.5 text-ink-400" aria-hidden />
        {current.endonym}
        {showRegion && <span className="text-ink-400">· {current.regionShort}</span>}
      </span>
    );
  }

  const chip = (open: boolean) => (
    <span
      aria-label={t("changeStoryLanguage")}
      title={t("changeStoryLanguage")}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full pl-2.5 pr-2 text-xs font-medium text-ink-700 ring-1 ring-ink-200 transition group-hover:bg-ink-50 group-hover:ring-ink-300 group-focus-visible:ring-2 group-focus-visible:ring-ink-400 pointer-coarse:h-11",
        open && "bg-ink-50 ring-ink-300",
      )}
    >
      <Languages className="size-3.5 text-ink-500" aria-hidden />
      <span>{current.endonym}</span>
      {showRegion && <span className="hidden text-ink-400 sm:inline">· {current.regionShort}</span>}
      <ChevronDown className={cn("size-3 text-ink-400 transition-transform", open && "rotate-180")} aria-hidden />
    </span>
  );

  if (narrow) return <LanguageSheet trigger={chip}>{(close) => <LanguagePanel project={project} groups={groups} onDone={close} />}</LanguageSheet>;

  return (
    <Popover align="end" panelClassName="w-[20rem] overflow-hidden p-0" trigger={chip}>
      {(close) => <LanguagePanel project={project} groups={groups} onDone={close} />}
    </Popover>
  );
}

function LanguagePanel({ project, groups, onDone }: { project: Project; groups: BookLanguageGroup[]; onDone: () => void }) {
  const t = useGuideT("chrome");
  const config = useAppConfigStore((s) => s.bookLanguages);
  const current = getBookLanguage(project.config.contentLocale);
  const written = project.config.storyText.trim().length > 0;
  const status = (id: string): LanguageStatus => (written ? languageStatus(project, id) : id === current.id ? "here" : "none");
  const likely = useMemo(() => detectDefaultBookLanguage(config, resolveShipCountry(useShipCountryStore.getState())), [config]);

  const currentCode = languageCode(current.id);
  // The book's language, even when it has since been switched off: it is what the story is in.
  const own: BookLanguageGroup = groups.find((group) => group.code === currentCode) ?? {
    code: currentCode,
    endonym: current.endonym,
    englishName: current.englishName,
    variants: [current],
  };
  const others = groups.filter((group) => group.code !== currentCode);

  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const find = useRef<HTMLInputElement>(null);
  const shownOwn = groupMatches(own, query);
  const shownOthers = others.filter((group) => groupMatches(group, query));
  // A search that leaves one language with regions opens it.
  const open = shownOthers.length === 1 && query ? shownOthers[0]!.code : expanded;

  useEffect(() => {
    if (query && document.activeElement !== find.current) find.current?.focus();
  }, [query]);

  const choose = (variant: BookLanguageDefinition, group: BookLanguageGroup) => {
    onDone();
    if (variant.id === current.id) return;
    const chat = useChatStudio.getState();
    const state = status(variant.id);
    const name = group.variants.length > 1 ? `${variant.endonym} (${variant.regionShort})` : variant.endonym;
    const tapKey = !written
      ? "writeStoryTap"
      : state === "current"
        ? "switchStoryTap"
        : group.code === currentCode
          ? "adaptStoryTap"
          : "translateStoryTap";
    void chat.tap(t(tapKey, { language: name }), () => chat.runSkill({ id: "setBookLanguage", args: { language: variant.id } }));
  };

  // ↑/↓ between languages, ←/→ between a language's regions; typing finds.
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const inFind = target === find.current;
    if (!inFind && event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey && event.key !== " ") {
      event.preventDefault();
      setQuery((q) => q + event.key);
      return;
    }
    const rows = [...(root.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])];
    const row = target.closest<HTMLElement>("[data-group]");
    const rowButton = row?.querySelector<HTMLElement>("[data-row]");
    const chips = [...(row?.querySelectorAll<HTMLElement>("[data-chip]") ?? [])];
    const at = rowButton ? rows.indexOf(rowButton) : -1;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      if (inFind) rows[step > 0 ? 0 : rows.length - 1]?.focus();
      else rows[Math.min(rows.length - 1, Math.max(0, at + step))]?.focus();
    } else if (!inFind && (event.key === "ArrowRight" || event.key === "ArrowLeft") && chips.length) {
      event.preventDefault();
      const chipAt = chips.indexOf(target);
      if (event.key === "ArrowRight") (chipAt < 0 ? chips.find((c) => c.dataset.preferred === "true") ?? chips[0] : chips[Math.min(chips.length - 1, chipAt + 1)])?.focus();
      else if (chipAt <= 0) rowButton?.focus();
      else chips[chipAt - 1]?.focus();
    }
  };

  const rowProps = (group: BookLanguageGroup, isOwn: boolean) => {
    const preferred = preferredVariant(group, { current: current.id, likely, status });
    return {
      group,
      isOwn,
      preferred,
      currentId: current.id,
      open: isOwn || open === group.code,
      status,
      onRow: () => {
        if (group.variants.length === 1) choose(group.variants[0]!, group);
        else if (!isOwn) {
          setExpanded((code) => (code === group.code ? null : group.code));
          // The likely region takes the focus, so ↵ translates.
          requestAnimationFrame(() =>
            root.current?.querySelector<HTMLElement>(`[data-group="${group.code}"] [data-preferred="true"]`)?.focus(),
          );
        }
      },
      onChoose: (variant: BookLanguageDefinition) => choose(variant, group),
    };
  };

  return (
    <div ref={root} onKeyDown={onKeyDown} className="flex max-h-[min(30rem,calc(100dvh-7rem))] flex-col">
      <AnimatePresence initial={false}>
        {query && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1, transition: moveBase }}
            exit={{ height: 0, opacity: 0, transition: exitFast }}
            className="shrink-0 overflow-hidden border-b border-ink-100"
          >
            <label className="flex h-9 items-center gap-2 px-3.5 pointer-coarse:h-11">
              <Search className="size-3.5 shrink-0 text-ink-400" aria-hidden />
              <input
                ref={find}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    setQuery("");
                    root.current?.querySelector<HTMLElement>("[data-row]")?.focus();
                  }
                }}
                aria-label={t("storyLanguageFind")}
                placeholder={t("storyLanguageFind")}
                className="min-w-0 flex-1 border-0 bg-transparent p-0 text-base text-ink-900 placeholder:text-ink-400 focus:outline-none focus:ring-0 sm:text-sm"
              />
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={t("storyLanguageClearFind")}
                className="grid size-6 shrink-0 place-items-center rounded-md text-ink-400 transition hover:bg-ink-50 hover:text-ink-700 focus-visible:outline-2 focus-visible:outline-ink-400 pointer-coarse:size-11"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </label>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5 [scrollbar-width:thin]">
        {shownOwn && (
          <>
            <SectionLabel>{t("storyLanguageSection")}</SectionLabel>
            <GroupRow {...rowProps(own, true)} />
          </>
        )}
        {shownOthers.length > 0 && (
          <>
            {shownOwn && <div aria-hidden className="mx-3 my-1 h-px bg-ink-100" />}
            <SectionLabel>{written ? t("storyLanguageTranslateTo") : t("storyLanguageWriteIn")}</SectionLabel>
            {shownOthers.map((group) => (
              <GroupRow key={group.code} {...rowProps(group, false)} />
            ))}
          </>
        )}
        {!shownOwn && shownOthers.length === 0 && (
          <p className="px-3 py-6 text-center text-sm text-ink-400">{t("storyLanguageNoMatch", { query })}</p>
        )}
      </div>

      {written && (
        <p className="shrink-0 border-t border-ink-100 bg-ink-50/40 px-3.5 py-2.5 text-xs leading-snug text-ink-500">
          {t("storyLanguageFooter")}
        </p>
      )}
    </div>
  );
}

/** A menu section's label: the same as the language chips' and layout menus'. */
function SectionLabel({ children }: { children: React.ReactNode }) {
  return <p className="px-3 pb-1 pt-2 text-xs font-medium text-ink-500">{children}</p>;
}

function GroupRow({
  group,
  isOwn,
  preferred,
  currentId,
  open,
  status,
  onRow,
  onChoose,
}: {
  group: BookLanguageGroup;
  isOwn: boolean;
  preferred: BookLanguageDefinition;
  currentId: string;
  open: boolean;
  status: (id: string) => LanguageStatus;
  onRow: () => void;
  onChoose: (variant: BookLanguageDefinition) => void;
}) {
  const t = useGuideT("chrome");
  const many = group.variants.length > 1;
  const states = group.variants.map((variant) => status(variant.id));
  const saved = !isOwn && states.includes("current");
  const stale = !isOwn && !saved && states.includes("stale");
  const chips = many && open;

  return (
    <div data-group={group.code} className={cn("rounded-xl transition", isOwn && "bg-ink-50/70")}>
      <button
        type="button"
        data-row
        lang={preferred.id}
        aria-current={isOwn || undefined}
        aria-expanded={many && !isOwn ? open : undefined}
        onClick={onRow}
        className="group/row flex min-h-11 w-full items-center gap-3 rounded-xl px-2.5 py-1.5 text-left transition hover:bg-ink-50 focus-visible:bg-ink-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-300"
      >
        <span
          aria-hidden
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-lg text-xs font-semibold uppercase tracking-wide",
            isOwn ? "bg-ink-900 text-white" : "bg-white text-ink-500 ring-1 ring-ink-200",
          )}
        >
          {group.code}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-ink-900">{group.endonym}</span>
          {/* The English name, and on hover the language's own "Once upon a time…". */}
          {group.englishName === group.endonym ? (
            <span lang={preferred.id} className="block truncate font-serif text-xs italic leading-tight text-ink-400">
              {preferred.storyGreeting}
            </span>
          ) : (
          <span className="grid text-xs leading-tight">
            <span className="col-start-1 row-start-1 truncate text-ink-400 transition-opacity duration-200 group-hover/row:opacity-0 group-focus-visible/row:opacity-0">
              {group.englishName}
            </span>
            <span className="col-start-1 row-start-1 truncate font-serif italic text-ink-500 opacity-0 transition-opacity duration-200 group-hover/row:opacity-100 group-focus-visible/row:opacity-100">
              {preferred.storyGreeting}
            </span>
          </span>
          )}
        </span>
        {saved && (
          <span
            title={t("storyLanguageKeptTitle")}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success-50 px-2 py-0.5 text-xs font-medium text-success-700 ring-1 ring-success-100"
          >
            <Check className="size-3" strokeWidth={3} aria-hidden />
            {t("storyLanguageSavedInstant")}
          </span>
        )}
        {stale && (
          <span
            title={t("storyLanguageStaleTitle")}
            className="shrink-0 rounded-full bg-accent-50 px-2 py-0.5 text-xs font-medium text-accent-700 ring-1 ring-accent-100"
          >
            {t("storyLanguageUpdate")}
          </span>
        )}
        {isOwn && !many && <Check className="size-4 shrink-0 text-ink-700" aria-hidden />}
        {many && !isOwn && !open && !saved && !stale && (
          <span className="shrink-0 text-xs tabular-nums text-ink-400">
            {group.variants.map((variant) => variant.regionShort).join(" · ")}
          </span>
        )}
      </button>

      <AnimatePresence initial={false}>
        {chips && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1, transition: moveBase }}
            exit={{ height: 0, opacity: 0, transition: exitFast }}
            className="overflow-hidden"
          >
            <div className="flex flex-wrap gap-1.5 pb-2.5 pl-[3.25rem] pr-2.5 pt-0.5">
              {group.variants.map((variant) => {
                const here = variant.id === currentId;
                const state = status(variant.id);
                return (
                  <button
                    key={variant.id}
                    type="button"
                    data-chip
                    data-preferred={variant.id === preferred.id}
                    lang={variant.id}
                    title={variant.englishName}
                    aria-current={here || undefined}
                    onClick={() => onChoose(variant)}
                    className={cn(
                      "relative inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-400",
                      here
                        ? "bg-ink-900 text-white"
                        : variant.id === preferred.id && !isOwn
                          ? "bg-white text-ink-900 ring-1 ring-ink-400 hover:bg-ink-50"
                          : "bg-white text-ink-600 ring-1 ring-ink-200 hover:text-ink-900 hover:ring-ink-300",
                    )}
                  >
                    <span aria-hidden>{variant.flag}</span>
                    {variant.regionShort}
                    {state === "current" && !here && (
                      <span aria-hidden className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-success-500 ring-2 ring-white" />
                    )}
                  </button>
                );
              })}
            </div>
            {isOwn && <p className="-mt-1 pb-2.5 pl-[3.25rem] pr-2.5 text-xs text-ink-400">{t("storyLanguageRegionHint")}</p>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** On a phone: the same panel, as a sheet from the bottom of the screen. */
export function LanguageSheet({
  trigger,
  children,
}: {
  trigger: (open: boolean) => React.ReactNode;
  children: (close: () => void) => React.ReactNode;
}) {
  const t = useGuideT("chrome");
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => button.current?.focus());
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    const frame = requestAnimationFrame(() => sheet.current?.querySelector<HTMLElement>("[data-row]")?.focus());
    return () => {
      document.removeEventListener("keydown", onKey);
      cancelAnimationFrame(frame);
    };
  }, [open]);

  return (
    <>
      <button ref={button} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className="group inline-flex focus-visible:outline-none">
        {trigger(open)}
      </button>
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && (
              <div className="fixed inset-0 z-100">
                <motion.div
                  className="absolute inset-0 bg-ink-900/25"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={close}
                />
                <motion.div
                  ref={sheet}
                  role="dialog"
                  aria-modal="true"
                  aria-label={t("storyLanguageSection")}
                  initial={{ y: "100%" }}
                  animate={{ y: 0, transition: moveBase }}
                  exit={{ y: "100%", transition: { duration: DURATION.base, ease: EASE_EXIT } }}
                  className="absolute inset-x-0 bottom-0 overflow-hidden rounded-t-3xl bg-white pb-[env(safe-area-inset-bottom)] shadow-lifted"
                >
                  <div className="flex items-center justify-between px-4 pb-1 pt-2.5">
                    <span aria-hidden className="mx-auto h-1 w-10 rounded-full bg-ink-200" />
                  </div>
                  <button
                    type="button"
                    onClick={close}
                    aria-label={t("storyLanguageClose")}
                    className="absolute right-3 top-2.5 grid size-8 place-items-center rounded-lg text-ink-400 hover:bg-ink-50 hover:text-ink-700 focus-visible:outline-2 focus-visible:outline-ink-400 pointer-coarse:right-1.5 pointer-coarse:top-0.5 pointer-coarse:size-11"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                  {children(close)}
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
