/**
 * The other languages of a book follow what the parent changes
 * (docs/MULTI_LANGUAGE.md, "Who wins"), whoever made the change: the page
 * editor, the story editor, or the chat.
 *
 * Every write made on this device is planned (`core/book/languageScope.ts`):
 * a typo in the lead keeps the others up to date at once; everything else
 * waits until the parent pauses, then the lite model is asked about edits
 * that may only reword, and the pages whose story changed are rewritten in
 * every other language, from the language that was edited, in parallel.
 * The result is one Undo step, and the parent is told what changed.
 *
 * Undo, restores and this file's own writes are `quietWrites`: nothing
 * follows from them. A copy synced from another device is not a write here.
 */
import { overflowingPages } from "../core/book/pageOverflow";
import { create } from "zustand";
import { hasFollowUp, planLanguageFollow, type FollowPlan } from "../core/book/languageScope";
import { describeFollowUp, mergeFollowPlans, runFollowUp } from "../core/book/languageFollowUp";
import { waitingLinesOf, withLinesRestamped } from "../core/book/languageEdits";
import { STORY_SETTLE_MS } from "../core/guide/storyChange";
import type { Project } from "../core/types";
import type { BookLanguageId } from "../core/config/bookLanguages";
import { isMultiLanguage, languageName, leadLanguageOf, otherLanguagesOf } from "../core/book/bookLanguages";
import { plainLine } from "../core/book/storyLines";
import { getCursor } from "../core/versioning";
import { bookScopeRemote, bookTranslateRemote } from "../platform/aiClient";
import { notify } from "../ui/lib/notify";
import { useBookHistory } from "./bookHistory";
import { useEditStage } from "./editStage";
import { editEventFor } from "../core/guide/edit/events";
import { observeLocalWrites, quietWrites, useProjectsStore } from "./projectsStore";

interface FollowState {
  /**
   * Per book, the lines whose other languages are being written now, keyed by
   * `followLineKey`, with the language the change was made in (that one is not
   * being written). Only the lines that changed: the rest of the page stays as it is.
   */
  updating: Record<string, Record<string, BookLanguageId>>;
}

/** The key of a line in `updating`. */
export function followLineKey(pageId: string | null, lineId: string): string {
  return `${pageId ?? ""}:${lineId}`;
}

/** What the editor shows as "updating" on the languages that follow (step 4 reads it). */
export const useLanguageFollow = create<FollowState>(() => ({ updating: {} }));

const pending = new Map<string, FollowPlan>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const running = new Set<string>();

function schedule(projectId: string, delay = STORY_SETTLE_MS): void {
  clearTimeout(timers.get(projectId));
  timers.set(
    projectId,
    setTimeout(() => void flush(projectId), delay),
  );
}

function setUpdating(projectId: string, lines: Record<string, BookLanguageId>): void {
  useLanguageFollow.setState((state) => {
    const updating = { ...state.updating };
    if (Object.keys(lines).length > 0) updating[projectId] = lines;
    else delete updating[projectId];
    return { updating };
  });
}

/** The lines a plan writes again, with the language each change was made in. */
function linesOf(plan: FollowPlan): Record<string, BookLanguageId> {
  const out: Record<string, BookLanguageId> = {};
  for (const rewrite of plan.rewrites) for (const id of rewrite.lineIds) out[followLineKey(rewrite.pageId, id)] = rewrite.source;
  for (const question of plan.questions) for (const id of question.lineIds) out[followLineKey(question.pageId, id)] = question.lang;
  return out;
}

async function flush(projectId: string): Promise<void> {
  timers.delete(projectId);
  // One follow-up at a time per book; what was planned meanwhile runs after it.
  if (running.has(projectId)) return schedule(projectId);
  const plan = pending.get(projectId);
  pending.delete(projectId);
  const store = useProjectsStore.getState();
  const project = store.current();
  if (!plan || !project || project.id !== projectId) return;
  if (plan.questions.length === 0 && plan.rewrites.length === 0) return;
  running.add(projectId);
  setUpdating(projectId, linesOf(plan));
  try {
    const { apply, report } = await runFollowUp(project, plan, {
      ask: (book, question) => bookScopeRemote(book, question.lang, question.before, question.after).catch(() => null),
      translate: (book, options) => bookTranslateRemote(book, options),
    });
    const before = useProjectsStore.getState().current();
    if (!before || before.id !== projectId) return;
    // The other languages write in on their pages, as a change the reader caused (docs/MOTION.md: words · pageWords).
    useEditStage.getState().capture();
    await quietWrites(() => useProjectsStore.getState().patchCurrent(apply));
    const after = useProjectsStore.getState().current();
    const edit = after && after !== before
      ? editEventFor({ id: `${Date.now()}:languages`, motion: { kind: "words", part: after.design ? "pageWords" : "story" }, source: { skill: "reviseStory" }, before, after, label: "Other languages updated" })
      : null;
    useEditStage.getState().play(edit ? [edit] : []);
    if (!after || after === before) {
      const said = describeFollowUp(project, { ...report, updated: [] });
      if (said) notify.info(said);
      return;
    }
    const entry = useBookHistory.getState().recordPlan({ projectId, source: "editor", label: "Other languages updated", before, after });
    const followed = describeFollowUp(after, report);
    if (!followed) return;
    // A rewrite that made a page too full is named with it; the Story tab lists the fixes.
    const touched = new Set(report.updated.flatMap((one) => one.pageIds).filter((id): id is string => Boolean(id)));
    const full = (overflowingPages(after) ?? []).filter((page) => touched.size === 0 || touched.has(page.pageId)).map((page) => page.number);
    const said = full.length > 0 ? `${followed} ${full.length === 1 ? `Page ${full[0]} is` : `Pages ${full.join(", ")} are`} too full now: the Story tab has the fixes.` : followed;
    // Said in the chat, where the parent sees what the book did; the toast holds the Undo.
    void import("./chatStudio").then(({ useChatStudio }) =>
      useChatStudio.getState().say([{ key: "languagesFollowed", priority: "result", text: said }], { unprompted: true, marks: ["languagesFollowed"] }),
    );
    if (entry) {
      notify.undoable(said, () => {
        void quietWrites(() => useBookHistory.getState().undoEntry(projectId, entry.id));
      });
    } else notify.info(said);
  } catch (err) {
    notify.error(err, "The other languages couldn't be updated.");
  } finally {
    running.delete(projectId);
    setUpdating(projectId, {});
  }
}

