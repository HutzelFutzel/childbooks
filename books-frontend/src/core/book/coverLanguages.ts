/**
 * The cover's words in every language (docs/MULTI_LANGUAGE.md, "Cover, spine
 * and the other printed words"): the title and the subtitle are lines like the
 * story's, ids `title` and `subtitle`. The lead's words are the book's own title
 * and subtitle (`coverLinesOf`); the other languages live in
 * `config.languages.coverLines`, with the lead text each was made from and
 * whether the parent wrote it by hand, so the translation step, the editor and
 * the chat treat them exactly like a page's lines (a translation unit of their
 * own, `COVER_WORDS`).
 *
 * The front cover shows every language's title (the lead large, the others
 * below in the softer tone, in a box of their own the parent can move or
 * restyle) or the lead's only, the parent's choice (`config.languages.cover`).
 * That box shows the lines through bound spans, so its tone and `lang` follow
 * each language, and it is kept in step here on every write.
 *
 * The spine: "Lead title · Second title" when both fit, else the lead's.
 *
 * Pure.
 */
import type { BookLanguageId } from "../config/bookLanguages";
import type { PageDesign, TextBox, TextParagraph } from "../design";
import { COVER_FRONT_ID, type Project, type StoryLine } from "../types";
import { bookLanguagesOf, isMultiLanguage, leadLanguageOf, otherLanguagesOf } from "./bookLanguages";
import { coverLinesOf } from "./coverLines";
import { applyBookTitle, applyCoverLine } from "./coverEdits";
import { plainLine, withLineText } from "./storyLines";

/** The translation unit (and `LineTextWrite.pageId`) of the cover's words. */
export const COVER_WORDS = "cover-words";

/** The cover box that shows the other languages' title and subtitle. */
export const COVER_LANGUAGES_BOX = "cover-languages";

const IDS = ["title", "subtitle"] as const;
export type CoverLineId = (typeof IDS)[number];

/** The cover's title and subtitle as lines in every language of the book (only those the lead has words for). */
export function coverWordLines(project: Project): StoryLine[] {
  const lead = leadLanguageOf(project.config);
  const said = coverLinesOf(project);
  const stored = new Map((project.config.languages?.coverLines ?? []).map((line) => [line.id, line]));
  return IDS.filter((id) => plainLine(said[id])).map((id) => {
    const kept = stored.get(id);
    return { id, text: { ...(kept?.text ?? {}), [lead]: said[id] }, ...(kept?.made ? { made: kept.made } : {}) };
  });
}

/** The book with new cover lines (from `coverWordLines`, changed): only the other languages are stored. */
export function withCoverWordLines(project: Project, lines: readonly StoryLine[]): Project {
  const lead = leadLanguageOf(project.config);
  // The lead's words are the book's own title and subtitle: written where they live.
  const said = coverLinesOf(project);
  for (const line of lines) {
    const text = plainLine(line.text[lead]);
    if (!text || text === said[line.id as CoverLineId]) continue;
    if (line.id === "title") project = applyBookTitle(project, text);
    else if (line.id === "subtitle") project = applyCoverLine(project, "subtitle", text);
  }
  const languages = project.config.languages ?? { others: [] };
  const previous = new Map((languages.coverLines ?? []).map((line) => [line.id, line]));
  const kept: StoryLine[] = [];
  for (const id of IDS) {
    const line = lines.find((candidate) => candidate.id === id) ?? previous.get(id);
    if (!line) continue;
    const text: StoryLine["text"] = { ...line.text };
    delete text[lead];
    if (Object.keys(text).length > 0) kept.push({ id, text, ...(line.made ? { made: line.made } : {}) });
  }
  return withCoverLanguagesShown({ ...project, config: { ...project.config, languages: { ...languages, coverLines: kept } } });
}

/** The book with one cover line written in one language (the parent's own words: a hand fix). */
export function withCoverLine(project: Project, id: CoverLineId, lang: BookLanguageId, text: string): Project {
  const lead = leadLanguageOf(project.config);
  const lines = coverWordLines(project);
  const line = lines.find((candidate) => candidate.id === id);
  if (!line || lang === lead) return project;
  return withCoverWordLines(project, lines.map((candidate) => (candidate.id === id ? withLineText(candidate, lang, text, lead, "reader") : candidate)));
}

/** A cover line in a language, or "" when it has none. */
export function coverLineIn(project: Project, id: CoverLineId, lang: BookLanguageId): string {
  return plainLine(coverWordLines(project).find((line) => line.id === id)?.text[lang]);
}

// ── The cover box ──────────────────────────────────────────────────────────

const coverShowsAll = (project: Project) => isMultiLanguage(project.config) && coverLanguagesOf(project) === "all";

function paragraphsFor(project: Project, template: TextBox): TextParagraph[] {
  const out: TextParagraph[] = [];
  for (const lang of otherLanguagesOf(project.config)) {
    for (const id of IDS) {
      const text = coverLineIn(project, id, lang);
      if (!text) continue;
      out.push({ ...(template.paragraphs[0]?.align ? { align: template.paragraphs[0].align } : {}), spans: [{ text, ...(id === "subtitle" ? { sizeMul: 0.8 } : {}), source: { lineId: id, lang } }] });
    }
  }
  return out;
}

function sameWords(a: readonly TextParagraph[], b: readonly TextParagraph[]): boolean {
  const flat = (paragraphs: readonly TextParagraph[]) => paragraphs.map((p) => p.spans.map((span) => `${span.source?.lineId}|${span.source?.lang}|${span.text}`).join("")).join("\n");
  return flat(a) === flat(b);
}

