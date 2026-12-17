/**
 * Colours the printed cover picks from its own artwork.
 *
 * The jacket spine and the jacket flaps are ours to colour, so they should look
 * like they belong to the book. Averaging the whole cover is the obvious way
 * and the wrong one: blue sky + green grass + skin tones averages to a muddy
 * grey-brown. Here the colour is the DOMINANT one (the most common hue, favouring
 * colourful pixels over paper-white or shadow), and the title ink is whichever
 * of cream or near-black actually reads on it — with the fill deepened or
 * lightened until it does.
 *
 * Pure and DOM-free: the browser (a canvas) and the backend (sharp) both feed
 * it raw pixels, so the spine and the flaps agree by construction.
 */
import { contrastRatio, relativeLuminance } from "../book/regionAnalysis";

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Ink for a dark spine / a light spine. */
export const SPINE_LIGHT_INK = "#fff8ec";
export const SPINE_DARK_INK = "#1f2933";

/** Fill used when there is no artwork to read. */
export const DEFAULT_SPINE_COLORS = { background: "#e8e2d6", text: SPINE_DARK_INK } as const;

/** WCAG contrast the spine title must reach against the spine fill. */
export const SPINE_MIN_CONTRAST = 4.5;

const clamp255 = (n: number) => Math.max(0, Math.min(255, Math.round(n)));

export function rgbToHex({ r, g, b }: Rgb): string {
  return `#${[r, g, b].map((c) => clamp255(c).toString(16).padStart(2, "0")).join("")}`;
}

function hexToRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.replace(/^#/, ""), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function luminanceOf(c: Rgb): number {
  return relativeLuminance(clamp255(c.r), clamp255(c.g), clamp255(c.b));
}

/**
 * The most common colour in a pixel buffer, ignoring near-white and near-black
 * so a cream page edge or a dark vignette can't win over the artwork itself.
 *
 * Pixels are bucketed to 4 bits per channel; a bucket's weight is its pixel
 * count scaled by how colourful it is (so a field of soft blue beats an equal
 * area of grey). The answer is the mean of the winning bucket's pixels, not the
 * bucket's corner, so it is a colour that really appears in the picture.
 *
 * `channels` is the stride: 3 for RGB, 4 for RGBA (transparent pixels skipped).
 * Returns null when nothing usable is in the buffer.
 */
export function dominantColor(data: ArrayLike<number>, channels: 3 | 4 = 3): Rgb | null {
  const count = new Uint32Array(4096);
  const sumR = new Float64Array(4096);
  const sumG = new Float64Array(4096);
  const sumB = new Float64Array(4096);
  let any = false;

  for (let i = 0; i + 2 < data.length; i += channels) {
    if (channels === 4 && data[i + 3] < 128) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    // Near-white paper and near-black shadow carry no hue worth matching.
    if (min > 238 || max < 22) continue;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    count[key] += 1;
    sumR[key] += r;
    sumG[key] += g;
    sumB[key] += b;
    any = true;
  }
  if (!any) return null;

  let best = -1;
  let bestWeight = 0;
  for (let key = 0; key < 4096; key++) {
    const n = count[key];
    if (n === 0) continue;
    const r = sumR[key] / n;
    const g = sumG[key] / n;
    const b = sumB[key] / n;
    const max = Math.max(r, g, b);
    const saturation = max === 0 ? 0 : (max - Math.min(r, g, b)) / max;
    const weight = n * (0.35 + saturation);
    if (weight > bestWeight) {
      bestWeight = weight;
      best = key;
    }
  }
  if (best < 0) return null;
  const n = count[best];
  return { r: sumR[best] / n, g: sumG[best] / n, b: sumB[best] / n };
}

/** Mix `c` toward `target` by `t` (0..1). */
function mix(c: Rgb, target: Rgb, t: number): Rgb {
  return {
    r: c.r + (target.r - c.r) * t,
    g: c.g + (target.g - c.g) * t,
    b: c.b + (target.b - c.b) * t,
  };
}

