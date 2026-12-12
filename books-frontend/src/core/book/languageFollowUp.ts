/**
 * Carrying out a follow-up plan (`languageScope.ts`): the lite model's answer
 * for "meaning" edits, then the rewrites, each from the language that was
 * edited, all at once. Pure apart from the two calls it is given, so the
 * studio (`state/languageFollow.ts`) and the checks run the same code.
 */
import type { BookLanguageId } from "../config/bookLanguages";
import { getBookLanguage } from "../config/bookLanguages";
import type { BookTranslation } from "../pipeline/lineTranslate";
import type { Project } from "../types";
import { bookLanguagesOf, leadLanguageOf } from "./bookLanguages";
import { withBookTranslation, withLinesRestamped } from "./languageEdits";
import { answerQuestion, type FollowPlan, type FollowQuestion, type FollowRestamp, type FollowRewrite } from "./languageScope";
import { describePageNumbers, pageNumberOf } from "./pageRefs";

export interface FollowDeps {
  /** Does this edit change what happens? Null when it cannot be told: the edit is carried along. */
  ask: (project: Project, question: FollowQuestion) => Promise<boolean | null>;
  translate: (
    project: Project,
    options: { source: BookLanguageId; pageIds?: string[]; lineIds: string[] },
  ) => Promise<BookTranslation>;
}

export interface FollowReport {
  /** Per language written, the pages it was written on (null: the story, before pages). */
  updated: { lang: BookLanguageId; pageIds: (string | null)[] }[];
  /** Hand fixes written over because the line changed under them. */
  replaced: { lang: BookLanguageId; pageId: string | null; lineId: string }[];
  /** Pages a language could not be written on. */
  failed: { lang: BookLanguageId; pageId: string | null }[];
  /** Edits the lite model kept in their own language. */
  keptLocal: number;
}

/** Two plans as one: the later edit of a page wins its question, and a rewrite covers a question. */
export function mergeFollowPlans(a: FollowPlan, b: FollowPlan): FollowPlan {
  const key = (pageId: string | null, lang: string) => `${pageId ?? ""}|${lang}`;
  const rewrites = new Map<string, FollowRewrite>();
  for (const rewrite of [...a.rewrites, ...b.rewrites]) {
    const k = key(rewrite.pageId, rewrite.source);
    const known = rewrites.get(k);
    rewrites.set(k, known ? { ...known, lineIds: [...new Set([...known.lineIds, ...rewrite.lineIds])] } : rewrite);
  }
  const questions = new Map<string, FollowQuestion>();
  for (const question of [...a.questions, ...b.questions]) {
    const k = key(question.pageId, question.lang);
    if (rewrites.has(k)) {
      const rewrite = rewrites.get(k)!;
      rewrites.set(k, { ...rewrite, lineIds: [...new Set([...rewrite.lineIds, ...question.lineIds])] });
      continue;
    }
    const known = questions.get(k);
    questions.set(
      k,
      known
        ? {
            ...question,
            lineIds: [...new Set([...known.lineIds, ...question.lineIds])],
            before: known.before,
            was: { ...question.was, ...known.was },
          }
        : question,
    );
  }
  return { restamps: [...a.restamps, ...b.restamps], questions: [...questions.values()], rewrites: [...rewrites.values()] };
}

/**
 * Ask, then rewrite. Returns how to write the result into the book as it is
 * when it lands (a write the lead has moved past is dropped there), and what
 * to tell the parent.
 */
