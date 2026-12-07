"use client";

import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import type { Project } from "../../core/types";
import { SHELF_SCOPE_STYLE, SHELF_STAND, WoodShelf } from "../components/WoodShelf";
import { cn } from "../lib/cn";
import { chunkShelves, slotFormat, slotKey, type ShelfSlot } from "./libraryLayout";
import { bookWidth, NewBookSlot, ShelfBook } from "./ShelfBook";

/**
 * Every shelf is the same grid of equal slots (3, or 2 on phones), so books
 * and labels line up from shelf to shelf. Each book stands centred in its
 * slot at one shared scale (see `bookWidth`): landscape fills the slot,
 * square and portrait are narrower, portrait stands taller.
 */
export const LIBRARY_ROOT_STYLE = {
  "--lib-gap": "clamp(14px, 4.4cqw, 48px)",
} as CSSProperties;

/** One board with whatever stands on it (row 1) and the labels under it (row 2). */
export function ShelfRow({
  columns,
  className,
  children,
}: {
  columns: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      data-lib-shelf
      role="list"
      className={cn("grid", className)}
      style={{ ...SHELF_SCOPE_STYLE, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      <WoodShelf data-lib-board className="self-end" style={{ gridColumn: "1 / -1", gridRow: 1 }} />
      {children}
    </div>
  );
}

export interface LibraryShelvesProps {
  slots: readonly ShelfSlot[];
  columns: number;
  creating: boolean;
  onCreate: (bookEl: HTMLElement | null) => void;
  onOpen: (project: Project, bookEl: HTMLElement | null) => void;
  onDelete: (project: Project) => void;
  onCoverSettled: (id: string) => void;
  /** Reordering, when it's possible (not while searching). */
  reorder?: {
    draggingId: string | null;
    onPointerDown: (e: ReactPointerEvent, id: string) => void;
    move: (id: string, dir: -1 | 1) => void;
    canMove: (id: string, dir: -1 | 1) => boolean;
  };
}

export function LibraryShelves({
  slots,
  columns,
  creating,
  onCreate,
  onOpen,
  onDelete,
  onCoverSettled,
  reorder,
}: LibraryShelvesProps) {
  const shelves = chunkShelves(slots, columns);

  return (
    <div className="flex flex-col gap-y-[clamp(44px,7vw,88px)]">
      {shelves.map((shelf, i) => (
        <ShelfRow key={i} columns={columns}>
          {shelf.map((slot, j) =>
            slot.kind === "new" ? (
              <div key={slotKey(slot)} role="listitem" className="contents">
                <NewBookSlot column={j + 1} busy={creating} onCreate={onCreate} />
              </div>
            ) : (
              <div key={slotKey(slot)} role="listitem" className="contents">
                <ShelfBook
                  project={slot.project}
                  format={slotFormat(slot)}
                  column={j + 1}
                  onOpen={onOpen}
                  onDelete={onDelete}
                  onCoverSettled={onCoverSettled}
                  onDragPointerDown={reorder?.onPointerDown}
                  lifted={reorder?.draggingId === slot.project.id}
                  onMove={reorder ? (dir) => reorder.move(slot.project.id, dir) : undefined}
                  canMoveLeft={reorder?.canMove(slot.project.id, -1)}
                  canMoveRight={reorder?.canMove(slot.project.id, 1)}
                />
              </div>
            ),
          )}
        </ShelfRow>
      ))}
    </div>
  );
}

/** Loading state: the same boards, with blank cloth books breathing on them. */
export function LibrarySkeleton({ columns }: { columns: number }) {
  const widths = Array.from({ length: columns }, () => 8.5);
  return (
    <div aria-busy="true" aria-label="Loading your books" className="flex flex-col">
      <ShelfRow columns={columns}>
        {widths.map((_, j) => (
          <div key={j} className="contents">
            <div
              className="relative z-10 self-end"
              style={{ gridColumn: j + 1, gridRow: 1, paddingBottom: SHELF_STAND, paddingInline: "calc(var(--lib-gap) / 2)" }}
            >
              <div
                className="mx-auto aspect-square animate-pulse rounded-[3px_5px_5px_3px] bg-paper-400 shadow-[0_1px_1px_rgba(44,23,7,0.2),3px_8px_14px_-4px_rgba(44,23,7,0.18)]"
                style={{ width: bookWidth("square"), animationDelay: `${j * 120}ms` }}
              />
            </div>
            <div className="pt-6" style={{ gridColumn: j + 1, gridRow: 2, paddingInline: "calc(var(--lib-gap) / 2)" }}>
              <div className="mx-auto" style={{ width: bookWidth("square") }}>
              <div className="h-4 w-3/4 animate-pulse rounded-full bg-ink-100" />
              <div className="mt-2.5 h-3 w-1/2 animate-pulse rounded-full bg-ink-100/70" />
              </div>
            </div>
          </div>
        ))}
      </ShelfRow>
    </div>
  );
}
