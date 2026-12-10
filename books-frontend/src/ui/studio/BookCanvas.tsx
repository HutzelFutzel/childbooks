import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  BookText,
  Info,
  Keyboard,
  MoreHorizontal,
  Redo2,
  RefreshCw,
  LayoutGrid,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  Users,
} from "lucide-react";
import { COVER_BACK_ID, COVER_FRONT_ID } from "../../core/types";
import { getCursor } from "../../core/versioning";
import { hasNoPicture } from "../../core/book/pagePlan";
import { staleIllustrationSpreadIds } from "../../state/ai";
import { prefetchBlob } from "../../state/blobs";
import { useJobsStore } from "../../state/jobsStore";
import { Button } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { Popover } from "../components/Popover";
import { Tooltip } from "../components/Tooltip";
import { PipelineStepper, type PipelinePhase } from "../generation/PipelineStepper";
import { DURATION, GSAP_EASE, GSAP_EASE_TRAVEL, STAGGER, exitFast, fadeFast, moveSlow } from "../guide/motion";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { useResolvedModels } from "../hooks/useResolvedModels";
import { notify } from "../lib/notify";
import { cn } from "../lib/cn";
import { useDialogFocus } from "../lib/dialogFocus";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { elementPanelHasContent } from "./ElementPanel";
import { AddElementMenu } from "./AddElementMenu";
import { CanvasContextMenu } from "./CanvasContextMenu";
import { EditHint } from "./EditHint";
import { MOD as MOD_KEY, ShortcutsSheet } from "./ShortcutsSheet";
import { EditPanel } from "./EditPanel";
import { forgetPreviewBook, peekPreviewBook } from "./editEntry";
import { PageFilmstrip } from "./PageFilmstrip";
import { PageStagePanel } from "./PageEditorCard";
import { PairPageStagePanel } from "./PairPageStage";
import { useStudio } from "./StudioContext";
import { useStudioPanelStore } from "./studioPanelStore";
import { useEditorShortcuts } from "./useEditorShortcuts";
import {
  buildDisplaySpreads,
  coverSideOf,
  displayEntries,
  FOLD_GRADIENT,
  HalfFrame,
  isPlainPagePair,
  sideAspect,
  type DisplaySpread,
  type Entry,
} from "./SpreadEditor";

/** The modifier key as tooltips write it: ⌘Z on Apple, Ctrl+Z elsewhere. */
const MOD = MOD_KEY === "⌘" ? "⌘" : "Ctrl+";

const SCREENPLAY_PHASES: PipelinePhase[] = [
  { id: "cast", label: "Casting characters & places", icon: Users },
  { id: "write", label: "Writing the page-by-page screenplay", icon: BookText },
  { id: "pages", label: "Laying out the pages", icon: LayoutGrid },
];

/**
 * Edit mode's canvas. The Chat studio owns it: its Preview/Edit switch is the
 * way in and out, its composer is the only place to ask for something, and a
 * paid picture goes through its priced button.
 *
 * The book keeps the middle, as in Preview. Around it: a small floating pill
 * (undo, redo, canvas options), the row of spreads underneath, and the page
 * card docked at the right (a bottom sheet on phones) for every change to the
 * page in front of you.
 */