/**
 * The spine fill and title ink for a cover whose dominant colour is `color`.
 *
 * The ink is whichever of cream / near-black contrasts more with the fill. If
 * even that falls short of {@link SPINE_MIN_CONTRAST}, the fill is pushed away
 * from the ink (darker under cream, lighter under near-black) a step at a time
 * until it reads. The hue is kept; only the depth moves, so the spine stays the
 * cover's colour, just one that a title can sit on.
 */
export function spineColorsFor(color: Rgb | null): { background: string; text: string } {
  if (!color) return { ...DEFAULT_SPINE_COLORS };

  const light = hexToRgb(SPINE_LIGHT_INK);
  const dark = hexToRgb(SPINE_DARK_INK);
  let fill = { r: clamp255(color.r), g: clamp255(color.g), b: clamp255(color.b) };

  const withLight = contrastRatio(luminanceOf(fill), luminanceOf(light));
  const withDark = contrastRatio(luminanceOf(fill), luminanceOf(dark));
  const useLight = withLight >= withDark;
  const ink = useLight ? light : dark;
  const away = useLight ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };

  for (let step = 0; step < 12; step++) {
    if (contrastRatio(luminanceOf(fill), luminanceOf(ink)) >= SPINE_MIN_CONTRAST) break;
    fill = mix(fill, away, 0.12);
  }
  return { background: rgbToHex(fill), text: rgbToHex(ink) };
}

/** A colour as a pdf-lib friendly 0..1 triple. */
export function toUnitRgb(c: Rgb): Rgb {
  return { r: clamp255(c.r) / 255, g: clamp255(c.g) / 255, b: clamp255(c.b) / 255 };
}

/**
 * How much of the spine fill to wash over the spine's blurred cover art so the
 * title reads on every pixel of it.
 *
 * `pixels` is the art the title sits on (RGBA). The answer is the smallest
 * opacity, from `floor` up, at which every pixel mixed toward `fill` reaches
 * `minContrast` against `ink`. `fill` itself already reaches it (see
 * {@link spineColorsFor}), so 1 always works and is the ceiling.
 */
export function spineScrimAlpha(
  pixels: ArrayLike<number>,
  fill: string,
  ink: string,
  { floor = 0.2, minContrast = SPINE_MIN_CONTRAST }: { floor?: number; minContrast?: number } = {},
): number {
  const f = hexToRgb(fill);
  const inkLum = luminanceOf(hexToRgb(ink));
  const reads = (alpha: number) => {
    for (let i = 0; i + 3 < pixels.length; i += 4) {
      const p = mix({ r: pixels[i], g: pixels[i + 1], b: pixels[i + 2] }, f, alpha);
      if (contrastRatio(luminanceOf(p), inkLum) < minContrast) return false;
    }
    return true;
  };
  for (let alpha = Math.max(0, Math.min(1, floor)); alpha < 1; alpha += 0.05) {
    if (reads(alpha)) return Math.round(alpha * 100) / 100;
  }
  return 1;
}

/** Share of what the spine title sits on that must reach the title contrast. */
export const SPINE_TITLE_SHARE = 0.95;
/** Strongest glow put behind the spine title's letters before a band is laid under it. */
export const SPINE_HALO_MAX = 0.7;
/** Busyness (see {@link spineStripBusyness}) from which the art under the title is calmed. */
export const SPINE_BUSY_FROM = 0.025;
/** Busyness at which the calming blur reaches its strongest. */
export const SPINE_BUSY_FULL = 0.09;
/** Contrast from which a spine title stands clear of the art with no glow at all. */
export const SPINE_CLEAR_CONTRAST = 6;

