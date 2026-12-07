/**
 * Whether a message is a finished manuscript, a request to write one, a brief,
 * or something that could be either.
 *
 * This runs before the interpreter. A pasted story must be saved exactly and
 * must never be sent through story drafting. A short brief still goes to the
 * guide. Anything in between waits for the reader to say which it is.
 *
 * Length alone never makes a manuscript: a parent describing the book they want
 * ("I want a story that explains…", "Talk about…") writes long paragraphs too.
 * Text that asks for a story is a brief, and once the reader has tapped
 * "Guide me" nothing is kept as their story without asking first.
 */

import type { GuideEntry } from "../types";

export type OpeningTextKind = "manuscript" | "ownIntent" | "brief" | "ambiguous";

const OWN_INTENT =
  /\b(my own words|i(?:'ll| will) write|i wrote|i(?:'ve| have) written|paste (?:my |the )?story|here(?:'s| is) my story|use my story)\b/i;

const NARRATIVE =
  /\b(once upon|chapter\s+\d+|the end)\b|["“][^"”]{8,}["”]/i;

/**
 * Words a parent uses to ask for a story rather than to tell one: wanting,
 * asking the guide to write, or directing what the story should cover.
 */
const REQUEST =
  /\b(i(?:'d| would)? (?:want|like|need) (?:a|the|this|my|our) (?:story|book)|(?:a|the) (?:story|book) (?:that|which|about|where|to|for)|(?:the|this) (?:story|book) (?:should|must|needs? to|has to|can|could|will)|(?:write|make|create|tell) (?:me |us |him |her |them )?(?:a|the) (?:story|book)|talk about|explain(?:s|ing)? (?:to )?(?:my|our|him|her|them|that|how|why)|help (?:him|her|them|my|our) (?:understand|get|feel|learn)|i want (?:him|her|them) to)\b/i;

function words(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}

function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export interface OpeningTextContext {
  /** The road the reader chose: "guided" when they asked to be helped to write. */
  entry?: GuideEntry | null;
}

/** Classify text that arrives before a manuscript exists. */
export function classifyOpeningText(text: string, context: OpeningTextContext = {}): OpeningTextKind {
  const trimmed = text.trim();
  const count = words(trimmed).length;
  const blocks = paragraphs(trimmed);
  const sentences = trimmed.split(/[.!?]+/).filter((part) => part.trim().length > 12).length;
  const narrative = NARRATIVE.test(trimmed);
  const request = REQUEST.test(trimmed);
  const guided = context.entry === "guided";

  const manuscript =
    (blocks.length >= 2 && sentences >= 2) ||
    (count >= 120 && sentences >= 3) ||
    (count >= 80 && narrative);

  // Asking for a story: the guide writes it. A request phrase inside story-shaped text
  // could be either, and a real story must never be redrafted unasked, so that one asks.
  if (request) return narrative || (manuscript && !guided) ? "ambiguous" : "brief";
  // The reader asked to be guided: a long text is still only kept as their story once they say so.
  if (manuscript) return guided ? "ambiguous" : "manuscript";
  if (count <= 40 && OWN_INTENT.test(trimmed) && sentences < 3) return "ownIntent";
  if (count < 80 && !narrative) return "brief";
  return "ambiguous";
}
