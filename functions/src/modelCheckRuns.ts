/**
 * Durable model check runs: the live checks before a model change, run by the
 * server instead of the admin's browser tab.
 *
 * The tab only starts a run and watches it (`modelCheckRuns/{uid}_{target}`,
 * admin-readable). Each check is one Cloud Task, so the run carries on when the
 * tab closes, a laptop sleeps or the network drops:
 *
 *   start  → the draft, its planned checks and the published version it was
 *            based on are written; one task per check is queued
 *            (text: three at a time, image: one at a time).
 *   task   → runs one check, writes its result into the run (and the 30-day
 *            result store); the task that finishes last decides the outcome.
 *   finish → all passed and "save when passed" was asked: the draft is
 *            published — unless the published setup changed since the run
 *            started, in which case nothing is overwritten ("conflict").
 *
 * One run per admin per screen: starting a new one supersedes the old one, and
 * its stray tasks see a different `runId` and do nothing. A reopened tab finds
 * the run by its fixed id, shows its progress, and can restore its draft.
 */
import { createHash, randomUUID } from "node:crypto";
import { FieldPath, getFirestore } from "firebase-admin/firestore";
import { getFunctions } from "firebase-admin/functions";
import { logger } from "firebase-functions/v2";
import { onTaskDispatched } from "./runtimeTriggers";
import { ALL_SECRETS } from "./secrets";
import { ensureAdmin } from "./storage";
import {
  getGenerationTuningConfig,
  getModelConfig,
  getModelCostTable,
  saveGenerationTuningConfig,
  saveModelSetup,
} from "./appConfig";
import { activeModelsNotLive } from "./providers";
import { assertModelChangesPass, planModelChecks, runModelCheck } from "./modelProbes";
import {
  modelConfigSchema,
  normalizeModelConfig,
  type ModelConfig,
} from "../../books-frontend/src/core/config/modelConfig";
import {
  generationTuningConfigSchema,
  normalizeGenerationTuningConfig,
  type GenerationTuningConfig,
} from "../../books-frontend/src/core/config/generationTuning";
import {
  decideRunOutcome,
  receiptKey,
  receiptUsable,
  runActive,
  type ModelCheckRun,
  type ModelCheckRunCheck,
  type ModelCheckTarget,
} from "../../books-frontend/src/core/ai/modelProbe";

export const MODEL_CHECK_TEXT_QUEUE = "runModelCheckText";
export const MODEL_CHECK_IMAGE_QUEUE = "runModelCheckImage";
const RUNS = "modelCheckRuns";

interface CheckTask {
  uid: string;
  target: ModelCheckTarget;
  runId: string;
  key: string;
}

function runDoc(uid: string, target: ModelCheckTarget) {
  ensureAdmin();
  return getFirestore().collection(RUNS).doc(`${uid}_${target}`);
}

function hash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);
}

/** What a run's publish would overwrite. Compared at the end so a concurrent save is never clobbered. */
async function publishedVersion(target: ModelCheckTarget): Promise<string> {
  if (target === "generation-tuning") return hash(await getGenerationTuningConfig());
  const [config, costs] = await Promise.all([getModelConfig(), getModelCostTable()]);
  return hash({ config, costs });
}

function parseDraft(run: Pick<ModelCheckRun, "draft">): { config?: ModelConfig; tuning?: GenerationTuningConfig } {
  return {
    config: run.draft.config ? normalizeModelConfig(modelConfigSchema.parse(run.draft.config)) : undefined,
    tuning: run.draft.tuning
      ? normalizeGenerationTuningConfig(generationTuningConfigSchema.parse(run.draft.tuning))
      : undefined,
  };
}

async function enqueue(tasks: { task: CheckTask; kind: ModelCheckRunCheck["kind"] }[]): Promise<void> {
  const failed: CheckTask[] = [];
  await Promise.all(
    tasks.map(({ task, kind }) =>
      getFunctions()
        .taskQueue(kind === "image" ? MODEL_CHECK_IMAGE_QUEUE : MODEL_CHECK_TEXT_QUEUE)
        .enqueue(task)
        .catch((err: unknown) => {
          logger.warn("[modelCheck] could not queue a check; running it here instead", { key: task.key, err: String(err) });
          failed.push(task);
        }),
    ),
  );
  // No task queue (the local emulator, or a queue outage): run in this process,
  // one after another. Best-effort — a stalled check can be resumed.
  if (failed.length) {
    void (async () => {
      for (const task of failed) await processCheckTask(task).catch((err) => logger.error("[modelCheck] inline check failed", { err: String(err) }));
    })();
  }
}

/**
 * Start (or replace) this admin's run for a screen. Checks that already passed
 * in the last 30 days are not run again. With nothing left to check and
 * `publish`, the draft is published right away.
 */
