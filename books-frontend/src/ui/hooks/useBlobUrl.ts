import { createContext, useContext, useEffect, useState } from "react";
import { getBlobUrl } from "../../state/blobs";
import type { BlobSize } from "../../core/storage/blobVariants";

/**
 * Where pictures come from. By default a blob id is read from the signed-in user's
 * own storage. A viewer showing someone else's book (the admin Library) provides
 * its own source instead, so the same page-drawing code works without ever
 * touching this device's blob cache.
 *
 * Contract: resolve to a fresh object URL (the hook revokes it when it is done) or
 * `null` when the picture does not exist; reject for anything else.
 */
export type BlobSource = (blobId: string, size: BlobSize) => Promise<string | null>;

const BlobSourceContext = createContext<BlobSource | null>(null);
export const BlobSourceProvider = BlobSourceContext.Provider;

/**
 * How a blob resolved. Tiles need this to tell "still fetching" apart from
 * "there is nothing to fetch" and "the fetch failed" — collapsing those into a
 * null URL is what turns a bucket misconfiguration (CORS, rules) into an
 * infinite shimmer instead of a visible problem.
 */
export type BlobStatus = "idle" | "loading" | "ready" | "missing" | "error";

export interface BlobUrlState {
  url: string | null;
  status: BlobStatus;
}

/**
 * Resolve a stored blob id into an object URL plus its load status.
 *
 * `size` is how much picture this spot needs. The default, `web`, is a page on a
 * screen; pass `thumb` for a tile, strip or avatar so a grid of them costs a few
 * kilobytes each, and `master` only where the original pixels matter.
 */
export function useBlobUrlState(blobId: string | undefined, size: BlobSize = "web"): BlobUrlState {
  const [state, setState] = useState<BlobUrlState>({ url: null, status: "idle" });
  const source = useContext(BlobSourceContext);

  useEffect(() => {
    let active = true;
    let created: string | null = null;
    if (!blobId) {
      setState({ url: null, status: "idle" });
      return;
    }
    setState({ url: null, status: "loading" });
    void (source ?? getBlobUrl)(blobId, size)
      .then((u) => {
        if (!active) {
          if (u) URL.revokeObjectURL(u);
          return;
        }
        created = u;
        // A null here means the object genuinely isn't in the bucket; the store
        // throws for every other failure.
        setState({ url: u, status: u ? "ready" : "missing" });
      })
      .catch((err) => {
        // A rejection here (e.g. a CORS/permission failure fetching the blob)
        // would otherwise be swallowed, leaving the thumbnail silently empty.
        console.error(`useBlobUrl: failed to load blob ${blobId}`, err);
        if (active) setState({ url: null, status: "error" });
      });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [blobId, size, source]);

  return state;
}

/** Object URL for a stored blob, or null while loading/missing/failed. */
export function useBlobUrl(blobId: string | undefined, size: BlobSize = "web"): string | null {
  return useBlobUrlState(blobId, size).url;
}
