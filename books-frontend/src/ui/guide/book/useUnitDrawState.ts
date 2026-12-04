"use client";

/**
 * What the book shows for one picture while the book is being drawn: waiting in
 * line, waiting for someone's reference sheet, being drawn, landing, failed, or
 * nothing to say. Built from the job's own task documents (`unitProgress`), so
 * a page that is only queued no longer looks as busy as one being drawn.
 */
import { useMemo } from "react";
import type { UnitDrawPhase } from "../../../core/jobs/unitProgress";
import { estimateJobRange, formatDurationRange } from "../../../core/config/latencyStats";
import { JOB_TASK_CONCURRENCY } from "../../../core/jobs/types";
import { authoringOf } from "../../../core/guide/projectState";
import { spreadsById } from "../../../core/book/units";
import { unitNeedsArtwork } from "../../../core/book/pageCompletion";
import type { Project } from "../../../core/types";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useJobsStore } from "../../../state/jobsStore";
import { useProjectsStore } from "../../../state/projectsStore";

export type UnitDrawState =
  | { kind: "idle" }
  | { kind: Exclude<UnitDrawPhase, "waiting">; startedAt?: number }
  | { kind: "waiting"; names: string[] }
  | { kind: "failed" };

/** True while Draw the book is running (sheets or pages). */
export function useBookDrawing(): boolean {
  return useProjectsStore((s) => {
    const phase = s.current()?.authoringState?.drawBook?.phase;
    return phase === "cast" || phase === "pages";
  });
}

/**
 * The draw state of one unit. `hasArt` is whether it already shows a picture:
 * a page of a running book without one, whose task the studio has not heard of
 * yet, is shown as queued rather than as nothing.
 */
export function useUnitDrawState(unitId: string, hasArt: boolean): UnitDrawState {
  const progress = useJobsStore((s) => s.unitProgress[unitId]);
  const failed = useJobsStore((s) => Boolean(s.failedUnits[unitId]));
  const drawingBook = useBookDrawing();
  // Only a page the running book will draw is waiting for one: not a page kept
  // without a picture, and not one added after the book started (once its tasks are known).
  const needsArt = useProjectsStore((s) => {
    const project = s.current();
    if (!project || !drawingBook) return false;
    const unit = spreadsById(project).get(unitId);
    return Boolean(unit && unitNeedsArtwork(unit));
  });
  const bookJobId = useProjectsStore((s) => s.current()?.authoringState?.drawBook?.jobId);
  const bookKnown = useJobsStore(
    (s) => Boolean(bookJobId) && Object.values(s.unitProgress).some((entry) => entry.jobId === bookJobId),
  );
  const awaitsBook = drawingBook && needsArt && !bookKnown;
  // A page of a running book that failed is retried by the server: it waits, the reader is not asked.
  const retrying = drawingBook && needsArt && failed;
  // Joined into one string so the selector returns a stable value between renders.
  const waitingKey = useProjectsStore((s) => {
    if (progress?.phase !== "waiting") return "";
    const anchors = s.current()?.anchors ?? [];
    return progress.waitingFor
      .map((id) => anchors.find((anchor) => anchor.id === id)?.name?.trim())
      .filter((name): name is string => Boolean(name))
      .join("\u0000");
  });
  const waitingNames = useMemo(() => (waitingKey ? waitingKey.split("\u0000") : []), [waitingKey]);
  return useMemo<UnitDrawState>(() => {
    if (progress) {
      if (progress.phase === "waiting") return { kind: "waiting", names: waitingNames };
      return { kind: progress.phase, ...(progress.startedAt ? { startedAt: progress.startedAt } : {}) };
    }
    // A page Draw the book is still responsible for stays queued: the server retries
    // it, and the reader is not asked to (as `UnitStatus` has always said).
    if ((awaitsBook || retrying) && !hasArt) return { kind: "queued" };
    if (failed) return { kind: "failed" };
    return { kind: "idle" };
  }, [progress, waitingNames, failed, awaitsBook, retrying, hasArt]);
}

/** Whether a unit is currently owned by a running generation (any phase but idle/failed). */
export function isDrawing(state: UnitDrawState): boolean {
  return state.kind !== "idle" && state.kind !== "failed";
}

/**
 * How long the rest of Draw the book should still take, e.g. "~2–4 min", or
 * null when there is nothing left or nothing to time it by.
 */
export function useBookRemaining(project: Project): string | null {
  const jobId = authoringOf(project).drawBook?.jobId;
  const job = useJobsStore((s) => s.active.find((j) => j.id === jobId));
  const stats = useAppConfigStore((s) => s.latencyStats);
  if (!job) return null;
  const left = job.total - job.completed - job.failed;
  if (left <= 0) return null;
  const range = estimateJobRange(stats, "pageIllustration", job.tier, left, JOB_TASK_CONCURRENCY);
  return formatDurationRange(range).replace(/^~/, "");
}