export function BookCanvas() {
  const {
    project,
    pages,
    selection,
    select,
    editingDispId,
    setEditingDisp,
    undo,
    redo,
    canUndo,
    canRedo,
    deleteSelected,
    duplicateSelected,
    copySelection,
    cutSelection,
    pasteSelection,
    nudgeSelected,
    addText,
  } = useStudio();
  const imageEditSection = useStudioPanelStore((s) => s.imageEditSection);
  const toolPanel = useStudioPanelStore((s) => s.toolPanel);
  const closeImageEdit = useStudioPanelStore((s) => s.closeImageEdit);
  const closeToolPanel = useStudioPanelStore((s) => s.closeToolPanel);
  const toggleToolPanel = useStudioPanelStore((s) => s.toggleToolPanel);
  const openToolPanel = useStudioPanelStore((s) => s.openToolPanel);
  const pageToOpen = useStudioPanelStore((s) => s.pageToOpen);
  const clearPageToOpen = useStudioPanelStore((s) => s.clearPageToOpen);
  const models = useResolvedModels();
  const screenplayJob = useJobsStore((s) => s.screenplayJob);
  const startScreenplay = useJobsStore((s) => s.startScreenplay);
  const closeInspector = useCallback(() => {
    closeToolPanel();
    closeImageEdit();
  }, [closeImageEdit, closeToolPanel]);

  const doc = project.screenplay ? getCursor(project.screenplay).content : null;
  const staleIds = useMemo(() => new Set(staleIllustrationSpreadIds(project)), [project]);
  const isStale = useCallback((pageId: string) => staleIds.has(pageId), [staleIds]);

  const entries = useMemo<Entry[]>(() => {
    if (!doc) return [];
    const spreadById = new Map(doc.spreads.map((s) => [s.id, s]));
    const out: Entry[] = [];
    for (const page of pages) {
      if (page.id === COVER_FRONT_ID && doc.frontCover) {
        out.push({ page, subject: { kind: "cover", coverId: COVER_FRONT_ID, cover: doc.frontCover } });
      } else if (page.id === COVER_BACK_ID && doc.backCover) {
        out.push({ page, subject: { kind: "cover", coverId: COVER_BACK_ID, cover: doc.backCover } });
      } else {
        const spread = spreadById.get(page.id);
        if (spread) out.push({ page, subject: { kind: "spread", spread } });
      }
    }
    return out;
  }, [doc, pages]);

  const displays = useMemo<DisplaySpread[]>(
    () => (doc ? buildDisplaySpreads(doc, entries) : []),
    [doc, entries],
  );

  // `editingDispId` doubles as "the spread currently open in the main stage" —
  // there's no separate review mode any more, so this is just page navigation.
  const activeId = editingDispId;
  const activeDisp = useMemo(
    () => displays.find((d) => d.id === activeId) ?? displays[0] ?? null,
    [displays, activeId],
  );
  useEffect(() => {
    if (displays.length === 0) return;
    if (!displays.some((d) => d.id === activeId)) setEditingDisp(displays[0].id);
  }, [displays, activeId, setEditingDisp]);

  // Prefetch adjacent spreads' web blobs so switching spreads in the editor
  // renders from memory immediately.
  useEffect(() => {
    if (!activeDisp) return;
    const idx = displays.findIndex((d) => d.id === activeDisp.id);
    if (idx < 0) return;
    for (const neighborIdx of [idx - 1, idx + 1]) {
      const neighbor = displays[neighborIdx];
      if (!neighbor) continue;
      for (const { entry } of displayEntries(neighbor)) {
        const tree = project.illustrations?.[entry.page.id];
        const blobId = (tree ? getCursor(tree).content.blobId : undefined) ?? entry.page.blobId;
        prefetchBlob(blobId, "web");
      }
    }
  }, [activeDisp, displays, project.illustrations]);

  const activePageId = useMemo(() => {
    if (!activeDisp) return undefined;
    const pageIds = displayEntries(activeDisp).map(({ entry }) => entry.page.id);
    if (
      selection.kind !== "none" &&
      "pageId" in selection &&
      pageIds.includes(selection.pageId)
    ) {
      return selection.pageId;
    }
    return pageIds[0];
  }, [selection, activeDisp]);
  // A page the reader just added opens its card as soon as the book shows it, so describing it is the next thing they see.
  useEffect(() => {
    if (!pageToOpen) return;
    const target = displays.find((disp) => displayEntries(disp).some(({ entry }) => entry.page.id === pageToOpen));
    if (!target) return;
    setEditingDisp(target.id);
    select({ kind: "page", pageId: pageToOpen });
    openToolPanel("page");
    clearPageToOpen();
  }, [pageToOpen, displays, setEditingDisp, select, openToolPanel, clearPageToOpen]);

  /** The page on the canvas is a picture page that has not been drawn: the way to describe it is one tap away. */
  const needsPicture = useMemo(() => {
    if (!activePageId || !doc) return false;
    const spread = doc.spreads.find((candidate) => candidate.id === activePageId);
    if (!spread || hasNoPicture(spread) || spread.placeholder) return false;
    return !project.illustrations?.[activePageId];
  }, [activePageId, doc, project.illustrations]);

  const retryScreenplay = useCallback(() => {
    void startScreenplay(project, true).catch((err) => notify.error(err));
  }, [project, startScreenplay]);

  /** Every live page on the open canvas — powers the Arrange panel. */
  const arrangePages = useMemo(() => {
    if (!activeDisp) return [];
    return displayEntries(activeDisp).map(({ entry, label }) => ({
      id: entry.page.id,
      label,
    }));
  }, [activeDisp]);


  const activeIndex = activeDisp ? displays.findIndex((d) => d.id === activeDisp.id) : -1;
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  useEditorShortcuts({
    selection,
    undo,
    redo,
    deleteSelected,
    duplicateSelected,
    copySelection,
    cutSelection,
    pasteSelection,
    nudgeSelected,
    release: () => {
      if ("pageId" in selection) select({ kind: "page", pageId: selection.pageId });
    },
    addText: () => {
      if (activePageId) addText(activePageId);
    },
    turn: (dir) => {
      const next = displays[activeIndex + dir];
      if (next) setEditingDisp(next.id);
    },
    help: () => setShortcutsOpen(true),
  });

  const root = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const surfaceArea = useRef<HTMLDivElement>(null);
  const isMobile = useMediaQuery("(max-width: 767px)");
  const hasDoc = Boolean(doc);

  // Entering Edit: the book stays. It travels from where Preview showed it to its place here,
  // while the workbench grid fades in under it, the page card slides in beside it, the spreads rise into
  // their row and the tools pill drops in (docs/MOTION.md: travel, then presence).
  useGSAP(
    (_, contextSafe) => {
      if (!hasDoc) return;
      const reduce = prefersReducedMotion();
      const q = gsap.utils.selector(root);
      const from = peekPreviewBook();
      const book = q("[data-edit-book]")[0] as HTMLElement | undefined;
      const presence = reduce ? DURATION.fast : DURATION.slow;
      const tl = gsap.timeline({ defaults: { ease: GSAP_EASE, duration: reduce ? DURATION.fast : DURATION.base, clearProps: "transform,opacity" } });
      tl.from(q("[data-edit-grid]"), { opacity: 0, duration: presence }, 0)
        .from(q("[data-edit-panel]"), { opacity: 0, x: reduce ? 0 : 32, duration: presence }, 0.08)
        .from(q("[data-edit-strip]"), { opacity: 0, y: reduce ? 0 : 16, duration: presence }, 0.12)
        .from(q("[data-edit-strip] [data-filmstrip-id]"), { opacity: 0, y: reduce ? 0 : 10, stagger: { amount: STAGGER.base * 4 } }, 0.18)
        .from(q("[data-edit-tools]"), { opacity: 0, y: reduce ? 0 : -10 }, 0.24);
      if (!book || !from || reduce || !contextSafe) {
        forgetPreviewBook();
        tl.from(q("[data-edit-stage]"), { opacity: 0, scale: reduce ? 1 : 0.97, duration: presence }, 0);
        return;
      }
      // The stage sizes itself over a frame or two (a resize observer, the canvas fitting): measure after.
      gsap.set(book, { opacity: 0 });
      let frame = 0;
      const travel = contextSafe(() => {
        forgetPreviewBook();
        const to = book.getBoundingClientRect();
        if (to.width <= 0 || to.height <= 0) {
          gsap.set(book, { opacity: 1 });
          return;
        }
        gsap.fromTo(
          book,
          {
            x: from.left + from.width / 2 - (to.left + to.width / 2),
            y: from.top + from.height / 2 - (to.top + to.height / 2),
            scale: from.width / to.width,
            opacity: 1,
            transformOrigin: "50% 50%",
          },
          { x: 0, y: 0, scale: 1, duration: DURATION.travel, ease: GSAP_EASE_TRAVEL, clearProps: "transform" },
        );
      });
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(travel);
      });
      return () => cancelAnimationFrame(frame);
    },
    { scope: root, dependencies: [hasDoc] },
  );

  // Turning to another spread: the new one slides in from the side it lies on.
  const lastDisp = useRef<{ id: string; index: number } | null>(null);
  useGSAP(
    () => {
      const before = lastDisp.current;
      lastDisp.current = activeDisp ? { id: activeDisp.id, index: activeIndex } : null;
      if (!before || !activeDisp || before.id === activeDisp.id || !stageRef.current) return;
      const reduce = prefersReducedMotion();
      const dir = activeIndex >= before.index ? 1 : -1;
      gsap.fromTo(
        stageRef.current,
        { opacity: 0, x: reduce ? 0 : 16 * dir },
        { opacity: 1, x: 0, duration: reduce ? DURATION.fast : DURATION.base, ease: GSAP_EASE, clearProps: "transform,opacity", overwrite: "auto" },
      );
    },
    { dependencies: [activeDisp?.id] },
  );

  const panelOpen = elementPanelHasContent(selection, toolPanel, !!imageEditSection);
  // A picture page with nothing drawn yet: the page card is where it is described. Said only while that card is not in view.
  const showNeedsPicture = needsPicture && (isMobile ? !panelOpen : toolPanel === "layers" || toolPanel === "color");

  if (!doc) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center bg-aurora">
        {screenplayJob?.status === "error" ? (
          <EmptyState
            icon={BookText}
            title="The page draft stopped"
            description={
              screenplayJob.error ??
              "Your story and cast are safe. Start another page-by-page draft when you're ready."
            }
            action={
              <Button leftIcon={<RefreshCw className="size-4" />} onClick={retryScreenplay}>
                Try again
              </Button>
            }
          />
        ) : models ? (
          <PipelineStepper
            title="Drafting your book…"
            subtitle="We're turning your story into a page-by-page screenplay. Characters & places appear in the sidebar as they're found."
            phases={SCREENPLAY_PHASES}
            activeIndex={1}
          />
        ) : (
          <EmptyState
            icon={Sparkles}
            title="AI generation is being set up"
            description="Once it's ready, the studio analyzes your story and drafts the whole book automatically."
          />
        )}
      </div>
    );
  }

  return (
    <div ref={root} className="flex h-full min-h-0">
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <div data-edit-tools className="pointer-events-none absolute inset-x-3 top-3 z-20 flex flex-wrap items-start justify-between gap-2">
          <div
            role="toolbar"
            aria-label="Page tools"
            className="pointer-events-auto flex items-center gap-0.5 rounded-full bg-white/90 p-1 shadow-soft ring-1 ring-ink-900/8 backdrop-blur-md"
          >
            <AddElementMenu pageId={activePageId} />
            <span aria-hidden className="mx-0.5 h-4 w-px bg-ink-900/10" />
            <ToolButton label={`Undo (${MOD}Z)`} onClick={undo} disabled={!canUndo}>
              <Undo2 className="size-4" aria-hidden />
            </ToolButton>
            <ToolButton label={`Redo (${MOD}⇧Z)`} onClick={redo} disabled={!canRedo}>
              <Redo2 className="size-4" aria-hidden />
            </ToolButton>
            <span aria-hidden className="mx-0.5 h-4 w-px bg-ink-900/10" />
            <PagesToolbarMore onShortcuts={isMobile ? undefined : () => setShortcutsOpen(true)} />
            {isMobile && (
              <>
                <span aria-hidden className="mx-0.5 h-4 w-px bg-ink-900/10" />
                <button
                  type="button"
                  onClick={() => openToolPanel("page")}
                  disabled={!activePageId}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3 font-display text-sm font-medium text-ink-700 transition hover:bg-ink-900/[0.06] hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-ink-900 disabled:opacity-35 pointer-coarse:h-11"
                >
                  <SlidersHorizontal className="size-4" aria-hidden />
                  Edit page
                </button>
              </>
            )}
          </div>
          {showNeedsPicture && (
            <div className="pointer-events-auto flex items-center gap-3 rounded-full bg-white/90 py-1 pr-1 pl-4 shadow-soft ring-1 ring-ink-900/8 backdrop-blur-md">
              <p className="text-sm text-ink-700">This page has no picture yet.</p>
              <Button size="xs" variant="subtle" onClick={() => openToolPanel("page")}>
                Describe it
              </Button>
            </div>
          )}
        </div>

        <div
          ref={surfaceArea}
          className="relative min-h-0 flex-1"
          onMouseDown={(e) => {
            // Click anywhere in the empty canvas area (outside the page surface
            // and the floating element toolbox, which is a separate subtree) to
            // deselect. Clicks on the page itself are handled by the Konva stage.
            const elementSelected =
              selection.kind === "box" ||
              selection.kind === "shape" ||
              selection.kind === "image";
            if (!elementSelected) return;
            // React routes synthetic events through the component tree, so clicks
            // on portaled overlays (the floating text toolbar, colour popovers)
            // bubble here even though they live in document.body. Ignore anything
            // that isn't a real DOM descendant of this scroll area.
            if (!(e.currentTarget as HTMLElement).contains(e.target as Node)) return;
            if ((e.target as HTMLElement).closest("[data-editor-surface]")) return;
            select({ kind: "none" });
          }}
        >
          <div aria-hidden data-edit-grid className="bg-grid pointer-events-none absolute inset-0" />
          <div ref={stageRef} data-edit-stage className="absolute inset-0 flex flex-col px-3 pt-16 pb-2 sm:px-10">
            {activeDisp ? (
              <ActiveSpreadStage disp={activeDisp} />
            ) : (
              <div className="flex min-h-0 flex-1 items-center justify-center">
                <EmptyState
                  icon={Sparkles}
                  title="No pages yet"
                  description="Add a page from the row of spreads below."
                />
              </div>
            )}
          </div>
          {activeDisp && <EditHint touch={isMobile} />}
          <ShortcutsSheet open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
          <CanvasContextMenu scope={surfaceArea} pageId={activePageId} />
        </div>

        <div data-edit-strip className="shrink-0 px-3 pb-3 max-md:px-0 max-md:pb-0">
          <div className="mx-auto w-fit max-w-full md:rounded-3xl md:bg-white/85 md:shadow-soft md:ring-1 md:ring-ink-900/6 md:backdrop-blur-md">
          <PageFilmstrip
            orientation="strip"
            displays={displays}
            activeId={activeDisp?.id ?? null}
            onSelect={(id) => setEditingDisp(id)}
            stale={isStale}
          />
          </div>
        </div>
      </div>

      {isMobile ? (
        <AnimatePresence>
          {panelOpen && (
            <InspectorDock key="inspector-dock" onClose={closeInspector}>
              <EditPanel arrangePages={arrangePages} activePageId={activePageId} onClose={closeInspector} />
            </InspectorDock>
          )}
        </AnimatePresence>
      ) : (
        <aside data-edit-panel className="h-full min-h-0 w-84 shrink-0 py-3 pr-3 lg:w-96">
          <div className="h-full overflow-hidden rounded-3xl bg-white shadow-lifted ring-1 ring-ink-900/6">
            <EditPanel arrangePages={arrangePages} activePageId={activePageId} />
          </div>
        </aside>
      )}
    </div>
  );
}

