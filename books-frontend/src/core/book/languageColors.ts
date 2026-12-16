/**
 * The color a parent chooses for one language's words ("make the German text
 * yellow"), book-wide: stored in `config.languages.colors` and read by
 * `languageInk` on every page and the cover, so a page drawn later takes it
 * too. A span the parent colored by hand keeps its own color.
 */
import type { BookLanguageId } from "../config/bookLanguages";
import { COVER_BACK_ID, COVER_FRONT_ID, type Project } from "../types";
import { hasBookLanguage, isMultiLanguage, otherLanguagesOf } from "./bookLanguages";
import { contrastRatio, hexLuminance } from "./regionAnalysis";

/** A `#rrggbb` color, lowercased; null when it is not one. */
export function cleanLanguageColor(raw: string): string | null {
  const text = raw.trim().toLowerCase();
  const m = text.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (!m) return null;
  const digits = m[1]!.length === 3 ? m[1]!.split("").map((c) => c + c).join("") : m[1]!;
  return `#${digits}`;
}

/** The color chosen for a language, if any. */
export function chosenLanguageColor(project: Pick<Project, "config">, lang: BookLanguageId): string | undefined {
  return project.config.languages?.colors?.[lang];
}

/**
 * The project with a language's words in `color` on every page (null: back to
 * its default tone). The same project when nothing changes or the language is
 * not one of the book's (a one-language book has nothing to tell apart).
 */
export function withLanguageColor<P extends Pick<Project, "config">>(project: P, lang: BookLanguageId, color: string | null): P {
  if (!isMultiLanguage(project.config) || !hasBookLanguage(project.config, lang)) return project;
  const languages = project.config.languages ?? { others: otherLanguagesOf(project.config) };
  const clean = color == null ? null : cleanLanguageColor(color);
  if (color != null && !clean) return project;
  const current = languages.colors?.[lang];
  if ((current ?? null) === clean) return project;
  const colors = { ...(languages.colors ?? {}) };
  if (clean) colors[lang] = clean;
  else delete colors[lang];
  const { colors: _old, ...rest } = languages;
  const next = Object.keys(colors).length > 0 ? { ...rest, colors } : rest;
  return { ...project, config: { ...project.config, languages: next } };
}

/** Whether a color reads poorly as words on a light page (yellow, cream, white): below 3:1 against white. */
export function fadesOnPaper(color: string): boolean {
  const lum = hexLuminance(color);
  return lum != null && contrastRatio(lum, 1) < 3;
}

/**
 * The project with the colors set by hand on one language's story words taken
 * off (every page but the covers, unlocked boxes), so a new language color
 * reaches all its words at once. The same project when none had one.
 */
export function withoutLanguageHandColors<P extends Pick<Project, "design">>(project: P, lang: BookLanguageId): P {
  const design = project.design;
  if (!design) return project;
  let touched = false;
  const pages = Object.fromEntries(
    Object.entries(design.pages).map(([pageId, page]) => {
      if (pageId === COVER_FRONT_ID || pageId === COVER_BACK_ID) return [pageId, page];
      let changed = false;
      const textBoxes = page.textBoxes.map((box) => {
        if (box.locked || !box.paragraphs.some((p) => p.spans.some((s) => s.source?.lang === lang && s.color !== undefined))) return box;
        changed = true;
        return {
          ...box,
          paragraphs: box.paragraphs.map((p) => ({
            ...p,
            spans: p.spans.map((span) => {
              if (span.source?.lang !== lang || span.color === undefined) return span;
              const { color: _hand, ...rest } = span;
              return rest;
            }),
          })),
        };
      });
      if (!changed) return [pageId, page];
      touched = true;
      return [pageId, { ...page, textBoxes }];
    }),
  );
  return touched ? { ...project, design: { ...design, pages } } : project;
}
