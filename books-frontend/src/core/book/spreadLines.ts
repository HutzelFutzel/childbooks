/**
 * A page's words as lines, for a book in several languages whose page plan
 * arrived without them (docs/MULTI_LANGUAGE.md: every page of such a book is
 * lined, so its boxes show every language through bound spans).
 *
 * The page plan is written from the lead's story and cuts it where the pages
 * turn: a page can hold a whole paragraph of the story, or a few sentences of
 * one. The other languages come along from the story's lines:
 *
 *   - a page line that says what a story line says takes its other languages
 *     as they are (current or not, hand fix or not);
 *   - a page line that is whole sentences of a story line takes the same
 *     sentences of each other language, when that language is up to date and
 *     has as many sentences as the lead (else it waits to be written);
 *   - anything else has no other languages yet: the studio writes them.
 *
 * Pure.
 */
import type { BookLanguageId } from "../config/bookLanguages";
import type { BookConfig, ScreenplaySpread, StoryLine } from "../types";
import { isMultiLanguage, leadLanguageOf, otherLanguagesOf } from "./bookLanguages";
import { sentencesOf } from "./languageLayout";
import { isLineCurrent, plainLine, relineText, sameLine } from "./storyLines";

type LanguageConfig = Pick<BookConfig, "contentLocale" | "languages">;

/** Where a run of sentences starts in a longer list, or -1. */
function runAt(haystack: readonly string[], needle: readonly string[]): number {
  if (needle.length === 0 || needle.length > haystack.length) return -1;
  for (let i = 0; i + needle.length <= haystack.length; i += 1) {
    if (needle.every((sentence, k) => sameLine(sentence, haystack[i + k]))) return i;
  }
  return -1;
}

/** One page line with what the story's lines already say in the other languages. */
function carried(line: StoryLine, known: readonly StoryLine[], lead: BookLanguageId, others: readonly BookLanguageId[]): StoryLine {
  const said = plainLine(line.text[lead]);
  if (!said) return line;
  const same = known.find((candidate) => sameLine(candidate.text[lead], said));
  if (same) {
    // Every language the story line has, also one taken off the book (it comes back with its words).
    return { ...line, text: { ...same.text, [lead]: line.text[lead] }, ...(same.made ? { made: same.made } : {}) };
  }
  const wanted = sentencesOf(said, lead);
  for (const candidate of known) {
    const leadSentences = sentencesOf(candidate.text[lead] ?? "", lead);
    const at = runAt(leadSentences, wanted);
    if (at < 0) continue;
    const text: StoryLine["text"] = { ...line.text };
    const made: NonNullable<StoryLine["made"]> = {};
    for (const lang of others) {
      if (!isLineCurrent(candidate, lang, lead)) continue;
      const theirs = sentencesOf(candidate.text[lang] ?? "", lang);
      if (theirs.length !== leadSentences.length) continue;
      text[lang] = theirs.slice(at, at + wanted.length).join(" ");
      made[lang] = { from: line.text[lead] ?? "" };
    }
    return { ...line, text, ...(Object.keys(made).length > 0 ? { made } : {}) };
  }
  return line;
}

/** A page's lead words as fresh lines, each with the other languages the story already has for it. */
export function linesForPageText(text: string, config: LanguageConfig, known: readonly StoryLine[]): StoryLine[] {
  const lead = leadLanguageOf(config);
  const others = otherLanguagesOf(config);
  return relineText([], text, lead).map((line) => carried(line, known, lead, others));
}

/**
 * The plan's spreads with lines on every page that has words, in a book in
 * several languages. The same array when there was nothing to do.
 */
export function withSpreadsLined(
  config: LanguageConfig & Pick<BookConfig, "storyLines">,
  spreads: readonly ScreenplaySpread[],
): readonly ScreenplaySpread[] {
  if (!isMultiLanguage(config)) return spreads;
  if (!spreads.some((spread) => !spread.lines && spread.text.trim() && !spread.wordless)) return spreads;
  const known = [...(config.storyLines ?? []), ...spreads.flatMap((spread) => spread.lines ?? [])];
  return spreads.map((spread) =>
    spread.lines || !spread.text.trim() || spread.wordless ? spread : { ...spread, lines: linesForPageText(spread.text, config, known) },
  );
}
