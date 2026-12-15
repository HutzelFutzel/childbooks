"use client";

import "@fontsource/fraunces/600.css";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ArrowLeft, ArrowRight, BookOpen, Copy, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import type { Project } from "../../core/types";
import { bookLanguagesOf, languageName, languageTag } from "../../core/book/bookLanguages";
import { pageTrimInches, type BookSize } from "../../core/config/options";
import { useProjectsStore } from "../../state/projectsStore";
import { BookCover } from "../components/BookCover";
import { Popover } from "../components/Popover";
import { SHELF_STAND } from "../components/WoodShelf";
import { cn } from "../lib/cn";
import { notify } from "../lib/notify";
import { studioPath } from "../studio/studioRoutes";
import { AddBookCover } from "./AddBookCover";
import { CoverArt } from "./CoverArt";
import { editedAgo, libraryStatus, STATUS_LABEL, type LibraryStatus } from "./libraryLayout";

/**
 * One book on a library shelf, as two grid cells: the standing book (row 1,
 * on the board) and its label (row 2, under the board). The parent grid sets
 * the column; both cells use the shelf's `--lib-gap` for their side padding,
 * so books sit one gap apart and half a gap in from the board's ends.
 *
 * Animation hooks for the library timeline (GSAP only touches these outer
 * wrappers; BookCover's own hover lives on an inner element):
 * `[data-lib-book]` the standing book, `[data-lib-cover]` the board that swings
 * open, `[data-lib-pages]` the page block revealed behind it, `[data-lib-label]`.
 */

const CELL_PAD: CSSProperties = { paddingInline: "calc(var(--lib-gap) / 2)" };

/**
 * Every shelf has equal slots, sized so the widest format (11in landscape)
 * fills one. Other formats stand centred in their slot at the same scale, so
 * books line up from shelf to shelf and keep one size on every page.
 */
const SLOT_INCHES = 11;

export function bookWidth(format: BookSize): string {
  return `${((pageTrimInches(format).widthIn / SLOT_INCHES) * 100).toFixed(3)}%`;
}

/** Page block behind the front board, only visible while the book swings open. */
function PageBlock() {
  return (
    <span
      data-lib-pages
      aria-hidden
      className="pointer-events-none absolute inset-y-[1.5%] inset-x-[1%] rounded-[2px_4px_4px_2px] opacity-0"
      style={{
        background:
          "linear-gradient(90deg, rgba(120,90,50,0.22), rgba(120,90,50,0) 14%), repeating-linear-gradient(180deg, #fbf6ea 0 2px, #efe6d2 2px 3px)",
        boxShadow: "inset -2px 0 3px rgba(80,50,20,0.18)",
      }}
    />
  );
}

export interface ShelfBookProps {
  project: Project;
  format: BookSize;
  column: number;
  priority?: boolean;
  onOpen: (project: Project, bookEl: HTMLElement | null) => void;
  onDelete: (project: Project) => void;
  onCoverSettled?: (id: string) => void;
  /** Starts a drag-to-reorder (see `useShelfDrag`). */
  onDragPointerDown?: (e: ReactPointerEvent, id: string) => void;
  /** This book is being dragged: its slot shows a faint ghost. */
  lifted?: boolean;
  /** Keyboard/menu alternative to dragging. Omitted while reordering isn't possible. */
  onMove?: (dir: -1 | 1) => void;
  canMoveLeft?: boolean;
  canMoveRight?: boolean;
}

