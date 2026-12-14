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
import { authoringOf } from "./projectState";
import { hardcoverCheck } from "./hardcover";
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
  /** The real measurement of the current plan's pages, when there is one (else null: estimate). */
  measured: readonly PageOverflow[] | null;
}

/** The pages the parent chose for the words, while the words are still the ones they chose them for. */
export function chosenPages(project: Project): number {
  const fit = authoringOf(project).fitPages;
  return fit && fit.for === stamp(project.config.storyText) ? fit.pages : 0;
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

  if (!fits) {
    const check = textFitCheck(config, plain.pages, input.room);
    let atReading: number | null = check && Number.isFinite(check.pagesAtReading) ? check.pagesAtReading : null;
    // The real pages overflow although the estimate fits them: each full page needs about one more.
    if (input.measured && atReading !== null && atReading <= pages) atReading = pages + fullPages.length;
    const options: FitOption[] = [];
    if (atReading !== null) {
      const roomy = hardcoverCheck(config, input.density, "keep", atReading).pages;
      options.push(book({ id: "pages", pages: roomy, pt: readingPt, fits: true, hardcover: "keep", textFit: "pages", fitPages: atReading }));
      if (hardMin !== undefined && roomy < hardMin) {
        options.push(book({ id: "hardcover", pages: hardMin, pt: readingPt, fits: true, hardcover: "thin", textFit: "pages", fitPages: atReading }));
      }
    }
    if (check?.smaller) {
      const smallerPages = hardcoverCheck(config, input.density, "keep", check.smaller.pages).pages;
      if (!options.some((option) => option.pages === smallerPages)) {
        options.push(book({ id: "smaller", pages: smallerPages, pt: check.smaller.pt, fits: true, hardcover: "keep", textFit: "smaller" }));
      }
    }
    // The fewest pages first: the cheapest book that holds the words.
    options.sort((a, b) => a.pages - b.pages || b.pt - a.pt);
    return { ...base, ask: options.length > 0 ? { reason: "room", pagesAtReading: atReading, options } : null };
  }

  if (current.case === "short" && !authoring.hardcover && hardMin !== undefined) {
    return {
      ...base,
      ask: {
        reason: "hardcover",
        pagesAtReading: need,
        options: [
          book({ id: "hardcover", pages: hardMin, pt, fits: true, hardcover: "thin" }),
          book({ id: "keep", pages: current.softcoverPages ?? pages, pt, fits: true, hardcover: "keep" }),
        ],
      },
    };
  }
  return { ...base, ask: null };
}

/** The guide's line before the pages-and-text-size card. */
export function pagesChoiceLine(well: {
  reason: "room" | "hardcover";
  pages: number;
  pagesAtReading: number | null;
  options: readonly FitOption[];
}): GuideLineCandidate {
  if (well.reason === "hardcover") {
    const spread = well.options.find((option) => option.id === "hardcover");
    const keep = well.options.find((option) => option.id === "keep");
    return { key: "hardcoverShort", priority: "question", vars: { min: spread?.pages ?? well.pages, count: keep?.pages ?? well.pages } };
  }
  if (well.pagesAtReading === null) return { key: "fitRoomSentences", priority: "question", vars: { count: well.pages } };
  const smaller = well.options.some((option) => option.id === "smaller");
  return { key: smaller ? "fitRoom" : "fitRoomPages", priority: "question", vars: { count: well.pages, n: well.pagesAtReading } };
}
