/**
 * The fair-price check: was a finished job charged clearly more than what its
 * renders really cost, at list prices? Pure, so the worker that refunds, the
 * admin card that previews other settings and the invariant script all run the
 * same arithmetic.
 *
 * For one finished job (or one charged render outside a job):
 *
 *   charged    = Σ (Sparks charged − print-prep share)       per delivered unit
 *   cost       = Σ provider cost of every attempt at that unit (repairs and
 *                failed attempts included)
 *   fair       = Σ cost × markup ÷ Spark value × the unit's plan/campaign multiplier
 *   allowed    = fair × (1 + tolerance)
 *   refund     = floor(refund share × max(0, charged − allowed))
 *   overcharge = charged ÷ fair − 1
 *
 * The tolerance is the statistical buffer. A quote is the mean of what renders
 * cost, retries included, so a job that happened to need no retries is "over"
 * by exactly that overhead, and whole-Spark rounding moves a small price by up
 * to half a Spark. Only the part above the buffer is excess. There is no cliff:
 * one Spark above the line returns one Spark.
 *
 * Only cost-derived prices are checked: a flat price the admin set is a price,
 * not an estimate. A unit whose cost is unknown (an unpriced model, nothing
 * measured) is left out, because an undercounted cost would refund too much.
 */
import type { OverchargeRefundConfig } from "../config/sparks";

/** The fields of one action run the check reads (`actionRuns/{runId}`). */
export interface FairPriceRun {
  runId: string;
  action: string;
  targetId?: string;
  outcome: "ok" | "failed" | "aborted";
  costUsd: { total: number; unpriced?: boolean };
  sparks: {
    charged: number;
    paid?: number;
    free?: number;
    unfunded?: number;
    paidUsd?: number;
    printPrep?: number;
    multiplier?: number;
  };
}

/** One delivered, charged unit of work: every attempt at one page, cover or portrait. */
export interface FairPriceUnit {
  key: string;
  action: string;
  /** Sparks charged, print-prep share included. */
  charged: number;
  /** The print-prep share inside `charged`: it pays a later upscale, not this render. */
  printPrep: number;
  /** Provider cost of every attempt at this unit, USD. */
  costUsd: number;
  /** Plan × campaign multiplier the unit was charged under (1 = list price). */
  multiplier: number;
  /** A model had no price, so `costUsd` is a lower bound. */
  incomplete: boolean;
  /** How the charge was paid: paid Sparks, free Sparks (unfunded counted as free) and their revenue. */
  paid: number;
  free: number;
  paidUsd: number;
}

/**
 * Units from a job's runs. Attempts are grouped by what they were for (the
 * target, else the run itself); only groups with a delivered, charged run
 * count. `isChecked` keeps cost-derived actions only.
 */
export function unitsFromRuns(runs: readonly FairPriceRun[], isChecked: (action: string) => boolean): FairPriceUnit[] {
  const groups = new Map<string, FairPriceRun[]>();
  for (const run of runs) {
    if (!isChecked(run.action)) continue;
    const key = `${run.action}|${run.targetId ?? run.runId}`;
    const list = groups.get(key) ?? [];
    list.push(run);
    groups.set(key, list);
  }
  const units: FairPriceUnit[] = [];
  for (const [key, list] of groups) {
    const charged = list.filter((r) => r.outcome === "ok" && num(r.sparks.charged) > 0);
    if (charged.length === 0) continue;
    const sum = (pick: (r: FairPriceRun) => number, from: readonly FairPriceRun[]) =>
      from.reduce((total, r) => total + pick(r), 0);
    const chargedSparks = sum((r) => num(r.sparks.charged), charged);
    // A unit charged twice (rare) is held to the multiplier of its larger charge.
    const main = charged.reduce((a, b) => (num(b.sparks.charged) > num(a.sparks.charged) ? b : a));
    units.push({
      key,
      action: main.action,
      charged: chargedSparks,
      printPrep: sum((r) => num(r.sparks.printPrep), charged),
      costUsd: sum((r) => num(r.costUsd.total), list),
      multiplier: positive(main.sparks.multiplier) ?? 1,
      incomplete: list.some((r) => r.costUsd.unpriced === true),
      paid: sum((r) => num(r.sparks.paid), charged),
      free: sum((r) => num(r.sparks.free) + num(r.sparks.unfunded), charged),
      paidUsd: sum((r) => num(r.sparks.paidUsd), charged),
    });
  }
  return units;
}

