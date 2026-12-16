/**
 * The English pronouncing dictionary for the verse check (`core/story/verse.ts`).
 *
 * About 4.7 MB, so it is not bundled (see esbuild.mjs) and is loaded only the
 * first time an English rhyming book is checked, then kept for the instance's
 * life. If it cannot be loaded, the check falls back to spelling, which can
 * still confirm a rhyme but never fail one.
 */
import { cmuPronouncer, type Pronouncer } from "../../books-frontend/src/core/story/verse";

let loading: Promise<Pronouncer | null> | null = null;

export function englishPronouncer(): Promise<Pronouncer | null> {
  loading ??= import("cmu-pronouncing-dictionary")
    .then((module) => cmuPronouncer(module.dictionary))
    .catch((err) => {
      console.warn(`Pronouncing dictionary unavailable: ${err instanceof Error ? err.message : String(err)}`);
      loading = null;
      return null;
    });
  return loading;
}

/** The pronouncer a book's verse check needs: the dictionary for English, none for German. */
export async function pronouncerFor(locale: string | null | undefined): Promise<Pronouncer | null> {
  return (locale ?? "en").toLowerCase().startsWith("en") ? englishPronouncer() : null;
}
