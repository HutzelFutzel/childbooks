/**
 * The runs behind the admin's "Story pipeline" view: story runs (and other
 * text actions, for their measured prices) of a window, slimmed to what the
 * view needs. Admin only; the arithmetic is in core/analytics/storyPipeline.ts.
 */
import { getFirestore } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
import type { ActionRunDoc } from "./actionRun";
import type { PipelineRunRow } from "../../books-frontend/src/core/analytics/storyPipeline";
import { isImageAction } from "../../books-frontend/src/core/ai/actions";

/** Most runs one report reads: enough for months of stories, bounded for the admin's browser. */
export const PIPELINE_MAX_RUNS = 5000;

function row(run: ActionRunDoc): PipelineRunRow {
  return {
    runId: run.runId,
    at: run.at,
    uid: run.uid,
    ...(run.projectId ? { projectId: run.projectId } : {}),
    action: run.action,
    kind: run.kind,
    outcome: run.outcome,
    durationMs: run.durationMs,
    costUsd: {
      total: run.costUsd?.total ?? 0,
      billable: run.costUsd?.billable ?? 0,
      unbilled: run.costUsd?.unbilled ?? 0,
      byStep: run.costUsd?.byStep ?? {},
    },
    sparksCharged: run.sparks?.charged ?? 0,
    ...(run.models?.text ? { textModel: run.models.text } : {}),
    ...(run.story ? { story: run.story } : {}),
  };
}

/**
 * Text runs between `fromMs` and `toMs`, newest first. With one action it uses
 * the action+time index; until that index is built (or for every text action)
 * it scans the window by time and keeps the text runs.
 */
export async function listPipelineRuns(q: { fromMs: number; toMs: number; action?: string }): Promise<PipelineRunRow[]> {
  ensureAdmin();
  const runs = getFirestore().collection("actionRuns");
  if (q.action) {
    try {
      const snap = await runs
        .where("action", "==", q.action)
        .where("at", ">=", q.fromMs)
        .where("at", "<=", q.toMs)
        .orderBy("at", "desc")
        .limit(PIPELINE_MAX_RUNS)
        .get();
      return snap.docs.map((d) => row(d.data() as ActionRunDoc));
    } catch (err) {
      console.warn("[storyPipeline] indexed query failed, scanning the window instead", err);
    }
  }
  const snap = await runs
    .where("at", ">=", q.fromMs)
    .where("at", "<=", q.toMs)
    .orderBy("at", "desc")
    .limit(PIPELINE_MAX_RUNS * 2)
    .get();
  return snap.docs
    .map((d) => d.data() as ActionRunDoc)
    .filter((r) => !isImageAction(r.action) && (!q.action || r.action === q.action))
    .slice(0, PIPELINE_MAX_RUNS)
    .map(row);
}