export interface FairPriceInput {
  units: readonly FairPriceUnit[];
  sparkValueUsd: number;
  markupMultiplier: number;
  rule: OverchargeRefundConfig;
}

/** Why a check returned nothing (still recorded, so the admin sees it ran). */
export type FairPriceSkip = "disabled" | "nothingCharged" | "costUnknown";

export interface FairPriceActionLine {
  units: number;
  charged: number;
  fair: number;
}

export interface FairPriceResult {
  /** Units checked. */
  units: number;
  /** Charged units left out because their cost is unknown. */
  excluded: number;
  /** Sparks charged for the checked units, print-prep shares left out. */
  charged: number;
  /** What the checked units cost at list price, in Sparks (2 decimals). */
  fair: number;
  /** `fair × (1 + tolerance)`, 2 decimals. */
  allowed: number;
  /** `(charged ÷ fair − 1) × 100`, 1 decimal; null when nothing was checked. */
  overchargePct: number | null;
  /** Whole Sparks to return. */
  refund: number;
  /** How the checked units were paid for, so a refund goes back the same way. */
  mix: { paid: number; free: number; paidUsd: number };
  byAction: Record<string, FairPriceActionLine>;
  skipped?: FairPriceSkip;
}

/** The refund for a charged/fair pair under a rule (the admin's "what if"). */
export function refundFor(charged: number, fair: number, rule: Pick<OverchargeRefundConfig, "tolerancePct" | "refundSharePct">): number {
  if (!(charged > 0) || !(fair >= 0)) return 0;
  const allowed = fair * (1 + Math.max(0, rule.tolerancePct) / 100);
  const share = Math.min(1, Math.max(0, rule.refundSharePct / 100));
  // The epsilon keeps 2.9999999 from flooring to 2 when the excess is a whole number.
  return Math.min(charged, Math.max(0, Math.floor(share * (charged - allowed) + 1e-9)));
}

/** The whole check for one job. */
export function fairPriceCheck(input: FairPriceInput): FairPriceResult {
  const { rule } = input;
  const perSpark = input.sparkValueUsd > 0 && input.markupMultiplier > 0 ? input.markupMultiplier / input.sparkValueUsd : 0;
  let charged = 0;
  let fair = 0;
  let units = 0;
  let excluded = 0;
  const mix = { paid: 0, free: 0, paidUsd: 0 };
  const byAction: Record<string, FairPriceActionLine> = {};
  for (const unit of input.units) {
    const own = Math.max(0, unit.charged - Math.max(0, unit.printPrep));
    if (own <= 0) continue;
    if (unit.incomplete || !(unit.costUsd > 0) || perSpark <= 0) {
      excluded += 1;
      continue;
    }
    const unitFair = unit.costUsd * perSpark * (unit.multiplier > 0 ? unit.multiplier : 1);
    units += 1;
    charged += own;
    fair += unitFair;
    mix.paid += unit.paid;
    mix.free += unit.free;
    mix.paidUsd += unit.paidUsd;
    const line = byAction[unit.action] ?? { units: 0, charged: 0, fair: 0 };
    line.units += 1;
    line.charged += own;
    line.fair += unitFair;
    byAction[unit.action] = line;
  }
  for (const line of Object.values(byAction)) line.fair = round(line.fair, 2);
  mix.paidUsd = round(mix.paidUsd, 4);
  const allowed = fair * (1 + Math.max(0, rule.tolerancePct) / 100);
  const base: FairPriceResult = {
    units,
    excluded,
    charged,
    fair: round(fair, 2),
    allowed: round(allowed, 2),
    overchargePct: fair > 0 ? round((charged / fair - 1) * 100, 1) : null,
    refund: 0,
    mix,
    byAction,
  };
  if (units === 0) return { ...base, skipped: excluded > 0 ? "costUnknown" : "nothingCharged" };
  if (!rule.enabled) return { ...base, skipped: "disabled" };
  return { ...base, refund: refundFor(charged, fair, rule) };
}

/**
 * Return a refund the way the charge was paid: paid Sparks keep their revenue
 * per Spark, the rest goes back as free Sparks. Rounds toward free, so a refund
 * never books more revenue back than the spend recognized.
 */
