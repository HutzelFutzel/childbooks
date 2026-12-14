/**
 * The one thing the reader should see while the studio is working.
 *
 * Known long operations are named immediately. A decorative trace is not a
 * status. Priority follows what the reader is waiting on, not what started first.
 */
import type { WaitAction } from "../config/latencyStats";

/**
 * A wait on text the studio can put a usual time to: the server actions behind
 * it, one after another, and when it began if that was before the card showed.
 */
export interface TimedWait {
  waits?: WaitAction[];
  since?: number;
}

export type GuideActivity =
  | { id: "understanding" }
  | ({ id: "readingStory" } & TimedWait)
  | ({ id: "writingStory" } & TimedWait)
  | ({ id: "revisingStory" } & TimedWait)
  | ({ id: "planningPages" } & TimedWait)
  | { id: "estimating" }
  | { id: "startingBook" }
  | { id: "preparingBook"; done: number; total: number }
  | { id: "drawingPeople"; done: number; total: number }
  | { id: "drawingPages"; done: number; total: number };

export interface ActivityInput {
  sending?: boolean;
  extractionRunning?: boolean;
  analysisRunning?: boolean;
  planRunning?: boolean;
  /** When the page plan being waited for was asked for. */
  planSince?: number;
  storyRunning?: boolean;
  /** The story being written rhymes: its wait is timed apart from prose. */
  storyVerse?: boolean;
  /** A change to the story is being prepared on the server. */
  revisionRunning?: boolean;
  estimating?: boolean;
  /**
   * Everything the reader can answer is answered and the book is still being
   * prepared. Bridges the moments between one job ending and the next one
   * starting, so the chat never looks idle while something is coming.
   */
  waiting?: "reading" | "planning" | null;
  startingBook?: boolean;
  drawPhase?: "cast" | "pages" | "done" | null;
  preparingBook?: boolean;
  preparation?: { done: number; total: number };
  portraitsRunning?: boolean;
  pagesRunning?: boolean;
  portraits?: { done: number; total: number };
  pages?: { done: number; total: number };
}

export function guideActivity(input: ActivityInput): GuideActivity | null {
  if (input.startingBook) return { id: "startingBook" };
  if (input.preparingBook || input.drawPhase === "cast") {
    const preparation = input.preparation ?? { done: 0, total: 0 };
    return { id: "preparingBook", ...preparation };
  }
  if (input.drawPhase === "pages" || input.pagesRunning) {
    const pages = input.pages ?? { done: 0, total: 0 };
    return { id: "drawingPages", done: pages.done, total: pages.total };
  }
  if (input.portraitsRunning) {
    const portraits = input.portraits ?? { done: 0, total: 0 };
    return { id: "drawingPeople", done: portraits.done, total: portraits.total };
  }
  if (input.storyRunning) return { id: "writingStory", waits: [input.storyVerse ? "storyDraftVerse" : "storyDraft"] };
  if (input.sending) return { id: "understanding" };
  if (input.revisionRunning) return { id: "revisingStory", waits: ["storyEdit"] };
  // Names and ages are read first, then the whole story: the reader waits for both.
  if (input.extractionRunning) return { id: "readingStory", waits: ["guideExtractCast", "storyAnalysis"] };
  if (input.analysisRunning) return { id: "readingStory", waits: ["storyAnalysis"] };
  if (input.planRunning) {
    return { id: "planningPages", waits: ["screenplay"], ...(input.planSince ? { since: input.planSince } : {}) };
  }
  if (input.estimating) return { id: "estimating" };
  if (input.waiting) return { id: input.waiting === "reading" ? "readingStory" : "planningPages" };
  return null;
}

/**
 * Whether this work shows in the thread as the guide's working card, where the
 * answer will appear. Everything else keeps the compact row above the field.
 *
 * Drawing always runs in the background. Planning the pages is the reader's wait
 * only once nothing else is open for them (`waitingOn` is "planning", from
 * `Journey.waiting`): while a question, a choice or anything else is there to do,
 * a card in the thread would only say "stop and wait" when they need not.
 */
export function activityInThread(
  activity: GuideActivity | null,
  waitingOn: "reading" | "planning" | null,
): boolean {
  if (!activity) return false;
  switch (activity.id) {
    case "understanding":
    case "drawingPages":
    case "drawingPeople":
    case "preparingBook":
      return false;
    case "planningPages":
      return waitingOn === "planning";
    default:
      return true;
  }
}

/**
 * Cards that hold the reader's next words themselves: a field of their own, or
 * an answer the next message would otherwise overwrite. The message field waits
 * while one is open. Every other card, including the ones that spend Sparks,
 * sits above the field, because the reader can always have a question.
 */
const OWN_FIELD_WELLS = new Set(["whichName", "manuscriptChoice", "pictureNotes"]);

/**
 * Cards a stray Enter must never accept. They spend Sparks, change the book or
 * start a job, so they run on a tap and nothing else. (Before the message field
 * stayed beside them, it was hidden, and Enter on it was never possible.)
 */
export const ENTER_NEVER_ACCEPTS: ReadonlySet<string> = new Set([
  "castFix",
  "storyRetry",
  "account",
  "portraits",
  "formatChoice",
  "layoutChoice",
  "hardcoverChoice",
  "textFitChoice",
  "drawBook",
  "bookUpdate",
  "bookFinish",
  "bookPrepFix",
  "pageFix",
  "printFix",
  "order",
  "whichName",
  "redraw",
  "manuscriptChoice",
  "pictureNotes",
]);

/**
 * Cards whose question a typed sentence answers (the guide reads it as the
 * answer). Beside any other card a typed line is a question or a request, so
 * the field says "pick above" instead of inviting an answer it would not take.
 */
const TYPED_ANSWER_WELLS = new Set([
  "audienceConfirm",
  "castAges",
  "castLooks",
  "storyBrief",
  "skipFact",
  "coverWords",
  // The cover's words are typed in the field. Its "Looks good" is never Enter's: the card offers no default.
  "bookSetup",
  "lookAlike",
]);

/** What the message field should invite while this card is on screen. */
export function cardPlaceholderKind(wellKind: string): "type" | "pick" {
  return TYPED_ANSWER_WELLS.has(wellKind) ? "type" : "pick";
}

export function composerForChoice(input: {
  entry: "guided" | "own" | null;
  ownComposer?: boolean;
  /** The story is handed over (always, for a story the guide wrote). */
  handedOver?: boolean;
  wellKind?: string | null;
}): boolean {
  if (input.entry === null) return false;
  if (input.wellKind && OWN_FIELD_WELLS.has(input.wellKind)) return false;
  // Own words: the page is where they write, so the field waits until the
  // story is handed over, unless they asked the guide something first.
  return input.entry === "guided" || input.ownComposer === true || input.handedOver === true;
}
