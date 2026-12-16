/**
 * What must hold for a book whose words are lines, in every language, after
 * every write (`docs/MULTI_LANGUAGE.md`). Empty when all is well.
 *
 * The invariants (`yarn check:multi-language`) run it on every scenario they
 * build; a debug build can run it on a real book. Each problem names the page
 * and the line, so a failure points at the exact words.
 */
import type { Project, ScreenplayDoc, StoryLine } from "../types";
import { getCursor } from "../versioning";
import { bookLanguagesOf, leadLanguageOf } from "./bookLanguages";
import { runsOf, shownText, sourceKey } from "./lineBindings";
import { canonWords } from "./pageWords";
import { isWaiting, joinLines, lineForm, plainLine, repeatedLineIds } from "./storyLines";

function docOf(project: Project): ScreenplayDoc | null {
  return project.screenplay ? getCursor(project.screenplay).content : null;
}

export function lineProblems(project: Project): string[] {
  const out: string[] = [];
  const lead = leadLanguageOf(project.config);
  const langs = bookLanguagesOf(project.config);
  const stored = project.config.languages?.others ?? [];
  if (new Set(stored).size !== stored.length || stored.includes(lead) || stored.length > 2) {
    out.push(`The book's languages are stored wrong: lead ${lead}, others ${stored.join(", ")}.`);
  }

  const lineChecks = (lines: readonly StoryLine[], where: string) => {
    for (const id of repeatedLineIds(lines)) out.push(`${where}: line ${id} appears twice.`);
    for (const line of lines) {
      // A new line started in another language waits for its lead; any other line must have it.
      if (!plainLine(line.text[lead]) && !isWaiting(line, lead)) out.push(`${where}: line ${line.id} has no words in the lead (${lead}).`);
      if (line.waiting && plainLine(line.text[lead])) out.push(`${where}: line ${line.id} still waits though the lead has words.`);
    }
  };

  const storyLines = project.config.storyLines;
  if (storyLines) {
    lineChecks(storyLines, "The story");
    if (canonWords(joinLines(storyLines, lead)) !== canonWords(project.config.storyText ?? "")) {
      out.push("The story's lines do not say the story's text.");
    }
  }

  const allIds = new Map<string, string>();
  for (const spread of docOf(project)?.spreads ?? []) {
    if (!spread.lines) continue;
    const where = `Page ${spread.id}`;
    lineChecks(spread.lines, where);
    for (const line of spread.lines) {
      const other = allIds.get(line.id);
      if (other && other !== spread.id) out.push(`${where}: line ${line.id} is also on page ${other}.`);
      allIds.set(line.id, spread.id);
    }
    if (canonWords(joinLines(spread.lines, lead)) !== canonWords(spread.text)) {
      out.push(`${where}: the plan's text is not the lead's lines.`);
    }
    const page = project.design?.pages[spread.id];
    if (!page || page.textBoxes.length === 0) continue;
    const byId = new Map(spread.lines.map((line) => [line.id, line]));
    const hidden = new Set((page.hiddenLines ?? []).map(sourceKey));
    for (const run of runsOf(page)) {
      if (!byId.has(run.source.lineId)) out.push(`${where}: words are bound to line ${run.source.lineId}, which the page does not have.`);
      if (!langs.includes(run.source.lang)) out.push(`${where}: words are shown in ${run.source.lang}, which the book is not in.`);
    }
    for (const line of spread.lines) {
      for (const lang of langs) {
        const text = line.text[lang];
        const source = { lineId: line.id, lang };
        const shown = shownText(page, source);
        if (!plainLine(text)) {
          if (shown !== undefined && plainLine(shown)) out.push(`${where}: line ${line.id} shows ${lang} words it does not have.`);
          continue;
        }
        if (shown === undefined) {
          if (!hidden.has(sourceKey(source))) out.push(`${where}: line ${line.id} in ${lang} is not shown.`);
          continue;
        }
        if (lineForm(shown) !== lineForm(text)) {
          out.push(`${where}: line ${line.id} in ${lang} shows "${shown}" but says "${text}".`);
        }
      }
    }
  }
  return out;
}
