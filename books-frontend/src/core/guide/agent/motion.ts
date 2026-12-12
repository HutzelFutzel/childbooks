/**
 * How a skill's change is shown: where it lands on the book and how it gets there.
 *
 * Every skill declares one `motion` (`CommandDef.motion`). The studio plays a chat
 * edit in the same moments whatever the skill: the guide reads, the book travels
 * to the part if it is out of view, a violet sweep marks it, the change happens
 * in the way its kind describes, a coral ring settles on it, and the guide's
 * reply carries a receipt that points back at the part and can undo it. Only the
 * middle step differs between kinds, so a new skill gets all the rest by
 * choosing its kind and part here; it never writes its own animation.
 *
 * The motion language these kinds belong to is docs/MOTION.md.
 *
 * Pure data, read by the studio's choreographer, by the invariants and by the
 * help for people adding skills (`.claude/skills/guide-agent-skills`).
 */

/** What the reader sees happen to the part. */
export type EditMotionKind =
  /** A value eases from old to new in place: size, color, font, emphasis, spacing. */
  | "property"
  /** Things slide to new places: alignment, moved text, a picture leaving its page's layout. */
  | "reflow"
  /** The page's paper floods in with its new color from the words outward. */
  | "surface"
  /** Words are rewritten: old ones struck through and lifted away, new ones written in. */
  | "words"
  /** Something is added to or taken off a page: a bubble, a shape, the picture. */
  | "element"
  /** A collection changes order or size: pages, the cast. The others make room. */
  | "structure"
  /** A picture is redrawn or a version is chosen: the guide paints in its frame (`ArtSlot`). */
  | "picture"
  /** A text change that is proposed and reviewed: the story streams in, then the review rail. */
  | "review"
  /** A fact on a card changes: a person's age, role, look notes; a place's description. */
  | "fact"
  /** A choice is made or offered again: the chosen card settles, or the choice reopens in the chat. */
  | "choice"
  /** Only the view moves: the book travels to a page or a tab. Nothing changes. */
  | "navigate"
  /** Undo or redo: the motion of the change it takes back, played in reverse. */
  | "rewind"
  /** Nothing on the book changes: an answer, a screen that opens, a conversation step. */
  | "none";

/** Where on the book it lands. The studio marks these with `data-edit="<unit>:<part>"`. */
export type EditPart =
  | "title"
  | "subtitle"
  | "author"
  /** The cover's words as a block (title, subtitle and author together). */
  | "coverWords"
  /** The printed words of one page. */
  | "pageWords"
  /** The look of the printed text: size, color, font, alignment, position. */
  | "pageText"
  | "paper"
  /** A page's or the cover's picture. */
  | "art"
  /** Speech bubbles and shapes on a page. */
  | "elements"
  /** The order and number of pages (thumbnail strip and spreads). */
  | "pages"
  | "story"
  /** The list of people (cast cards). */
  | "cast"
  /** One person's card: facts and notes. */
  | "person"
  /** One person's drawn portrait. */
  | "portrait"
  /** A place or object's card. */
  | "place"
  /** The art style (Style tab). */
  | "style"
  /** The book's setup: how it is written, its size, layout and cover. */
  | "setup";

export type CommandMotion =
  | { kind: Exclude<EditMotionKind, "navigate" | "rewind" | "none">; part: EditPart }
  | { kind: "navigate" }
  | { kind: "rewind" }
  /** `why`: what happens instead, in a sentence, so "none" is a decision and never a default. */
  | { kind: "none"; why: string };

/** The parts each kind can play on. A pair outside this table has no animation and fails the invariants. */
export const MOTION_PARTS: Record<Exclude<EditMotionKind, "navigate" | "rewind" | "none">, readonly EditPart[]> = {
  property: ["pageText", "title", "subtitle", "author", "coverWords", "elements"],
  reflow: ["pageText", "art", "elements"],
  surface: ["paper"],
  words: ["title", "subtitle", "author", "coverWords", "pageWords", "story", "person", "cast"],
  element: ["elements", "art", "cast", "place"],
  structure: ["pages", "cast"],
  picture: ["art", "portrait"],
  review: ["story"],
  fact: ["person", "place", "cast"],
  choice: ["setup", "style", "coverWords", "story", "person", "cast"],
};

/** What the reader sees, per kind: the contract the studio's choreographer implements. */
export const MOTION_DESCRIPTIONS: Record<EditMotionKind, string> = {
  property: "The value eases from old to new in place (Flip with scale for text boxes, a tween for colors).",
  reflow: "Each word or element slides to its new place with a light stagger (Flip).",
  surface: "The new paper color floods out from the words in a circle (clip-path).",
  words: "Old words get a coral strike and lift away, the line closes up, new words write in with a fading violet wash.",
  element: "An added element grows in at its place; a removed one lifts and fades while the rest close the gap.",
  structure: "The moved item lifts, the others make room, it drops into place; numbers update after (Flip).",
  picture: "The guide paints in the frame while it draws (ArtSlot), then the new picture opens over the old one.",
  review: "The story streams onto the page, then each change gets a card in the review rail.",
  fact: "The changed value on the card is rewritten in place, and the card settles with the coral ring.",
  choice: "The chosen card settles into place, or the choice reopens as a card in the chat.",
  navigate: "The book eases back, glides to the page or tab, and comes forward again. Nothing changes.",
  rewind: "The change being undone or redone plays its own motion backwards, with a violet ring.",
  none: "Nothing on the book moves; the reply in the chat is the whole result.",
};

/** Problems with a skill's motion. Empty when it has a real animation for a real place. */
export function motionProblems(id: string, motion: CommandMotion | undefined): string[] {
  if (!motion) return [`${id}: no motion. Every skill says how its change is shown (core/guide/agent/motion.ts).`];
  if (motion.kind === "none") {
    return motion.why.trim().length >= 12 ? [] : [`${id}: motion "none" needs a reason ("why") of at least a sentence.`];
  }
  if (motion.kind === "navigate" || motion.kind === "rewind") return [];
  const allowed = MOTION_PARTS[motion.kind];
  if (!allowed) return [`${id}: unknown motion kind "${String((motion as { kind: string }).kind)}".`];
  return allowed.includes(motion.part)
    ? []
    : [`${id}: motion "${motion.kind}" has no animation for part "${motion.part}" (allowed: ${allowed.join(", ")}).`];
}
