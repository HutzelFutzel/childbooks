import { slugify } from "../../core/config/blog";

/**
 * Stable anchor ids for an article's headings, shared by the rendered body
 * ({@link Prose}) and the table of contents, so `#…` links always land.
 * Both sides slug the heading's plain text and number repeats in order.
 */

export interface ArticleHeading {
  id: string;
  text: string;
  level: 2 | 3;
}

/** Ids of the article page's own sections, never handed to body headings. */
export const ARTICLE_SECTION_IDS = {
  summary: "in-short",
  takeaways: "key-takeaways",
  faq: "faq",
  sources: "sources",
} as const;

/** Hands out ids in document order, suffixing repeats (`tips`, `tips-2`). */
export function createHeadingIds() {
  const used = new Map<string, number>(Object.values(ARTICLE_SECTION_IDS).map((id) => [id, 1]));
  return (text: string): string => {
    const base = slugify(text) || "section";
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  };
}

/** Plain text of an inline-Markdown heading: drops emphasis, code and link targets. */
function plain(md: string): string {
  return md
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~]/g, "")
    .replace(/\s+#+\s*$/, "")
    .trim();
}

/**
 * The `##` and `###` headings of a Markdown body, in order, with the ids
 * {@link Prose} gives them. Skips fenced code blocks. Ids are handed out for
 * every h2/h3 (the same set Prose numbers), so repeats stay in step.
 */
export function extractHeadings(markdown: string): ArticleHeading[] {
  const nextId = createHeadingIds();
  const out: ArticleHeading[] = [];
  let fenced = false;
  for (const raw of markdown.split("\n")) {
    const line = raw.trimEnd();
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const m = /^(#{2,3})\s+(.+)$/.exec(line);
    if (!m) continue;
    const text = plain(m[2]);
    if (!text) continue;
    out.push({ id: nextId(text), text, level: m[1].length as 2 | 3 });
  }
  return out;
}
