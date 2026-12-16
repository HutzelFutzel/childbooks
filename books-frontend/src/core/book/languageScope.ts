/**
 * Which languages a change touches (docs/MULTI_LANGUAGE.md, "Who wins").
 *
 * After a write to a book in several languages, the planner compares the
 * lines before and after it and decides, per page, what the other languages
 * must do:
 *
 * - **minor** (spelling, punctuation, case, a typo): nothing is rewritten. A
 *   lead edit keeps the other languages up to date (`restamp`); an edit in
 *   another language stays as the parent's hand fix.
 * - **meaning** (a word or two swapped, no name or number changed): whether it
 *   changes what happens or what is shown is a question for a lite model
 *   (`questions`); its no is minor, its yes a rewrite.
 * - **story** (what happens changed: names, numbers, more than a few words):
 *   the page's changed lines are rewritten in every other language from the
 *   language that was edited (`rewrites`).
 * - **followed**: the same write changed every other language of the line too
 *   (a rename carried across, a translation applied), so they stay as written.
 *
 * Pure and deterministic: the same two books always give the same plan.
 */
import type { BookLanguageId } from "../config/bookLanguages";
import type { Project, ScreenplayDoc, StoryLine } from "../types";
import { getCursor } from "../versioning";
import { isMultiLanguage, leadLanguageOf, otherLanguagesOf } from "./bookLanguages";
import { isWaiting, plainLine, sameLine } from "./storyLines";
import { nameIn } from "./bookLanguages";
import { renameInText } from "../guide/nameText";

export type LineChange = "same" | "minor" | "meaning" | "story";

/** Words of a line for comparing: lowercase letters and numbers. */
function wordsOf(text: string): string[] {
  return plainLine(text)
    .toLocaleLowerCase()
    .normalize("NFC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const up = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length]!;
}

/** A typo, not another word: a letter or two off, on a word long enough to tell. */
function isTypo(a: string, b: string): boolean {
  if (/\d/u.test(a) || /\d/u.test(b)) return false;
  const longest = Math.max(a.length, b.length);
  if (longest < 4) return false;
  return editDistance(a, b) <= Math.max(1, Math.floor(longest / 5));
}

/** Words of `a` and `b` that are not in their longest common run, in order. */
function changedWords(a: readonly string[], b: readonly string[]): { removed: string[]; added: string[] } {
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    }
  }
  const removed: string[] = [];
  const added: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) removed.push(a[i++]!);
    else added.push(b[j++]!);
  }
  removed.push(...a.slice(i));
  added.push(...b.slice(j));
  return { removed, added };
}

/** How much a line's words changed, by code alone. `names` are the book's names in this language (any case). */
export function classifyLineChange(before: string, after: string, names: readonly string[] = []): LineChange {
  if (sameLine(before, after)) return "same";
  const a = wordsOf(before);
  const b = wordsOf(after);
  if (a.join(" ") === b.join(" ")) return "minor";
  const { removed, added } = changedWords(a, b);
  // A typo fixed (or made): every changed word pairs with a close one.
  if (removed.length === added.length && removed.every((word, i) => isTypo(word, added[i]!))) return "minor";
  const nameWords = new Set(names.flatMap((name) => wordsOf(name)).filter((word) => word.length > 2));
  const touchesName = [...removed, ...added].some((word) => nameWords.has(word));
  const touchesNumber = [...removed, ...added].some((word) => /\d/u.test(word));
  if (touchesName || touchesNumber) return "story";
  if (removed.length === 0 || added.length === 0) return a.length === 0 || b.length === 0 ? "story" : removed.length + added.length <= 2 ? "meaning" : "story";
  return removed.length <= 2 && added.length <= 2 ? "meaning" : "story";
}

export interface FollowRestamp {
  pageId: string | null;
  /** What the lead said before, by line id: the other languages that were made from it stay current. */
  was: Record<string, string>;
}

export interface FollowQuestion {
  pageId: string | null;
  lang: BookLanguageId;
  lineIds: string[];
  before: string;
  after: string;
  /** What each line said before, in that language: a "no" to a lead question keeps the others current. */
  was: Record<string, string>;
}

export interface FollowRewrite {
  pageId: string | null;
  /** The language the change was made in; every other language is written from it. */
  source: BookLanguageId;
  lineIds: string[];
}

export interface FollowPlan {
  restamps: FollowRestamp[];
  questions: FollowQuestion[];
  rewrites: FollowRewrite[];
}