/** Pixels of an RGBA buffer, at most `limit` of them, evenly picked. */
function samplePixels(pixels: ArrayLike<number>, limit = 24_000): Rgb[] {
  const total = Math.floor(pixels.length / 4);
  const step = Math.max(1, Math.floor(total / limit));
  const out: Rgb[] = [];
  for (let p = 0; p < total; p += step) {
    const i = p * 4;
    if (pixels[i + 3] < 128) continue;
    out.push({ r: pixels[i], g: pixels[i + 1], b: pixels[i + 2] });
  }
  return out;
}

/**
 * The contrast `ink` reaches on `share` of `colors`, each first mixed toward
 * `toward` by `alpha` (0 = as painted). A title only needs to read where its
 * letters are, and a few odd pixels under it don't stop that, so this is a
 * low percentile rather than the worst pixel.
 */
function contrastOnShare(colors: Rgb[], ink: Rgb, share: number, toward?: Rgb, alpha = 0): number {
  if (colors.length === 0) return 21;
  const inkLum = luminanceOf(ink);
  const values = colors.map((c) =>
    contrastRatio(luminanceOf(toward && alpha > 0 ? mix(c, toward, alpha) : c), inkLum),
  );
  values.sort((a, b) => a - b);
  const at = Math.min(values.length - 1, Math.max(0, Math.floor((1 - share) * values.length)));
  return values[at];
}

/**
 * How busy a strip of art is: the mean lightness step between points a
 * letter stroke apart (about 8% of the strip's width, which runs about 1.7 type sizes across), 0 = flat, about 0.1 =
 * leaves, waves, a crowd. Fine structure that crosses a title's strokes is what
 * makes it hard to read even when the colors contrast on average.
 */
export function spineStripBusyness(pixels: ArrayLike<number>, width: number, height: number): number {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (pixels.length < w * h * 4) return 0;
  const d = Math.max(1, Math.round(Math.min(w, h) * 0.08));
  const light = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return Math.sqrt(relativeLuminance(pixels[i], pixels[i + 1], pixels[i + 2]));
  };
  const stride = Math.max(1, Math.floor(Math.sqrt(((w - d) * (h - d)) / 20_000)));
  let sum = 0;
  let n = 0;
  for (let y = 0; y + d < h; y += stride) {
    for (let x = 0; x + d < w; x += stride) {
      const here = light(x, y);
      sum += Math.abs(here - light(x + d, y)) + Math.abs(here - light(x, y + d));
      n += 2;
    }
  }
  return n ? sum / n : 0;
}

/**
 * How far to blur the art under the spine title, in pixels, for a strip of
 * this busyness on a spine `widthPx` wide: nothing on calm art, up to 6% of the
 * spine's width on the busiest, so the scenery stays recognizable (shapes and
 * color remain, only the fine detail that crosses the letters goes).
 */
export function spineCalmBlurPx(busyness: number, widthPx: number): number {
  const t = (busyness - SPINE_BUSY_FROM) / (SPINE_BUSY_FULL - SPINE_BUSY_FROM);
  if (!(t > 0)) return 0;
  return Math.round(Math.min(1, t) * 0.06 * Math.max(0, widthPx) * 10) / 10;
}

/** How a spine title is set over the art it runs down. */
export interface SpineTitleTreatment {
  /** The title's color. */
  ink: string;
  /** A soft glow behind the letters, in a deep or pale shade of the art's own color. */
  halo: { color: string; alpha: number } | null;
  /**
   * Opacity of a band of the halo color laid under the title only, feathered
   * at its ends, for art the glow alone can't carry. 0 = none.
   */
  bandAlpha: number;
  /** The contrast the title reaches on {@link SPINE_TITLE_SHARE} of the art, treated. */
  contrast: number;
}

/**
 * The lightest touch that makes a spine title read on the art under it.
 *
 * `pixels` is that art (RGBA), already calmed (see {@link spineCalmBlurPx}).
 * In order, each step only when the one before isn't enough:
 *
 * 1. Ink: cream or near-black, whichever reads on more of the art.
 * 2. Halo: a glow behind the letters in the art's own dominant color, deepened
 *    (under cream) or lightened (under near-black), at the least opacity that
 *    makes the title reach {@link SPINE_MIN_CONTRAST}. Busy art, and art that
 *    contrasts less than {@link SPINE_CLEAR_CONTRAST}, gets at least a faint
 *    one, to lift the letters off it.
 * 3. Band: when the glow at {@link SPINE_HALO_MAX} still falls short, a band of
 *    the same color under the title, as faint as reaching the target allows.
 *
 * The art around the title is never touched: the spine stays the painting.
 */
