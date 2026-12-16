/**
 * The one judge of whether a book's words fit its pages.
 *
 * Every surface reads this verdict and none measures on its own: the chat's
 * question, the Create card's "ready", the line on the Story tab, the chat
 * skills. So they can never disagree.
 *
 * How it measures depends on what exists, and the caller never needs to know:
 *
 * - **estimate**: before the pages are planned (or while a new plan is being
 *   made), from the story's words (`pageRoom.ts`: the book font's real widths,
 *   every language counted, cut at sentences like the page plan).
 * - **measured**: once the plan is current and its pages are laid out, the
 *   real text boxes (`overflowingPages`). What prints is what counts.
 * - **drawn**: once a page has a picture the pages cannot move; the verdict
 *   lists the pages that need a fix, and asks nothing about the book.
 *
 * When there is a choice to make, the verdict carries it (`ask`) as whole
 * books: pages, cover and text size each. One question covers both reasons a
 * book is asked about its pages: the words need more room, or the story is
 * short of a hardcover.
 */
import type { AudienceDensity } from "../config/audienceCatalog";
import type { HardcoverDecision, Project, TextFitDecision } from "../types";
import { authoringOf, withAuthoring } from "./projectState";
import { withTextSize } from "../book/textSize";
import type { TypographyConfig } from "../config/typography";
import { coverFormatFor, hardcoverCheck } from "./hardcover";
import { stamp } from "./planBasis";
import { textFitCheck, type TextFitOptions } from "./textFit";
import { pagesForWords, pageTextRoom, readingSizePt } from "../book/pageRoom";
import type { GuideLineCandidate } from "./speech";
import type { PageOverflow } from "../book/pageOverflow";

export type FitOptionId = "pages" | "hardcover" | "smaller" | "keep";

/** One book the parent can choose: its pages, cover and text size, and what choosing it records. */
export interface FitOption {
  id: FitOptionId;
  /** Printed pages. */
  pages: number;
  cover: "hardcover" | "softcover";
  /** Story text size (points). */
  pt: number;
  /** Pages more than the book has now (0 or more). */
  addedPages: number;
  /** Whether the words fit this book at its size. */
  fits: boolean;
  /** What choosing it records. */
  hardcover: HardcoverDecision;
  textFit?: TextFitDecision;
  /** The pages it was chosen for, kept so the book stays that long for these words. */
  fitPages?: number;
  /** The pages come from measuring the planned pages, not from the estimate. */
  measured?: true;
}

export interface BookFit {
  stage: "estimate" | "measured" | "drawn";
  /** Whether every page's words fit their box. */
  fits: boolean;
  /** Pages (1-based) whose words run past their box, once measured. */
  fullPages: number[];
  /** Pages the book has now. */
  pages: number;
  /** The age group's text size (points). */
  readingPt: number;
  /** The book's text size now (points). */
  pt: number;
  /** A choice the parent has to make before the pages are planned; null when there is none. */
  ask: null | {
    reason: "room" | "hardcover";
    /** Pages the words need at the reading size; null when no number of pages holds them (a sentence too long for one). */
    pagesAtReading: number | null;
    options: FitOption[];
  };
}

export interface BookFitInput {
  density: Pick<AudienceDensity, "targetWordsPerPage">;
  room?: TextFitOptions;
  /** A page has a picture: the pages cannot move. */
  drawn: boolean;
  /**
   * The real measurement of the current plan's pages, when there is one (else null: estimate). Only
   * a plan made for the book as it is now is measured: pages planned for another page count say
   * nothing about the pages that will be planned.
   */
  measured: readonly PageOverflow[] | null;
}

/** The pages the parent chose for the words, while the words are still the ones they chose them for. */
export function chosenPages(project: Project): number {
  const fit = authoringOf(project).fitPages;
  if (!fit || fit.for !== stamp(project.config.storyText)) return 0;
  // A count no story of these words could want (a runaway from an older build) is not a choice: ignored.
  return fit.pages > maxFitPages(project.config.storyText) ? 0 : fit.pages;
}

/**
 * The most pages a story can be given for room: two per sentence, and never
 * fewer than 48. Words that need more than that are a bug, not a book.
 */
