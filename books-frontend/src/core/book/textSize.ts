/**
 * The story text size a parent chose so the words fit their pages
 * (`config.textSizePt`), carried into the book's design: the size new pages
 * start at, and the size the book-wide fit works down from.
 */
import type { TypographyConfig } from "../config/typography";
import type { Project } from "../types";
import { bookProductForConfig } from "../book";
import { readingSizePt } from "./pageRoom";

/** The book with its story text at `pt`, or back at the age group's size when `pt` is undefined. */
export function withTextSize(project: Project, pt: number | undefined, typography?: TypographyConfig | null): Project {
  const { textSizePt: _old, ...rest } = project.config;
  const config = pt ? { ...rest, textSizePt: pt } : rest;
  const design = project.design;
  if (!design) return { ...project, config };
  const targetPt = pt ?? readingSizePt(config, typography);
  const pct = targetPt / (bookProductForConfig(config).trim.heightIn * 72);
  return {
    ...project,
    config,
    design: {
      ...design,
      defaultFontSizePct: pct,
      // The fit starts again from the new size; the boxes are still at the size it last gave them.
      bodyFit: { seedPct: pct, appliedPct: design.bodyFit?.appliedPct ?? design.defaultFontSizePct, sig: "" },
    },
  };
}
