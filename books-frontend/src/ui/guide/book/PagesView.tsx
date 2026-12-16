"use client";

/**
 * The pages, one spread at a time, as they will print. Arrows or the keyboard
 * turn the page; clicking a page puts it in the composer as the thing a typed
 * change is about. Double-click (or the small open control) opens page focus
 * for direct edits.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { BookOpen, ChevronLeft, ChevronRight, Maximize2, Pencil, Plus, SquareDashedMousePointer } from "lucide-react";
import { sameTarget } from "../../../core/guide/target";
import { pageNumberOf } from "../../../core/book/pageRefs";
import { COVER_BACK_ID, COVER_FRONT_ID, type Project } from "../../../core/types";
import { CoverSpine } from "./CoverSpine";
import { getCursor } from "../../../core/versioning";
import { illustrationActionFor, redrawUnits, startRedraw } from "../../../state/chatGeneration";
import { useChatStudio } from "../../../state/chatStudio";
import { useJobsStore } from "../../../state/jobsStore";
import { BookFlipView, BookReader, usePrefetchAround } from "../../studio/BookPreview";
import type { FlipBookHandle } from "../../book/FlipBook";
import { type DisplaySpread } from "../../studio/spreadModel";
import { addPicturePage } from "../../studio/pagePlanOps";
import { RecentlyRemoved } from "../../studio/RecentlyRemoved";
import { useStudio } from "../../studio/StudioContext";
import { useStudioPanelStore } from "../../studio/studioPanelStore";
import { cn } from "../../lib/cn";
import { useGuideLabel, useGuideT } from "../intl";
import { PaidAction } from "../chat/PaidAction";
import { PageSheet } from "./PageSheet";
import { SpotLayer } from "./SpotLayer";
import { UnitStatus } from "./UnitStatus";
import { LanguageWriting } from "./languages/LanguageWriting";
import { ArtSlot } from "./ArtSlot";
import { useArrivalToasts } from "./useArrivalToasts";
import { gsap, prefersReducedMotion } from "../../lib/gsap";
import { DURATION, GSAP_EASE } from "../motion";
import { ArtSlotContext } from "../../studio/artSlot";
import { VersionPager } from "./VersionPager";
import { HistoryButton } from "./history/PictureHistory";
import { PictureCheck, usePictureReview } from "./PictureCheck";
import { dispUnitIds, unitSlots, unitTarget } from "./units";

function unitHasArt(project: Project, unitId: string): boolean {
  const tree = project.illustrations?.[unitId];
  return Boolean(tree && Object.keys(tree.nodes ?? {}).length > 0);
}

export function PagesView({
  project,
  index,
  onIndex,
  onFocus,
  stalePages,
  canEditPages,
}: {
  project: Project;
  index: number;
  onIndex: (index: number) => void;
  onFocus: (unitId: string) => void;
  stalePages: readonly string[];
  /** Drawing has started, so every page holds its own words and can be changed from its card. */
  canEditPages: boolean;
}) {
  const t = useGuideT("chrome");
  const { displays } = useStudio();
  const chip = useChatStudio((s) => s.chip);
  const setChip = useChatStudio((s) => s.setChip);
  const hoverUnit = useChatStudio((s) => s.hoverUnit);
  const focusComposer = useChatStudio((s) => s.focusComposer);
  const total = displays.length;
  const at = Math.min(Math.max(0, index), Math.max(0, total - 1));
  const disp = displays[at];
  const stale = useMemo(() => new Set(stalePages), [stalePages]);
  const [marking, setMarking] = useState<string | null>(null);
  // Marking belongs to the picture it started on; turning the page ends it.
  useEffect(() => setMarking(null), [index]);
  // The page panel beside the book. It is the editor's panel too: open here means open there. It stays open
  // while pages are turned and follows to the new spread.
  const panelOpen = useStudioPanelStore((s) => s.toolPanel === "page");
  const pagePick = useStudioPanelStore((s) => s.pagePick);
  const openPageEditor = useStudioPanelStore((s) => s.openPageEditor);
  const closePanel = useStudioPanelStore((s) => s.closeToolPanel);

  // The pictures of the spreads either side, fetched ahead so a turn never waits on them.
  usePrefetchAround(displays, at, 2);
  // A picture landing on another spread is told, with the way there; one in view plays its reveal.
  useArrivalToasts({
    project,
    inView: disp ? dispUnitIds(disp) : [],
    onShow: (unitId) => {
      const i = displays.findIndex((d) => dispUnitIds(d).includes(unitId));
      if (i >= 0) onIndex(i);
    },
  });
  const [reading, setReading] = useState(false);
  // A picture that just landed in view asks whether it looks right, with the way to say what doesn't.
  const review = usePictureReview(project);
  // Arrows and keys go page by page when the book shows one page at a time.
  const bookRef = useRef<FlipBookHandle>(null);
  const step = (dir: 1 | -1) => (bookRef.current ? bookRef.current.step(dir) : onIndex(at + dir));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (reading) return;
      if (event.key === "ArrowLeft") step(-1);
      if (event.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `step` reads the latest `at`
  }, [at, total, onIndex, reading]);

  if (!disp) return null;
  const units = dispUnitIds(disp);
  const slots = unitSlots(disp);
  const slotOf = (unitId: string) => slots.find((slot) => slot.unitId === unitId) ?? { unitId, left: 0, width: 100 };
  const slotStyle = (unitId: string): React.CSSProperties => {
    const slot = slotOf(unitId);
    return { left: `${slot.left}%`, width: `${slot.width}%` };
  };

  const insidePages = units.filter((id) => id !== COVER_FRONT_ID && id !== COVER_BACK_ID);
  const sheetOpen = canEditPages && panelOpen;
  const sheetPage = sheetOpen ? (pagePick && units.includes(pagePick) ? pagePick : (units[0] ?? null)) : null;
  const openCard = (unitId: string, options?: { focusWords?: boolean }) => {
    setChip(unitTarget(project, unitId));
    openPageEditor(unitId, options);
  };
  // A new page can land on another spread; jumping there brings the card with it.
  const addPageAfterThisSpread = () => {
    const spreads = project.screenplay ? getCursor(project.screenplay).content.spreads : [];
    const last = insidePages[insidePages.length - 1];
    const docIndex = last ? spreads.findIndex((spread) => spread.id === last) + 1 : spreads.length;
    const id = addPicturePage(docIndex);
    if (!id) return;
    openPageEditor(id);
    useChatStudio.getState().jumpToPage(id);
  };

  return (
    <ArtSlotContext.Provider value={ArtSlot}>
    <div className="@container relative flex h-full">
    <div className="flex h-full min-w-0 flex-1 flex-col">
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-1 sm:p-1.5">
        <Arrow side="left" disabled={at === 0} label={t("previousPage")} onClick={() => step(-1)} />
        <BookFlipView
          ref={bookRef}
          displays={displays}
          index={at}
          onIndex={onIndex}
          dragEnabled={marking === null}
          cornerHints={false}
          inset={14}
          label="Book"
          overlay={
            <div key={disp.id} className="absolute inset-0">
              {/* The spine beside a closed cover, as wide as it prints. */}
              {disp.cover && <CoverSpine project={project} side={disp.cover} />}
              <div className="absolute inset-0">
                {units.map((unitId, order) => {
                  const target = unitTarget(project, unitId);
                  const selected = sameTarget(chip, target);
                  const hasArt = unitHasArt(project, unitId);
                  const drawingTitle =
                    target.kind === "page"
                      ? t("drawingPage", { n: target.page })
                      : t("drawingCover");
                  return (
                    <button
                      key={unitId}
                      type="button"
                      data-edit-page={unitId}
                      style={slotStyle(unitId)}
                      onClick={() => {
                        setChip(selected ? null : target);
                        if (sheetOpen) openPageEditor(unitId);
                      }}
                      // Once pages can be changed, a double-click is the shortcut to doing that: the page's
                      // panel opens with the cursor in its words. Before that it opens the layout editor.
                      onDoubleClick={() => (canEditPages ? openCard(unitId, { focusWords: true }) : onFocus(unitId))}
                      aria-label={target.kind === "page" ? t("page", { n: target.page }) : t("cover")}
                      aria-pressed={selected}
                      className={cn(
                        "group/half absolute inset-y-0 overflow-hidden transition focus-visible:outline-none",
                        selected
                          ? "ring-2 ring-inset ring-ink-900"
                          : hoverUnit === unitId
                            ? "bg-magic-500/10 ring-2 ring-inset ring-magic-400"
                            : "hover:bg-ink-900/[0.03] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink-500",
                      )}
                    >
                      <LanguageWriting project={project} unitId={unitId} order={order} />
                      <UnitStatus
                        unitId={unitId}
                        stale={stale.has(unitId)}
                        bookPage
                        hasArt={hasArt}
                        title={drawingTitle}
                      />
                      <span
                        role="button"
                        tabIndex={-1}
                        onClick={(event) => {
                          event.stopPropagation();
                          setChip(target);
                          void focusComposer();
                        }}
                        className="absolute top-2 right-12 flex h-8 items-center gap-1 rounded-full bg-white/90 px-3 text-xs font-medium text-ink-700 opacity-0 shadow-soft transition group-hover/half:opacity-100 hover:text-ink-900 pointer-coarse:opacity-100"
                      >
                        {t("askAboutPage")}
                      </span>
                      <PageNumberBadge
                        label={target.kind === "page" ? String(target.page) : t("cover")}
                        active={selected || hoverUnit === unitId}
                      />
                      <SpotLayer unitId={unitId} marking={marking === unitId} onDone={() => setMarking(null)} />
                      {hasArt && (
                        <span
                          role="button"
                          tabIndex={-1}
                          onClick={(event) => {
                            event.stopPropagation();
                            setChip(target);
                            setMarking(unitId);
                          }}
                          className="absolute right-2 bottom-2 z-10 flex h-8 items-center gap-1 rounded-full bg-white/90 px-3 text-xs font-medium text-ink-700 opacity-0 shadow-soft transition group-hover/half:opacity-100 hover:text-ink-900 pointer-coarse:opacity-100"
                        >
                          <SquareDashedMousePointer className="size-3.5" />
                          {t("markSpot")}
                        </span>
                      )}
                      <span
                        role="button"
                        tabIndex={-1}
                        onClick={(event) => {
                          event.stopPropagation();
                          onFocus(unitId);
                        }}
                        title={canEditPages ? "Arrange layout" : undefined}
                        aria-label={canEditPages ? "Arrange layout" : undefined}
                        className="absolute top-2 right-2 flex size-8 items-center justify-center rounded-full bg-white/90 text-ink-600 opacity-0 shadow-soft transition group-hover/half:opacity-100 hover:text-ink-900 pointer-coarse:opacity-100"
                      >
                        <Maximize2 className="size-3.5" />
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="pointer-events-none absolute inset-0">
                {units.map((unitId) => (
                  <div key={`versions-${unitId}`} className="absolute inset-y-0" style={slotStyle(unitId)}>
                    <div className="pointer-events-auto absolute top-2 left-2 flex items-center gap-1.5">
                      <VersionPager project={project} target={unitTarget(project, unitId)} />
                      <HistoryButton
                        project={project}
                        target={unitTarget(project, unitId)}
                        title={(() => {
                          const target = unitTarget(project, unitId);
                          return target.kind === "page" ? t("page", { n: target.page }) : t("cover");
                        })()}
                        aspect={4 / 3}
                      />
                    </div>
                  </div>
                ))}
              </div>
              {units.map((unitId) =>
                !stale.has(unitId) && marking !== unitId && review.waiting(unitId) ? (
                  <div
                    key={`check-${unitId}`}
                    className="absolute bottom-12 z-10 -translate-x-1/2"
                    style={{ left: `${slotOf(unitId).left + slotOf(unitId).width / 2}%` }}
                  >
                    <PictureCheck
                      unitId={unitId}
                      onFine={() => review.settle(unitId)}
                      onWrong={() => {
                        review.settle(unitId);
                        setChip(unitTarget(project, unitId));
                        void focusComposer();
                      }}
                    />
                  </div>
                ) : null,
              )}
              {units.map((unitId) =>
                stale.has(unitId) ? (
                  <div
                    key={`redraw-${unitId}`}
                    className="absolute bottom-4 z-10 -translate-x-1/2"
                    style={{ left: `${slotOf(unitId).left + slotOf(unitId).width / 2}%` }}
                  >
                    <PageRedraw project={project} unitId={unitId} />
                  </div>
                ) : null,
              )}
            </div>
          }
        />
        <Arrow side="right" disabled={at >= total - 1} label={t("nextPage")} onClick={() => step(1)} />
      </div>
      {canEditPages ? (
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-1.5 px-4 pb-1">
          {units.map((unitId) => {
            const isCover = unitId === COVER_FRONT_ID || unitId === COVER_BACK_ID;
            const number = pageNumberOf(project, unitId);
            const active = sheetPage === unitId;
            return (
              <button
                key={unitId}
                type="button"
                onClick={() => (active ? closePanel() : openCard(unitId))}
                aria-pressed={active}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium ring-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-500",
                  active ? "bg-ink-900 text-white ring-ink-900" : "bg-white text-ink-700 ring-ink-900/10 hover:bg-ink-50",
                )}
              >
                <Pencil className="size-3" aria-hidden />
                {isCover ? (unitId === COVER_BACK_ID ? "Edit back cover" : "Edit front cover") : `Edit page ${number}`}
              </button>
            );
          })}
          <button
            type="button"
            onClick={addPageAfterThisSpread}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3 text-xs font-medium text-ink-700 ring-1 ring-ink-900/10 transition hover:bg-ink-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-500"
          >
            <Plus className="size-3" aria-hidden />
            Add a page
          </button>
          <RecentlyRemoved className="border-0 p-0" side="top" />
          {sheetOpen ? null : (
            <span className="hidden text-xs text-ink-400 @2xl:inline">Tip: double-click a page to edit its words.</span>
          )}
        </div>
      ) : null}
      <Strip
        displays={displays}
        project={project}
        stale={stale}
        at={at}
        onIndex={onIndex}
        label={disp.label}
        onRead={() => setReading(true)}
      />
    </div>
    <AnimatePresence>
      {reading ? (
        <BookReader
          displays={displays}
          startIndex={at}
          onClose={(i) => {
            setReading(false);
            if (i !== at) onIndex(i);
          }}
        />
      ) : null}
    </AnimatePresence>
    {sheetOpen ? (
      <PageSheet
        project={project}
        pageId={sheetPage}
        pageIds={units}
        onPick={(id) => {
          setChip(unitTarget(project, id));
          openPageEditor(id);
        }}
        onClose={closePanel}
        onOpenEditor={() => onFocus(sheetPage ?? units[0]!)}
        onAdded={(id) => {
          openPageEditor(id);
          useChatStudio.getState().jumpToPage(id);
        }}
      />
    ) : null}
    </div>
    </ArtSlotContext.Provider>
  );
}

/**
 * The number a change is asked for by. Always on the page, so nobody has to count; it lights up when the
 * page is the one the message is about, and a tap anywhere on the page (this included) selects it.
 */
export function PageNumberBadge({ label, active }: { label: string; active: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute bottom-2 left-2 z-10 flex h-6 min-w-6 items-center justify-center rounded-full px-2 text-xs font-semibold tabular-nums shadow-soft transition",
        active ? "bg-ink-900 text-white" : "bg-white/90 text-ink-700 ring-1 ring-ink-900/10",
      )}
    >
      {label}
    </span>
  );
}