/** One round control in the floating tools pill. */
function ToolButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className="flex size-9 items-center justify-center rounded-full text-ink-600 transition hover:bg-ink-900/[0.06] hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-ink-900 disabled:pointer-events-none disabled:opacity-35 pointer-coarse:size-11"
    >
      {children}
    </button>
  );
}


function PagesToolbarMore({ onShortcuts }: { onShortcuts?: () => void }) {
  const {
    snap,
    grid,
    guides,
    bleedVisible,
    bleedMode,
    toggleSnap,
    toggleGrid,
    toggleGuides,
    toggleBleedVisible,
    setBleedMode,
  } = useStudio();
  return (
    <Popover
      align="start"
      panelClassName="max-h-[min(32rem,calc(100dvh-5rem))] w-56 overflow-y-auto p-1.5"
      trigger={(open) => (
        <span
          title="Canvas and print options"
          className={cn(
            "inline-flex size-9 items-center justify-center rounded-full transition group-focus-visible:outline-2 group-focus-visible:outline-ink-900 pointer-coarse:size-11",
            open ? "bg-ink-900/[0.08] text-ink-900" : "text-ink-600 hover:bg-ink-900/[0.06] hover:text-ink-900",
          )}
        >
          <MoreHorizontal className="size-4" />
          <span className="sr-only">More page tools</span>
        </span>
      )}
    >
      {(close) => (
        <div className="space-y-0.5">
          {onShortcuts && (
            <button
              type="button"
              onClick={() => {
                close();
                onShortcuts();
              }}
              className="mb-1 flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-ink-700 transition hover:bg-ink-50 hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-ink-900"
            >
              <Keyboard className="size-4 text-ink-400" aria-hidden />
              <span className="min-w-0 flex-1">Keyboard shortcuts</span>
              <kbd className="rounded-md px-1.5 font-sans text-xs text-ink-400 ring-1 ring-ink-900/10">?</kbd>
            </button>
          )}
          <p className="px-2.5 pb-1 pt-1 text-xs font-semibold uppercase tracking-wide text-ink-400">
            Canvas
          </p>
          <ToolbarToggleRow label="Snap to guides" active={snap} onClick={toggleSnap} />
          <ToolbarToggleRow label="Grid" active={grid} onClick={toggleGrid} />
          <ToolbarToggleRow
            label="Print guides"
            active={guides}
            onClick={toggleGuides}
            help="Safety margin, binding gutter, and reserved print areas. Hover a guide on the page to see what it means."
          />
          <ToolbarToggleRow
            label="Show print bleed"
            active={bleedVisible}
            onClick={toggleBleedVisible}
            help="Bleed is the 0.125″ printed strip outside the cut line. It prevents white edges when trimming shifts slightly."
          />
          <div className="px-2.5 pb-1 pt-2">
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-400">
              Fill the bleed
              <Tooltip
                side="bottom"
                align="start"
                content="This choice changes the physical print PDF. Ebooks have no bleed."
              >
                <span
                  tabIndex={0}
                  className="inline-flex rounded text-ink-400 outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                  aria-label="About bleed fill"
                >
                  <Info className="size-3" />
                </span>
              </Tooltip>
            </div>
            <div
              role="radiogroup"
              aria-label="Bleed fill method"
              className="grid grid-cols-2 rounded-lg bg-ink-50 p-0.5 ring-1 ring-ink-100"
            >
              <BleedModeButton
                label="Fit artwork"
                active={bleedMode === "fit"}
                tooltip="Frame edge illustrations across the page and bleed. The crop inside the cut line may tighten slightly."
                onClick={() => setBleedMode("fit")}
              />
              <BleedModeButton
                label="Keep crop"
                active={bleedMode === "mirror"}
                tooltip="Keep the page crop exactly as edited, then softly blur its edge colors into the area that is cut off."
                onClick={() => setBleedMode("mirror")}
              />
            </div>
          </div>
        </div>
      )}
    </Popover>
  );
}