export function ShelfBook({
  project,
  format,
  column,
  onOpen,
  onDelete,
  onCoverSettled,
  onDragPointerDown,
  lifted = false,
  onMove,
  canMoveLeft = false,
  canMoveRight = false,
}: ShelfBookProps) {
  const renameProject = useProjectsStore((s) => s.renameProject);
  const duplicateProject = useProjectsStore((s) => s.duplicateProject);
  const bookRef = useRef<HTMLDivElement>(null);
  const status = libraryStatus(project);
  const languages = bookLanguagesOf(project.config);
  const width = bookWidth(format);

  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(project.title);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => setDraft(project.title), [project.title]);
  useEffect(() => {
    if (renaming) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [renaming]);

  const saveRename = async () => {
    const next = draft.trim();
    setRenaming(false);
    if (next && next !== project.title) {
      await renameProject(project.id, next);
      notify.success("Title updated");
    } else {
      setDraft(project.title);
    }
  };

  const duplicate = async () => {
    try {
      const id = await duplicateProject(project.id);
      if (id) notify.success("Book duplicated", "The copy is on your shelf.");
    } catch {
      notify.error("Could not duplicate this book");
    }
  };

  const open = (e: MouseEvent) => {
    // Let modified clicks open a new tab the normal way.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onOpen(project, bookRef.current);
  };

  const href = studioPath(project.id);

  return (
    <>
      <div
        ref={bookRef}
        data-lib-book
        data-lib-key={project.id}
        data-flip-id={`book-${project.id}`}
        className="relative z-10 self-end"
        style={{ gridColumn: column, gridRow: 1, paddingBottom: SHELF_STAND, ...CELL_PAD }}
        onPointerDown={onDragPointerDown ? (e) => onDragPointerDown(e, project.id) : undefined}
        // The browser's own link/image drag would steal the pointer from ours.
        onDragStart={(e) => e.preventDefault()}
      >
        <div
          className={cn("relative mx-auto transition-[opacity,filter] duration-200", lifted && "opacity-20 saturate-0")}
          style={{ width }}
        >
        <PageBlock />
        <a
          href={href}
          onClick={open}
          draggable={false}
          aria-label={`Open “${project.title || "Untitled story"}”`}
          className="block rounded-[4px] outline-none select-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-4 focus-visible:ring-offset-canvas"
        >
          <BookCover
            data-lib-cover
            format={format}
            media={
              <CoverArt
                project={project}
                format={format}
                drawing={status === "drawing"}
                onSettled={() => onCoverSettled?.(project.id)}
              />
            }
          />
        </a>
        </div>
      </div>

      <div
        data-lib-label
        data-lib-key={project.id}
        data-flip-id={`label-${project.id}`}
        className="relative min-w-0 pt-5 sm:pt-6"
        style={{ gridColumn: column, gridRow: 2, ...CELL_PAD }}
      >
        <div
          className={cn("mx-auto flex items-start gap-2 transition-opacity duration-200", lifted && "opacity-30")}
          style={{ width }}
        >
          <div className="min-w-0 flex-1">
            {renaming ? (
              <input
                ref={inputRef}
                value={draft}
                aria-label="Book title"
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => void saveRename()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void saveRename();
                  if (e.key === "Escape") {
                    setDraft(project.title);
                    setRenaming(false);
                  }
                }}
                className="-mx-1.5 -my-0.5 w-[calc(100%+0.75rem)] rounded-md border border-brand-300 bg-white px-1.5 py-0.5 font-editorial text-base font-semibold text-ink-900 outline-none focus:ring-2 focus:ring-brand-400/40 sm:text-lg"
              />
            ) : (
              <a
                href={href}
                onClick={open}
                tabIndex={-1}
                className="line-clamp-2 font-editorial text-base leading-snug font-semibold tracking-[-0.01em] text-ink-900 transition-colors hover:text-brand-600 sm:text-lg"
                title={project.title}
              >
                {project.title || "Untitled story"}
              </a>
            )}
            <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-xs text-ink-400 sm:text-sm">
              <StatusDot status={status} />
              <span className="font-medium text-ink-600">{STATUS_LABEL[status]}</span>
              <span aria-hidden>·</span>
              <span>Edited {editedAgo(project.updatedAt)}</span>
              {languages.length > 1 && (
                <>
                  <span aria-hidden>·</span>
                  <span
                    className="font-medium tracking-wide text-ink-600"
                    aria-label={`In ${languages.map(languageName).join(" and ")}`}
                  >
                    {languages.map(languageTag).join(" · ")}
                  </span>
                </>
              )}
            </p>
          </div>

          <Popover
            align="end"
            panelClassName="w-48 p-1.5"
            trigger={(isOpen) => (
              <span
                className={cn(
                  "-mt-0.5 -mr-1.5 flex size-8 items-center justify-center rounded-full text-ink-400 transition hover:bg-ink-100 hover:text-ink-800",
                  isOpen && "bg-ink-100 text-ink-800",
                )}
                title="Book options"
              >
                <MoreHorizontal className="size-4.5" />
                <span className="sr-only">Options for {project.title}</span>
              </span>
            )}
          >
            {(close) => (
              <div className="flex flex-col gap-0.5 text-sm font-medium text-ink-700">
                <MenuItem icon={BookOpen} onClick={() => { close(); onOpen(project, bookRef.current); }}>
                  Open
                </MenuItem>
                <MenuItem icon={Pencil} onClick={() => { close(); setRenaming(true); }}>
                  Rename
                </MenuItem>
                <MenuItem icon={Copy} onClick={() => { close(); void duplicate(); }}>
                  Duplicate
                </MenuItem>
                {onMove && (canMoveLeft || canMoveRight) && (
                  <>
                    <div className="my-1 h-px bg-ink-100" />
                    {canMoveLeft && (
                      <MenuItem icon={ArrowLeft} onClick={() => { close(); onMove(-1); }}>
                        Move left
                      </MenuItem>
                    )}
                    {canMoveRight && (
                      <MenuItem icon={ArrowRight} onClick={() => { close(); onMove(1); }}>
                        Move right
                      </MenuItem>
                    )}
                  </>
                )}
                <div className="my-1 h-px bg-ink-100" />
                <MenuItem icon={Trash2} danger onClick={() => { close(); onDelete(project); }}>
                  Delete
                </MenuItem>
              </div>
            )}
          </Popover>
        </div>
      </div>
    </>
  );
}