/**
 * Write the lines still waiting for their lead (a new line started in another
 * language whose follow-up failed or was cut short): "Try again" on the line.
 */
export function writeWaitingLines(projectId: string): boolean {
  const project = useProjectsStore.getState().current();
  if (!project || project.id !== projectId) return false;
  const byUnit = new Map<string, FollowPlan["rewrites"][number]>();
  for (const one of waitingLinesOf(project)) {
    const key = `${one.pageId ?? ""}|${one.lang}`;
    const known = byUnit.get(key);
    byUnit.set(key, known ? { ...known, lineIds: [...known.lineIds, one.lineId] } : { pageId: one.pageId, source: one.lang, lineIds: [one.lineId] });
  }
  if (byUnit.size === 0) return false;
  const plan: FollowPlan = { restamps: [], questions: [], rewrites: [...byUnit.values()] };
  const known = pending.get(projectId);
  pending.set(projectId, known ? mergeFollowPlans(known, plan) : plan);
  schedule(projectId, 0);
  return true;
}

/** The book's other languages that have no words yet on a line of its pages. */
function missingOnPages(project: Project): BookLanguageId[] {
  const doc = project.screenplay ? getCursor(project.screenplay).content : null;
  const lines = (doc?.spreads ?? []).flatMap((spread) => spread.lines ?? []);
  const lead = leadLanguageOf(project.config);
  return otherLanguagesOf(project.config).filter((lang) => lines.some((line) => plainLine(line.text[lead]) && !plainLine(line.text[lang])));
}

const pagesLined = (project: Project) =>
  Boolean(project.screenplay && getCursor(project.screenplay).content.spreads.some((spread) => spread.lines && spread.lines.length > 0));

/**
 * The pages just arrived (the plan ran, written from the lead's story): the
 * other languages come along from the story where it said the same, and
 * whatever the plan cut differently, or the story never had, is written now.
 */
function writeMissingOnNewPages(before: Project, after: Project): void {
  if (!isMultiLanguage(after.config) || pagesLined(before) || !pagesLined(after)) return;
  const langs = missingOnPages(after);
  if (langs.length === 0) return;
  void import("./bookLanguageActions").then(async ({ useBookLanguages }) => {
    for (const lang of langs) {
      const live = useProjectsStore.getState().current();
      if (live?.id !== after.id) return;
      const wrote = await useBookLanguages.getState().writeLanguage(lang);
      if (!wrote.ok) {
        const name = languageName(lang);
        notify.info(
          wrote.notWritten
            ? `The ${name} pages aren't written yet. Try again with "Write it again" in the ${name} menu on the Story tab.`
            : `The ${name} pages aren't written yet: ${wrote.message} Use "Write it again" in the Story tab.`,
        );
      }
    }
  });
}

function onWrite(before: Project, after: Project, meta: { quiet: boolean }): void {
  if (before.id !== after.id) return;
  writeMissingOnNewPages(before, after);
  if (meta.quiet) return;
  const plan = planLanguageFollow(before, after);
  if (!hasFollowUp(plan)) return;
  // A typo in the lead: the other languages stay up to date, at once and quietly.
  if (plan.restamps.length > 0) {
    const restamps = plan.restamps;
    queueMicrotask(() => {
      const live = useProjectsStore.getState().current();
      if (live?.id === after.id) void quietWrites(() => useProjectsStore.getState().patchCurrent((book) => withLinesRestamped(book, restamps)));
    });
  }
  if (plan.questions.length === 0 && plan.rewrites.length === 0) return;
  const known = pending.get(after.id);
  pending.set(after.id, known ? mergeFollowPlans(known, { ...plan, restamps: [] }) : { ...plan, restamps: [] });
  schedule(after.id);
}

observeLocalWrites(onWrite);
