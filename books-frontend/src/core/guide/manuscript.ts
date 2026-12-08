/**
 * Whether a message is a finished manuscript, a request to write one, a brief,
 * or something that could be either.
 *
 * This runs before the interpreter. A pasted story must be saved exactly and
 * must never be sent through story drafting. A short brief still goes to the
 * guide. Anything in between waits for the reader to say which it is.
 *
 * Length and shape never decide it alone: a parent describing the book they
 * want ("I want a story that explains…", "Talk about…", in any language) writes
 * long paragraphs too. Only a short message is settled here in code; a longer
 * one is read by a small model (`guideReadOpening`), and whatever that reading
 * cannot settle with confidence (or a reading that failed) is asked about.
 * Once the reader tapped "Guide me", nothing is kept as their story unasked.
 */

import type { GuideEntry } from "../types";

export type OpeningTextKind = "manuscript" | "ownIntent" | "brief" | "ambiguous";

/** What the model read the text as: the words for the book, or a description of the book wanted. */
export type OpeningReadingKind = "story" | "request" | "unclear";

export interface OpeningReading {
  kind: OpeningReadingKind;
  confidence: number;
}

export interface OpeningTextContext {
  /** The road the reader chose: "guided" when they asked to be helped to write. */
  entry?: GuideEntry | null;
}

/** Up to this many words, on one paragraph, a message is settled in code without a model. */
export const OPENING_QUICK_WORDS = 25;

/** A reading below this confidence is asked about instead of acted on. */
export const OPENING_READING_CONFIDENCE = 0.75;

/** The most text the reading model is sent: the opening of a story is enough to tell. */
export const OPENING_READ_MAX_CHARS = 6_000;

const OWN_INTENT =
  /\b(my own words|i(?:'ll| will) write|i wrote|i(?:'ve| have) written|paste (?:my |the )?story|here(?:'s| is) my story|use my story)\b/i;

function words(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}

function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * The kind of a message settled without a model, or null when it needs reading.
 * Only a short, single-paragraph message is settled here.
 */
export function quickOpeningKind(text: string): OpeningTextKind | null {
  const trimmed = text.trim();
  if (!trimmed) return "brief";
  const count = words(trimmed).length;
  const sentences = trimmed.split(/[.!?]+/).filter((part) => part.trim().length > 12).length;
  // "I'll write it myself": the reader is about to paste, there is nothing to read yet.
  if (count <= 40 && sentences < 3 && OWN_INTENT.test(trimmed)) return "ownIntent";
  if (count > OPENING_QUICK_WORDS || paragraphs(trimmed).length > 1) return null;
  return "brief";
}

/**
 * Settle a longer message from the model's reading. `reading` is null when the
 * reading failed or timed out: that is asked about, never guessed.
 */
export function decideOpeningText(
  reading: OpeningReading | null,
  context: OpeningTextContext = {},
): OpeningTextKind {
  if (!reading || !(reading.confidence >= OPENING_READING_CONFIDENCE)) return "ambiguous";
  if (reading.kind === "request") return "brief";
  // The reader asked to be guided: a long text is still only kept as their story once they say so.
  if (reading.kind === "story") return context.entry === "guided" ? "ambiguous" : "manuscript";
  return "ambiguous";
}