function ToolbarToggleRow({
  label,
  active,
  onClick,
  help,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  help?: string;
}) {
  const control = (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      onClick={onClick}
      className="flex min-h-9 w-full items-center justify-between gap-3 rounded-lg px-2.5 text-left text-xs font-medium text-ink-700 transition hover:bg-ink-50"
    >
      <span className="flex items-center gap-1.5">
        {label}
        {help && <Info className="size-3 text-ink-400" aria-hidden />}
      </span>
      <span
        className={cn(
          "h-4 w-7 rounded-full p-0.5 transition",
          active ? "bg-brand-500" : "bg-ink-200",
        )}
      >
        <span
          className={cn(
            "block size-3 rounded-full bg-white shadow-sm transition-transform",
            active && "translate-x-3",
          )}
        />
      </span>
    </button>
  );
  return help ? (
    <Tooltip className="flex w-full" side="bottom" align="start" content={help}>
      {control}
    </Tooltip>
  ) : (
    control
  );
}

function BleedModeButton({
  label,
  active,
  tooltip,
  onClick,
}: {
  label: string;
  active: boolean;
  tooltip: string;
  onClick: () => void;
}) {
  return (
    <Tooltip className="w-full" side="bottom" content={tooltip}>
      <label
        className={cn(
          "flex min-h-7 w-full cursor-pointer items-center justify-center rounded-md px-2 text-xs font-semibold transition focus-within:ring-2 focus-within:ring-brand-400",
          active
            ? "bg-white text-brand-700 shadow-sm ring-1 ring-ink-100"
            : "text-ink-500 hover:text-ink-700",
        )}
      >
        <input
          type="radio"
          name="print-bleed-mode"
          value={label}
          checked={active}
          onChange={onClick}
          className="sr-only"
        />
        {label}
      </label>
    </Tooltip>
  );
}

