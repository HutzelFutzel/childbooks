/**
 * The book's spreads in order: the way to move around the book in the editor,
 * see at a glance what still needs art, reorder by dragging and insert pages.
 *
 * Two shapes: a `strip`, the row under the book in Edit mode (and on phones),
 * and a `rail`, a column at the left whose width can be dragged and is kept
 * locally.
 */
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Columns2,
  Copy,
  GripVertical,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  ImageIcon,
  ImageOff,
} from "lucide-react";
import { Popover } from "../components/Popover";
import { prefersReducedMotion } from "../lib/gsap";
import { ArtworkOrbit } from "../design/ArtworkOrbit";
import { BlankPagesTile } from "./BlankPagesTile";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { cn } from "../lib/cn";
import {
  contentSpreadIds,
  displayEntries,
  isPlainPagePair,
  SpreadThumbnail,
  useDisplayStatuses,
  type DisplaySpread,
  type UnitStatus,
} from "./SpreadEditor";
import {
  duplicateSpread,
  insertSpreadAt,
  joinFacingPair,
  moveSpreadBefore,
  removeSpread,
} from "./pageOps";
import { addPicturePage, editPagePicture } from "./pagePlanOps";
import { useStudioPanelStore } from "./studioPanelStore";
import { hasNoPicture } from "../../core/book/pagePlan";
import { RecentlyRemoved } from "./RecentlyRemoved";
import { useStudio } from "./StudioContext";

const WIDTH_KEY = "childbooks.filmstripWidth";
const WIDTH_MIN = 140;
const WIDTH_MAX = 280;
const WIDTH_DEFAULT = 176;

function readStoredWidth(): number {
  if (typeof window === "undefined") return WIDTH_DEFAULT;
  const raw = window.localStorage.getItem(WIDTH_KEY);
  const n = raw ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return WIDTH_DEFAULT;
  return Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, Math.round(n)));
}

