/**
 * Tracks the current project's generation jobs.
 *
 * Generation runs server-side (the Cloud Tasks fan-out), so a batch can finish
 * while the studio is closed. This store does two things whenever a project is
 * open:
 *   1. Surfaces live progress for in-flight jobs (the TopBar indicator), read
 *      from each job doc's aggregate `progress`.
 *   2. Reconciles completed results into the project's version trees, read from
 *      the per-task subcollection (via a project-scoped collection-group query),
 *      so work that finished while away appears the moment the studio reopens.
 *
 * Reconciliation is idempotent: a result is only applied if its blob isn't
 * already present, then the task receives a durable `appliedAt` receipt. That
 * receipt also prevents an old task from resurrecting a version after the user
 * deletes it or bounded history pruning removes it.
 */
import { isRemovedPage, withRemovedPicture } from "../core/book/pagePlan";
import { create } from "zustand";
import type { Unsubscribe } from "firebase/firestore";
import { normalizeImageTier, type ImageTier } from "../core/config/modelConfig";
import { applyAnchorRender, type AnchorRender } from "../core/pipeline/anchorRun";
import { applyIllustrationRender, type IllustrationRender } from "../core/pipeline/illustrationRun";
import type { TaskDoc } from "../core/jobs/types";
import { jobStalled, taskStalled, type LiveJob } from "../core/jobs/liveness";
import { sameUnitProgress, unitProgressOf, type UnitProgress } from "../core/jobs/unitProgress";
import type { Project, ScreenplayDoc, ScreenplaySpread } from "../core/types";
import { addVersion, allVersions, createVersionTree } from "../core/versioning";
import { authoringOf, withAuthoring } from "../core/guide/projectState";
import {
  createScreenplayJob,
  fetchJobTasks,
  markTaskApplied,
  subscribeProjectJobs,
  subscribeProjectTasks,
  type JobWithId,
} from "../platform/jobs";
import { applyIllustrationResult } from "./ai";
import { spreadsById } from "./bookUnits";
import {
  withPortrait,
  withPortraitAnchorReferences,
  withoutUsedPhotos,
} from "../core/guide/portrait";
import type { ImageRenderRecord, ModelSelection, PortraitInputs } from "../core/types";
import { useProjectsStore } from "./projectsStore";

/** A compact view of an in-flight job for the progress UI. */
export interface JobSummary {
  id: string;
  status: JobWithId["status"];
  total: number;
  completed: number;
  failed: number;
  /** When the client enqueued the job (drives the elapsed timer). */
  createdAt: number;
  /** Quality tier + image action, for the time-estimate lookup. */
  tier: ImageTier;
  action: "anchorImage" | "pageIllustration";
}

export interface ScreenplayJobSummary {
  id: string;
  status: JobWithId["status"];
  createdAt: number;
  error?: string;
}

interface JobsState {
  /** Jobs that are still pending or running for the open project. */
  active: JobSummary[];
  /**
   * Ids of units (spread/cover/anchor ids == task ids) currently being generated
   * by a non-terminal job. Lets the UI show a per-item "working" state driven by
   * real job state (survives refresh, no blocking await), and clears itself when
   * the job finishes and its result reconciles.
   */
  activeUnitIds: Set<string>;
  /**
   * Where each unit in `activeUnitIds` stands: waiting in line, waiting for a
   * reference sheet, being drawn, or landing in the book (`core/jobs/unitProgress`).
   */
  unitProgress: Record<string, UnitProgress>;
  /**
   * Units whose latest attempt failed, with the reason. Cleared for a unit as
   * soon as a newer attempt at it exists. Lets the book show "failed" on the
   * object itself and the well offer the retry.
   */
  failedUnits: Record<string, { error: string; at: number; kind: TaskDoc["kind"]; errorKind?: TaskDoc["errorKind"] }>;
  /** Jobs refused before any task ran (an expired price, too few Sparks). */
  refusedJobs: { id: string; kind: JobWithId["kind"]; error: string; at: number; unitIds: string[] }[];
  /** Every job of the open project by id, for flows that follow one job to its end. */
  jobStatus: Record<
    string,
    {
      status: JobWithId["status"];
      error?: string;
      notify?: boolean;
      /**
       * Still open, but the server has gone quiet past every bound it keeps
       * (see `core/jobs/liveness`): it is not going to deliver the rest. Flows
       * that follow a job treat this as the end, so nothing waits forever.
       */
      stalled?: boolean;
    }
  >;
  /** Latest durable screenplay attempt for the open project. */
  screenplayJob: ScreenplayJobSummary | null;
  /** Automatic recoveries spent on this project (see MAX_AUTO_SCREENPLAY_RETRIES). */
  screenplayAutoRetries: number;
  /** True after the initial project-jobs snapshot has arrived. */
  jobsLoaded: boolean;
  projectId: string | null;
  unsub: Unsubscribe | null;
  /** Begin tracking jobs for a project (idempotent for the same id). */
  watch: (projectId: string) => void;
  /** Enqueue the initial screenplay, or a fresh attempt after an error. */
  startScreenplay: (project: Project, retry?: boolean) => Promise<void>;
  /** Stop tracking and clear state. */
  stop: () => void;
}

