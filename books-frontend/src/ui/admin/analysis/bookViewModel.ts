/**
 * Turns the trimmed book the server sends (`BookPreview.view`) into what the
 * studio's page-drawing code needs: designable pages, a design for each, and the
 * facing spreads. It runs the same steps the studio runs when it opens a book —
 * so spreads, covers and page numbers agree with what the owner sees — but only the
 * parts that matter for READING, and never writes anything back.
 *
 * What it deliberately does not do is re-flow text to the measured font width (the
 * studio does that once fonts are ready, then saves the result). The stored design
 * already carries that result for any book the owner has opened in the editor. For
 * pages that were never opened it seeds the default layout in memory, and says so
 * (`approximated`), because the owner's own view of those pages would be laid out
 * the same way the moment they opened them.
 */
import type { BookLanguagesConfig } from "../../../core/config/bookLanguages";
import type { LayoutsConfig } from "../../../core/config/layouts";
import type { TypographyConfig } from "../../../core/config/typography";
import { cursorContent } from "../../../core/book/bookView";
import { DESIGN_VERSION, type BookDesign, type PageDesign, type Project } from "../../../core/types";
import {
  buildDesignPages,
  defaultDesign,
  LEGACY_DEFAULT_FONTS,
  migrateDesignToCurrentVersion,
  seedPageDesign,
} from "../../design/designInit";
import { buildDisplaySpreads, buildEntries, type DisplaySpread } from "../../studio/spreadModel";

export interface BookViewModel {
  displays: DisplaySpread[];
  pageDesign: (pageId: string) => PageDesign;
  illustrationBlobId: (pageId: string) => string | undefined;
  /** Some pages were laid out here from defaults, because the owner never opened them. */
  approximated: boolean;
}

const EMPTY_PAGE: PageDesign = { textBoxes: [] };

export function prepareBookView(
  view: Project,
  config: { layouts: LayoutsConfig; languages: BookLanguagesConfig; typography: TypographyConfig },
): BookViewModel | null {
  const doc = cursorContent(view.screenplay);
  if (!doc) return null;

  const pages = buildDesignPages(view, config.layouts);
  let approximated = false;

  let design: BookDesign;
  if (view.design) {
    design = view.design;
  } else {
    design = defaultDesign(view, config.languages, config.typography);
    approximated = true;
  }
  if (
    design.version !== DESIGN_VERSION ||
    LEGACY_DEFAULT_FONTS.has(design.defaultFontFamily) ||
    !design.defaultFontFamily
  ) {
    design = migrateDesignToCurrentVersion(design, pages);
  }

  const designed: Record<string, PageDesign> = { ...design.pages };
  for (const page of pages) {
    if (designed[page.id]) continue;
    designed[page.id] = seedPageDesign(design, page);
    approximated = true;
  }

  const entries = buildEntries(doc, pages);
  return {
    displays: buildDisplaySpreads(doc, entries),
    pageDesign: (pageId) => designed[pageId] ?? EMPTY_PAGE,
    illustrationBlobId: (pageId) => cursorContent(view.illustrations?.[pageId])?.blobId,
    approximated,
  };
}