const EMPTY: FollowPlan = { restamps: [], questions: [], rewrites: [] };

interface Unit {
  pageId: string | null;
  lines: StoryLine[];
}

function unitsOf(project: Project): Unit[] {
  const doc: ScreenplayDoc | null = project.screenplay ? getCursor(project.screenplay).content : null;
  const lined = (doc?.spreads ?? []).filter((spread) => spread.lines && spread.lines.length > 0);
  if (lined.length > 0) return lined.map((spread) => ({ pageId: spread.id, lines: spread.lines! }));
  return project.config.storyLines ? [{ pageId: null, lines: project.config.storyLines }] : [];
}

/** The book's names in a language: each anchor's, and the cast's. */
function namesIn(project: Project, lang: BookLanguageId): string[] {
  const own = project.config.languages?.names?.[lang] ?? {};
  return (project.anchors ?? []).flatMap((anchor) => [anchor.name, ...(anchor.aliasNames ?? []), own[anchor.id] ?? ""]).filter(Boolean);
}

/** Names a write changed in a language: the old and the new, so a line that only follows a rename is no edit. */
function renamesIn(before: Project, after: Project, lang: BookLanguageId): [string, string][] {
  const out: [string, string][] = [];
  const old = new Map((before.anchors ?? []).map((anchor) => [anchor.id, anchor]));
  for (const anchor of after.anchors ?? []) {
    const was = old.get(anchor.id);
    if (!was) continue;
    const from = nameIn(before.config, was, lang);
    const to = nameIn(after.config, anchor, lang);
    if (from && to && from !== to) out.push([from, to]);
  }
  return out;
}

const worse = (a: LineChange, b: LineChange): LineChange => {
  const rank: Record<LineChange, number> = { same: 0, minor: 1, meaning: 2, story: 3 };
  return rank[b] > rank[a] ? b : a;
};

/**
 * What the other languages must do after a write, page by page. A book in one
 * language, or a write that changed no words, plans nothing.
 */