export async function runFollowUp(
  project: Project,
  plan: Pick<FollowPlan, "questions" | "rewrites">,
  deps: FollowDeps,
): Promise<{ apply: (book: Project) => Project; report: FollowReport }> {
  const lead = leadLanguageOf(project.config);
  const restamps: FollowRestamp[] = [];
  let keptLocal = 0;
  const rewrites: FollowRewrite[] = [...plan.rewrites];
  const answers = await Promise.all(plan.questions.map((question) => deps.ask(project, question)));
  plan.questions.forEach((question, i) => {
    const answer = answers[i];
    // Unknown is carried along: languages that drift apart are worse than one more rewrite.
    const rewrite = answerQuestion(question, answer !== false);
    if (rewrite) rewrites.push(rewrite);
    else {
      keptLocal += 1;
      if (question.lang === lead) restamps.push({ pageId: question.pageId, was: question.was });
    }
  });

  const bySource = new Map<BookLanguageId, FollowRewrite[]>();
  for (const rewrite of rewrites) bySource.set(rewrite.source, [...(bySource.get(rewrite.source) ?? []), rewrite]);
  // The lead's rewrites first: they decide what the other languages are made from.
  const sources = [...bySource.keys()].sort((a, b) => Number(b === lead) - Number(a === lead));
  const results = await Promise.all(
    sources.map((source) => {
      const group = bySource.get(source)!;
      const pageIds = [...new Set(group.map((rewrite) => rewrite.pageId).filter((id): id is string => id !== null))];
      const lineIds = [...new Set(group.flatMap((rewrite) => rewrite.lineIds))];
      return deps.translate(project, { source, ...(pageIds.length > 0 ? { pageIds } : {}), lineIds }).then(
        (translation) => ({ translation, ok: true as const }),
        () => ({ translation: null, ok: false as const, group }),
      );
    }),
  );

  const report: FollowReport = { updated: [], replaced: [], failed: [], keptLocal };
  const pages = new Map<BookLanguageId, Set<string | null>>();
  for (const result of results) {
    if (!result.ok) {
      for (const rewrite of result.group) {
        for (const lang of bookLanguagesOf(project.config).filter((l) => l !== rewrite.source)) {
          report.failed.push({ lang, pageId: rewrite.pageId });
        }
      }
      continue;
    }
    for (const write of result.translation.writes) {
      if (!pages.has(write.lang)) pages.set(write.lang, new Set());
      pages.get(write.lang)!.add(write.pageId);
    }
    for (const check of result.translation.checks) {
      for (const replaced of check.replaced) report.replaced.push({ lang: check.lang, ...replaced });
      for (const pageId of check.failed) report.failed.push({ lang: check.lang, pageId });
    }
  }
  report.updated = [...pages.entries()].map(([lang, ids]) => ({ lang, pageIds: [...ids] }));

  const apply = (book: Project): Project => {
    let next = withLinesRestamped(book, restamps);
    for (const result of results) if (result.ok && result.translation) next = withBookTranslation(next, result.translation);
    return next;
  };
  return { apply, report };
}

/** Language names as the parent reads them: "English and French". */
function languageList(langs: readonly BookLanguageId[]): string {
  const names = langs.map((lang) => getBookLanguage(lang).englishName.replace(/ \(.*\)$/u, ""));
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function wherePages(project: Project, pageIds: readonly (string | null)[]): string {
  const numbers = pageIds.map((id) => (id === null ? null : pageNumberOf(project, id))).filter((n): n is number => n !== null);
  return numbers.length > 0 ? ` on ${describePageNumbers(numbers)}` : "";
}

/** What the parent is told: "Updated English and French on page 4." and what was replaced. Null: nothing to say. */
export function describeFollowUp(project: Project, report: FollowReport): string | null {
  const parts: string[] = [];
  const allPages = [...new Set(report.updated.flatMap((entry) => entry.pageIds))];
  if (report.updated.length > 0) {
    parts.push(`Updated ${languageList(report.updated.map((entry) => entry.lang))}${wherePages(project, allPages)}.`);
  }
  if (report.replaced.length > 0) {
    const langs = [...new Set(report.replaced.map((entry) => entry.lang))];
    parts.push(
      `Your own wording in ${languageList(langs)}${wherePages(project, report.replaced.map((entry) => entry.pageId))} was replaced, because the story changed there.`,
    );
  }
  if (report.failed.length > 0) {
    const langs = [...new Set(report.failed.map((entry) => entry.lang))];
    parts.push(`${languageList(langs)} couldn't be updated${wherePages(project, report.failed.map((entry) => entry.pageId))} yet.`);
  }
  return parts.length > 0 ? parts.join(" ") : null;
}