/**
 * The page card on a phone: a bottom sheet over the stage, since a docked
 * column would leave no room for the book. Wider screens dock it beside the book.
 */
function InspectorDock({
  children,
  onClose,
}: {
  children: React.ReactNode;
  onClose: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const dialogRef = useDialogFocus<HTMLElement>(true);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-40">
      <motion.div
        aria-hidden
        className="absolute inset-0 bg-ink-900/35"
        initial={reduceMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={fadeFast}
        onClick={onClose}
      />
      <motion.aside
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Edit this page"
        tabIndex={-1}
        initial={reduceMotion ? false : { y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%", transition: exitFast }}
        transition={reduceMotion ? fadeFast : moveSlow}
        // Fixed height lets the panel fill the sheet predictably.
        className="absolute inset-x-0 bottom-0 z-10 flex h-[75dvh] flex-col overflow-hidden rounded-t-3xl bg-white shadow-lifted outline-none"
      >
        <div className="flex shrink-0 justify-center pb-1 pt-2.5" aria-hidden>
          <span className="h-1 w-10 rounded-full bg-ink-200" />
        </div>
        <div className="min-h-0 flex-1 pb-[env(safe-area-inset-bottom)]">{children}</div>
      </motion.aside>
    </div>,
    document.body,
  );
}

/** The book is the focus: no labels or controls compete with the live surface. */
const ActiveSpreadStage = memo(function ActiveSpreadStage({ disp }: { disp: DisplaySpread }) {
  if (disp.cover && disp.kind === "pair") {
    const side = coverSideOf(disp);
    if (!side || side.kind !== "page") {
      return (
        <div className="flex min-h-0 flex-1 items-center justify-center text-sm text-ink-400">
          No cover yet.
        </div>
      );
    }
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <StageFitFrame>
          <PageStagePanel
            page={side.entry.page}
            subject={side.entry.subject}
            chromeless
            fitParent
          />
          <PageHook unit={side.entry.page.id} />
        </StageFitFrame>
      </div>
    );
  }

  if (disp.kind === "full") {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <StageFitFrame>
          <PageStagePanel
            page={disp.entry.page}
            subject={disp.entry.subject}
            chromeless
            fitParent
          />
          <PageHook unit={disp.entry.page.id} />
        </StageFitFrame>
      </div>
    );
  }

  const pairAspect = sideAspect(disp.left, disp.right) * 2;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <StageFitFrame aspect={pairAspect}>
        <div className="relative flex h-full w-full">
          {isPlainPagePair(disp) ? (
            // Two ordinary facing pages share one interactive canvas so an
            // element can be dragged straight across the fold (e.g. page 4 → 5
            // on the same sheet) instead of stopping at the page edge.
            <PairPageStagePanel left={disp.left.entry} right={disp.right.entry} />
          ) : (
            <>
              <HalfFrame side={disp.left} aspect={sideAspect(disp.left, disp.right)} half="left" />
              <HalfFrame side={disp.right} aspect={sideAspect(disp.left, disp.right)} half="right" />
            </>
          )}
          <div
            className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2"
            style={{ background: FOLD_GRADIENT }}
          />
          {disp.left.kind === "page" && <PageHook unit={disp.left.entry.page.id} half="left" lead />}
          {disp.right.kind === "page" && (
            <PageHook unit={disp.right.entry.page.id} half="right" lead={disp.left.kind !== "page"} />
          )}
        </div>
      </StageFitFrame>
    </div>
  );
});

