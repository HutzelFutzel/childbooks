/**
 * The fair-price guarantee, server side: after a job finishes (or a charged
 * render outside a job lands), hold what the reader was charged against what
 * the work really cost and give back the excess above the admin's tolerance.
 *
 * The arithmetic lives in `core/billing/fairPrice.ts`; this file reads the runs,
 * pays the refund, and records every check in `priceChecks/{id}` (refund or
 * not) so the admin can see how close prices are to cost and set the tolerance
 * from data.
 *
 * Everything here is idempotent on the job (or run) id: the refund's ledger
 * line, its finance event and the check record all use it as their key, so the
 * two finalize paths, the reaper and a retry can all call it safely.
 */
import { getFirestore, FieldValue, type DocumentReference } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
import { getSparksConfig } from "./appConfig";
import { hasLedgerEntry, refundSparks } from "./sparks";
import { raiseAlert } from "./alerts";
import { recordProjectRefund } from "./projects";
import { isImageAction } from "../../books-frontend/src/core/ai/actions";
import { overchargeRefundOf, type SparksConfig } from "../../books-frontend/src/core/config/sparks";
import {
  fairPriceCheck,
  medianOf,
  unitsFromRuns,
  type FairPriceResult,
  type FairPriceRun,
} from "../../books-frontend/src/core/billing/fairPrice";

function db() {
  ensureAdmin();
  return getFirestore();
}

/** One stored check (`priceChecks/{id}`): job or single run. */
export interface PriceCheckDoc extends FairPriceResult {
  id: string;
  at: number;
  uid: string;
  scope: "job" | "run";
  projectId?: string;
  jobId?: string;
  jobKind?: string;
  /** Whether the refund is in the reader's wallet (paid by this check or an earlier call). */
  refunded: boolean;
  rule: { enabled: boolean; tolerancePct: number; refundSharePct: number };
  markupMultiplier: number;
  sparkValueUsd: number;
}

/** Only cost-derived image prices are estimates; flat prices are prices. */
function checkedBy(config: SparksConfig): (action: string) => boolean {
  return (action) => isImageAction(action) && config.actions[action]?.mode === "derived";
}

/**
 * Check a finished generation job. Called from the job's finish hook for every
 * job kind and terminal state; returns quietly when the job was checked before.
 */
export async function checkJobPrice(uid: string, jobRef: DocumentReference): Promise<void> {
  try {
    const snap = await jobRef.get();
    if (!snap.exists) return;
    const job = snap.data() as Record<string, unknown>;
    if (job.priceCheck) return;
    const runs = await db().collection("actionRuns").where("jobId", "==", jobRef.id).get();
    const own = runs.docs.map((d) => d.data()).filter((r) => r.uid === uid) as FairPriceRun[];
    const project = (job.project ?? {}) as { id?: string; title?: string };
    const projectId =
      (typeof job.projectId === "string" && job.projectId) ||
      project.id ||
      (own.find((r) => typeof (r as { projectId?: unknown }).projectId === "string") as { projectId?: string } | undefined)
        ?.projectId;
    const check = await runCheck({
      uid,
      id: jobRef.id,
      scope: "job",
      runs: own,
      ...(projectId ? { projectId } : {}),
      jobId: jobRef.id,
      ...(typeof job.kind === "string" ? { jobKind: job.kind } : {}),
      ...(typeof project.title === "string" && project.title ? { title: project.title } : {}),
    });
    if (!check) return;
    await jobRef
      .update({
        priceCheck: {
          at: check.at,
          charged: check.charged,
          fair: check.fair,
          refund: check.refund,
          ...(check.overchargePct !== null ? { overchargePct: check.overchargePct } : {}),
          ...(check.skipped ? { skipped: check.skipped } : {}),
        },
      })
      .catch(() => undefined);
  } catch (err) {
    console.warn("[fairPrice] job check failed", { uid, jobId: jobRef.id, err: String(err) });
  }
}

/** Check one charged render that ran outside a job (the studio's direct paths). */
export async function checkRunPrice(run: FairPriceRun & { uid: string; projectId?: string; jobId?: string }): Promise<void> {
  if (run.jobId || run.outcome !== "ok" || !(run.sparks.charged > 0)) return;
  try {
    await runCheck({
      uid: run.uid,
      id: run.runId,
      scope: "run",
      runs: [run],
      ...(run.projectId ? { projectId: run.projectId } : {}),
    });
  } catch (err) {
    console.warn("[fairPrice] run check failed", { uid: run.uid, runId: run.runId, err: String(err) });
  }
}