function MenuItem({
  icon: Icon,
  danger,
  onClick,
  children,
}: {
  icon: typeof BookOpen;
  danger?: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors",
        danger ? "text-danger-600 hover:bg-danger-50" : "hover:bg-ink-50 hover:text-ink-900",
      )}
    >
      <Icon className={cn("size-4", danger ? "text-danger-500" : "text-ink-400")} />
      {children}
    </button>
  );
}

function StatusDot({ status }: { status: LibraryStatus }) {
  if (status === "drawing") {
    return (
      <span aria-hidden className="relative flex size-2">
        <span className="absolute inset-0 animate-ping rounded-full bg-magic-400/70" />
        <span className="relative size-2 rounded-full bg-magic-500" />
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className={cn("size-2 rounded-full", status === "illustrated" ? "bg-success-500" : "bg-accent-400")}
    />
  );
}

export interface NewBookSlotProps {
  column: number;
  busy: boolean;
  onCreate: (bookEl: HTMLElement | null) => void;
  /** The label under the board ("New book"). Off in the empty state, which has its own copy. */
  showLabel?: boolean;
  /** Receives the standing book, for callers that start the open animation themselves. */
  bookRef?: MutableRefObject<HTMLElement | null>;
  /** Width of the book in its slot. Defaults to a square book at shelf scale. */
  width?: string;
}

/** The "+" volume, always first on page 1. */
export function NewBookSlot({
  column,
  busy,
  onCreate,
  showLabel = true,
  bookRef: outerRef,
  width = bookWidth("square"),
}: NewBookSlotProps) {
  const ownRef = useRef<HTMLDivElement>(null);
  const setRef = (el: HTMLDivElement | null) => {
    ownRef.current = el;
    if (outerRef) outerRef.current = el;
  };
  return (
    <>
      <div
        ref={setRef}
        data-lib-book
        data-lib-key="new-book"
        data-flip-id="book-new"
        className="relative z-10 self-end"
        style={{ gridColumn: column, gridRow: 1, paddingBottom: SHELF_STAND, ...CELL_PAD }}
      >
        <div className="relative mx-auto" style={{ width }}>
        <PageBlock />
        <button
          type="button"
          disabled={busy}
          onClick={() => onCreate(ownRef.current)}
          aria-label="Start a new book"
          className="group/new block w-full cursor-pointer rounded-[4px] outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-4 focus-visible:ring-offset-canvas disabled:cursor-wait"
        >
          <BookCover data-lib-cover format="square" media={<AddBookCover busy={busy} />} />
        </button>
        </div>
      </div>
      {showLabel && (
      <div
        data-lib-label
        data-lib-key="new-book"
        data-flip-id="label-new"
        className="pt-5 sm:pt-6"
        style={{ gridColumn: column, gridRow: 2, ...CELL_PAD }}
      >
        <button
          type="button"
          tabIndex={-1}
          disabled={busy}
          onClick={() => onCreate(ownRef.current)}
          className="mx-auto block text-left"
          style={{ width }}
        >
          <span className="block font-editorial text-base leading-snug font-semibold tracking-[-0.01em] text-brand-600 sm:text-lg">
            New book
          </span>
          <span className="mt-1.5 block text-xs text-ink-400 sm:text-sm">An idea is all you need</span>
        </button>
      </div>
      )}
    </>
  );
}