/**
 * Where a page sits on the open spread, for the chat's edits (ui/guide/edit): a change asked for
 * in the chat is played on the page it landed on, here as in Preview. Not interactive.
 */
function PageHook({ unit, half, lead = false }: { unit: string; half?: "left" | "right"; lead?: boolean }) {
  const { selection } = useStudio();
  // Two pages face each other: the one the page card is about wears a soft coral outline, so it is
  // always clear which page a change goes to (with nothing chosen, the card is about the first, `lead`).
  // Not while an element is selected: its own handles say where you are.
  const chosen =
    Boolean(half) &&
    ((selection.kind === "page" && selection.pageId === unit) || (selection.kind === "none" && lead));
  return (
    <div
      aria-hidden
      data-edit-page={unit}
      className={cn(
        "pointer-events-none absolute inset-y-0 z-10 transition-[box-shadow] duration-300 ease-out",
        half === "left" ? "left-0 w-1/2" : half === "right" ? "right-0 w-1/2" : "inset-x-0",
        chosen ? "shadow-[inset_0_0_0_2px_rgba(249,106,77,0.55)]" : "shadow-[inset_0_0_0_2px_rgba(249,106,77,0)]",
      )}
    />
  );
}

/**
 * Host that fills the stage. Single pages: `data-stage-fit` on the host so
 * PageStage can contain-fit. Facing pairs: pass `aspect` to size the chrome
 * box; children then fill that box.
 */
