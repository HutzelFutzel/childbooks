/**
 * How a page tells its languages apart (docs/MULTI_LANGUAGE.md, "Telling the
 * languages apart"): the lead prints in the box's text color; the second
 * language in a softer tone of that same color, mixed toward what is behind
 * it, so it reads as gray on a light page and as a lighter tone on a dark one;
 * the third in a warm tone of its own (rust on a light page, gold on a dark
 * one), so no two languages ever share a color.
 *
 * A color the parent chose for a language (`config.languages.colors`, "make
 * the German text yellow") replaces its default tone on every page.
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
import type { BookLanguages } from "../types";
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

/** What a page needs to know to color its languages: the lead, the others in their order, and any color the parent chose. */
export interface LanguageInks {
  lead: BookLanguageId;
  others?: readonly BookLanguageId[];
  colors?: BookLanguages["colors"];
}

/** The hue the third language leans toward: rust behind dark ink on a light page, gold behind light ink on a dark one. */
const THIRD_DARK = "#8a3b1f";
const THIRD_LIGHT = "#ffd27a";
const THIRD_MIX = 0.8;

const warmCache = new Map<string, string>();

/**
 * The third language's tone: the ink leaned toward a warm hue, as far as it
 * keeps the same readable contrast as the softer tone. Distinct from both the
 * lead's ink and the second language's gray.
 */
export function warmInk(ink: string, behind?: string): string {
  const key = `${ink}|${behind ?? ""}`;
  const known = warmCache.get(key);
  if (known) return known;
  const rgb = parseHexColor(ink);
  const inkLum = hexLuminance(ink);
  if (!rgb || inkLum == null) return ink;
  const plate = behind ? parseHexColor(behind) : null;
  const dark = inkLum < 0.4;
  const back = plate ?? (dark ? ([255, 255, 255] as [number, number, number]) : ([0, 0, 0] as [number, number, number]));
  const backLum = hexLuminance(toHexColor(...back))!;
  const floor = plate ? BODY_CONTRAST : SOFT_MIN_ON_PAPER;
  const hue = parseHexColor(dark ? THIRD_DARK : THIRD_LIGHT)!;
  let out = ink;
  for (let t = THIRD_MIX; t > 0.01; t -= 0.04) {
    const candidate = mix(rgb, hue, t);
    if (contrastRatio(hexLuminance(candidate)!, backLum) >= floor) {
      out = candidate;
      break;
    }
  }
  if (warmCache.size > 500) warmCache.clear();
  warmCache.set(key, out);
  return out;
}

function inksOf(inks: LanguageInks | BookLanguageId | undefined): LanguageInks | undefined {
  return typeof inks === "string" ? { lead: inks } : inks;
}

/**
 * The default ink of a language in a box, with no color chosen for it: the
 * box's color for the lead, the softer tone for the second language, the warm
 * tone for the third.
 */
export function defaultLanguageInk(lang: BookLanguageId, box: Pick<TextBox, "color" | "fill">, inks: LanguageInks): string {
  if (lang === inks.lead) return box.color;
  const rank = inks.others?.indexOf(lang) ?? -1;
  return rank >= 1 ? warmInk(box.color, plateOf(box)) : softInk(box.color, plateOf(box));
}

/** A language's ink in a box: the color the parent chose for it, else its default tone. */
export function languageInk(lang: BookLanguageId, box: Pick<TextBox, "color" | "fill">, inks: LanguageInks): string {
  return inks.colors?.[lang] ?? defaultLanguageInk(lang, box, inks);
}

/**
 * The color a span prints in: its own color when the parent gave it one, else
 * its language's color (`languageInk`). The reader's own unbound text, and a
 * page shown outside a book (no inks), print in the box's color. A bare lead
 * is still accepted, for callers that know nothing else.
 */
export function spanInk(
  span: Pick<TextSpan, "color" | "source">,
  box: Pick<TextBox, "color" | "fill">,
  inks: LanguageInks | BookLanguageId | undefined,
): string {
  if (span.color) return span.color;
  const known = inksOf(inks);
  if (!known || !span.source) return box.color;
  return languageInk(span.source.lang, box, known);
}

/** Whether a span takes a color other than its box's (so a renderer that inherits the box's color must set one). */
export function spanTakesOwnInk(span: Pick<TextSpan, "color" | "source">, inks: LanguageInks | BookLanguageId | undefined): boolean {
  if (span.color) return true;
  const known = inksOf(inks);
  if (!known || !span.source) return false;
  return span.source.lang !== known.lead || Boolean(known.colors?.[span.source.lang]);
}
