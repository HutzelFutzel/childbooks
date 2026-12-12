/**
 * The fonts a book prints with, and whether they print every letter of every
 * language it is in (docs/MULTI_LANGUAGE.md, "Pages, layouts and print":
 * Turkish ı ş ğ, Polish ą ł ż). A font that cannot is named by the editor (with
 * the nearest one that can) and fails the print check, so no letter is ever
 * swapped for a fallback face without the parent seeing it.
 *
 * Pure.
 */
import type { BookLanguageId } from "../config/bookLanguages";
import { familyCoverage } from "../config/fontCoverage";
import { getBookLanguage } from "../config/bookLanguages";
import type { BookDesign, PageDesign, TextParagraph } from "../design";
import type { Project } from "../types";
import { bookLanguagesOf } from "./bookLanguages";

function paragraphFamilies(paragraphs: readonly TextParagraph[], out: Set<string>): void {
  for (const paragraph of paragraphs) for (const span of paragraph.spans) if (span.fontFamily && span.text.trim()) out.add(span.fontFamily);
}

function pageFamilies(page: PageDesign, out: Set<string>): void {
  for (const box of page.textBoxes) {
    if (box.hidden || !box.paragraphs.some((p) => p.spans.some((span) => span.text.trim()))) continue;
    out.add(box.fontFamily);
    paragraphFamilies(box.paragraphs, out);
  }
  for (const shape of page.shapes ?? []) {
    if (!shape.text || !shape.text.paragraphs.some((p) => p.spans.some((span) => span.text.trim()))) continue;
    out.add(shape.text.fontFamily);
    paragraphFamilies(shape.text.paragraphs, out);
  }
}

/** The pages (ids) whose words print in a font family. */
export function pagesUsingFont(design: BookDesign | undefined, family: string): string[] {
  if (!design) return [];
  return Object.entries(design.pages)
    .filter(([, page]) => {
      const out = new Set<string>();
      pageFamilies(page, out);
      return out.has(family);
    })
    .map(([id]) => id);
}

/** Every font family the book's words print in (boxes and shapes with words, and the spans inside them). */
export function bookFontFamilies(design: BookDesign | undefined): string[] {
  if (!design) return [];
  const out = new Set<string>();
  for (const page of Object.values(design.pages)) pageFamilies(page, out);
  return [...out].sort();
}

export interface FontGap {
  family: string;
  /** The book's languages whose letters it cannot print. */
  langs: BookLanguageId[];
}

/** The book's fonts that cannot print one of its languages. */
export function fontGaps(project: Project): FontGap[] {
  const langs = bookLanguagesOf(project.config);
  return bookFontFamilies(project.design).flatMap((family) => {
    const covers = familyCoverage(family);
    const missing = langs.filter((lang) => !covers.includes(getBookLanguage(lang).fontProfile));
    return missing.length > 0 ? [{ family, langs: missing }] : [];
  });
}

function swapIn(paragraphs: TextParagraph[], from: string, to: string): TextParagraph[] {
  return paragraphs.map((p) => ({ ...p, spans: p.spans.map((span) => (span.fontFamily === from ? { ...span, fontFamily: to } : span)) }));
}

/** The book with one font family replaced by another everywhere it prints (and as the default and the shared styles). */
export function withFontSwapped(project: Project, from: string, to: string): Project {
  const design = project.design;
  if (!design || from === to) return project;
  const pages = Object.fromEntries(
    Object.entries(design.pages).map(([id, page]) => [
      id,
      {
        ...page,
        textBoxes: page.textBoxes.map((box) => ({ ...box, ...(box.fontFamily === from ? { fontFamily: to } : {}), paragraphs: swapIn(box.paragraphs, from, to) })),
        ...(page.shapes
          ? {
              shapes: page.shapes.map((shape) =>
                shape.text ? { ...shape, text: { ...shape.text, ...(shape.text.fontFamily === from ? { fontFamily: to } : {}), paragraphs: swapIn(shape.text.paragraphs, from, to) } } : shape,
              ),
            }
          : {}),
      },
    ]),
  );
  const shared = design.sharedTextStyles
    ? Object.fromEntries(Object.entries(design.sharedTextStyles).map(([key, style]) => [key, style && style.fontFamily === from ? { ...style, fontFamily: to } : style]))
    : undefined;
  return {
    ...project,
    design: {
      ...design,
      pages,
      ...(design.defaultFontFamily === from ? { defaultFontFamily: to } : {}),
      ...(shared ? { sharedTextStyles: shared } : {}),
    },
  };
}
