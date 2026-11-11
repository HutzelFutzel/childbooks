/**
 * Client store for the admin Library: a pageable directory of every book, and a
 * read-only look inside one.
 *
 * Backed by `/admin/library` (mirror facts only — listing reads no book) and, for
 * an open book, `/admin/library/:key/book` + `/images/:blobId`, which need the
 * personal-data permission and leave an audit entry. The user pin is NOT held
 * here: the Library follows the same pinned user as the rest of the Books page
 * (`useAdminProjects.uid`), so the caller passes it in.
 */
import { create } from "zustand";
import { backendFetch } from "../platform/backend";
import {
  LIBRARY_PAGE_SIZE,
  type BookPreview,
  type LibraryPage,
  type LibraryRow,
} from "../core/analytics/library";

async function failure(res: Response, fallback: string): Promise<{ message: string; code?: string }> {
  try {
    const json = (await res.json()) as { error?: { message?: string; code?: string } };
    return { message: json.error?.message ?? fallback, code: json.error?.code };
  } catch {
    return { message: fallback };
  }
}

// ---- Pictures -------------------------------------------------------------------
//
// An <img> cannot send the admin's auth header, so a picture is fetched through
// `backendFetch` and shown from an object URL. Cached per book so scrolling back
// does not refetch, throttled so a long book does not fire fifty requests at once,
// and revoked when the book is closed.

const MAX_PARALLEL_PICTURES = 4;
let activePictures = 0;
const waiting: (() => void)[] = [];
/** The fetched bytes, per picture. Shared by the grid (one URL each) and the book viewer. */
const blobCache = new Map<string, Promise<Blob | null>>();
const pictureCache = new Map<string, Promise<string>>();