function PageRedraw({ project, unitId }: { project: Project; unitId: string }) {
  const label = useGuideLabel();
  return (
    <span className="rounded-2xl bg-white/95 p-2 shadow-lifted ring-1 ring-ink-900/10">
      <PaidAction
        purpose="redraw"
        units={redrawUnits(project, unitId, illustrationActionFor(unitId))}
        extraKey="page"
        label={label("redrawPage")}
        start={(quote) => startRedraw(quote, "")}
      />
    </span>
  );
}

function Arrow({
  side,
  disabled,
  label,
  onClick,
}: {
  side: "left" | "right";
  disabled: boolean;
  label: string;
  onClick: () => void;
}) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cn(
        "absolute top-1/2 z-20 flex size-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-ink-700 shadow-lifted ring-1 ring-ink-900/10 backdrop-blur-md transition hover:scale-105 hover:bg-white hover:text-ink-900 active:scale-95 disabled:pointer-events-none disabled:opacity-0 sm:size-10",
        side === "left" ? "left-2 sm:left-3.5" : "right-2 sm:right-3.5",
      )}
    >
      <Icon className="size-4.5 sm:size-5" />
    </button>
  );
}

/** Where you are in the book: a row of ticks showing each spread's live state and the spread's name. */
function Strip({
  displays,
  project,
  stale,
  at,
  onIndex,
  label,
  onRead,
}: {
  onRead: () => void;
  displays: readonly DisplaySpread[];
  project: Project;
  stale: ReadonlySet<string>;
  at: number;
  onIndex: (i: number) => void;
  label: string;
}) {
  const activeUnitIds = useJobsStore((s) => s.activeUnitIds);
  const unitProgress = useJobsStore((s) => s.unitProgress);
  const failedUnits = useJobsStore((s) => s.failedUnits);
  const drawingBook =
    project.authoringState?.drawBook?.phase === "cast" ||
    project.authoringState?.drawBook?.phase === "pages";

  // A spread whose pictures have just all landed gives its tick a small pop.
  const ticks = useRef<HTMLDivElement>(null);
  const doneBefore = useRef<Set<string> | null>(null);
  const doneNow = displays
    .filter((d) => {
      const ids = dispUnitIds(d);
      return ids.length > 0 && ids.every((id) => unitHasArt(project, id));
    })
    .map((d) => d.id);
  const doneKey = doneNow.join("|");
  useEffect(() => {
    const now = new Set(doneNow);
    const before = doneBefore.current;
    doneBefore.current = now;
    if (!before || prefersReducedMotion() || !ticks.current) return;
    for (const id of now) {
      if (before.has(id)) continue;
      const el = ticks.current.querySelector(`[data-tick="${CSS.escape(id)}"]`);
      if (el) gsap.fromTo(el, { scale: 0.9, opacity: 0 }, { scale: 1, opacity: 1, duration: DURATION.slow, ease: GSAP_EASE });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `doneKey` stands for `doneNow`
  }, [doneKey]);

  return (
    <div className="flex shrink-0 items-center justify-center gap-2 px-4 pb-2.5 pt-0.5">
      <button
        type="button"
        onClick={onRead}
        title="Read it like a book, full screen"
        className="inline-flex h-6.5 shrink-0 items-center gap-1.5 rounded-full bg-white/85 px-3 text-xs font-semibold text-ink-700 shadow-2xs ring-1 ring-ink-900/8 backdrop-blur-sm transition hover:bg-white hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-500"
      >
        <BookOpen className="size-3.5" aria-hidden />
        Read
      </button>
      <div className="inline-flex max-w-full min-w-0 items-center gap-2.5 rounded-full bg-white/85 px-3.5 py-1 shadow-2xs ring-1 ring-ink-900/8 backdrop-blur-sm">
        <div ref={ticks} className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none]">
          {displays.map((d, i) => {
            const ids = dispUnitIds(d);
            const isCurrent = i === at;
            // Being drawn now pulses; waiting its turn (or for a sheet) is a quiet ring.
            const isDrawing = ids.some((id) => {
              const phase = unitProgress[id]?.phase;
              return phase === "drawing" || phase === "landing" || (activeUnitIds.has(id) && !phase);
            });
            const isWaiting =
              !isDrawing &&
              ids.some((id) => {
                const phase = unitProgress[id]?.phase;
                return phase === "queued" || phase === "waiting" || (drawingBook && !phase && !unitHasArt(project, id));
              });
            const isDone = ids.length > 0 && ids.every((id) => unitHasArt(project, id));
            const hasIssue =
              !drawingBook && ids.some((id) => Boolean(failedUnits[id]) || stale.has(id));
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => onIndex(i)}
                aria-label={d.label || `${i + 1}`}
                title={d.label}
                aria-current={isCurrent ? "page" : undefined}
                className="flex h-4 items-center px-0.5"
              >
                <span
                  data-tick={d.id}
                  className={cn(
                    "block h-1.5 rounded-full transition-[width,background-color,box-shadow] duration-200",
                    isCurrent
                      ? isDrawing || isWaiting
                        ? "w-5 bg-magic-500"
                        : "w-5 bg-ink-900"
                      : hasIssue
                        ? "w-2 bg-accent-400 hover:bg-accent-500"
                        : isDrawing
                          ? "w-2 animate-pulse bg-magic-300 hover:bg-magic-500 motion-reduce:animate-none"
                          : isWaiting
                            ? "w-1.5 bg-white ring-1 ring-magic-300 hover:bg-magic-100"
                            : isDone
                            ? "w-1.5 bg-ink-400 hover:bg-ink-600"
                            : "w-1.5 bg-ink-200 hover:bg-ink-400",
                  )}
                />
              </button>
            );
          })}
        </div>
        {label && (
          <>
            <span aria-hidden className="h-3 w-px bg-ink-900/10" />
            <span className="shrink-0 text-xs font-semibold tracking-tight text-ink-600">
              {label}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