export function maxFitPages(storyText: string): number {
  const sentences = storyText.split(/[.!?…]+(?=\s|$)/).filter((part) => part.trim()).length;
  return Math.max(48, sentences * 2);
}

/** Pages were already added once because the planned pages measured full (`fitPages.measured`). */
export function measuredRaiseTaken(project: Project): boolean {
  const fit = authoringOf(project).fitPages;
  return Boolean(fit?.measured && chosenPages(project) > 0);
}

/** Pages the words need at the book's own size, once the parent answered; 0 before (the words alone decide). */
export function wordsNeedPages(project: Project, room?: TextFitOptions): number {
  if (!authoringOf(project).textFit) return 0;
  const need = pagesForWords(project.config.storyText, pageTextRoom(project.config, room));
  return Math.max(Number.isFinite(need) ? need : 0, chosenPages(project));
}

export function bookFit(project: Project, input: BookFitInput): BookFit | null {
  const config = project.config;
  if (!config.storyText.trim()) return null;
  const authoring = authoringOf(project);
  const readingPt = readingSizePt(config, input.room?.typography);
  const pt = config.textSizePt ?? readingPt;
  const current = hardcoverCheck(config, input.density, authoring.hardcover, wordsNeedPages(project, input.room));
  const pages = current.pages;
  const fullPages = (input.measured ?? []).map((page) => page.number);

  if (input.drawn) {
    return { stage: "drawn", fits: fullPages.length === 0, fullPages, pages, readingPt, pt, ask: null };
  }

  const need = pagesForWords(config.storyText, pageTextRoom(config, input.room));
  const estimateFits = need <= pages;
  const stage = input.measured ? "measured" : "estimate";
  const fits = input.measured ? fullPages.length === 0 : estimateFits;
  const base = { stage, fits, fullPages, pages, readingPt, pt } as const;

  // The pages a book with these words has before any answer: a short one as a softcover.
  const plain = hardcoverCheck(config, input.density, "keep");
  const hardMin = plain.hardcoverMin;
  const coverOf = (n: number): FitOption["cover"] => (hardMin !== undefined && n >= hardMin ? "hardcover" : "softcover");
  const book = (option: Omit<FitOption, "cover" | "addedPages">): FitOption => ({
    ...option,
    cover: coverOf(option.pages),
    addedPages: Math.max(0, option.pages - pages),
  });

  // Pages the words need at the usual text size (null: a sentence is too long for any page at that size).
  const check = textFitCheck(config, plain.pages, input.room);
  let atReading: number | null = check ? (Number.isFinite(check.pagesAtReading) ? check.pagesAtReading : null) : plain.pages;
  // The real pages overflow although the estimate fits them: each full page needs about one more.
  // Once only: a plan that is still full after pages were added for it keeps its pages and has the
  // words on its full pages set smaller (`shrinkOverflowingPages`), never another round of pages.
  let fromMeasure = false;
  let settled = false;
  if (input.measured && !fits && atReading !== null && atReading <= pages) {
    const raised = Math.min(pages + fullPages.length, maxFitPages(config.storyText));
    if (measuredRaiseTaken(project) || raised <= pages) settled = true;
    else {
      atReading = raised;
      fromMeasure = true;
    }
  }
  const roomy = atReading !== null && atReading > plain.pages ? atReading : undefined;

  // One question, about the cover, and only while both covers are possible: a hardcover needs more
  // pages than the story fills, and those pages give the words all the room they need, so its answer
  // also settles the room. A softcover gets the pages its words need at the usual size.
  const softPages = hardcoverCheck(config, input.density, "keep", roomy ?? 0).pages;
  if (!authoring.hardcover && hardMin !== undefined && atReading !== null && softPages < hardMin) {
    return {
      ...base,
      ask: {
        reason: "hardcover",
        pagesAtReading: atReading,
        options: [
          book({ id: "hardcover", pages: hardMin, pt: readingPt, fits: true, hardcover: "thin", textFit: "pages", ...(roomy ? { fitPages: roomy } : {}) }),
          book({ id: "keep", pages: softPages, pt: readingPt, fits: true, hardcover: "keep", textFit: "pages", ...(roomy ? { fitPages: roomy } : {}) }),
        ],
      },
    };
  }

  if (!fits && !settled) {
    // Nothing to ask: the cover is settled or there is no choice of cover. The one way the words fit is
    // taken by the guide, which says so (`autoFitOption`): the usual text with the pages it needs, or,
    // when a sentence is too long for any page at the usual size, text a little smaller.
    const decided = authoring.hardcover ?? "keep";
    if (atReading !== null) {
      const more = hardcoverCheck(config, input.density, decided, atReading).pages;
      const option = book({
        id: "pages",
        pages: more,
        pt: readingPt,
        fits: true,
        hardcover: decided,
        textFit: "pages",
        fitPages: atReading,
        ...(fromMeasure ? { measured: true as const } : {}),
      });
      return { ...base, ask: { reason: "room", pagesAtReading: atReading, options: [option] } };
    }
    if (check?.smaller) {
      const smallerPages = hardcoverCheck(config, input.density, decided, check.smaller.pages).pages;
      const option = book({ id: "smaller", pages: smallerPages, pt: check.smaller.pt, fits: true, hardcover: decided, textFit: "smaller" });
      return { ...base, ask: { reason: "room", pagesAtReading: null, options: [option] } };
    }
  }
  return { ...base, ask: null };
}

