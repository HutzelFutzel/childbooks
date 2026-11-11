/**
 * Wire shapes for the admin **Library**: every book anyone has made, and a
 * read-only look inside one.
 *
 * Shared by the backend (`functions/src/library.ts`) and the admin UI, so the two
 * cannot disagree about a row. Pure data — no Firebase, no React.
 *
 * The Library is built on the server-owned project mirrors (`projects/{uid}__{id}`),
 * never on the books themselves: a mirror is small, queryable and written by the
 * backend. The book's content is only read when an admin opens one, and that step
 * is permission-gated and audit-logged.
 */
import type { Project } from "../types";

/** Rows per directory page. The server clamps to this; the UI asks for it. */
export const LIBRARY_PAGE_SIZE = 50;

/** Who owns a book. Masked unless the admin holds the personal-data permission. */
export interface LibraryOwner {
  email: string | null;
  name: string | null;
  /** True when `email` / `name` are masked for this admin. */
  masked: boolean;
}

/** One book in the directory — mirror facts only, so listing never reads a book. */
export interface LibraryRow {
  /** Mirror key (`uid__projectId`); what the book endpoints take. */
  key: string;
  uid: string;
  projectId: string;
  owner: LibraryOwner;
  /** The user's 1-based book number (first book, second book, …). */
  seq: number;
  title: string | null;
  /** Where the client last said the book was (`setup`, `story`, …), if it ever did. */
  stage: string | null;
  pages: number;
  illustrated: number;
  createdAt: number;
  lastActionAt: number;
  /**
   * When the user deleted the book, if they did. Client-reported and corrected
   * whenever an admin opens the book, so treat it as "probably deleted".
   */
  deletedAt: number | null;
  /**
   * Draft (false) or ready (true): has the book been paid for, as a print order or
   * an ebook? Read from the stamp the server writes when a payment lands, so a book
   * bought before that stamp existed reads as a draft here until an admin opens it
   * (opening asks the payment records and corrects the row).
   */
  ordered: boolean;
  /** When it was first paid for, when known. */
  orderedAt: number | null;
}

export interface LibraryPage {
  rows: LibraryRow[];
  /** Pass back as `cursor` for the next page; null on the last one. */
  nextCursor: string | null;
}

/** A person (or animal, toy…) in the story, with their portrait when there is one. */
export interface BookPreviewPerson {
  id: string;
  name: string;
  role?: string;
  species?: string;
  age?: number;
  /** A user blob id, served by the image endpoint. */
  portraitBlobId?: string;
}

/** One cover or page: its words and its current picture. */
export interface BookPreviewPage {
  id: string;
  kind: "front-cover" | "back-cover" | "page";
  /** "Front cover", "Page 3", … */
  label: string;
  text: string;
  /** The current picture, or null when none has been drawn. */
  blobId: string | null;
}

/** A read-only snapshot of a book: its words, its cast and its current pictures. */
export interface BookPreview {
  key: string;
  uid: string;
  projectId: string;
  title: string;
  subtitle: string;
  author: string;
  stage: string;
  /** Book language id (`en-US`, …). */
  language: string | null;
  ageRangeId: string | null;
  /** Art style preset id. */
  artStyle: string | null;
  createdAt: number;
  /** When the stored copy was last saved — the editor can be ahead of it. */
  savedAt: number;
  /**
   * Whether the book has been paid for: false is a draft, true is ready (ordered).
   * Settled by the server from the payment records, not by the book's own contents,
   * so it is the same answer the Library list gives.
   */
  ordered: boolean;
  /** When it was first paid for, when known. */
  orderedAt: number | null;
  story: string;
  cast: BookPreviewPerson[];
  pages: BookPreviewPage[];
  /**
   * Set when the book's page plan is saved in a form the viewer cannot read, so an
   * empty page list means "cannot show" rather than "none yet".
   */
  partial?: boolean;
  /**
   * The book reduced to what drawing it needs (see `core/book/bookView.ts`): pages,
   * the current picture on each, and the design layer. Absent when the book has no
   * readable page plan; the overview above is then all there is to show.
   */
  view?: Project;
}

// ---- Paging cursor ------------------------------------------------------------

/**
 * The directory is ordered by `lastActionAt` (newest first) with the mirror key as
 * the tiebreak, so a cursor is exactly that pair. Two books can share a timestamp;
 * without the key a page boundary there would skip or repeat a row.
 */
export interface LibraryCursor {
  lastActionAt: number;
  key: string;
}

export function encodeLibraryCursor(cursor: LibraryCursor): string {
  return `${Math.trunc(cursor.lastActionAt)}:${cursor.key}`;
}

/** Null for anything that is not a cursor this module produced. */
export function parseLibraryCursor(raw: unknown): LibraryCursor | null {
  if (typeof raw !== "string") return null;
  const match = /^(\d{1,16}):(.{1,400})$/.exec(raw);
  if (!match) return null;
  const lastActionAt = Number(match[1]);
  if (!Number.isFinite(lastActionAt)) return null;
  return { lastActionAt, key: match[2] };
}