export function splitRefund(
  refund: number,
  mix: { paid: number; free: number; paidUsd: number },
): { paid: number; free: number; paidUsd: number } {
  const amount = Math.max(0, Math.floor(refund));
  const total = Math.max(0, mix.paid) + Math.max(0, mix.free);
  if (amount === 0) return { paid: 0, free: 0, paidUsd: 0 };
  if (total <= 0 || mix.paid <= 0) return { paid: 0, free: amount, paidUsd: 0 };
  // Never more paid Sparks than the spend took (a refund is at most the charge).
  const paid = Math.min(amount, Math.floor(mix.paid), Math.floor((amount * mix.paid) / total));
  const paidUsd = paid > 0 ? round((paid * Math.max(0, mix.paidUsd)) / mix.paid, 4) : 0;
  return { paid, free: amount - paid, paidUsd };
}

/** The median of a list (0 when empty). */
export function medianOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The q-th quantile (0–1) of a list, nearest rank (0 when empty). */
export function quantileOf(values: readonly number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[rank]!;
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function positive(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined;
}

function round(v: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

// ---- Admin summary --------------------------------------------------------------

/** One stored check as the admin route returns it (`priceChecks/{id}`). */
export interface PriceCheckRow {
  id: string;
  at: number;
  scope: "job" | "run";
  jobKind?: string;
  projectId?: string;
  units: number;
  excluded: number;
  charged: number;
  fair: number;
  overchargePct: number | null;
  refund: number;
  refunded: boolean;
  byAction: Record<string, FairPriceActionLine>;
  skipped?: FairPriceSkip;
}

export interface PriceCheckActionSummary {
  action: string;
  checks: number;
  /** Median and 90th percentile of `(charged ÷ fair − 1) × 100` per check. */
  p50: number;
  p90: number;
}

export interface PriceCheckSummary {
  checks: number;
  /** Checks that compared something (cost known, something charged). */
  compared: number;
  refunds: number;
  refundedSparks: number;
  chargedSparks: number;
  fairSparks: number;
  /** Median and 90th percentile overcharge per job, %. */
  p50: number;
  p90: number;
  byAction: PriceCheckActionSummary[];
  /** What these checks would have returned under `rule` (the draft's "what if"). */
  whatIf: { refunds: number; sparks: number };
}

/** Roll recent checks up for the admin card, with a what-if under another rule. */
export function summarizePriceChecks(
  rows: readonly PriceCheckRow[],
  rule: Pick<OverchargeRefundConfig, "enabled" | "tolerancePct" | "refundSharePct">,
): PriceCheckSummary {
  const compared = rows.filter((r) => r.fair > 0 && r.charged > 0 && r.skipped !== "costUnknown" && r.skipped !== "nothingCharged");
  const pcts = compared.map((r) => (r.charged / r.fair - 1) * 100);
  const perAction = new Map<string, number[]>();
  for (const r of compared) {
    for (const [action, line] of Object.entries(r.byAction ?? {})) {
      if (!(line.fair > 0)) continue;
      const list = perAction.get(action) ?? [];
      list.push((line.charged / line.fair - 1) * 100);
      perAction.set(action, list);
    }
  }
  let whatIfRefunds = 0;
  let whatIfSparks = 0;
  if (rule.enabled) {
    for (const r of compared) {
      const n = refundFor(r.charged, r.fair, rule);
      if (n > 0) {
        whatIfRefunds += 1;
        whatIfSparks += n;
      }
    }
  }
  const paid = rows.filter((r) => r.refunded && r.refund > 0);
  return {
    checks: rows.length,
    compared: compared.length,
    refunds: paid.length,
    refundedSparks: paid.reduce((sum, r) => sum + r.refund, 0),
    chargedSparks: compared.reduce((sum, r) => sum + r.charged, 0),
    fairSparks: round(compared.reduce((sum, r) => sum + r.fair, 0), 2),
    p50: round(quantileOf(pcts, 0.5), 1),
    p90: round(quantileOf(pcts, 0.9), 1),
    byAction: [...perAction.entries()]
      .map(([action, list]) => ({
        action,
        checks: list.length,
        p50: round(quantileOf(list, 0.5), 1),
        p90: round(quantileOf(list, 0.9), 1),
      }))
      .sort((a, b) => b.checks - a.checks),
    whatIf: { refunds: whatIfRefunds, sparks: whatIfSparks },
  };
}