/** Which languages the front cover shows: all of the book's, or the lead's only (`config.languages.cover`). */
export function coverLanguagesOf(project: Project): "all" | "lead" {
  return project.config.languages?.cover ?? "all";
}

/** The front cover set to show all the book's languages or the lead's only, its box made or taken away to match. */
export function withCoverLanguages(project: Project, cover: "all" | "lead"): Project {
  const languages = project.config.languages;
  if (!languages || coverLanguagesOf(project) === cover) return project;
  return withCoverLanguagesShown({ ...project, config: { ...project.config, languages: { ...languages, cover } } });
}

/**
 * The front cover with its languages box as the book says: made under the
 * title (and subtitle) the first time there is another language's title to
 * show, its words kept in step after that (its place and style are the
 * parent's), and gone when the cover shows the lead only. A cover whose words
 * are painted into the art has no title box and gets none.
 */
export function withCoverLanguagesShown(project: Project): Project {
  const design = project.design;
  const page = design?.pages[COVER_FRONT_ID];
  if (!design || !page) return project;
  const existing = page.textBoxes.find((box) => box.id === COVER_LANGUAGES_BOX);
  const title = page.textBoxes.find((box) => box.role === "book-title" && !box.hidden);
  const write = (next: PageDesign): Project => ({ ...project, design: { ...design, pages: { ...design.pages, [COVER_FRONT_ID]: next } } });
  if (!coverShowsAll(project) || !title) {
    return existing ? write({ ...page, textBoxes: page.textBoxes.filter((box) => box.id !== COVER_LANGUAGES_BOX) }) : project;
  }
  const template = existing ?? title;
  const paragraphs = paragraphsFor(project, template);
  if (paragraphs.length === 0) {
    return existing ? write({ ...page, textBoxes: page.textBoxes.filter((box) => box.id !== COVER_LANGUAGES_BOX) }) : project;
  }
  if (existing) {
    if (sameWords(existing.paragraphs, paragraphs)) return project;
    // The words follow the book; each run keeps the style the parent gave its first span.
    const styled = paragraphs.map((paragraph) => {
      const was = existing.paragraphs.flatMap((p) => p.spans).find((span) => span.source?.lineId === paragraph.spans[0]!.source!.lineId && span.source?.lang === paragraph.spans[0]!.source!.lang);
      if (!was) return paragraph;
      const { text: _text, source: _source, ...style } = was;
      void _text;
      void _source;
      return { ...paragraph, spans: paragraph.spans.map((span) => ({ ...style, text: span.text, source: span.source })) };
    });
    return write({ ...page, textBoxes: page.textBoxes.map((box) => (box.id === COVER_LANGUAGES_BOX ? { ...box, paragraphs: styled } : box)) });
  }
  const subtitle = page.textBoxes.find((box) => box.role === "book-subtitle" && !box.hidden && box.paragraphs.some((p) => p.spans.some((span) => span.text.trim())));
  const above = subtitle ?? title;
  const y = Math.min(0.85, above.rect.y + above.rect.h + 0.01);
  const { role: _role, slotId: _slot, name: _name, placedByReader: _placed, autoFit: _fit, ...style } = title;
  void _role;
  void _slot;
  void _name;
  void _placed;
  void _fit;
  const box: TextBox = {
    ...style,
    id: COVER_LANGUAGES_BOX,
    rect: { x: title.rect.x, y, w: title.rect.w, h: Math.min(0.14, 0.95 - y) },
    fontSizePct: title.fontSizePct * 0.45,
    z: Math.max(...page.textBoxes.map((candidate) => candidate.z)) + 1,
    paragraphs,
  };
  return write({ ...page, textBoxes: [...page.textBoxes, box] });
}

/**
 * The parent's edit to the cover's languages box, back into the lines: each
 * bound run that says something new is a hand fix in its language. Runs are
 * matched by their binding, never by position.
 */
export function coverLinesFromBox(before: Project, after: Project): Project {
  const box = after.design?.pages[COVER_FRONT_ID]?.textBoxes.find((candidate) => candidate.id === COVER_LANGUAGES_BOX);
  const was = before.design?.pages[COVER_FRONT_ID]?.textBoxes.find((candidate) => candidate.id === COVER_LANGUAGES_BOX);
  if (!box || !was || box === was) return after;
  let next = after;
  const langs = bookLanguagesOf(after.config);
  for (const paragraph of box.paragraphs) {
    const source = paragraph.spans.find((span) => span.source)?.source;
    if (!source || !langs.includes(source.lang) || (source.lineId !== "title" && source.lineId !== "subtitle")) continue;
    const words = plainLine(paragraph.spans.filter((span) => span.source?.lineId === source.lineId && span.source?.lang === source.lang).map((span) => span.text).join(""));
    if (words && words !== coverLineIn(next, source.lineId, source.lang)) next = withCoverLine(next, source.lineId, source.lang, words);
  }
  return next;
}

// ── The spine ──────────────────────────────────────────────────────────────

/**
 * The spine's words: "Lead title · Second title" when the second language has
 * a title and `fits` says both fit the spine at its smallest size; else the
 * lead's title alone.
 */
export function spineTitleOf(project: Project, leadTitle: string, fits: (text: string) => boolean): { text: string; both: boolean } {
  const second = otherLanguagesOf(project.config)[0];
  const other = second ? coverLineIn(project, "title", second) : "";
  if (!other || !leadTitle || other === leadTitle) return { text: leadTitle, both: false };
  const both = `${leadTitle} · ${other}`;
  return fits(both) ? { text: both, both: true } : { text: leadTitle, both: false };
}
