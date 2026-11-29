/**
 * Resolving a book's artwork ahead of a render pass.
 *
 * Every export used to let each page fetch its own illustration after the
 * render stage had already mounted, then start snapshotting — so the capture
 * loop raced twenty-five downloads and won, producing white pages with the
 * text still on them. Artwork is now fully in hand before anything mounts, and
 * the caller can show honest progress while it loads.
 */
import { dominantColor, spineColorsFor } from "../../core/print/coverColors";
import { getBlob } from "../../state/blobs";
import type { ResolvedArtwork } from "./PrintBook";

export interface LoadedArtwork {
  artwork: ResolvedArtwork;
  /** Revoke every object URL created for this pass. */
  dispose: () => void;
}

/** How many blobs to fetch at once. Enough to be quick, few enough to be kind. */
const FETCH_CONCURRENCY = 6;

/**
 * Fetch every blob and turn it into an object URL.
 *
 * A blob that can't be fetched is FATAL, not skipped. Skipping is how the blank
 * pages got out: an illustration that quietly failed to load left a page with
 * nothing on it, and every check downstream agreed the page was supposed to
 * look like that. If the artwork isn't here, the book isn't ready to sell, and
 * saying so is the only honest option.
 */
export async function loadArtwork(
  blobIds: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<LoadedArtwork> {
  const artwork: ResolvedArtwork = {};
  const urls: string[] = [];
  let done = 0;

  const dispose = () => {
    for (const url of urls) URL.revokeObjectURL(url);
    urls.length = 0;
  };

  const queue = [...blobIds];
  async function worker(): Promise<void> {
    for (;;) {
      const id = queue.shift();
      if (id === undefined) return;
      const blob = await getBlob(id);
      if (!blob) throw new Error("One of this book's illustrations is missing.");
      const url = URL.createObjectURL(blob);
      urls.push(url);
      artwork[id] = url;
      done += 1;
      onProgress?.(done, blobIds.length);
    }
  }

  try {
    await Promise.all(
      Array.from({ length: Math.min(FETCH_CONCURRENCY, queue.length) }, () => worker()),
    );
  } catch (err) {
    dispose();
    throw new Error(
      err instanceof Error && err.message.includes("missing")
        ? err.message
        : "We couldn't load this book's illustrations. Please check your connection and try again.",
    );
  }

  return { artwork, dispose };
}

/**
 * The same thing, for a render pass that has URLs rather than a session.
 *
 * The server-side renderer runs in a browser with no account: it can't read a
 * user's blobs out of Storage, so the backend hands it one URL per blob. They
 * still become object URLs — a page must not depend on a network fetch landing
 * before it's photographed, and canvas sampling of a cross-origin image would
 * be blocked.
 */
export async function loadArtworkFromUrls(
  sources: Record<string, string>,
  onProgress?: (done: number, total: number) => void,
): Promise<LoadedArtwork> {
  const artwork: ResolvedArtwork = {};
  const urls: string[] = [];
  const ids = Object.keys(sources);
  let done = 0;

  const dispose = () => {
    for (const url of urls) URL.revokeObjectURL(url);
    urls.length = 0;
  };

  const queue = [...ids];
  async function worker(): Promise<void> {
    for (;;) {
      const id = queue.shift();
      if (id === undefined) return;
      const res = await fetch(sources[id]);
      if (!res.ok) throw new Error("One of this book's illustrations is missing.");
      const url = URL.createObjectURL(await res.blob());
      urls.push(url);
      artwork[id] = url;
      done += 1;
      onProgress?.(done, ids.length);
    }
  }

  try {
    await Promise.all(
      Array.from({ length: Math.min(FETCH_CONCURRENCY, queue.length) }, () => worker()),
    );
  } catch (err) {
    dispose();
    throw err instanceof Error ? err : new Error("We couldn't load this book's illustrations.");
  }

  return { artwork, dispose };
}

export interface SpineColors {
  background: string;
  text: string;
}

/** Side of the square the cover is shrunk to before its colours are counted. */
const SPINE_SAMPLE_PX = 48;

/**
 * Pick spine colours from the front cover.
 *
 * The band should look like it belongs to the book, so the fill is the cover's
 * DOMINANT colour — not its average, which turns a blue sky over green grass
 * into mud. The title takes whichever of cream or near-black reads on it, and
 * the fill is deepened or lightened until it clearly does (see `spineColorsFor`).
 */
export async function spineColorsFrom(url: string | undefined): Promise<SpineColors> {
  if (!url) return spineColorsFor(null);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("cover not decodable"));
      image.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = SPINE_SAMPLE_PX;
    canvas.height = SPINE_SAMPLE_PX;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return spineColorsFor(null);
    ctx.drawImage(img, 0, 0, SPINE_SAMPLE_PX, SPINE_SAMPLE_PX);
    const { data } = ctx.getImageData(0, 0, SPINE_SAMPLE_PX, SPINE_SAMPLE_PX);
    return spineColorsFor(dominantColor(data, 4));
  } catch {
    return spineColorsFor(null);
  }
}
