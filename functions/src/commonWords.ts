/**
 * The common-word lists for the rare-word check (`core/story/wordLevel.ts`),
 * one gzipped file per base language in `functions/data/common-words` (see the
 * README there). Loaded the first time a language is needed, then kept for the
 * instance's life. A language without a list, or a list that cannot be read,
 * gives null: the check is skipped, never guessed.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { baseLanguage } from "../../books-frontend/src/core/languages";
import { commonWordSet, type CommonWords } from "../../books-frontend/src/core/story/wordLevel";

// lib/index.js and src/*.ts both sit one level under functions/.
const DATA_DIR = path.join(__dirname, "../data/common-words");

const loading = new Map<string, Promise<CommonWords | null>>();

export function commonWordsFor(locale: string | null | undefined): Promise<CommonWords | null> {
  const language = baseLanguage(locale ?? "en");
  if (!/^[a-z]{2,3}$/.test(language)) return Promise.resolve(null);
  let pending = loading.get(language);
  if (!pending) {
    pending = readFile(path.join(DATA_DIR, `${language}.txt.gz`))
      .then((gz) => commonWordSet(gunzipSync(gz).toString("utf8").split("\n")))
      .catch((err: NodeJS.ErrnoException) => {
        // No list for this language stays cached as none; a failed read is tried again next time.
        if (err.code === "ENOENT") return null;
        console.warn(`Common words for ${language} unavailable: ${err.message}`);
        loading.delete(language);
        return null;
      });
    loading.set(language, pending);
  }
  return pending;
}
