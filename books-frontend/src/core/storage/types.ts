/**
 * Storage interfaces. The app is local-first (no database yet): small JSON
 * documents go in a key-value store, large binary assets (generated images)
 * go in a blob store. Platform adapters implement these.
 */
import type { BlobSize } from "./blobVariants";

/** A value too big for the backend's per-document limit. Retrying the same value can never succeed. */
export class StoredValueTooLargeError extends Error {
  constructor(
    readonly key: string,
    readonly bytes: number,
    readonly limit: number,
  ) {
    super(`"${key}" is ${bytes} bytes, over the ${limit}-byte storage limit.`);
    this.name = "StoredValueTooLargeError";
  }
}

/** A write was attempted with no signed-in user (the session ended, or was never made). */
export class NotSignedInError extends Error {
  constructor() {
    super("Not signed in: storage operation requires authentication.");
    this.name = "NotSignedInError";
  }
}

export interface KeyValueStore {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
  /**
   * Fetch all stored values whose key starts with `prefix` in a single query.
   * Optional — backends without range queries fall back to `keys()` + `get()`.
   */
  listByPrefix?<T>(prefix: string): Promise<T[]>;
  /**
   * Every stored value under `prefix` as its raw JSON text, read from the server
   * rather than any local cache, unreadable ones included. Rejects when that
   * cannot be done, so a caller about to delete something never mistakes
   * "could not look" for "nothing there". Optional: without it, nothing can be
   * proven unused and callers must not delete.
   */
  readFreshByPrefix?(prefix: string): Promise<{ key: string; json: string }[]>;
  /**
   * Atomically read-modify-write a key inside a backend transaction. The mutator
   * receives the currently-stored value (or null) and returns the value to
   * persist; returning the previous value unchanged is a no-op. Guarantees the
   * write is based on the freshest committed state, so concurrent writers can't
   * silently clobber each other. Optional — backends without transactions omit
   * it, and callers fall back to {@link set}.
   */
  update?<T>(key: string, mutator: (prev: T | null) => T): Promise<T>;
  /**
   * Hear the stored size of each value written, in bytes. Optional: only backends that serialize the
   * value anyway can say it for free. Returns the function that stops listening.
   */
  onWrite?(listener: (key: string, bytes: number) => void): () => void;
}

export interface BlobStore {
  put(id: string, data: Blob): Promise<void>;
  /**
   * Read a picture at a size. `master` (the default) is the original bytes; a
   * smaller size resolves to null when no copy of that size has been made, and
   * the caller decides what to do instead (see `state/blobs.ts`).
   */
  get(id: string, size?: BlobSize): Promise<Blob | null>;
  /** Remove a picture and every smaller copy made from it. */
  remove(id: string): Promise<void>;
}

export interface StorageBackend {
  kv: KeyValueStore;
  blobs: BlobStore;
}