// Results currently being written. Snapshots can arrive faster than a write
// persists, so this guards against applying the same task twice in flight.
const inFlight = new Set<string>();

/**
 * How many times the studio silently re-drafts a screenplay that failed.
 *
 * One is enough to ride out a transient provider fault, which is what most
 * failures are. Past that the problem is probably about this particular story,
 * and re-running it just spends the reader's Sparks on the same error — so the
 * explicit "Try again" in Cast and Pages takes over.
 */
const MAX_AUTO_SCREENPLAY_RETRIES = 1;

/** Waits before applying finished results again after a failed attempt (inside {@link APPLYING_MS} at first). */
const RECONCILE_RETRY_MS = [3_000, 10_000, 30_000, 60_000, 60_000, 120_000, 300_000];

/** How long a finished task still counts as drawing while its result is applied. */
const APPLYING_MS = 2 * 60_000;

/**
 * Done but not yet in the book: still drawing. Otherwise the unit reads as
 * neither drawing nor drawn until it is applied, and the guide offers to draw
 * it again. Bounded, so a result that never applies can't keep it drawing.
 */
function isApplying(task: TaskDoc, now: number): boolean {
  return task.status === "done" && Boolean(task.result) && !task.appliedAt && now - task.updatedAt < APPLYING_MS;
}

/**
 * Units a job is genuinely still drawing. A task the server has stopped
 * working on (see `core/jobs/liveness`) is not: it would otherwise read as
 * "drawing" until the end of time.
 */
function activeUnitsOf(
  tasks: readonly TaskDoc[],
  now: number,
  jobs: ReadonlyMap<string, LiveJob> = new Map(),
): Set<string> {
  const active = new Set<string>();
  for (const task of tasks) {
    if (task.kind === "screenplay" || task.status === "error") continue;
    if (task.status !== "done" && taskStalled(task, jobs.get(task.jobId), now, tasks)) continue;
    if (task.status !== "done" || isApplying(task, now)) active.add(task.id);
  }
  return active;
}

/** The reason shown for a unit whose task the server stopped working on. */
const STALLED_ERROR = "Drawing stopped responding. Nothing was charged for this picture.";

/**
 * Units whose latest attempt failed — including one that never will finish
 * because the server went quiet — so the book shows it and the reader can try
 * again, rather than watching it "draw".
 */
function failedUnitsOf(
  tasks: readonly TaskDoc[],
  now: number,
  jobs: ReadonlyMap<string, LiveJob>,
): JobsState["failedUnits"] {
  const latest = new Map<string, TaskDoc>();
  for (const t of tasks) {
    if (t.kind === "screenplay") continue;
    const seen = latest.get(t.id);
    if (!seen || t.updatedAt > seen.updatedAt) latest.set(t.id, t);
  }
  const failedUnits: JobsState["failedUnits"] = {};
  for (const t of latest.values()) {
    if (t.status === "error") {
      failedUnits[t.id] = {
        error: t.error ?? "This picture could not be drawn.",
        at: t.updatedAt,
        kind: t.kind,
        ...(t.errorKind ? { errorKind: t.errorKind } : {}),
      };
    } else if (t.status !== "done" && taskStalled(t, jobs.get(t.jobId), now, tasks)) {
      failedUnits[t.id] = { error: STALLED_ERROR, at: t.updatedAt, kind: t.kind, errorKind: "timeout" };
    }
  }
  return failedUnits;
}

