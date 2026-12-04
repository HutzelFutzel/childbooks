/**
 * Where each picture of the book stands while a job draws it.
 *
 * The studio used to know only "a job is still working on this unit", so every
 * page without a picture looked equally busy, including those that were only
 * waiting in line or waiting for someone's reference sheet. This reads the
 * task documents the studio already subscribes to and says, per unit, which of
 * those it is, so the book can tell the reader honestly.
 *
 * Pure and offline: the caller decides which tasks are still live (see
 * `jobsStore.activeUnitsOf`), this only sorts them into phases.
 */
import type { TaskDoc } from "./types";

/**
 * - `queued`: ready to run, waiting for a free worker.
 * - `waiting`: waiting for reference sheets this job draws first (`waitingFor`).
 * - `drawing`: a worker is drawing it now.
 * - `landing`: drawn; the picture is being put into the book.
 */
export type UnitDrawPhase = "queued" | "waiting" | "drawing" | "landing";

export interface UnitProgress {
  phase: UnitDrawPhase;
  /** Ids of the units (reference sheets) this one still waits for. Empty unless `waiting`. */
  waitingFor: string[];
  /** When a worker first took it on (epoch ms), once it has. */
  startedAt?: number;
  jobId: string;
}

type ProgressTask = Pick<TaskDoc, "id" | "jobId" | "kind" | "status" | "dependsOn" | "updatedAt" | "firstClaimedAt">;

/**
 * The phase of every live unit. `live` holds the unit ids the caller still
 * counts as being worked on; a unit outside it gets no entry.
 */
export function unitProgressOf(
  tasks: readonly ProgressTask[],
  live: ReadonlySet<string>,
): Record<string, UnitProgress> {
  // The newest task per unit decides; an older attempt at the same unit is history.
  const latest = new Map<string, ProgressTask>();
  // Status of every task per job, to resolve `dependsOn` within its own job.
  const statusInJob = new Map<string, Map<string, TaskDoc["status"]>>();
  for (const task of tasks) {
    if (task.kind === "screenplay") continue;
    const seen = latest.get(task.id);
    if (!seen || task.updatedAt > seen.updatedAt) latest.set(task.id, task);
    let job = statusInJob.get(task.jobId);
    if (!job) statusInJob.set(task.jobId, (job = new Map()));
    job.set(task.id, task.status);
  }
  const out: Record<string, UnitProgress> = {};
  for (const task of latest.values()) {
    if (!live.has(task.id)) continue;
    const base = { jobId: task.jobId, ...(task.firstClaimedAt ? { startedAt: task.firstClaimedAt } : {}) };
    if (task.status === "done") {
      out[task.id] = { ...base, phase: "landing", waitingFor: [] };
      continue;
    }
    if (task.status === "running") {
      out[task.id] = { ...base, phase: "drawing", waitingFor: [] };
      continue;
    }
    const job = statusInJob.get(task.jobId);
    const waitingFor = (task.dependsOn ?? []).filter((dep) => job?.get(dep) !== "done");
    out[task.id] = { ...base, phase: waitingFor.length > 0 ? "waiting" : "queued", waitingFor };
  }
  return out;
}

/** The same progress, whatever object identity: lets the store keep the old object. */
export function sameUnitProgress(
  a: Readonly<Record<string, UnitProgress>>,
  b: Readonly<Record<string, UnitProgress>>,
): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => {
    const x = a[key];
    const y = b[key];
    return (
      Boolean(y) &&
      x.phase === y.phase &&
      x.jobId === y.jobId &&
      x.startedAt === y.startedAt &&
      x.waitingFor.join() === y.waitingFor.join()
    );
  });
}