export function PageFilmstrip({
  displays,
  activeId,
  onSelect,
  stale,
  orientation = "rail",
}: {
  displays: DisplaySpread[];
  activeId: string | null;
  onSelect: (id: string) => void;
  stale: (pageId: string) => boolean;
  /** `rail`: a resizable column at the left. `strip`: a row of spreads under the book (Edit mode). Phones always get a row. */
  orientation?: "rail" | "strip";
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [width, setWidth] = useState(WIDTH_DEFAULT);
  const resizing = useRef<{ startX: number; startW: number } | null>(null);
  const isMobile = useMediaQuery("(max-width: 767px)");
  const horizontal = isMobile || orientation === "strip";
  /** A row with room for a pointer: spreads are wider and their extra controls wait for hover, as in the rail. */
  const roomy = !isMobile;
  const listRef = useRef<HTMLDivElement>(null);
  // The open spread stays in sight in a row that scrolls.
  useEffect(() => {
    if (!horizontal || !activeId) return;
    const cell = listRef.current?.querySelector<HTMLElement>(`[data-filmstrip-id="${CSS.escape(activeId)}"]`);
    cell?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [activeId, horizontal]);
  const statuses = useDisplayStatuses(displays, stale);
  const movableDisplays = useMemo(
    () => displays.filter((disp) => contentSpreadIds(disp).length > 0),
    [displays],
  );

  useEffect(() => {
    setWidth(readStoredWidth());
  }, []);

  function cellIdAt(x: number, y: number): string | null {
    const el = document.elementFromPoint(x, y);
    const cell = el?.closest("[data-filmstrip-id]") as HTMLElement | null;
    return cell?.getAttribute("data-filmstrip-id") ?? null;
  }

  function handleMove(x: number, y: number) {
    if (!dragId) return;
    const id = cellIdAt(x, y);
    setOverId(id && id !== dragId ? id : null);
  }

  function handleUp(x: number, y: number) {
    if (dragId) {
      const dragged = displays.find((d) => d.id === dragId);
      const ids = dragged ? contentSpreadIds(dragged) : [];
      if (ids.length > 0) {
        const targetId = cellIdAt(x, y);
        const targetDisp = targetId ? displays.find((d) => d.id === targetId) ?? null : null;
        const beforeId = targetDisp ? contentSpreadIds(targetDisp)[0] ?? null : null;
        if (!ids.includes(beforeId ?? "")) moveSpreadBefore(ids, beforeId);
      }
    }
    setDragId(null);
    setOverId(null);
  }

  function onResizePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizing.current = { startX: e.clientX, startW: width };
  }

  function onResizePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!resizing.current) return;
    const next = Math.min(
      WIDTH_MAX,
      Math.max(WIDTH_MIN, Math.round(resizing.current.startW + (e.clientX - resizing.current.startX))),
    );
    setWidth(next);
  }

  function endResize(e: React.PointerEvent<HTMLDivElement>) {
    if (!resizing.current) return;
    const next = Math.min(
      WIDTH_MAX,
      Math.max(
        WIDTH_MIN,
        Math.round(resizing.current.startW + (e.clientX - resizing.current.startX)),
      ),
    );
    resizing.current = null;
    setWidth(next);
    window.localStorage.setItem(WIDTH_KEY, String(next));
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  }

  const list = (
    <>
      <div
        ref={listRef}
        className={cn(
          "min-h-0 flex-1",
          horizontal
            ? "overflow-x-auto px-2 py-2 [scrollbar-width:thin]"
            : "overflow-y-auto px-2.5 py-3",
        )}
      >
       <div className={horizontal ? "mx-auto flex w-max items-start gap-1" : "space-y-1.5"}>
        {displays.length === 0 && (
          <InsertRow at={0} horizontal={horizontal} quiet={roomy} />
        )}
        {displays.map((disp, visibleIndex) => {
          const reorderable = contentSpreadIds(disp).length > 0;
          const moveIndex = movableDisplays.findIndex((item) => item.id === disp.id);
          const moveEarlier = () => {
            if (moveIndex <= 0) return;
            const ids = contentSpreadIds(disp);
            const beforeId = contentSpreadIds(movableDisplays[moveIndex - 1])[0] ?? null;
            moveSpreadBefore(ids, beforeId);
          };
          const moveLater = () => {
            if (moveIndex < 0 || moveIndex >= movableDisplays.length - 1) return;
            const ids = contentSpreadIds(disp);
            const afterNext = movableDisplays[moveIndex + 2];
            const beforeId = afterNext ? contentSpreadIds(afterNext)[0] ?? null : null;
            moveSpreadBefore(ids, beforeId);
          };
          const section = sectionForDisplay(disp);
          const previousSection =
            visibleIndex > 0 ? sectionForDisplay(displays[visibleIndex - 1]) : null;
          return (
            <Fragment key={disp.id}>
              {/* Where the printer's blank pages land: after the story, before the back cover. */}
              {disp.cover === "back" && <BlankPagesTile horizontal={horizontal} />}
              {!horizontal && section !== previousSection && (
                <FilmstripSectionLabel>{section}</FilmstripSectionLabel>
              )}
              <FilmstripCell
                disp={disp}
                active={disp.id === activeId}
                status={statuses.get(disp.id) ?? "ready"}
                horizontal={horizontal}
                wide={horizontal && roomy}
                draggable={roomy}
                reorderable={reorderable}
                canMoveEarlier={reorderable && moveIndex > 0}
                canMoveLater={reorderable && moveIndex < movableDisplays.length - 1}
                onMoveEarlier={moveEarlier}
                onMoveLater={moveLater}
                dragging={dragId === disp.id}
                dropBefore={overId === disp.id && dragId !== null && dragId !== disp.id}
                onSelect={() => onSelect(disp.id)}
                onSelectDisplay={onSelect}
                onGrabStart={() => reorderable && setDragId(disp.id)}
                onGrabMove={handleMove}
                onGrabEnd={handleUp}
                onGrabCancel={() => {
                  setDragId(null);
                  setOverId(null);
                }}
                onRequestDelete={(id) => removeSpread(id)}
              />
              {disp.cover !== "back" && (
                <InsertRow at={disp.endInsertIndex} horizontal={horizontal} quiet={roomy} />
              )}
            </Fragment>
          );
        })}
        {!displays.some((disp) => disp.cover === "back") && displays.length > 0 && (
          <BlankPagesTile horizontal={horizontal} />
        )}
       </div>
      </div>
      <RecentlyRemoved horizontal={horizontal} />
    </>
  );

  return (
    <div
      className={cn(
        "relative flex shrink-0 flex-col",
        orientation === "strip"
          ? isMobile
            ? "h-28 w-full border-t border-ink-900/8 bg-white/70"
            : "max-w-full px-1 pt-1 pb-1.5"
          : isMobile
            ? "h-28 w-full border-b border-ink-100 bg-white"
            : "h-full border-r border-ink-100 bg-white",
      )}
      style={horizontal ? undefined : { width }}
    >
      {list}
      {!horizontal && (
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-valuemin={WIDTH_MIN}
          aria-valuemax={WIDTH_MAX}
          aria-valuenow={width}
          aria-label="Resize page list"
          title="Drag or use arrow keys to resize"
          className="group absolute inset-y-0 -right-1 z-20 flex w-2 cursor-col-resize touch-none justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          onKeyDown={(e) => {
            let next = width;
            if (e.key === "ArrowLeft") next = width - 8;
            else if (e.key === "ArrowRight") next = width + 8;
            else if (e.key === "Home") next = WIDTH_MIN;
            else if (e.key === "End") next = WIDTH_MAX;
            else return;
            e.preventDefault();
            const clamped = Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, next));
            setWidth(clamped);
            window.localStorage.setItem(WIDTH_KEY, String(clamped));
          }}
          onPointerDown={onResizePointerDown}
          onPointerMove={onResizePointerMove}
          onPointerUp={endResize}
          onPointerCancel={endResize}
        >
          <span className="w-px bg-transparent transition group-hover:bg-brand-300 group-active:bg-brand-400" />
        </div>
      )}
    </div>
  );
}

