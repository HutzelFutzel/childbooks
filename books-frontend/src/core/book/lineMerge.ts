/**
 * Two devices, one book in several languages: edits to different lines (or to
 * the same line in different languages) both stay.
 *
 * The book merge (`guide/merge.ts`) works by field, so two devices that each
 * changed a word on the same page would conflict on the whole page plan and
 * the whole page. When the only differences are the words of lines, this
 * settles those conflicts one level finer: each line, in each language, is
 * merged on its own (a side that left it as it was takes the other side's).
 * The page's boxes then show the merged words. A line both devices changed
 * differently is still a conflict, and so is anything else that differs.
 *
 * Pure.
 */
import type { BookLanguageId } from "../config/bookLanguages";
import type { PageDesign } from "../design";
import type { Project, ScreenplayDoc, StoryLine } from "../types";
import type { VersionTree } from "../versioning";
import { leadLanguageOf } from "./bookLanguages";
import { shownSources, withShownText } from "./lineBindings";
import { joinLines } from "./storyLines";

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Lines merged line by line and language by language; null when they cannot be (a real conflict). */
export function mergeLines(
  base: readonly StoryLine[] | undefined,
  mine: readonly StoryLine[] | undefined,
  theirs: readonly StoryLine[] | undefined,
): StoryLine[] | null {
  if (!mine || !theirs) return null;
  const ids = (lines: readonly StoryLine[] | undefined) => (lines ?? []).map((line) => line.id).join(",");
  // The lines themselves (which, in which order) may differ on one side only.
  let order: readonly StoryLine[];
  if (ids(mine) === ids(theirs)) order = theirs;
  else if (ids(mine) === ids(base)) order = theirs;
  else if (ids(theirs) === ids(base)) order = mine;
  else return null;
  const byId = (lines: readonly StoryLine[] | undefined) => new Map((lines ?? []).map((line) => [line.id, line]));
  const b = byId(base);
  const m = byId(mine);
  const t = byId(theirs);
  const out: StoryLine[] = [];
  for (const line of order) {
    const bl = b.get(line.id);
    const ml = m.get(line.id);
    const tl = t.get(line.id);
    if (!ml || !tl) {
      out.push(line);
      continue;
    }
    const langs = new Set([...Object.keys(ml.text), ...Object.keys(tl.text)]) as Set<BookLanguageId>;
    const text: StoryLine["text"] = {};
    const made: NonNullable<StoryLine["made"]> = {};
    for (const lang of langs) {
      const mv = ml.text[lang];
      const tv = tl.text[lang];
      const bv = bl?.text[lang];
      let from: StoryLine | undefined;
      if (same(mv, tv) || same(mv, bv)) from = tl;
      else if (same(tv, bv)) from = ml;
      else return null;
      if (from.text[lang] !== undefined) text[lang] = from.text[lang];
      if (from.made?.[lang]) made[lang] = from.made[lang];
    }
    const sep = same(ml.sep, bl?.sep) ? tl.sep : ml.sep;
    out.push({ id: line.id, text, ...(Object.keys(made).length > 0 ? { made } : {}), ...(sep ? { sep } : {}) });
  }
  return out;
}

function cursorDoc(tree: VersionTree<ScreenplayDoc> | undefined): ScreenplayDoc | null {
  return tree ? tree.nodes[tree.cursorId]?.content ?? null : null;
}

/** The plan with every page's lines and text left out, to see whether anything else differs. */
function withoutWords(tree: VersionTree<ScreenplayDoc> | undefined): unknown {
  if (!tree) return null;
  const nodes = Object.fromEntries(
    Object.entries(tree.nodes).map(([id, node]) => [
      id,
      { ...node, content: { ...node.content, spreads: node.content.spreads.map(({ lines: _l, text: _t, ...rest }) => rest) } },
    ]),
  );
  return { ...tree, nodes };
}