/** The reason shown when the page-by-page draft stopped responding. */
const STALLED_SCREENPLAY_ERROR = "The page-by-page draft stopped responding. Nothing was charged; you can try again.";

/** The same set of ids, whatever the order. */
function sameIds(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

/**
 * Every job by id, each marked `stalled` when the server has gone quiet on it.
 * Returns `previous` itself when nothing changed, so a periodic re-read doesn't
 * re-render the studio.
 */
function jobStatusOf(
  jobs: readonly JobWithId[],
  tasks: readonly TaskDoc[],
  now: number,
  previous?: JobsState["jobStatus"],
): JobsState["jobStatus"] {
  const next: JobsState["jobStatus"] = {};
  for (const j of jobs) {
    next[j.id] = {
      status: j.status,
      ...(j.error ? { error: j.error } : {}),
      ...(j.kind === "book" ? { notify: j.notify !== false } : {}),
      ...(jobStalled(j, tasks, now) ? { stalled: true } : {}),
    };
  }
  if (!previous) return next;
  const ids = Object.keys(next);
  const unchanged =
    ids.length === Object.keys(previous).length &&
    ids.every((id) => {
      const a = previous[id];
      const b = next[id];
      return Boolean(a) && a.status === b.status && a.error === b.error && a.notify === b.notify && a.stalled === b.stalled;
    });
  return unchanged ? previous : next;
}

/** How often the open project re-reads the clock against what the server last said. */
const LIVENESS_TICK_MS = 30_000;

/** True if the spread's tree already contains a version backed by `blobId`. */
function hasBlob(project: Project, spreadId: string, blobId: string): boolean {
  const tree = project.illustrations?.[spreadId];
  return Boolean(tree && allVersions(tree).some((n) => n.content.blobId === blobId));
}

/** True if the anchor's tree already contains a version backed by `blobId`. */
function anchorHasBlob(project: Project, anchorId: string, blobId: string): boolean {
  const tree = project.anchors?.find((a) => a.id === anchorId)?.versions;
  return Boolean(tree && allVersions(tree).some((n) => n.content.blobId === blobId));
}

/**
 * Resolve the live project for `projectId`, guarding against the user switching
 * projects mid-reconcile. Returns null when it no longer matches.
 */
function liveProject(projectId: string): Project | null {
  const project = useProjectsStore.getState().current();
  return project && project.id === projectId ? project : null;
}

/**
 * Apply one completed task's blob into the project, idempotently and guarded
 * against concurrent in-flight writes. `apply` does the kind-specific folding.
 */
async function applyTask(
  task: TaskDoc,
  blobId: string,
  projectId: string,
  apply: (project: Project, spread: ScreenplaySpread) => Promise<void>,
  /**
   * What to do with a picture that finishes for a page the reader has since removed. Their Sparks
   * paid for it: it goes to the kept copy of the page, so putting the page back brings it too.
   */
  forRemovedPage?: (project: Project) => Project,
): Promise<boolean> {
  const key = `${task.jobId}:${task.id}`;
  if (inFlight.has(key)) return true;

  const project = liveProject(projectId);
  if (!project) return false; // project switched away — stop reconciling
  const spread = spreadsById(project).get(task.id);
  if (!spread && forRemovedPage && isRemovedPage(project, task.id)) {
    inFlight.add(key);
    try {
      await useProjectsStore.getState().patchCurrent((live) => (live.id === projectId ? forRemovedPage(live) : live));
      await markTaskApplied(task.jobId, task.id);
    } finally {
      inFlight.delete(key);
    }
    return true;
  }
  if (!spread || hasBlob(project, task.id, blobId)) {
    await markTaskApplied(task.jobId, task.id);
    return true;
  }

  inFlight.add(key);
  try {
    await apply(project, spread);
    await markTaskApplied(task.jobId, task.id);
  } finally {
    inFlight.delete(key);
  }
  return true;
}

/** Whether a legacy task's result is already represented in the live project. */
function taskResultIsPresent(task: TaskDoc, project: Project): boolean {
  if (task.kind === "screenplay") return Boolean(project.screenplay);
  if (task.kind === "anchors") {
    return anchorHasBlob(project, task.id, (task.result as AnchorRender).blobId);
  }
  const blobId = (task.result as IllustrationRender).blobId;
  return hasBlob(project, task.id, blobId);
}

/**
 * Fold any done-but-unapplied task results into the project. Each task doc is
 * self-describing (carries its `kind` + payload), so reconciliation works off
 * the task subcollection alone — no job doc needed. Each task is applied on
 * its own: one that fails (a write or a receipt that didn't go through) no
 * longer stops the rest, and is reported so the caller can try
 * again — otherwise a finished, paid picture sat unapplied until the server
 * happened to write something else, and the book offered to draw it again.
 */
async function reconcileTasks(tasks: TaskDoc[], projectId: string): Promise<void> {
  let firstError: unknown = null;
  for (const task of tasks) {
    try {
      if (!(await reconcileTask(task, projectId))) return;
    } catch (err) {
      firstError ??= err;
    }
  }
  if (firstError) throw firstError;
}

/** Apply one task's result. False when the project switched away and reconciling should stop. */
async function reconcileTask(task: TaskDoc, projectId: string): Promise<boolean> {
  if (task.status !== "done" || !task.result || task.appliedAt) return true;

  // Tasks created before reconciliation receipts existed are historical in
  // almost every case. Mark known/already-obsolete results as consumed rather
  // than resurrecting versions deleted or pruned before this release. A
  // legacy task newer than the project may have finished during deployment,
  // so it still gets one normal reconciliation pass.
  if (task.reconciliationVersion !== 1) {
    const project = liveProject(projectId);
    if (!project) return false;
    if (taskResultIsPresent(task, project) || task.updatedAt <= project.updatedAt) {
      await markTaskApplied(task.jobId, task.id);
      return true;
    }
  }

  if (task.kind === "screenplay") {
    const key = `${task.jobId}:${task.id}`;
    if (inFlight.has(key)) return true;

    const project = liveProject(projectId);
    if (!project) return false;
    // A rerun the Chat asked for replaces the plan it was requested
    // against, as a new version, while the pages are still unlocked.
    const requested = authoringOf(project).planRequestedFor;
    if (project.screenplay && requested === task.jobId && !authoringOf(project).lockedAt) {
      inFlight.add(key);
      try {
        await useProjectsStore.getState().patchCurrent((live) =>
          live.id !== project.id || !live.screenplay
            ? live
            : withAuthoring(
                {
                  ...live,
                  screenplay: addVersion(live.screenplay, task.result as ScreenplayDoc, { label: "Story changed" }),
                },
                { planRequestedFor: undefined },
              ),
        );
        await markTaskApplied(task.jobId, task.id);
      } finally {
        inFlight.delete(key);
      }
      return true;
    }
    // Initial screenplay attempts are idempotent: if two tabs managed to
    // finish, the first reconciled document wins instead of creating an
    // unexplained revision.
    if (project.screenplay) {
      await markTaskApplied(task.jobId, task.id);
      return true;
    }

    inFlight.add(key);
    try {
      const versions = createVersionTree(task.result as ScreenplayDoc, { label: "Initial" });
      await useProjectsStore.getState().setScreenplay(versions);
      await markTaskApplied(task.jobId, task.id);
    } finally {
      inFlight.delete(key);
    }
    return true;
  }

  if (task.kind === "anchors") {
    const render = task.result as AnchorRender;
    const key = `${task.jobId}:${task.id}`;
    if (inFlight.has(key)) return true;

    const project = liveProject(projectId);
    if (!project) return false;
    const anchor = project.anchors?.find((a) => a.id === task.id);
    if (!anchor || anchorHasBlob(project, task.id, render.blobId)) {
      await markTaskApplied(task.jobId, task.id);
      return true;
    }

    inFlight.add(key);
    try {
      const versions = applyAnchorRender(anchor.versions, render);
      const usedPhotoCreatedAt = render.consumedLikenessCreatedAt;
      await useProjectsStore.getState().patchCurrent((current) => ({
        ...current,
        config:
          usedPhotoCreatedAt !== undefined && current.config.storyBrief?.cast
            ? {
                ...current.config,
                storyBrief: {
                  ...current.config.storyBrief,
                  cast: current.config.storyBrief.cast.map((member) =>
                    member.likenessPhoto?.createdAt === usedPhotoCreatedAt
                      ? { ...member, likenessPhoto: undefined }
                      : member,
                  ),
                },
              }
            : current.config,
        anchors: current.anchors?.map((candidate) =>
          candidate.id === task.id
            ? {
                ...candidate,
                versions,
                ...(usedPhotoCreatedAt !== undefined &&
                candidate.likenessPhoto?.createdAt === usedPhotoCreatedAt
                  ? { likenessPhoto: undefined }
                  : {}),
              }
            : candidate,
        ),
      }));
      await markTaskApplied(task.jobId, task.id);
    } finally {
      inFlight.delete(key);
    }
    return true;
  }

  if (task.kind === "portrait") {
    const key = `${task.jobId}:${task.id}`;
    if (inFlight.has(key) || !task.inputs) return true;
    const project = liveProject(projectId);
    if (!project) return false;
    const result = task.result as {
      blobId: string;
      mimeType: string;
      imageTier?: ImageTier;
      imageModel?: ModelSelection;
      render?: ImageRenderRecord;
    };
    const image = {
      blobId: result.blobId,
      mimeType: result.mimeType,
      inputs: task.inputs as PortraitInputs,
      createdAt: task.updatedAt,
      ...(result.imageTier ? { imageTier: result.imageTier } : {}),
      ...(result.imageModel ? { imageModel: result.imageModel } : {}),
      ...(result.render ? { render: result.render } : {}),
    };
    inFlight.add(key);
    try {
      // A portrait made for an older version of the person or the style is
      // dropped here rather than shown: `withPortrait` refuses it.
      if (withPortrait(project, image).committed) {
        await useProjectsStore.getState().patchCurrent((current) =>
          withoutUsedPhotos(withPortraitAnchorReferences(withPortrait(current, image).project), task.id, image.inputs),
        );
      } else if (!portraitAlreadyIn(project, image)) {
        // Refused because the person changed while it was drawn: say so, so a
        // portrait that never shows up is not a silent loss.
        sayPortraitOutpaced(project, image.inputs.subjectId, image.blobId);
      }
      await markTaskApplied(task.jobId, task.id);
    } finally {
      inFlight.delete(key);
    }
    return true;
  }

  if (task.kind === "refresh") {
    const render = task.result as IllustrationRender;
    const keep = await applyTask(task, render.blobId, projectId, async (project, spread) => {
      // The worker produced a full render (provenance + label + parent); fold
      // it into the live tree as the project owner (single writer).
      const tree = applyIllustrationRender(project.illustrations?.[spread.id], render);
      await useProjectsStore.getState().setIllustration(spread.id, tree);
    }, (live) => withRemovedPicture(live, task.id, (kept) => applyIllustrationRender(kept, render)));
    return keep;
  }

  // image
  const result = task.result as { blobId: string; mimeType: string };
  const prompt = task.request?.prompt ?? "";
  const referenceUses = task.referenceUses;
  const keep = await applyTask(task, result.blobId, projectId, async (project, spread) => {
    await applyIllustrationResult(project, spread, result, prompt, referenceUses);
  });
  return keep;
}

/**
 * Immediately fold a set of finished task docs into the project (same idempotent
 * path the snapshot subscription uses). Lets orchestration code that awaits a
 * job's completion continue synchronously with the reconciled state instead of
 * racing the store's own snapshot-driven reconcile.
 */
export async function reconcileTasksNow(tasks: TaskDoc[], projectId: string): Promise<void> {
  await reconcileTasks(tasks, projectId);
}

export const useJobsStore = create<JobsState>((set, get) => ({
  active: [],
  activeUnitIds: new Set<string>(),
  unitProgress: {},
  failedUnits: {},
  refusedJobs: [],
  jobStatus: {},
  screenplayJob: null,
  screenplayAutoRetries: 0,
  jobsLoaded: false,
  projectId: null,
  unsub: null,

  watch(projectId) {
    if (get().projectId === projectId && get().unsub) return;
    get().unsub?.();
    set({
      active: [],
      activeUnitIds: new Set<string>(),
      unitProgress: {},
      failedUnits: {},
      refusedJobs: [],
      jobStatus: {},
      screenplayJob: null,
      screenplayAutoRetries: 0,
      jobsLoaded: false,
      projectId,
      unsub: null,
    });

    // What the server last said. Silence produces no snapshots, so the clock is
    // re-read against these on a timer (below) as well as on every snapshot.
    let jobsSnap: JobWithId[] = [];
    let tasksSnap: TaskDoc[] = [];
    const liveJobs = () => new Map<string, LiveJob>(jobsSnap.map((j) => [j.id, j]));

    // Job docs drive the aggregate progress indicator.
    const unsubJobs = subscribeProjectJobs(projectId, (jobs) => {
      jobsSnap = jobs;
      const active = jobs
        .filter(
          (j) =>
            j.kind !== "screenplay" &&
            (j.status === "pending" || j.status === "running"),
        )
        .sort((a, b) => b.createdAt - a.createdAt)
        .map<JobSummary>((j) => ({
          id: j.id,
          status: j.status,
          total: j.progress.total,
          completed: j.progress.completed,
          failed: j.progress.failed,
          createdAt: j.createdAt,
          tier: normalizeImageTier(j.tier),
          action: j.kind === "anchors" ? "anchorImage" : "pageIllustration",
        }));
      const refusedJobs = jobs
        .filter((j) => j.status === "error" && !j.expanded && j.kind !== "screenplay")
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((j) => ({
          id: j.id,
          kind: j.kind,
          error: j.error ?? "Generation failed to start.",
          at: j.updatedAt,
          unitIds: ((j as { tasks?: { id: string }[] }).tasks ?? []).map((t) => t.id),
        }));
      // A portrait job turned down before it drew anything has no tasks, so no
      // frame shows a failure: without a word the drawing would just stop.
      for (const refused of refusedJobs) {
        if (refused.kind === "portrait") sayPortraitsRefused(projectId, refused);
      }
      const latestScreenplay = jobs
        .filter((j) => j.kind === "screenplay")
        .sort((a, b) => b.createdAt - a.createdAt)[0];
      const jobStatus = jobStatusOf(jobs, tasksSnap, Date.now());
      // A job the server stopped working on is over for the reader, so it
      // leaves the progress indicator.
      const live = active.filter((j) => !jobStatus[j.id]?.stalled);
      const screenplayStalled = Boolean(latestScreenplay && jobStatus[latestScreenplay.id]?.stalled);
      set((state) => ({
        active: live,
        refusedJobs,
        jobStatus,
        jobsLoaded: true,
        screenplayJob: latestScreenplay
          ? {
              id: latestScreenplay.id,
              status: screenplayStalled ? "error" : latestScreenplay.status,
              createdAt: latestScreenplay.createdAt,
              error: screenplayStalled
                ? STALLED_SCREENPLAY_ERROR
                : (latestScreenplay.error ??
                  (state.screenplayJob?.id === latestScreenplay.id ? state.screenplayJob.error : undefined)),
            }
          : state.screenplayJob?.id.startsWith("starting-")
            ? state.screenplayJob
            : null,
      }));
      if (
        latestScreenplay &&
        (latestScreenplay.status === "done" || latestScreenplay.status === "error")
      ) {
        // Do not depend solely on the collection-group listener: fetch this
        // terminal job directly so a missing index/dropped listener cannot
        // leave the screenplay spinner frozen after backend completion.
        void fetchJobTasks(latestScreenplay.id)
          .then((tasks) => {
            const failed = tasks.find(
              (task) => task.kind === "screenplay" && task.status === "error",
            );
            if (failed) {
              set((state) => ({
                screenplayJob:
                  state.screenplayJob?.id === latestScreenplay.id
                    ? { ...state.screenplayJob, status: "error", error: failed.error }
                    : state.screenplayJob,
              }));
            }
            if (tasks.some((task) => task.kind === "screenplay" && task.status === "done")) {
              return reconcileTasks(tasks, projectId);
            }
          })
          .catch((err) => {
            console.error("[jobs] screenplay reconciliation failed.", err);
          });
      }
    });

    // Apply finished results. A failed attempt is tried again on a timer: the
    // server has nothing more to say about a finished task, so waiting for the
    // next snapshot could leave a paid picture out of the book until a reload.
    let reconcileRetry: ReturnType<typeof setTimeout> | null = null;
    const reconcile = (attempt: number): void => {
      if (reconcileRetry) clearTimeout(reconcileRetry);
      reconcileRetry = null;
      void reconcileTasks(tasksSnap, projectId).catch((err) => {
        console.error("[jobs] task reconciliation failed.", err);
        if (get().projectId !== projectId || attempt >= RECONCILE_RETRY_MS.length) return;
        reconcileRetry = setTimeout(() => reconcile(attempt + 1), RECONCILE_RETRY_MS[attempt]);
      });
    };

    // Task docs drive per-unit "updating" state and result reconciliation. Live
    // generation paths also apply their own results; this covers tasks that
    // finished while the studio was closed (idempotent either way).
    let applyingTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubTasks = subscribeProjectTasks(projectId, (tasks) => {
      tasksSnap = tasks;
      const now = Date.now();
      const jobsById = liveJobs();
      const activeUnitIds = activeUnitsOf(tasks, now, jobsById);
      if (applyingTimer) clearTimeout(applyingTimer);
      applyingTimer = tasks.some((t) => isApplying(t, Date.now()))
        ? setTimeout(() => {
            if (get().projectId !== projectId) return;
            const ids = activeUnitsOf(tasks, Date.now(), liveJobs());
            set({ activeUnitIds: ids, unitProgress: unitProgressOf(tasks, ids) });
          }, APPLYING_MS + 1_000)
        : null;
      const failedUnits = failedUnitsOf(tasks, now, jobsById);
      const failedScreenplay = tasks
        .filter((t) => t.kind === "screenplay" && t.status === "error")
        .sort((a, b) => b.updatedAt - a.updatedAt)[0];
      const unitProgress = unitProgressOf(tasks, activeUnitIds);
      set((state) => ({
        activeUnitIds,
        unitProgress: sameUnitProgress(state.unitProgress, unitProgress) ? state.unitProgress : unitProgress,
        failedUnits,
        jobStatus: jobStatusOf(jobsSnap, tasks, now, state.jobStatus),
        screenplayJob:
          failedScreenplay && state.screenplayJob?.id === failedScreenplay.jobId
            ? { ...state.screenplayJob, status: "error", error: failedScreenplay.error }
            : state.screenplayJob,
      }));
      if (tasks.some((t) => t.status === "done" && !t.appliedAt)) reconcile(0);
    });

    // The clock moves even when the server says nothing, and a job that went
    // quiet produces no snapshots to notice it by. Re-derive what is still
    // "drawing", what failed and which jobs stalled; change nothing if nothing moved.
    const liveness = setInterval(() => {
      if (get().projectId !== projectId) return;
      const now = Date.now();
      const jobsById = liveJobs();
      const activeUnitIds = activeUnitsOf(tasksSnap, now, jobsById);
      const failedUnits = failedUnitsOf(tasksSnap, now, jobsById);
      const jobStatus = jobStatusOf(jobsSnap, tasksSnap, now, get().jobStatus);
      const state = get();
      const active = state.active.filter((j) => !jobStatus[j.id]?.stalled);
      const sp = state.screenplayJob;
      const screenplayStalled =
        Boolean(sp) && (sp?.status === "pending" || sp?.status === "running") && Boolean(jobStatus[sp!.id]?.stalled);
      const unitProgress = unitProgressOf(tasksSnap, activeUnitIds);
      const same =
        sameIds(state.activeUnitIds, activeUnitIds) &&
        sameUnitProgress(state.unitProgress, unitProgress) &&
        Object.keys(state.failedUnits).sort().join() === Object.keys(failedUnits).sort().join() &&
        state.jobStatus === jobStatus &&
        active.length === state.active.length &&
        !screenplayStalled;
      if (same) return;
      set({
        activeUnitIds,
        unitProgress: sameUnitProgress(state.unitProgress, unitProgress) ? state.unitProgress : unitProgress,
        failedUnits,
        jobStatus,
        active,
        ...(screenplayStalled && sp ? { screenplayJob: { ...sp, status: "error", error: STALLED_SCREENPLAY_ERROR } } : {}),
      });
    }, LIVENESS_TICK_MS);

    const unsub = () => {
      unsubJobs();
      unsubTasks();
      clearInterval(liveness);
      if (applyingTimer) clearTimeout(applyingTimer);
      if (reconcileRetry) clearTimeout(reconcileRetry);
    };
    set({ unsub });
  },

  async startScreenplay(project, retry = false) {
    const current = get().screenplayJob;
    if (current?.status === "pending" || current?.status === "running") return;

    // A failed screenplay used to be a dead end. Its id is deterministic
    // (`screenplay-{projectId}-{generatedAt}`) and stays occupied by an errored
    // document; `onGenerationJob` only fires on create, the reaper skips
    // terminal jobs, and this guard refused to start while any job existed. So
    // the book sat with no pages until the user happened to find "Try again".
    // Recover once by ourselves, then leave it to them.
    let auto = false;
    if (!retry && current) {
      if (current.status !== "error") return;
      if (get().screenplayAutoRetries >= MAX_AUTO_SCREENPLAY_RETRIES) return;
      auto = true;
      set((s) => ({ screenplayAutoRetries: s.screenplayAutoRetries + 1 }));
    }
    // Either kind of retry needs a FRESH id — the deterministic one is taken by
    // the attempt that failed, and writing it again is a no-op.
    const freshId = retry || auto;

    const optimisticId = `starting-${Date.now()}`;
    set({
      screenplayJob: {
        id: optimisticId,
        status: "pending",
        createdAt: Date.now(),
      },
    });
    try {
      const id = await createScreenplayJob(project, { retry: freshId });
      set((state) => ({
        screenplayJob:
          state.screenplayJob?.id === optimisticId
            ? { id, status: "pending", createdAt: Date.now() }
            : state.screenplayJob,
      }));
    } catch (err) {
      const message = (err as Error)?.message ?? "The page-by-page draft could not start.";
      set((state) => ({
        screenplayJob:
          state.screenplayJob?.id === optimisticId
            ? { id: optimisticId, status: "error", createdAt: Date.now(), error: message }
            : state.screenplayJob,
      }));
      throw err;
    }
  },

  stop() {
    get().unsub?.();
    set({
      active: [],
      activeUnitIds: new Set<string>(),
      unitProgress: {},
      failedUnits: {},
      refusedJobs: [],
      jobStatus: {},
      screenplayJob: null,
      screenplayAutoRetries: 0,
      jobsLoaded: false,
      projectId: null,
      unsub: null,
    });
  },
}));

/** Whether this exact render is already one of the person's portrait versions. */
function portraitAlreadyIn(project: Project, image: { blobId: string; inputs: PortraitInputs }): boolean {
  const tree = authoringOf(project).portraits?.[image.inputs.subjectId];
  return Boolean(tree && Object.values(tree.nodes).some((node) => node.content.blobId === image.blobId));
}

/** How recent a refusal must be to be told: an old one was dealt with already. */
const REFUSAL_NEWS_MS = 10 * 60_000;

function sayPortraitsRefused(projectId: string, refused: JobsState["refusedJobs"][number]): void {
  if (Date.now() - refused.at > REFUSAL_NEWS_MS) return;
  const project = liveProject(projectId);
  if (!project) return;
  const cast = project.config.storyBrief?.cast ?? [];
  // Someone drawn since (a retry that worked) needs no news of the old refusal.
  const portraits = authoringOf(project).portraits ?? {};
  const missing = refused.unitIds.flatMap((id) => {
    const name = cast.find((member) => member.id === id)?.name.trim();
    return name && !portraits[id] ? [name] : [];
  });
  if (missing.length === 0) return;
  // The server's reasons are English sentences; the chat says it in its own words.
  const key = /price|expired|cover/i.test(refused.error)
    ? "portraitsPriceChanged"
    : /spark/i.test(refused.error)
      ? "portraitsNeedSparks"
      : "portraitsNotStarted";
  const mark = `portraitsRefused:${refused.id}`;
  void import("./chatStudio").then(({ useChatStudio }) => {
    const chat = useChatStudio.getState();
    if (chat.said(mark)) return;
    chat.say([{ key, priority: "result", vars: { names: missing } }], { marks: [mark], unprompted: true });
  });
}

function sayPortraitOutpaced(project: Project, subjectId: string, blobId: string): void {
  const name = project.config.storyBrief?.cast?.find((member) => member.id === subjectId)?.name.trim();
  if (!name) return;
  const mark = `portraitOutpaced:${blobId}`;
  // Loaded late: the chat store depends on this one.
  void import("./chatStudio").then(({ useChatStudio }) => {
    const chat = useChatStudio.getState();
    if (chat.said(mark)) return;
    chat.say([{ key: "portraitOutpaced", priority: "result", vars: { names: name } }], { marks: [mark], unprompted: true });
  });
}