function sectionForDisplay(disp: DisplaySpread): "Front cover" | "Pages" | "Back cover" {
  if (disp.cover === "front") return "Front cover";
  if (disp.cover === "back") return "Back cover";
  return "Pages";
}

function FilmstripSectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="px-1 pt-1 text-xs font-semibold uppercase tracking-[0.12em] text-ink-400">
      {children}
    </p>
  );
}

function InsertRow({
  at,
  horizontal = false,
  quiet = !horizontal,
}: {
  at: number;
  horizontal?: boolean;
  /** Its controls show on hover and focus, where there is a pointer. */
  quiet?: boolean;
}) {
  return (
    <div
      className={cn(
        "group relative flex items-center justify-center",
        horizontal ? "h-full min-h-16 w-7 shrink-0 self-stretch" : "h-3",
      )}
    >
      <div
        className={cn(
          "absolute bg-ink-100",
          horizontal
            ? "inset-y-2 left-1/2 w-px -translate-x-1/2"
            : "inset-x-3 top-1/2 h-px -translate-y-1/2",
        )}
      />
      <button
        type="button"
        title="Add a page here"
        aria-label="Add a page here"
        onClick={() => {
          // A new page is a picture page, and its card opens so the next thing to do is say what happens on it.
          const id = addPicturePage(at);
          if (id) useStudioPanelStore.getState().openPageCard(id);
        }}
        className={cn(
          "relative z-10 flex size-6 items-center justify-center rounded-full border border-ink-200 bg-white text-ink-400 shadow-sm transition hover:border-brand-300 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400",
          quiet && "scale-75 opacity-0 group-hover:scale-100 group-hover:opacity-100 focus:scale-100 focus:opacity-100",
        )}
      >
        <Plus className="size-3" />
      </button>
      <div
        className={cn(
          "absolute z-20",
          horizontal ? "bottom-0 left-1/2 -translate-x-1/2" : "right-1 top-1/2 -translate-y-1/2",
        )}
      >
        <Popover
          align="center"
          side={horizontal ? "bottom" : "top"}
          trigger={
            <span
              title="More insert options"
              className={cn(
                "flex size-5 items-center justify-center rounded-md bg-white text-ink-400 shadow-sm transition hover:text-brand-600 group-focus-visible:ring-2 group-focus-visible:ring-brand-400",
                quiet && "opacity-0 group-hover:opacity-100",
              )}
            >
              <MoreHorizontal className="size-3" />
              <span className="sr-only">More insert options</span>
            </span>
          }
          panelClassName="w-44 p-1.5"
        >
          {(close) => (
            <button
              type="button"
              onClick={() => {
                insertSpreadAt(at, { blankCanvas: true });
                close();
              }}
              className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2 text-left text-xs font-medium text-ink-600 transition hover:bg-ink-50"
            >
              <BookOpen className="size-3.5" /> Blank page
            </button>
          )}
        </Popover>
      </div>
    </div>
  );
}

/** The `data-edit` hook of a cell: its first page, for the chat's edits to the order of pages (ui/guide/edit). */
function structureHook(disp: DisplaySpread): string | undefined {
  const first = displayEntries(disp)[0]?.entry.page.id;
  return first ? `${first}:pages` : undefined;
}