async function runCheck(args: {
  uid: string;
  id: string;
  scope: "job" | "run";
  runs: FairPriceRun[];
  projectId?: string;
  jobId?: string;
  jobKind?: string;
  title?: string;
}): Promise<PriceCheckDoc | null> {
  const config = await getSparksConfig();
  if (!config.enabled) return null;
  const units = unitsFromRuns(args.runs, checkedBy(config));
  // A job that charged nothing cost-derived leaves no record: there is nothing to compare.
  if (units.length === 0) return null;
  const rule = overchargeRefundOf(config);
  const result = fairPriceCheck({
    units,
    sparkValueUsd: config.sparkValueUsd,
    markupMultiplier: config.markupMultiplier,
    rule,
  });
  let refunded = false;
  if (result.refund > 0) {
    const paid = await refundSparks({
      uid: args.uid,
      amount: result.refund,
      reason: "overcharge",
      ref: args.id,
      mix: result.mix,
      ...(args.projectId ? { projectId: args.projectId } : {}),
      ...(args.jobId ? { jobId: args.jobId } : {}),
      ...(args.title ? { title: args.title } : {}),
      detail: { chargedSparks: result.charged, fairSparks: result.fair },
    });
    // Not paid now but owed: an earlier call for the same job already paid it.
    refunded = paid.refunded || (await hasLedgerEntry(args.uid, `refund_overcharge_${args.id}`));
    if (paid.refunded) {
      await recordProjectRefund(args.uid, args.projectId, result.refund);
      await db()
        .doc(`users/${args.uid}`)
        .set({ lifetime: { sparksRefunded: FieldValue.increment(result.refund) } }, { merge: true })
        .catch(() => undefined);
      await raiseAlert({
        severity: "info",
        kind: "sparksOverchargeRefund",
        ref: args.id,
        message:
          `Returned ${result.refund} Sparks: charged ${result.charged}, fair ${result.fair}` +
          ` (${formatPct(result.overchargePct)} over, tolerance ${rule.tolerancePct}%).`,
        meta: {
          uid: args.uid,
          ...(args.projectId ? { projectId: args.projectId } : {}),
          ...(args.jobId ? { jobId: args.jobId } : {}),
          charged: result.charged,
          fair: result.fair,
          refund: result.refund,
          byAction: result.byAction,
        },
      });
    }
  }
  const doc: PriceCheckDoc = {
    ...result,
    id: args.id,
    at: Date.now(),
    uid: args.uid,
    scope: args.scope,
    ...(args.projectId ? { projectId: args.projectId } : {}),
    ...(args.jobId ? { jobId: args.jobId } : {}),
    ...(args.jobKind ? { jobKind: args.jobKind } : {}),
    refunded,
    rule,
    markupMultiplier: config.markupMultiplier,
    sparkValueUsd: config.sparkValueUsd,
  };
  await db().collection("priceChecks").doc(args.id).set(stripUndefined(doc));
  await watchDrift(doc, rule.tolerancePct).catch((err) =>
    console.warn("[fairPrice] drift check failed", { err: String(err) }),
  );
  return doc;
}

/** Checks the drift alert looks back over, and how many of an action it wants. */
const DRIFT_WINDOW = 80;
const DRIFT_SAMPLE = 20;
const DRIFT_MIN = 10;

/**
 * Raise `pricingDrift` when an action's typical job is charged above the
 * tolerance: one overcharged book is noise, the median of the last twenty is a
 * price that needs fixing. At most one alert per action per day.
 */
async function watchDrift(latest: PriceCheckDoc, tolerancePct: number): Promise<void> {
  if (latest.skipped && latest.skipped !== "disabled") return;
  const snap = await db().collection("priceChecks").orderBy("at", "desc").limit(DRIFT_WINDOW).get();
  const checks = snap.docs.map((d) => d.data() as PriceCheckDoc);
  for (const action of Object.keys(latest.byAction)) {
    const pcts: number[] = [];
    for (const c of checks) {
      const line = c.byAction?.[action];
      if (!line || !(line.fair > 0)) continue;
      pcts.push((line.charged / line.fair - 1) * 100);
      if (pcts.length >= DRIFT_SAMPLE) break;
    }
    if (pcts.length < DRIFT_MIN) continue;
    const median = medianOf(pcts);
    if (median <= tolerancePct) continue;
    const day = new Date().toISOString().slice(0, 10);
    await raiseAlert({
      severity: "warning",
      kind: "pricingDrift",
      ref: `${action}_${day}`,
      message:
        `"${action}" is charged ${formatPct(median)} above its real cost on a typical job ` +
        `(median of the last ${pcts.length}), over the ${tolerancePct}% tolerance. ` +
        "The fair-price guarantee is refunding the difference; check the cost window and the model's rate.",
      meta: { action, medianOverchargePct: Math.round(median * 10) / 10, checks: pcts.length },
    });
  }
}

function formatPct(pct: number | null): string {
  return pct === null ? "n/a" : `${Math.round(pct)}%`;
}

function stripUndefined<T extends object>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

// ---- Read side (admin) --------------------------------------------------------

/** Recent checks, newest first, for the admin's guarantee card. */
export async function listPriceChecks(opts: { days?: number; limit?: number } = {}): Promise<PriceCheckDoc[]> {
  const days = Math.min(Math.max(opts.days ?? 30, 1), 365);
  const limit = Math.min(Math.max(opts.limit ?? 300, 1), 1000);
  const snap = await db()
    .collection("priceChecks")
    .where("at", ">=", Date.now() - days * 86_400_000)
    .orderBy("at", "desc")
    .limit(limit)
    .get();
  return snap.docs.map((d) => d.data() as PriceCheckDoc);
}
