import { create } from "zustand";
import { getStorage } from "../platform/storage";

/**
 * The order the user arranged their library shelves in, by dragging books.
 *
 * Kept as one small document of its own (`library-order` in the user's
 * key-value store) rather than a field on every project: reordering then never
 * rewrites (and re-dates) the books themselves, and a guest who upgrades keeps
 * the arrangement because the store follows the uid.
 *
 * Until the user drags anything the list is empty and the shelves are simply
 * newest first. Books missing from the list (new ones, duplicates) stand at
 * the front, so a fresh book always appears next to the "+".
 */

const KEY = "library-order";

interface StoredOrder {
  ids: string[];
}

interface LibraryOrderState {
  /** Whose order is loaded; a different uid means it has to be loaded again. */
  uid: string | null;
  ids: string[];
  loaded: boolean;
  load: (uid: string) => Promise<void>;
  /** Replace the order (optimistic; saving is best-effort). */
  save: (ids: string[]) => void;
}

export const useLibraryOrderStore = create<LibraryOrderState>((set, get) => ({
  uid: null,
  ids: [],
  loaded: false,

  async load(uid) {
    if (get().uid === uid && get().loaded) return;
    set({ uid, ids: [], loaded: false });
    try {
      const backend = await getStorage();
      const stored = await backend.kv.get<StoredOrder>(KEY);
      if (get().uid !== uid) return;
      set({ ids: Array.isArray(stored?.ids) ? stored.ids.filter((id) => typeof id === "string") : [], loaded: true });
    } catch {
      // No saved order is the same as never having arranged the shelves.
      if (get().uid === uid) set({ loaded: true });
    }
  },

  save(ids) {
    set({ ids });
    void (async () => {
      try {
        const backend = await getStorage();
        await backend.kv.set(KEY, { ids } satisfies StoredOrder);
      } catch {
        /* best-effort: the order still holds for this session */
      }
    })();
  },
}));

/**
 * Projects (already newest first) in library order: ones the user hasn't
 * placed yet first, then the arranged ones in their saved order.
 */
export function applyLibraryOrder<T extends { id: string }>(newestFirst: readonly T[], ids: readonly string[]): T[] {
  if (ids.length === 0) return [...newestFirst];
  const rank = new Map(ids.map((id, i) => [id, i]));
  const unplaced = newestFirst.filter((p) => !rank.has(p.id));
  const placed = newestFirst.filter((p) => rank.has(p.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  return [...unplaced, ...placed];
}

/** `ids` with the item at `from` moved to `to`. */
export function moveId(ids: readonly string[], from: number, to: number): string[] {
  const next = [...ids];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
