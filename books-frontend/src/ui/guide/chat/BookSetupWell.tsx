"use client";

/**
 * The book's setup in one card: its format, its page layout and what its
 * cover says, each already chosen the way the book would get it anyway.
 *
 * A happy reader looks once and taps "Looks good". A reader who wants
 * something else opens that one line, picks, and the line folds back with the
 * new choice on it. One line open at a time; a line whose suggestion can't be
 * used (a format not printed in their country, a layout the format doesn't
 * allow) opens by itself and holds "Looks good" until it is chosen, and says
 * so: the reader always sees what to do next.
 *
 * Nothing here is new behaviour for the book: every pick goes through the same
 * commands the separate cards used (`bookActions.ts`), recorded in the chat
 * and undoable the same way.
 */
import { useMemo, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { bookProductForConfig } from "../../../core/book";
import { layoutAvailability, resolveLayoutById } from "../../../core/book/layoutCatalog";
import { bookSizeFromAspect } from "../../../core/config/options";
import { BOOK_SETUP_PARTS, type BookSetupPart } from "../../../core/guide/bookSetup";
import { coverCardLines, coverWordsSettled } from "../../../core/guide/coverWords";
import { authoringOf } from "../../../core/guide/projectState";
import type { Project } from "../../../core/types";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useChatStudio } from "../../../state/chatStudio";
import { trimKey, useOfferableFormats } from "../../hooks/useOfferableFormats";
import { cn } from "../../lib/cn";
import { BookFormatChoice, PageLayoutChoice } from "../book/BookSetupChoices";
import { chooseBookFormat, chooseBookLayout, confirmCoverWords } from "../bookActions";
import { useGuideT } from "../intl";
import { CoverWordsWell } from "./CoverWordsWell";
import { Fold } from "./Fold";
import { WellButton, WellNote } from "./wellKit";

interface Row {
  part: BookSetupPart;
  label: string;
  value: string;
  /** Settled before: shown with a check. */
  settled: boolean;
  /** The suggestion can be kept as it is. */
  usable: boolean;
}