function FilmstripCell({
  disp,
  active,
  status,
  horizontal,
  wide = false,
  draggable = !horizontal,
  reorderable,
  canMoveEarlier,
  canMoveLater,
  dragging,
  dropBefore,
  onSelect,
  onSelectDisplay,
  onGrabStart,
  onGrabMove,
  onGrabEnd,
  onGrabCancel,
  onMoveEarlier,
  onMoveLater,
  onRequestDelete,
}: {
  disp: DisplaySpread;
  active: boolean;
  status: UnitStatus;
  horizontal: boolean;
  /** A row with a pointer: larger spreads, controls on hover. */
  wide?: boolean;
  /** Can be dragged to a new place (not on touch, where the menu moves it). */
  draggable?: boolean;
  reorderable: boolean;
  canMoveEarlier: boolean;
  canMoveLater: boolean;
  dragging: boolean;
  dropBefore: boolean;
  onSelect: () => void;
  onSelectDisplay: (id: string) => void;
  onGrabStart: () => void;
  onGrabMove: (x: number, y: number) => void;
  onGrabEnd: (x: number, y: number) => void;
  onGrabCancel: () => void;
  onMoveEarlier: () => void;
  onMoveLater: () => void;
  onRequestDelete: (id: string) => void;
}) {
  const statusLabel =
    status === "generating"
      ? "Generating"
      : status === "missing"
        ? "Needs illustration"
        : status === "stale"
          ? "Illustration needs updating"
          : status === "empty"
            ? "Intentionally blank"
            : "Ready";
  const structurePages = displayEntries(disp).flatMap(({ entry, label }) =>
    entry.subject.kind === "spread"
      ? [{
          id: entry.subject.spread.id,
          label,
          noPicture: hasNoPicture(entry.subject.spread),
        }]
      : [],
  );
  return (
    <div
      data-filmstrip-id={disp.id}
      // The chat's page changes (added, moved) land here too: the strip makes room and settles on it.
      data-edit={structureHook(disp)}
      className={cn(
        "group relative transition",
        horizontal &&
          (wide ? (disp.kind === "full" || disp.cover ? "w-14 shrink-0" : "w-28 shrink-0") : "w-16 shrink-0"),
        dragging && "opacity-40",
      )}
    >
      {dropBefore && (
        <span
          className={cn(
            "pointer-events-none absolute z-20 rounded-full bg-brand-500",
            horizontal
              ? "-left-1 inset-y-1 w-1"
              : "inset-x-1 -top-1 h-1",
          )}
        />
      )}
      <button
        onClick={onSelect}
        title={`${disp.label} · ${statusLabel}`}
        aria-label={`${disp.label}. ${statusLabel}`}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group relative block w-full overflow-hidden rounded-lg bg-white ring-2 transition focus-visible:outline-none focus-visible:ring-brand-500 focus-visible:ring-offset-2",
          active ? "ring-brand-500" : "ring-ink-200 hover:ring-brand-300",
          status === "generating" &&
            "shadow-[0_0_0_3px_rgba(124,108,242,0.14)] ring-brand-400",
        )}
      >
        <div className="pointer-events-none">
          <SpreadThumbnail disp={disp} />
        </div>
        <StatusDot status={status} />
      </button>
      <p
        className={cn(
          "mt-0.5 truncate text-center text-xs font-medium",
          wide && "-mx-4 font-display",
          wide && active ? "text-brand-700" : "text-ink-400",
        )}
      >
        {disp.label}
      </p>
      {reorderable && (
        <div
          className={cn(
            "absolute left-0.5 top-0.5 z-10",
            horizontal && !wide
              ? "opacity-100"
              : "opacity-0 transition group-hover:opacity-100 focus-within:opacity-100",
          )}
        >
          <Popover
            align="start"
            panelClassName="w-52 p-1.5"
            trigger={
              <span className="flex size-6 items-center justify-center rounded-md bg-white/90 text-ink-400 shadow-soft backdrop-blur transition hover:text-brand-600 group-focus-visible:ring-2 group-focus-visible:ring-brand-400">
                <MoreHorizontal className="size-3.5" />
                <span className="sr-only">Options for {disp.label}</span>
              </span>
            }
          >
            {(close) => (
              <div className="space-y-0.5">
                <MoveButton
                  icon={
                    horizontal ? (
                      <ArrowLeft className="size-3.5" />
                    ) : (
                      <ArrowUp className="size-3.5" />
                    )
                  }
                  label="Move earlier"
                  disabled={!canMoveEarlier}
                  onClick={() => {
                    onMoveEarlier();
                    close();
                  }}
                />
                <MoveButton
                  icon={
                    horizontal ? (
                      <ArrowRight className="size-3.5" />
                    ) : (
                      <ArrowDown className="size-3.5" />
                    )
                  }
                  label="Move later"
                  disabled={!canMoveLater}
                  onClick={() => {
                    onMoveLater();
                    close();
                  }}
                />
                {isPlainPagePair(disp) && (
                  <>
                    <MoveButton
                      icon={<Columns2 className="size-3.5" />}
                      label="Illustrate as one scene"
                      disabled={false}
                      onClick={() => {
                        const leftId = disp.left.entry.page.id;
                        const rightId = disp.right.entry.page.id;
                        joinFacingPair(leftId, rightId);
                        onSelectDisplay(`disp-${leftId}`);
                        close();
                      }}
                    />
                    <div className="my-1 border-t border-ink-100" />
                  </>
                )}
                {structurePages.length > 0 && !isPlainPagePair(disp) && (
                  <div className="my-1 border-t border-ink-100" />
                )}
                {structurePages.map((page) => (
                  <div key={page.id}>
                    {structurePages.length > 1 && (
                      <p className="px-2 pb-0.5 pt-1 text-xs font-semibold uppercase tracking-wide text-ink-400">
                        {page.label}
                      </p>
                    )}
                    <MoveButton
                      icon={<Copy className="size-3.5" />}
                      label="Duplicate"
                      disabled={false}
                      onClick={() => {
                        duplicateSpread(page.id);
                        close();
                      }}
                    />
                    <MoveButton
                      icon={
                        page.noPicture ? <ImageIcon className="size-3.5" /> : <ImageOff className="size-3.5" />
                      }
                      label={page.noPicture ? "Add a picture" : "Remove picture"}
                      disabled={false}
                      onClick={() => {
                        editPagePicture(page.id, page.noPicture);
                        close();
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        onRequestDelete(page.id);
                        close();
                      }}
                      className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2 text-left text-xs font-medium text-danger-600 transition hover:bg-danger-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger-400"
                    >
                      <Trash2 className="size-3.5" />
                      Remove page
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Popover>
        </div>
      )}
      {reorderable && draggable && (
        <button
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            onGrabStart();
          }}
          onPointerMove={(e) => {
            if (dragging) onGrabMove(e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            if (dragging) onGrabEnd(e.clientX, e.clientY);
          }}
          onPointerCancel={onGrabCancel}
          title="Drag to reorder"
          aria-label={`Drag ${disp.label} to reorder`}
          className={cn(
            "absolute right-0.5 top-0.5 z-10 flex min-h-6 min-w-6 touch-none cursor-grab items-center justify-center rounded-md bg-white/90 p-1 text-ink-400 shadow-soft backdrop-blur transition hover:text-brand-600 focus:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 active:cursor-grabbing",
            "opacity-0 group-hover:opacity-100",
          )}
        >
          <GripVertical className="size-3" />
        </button>
      )}
    </div>
  );
}

function MoveButton({
  icon,
  label,
  disabled,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2 text-left text-xs font-medium text-ink-600 transition hover:bg-ink-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-35"
    >
      {icon}
      {label}
    </button>
  );
}

function StatusDot({ status }: { status: UnitStatus }) {
  if (status === "empty" || status === "ready") return null;
  if (status === "generating") {
    return (
      <span
        aria-hidden
        className="absolute inset-x-1 bottom-1 flex h-6 items-center justify-center gap-1.5 rounded-full border border-white/70 bg-white/90 px-1.5 text-xs font-semibold text-brand-700 shadow-soft backdrop-blur"
      >
        <ArtworkOrbit className="size-3.5" />
        <span className="min-w-0 truncate">Creating…</span>
      </span>
    );
  }
  const meta = {
    missing: { icon: Sparkles, cls: "bg-brand-500" },
    stale: { icon: RefreshCw, cls: "bg-accent-500" },
  }[status];
  const Icon = meta.icon;
  return (
    <span
      aria-hidden
      className={cn(
        "absolute right-1 top-1 flex size-4 items-center justify-center rounded-full text-white shadow-soft",
        meta.cls,
      )}
    >
      <Icon className="size-2.5" />
    </span>
  );
}
