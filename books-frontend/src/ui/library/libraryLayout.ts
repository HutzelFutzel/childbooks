import type { Project } from "../../core/types";
import { bookProductForConfig } from "../../core/book";
import { bookSizeFromAspect, type BookSize } from "../../core/config/options";

/**
 * Pure layout rules for the studio library: which format a book stands in,
 * which cloth it is bound in, and how a page of slots is split onto shelves.
 */

/** Slots per page. 12 divides evenly by 2, 3 and 4 columns, so every shelf on a full page is full. */
export const LIBRARY_PAGE_SIZE = 12;

/** One position on a shelf: the "new book" volume, or a project. */
export type ShelfSlot = { kind: "new" } | { kind: "book"; project: Project };

export function slotKey(slot: ShelfSlot): string {
  return slot.kind === "new" ? "new-book" : slot.project.id;
}

export function projectFormat(project: Project): BookSize {
  return bookSizeFromAspect(bookProductForConfig(project.config).aspect);
}

export function slotFormat(slot: ShelfSlot): BookSize {
  // The blank volume is square: neutral, and it doesn't suggest a format is already chosen.
  return slot.kind === "new" ? "square" : projectFormat(slot.project);
}

/**
 * Page `page` (1-based) of the library. Page 1 opens with the "new book"
 * volume, so it holds one book fewer than later pages.
 */
export function pageSlots(projects: readonly Project[], page: number, withNew: boolean): ShelfSlot[] {
  const firstPageBooks = withNew ? LIBRARY_PAGE_SIZE - 1 : LIBRARY_PAGE_SIZE;
  if (page <= 1) {
    const books = projects.slice(0, firstPageBooks).map((project) => ({ kind: "book", project }) as const);
    return withNew ? [{ kind: "new" }, ...books] : books;
  }
  const start = firstPageBooks + (page - 2) * LIBRARY_PAGE_SIZE;
  return projects.slice(start, start + LIBRARY_PAGE_SIZE).map((project) => ({ kind: "book", project }) as const);
}

/** Index (in the whole library) of the first book on page `page`. */
export function pageStartIndex(page: number, withNew: boolean): number {
  if (page <= 1) return 0;
  const firstPageBooks = withNew ? LIBRARY_PAGE_SIZE - 1 : LIBRARY_PAGE_SIZE;
  return firstPageBooks + (page - 2) * LIBRARY_PAGE_SIZE;
}

export function pageCount(bookCount: number, withNew: boolean): number {
  const firstPageBooks = withNew ? LIBRARY_PAGE_SIZE - 1 : LIBRARY_PAGE_SIZE;
  if (bookCount <= firstPageBooks) return 1;
  return 1 + Math.ceil((bookCount - firstPageBooks) / LIBRARY_PAGE_SIZE);
}

export function chunkShelves<T>(items: readonly T[], columns: number): T[][] {
  const shelves: T[][] = [];
  for (let i = 0; i < items.length; i += columns) shelves.push(items.slice(i, i + columns));
  return shelves;
}

/* ---------------------------------------------------------------------------
 * Book cloth
 * ------------------------------------------------------------------------- */

export type FoilKind = "gold" | "cream" | "ink";

export interface ClothTone {
  id: string;
  /** Multiplied with the neutral linen scan, so it reads ~20% darker on screen. */
  cloth: string;
  foil: FoilKind;
}

/** Muted bookbinding cloths. Picked per book from its id, so a book keeps its colour. */
export const CLOTH_TONES: readonly ClothTone[] = [
  { id: "oat", cloth: "#f4e6cc", foil: "ink" },
  { id: "sage", cloth: "#7f9670", foil: "gold" },
  { id: "rose", cloth: "#f2c6bd", foil: "ink" },
  { id: "ochre", cloth: "#eab95c", foil: "ink" },
  { id: "slate", cloth: "#9fb5cf", foil: "cream" },
  { id: "terracotta", cloth: "#e59a7b", foil: "cream" },
];

/** Cream cloth for the unwritten "new book" volume. */
export const BLANK_CLOTH = "#fbf1de";

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function clothFor(id: string): ClothTone {
  return CLOTH_TONES[hash(id) % CLOTH_TONES.length];
}

/* ---------------------------------------------------------------------------
 * Status line
 * ------------------------------------------------------------------------- */

const DRAWING_WINDOW_MS = 2 * 60 * 60_000;

export type LibraryStatus = "draft" | "drawing" | "illustrated";

/**
 * Three states a parent understands. A draw run is only marked done when the
 * book is next opened, so an old run counts as finished rather than drawing forever.
 */
export function libraryStatus(project: Project, now = Date.now()): LibraryStatus {
  const run = project.authoringState?.drawBook;
  if (run?.jobId && run.phase !== "done" && now - run.startedAt < DRAWING_WINDOW_MS) return "drawing";
  const illustrated = project.illustrations ? Object.keys(project.illustrations).length : 0;
  return illustrated > 0 ? "illustrated" : "draft";
}

export const STATUS_LABEL: Record<LibraryStatus, string> = {
  draft: "Draft",
  drawing: "Being drawn",
  illustrated: "Illustrated",
};

export function editedAgo(ts: number, now = Date.now()): string {
  const mins = Math.floor((now - ts) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  return new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