/**
 * The one book to take without asking: the words need more room and only one
 * book gives it (the usual text needs more pages and smaller text would not be
 * readable, or a sentence is too long for a page at the usual size). Asking a
 * question with one answer only bothers the parent; the guide says what it did.
 */
export function autoFitOption(fit: BookFit | null): FitOption | null {
  return fit?.ask?.reason === "room" ? fit.ask.options[0] ?? null : null;
}

/** Whether the parent is asked (the hardcover-or-softcover card); a room problem is settled without asking. */
export function fitAsksParent(fit: BookFit | null): boolean {
  return fit?.ask?.reason === "hardcover";
}

/** Whether taking `option` would change the book (so the guide never takes the same answer twice). */
export function fitOptionChanges(project: Project, option: FitOption): boolean {
  const authoring = authoringOf(project);
  const pt = option.textFit === "smaller" ? option.pt : undefined;
  return (
    authoring.hardcover !== option.hardcover ||
    authoring.textFit !== option.textFit ||
    project.config.textSizePt !== pt ||
    (option.fitPages ?? 0) > chosenPages(project)
  );
}

/** The book with an option taken: pages, cover and text size together, so no second question follows. */
export function withFitOption(project: Project, option: FitOption, typography?: TypographyConfig | null): Project {
  const textSized = withTextSize(project, option.textFit === "smaller" ? option.pt : undefined, typography);
  // The cover the option is for is the book's format from here: "Softcover" must
  // not leave the book a hardcover (checkout, the spine and the price follow it).
  // Only the cover question's own answers say which cover; the other options only count pages.
  const format =
    option.id === "hardcover" || option.id === "keep"
      ? coverFormatFor(textSized.config, option.id === "hardcover" ? "hardcover" : "softcover", option.pages)
      : null;
  const sized = format ? { ...textSized, config: { ...textSized.config, productSku: format.sku } } : textSized;
  return withAuthoring(sized, {
    hardcover: option.hardcover,
    textFit: option.textFit,
    fitPages: option.fitPages
      ? { pages: option.fitPages, for: stamp(project.config.storyText), ...(option.measured || measuredRaiseTaken(project) ? { measured: true as const } : {}) }
      : undefined,
  });
}

/** The guide's line before the card. No page counts or sizes: the parent chose neither. */
export function pagesChoiceLine(_well: { reason: "room" | "hardcover" }): GuideLineCandidate {
  return { key: "hardcoverShort", priority: "question" };
}

/** What the guide says when it took the only book that fits (`autoFitOption`). */
export function autoFitLine(option: FitOption): GuideLineCandidate {
  return { key: option.textFit === "smaller" ? "fitAutoSmaller" : "fitAutoPages", priority: "result" };
}
