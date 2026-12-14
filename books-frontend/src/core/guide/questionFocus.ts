/**
 * Which of the open questions fits what the reader is doing right now.
 *
 * The journey says what is open, in the order a book needs it. That order is
 * right when the reader is waiting for the guide, and wrong when they are busy
 * with something: a reader rewriting their story should not be asked about the
 * book's page format halfway through a sentence. So every card has a topic, the
 * reader's focus has one, and:
 *
 * - questions on the reader's topic come first;
 * - while the reader is busy (writing in the story, or a sentence in the
 *   field), a question on another topic does not come on screen: it waits,
 *   and the guide says nothing about it until it does;
 * - failures and blockers never wait: they are what stands between the reader
 *   and their book.
 *
 * Nothing here takes a card off the screen. A card already up stays until it is
 * answered (`cardDeck.ts`); this only decides which card comes up next, and when.
 * A question that waits is never lost: it is counted, so the studio can say that
 * the guide has something for later, and the reader can call it up any time.
 *
 * Pure, so the rule can be walked offline.
 */
import type { BookViewId } from "./journey";

/** What a question is about. */
export type QuestionTopic =
  /** The story's words, its details, and whether it is finished. */
  | "story"
  /** Who is in the book: their ages, how each one looks, their portraits. */
  | "people"
  /** The pictures' style and the notes for them. */
  | "look"
  /** The book as an object: format, page layout, cover words, hardcover. */
  | "shape"
  /** The drawn pages, finishing and printing. */
  | "pages"
  /** Anything else: never held back, because nothing says it can wait. */
  | "other";

/**
 * The topic of each card the chat can show. A kind not listed is "other" and is
 * never held back: a new card is safe by default, and waits only once it is
 * listed here.
 */
export const QUESTION_TOPICS: Readonly<Record<string, QuestionTopic>> = {
  storyDone: "story",
  storyBrief: "story",
  storyRetry: "story",
  manuscriptChoice: "story",
  audienceConfirm: "story",
  castFix: "people",
  castAges: "people",
  castLooks: "people",
  lookAlike: "people",
  portraits: "people",
  drawingAssign: "people",
  whichName: "people",
  styleChoice: "look",
  pictureNotes: "look",
  redraw: "look",
  bookSetup: "shape",
  formatChoice: "shape",
  layoutChoice: "shape",
  coverWords: "shape",
  hardcoverChoice: "shape",
  textFitChoice: "shape",
  drawBook: "pages",
  bookUpdate: "pages",
  bookFinish: "pages",
  bookPrepFix: "pages",
  pageFix: "pages",
  printFix: "pages",
  order: "pages",
};

export function questionTopic(kind: string): QuestionTopic {
  return QUESTION_TOPICS[kind] ?? "other";
}

/** The topic of each tab of the book: a reader looking at the cast is thinking about the people. */
const VIEW_TOPIC: Record<BookViewId, QuestionTopic> = {
  story: "story",
  style: "look",
  cast: "people",
  pages: "pages",
};

/** Topics that sit close enough to the reader's own that asking them is no change of subject. */
const NEAR: Record<QuestionTopic, readonly QuestionTopic[]> = {
  story: ["story"],
  people: ["people", "look"],
  look: ["look", "people"],
  shape: ["shape", "pages"],
  pages: ["pages", "shape"],
  other: [],
};

export interface ReaderFocus {
  /** What the reader is on: the topic of the tab they look at, or of what they are writing. */
  topic: QuestionTopic | null;
  /** The reader is busy (writing in the story, or a sentence in the field): other topics wait. */
  busy: boolean;
}

/**
 * Where the reader is. Writing in the story beats everything, because that is
 * the deepest kind of busy; a face they picked says they are on the people;
 * otherwise the tab they look at says it, and a sentence in the field makes
 * them busy without saying what about.
 */
export function readerFocus(input: {
  view: BookViewId | null;
  /** The story editor has the reader (`StoryFocus`), or null. */
  storyFocus: "editing" | "reviewing" | null;
  /** Something is typed in the chat's field and not sent yet. */
  drafting: boolean;
  /** The reader picked one person (their face is the chip): they are working on them. */
  person?: boolean;
}): ReaderFocus {
  if (input.storyFocus) return { topic: "story", busy: true };
  if (input.person) return { topic: "people", busy: true };
  return { topic: input.view ? VIEW_TOPIC[input.view] : null, busy: input.drafting };
}

/** The question is on the reader's topic, or close to it. */
export function onTopic(kind: string, focus: ReaderFocus): boolean {
  return focus.topic !== null && NEAR[focus.topic].includes(questionTopic(kind));
}

/**
 * The open questions in the order they should come up for this reader:
 * blockers first, then the ones on their topic, then the rest, each group in
 * the journey's own order. The same list, only reordered.
 */
export function orderForFocus<T extends { kind: string }>(
  pool: readonly T[],
  focus: ReaderFocus,
  urgent: ReadonlySet<string>,
): T[] {
  const rank = (item: T): number => (urgent.has(item.kind) ? 0 : onTopic(item.kind, focus) ? 1 : 2);
  return pool
    .map((item, index) => ({ item, index, rank: rank(item) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.item);
}

/**
 * Whether a question waits instead of coming on screen now. Only while the
 * reader is busy, only off their topic, never a blocker, never an unlisted
 * kind, and never once the reader asked for what the guide has for them.
 */
export function waitsForReader(
  kind: string,
  focus: ReaderFocus,
  input: { urgent: ReadonlySet<string>; summoned: boolean },
): boolean {
  if (!focus.busy || input.summoned) return false;
  if (input.urgent.has(kind)) return false;
  if (questionTopic(kind) === "other") return false;
  return !onTopic(kind, focus);
}

/**
 * Whether the reader may put this question off with "Later". Only a question
 * on a known subject, never a blocker: what stands between the reader and their
 * book is not something to file away.
 */
export function canPutOff(kind: string, urgent: ReadonlySet<string>): boolean {
  return !urgent.has(kind) && questionTopic(kind) !== "other";
}

/**
 * Whether a question the reader put off is still put off.
 *
 * It comes back by itself only when it is all the guide has left to ask and
 * the reader has moved on since (answered something, or written to the
 * guide): then it is what stands between them and the next step, and asking
 * is help, not noise. Until then it waits, counted in the "for later" line, and
 * the reader can call it up any time.
 */
export function stillPutOff(input: {
  /** The reader asked for what the guide has. */
  summoned: boolean;
  /** Another question, not put off, is open. */
  othersOpen: boolean;
  /** The reader answered or wrote something since they put it off. */
  movedOn: boolean;
}): boolean {
  if (input.summoned) return false;
  return input.othersOpen || !input.movedOn;
}