function StageFitFrame({
  children,
  aspect,
}: {
  children: React.ReactNode;
  /** When set, sizes the chrome box to this aspect (e.g. facing pair). */
  aspect?: number;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);

  useLayoutEffect(() => {
    if (aspect == null) {
      setBox(null);
      return;
    }
    const host = hostRef.current;
    if (!host) return;
    const update = () => {
      const pw = host.clientWidth;
      const ph = host.clientHeight;
      if (pw <= 0 || ph <= 0) return;
      let w = pw;
      let h = w / aspect;
      if (h > ph) {
        h = ph;
        w = h * aspect;
      }
      setBox({ w: Math.floor(w), h: Math.floor(h) });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(host);
    return () => ro.disconnect();
  }, [aspect]);

  const chromeCls = cn(
    "relative overflow-visible rounded-[3px] bg-white shadow-[0_26px_50px_-20px_rgba(20,22,58,0.38),0_6px_14px_-6px_rgba(20,22,58,0.18)]",
    aspect == null && "w-max max-h-full max-w-full",
  );

  return (
    <div
      ref={hostRef}
      data-stage-fit={aspect == null ? "" : undefined}
      className="relative flex min-h-0 w-full flex-1 items-center justify-center"
    >
      <div data-edit-book className={chromeCls} style={box ? { width: box.w, height: box.h } : undefined}>
        {children}
      </div>
    </div>
  );
}