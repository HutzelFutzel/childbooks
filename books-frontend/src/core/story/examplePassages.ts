/**
 * Example passages: the craft bar, shown, not described.
 *
 * A model told "use precise verbs and fresh images" nods and writes the same
 * story; one shown two short passages that do it writes up to them. Each
 * passage here is original to this project, written for one age group and one
 * storyteller's voice, and kept free of the stock phrases `wordCraft.ts`
 * flags. The writer is told they set the level only: nothing in them (words,
 * images, names, situations) may be reused, and the evaluation measures how
 * much of them leaks into the drafts.
 *
 * They should be read and, where needed, rewritten by a picture-book editor
 * before they are treated as final. Every language's passages are written in
 * that language, not translated, and live in its pack (`core/languages`).
 */
import { languagePack, LANGUAGE_PACKS } from "../languages";
import type { LanguageExample } from "../languages/types";

export interface ExamplePassage extends LanguageExample {
  /** The pack it comes from (`en`, `de`, `fr`, …). */
  lang: string;
}

/** Every pack's passages, each marked with its language. */
export const EXAMPLE_PASSAGES: readonly ExamplePassage[] = Object.values(LANGUAGE_PACKS).flatMap((pack) =>
  pack.examples.map((example) => ({ ...example, lang: pack.code })),
);

/** How many passages a draft is shown: enough to set a level, few enough not to set a template. */
export const EXAMPLES_PER_DRAFT = 2;

/**
 * The passages for one draft: the book's language (topped up with English
 * where it has too few for the age), the age band, verse only for verse, the chosen voice
 * first, then at random among the rest, so the same brief is not always shown
 * the same two.
 */
export function pickExamplePassages(opts: {
  locale: string | null | undefined;
  ageRangeId: string;
  voiceId?: string | null;
  verse?: boolean;
  random?: () => number;
  count?: number;
}): ExamplePassage[] {
  const own = languagePack(opts.locale);
  const count = opts.count ?? EXAMPLES_PER_DRAFT;
  const random = opts.random ?? Math.random;
  const rank = (lang: string): ExamplePassage[] => {
    const fits = EXAMPLE_PASSAGES.filter(
      (p) => p.lang === lang && p.bands.includes(opts.ageRangeId) && Boolean(p.verse) === Boolean(opts.verse),
    );
    // A verse book with no verse passage for its band still gets prose ones: the craft bar matters more than the form.
    const pool = fits.length > 0 || !opts.verse ? fits : EXAMPLE_PASSAGES.filter((p) => p.lang === lang && p.bands.includes(opts.ageRangeId));
    return pool
      .map((p) => ({ p, score: (opts.voiceId && p.voices.includes(opts.voiceId) ? 1 : 0) + random() * 0.9 }))
      .sort((a, b) => b.score - a.score)
      .map((r) => r.p);
  };
  // The book's own language first; a language with too few passages for this age (or no pack) is topped up with English ones.
  const mine = own.fallback ? [] : rank(own.code).slice(0, count);
  return mine.length >= count || own.code === "en" ? mine : [...mine, ...rank("en").slice(0, count - mine.length)];
}

/** The passages as the writer sees them; "" when there are none. */
export function examplePassagesBlock(passages: readonly ExamplePassage[]): string {
  return passages.map((p) => `<example>\n${p.text}\n</example>`).join("\n");
}
