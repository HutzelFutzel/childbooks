/**
 * How much of the page a book's words get, where its layout offers a choice
 * (`LayoutSpec.tallSlots`, today "Picture above the words").
 *
 * A book in two or three languages gets the taller strip, so both languages fit
 * at a reading size. The picture above it is drawn at the shape of what is
 * left, so the band may only change while no page has a picture: it follows
 * the book's languages until then, and stays once a page is drawn. A language
 * added later is fitted by the text size and the page-overflow fixes instead.
 */
import { allVersions } from "../versioning";
import { COVER_BACK_ID, COVER_FRONT_ID, type BookConfig, type Project } from "../types";
import { bookLanguagesOf } from "./bookLanguages";
import type { TextBand } from "./layouts";

/** The band a book's languages ask for. */
export function textBandForLanguages(config: Pick<BookConfig, "contentLocale" | "languages">): TextBand {
  return bookLanguagesOf(config).length >= 2 ? "tall" : "standard";
}

/** Whether any page (not a cover) holds a drawn picture. */
export function hasPagePicture(project: Pick<Project, "illustrations">): boolean {
  return Object.entries(project.illustrations ?? {}).some(([id, tree]) => {
    if (id === COVER_FRONT_ID || id === COVER_BACK_ID || !tree?.nodes) return false;
    return allVersions(tree).some((node) => Boolean((node.content as { blobId?: string } | undefined)?.blobId));
  });
}

/**
 * The project with its text band following its languages, while no page has a
 * picture. Once one does, the project is returned unchanged.
 */
export function withTextBand<P extends Project>(project: P): P {
  if (hasPagePicture(project)) return project;
  const band = textBandForLanguages(project.config);
  if ((project.config.textBand ?? "standard") === band) return project;
  return { ...project, config: { ...project.config, textBand: band } };
}
