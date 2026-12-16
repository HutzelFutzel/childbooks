/**
 * How much work a story gets, by what it needs: small, pure rules the draft
 * route and the pipeline share, so a parent waits only for steps that can
 * change their book.
 *
 *   - Board books (the band's longest story is at most
 *     {@link SHORT_BOOK_MAX_WORDS} words) get the editor and the line edit at
 *     low reasoning: a 60-word book has few lines to weigh.
 *   - The writer's thought summaries become one short, parent-safe line
 *     ({@link thoughtHeadline}) while it thinks.
 */
import { reasoningRank, type ReasoningEffort } from "../config/textModelCapabilities";
import type { TextCallParams } from "../config/modelConfig";

/** A band whose longest story is at most this many words is a board book for the polish. */
export const SHORT_BOOK_MAX_WORDS = 200;

export function isShortBook(structure: { maxWords: number }): boolean {
  return structure.maxWords > 0 && structure.maxWords <= SHORT_BOOK_MAX_WORDS;
}

/** The reasoning a light polish step runs at, at most. */
export const LIGHT_POLISH_REASONING: ReasoningEffort = "low";

/** A step's parameters with its reasoning capped for a light polish (a level already lower stays). */
export function lightPolishParams(params: TextCallParams): TextCallParams {
  const level = params.reasoning;
  if (level && reasoningRank(level) <= reasoningRank(LIGHT_POLISH_REASONING)) return params;
  return { ...params, reasoning: LIGHT_POLISH_REASONING };
}

/** Longest line shown to a parent from the writer's thinking. */
export const THOUGHT_HEADLINE_MAX = 70;

/**
 * Words that give away the machinery (the prompt, the output format, the
 * rules it was handed) rather than the story: a headline that says them is
 * not shown.
 */
const BACKSTAGE =
  /\b(json|schema|prompt|instruction|system|constraint|requirement|token|format|output|field|user|assistant|model|guideline|policy|word count|word limit|rule)s?\b/i;

/**
 * The newest headline in a thought summary, for the parent to watch: Gemini
 * opens each summary with a bold line ("**Finding the rhyme for moon**").
 * Null when there is none, it is too long, or it talks about the machinery.
 */
export function thoughtHeadline(thoughts: string): string | null {
  const heads = [...thoughts.matchAll(/\*\*([^*\n]{3,120})\*\*/g)].map((m) => m[1].trim());
  const head = heads.at(-1);
  if (!head) return null;
  const clean = head.replace(/[`_#>]/g, "").replace(/\s+/g, " ").replace(/[.:;,]+$/, "").trim();
  if (clean.length < 3 || clean.length > THOUGHT_HEADLINE_MAX) return null;
  if (BACKSTAGE.test(clean)) return null;
  return clean;
}