async function withPictureSlot<T>(work: () => Promise<T>): Promise<T> {
  if (activePictures >= MAX_PARALLEL_PICTURES) {
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  activePictures += 1;
  try {
    return await work();
  } finally {
    activePictures -= 1;
    waiting.shift()?.();
  }
}

/**
 * The bytes of one picture of one book, or `null` when it does not exist (the
 * owner's folder has no such file). Rejects on any other failure.
 */
function loadBookPictureBlob(key: string, blobId: string, size: "web" | "thumb"): Promise<Blob | null> {
  const cacheKey = `${key}/${blobId}/${size}`;
  const cached = blobCache.get(cacheKey);
  if (cached) return cached;
  const pending = withPictureSlot(async () => {
    const res = await backendFetch(
      `/admin/library/${encodeURIComponent(key)}/images/${encodeURIComponent(blobId)}?size=${size}`,
    );
    if (res.status === 404) return null;
    if (!res.ok) throw new Error((await failure(res, "Picture unavailable.")).message);
    return res.blob();
  });
  blobCache.set(cacheKey, pending);
  // A failed picture may work on a later try (a flaky network), so do not keep it.
  pending.catch(() => blobCache.delete(cacheKey));
  return pending;
}

/** An object URL for one picture of one book. Rejects when it cannot be shown. */
export function loadBookPicture(key: string, blobId: string, size: "web" | "thumb"): Promise<string> {
  const cacheKey = `${key}/${blobId}/${size}`;
  const cached = pictureCache.get(cacheKey);
  if (cached) return cached;
  const pending = loadBookPictureBlob(key, blobId, size).then((blob) => {
    if (!blob) throw new Error("Picture unavailable.");
    return URL.createObjectURL(blob);
  });
  pictureCache.set(cacheKey, pending);
  pending.catch(() => pictureCache.delete(cacheKey));
  return pending;
}

/**
 * Where the studio's page-drawing code gets this book's pictures from (see
 * `BlobSourceProvider`). It hands out a fresh object URL per call — the drawing
 * code revokes what it is given — over the same cached bytes.
 */
export function bookPictureSource(key: string) {
  return async (blobId: string, size: string): Promise<string | null> => {
    const blob = await loadBookPictureBlob(key, blobId, size === "thumb" ? "thumb" : "web");
    return blob ? URL.createObjectURL(blob) : null;
  };
}

/** Start fetching a picture so turning to it later is instant. Never rejects. */
export function prefetchBookPicture(key: string, blobId: string | undefined): void {
  if (!blobId) return;
  void loadBookPictureBlob(key, blobId, "web").catch(() => {});
}

function releaseBookPictures(): void {
  for (const pending of pictureCache.values()) {
    pending.then((url) => URL.revokeObjectURL(url)).catch(() => {});
  }
  pictureCache.clear();
  blobCache.clear();
}

// ---- Store ----------------------------------------------------------------------

/**
 * What the viewer needs to open a book. A directory row has more, but the economics
 * modal only knows the key, so this is the smallest thing both can supply.
 */
export interface BookTarget {
  key: string;
  title: string | null;
  /** A human label for whose book it is (masked email, or the uid). */
  ownerLabel: string | null;
  deletedAt: number | null;
}

/** The viewer target for a directory row. */
export function targetOfRow(row: LibraryRow): BookTarget {
  return {
    key: row.key,
    title: row.title,
    ownerLabel: row.owner.email ?? row.owner.name ?? row.uid,
    deletedAt: row.deletedAt,
  };
}

interface AdminLibraryState {
  rows: LibraryRow[];
  nextCursor: string | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  /** True once a first page has loaded for the current pin. */
  loaded: boolean;

  /** The book open in the preview, with what we know about it. */
  openTarget: BookTarget | null;
  book: BookPreview | null;
  bookLoading: boolean;
  bookError: string | null;
  /** The owner deleted it: there is nothing to show. */
  bookGone: boolean;
  /** Saved in a form the viewer cannot read (an older version). Retrying will not help. */
  bookIncompatible: boolean;

  /** Reload from the newest book, for the given pinned user (or everyone). */
  refresh: (uid: string) => Promise<void>;
  loadMore: (uid: string) => Promise<void>;
  openBook: (target: BookTarget) => Promise<void>;
  closeBook: () => void;
}

/**
 * Responses can land out of order (pin a user, then unpin before the first reply).
 * Each list request takes a ticket and only the newest is allowed to write.
 */
let listTicket = 0;
let bookTicket = 0;

function pageUrl(uid: string, cursor: string | null): string {
  const qs = new URLSearchParams({ limit: String(LIBRARY_PAGE_SIZE) });
  if (uid) qs.set("uid", uid);
  if (cursor) qs.set("cursor", cursor);
  return `/admin/library?${qs.toString()}`;
}

export const useAdminLibrary = create<AdminLibraryState>((set, get) => ({
  rows: [],
  nextCursor: null,
  loading: false,
  loadingMore: false,
  error: null,
  loaded: false,

  openTarget: null,
  book: null,
  bookLoading: false,
  bookError: null,
  bookGone: false,
  bookIncompatible: false,

  async refresh(uid) {
    const ticket = ++listTicket;
    set({ loading: true, error: null });
    try {
      const res = await backendFetch(pageUrl(uid, null));
      if (!res.ok) throw new Error((await failure(res, "Could not load the library.")).message);
      const page = (await res.json()) as LibraryPage;
      if (ticket !== listTicket) return;
      set({ rows: page.rows, nextCursor: page.nextCursor, loaded: true });
    } catch (err) {
      if (ticket !== listTicket) return;
      set({ error: (err as Error)?.message ?? "Could not load the library." });
    } finally {
      if (ticket === listTicket) set({ loading: false });
    }
  },

  async loadMore(uid) {
    const { nextCursor, loadingMore, loading } = get();
    if (!nextCursor || loadingMore || loading) return;
    const ticket = listTicket;
    set({ loadingMore: true, error: null });
    try {
      const res = await backendFetch(pageUrl(uid, nextCursor));
      if (!res.ok) throw new Error((await failure(res, "Could not load more books.")).message);
      const page = (await res.json()) as LibraryPage;
      // A refresh started meanwhile owns the list now; this page belongs to the old one.
      if (ticket !== listTicket) return;
      set((s) => ({ rows: [...s.rows, ...page.rows], nextCursor: page.nextCursor }));
    } catch (err) {
      if (ticket !== listTicket) return;
      set({ error: (err as Error)?.message ?? "Could not load more books." });
    } finally {
      set({ loadingMore: false });
    }
  },

  async openBook(target) {
    const ticket = ++bookTicket;
    releaseBookPictures();
    set({
      openTarget: target,
      book: null,
      bookLoading: true,
      bookError: null,
      bookGone: false,
      bookIncompatible: false,
    });
    // Reflect what the server settled about this book in the list and the header.
    const settle = (deletedAt: number | null) =>
      set((s) => ({
        rows: s.rows.map((r) => (r.key === target.key ? { ...r, deletedAt } : r)),
        openTarget:
          s.openTarget && s.openTarget.key === target.key ? { ...s.openTarget, deletedAt } : s.openTarget,
      }));
    try {
      const res = await backendFetch(`/admin/library/${encodeURIComponent(target.key)}/book`);
      if (ticket !== bookTicket) return;
      if (!res.ok) {
        const problem = await failure(res, "Could not open this book.");
        if (ticket !== bookTicket) return;
        if (problem.code === "book_gone") {
          settle(target.deletedAt ?? Date.now());
          set({ bookGone: true });
          return;
        }
        if (problem.code === "book_incompatible") {
          set({ bookIncompatible: true });
          return;
        }
        throw new Error(problem.message);
      }
      const book = (await res.json()) as BookPreview;
      if (ticket !== bookTicket) return;
      if (target.deletedAt) settle(null);
      // Opening asked the payment records, which can know a purchase the list's stamp missed.
      if (book.ordered) {
        set((s) => ({
          rows: s.rows.map((r) => (r.key === target.key && !r.ordered ? { ...r, ordered: true } : r)),
        }));
      }
      set({ book });
    } catch (err) {
      if (ticket !== bookTicket) return;
      set({ bookError: (err as Error)?.message ?? "Could not open this book." });
    } finally {
      if (ticket === bookTicket) set({ bookLoading: false });
    }
  },

  closeBook() {
    bookTicket++;
    releaseBookPictures();
    set({
      openTarget: null,
      book: null,
      bookLoading: false,
      bookError: null,
      bookGone: false,
      bookIncompatible: false,
    });
  },
}));