export function BookSetupWell({ project }: { project: Project }) {
  const t = useGuideT("chrome");
  const tap = useChatStudio((s) => s.tap);
  const layoutsConfig = useAppConfigStore((s) => s.layouts);
  const { sizes } = useOfferableFormats();
  const product = bookProductForConfig(project.config);
  const setup = authoringOf(project).bookSetup;
  const shape = bookSizeFromAspect(product.aspect);
  const layout = useMemo(
    () => resolveLayoutById(project.config.layoutId, layoutsConfig, shape),
    [project.config.layoutId, layoutsConfig, shape],
  );
  const layoutUsable = layoutAvailability(layout, { product, config: layoutsConfig }).ok;
  // Unknown until the catalog is in: then the suggestion stands (the printer checks again at order).
  const formatUsable = sizes.length === 0 || sizes.some((size) => size.key === trimKey(product));
  const cover = coverCardLines(project);
  const coverSettled = coverWordsSettled(project);

  const shapeName = shape === "square" ? t("square") : shape === "landscape" ? t("landscape") : t("portrait");
  const inches = (n: number) => Math.round(n * 10) / 10;
  const rows: Row[] = BOOK_SETUP_PARTS.map((part): Row => {
    switch (part) {
      case "format":
        return {
          part,
          label: t("bookFormat"),
          value: `${shapeName} · ${inches(product.trim.widthIn)} × ${inches(product.trim.heightIn)}″`,
          settled: Boolean(setup?.formatConfirmedAt),
          usable: formatUsable,
        };
      case "layout":
        return {
          part,
          label: t("pageLayout"),
          value: layout.label,
          settled: Boolean(setup?.layoutConfirmedAt),
          usable: layoutUsable,
        };
      case "cover":
        return {
          part,
          label: t("coverWords"),
          value: [cover.title, cover.subtitle, cover.author].filter(Boolean).join(" · "),
          settled: coverSettled,
          usable: Boolean(cover.title.trim()),
        };
    }
  });

  // The line the reader opened; else the first one that needs a choice before anything can go on.
  const [opened, setOpened] = useState<BookSetupPart | null>(null);
  const blocked = rows.find((row) => !row.usable && !row.settled) ?? null;
  const open = opened ?? blocked?.part ?? null;
  const toggle = (part: BookSetupPart) => setOpened(open === part ? null : part);

  // A pick is the reader's answer for that line, recorded like the separate cards did, and the line folds.
  const choose = (text: string, apply: () => Promise<unknown>) => {
    setOpened(null);
    void tap(text, apply, { undoable: true });
  };

  const keepAll = () => {
    setOpened(null);
    void tap(
      t("setupKeep"),
      async () => {
        if (!setup?.formatConfirmedAt) await chooseBookFormat(product.sku, product.aspect);
        if (!setup?.layoutConfirmedAt) {
          await chooseBookLayout(layout.id, project.config.compositionMode ?? layout.defaultMode);
        }
        if (!coverSettled) await confirmCoverWords();
      },
      { undoable: true },
    );
  };

  return (
    <div className="flex w-full flex-col gap-3">
      <p className="text-sm leading-relaxed text-ink-600">{t("setupHint")}</p>
      <div className="flex w-full flex-col divide-y divide-ink-900/6 rounded-2xl bg-white/70 ring-1 ring-ink-900/8">
        {rows.map((row) => {
          const isOpen = open === row.part;
          const needsChoice = !row.usable && !row.settled;
          const panelId = `setup-${row.part}`;
          return (
            <div key={row.part} className="flex w-full flex-col">
              <button
                type="button"
                onClick={() => toggle(row.part)}
                aria-expanded={isOpen}
                aria-controls={panelId}
                className="group flex w-full min-w-0 items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition hover:bg-magic-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[10px] font-semibold tracking-[0.12em] text-ink-500 uppercase">{row.label}</span>
                  <span
                    className={cn(
                      "mt-0.5 block truncate text-[13.5px] font-medium",
                      needsChoice ? "text-accent-700" : "text-ink-900",
                    )}
                  >
                    {needsChoice ? t("setupNeedsChoice") : row.value}
                  </span>
                </span>
                {row.settled && !isOpen && (
                  <Check className="size-4 shrink-0 text-brand-600" aria-label={t("setupChosen")} />
                )}
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ring-1 transition",
                    isOpen
                      ? "bg-magic-50 text-magic-800 ring-magic-300"
                      : "text-magic-700 ring-magic-200 group-hover:bg-magic-50 group-hover:ring-magic-400",
                  )}
                >
                  {isOpen ? t("setupCollapse") : t("changeFormat")}
                  <ChevronDown className={cn("size-3.5 transition-transform", isOpen && "rotate-180")} aria-hidden />
                </span>
              </button>
              <Fold open={isOpen} id={panelId}>
                <div className="px-3 pt-1 pb-3">
                  {row.part === "format" ? (
                    <BookFormatChoice project={project} showPrompt={false} onChoose={choose} />
                  ) : row.part === "layout" ? (
                    <PageLayoutChoice project={project} showPrompt={false} onChoose={choose} />
                  ) : (
                    <CoverWordsWell project={project} onDefault={() => {}} embedded />
                  )}
                </div>
              </Fold>
            </div>
          );
        })}
      </div>
      <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-2">
        <WellButton
          kind="commit"
          onClick={keepAll}
          disabled={Boolean(blocked)}
          icon={<Check className="size-4" aria-hidden />}
          className="disabled:opacity-60"
        >
          {t("setupKeep")}
        </WellButton>
        <WellNote>{blocked ? t("setupChooseFirst") : t("setupNote")}</WellNote>
      </div>
    </div>
  );
}
