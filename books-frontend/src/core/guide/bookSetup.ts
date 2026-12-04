/**
 * The book's setup as one question.
 *
 * The journey still knows three things to settle about the book as an object:
 * its format, its page layout and the words on its cover. Asked one after
 * another they are three interruptions about the same subject, each with a
 * guide line of its own. The chat shows them as one card instead, with what the
 * book would get anyway already chosen: one look and one tap for a reader who
 * is happy, and every choice a tap away for one who is not.
 *
 * The card stays the same card while its parts are settled (its id is its
 * kind), so settling one part never makes it a new question.
 *
 * Pure, so the rule can be walked offline.
 */

export type BookSetupPart = "format" | "layout" | "cover";

export const BOOK_SETUP_PARTS: readonly BookSetupPart[] = ["format", "layout", "cover"];

const PART_OF_KIND: Readonly<Record<string, BookSetupPart>> = {
  formatChoice: "format",
  layoutChoice: "layout",
  coverWords: "cover",
};

export interface BookSetupWell {
  kind: "bookSetup";
  /** The parts still to settle, in the order the book needs them. Never empty. */
  parts: BookSetupPart[];
  /** The story is the reader's own (cover lines are worded for that). */
  own?: boolean;
  /** The cover's words were taken from the top of the reader's story. */
  fromStory?: boolean;
}

/**
 * The open questions with the book's format, layout and cover words as one
 * setup card, where the first of them stood. Everything else keeps its place.
 * The same list back when none of them is open.
 */
export function withBookSetup<T extends { kind: string }>(items: readonly T[]): (T | BookSetupWell)[] {
  const parts: BookSetupPart[] = [];
  let own = false;
  let fromStory = false;
  let at = -1;
  const rest: (T | BookSetupWell)[] = [];
  for (const item of items) {
    const part = PART_OF_KIND[item.kind];
    if (!part) {
      rest.push(item);
      continue;
    }
    if (at === -1) at = rest.length;
    if (!parts.includes(part)) parts.push(part);
    const cover = item as { own?: boolean; fromStory?: boolean };
    if (part === "cover") {
      own = Boolean(cover.own);
      fromStory = Boolean(cover.fromStory);
    }
  }
  if (at === -1) return rest;
  parts.sort((a, b) => BOOK_SETUP_PARTS.indexOf(a) - BOOK_SETUP_PARTS.indexOf(b));
  const well: BookSetupWell = {
    kind: "bookSetup",
    parts,
    ...(own ? { own: true } : {}),
    ...(fromStory ? { fromStory: true } : {}),
  };
  return [...rest.slice(0, at), well, ...rest.slice(at)];
}
