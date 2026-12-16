/**
 * One ink for the story words of the whole book.
 *
 * Each picture is measured where its words sit (`chooseInk`). Read page by
 * page, that gives every page its own ink: white on a dark picture, a dark
 * tint on a light one, a plate where neither reads. Side by side the pages
 * then look like different books, and every other language's tone (derived
 * from that ink) changes from page to page too.
 *
 * So the book settles on one: the neutral ink (dark or white) that reads on
 * the most pages. Every page prints its words in it. A page where it reads
 * but only just gets a soft halo; a page where it does not gets a plate in
 * the book's one plate style. When that would put plates on more than a third
 * of the pages, every page gets one, so the plates are the book's look and
 * not an exception. Pure.
 */
import { BODY_CONTRAST, DARK_INK, LARGE_CONTRAST, LIGHT_INK, type InkChoice } from "./regionAnalysis";

export type BookInkTone = "dark" | "light";

export interface BookInk {
  tone: BookInkTone;
  /** The words' color on every page. */
  ink: string;
  /** Every page's words sit on a plate. */
  plateAll: boolean;
  /** Changes when the decision does, so the pages are inked again (`PageDesign.inkFor`). */
  key: string;
}

/** What a page's words need under the book's ink. */
export type BookInkTreatment = "none" | "halo" | "plate";

/** A reading's contrast for one of the neutral inks; null when an older reading did not measure it. */
export function contrastFor(reading: InkChoice, tone: BookInkTone): number | null {
  const measured = tone === "dark" ? reading.darkContrast : reading.lightContrast;
  if (typeof measured === "number") return measured;
  return reading.tone === tone ? reading.contrast : null;
}

/** The book's ink from every page's reading; null when no page has been measured. */
export function bookInkOf(readings: readonly InkChoice[]): BookInk | null {
  if (readings.length === 0) return null;
  const reads = (tone: BookInkTone) => readings.filter((r) => (contrastFor(r, tone) ?? 0) >= LARGE_CONTRAST).length;
  // Dark ink wins a tie: it is what a printed page is used to.
  const tone: BookInkTone = reads("light") > reads("dark") ? "light" : "dark";
  const plated = readings.filter((r) => (contrastFor(r, tone) ?? 0) < LARGE_CONTRAST).length;
  const plateAll = plated > 0 && plated * 3 > readings.length;
  return { tone, ink: tone === "dark" ? DARK_INK : LIGHT_INK, plateAll, key: `${tone}${plateAll ? "+plates" : ""}` };
}

/** What one page's words need under the book's ink. */
export function bookInkTreatment(reading: InkChoice, book: BookInk): BookInkTreatment {
  if (book.plateAll) return "plate";
  const contrast = contrastFor(reading, book.tone) ?? 0;
  if (contrast >= BODY_CONTRAST) return "none";
  return contrast >= LARGE_CONTRAST ? "halo" : "plate";
}

/** The key a page records once it is inked for this picture and this book ink. */
export function inkKey(blobId: string, book: BookInk | null): string {
  return book ? `${blobId}|${book.key}` : blobId;
}
