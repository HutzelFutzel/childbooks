/**
 * Resolving a book's artwork ahead of a render pass.
 *
 * Every export used to let each page fetch its own illustration after the
 * render stage had already mounted, then start snapshotting — so the capture
 * loop raced twenty-five downloads and won, producing white pages with the
 * text still on them. Artwork is now fully in hand before anything mounts, and
 * the caller can show honest progress while it loads.
 */
import {
  dominantColor,
  spineCalmBlurPx,
  spineColorsFor,
  spineScrimAlpha,
  spineStripBusyness,
  spineTitleTreatment,
} from "../../core/print/coverColors";
import type { foldBackPlan } from "../../core/print/coverWrap";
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
  /** A glow behind the title's letters (see `spineTitleTreatment`). */
  halo?: { color: string; alpha: number };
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
 * The back cover rebuilt to meet its front across a fold, for a book painted
 * with a spine but ordered without one (`foldBackPlan`). A data URL of the
 * same size as the back's picture, or null when either picture can't be read
 * (the back then prints as painted).
 */
export async function foldBackFromWrap(input: {
  backUrl: string;
  spineUrl: string;
  plan: (size: { width: number; height: number }) => ReturnType<typeof foldBackPlan>;
}): Promise<string | null> {
  try {
    const [back, spine] = await Promise.all([decodeImage(input.backUrl), decodeImage(input.spineUrl)]);
    const width = back.naturalWidth;
    const height = back.naturalHeight;
    const plan = input.plan({ width, height });
    if (!plan) return null;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    const sw = spine.naturalWidth;
    const sh = spine.naturalHeight;
    ctx.drawImage(back, plan.back.x, plan.back.y, plan.back.w, plan.back.h);
    ctx.drawImage(spine, 0, 0, sw, sh, plan.spine.x, plan.spine.y, plan.spine.w, plan.spine.h);
    if (plan.beyond.w > 0) {
      ctx.drawImage(spine, sw - 1, 0, 1, sh, plan.beyond.x, plan.beyond.y, plan.beyond.w, plan.beyond.h);
    }
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

/**
 * Paint the spine from a wraparound's own spine band (`core/print/coverWrap`):
 * the painting stretched across the band this order gets, placed at its rows
 * (`rows`, fractions of the spine's height) with its first and last row carried
 * on above and below.
 *
 * The painting stays the painting: only the strip the title runs down is
 * touched, and only as much as it takes to read (see `spineTitleTreatment`).
 * Busy detail there is softened with a blur that fades out at the strip's
 * ends; the title's ink is picked for that strip; a glow behind the letters,
 * and on the hardest art a faint band under them, carry the rest.
 *
 * Null when the band can't be decoded; the caller paints from the covers.
 */
export async function spineArtFromWrap(input: {
  spineUrl: string;
  widthPx: number;
  heightPx: number;
  rows: { top: number; height: number };
  /** Where the title runs: its center, length and type size, in spine pixels. */
  title?: { centerYPx: number; lengthPx: number; sizePx: number };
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

    const colors = spineColorsFor(dominantColor(ctx.getImageData(0, 0, w, h).data, 4));
    const title = input.title;
    if (!title || !(title.lengthPx > 0) || !(title.sizePx > 0)) {
      return { ...colors, url: canvas.toDataURL("image/jpeg", 0.92) };
    }

    // The strip the letters and their glow cover.
    const pad = title.sizePx * 0.35;
    const y0 = Math.max(0, Math.floor(title.centerYPx - title.lengthPx / 2 - pad));
    const y1 = Math.min(h, Math.ceil(title.centerYPx + title.lengthPx / 2 + pad));
    const stripW = Math.min(w, Math.ceil(title.sizePx * 1.7));
    const x0 = Math.max(0, Math.floor((w - stripW) / 2));
    const stripH = Math.max(1, y1 - y0);
    const readStrip = () => ctx.getImageData(x0, y0, stripW, stripH).data;

    // 1. Calm: soften fine detail under the title, fading out at its ends.
    const busyness = spineStripBusyness(readStrip(), stripW, stripH);
    const blur = spineCalmBlurPx(busyness, w);
    const feather = Math.max(1, Math.min(stripH / 2, title.sizePx * 0.9));
    if (blur > 0) calmStrip(canvas, ctx, { y0, y1, blur, feather });

    // 2–4. Ink, glow, and a band under the title only when the glow can't.
    const treatment = spineTitleTreatment(readStrip(), { busyness });
    if (treatment.bandAlpha > 0) {
      const gradient = ctx.createLinearGradient(0, y0, 0, y1);
      const edge = Math.min(0.5, feather / stripH);
      gradient.addColorStop(0, "rgba(0,0,0,0)");
      gradient.addColorStop(edge, "rgba(0,0,0,1)");
      gradient.addColorStop(1 - edge, "rgba(0,0,0,1)");
      gradient.addColorStop(1, "rgba(0,0,0,0)");
      const tint = document.createElement("canvas");
      tint.width = w;
      tint.height = h;
      const tctx = tint.getContext("2d");
      if (tctx) {
        tctx.fillStyle = treatment.halo?.color ?? colors.background;
        tctx.fillRect(0, y0, w, stripH);
        tctx.globalCompositeOperation = "destination-in";
        tctx.fillStyle = gradient;
        tctx.fillRect(0, y0, w, stripH);
        ctx.globalAlpha = treatment.bandAlpha;
        ctx.drawImage(tint, 0, 0);
        ctx.globalAlpha = 1;
      }
    }
    return {
      background: colors.background,
      text: treatment.ink,
      ...(treatment.halo ? { halo: treatment.halo } : {}),
      url: canvas.toDataURL("image/jpeg", 0.92),
    };
  } catch {
    return null;
  }
}

/**
 * Blur the spine's rows `y0`..`y1` in place by `blur` pixels, blended in over
 * `feather` pixels at each end so no edge shows where the calm begins. The
 * spine's side columns are carried on past its folds first, so the blur
 * doesn't pull in transparent dark at the edges.
 */
function calmStrip(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  { y0, y1, blur, feather }: { y0: number; y1: number; blur: number; feather: number },
): void {
  const w = canvas.width;
  const h = canvas.height;
  const padX = Math.ceil(blur * 3);
  const padded = document.createElement("canvas");
  padded.width = w + padX * 2;
  padded.height = h;
  const pctx = padded.getContext("2d");
  const soft = document.createElement("canvas");
  soft.width = w;
  soft.height = h;
  const sctx = soft.getContext("2d");
  if (!pctx || !sctx) return;
  pctx.drawImage(canvas, padX, 0);
  pctx.drawImage(canvas, 0, 0, 1, h, 0, 0, padX, h);
  pctx.drawImage(canvas, w - 1, 0, 1, h, padX + w, 0, padX, h);
  sctx.filter = `blur(${blur}px)`;
  sctx.drawImage(padded, -padX, 0);
  sctx.filter = "none";
  const height = Math.max(1, y1 - y0);
  const edge = Math.min(0.5, feather / height);
  const gradient = sctx.createLinearGradient(0, y0, 0, y1);
  gradient.addColorStop(0, "rgba(0,0,0,0)");
  gradient.addColorStop(edge, "rgba(0,0,0,1)");
  gradient.addColorStop(1 - edge, "rgba(0,0,0,1)");
  gradient.addColorStop(1, "rgba(0,0,0,0)");
  sctx.globalCompositeOperation = "destination-in";
  sctx.fillStyle = gradient;
  sctx.fillRect(0, 0, w, h);
  ctx.drawImage(soft, 0, 0);
}
