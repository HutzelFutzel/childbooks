/**
 * How a page tells its languages apart (docs/MULTI_LANGUAGE.md, "Telling the
 * languages apart"): the lead prints in the box's text color; every other
 * language in a softer tone of that same color, mixed toward what is behind
 * it, so it reads as gray on a light page and as a lighter tone on a dark one.
 *
 * The tone follows each bound span's language, not the box, so lines that
 * alternate languages in one box alternate tones. A span the parent colored by
 * hand keeps their color. No flags, no tags in print.
 *
 * Pure: the editor's canvas, the preview and the print HTML all call
 * `spanInk`, so they can never disagree.
 */
import type { BookLanguageId } from "../config/bookLanguages";
import type { TextBox, TextSpan } from "../design";
import { BODY_CONTRAST, contrastRatio, hexLuminance, parseHexColor, toHexColor } from "./regionAnalysis";

/** How far the softer tone moves toward what is behind it, at most. */
const SOFT_MIX = 0.42;

/**
 * The contrast the softer tone keeps against plain paper behind a box with no
 * plate of its own. Art can sit behind such a box, and the ink was measured
 * against that art for the full color, so the softer tone keeps a margin
 * above the reading minimum (4.5:1) instead of spending all of it.
 */
const SOFT_MIN_ON_PAPER = 7;

const cache = new Map<string, string>();

function mix(a: [number, number, number], b: [number, number, number], t: number): string {
  return toHexColor(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
}

/**
 * The softer tone of an ink: mixed toward `behind` (the box's own plate, when
 * it has an opaque one) or toward paper (white behind dark ink, black behind
 * light ink), never below a readable contrast against it. An ink that cannot
 * be read as a hex color, or is already at the edge, stays as it is.
 */
export function softInk(ink: string, behind?: string): string {
  const key = `${ink}|${behind ?? ""}`;
  const known = cache.get(key);
  if (known) return known;
  const rgb = parseHexColor(ink);
  const inkLum = hexLuminance(ink);
  if (!rgb || inkLum == null) return ink;
  const plate = behind ? parseHexColor(behind) : null;
  const paper: [number, number, number] = inkLum < 0.4 ? [255, 255, 255] : [0, 0, 0];
  const back = plate ?? paper;
  const backLum = hexLuminance(toHexColor(...back))!;
  const floor = plate ? BODY_CONTRAST : SOFT_MIN_ON_PAPER;
  let out = ink;
  if (contrastRatio(inkLum, backLum) > floor) {
    for (let t = SOFT_MIX; t > 0.01; t -= 0.02) {
      const candidate = mix(rgb, back, t);
      if (contrastRatio(hexLuminance(candidate)!, backLum) >= floor) {
        out = candidate;
        break;
      }
    }
  }
  if (cache.size > 500) cache.clear();
  cache.set(key, out);
  return out;
}

/** An opaque plate color of the box, when it has one (a transparent or patterned plate is not "behind" for contrast). */
function plateOf(box: Pick<TextBox, "fill">): string | undefined {
  const fill = box.fill?.trim();
  return fill && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(fill) ? fill : undefined;
}

/**
 * The color a span prints in: its own color when the parent gave it one, the
 * box's color for the lead and the reader's own text, the softer tone of it
 * for another language. `lead` unknown (a page shown outside a book): the
 * box's color.
 */
export function spanInk(span: Pick<TextSpan, "color" | "source">, box: Pick<TextBox, "color" | "fill">, lead: BookLanguageId | undefined): string {
  if (span.color) return span.color;
  if (!lead || !span.source || span.source.lang === lead) return box.color;
  return softInk(box.color, plateOf(box));
}
