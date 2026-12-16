/**
 * Resolving a book's artwork ahead of a render pass.
 *
 * Every export used to let each page fetch its own illustration after the
 * render stage had already mounted, then start snapshotting — so the capture
 * loop raced twenty-five downloads and won, producing white pages with the
 * text still on them. Artwork is now fully in hand before anything mounts, and
 * the caller can show honest progress while it loads.
 */
import { dominantColor, spineColorsFor, spineScrimAlpha } from "../../core/print/coverColors";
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

/** A spine background painted from the cover's own art. */
export interface SpineArt extends SpineColors {
  /** The background picture, as a data URL, sized to the spine. */
  url: string;
}

/** Fraction of each cover panel, at its spine edge, that the spine is painted from. */
const SPINE_ART_EDGE_FRACTION = 0.1;

function decodeImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("cover not decodable"));
    image.src = url;
  });
}

/**
 * Paint the spine from the covers on either side of it.
 *
 * The back cover's spine-side edge runs into the front cover's, blended across
 * the band, then blurred until only colour and light are left: the spine reads
 * as part of one wraparound picture, not a stripe of flat colour, and nothing
 * on it has a hard edge for the binding's 1/16" of drift to knock off-centre.
 * A wash of the spine's own colour goes over it, just strong enough that the
 * title reads everywhere (see {@link spineScrimAlpha}).
 *
 * Null when there is no cover art to paint from; the caller keeps the flat fill.
 */
export async function spineArtFrom(input: {
  frontUrl: string | undefined;
  backUrl: string | undefined;
  widthPx: number;
  heightPx: number;
}): Promise<SpineArt | null> {
  const { frontUrl, backUrl } = input;
  if (!frontUrl && !backUrl) return null;
  try {
    const [front, back] = await Promise.all([
      frontUrl ? decodeImage(frontUrl) : Promise.resolve(null),
      backUrl ? decodeImage(backUrl) : Promise.resolve(null),
    ]);
    // A third of print resolution is plenty for a picture that is all blur.
    const w = Math.max(8, Math.round(input.widthPx / 3));
    const h = Math.max(8, Math.round(input.heightPx / 3));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;

    // The back cover's right edge and the front cover's left edge meet here.
    const edge = (img: HTMLImageElement, side: "left" | "right") => {
      const sw = Math.max(1, Math.round(img.naturalWidth * SPINE_ART_EDGE_FRACTION));
      const sx = side === "left" ? 0 : img.naturalWidth - sw;
      return { sx, sw };
    };
    const left = back ?? front!;
    const leftEdge = back ? edge(back, "right") : edge(front!, "left");
    ctx.drawImage(left, leftEdge.sx, 0, leftEdge.sw, left.naturalHeight, 0, 0, w, h);
    if (back && front) {
      const layer = document.createElement("canvas");
      layer.width = w;
      layer.height = h;
      const lctx = layer.getContext("2d");
      if (lctx) {
        const e = edge(front, "left");
        lctx.drawImage(front, e.sx, 0, e.sw, front.naturalHeight, 0, 0, w, h);
        const fade = lctx.createLinearGradient(0, 0, w, 0);
        fade.addColorStop(0.15, "rgba(0,0,0,0)");
        fade.addColorStop(0.85, "rgba(0,0,0,1)");
        lctx.globalCompositeOperation = "destination-in";
        lctx.fillStyle = fade;
        lctx.fillRect(0, 0, w, h);
        ctx.drawImage(layer, 0, 0);
      }
    }

    // Blur by shrinking to a handful of pixels and smoothing back up: no
    // transparent fringe at the edges, unlike a filter blur.
    const tiny = document.createElement("canvas");
    tiny.width = Math.max(2, Math.round(w / 8));
    tiny.height = Math.max(8, Math.round(h / 40));
    const tctx = tiny.getContext("2d");
    if (!tctx) return null;
    tctx.imageSmoothingEnabled = true;
    tctx.imageSmoothingQuality = "high";
    tctx.drawImage(canvas, 0, 0, tiny.width, tiny.height);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(tiny, 0, 0, w, h);

    const pixels = ctx.getImageData(0, 0, w, h).data;
    const colors = spineColorsFor(dominantColor(pixels, 4));
    const alpha = spineScrimAlpha(pixels, colors.background, colors.text);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = colors.background;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;

    return { ...colors, url: canvas.toDataURL("image/jpeg", 0.92) };
  } catch {
    return null;
  }
}

/**
 * Paint the spine from a wraparound's own spine band (`core/print/coverWrap`):
 * the painting stretched across the band this order gets, placed at its rows
 * (`rows`, fractions of the spine's height) with its first and last row carried
 * on above and below. Only as much of the spine's colour goes over it as the
 * title needs to read (see {@link spineScrimAlpha}); with no title, none.
 *
 * Null when the band can't be decoded; the caller paints from the covers.
 */
export async function spineArtFromWrap(input: {
  spineUrl: string;
  widthPx: number;
  heightPx: number;
  rows: { top: number; height: number };
  titled: boolean;
}): Promise<SpineArt | null> {
  try {
    const band = await decodeImage(input.spineUrl);
    const w = Math.max(2, Math.round(input.widthPx));
    const h = Math.max(8, Math.round(input.heightPx));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    const top = Math.round(input.rows.top * h);
    const rowsH = Math.max(1, Math.round(input.rows.height * h));
    const bw = band.naturalWidth;
    const bh = band.naturalHeight;
    ctx.drawImage(band, 0, 0, bw, bh, 0, top, w, rowsH);
    if (top > 0) ctx.drawImage(band, 0, 0, bw, 1, 0, 0, w, top);
    const below = h - (top + rowsH);
    if (below > 0) ctx.drawImage(band, 0, bh - 1, bw, 1, 0, top + rowsH, w, below);

    const pixels = ctx.getImageData(0, 0, w, h).data;
    const colors = spineColorsFor(dominantColor(pixels, 4));
    if (input.titled) {
      ctx.globalAlpha = spineScrimAlpha(pixels, colors.background, colors.text);
      ctx.fillStyle = colors.background;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    return { ...colors, url: canvas.toDataURL("image/jpeg", 0.92) };
  } catch {
    return null;
  }
}