export function planLanguageFollow(before: Project, after: Project): FollowPlan {
  if (!isMultiLanguage(after.config) || !isMultiLanguage(before.config)) return EMPTY;
  const lead = leadLanguageOf(after.config);
  if (leadLanguageOf(before.config) !== lead) return EMPTY;
  const others = otherLanguagesOf(after.config);
  const was = new Map<string, StoryLine>();
  for (const unit of unitsOf(before)) for (const line of unit.lines) was.set(line.id, line);
  // A page made from the story's lines (the plan ran) is new words, not an edit: nothing follows from it.
  const pagesBefore = unitsOf(before).some((unit) => unit.pageId !== null);
  const pagesAfter = unitsOf(after).some((unit) => unit.pageId !== null);
  if (pagesBefore !== pagesAfter) return EMPTY;

  const plan: FollowPlan = { restamps: [], questions: [], rewrites: [] };
  const names = new Map<BookLanguageId, string[]>();
  const renames = new Map<BookLanguageId, [string, string][]>();
  /** The line as it said before, with this write's renames in its language applied. */
  const renamed = (text: string, lang: BookLanguageId) => {
    if (!renames.has(lang)) renames.set(lang, renamesIn(before, after, lang));
    return renames.get(lang)!.reduce((out, [from, to]) => renameInText(out, from, to), text);
  };
  const namesFor = (lang: BookLanguageId) => {
    if (!names.has(lang)) names.set(lang, namesIn(after, lang));
    return names.get(lang)!;
  };

  for (const unit of unitsOf(after)) {
    // The lead: changed lines, and lines new to the page.
    let leadChange: LineChange = "same";
    const leadChanged: string[] = [];
    const restamp: Record<string, string> = {};
    const fresh: string[] = [];
    let leadBefore = "";
    let leadAfter = "";
    const leadWas: Record<string, string> = {};
    // New lines started in another language, and their words changed while they wait:
    // every other language, the lead included, is written from that language.
    const waiting = new Map<BookLanguageId, string[]>();
    for (const line of unit.lines) {
      if (!isWaiting(line, lead)) continue;
      const old = was.get(line.id);
      if (old && sameLine(old.text[line.waiting!], line.text[line.waiting!]) && isWaiting(old, lead)) continue;
      waiting.set(line.waiting!, [...(waiting.get(line.waiting!) ?? []), line.id]);
    }
    for (const [source, lineIds] of waiting) plan.rewrites.push({ pageId: unit.pageId, source, lineIds });

    for (const line of unit.lines) {
      const old = was.get(line.id);
      const now = plainLine(line.text[lead]);
      if (isWaiting(line, lead)) continue;
      if (!old) {
        if (now && others.some((lang) => !plainLine(line.text[lang]))) fresh.push(line.id);
        continue;
      }
      const then = plainLine(old.text[lead]);
      if (sameLine(then, now)) continue;
      // The parent wrote the lead of a line that waited for it: both are theirs, so they stay as written.
      if (isWaiting(old, lead)) {
        restamp[line.id] = then;
        continue;
      }
      // The write carried every other language along (a rename, a translation): they stay as written.
      const followed = others.every((lang) => !sameLine(old.text[lang], line.text[lang]));
      if (followed) {
        restamp[line.id] = then;
        continue;
      }
      const change = classifyLineChange(renamed(then, lead), now, namesFor(lead));
      if (change === "minor" || change === "same") restamp[line.id] = then;
      else {
        leadChange = worse(leadChange, change);
        leadChanged.push(line.id);
        leadWas[line.id] = then;
        leadBefore += `${then}\n`;
        leadAfter += `${now}\n`;
      }
    }
    if (Object.keys(restamp).length > 0) plan.restamps.push({ pageId: unit.pageId, was: restamp });
    if (leadChange === "story") plan.rewrites.push({ pageId: unit.pageId, source: lead, lineIds: [...leadChanged, ...fresh] });
    else {
      if (leadChange === "meaning") {
        plan.questions.push({ pageId: unit.pageId, lang: lead, lineIds: leadChanged, before: leadBefore.trim(), after: leadAfter.trim(), was: leadWas });
      }
      if (fresh.length > 0) plan.rewrites.push({ pageId: unit.pageId, source: lead, lineIds: fresh });
    }
    // The lead changed for real on this page: the other languages follow it, whatever they did.
    if (leadChange === "story") continue;

    // Another language, edited by the parent (a hand fix): only when the lead did not move.
    for (const lang of others) {
      let change: LineChange = "same";
      const changed: string[] = [];
      let langBefore = "";
      let langAfter = "";
      const langWas: Record<string, string> = {};
      for (const line of unit.lines) {
        const old = was.get(line.id);
        if (!old || !line.made?.[lang]?.hand || isWaiting(line, lead) || isWaiting(old, lead)) continue;
        if (!sameLine(old.text[lead], line.text[lead])) continue;
        const then = plainLine(old.text[lang]);
        const now = plainLine(line.text[lang]);
        if (sameLine(then, now)) continue;
        const one = classifyLineChange(renamed(then, lang), now, namesFor(lang));
        if (one === "minor" || one === "same") continue;
        change = worse(change, one);
        changed.push(line.id);
        langWas[line.id] = then;
        langBefore += `${then}\n`;
        langAfter += `${now}\n`;
      }
      if (change === "story") plan.rewrites.push({ pageId: unit.pageId, source: lang, lineIds: changed });
      else if (change === "meaning") plan.questions.push({ pageId: unit.pageId, lang, lineIds: changed, before: langBefore.trim(), after: langAfter.trim(), was: langWas });
    }
  }
  return plan;
}

/** Whether a plan asks for anything. */
export function hasFollowUp(plan: FollowPlan): boolean {
  return plan.restamps.length > 0 || plan.questions.length > 0 || plan.rewrites.length > 0;
}

/**
 * The lines of a restamp, kept up to date: each other language that was made
 * from what the lead said before (`was`) is now made from what it says now.
 * A language that was already out of date stays out of date.
 */
export function restampLines(lines: readonly StoryLine[], was: Record<string, string>, lead: BookLanguageId): StoryLine[] {
  return lines.map((line) => {
    const then = was[line.id];
    if (then === undefined || !line.made) return line;
    let changed = false;
    const made = Object.fromEntries(
      Object.entries(line.made).map(([lang, mark]) => {
        if (lang === lead || !mark || !sameLine(mark.from, then)) return [lang, mark];
        changed = true;
        return [lang, { ...mark, from: line.text[lead] ?? "" }];
      }),
    ) as StoryLine["made"];
    return changed ? { ...line, made } : line;
  });
}

/** The rewrite a question's answer leads to, or null for no. */
export function answerQuestion(question: FollowQuestion, changesWhatHappens: boolean): FollowRewrite | null {
  return changesWhatHappens ? { pageId: question.pageId, source: question.lang, lineIds: question.lineIds } : null;
}