export function spineTitleTreatment(
  pixels: ArrayLike<number>,
  { busyness = 0, share = SPINE_TITLE_SHARE, minContrast = SPINE_MIN_CONTRAST }: {
    busyness?: number;
    share?: number;
    minContrast?: number;
  } = {},
): SpineTitleTreatment {
  const colors = samplePixels(pixels);
  const light = hexToRgb(SPINE_LIGHT_INK);
  const dark = hexToRgb(SPINE_DARK_INK);
  const onLight = contrastOnShare(colors, light, share);
  const onDark = contrastOnShare(colors, dark, share);
  const useLight = onLight >= onDark;
  const ink = useLight ? light : dark;
  const plain = useLight ? onLight : onDark;

  // The halo: the art's color, pushed away from the ink well past the target
  // so a partial glow is enough; black or white only if the art has no color.
  const away = useLight ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
  let halo = dominantColor(pixels, 4) ?? mix(away, ink, 0.15);
  for (let step = 0; step < 20; step++) {
    if (contrastRatio(luminanceOf(halo), luminanceOf(ink)) >= Math.max(7, minContrast + 2.5)) break;
    halo = mix(halo, away, 0.12);
  }
  const haloHex = rgbToHex(halo);
  // Busy art, or art that only just contrasts, gets at least a whisper of glow.
  const clear = busyness < SPINE_BUSY_FROM && plain >= Math.max(minContrast, SPINE_CLEAR_CONTRAST);
  const floor = 0.3;
  const round = (n: number) => Math.round(n * 100) / 100;

  if (clear) {
    return { ink: rgbToHex(ink), halo: null, bandAlpha: 0, contrast: round(plain) };
  }
  for (let alpha = floor; alpha <= SPINE_HALO_MAX + 1e-9; alpha += 0.05) {
    const reached = contrastOnShare(colors, ink, share, halo, alpha);
    if (reached >= minContrast) {
      return {
        ink: rgbToHex(ink),
        halo: alpha > 0 ? { color: haloHex, alpha: round(alpha) } : null,
        bandAlpha: 0,
        contrast: round(reached),
      };
    }
  }
  // Glow and band stack: together they mix the art toward the halo color by
  // 1 − (1 − band)(1 − glow). Find the least total that reads, then the band.
  let total = SPINE_HALO_MAX;
  let reached = contrastOnShare(colors, ink, share, halo, total);
  while (reached < minContrast && total < 1) {
    total = Math.min(1, total + 0.025);
    reached = contrastOnShare(colors, ink, share, halo, total);
  }
  const band = 1 - (1 - total) / (1 - SPINE_HALO_MAX);
  return {
    ink: rgbToHex(ink),
    halo: { color: haloHex, alpha: SPINE_HALO_MAX },
    bandAlpha: round(Math.max(0.05, Math.min(1, band))),
    contrast: round(reached),
  };
}

/**
 * The spine title's font size: as large as the spine's width allows, shrunk
 * just enough that the whole line fits the space it runs along. A title that
 * doesn't fit is made smaller, never cut off.
 *
 * `measuredAt100` is the line's length at a 100px font size.
 */
export function fitSpineTitleSize(input: {
  maxSizePx: number;
  availableLengthPx: number;
  measuredAt100: number;
}): number {
  const max = Math.max(1, input.maxSizePx);
  if (!(input.measuredAt100 > 0) || !(input.availableLengthPx > 0)) return max;
  return Math.min(max, (100 * input.availableLengthPx) / input.measuredAt100);
}