export async function startCheckRun(input: {
  uid: string;
  target: ModelCheckTarget;
  config?: ModelConfig;
  tuning?: GenerationTuningConfig;
  costs?: unknown;
  publish: boolean;
  force?: boolean;
}): Promise<ModelCheckRun> {
  if (input.publish && input.target === "all-models") throw new Error("A full model test does not publish anything.");
  if (input.publish && input.target === "model-setup") {
    if (!input.costs) throw new Error("Saving a model setup needs its cost table.");
    const notLive = input.config ? await activeModelsNotLive(input.config) : null;
    if (notLive) throw new Error(notLive);
  }

  const report = await planModelChecks({
    config: input.config,
    tuning: input.tuning,
    scope: input.target === "all-models" ? "all" : "changed",
    force: input.force,
  });
  const checks: Record<string, ModelCheckRunCheck> = {};
  for (const probe of report.probes) {
    for (const c of probe.checks) {
      if (!input.force && receiptUsable(c.receipt)) continue;
      checks[receiptKey(probe.signature, c.name)] = { signature: probe.signature, name: c.name, kind: probe.kind, state: "queued" };
    }
  }

  const now = Date.now();
  const run: ModelCheckRun & { baseVersion: string } = {
    runId: randomUUID(),
    uid: input.uid,
    target: input.target,
    status: "running",
    publish: input.publish,
    draft: {
      ...(input.config ? { config: input.config } : {}),
      ...(input.tuning ? { tuning: input.tuning } : {}),
      ...(input.costs ? { costs: input.costs } : {}),
    },
    probes: report.probes,
    checks,
    createdAt: now,
    updatedAt: now,
    baseVersion: await publishedVersion(input.target),
  };
  const ref = runDoc(input.uid, input.target);
  // Firestore rejects `undefined`; the JSON round trip drops optional fields.
  await ref.set(JSON.parse(JSON.stringify(run)) as Record<string, unknown>);

  const keys = Object.keys(checks);
  if (!keys.length) {
    await finishRun(input.uid, input.target, run.runId);
  } else {
    await enqueue(keys.map((key) => ({ task: { uid: input.uid, target: input.target, runId: run.runId, key }, kind: checks[key]!.kind })));
  }
  const snap = await ref.get();
  return snap.data() as ModelCheckRun;
}

/** Stop starting checks. Ones already running finish and are recorded; nothing is published. */
export async function stopCheckRun(uid: string, target: ModelCheckTarget): Promise<void> {
  const ref = runDoc(uid, target);
  await getFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const run = snap.data() as ModelCheckRun | undefined;
    if (!run || run.status !== "running") return;
    tx.update(ref, { status: "stopped", finishedAt: Date.now(), updatedAt: Date.now() });
  });
}

/**
 * Queue again every check without a result: after a stop, or when a worker died
 * and left a check "running" (see `MODEL_CHECK_STALL_MS`).
 */
export async function resumeCheckRun(uid: string, target: ModelCheckTarget): Promise<void> {
  const ref = runDoc(uid, target);
  const tasks: { task: CheckTask; kind: ModelCheckRunCheck["kind"] }[] = [];
  await getFirestore().runTransaction(async (tx) => {
    tasks.length = 0; // a retried transaction starts over
    const snap = await tx.get(ref);
    const run = snap.data() as ModelCheckRun | undefined;
    if (!run || (run.status !== "running" && run.status !== "stopped")) return;
    const now = Date.now();
    const args: unknown[] = ["status", "running", "updatedAt", now, "finishedAt", null];
    for (const [key, c] of Object.entries(run.checks)) {
      if (c.state === "done") continue;
      args.push(new FieldPath("checks", key, "state"), "queued");
      tasks.push({ task: { uid, target, runId: run.runId, key }, kind: c.kind });
    }
    const [first, second, ...rest] = args;
    tx.update(ref, first as string, second, ...rest);
  });
  if (tasks.length) await enqueue(tasks);
  else await finishRunFor(uid, target);
}

/** Settle a run that has nothing left to do (e.g. resumed after every check finished). */
async function finishRunFor(uid: string, target: ModelCheckTarget): Promise<void> {
  const snap = await runDoc(uid, target).get();
  const run = snap.data() as ModelCheckRun | undefined;
  if (run) await finishRun(uid, target, run.runId);
}

/** Forget this admin's finished run for a screen (the dashboard's "Dismiss"). */
export async function dismissCheckRun(uid: string, target: ModelCheckTarget): Promise<void> {
  const ref = runDoc(uid, target);
  const snap = await ref.get();
  const run = snap.data() as ModelCheckRun | undefined;
  if (run && runActive(run)) throw new Error("This check run is still going. Stop it first.");
  await ref.delete();
}

