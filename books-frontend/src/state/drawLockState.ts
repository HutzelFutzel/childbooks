/**
 * The draw lock (`core/book/drawLock`) against the live studio: what is being
 * drawn right now, a hook for controls to disable themselves with the reason,
 * and the guard the book's writing doors run every change through.
 */
import { useMemo } from "react";
import {
  drawLockFor,
  drawLockMessage,
  drawLockViolations,
  type DrawingNow,
  type DrawLockAction,
  type DrawLockReason,
} from "../core/book/drawLock";
import type { Project } from "../core/types";
import { useAppConfigStore } from "./appConfigStore";
import { useJobsStore } from "./jobsStore";
import { usePortraitStartStore } from "./portraitAutoStart";
import { useProjectsStore } from "./projectsStore";

function bookRunningOf(project: Project | null | undefined): boolean {
  const phase = project?.authoringState?.drawBook?.phase;
  return phase === "cast" || phase === "pages";
}

/** Whether the running book's tasks have reached the studio (see `DrawingNow.bookUnitsKnown`). */
function bookUnitsKnownOf(project: Project | null | undefined, progress: ReturnType<typeof useJobsStore.getState>["unitProgress"]): boolean {
  const jobId = project?.authoringState?.drawBook?.jobId;
  return Boolean(jobId) && Object.values(progress).some((entry) => entry.jobId === jobId);
}

/** What is being drawn now, read once (for actions outside React). */
export function drawingNow(project: Project | null | undefined = useProjectsStore.getState().current()): DrawingNow {
  const jobs = useJobsStore.getState();
  const started = Object.keys(usePortraitStartStore.getState().started);
  return {
    units: started.length > 0 ? new Set([...jobs.activeUnitIds, ...started]) : jobs.activeUnitIds,
    bookRunning: bookRunningOf(project),
    bookUnitsKnown: bookUnitsKnownOf(project, jobs.unitProgress),
  };
}

/** What is being drawn now, live. */
export function useDrawingNow(): DrawingNow {
  const active = useJobsStore((s) => s.activeUnitIds);
  const progress = useJobsStore((s) => s.unitProgress);
  const started = usePortraitStartStore((s) => s.started);
  const project = useProjectsStore((s) => s.current());
  const bookRunning = bookRunningOf(project);
  const bookUnitsKnown = bookUnitsKnownOf(project, progress);
  return useMemo(() => {
    const ids = Object.keys(started);
    return { units: ids.length > 0 ? new Set([...active, ...ids]) : active, bookRunning, bookUnitsKnown };
  }, [active, started, bookRunning, bookUnitsKnown]);
}

/** Why `action` is not possible right now, or null. For disabling a control with its reason. */
export function useDrawLock(action: DrawLockAction | null): DrawLockReason | null {
  const project = useProjectsStore((s) => s.current());
  const drawing = useDrawingNow();
  const key = action ? JSON.stringify(action) : "";
  return useMemo(
    () => (project && action ? drawLockFor(project, action, drawing) : null),
    // `key` stands for `action`, which callers build inline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, drawing, key],
  );
}

// --- Saying it ------------------------------------------------------------------

type Say = (reason: DrawLockReason) => string;

/**
 * The studio registers its translated wording here (`DrawLockVoice`), so a
 * refusal raised outside React still speaks the reader's language. Plain
 * English until it has.
 */
let say: Say = drawLockMessage;

export function setDrawLockVoice(voice: Say | null): void {
  say = voice ?? drawLockMessage;
}

export function drawLockText(reason: DrawLockReason): string {
  return say(reason);
}

type Refused = (reasons: DrawLockReason[]) => void;
let onRefused: Refused | null = null;

/** Where a refused change is told (the studio shows a toast). */
export function setDrawLockRefusalHandler(handler: Refused | null): void {
  onRefused = handler;
}

// --- Guarding a write -------------------------------------------------------------

/**
 * Wrap a book mutator so a change the draw lock forbids is not made: the book
 * stays as it was, and the reasons go to `refused` (or the studio's handler).
 */
export function guardedMutator(
  mutate: (project: Project) => Project,
  refused: Refused | null = onRefused,
): (project: Project) => Project {
  return (project) => {
    const next = mutate(project);
    if (next === project) return next;
    const reasons = drawLockViolations(project, next, drawingNow(project), useAppConfigStore.getState().layouts);
    if (reasons.length === 0) return next;
    refused?.(reasons);
    return project;
  };
}
