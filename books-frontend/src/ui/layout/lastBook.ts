/**
 * The book this device last had open, per user. A per-device convenience only
 * (so marketing chrome can offer "Continue <title>" without loading the whole
 * library): it may be missing, stale or cleared at any time, and every read
 * and write tolerates storage being unavailable.
 */
export interface LastBook {
  uid: string;
  id: string;
  title: string;
  at: number;
}

const KEY = "lastBook:v1";
/** Older than this, a "continue" nudge is more confusing than helpful. */
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 60;

export function rememberLastBook(book: Omit<LastBook, "at">): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...book, at: Date.now() } satisfies LastBook));
  } catch {
    // storage unavailable — the nudge simply won't show
  }
}

export function readLastBook(uid: string | null | undefined): LastBook | null {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const book = JSON.parse(raw) as Partial<LastBook>;
    if (
      book.uid !== uid ||
      typeof book.id !== "string" ||
      typeof book.title !== "string" ||
      typeof book.at !== "number" ||
      Date.now() - book.at > MAX_AGE_MS
    ) {
      return null;
    }
    return book as LastBook;
  } catch {
    return null;
  }
}

export function forgetLastBook(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