/** One check of one run (a task, or inline without a queue). */
async function processCheckTask(task: CheckTask): Promise<void> {
  const ref = runDoc(task.uid, task.target);
  const db = getFirestore();
  // Claim the check: only the current run, only a check not yet done.
  const claimed = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const run = snap.data() as ModelCheckRun | undefined;
    const check = run?.checks[task.key];
    if (!run || run.runId !== task.runId || run.status !== "running" || !check || check.state === "done") return null;
    tx.update(ref, new FieldPath("checks", task.key, "state"), "running", new FieldPath("checks", task.key, "startedAt"), Date.now(), "updatedAt", Date.now());
    return { run, check };
  });
  if (!claimed) {
    await finishRun(task.uid, task.target, task.runId);
    return;
  }

  const draft = parseDraft(claimed.run);
  let result;
  try {
    result = await runModelCheck({ ...draft, uid: task.uid, signature: claimed.check.signature, check: claimed.check.name });
  } catch (err) {
    result = { name: claimed.check.name, status: "fail" as const, durationMs: 0, detail: err instanceof Error ? err.message : String(err), at: Date.now() };
  }

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const run = snap.data() as ModelCheckRun | undefined;
    if (!run || run.runId !== task.runId) return; // superseded: the result is still in the 30-day store
    tx.update(
      ref,
      new FieldPath("checks", task.key, "state"),
      "done",
      new FieldPath("checks", task.key, "result"),
      JSON.parse(JSON.stringify(result)),
      "updatedAt",
      Date.now(),
    );
  });
  await finishRun(task.uid, task.target, task.runId);
}

/** Decide the run's outcome once every check is done; publish when asked and safe. Idempotent. */
async function finishRun(uid: string, target: ModelCheckTarget, runId: string): Promise<void> {
  const ref = runDoc(uid, target);
  const outcome = await getFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const run = snap.data() as (ModelCheckRun & { baseVersion: string }) | undefined;
    if (!run || run.runId !== runId) return null;
    const outcome = decideRunOutcome(run);
    const now = Date.now();
    if (outcome.kind === "wait") return null;
    if (outcome.kind === "failed") {
      const n = outcome.failed;
      tx.update(ref, { status: "failed", finishedAt: now, updatedAt: now, message: `${n} check${n === 1 ? "" : "s"} failed.` });
      return null;
    }
    if (outcome.kind === "passed") {
      tx.update(ref, { status: "passed", finishedAt: now, updatedAt: now });
      return null;
    }
    // Claimed inside the transaction: exactly one finisher publishes.
    tx.update(ref, { status: "publishing", updatedAt: now });
    return run;
  });
  if (!outcome) return;

  const done = (status: ModelCheckRun["status"], message?: string) =>
    ref.update({ status, finishedAt: Date.now(), updatedAt: Date.now(), ...(message ? { message } : { message: null }) });
  try {
    if ((await publishedVersion(target)) !== outcome.baseVersion) {
      await done("conflict", "The published setup changed while the checks ran (someone else saved). Nothing was overwritten: review the current setup and save again.");
      return;
    }
    const draft = parseDraft(outcome);
    if (target === "model-setup") {
      const notLive = draft.config ? await activeModelsNotLive(draft.config) : "The run has no model setup to publish.";
      if (notLive) throw new Error(notLive);
      await assertModelChangesPass({ config: draft.config });
      await saveModelSetup({ config: outcome.draft.config, costs: outcome.draft.costs });
    } else if (target === "generation-tuning") {
      await assertModelChangesPass({ tuning: draft.tuning });
      await saveGenerationTuningConfig(outcome.draft.tuning);
    }
    logger.info(`[modelCheck] ${uid} ${target} published after checks`);
    await done("published");
  } catch (err) {
    await done("publish-failed", err instanceof Error ? err.message : String(err));
  }
}

const taskOptions = {
  secrets: ALL_SECRETS,
  memory: "1GiB" as const,
  // One provider call (an image call is capped at 280 s) plus bookkeeping.
  timeoutSeconds: 540,
  retryConfig: { maxAttempts: 2, minBackoffSeconds: 20, maxBackoffSeconds: 120 },
};

/** Text checks: three at a time. */
export const runModelCheckText = onTaskDispatched<CheckTask>(
  { ...taskOptions, concurrency: 3, rateLimits: { maxConcurrentDispatches: 3, maxDispatchesPerSecond: 3 } },
  async (req) => {
    if (req.data?.uid && req.data.runId && req.data.key) await processCheckTask(req.data);
  },
);

/** Image checks: one at a time (slow, costly, and rate-limited by the providers). */
export const runModelCheckImage = onTaskDispatched<CheckTask>(
  { ...taskOptions, concurrency: 1, rateLimits: { maxConcurrentDispatches: 1, maxDispatchesPerSecond: 1 } },
  async (req) => {
    if (req.data?.uid && req.data.runId && req.data.key) await processCheckTask(req.data);
  },
);