/** The page with each bound run reduced to which line it shows, to see whether anything but their words differs. */
function pageWithoutWords(page: PageDesign | undefined): unknown {
  if (!page) return null;
  return {
    ...page,
    textBoxes: page.textBoxes.map((box) => ({
      ...box,
      paragraphs: box.paragraphs.map((p) => {
        const spans: unknown[] = [];
        let open: string | null = null;
        for (const span of p.spans) {
          const key = span.source ? `${span.source.lineId}|${span.source.lang}` : null;
          if (key && key === open) continue;
          open = key;
          spans.push(key ? { run: key } : span);
        }
        return { ...p, spans };
      }),
    })),
  };
}

/**
 * Settle the conflicts that are only about the words of lines. Returns the
 * book and the conflicts that remain.
 */
export function settleLineConflicts(
  base: Project,
  mine: Project,
  theirs: Project,
  merged: Project,
  conflicts: string[],
): { project: Project; conflicts: string[] } {
  let project = merged;
  let left = [...conflicts];
  const lead = leadLanguageOf(project.config);

  // The story's lines (and the story's text, which they say).
  if (left.includes("config.storyLines")) {
    const lines = mergeLines(base.config.storyLines, mine.config.storyLines, theirs.config.storyLines);
    if (lines) {
      project = { ...project, config: { ...project.config, storyLines: lines, storyText: joinLines(lines, lead) } };
      left = left.filter((path) => path !== "config.storyLines" && path !== "config.storyText");
    }
  }

  // The page plan, when only lines differ.
  const pagesLines = new Map<string, StoryLine[]>();
  if (left.includes("screenplay") && mine.screenplay && theirs.screenplay && same(withoutWords(mine.screenplay), withoutWords(theirs.screenplay))) {
    const baseDoc = cursorDoc(base.screenplay);
    const mineDoc = cursorDoc(mine.screenplay)!;
    const theirsDoc = cursorDoc(theirs.screenplay)!;
    let ok = true;
    const spreads = theirsDoc.spreads.map((spread) => {
      const mineSpread = mineDoc.spreads.find((s) => s.id === spread.id);
      const baseSpread = baseDoc?.spreads.find((s) => s.id === spread.id);
      if (!mineSpread) return spread;
      if (!spread.lines && !mineSpread.lines) {
        if (!same(spread.text, mineSpread.text) && !same(mineSpread.text, baseSpread?.text) && !same(spread.text, baseSpread?.text)) ok = false;
        return same(spread.text, baseSpread?.text) ? mineSpread : spread;
      }
      const lines = mergeLines(baseSpread?.lines, mineSpread.lines, spread.lines);
      if (!lines) {
        ok = false;
        return spread;
      }
      pagesLines.set(spread.id, lines);
      return { ...spread, lines, text: joinLines(lines, lead) };
    });
    if (ok) {
      const tree = theirs.screenplay;
      const node = tree.nodes[tree.cursorId]!;
      project = { ...project, screenplay: { ...tree, nodes: { ...tree.nodes, [node.id]: { ...node, content: { ...node.content, spreads } } } } };
      left = left.filter((path) => path !== "screenplay");
    } else {
      pagesLines.clear();
    }
  }

  // Every page shows the merged lines. A page both changed, but only in the words of its lines, is settled too.
  for (const [pageId, lines] of pagesLines) {
    const path = `design.pages.${pageId}`;
    const conflicted = left.includes(path);
    if (conflicted && !same(pageWithoutWords(mine.design?.pages[pageId]), pageWithoutWords(theirs.design?.pages[pageId]))) continue;
    const current = project.design?.pages[pageId];
    if (!current) continue;
    let page: PageDesign = current;
    const byId = new Map(lines.map((line) => [line.id, line]));
    for (const source of shownSources(page)) {
      const text = byId.get(source.lineId)?.text[source.lang];
      if (text !== undefined) page = withShownText(page, source, text);
    }
    if (page !== current) project = { ...project, design: { ...project.design!, pages: { ...project.design!.pages, [pageId]: page } } };
    if (conflicted) left = left.filter((other) => other !== path);
  }
  return { project, conflicts: left };
}
