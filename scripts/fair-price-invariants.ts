/**
 * Invariants for the fair-price guarantee: when a finished job counts as
 * overcharged, how much goes back, and how a refund is split between paid and
 * free Sparks.
 *
 * Pure arithmetic, run against the SHIPPED modules — no Firestore, no network.
 * When one of these fails, a reader is either refunded money they were fairly
 * charged, or kept money they were not.
 */
import assert from "node:assert/strict";
import {
  fairPriceCheck,
  medianOf,
  quantileOf,
  refundFor,
  splitRefund,
  summarizePriceChecks,
  unitsFromRuns,
  type FairPriceRun,
  type FairPriceUnit,
  type PriceCheckRow,
} from "../books-frontend/src/core/billing/fairPrice";
import {
  ledgerBalanceGap,
  ledgerLabel,
  normalizeLedgerEntry,
  normalizeSparksConfig,
  OVERCHARGE_REFUND,
  overchargeRefundOf,
  type SparksLedgerEntry,
} from "../books-frontend/src/core/config/sparks";
import {
  ARRIVAL_REPLAY_MS,
  arrivalAnnouncement,
  combineArrivals,
  ledgerWindowStart,
  mergeArrival,
  newArrivalLines,
} from "../books-frontend/src/core/billing/sparkArrivals";

import {
  appendCostSample,
  createDefaultImageCostStats,
  pruneCostSamples,
  type ImageCostStats,
} from "../books-frontend/src/core/config/imageCostStats";
import {
  completeGenerationEstimateProfile,
  estimateProfileForAction,
} from "../books-frontend/src/core/config/generationEstimateProfile";
import { createDefaultGenerationTuningConfig, generationTuningFor } from "../books-frontend/src/core/config/generationTuning";
import { applyStatistic, estimateUnitCost } from "../books-frontend/src/core/billing/priceEstimation";
import { costGroupHealth, OUTLIER_FACTOR } from "../books-frontend/src/core/billing/priceBacktest";
import { DEFAULT_ESTIMATION_RULE } from "../books-frontend/src/core/config/priceEstimation";
import { createDefaultSparksConfig } from "../books-frontend/src/core/config/sparks";
import { plannedRenderSize, withSizeKey } from "../books-frontend/src/core/billing/plannedRenderSize";
import { keyCarriesPrintPrep, withPrintPrepKey } from "../books-frontend/src/core/billing/printPrepCharge";

let passed = 0;
function check(condition: unknown, message: string): void {
  assert.ok(condition, message);
  passed += 1;
}

const RULE = { enabled: true, tolerancePct: 25, refundSharePct: 100 };
const PEG = 0.02;
const MARKUP = 2.8;

function unit(partial: Partial<FairPriceUnit> & { charged: number; costUsd: number }): FairPriceUnit {
  return {
    key: partial.key ?? `u${Math.random()}`,
    action: partial.action ?? "pageIllustration",
    printPrep: 0,
    multiplier: 1,
    incomplete: false,
    paid: 0,
    free: partial.charged,
    paidUsd: 0,
    ...partial,
  };
}

function run(input: { units: FairPriceUnit[]; rule?: typeof RULE }) {
  return fairPriceCheck({ units: input.units, sparkValueUsd: PEG, markupMultiplier: MARKUP, rule: input.rule ?? RULE });
}

// ---- The book that started this: "Hush at the Fence" ----------------------------
{
  // 36 pages at 22 ✦ that cost $0.075 each, three more units at 20 ✦ that cost $0.10:
  // 852 ✦ charged for $3.00 of renders, at markup 2.8 and a $0.02 Spark.
  const units = [
    ...Array.from({ length: 36 }, (_, i) => unit({ key: `p${i}`, charged: 22, costUsd: 0.075 })),
    ...Array.from({ length: 3 }, (_, i) => unit({ key: `c${i}`, action: "coverIllustration", charged: 20, costUsd: 0.1 })),
  ];
  const r = run({ units });
  check(r.charged === 852, "book #18: 852 Sparks were charged");
  check(Math.abs(r.fair - 420) < 0.01, `book #18: its fair price is 420 Sparks (got ${r.fair})`);
  check(Math.abs(r.allowed - 525) < 0.01, `book #18: 25% tolerance allows 525 Sparks (got ${r.allowed})`);
  check(r.refund === 327, `book #18: 327 Sparks go back (got ${r.refund})`);
  check(r.overchargePct !== null && Math.abs(r.overchargePct - 102.9) < 0.1, "book #18: it was charged about 103% over");
  check(r.units === 39 && r.excluded === 0, "book #18: every unit was checked");
  check(r.byAction.pageIllustration?.units === 36 && r.byAction.coverIllustration?.units === 3, "the check is broken down by action");
}

// ---- No cliff, and only the excess --------------------------------------------
{
  // fair 100 ✦ exactly: cost $0.7142857… → use a cost that lands on 100 at 140 ✦/$.
  const fairCost = 100 / (MARKUP / PEG);
  const at = (charged: number, rule = RULE) => run({ units: [unit({ charged, costUsd: fairCost })], rule }).refund;
  check(at(125) === 0, "charged exactly at the tolerance line returns nothing");
  check(at(126) === 1, "one Spark over the line returns one Spark");
  check(at(124) === 0, "below the line returns nothing");
  check(at(100) === 0 && at(60) === 0, "a fair or cheap charge returns nothing (and is never charged extra)");
  let previous = 0;
  let monotone = true;
  for (let charged = 100; charged <= 400; charged += 1) {
    const n = at(charged);
    if (n < previous || n > charged) monotone = false;
    previous = n;
  }
  check(monotone, "the refund grows with the charge and never exceeds it");
  check(at(225, { ...RULE, refundSharePct: 50 }) === 50, "a 50% share returns half the excess");
  check(at(126, { ...RULE, refundSharePct: 50 }) === 0, "half of one Spark rounds down to nothing");
  check(at(110, { ...RULE, tolerancePct: 0 }) === 10, "with no tolerance every Spark over fair goes back");
  const off = run({ units: [unit({ charged: 300, costUsd: fairCost })], rule: { ...RULE, enabled: false } });
  check(off.refund === 0 && off.skipped === "disabled" && off.charged === 300, "switched off: nothing goes back, the numbers are still recorded");
}

// ---- What counts as charged and as fair -----------------------------------------
{
  const fairCost = 10 / (MARKUP / PEG); // fair 10 ✦ at list price
  // A plan at half price charged 5 for a 10 ✦ render: that is fair, not "half overcharged".
  const discounted = run({ units: [unit({ charged: 5, costUsd: fairCost, multiplier: 0.5 })] });
  check(discounted.refund === 0 && Math.abs(discounted.fair - 5) < 0.01, "a discounted charge is held to the discounted fair price");
  // The print-prep share pays a later upscale, not this render.
  const prep = run({ units: [unit({ charged: 14, printPrep: 2, costUsd: fairCost })] });
  check(prep.charged === 12, "the print-prep share is left out of what was charged");
  check(prep.refund === 0, "a page carrying its print-prep share is not counted as overcharged");
  // Unknown cost (an unpriced model) would refund too much: left out.
  const unknown = run({ units: [unit({ charged: 50, costUsd: 0.001, incomplete: true })] });
  check(unknown.refund === 0 && unknown.excluded === 1 && unknown.skipped === "costUnknown", "a unit whose cost is unknown is never refunded");
  const zero = run({ units: [unit({ charged: 50, costUsd: 0 })] });
  check(zero.refund === 0 && zero.skipped === "costUnknown", "a unit with no measured cost is never refunded");
  const mixed = run({ units: [unit({ charged: 50, costUsd: 0.001, incomplete: true }), unit({ charged: 30, costUsd: fairCost })] });
  check(mixed.units === 1 && mixed.excluded === 1 && mixed.charged === 30, "an unknown unit is left out, the rest is still checked");
  const nothing = run({ units: [] });
  check(nothing.refund === 0 && nothing.skipped === "nothingCharged" && nothing.overchargePct === null, "a job that charged nothing has nothing to compare");
  // A correctly priced job: charged the mean, which carries ~10% retry overhead this job didn't need.
  const typical = run({ units: Array.from({ length: 20 }, (_, i) => unit({ key: `t${i}`, charged: 11, costUsd: fairCost })) });
  check(typical.refund === 0, "a correctly priced job that needed no retries is inside the tolerance");
}

// ---- Units from runs -------------------------------------------------------------
{
  const base = { costUsd: { total: 0 }, sparks: { charged: 0 } };
  const runs: FairPriceRun[] = [
    { ...base, runId: "a1", action: "pageIllustration", targetId: "s1", outcome: "failed", costUsd: { total: 0.05 } },
    { ...base, runId: "a2", action: "pageIllustration", targetId: "s1", outcome: "ok", costUsd: { total: 0.08 }, sparks: { charged: 26, paid: 6, free: 20, paidUsd: 0.15, multiplier: 0.9 } },
    { ...base, runId: "b1", action: "pageIllustration", targetId: "s2", outcome: "failed", costUsd: { total: 0.04 } },
    { ...base, runId: "c1", action: "anchorImage", targetId: "m1", outcome: "ok", costUsd: { total: 0.06 }, sparks: { charged: 9 } },
    { ...base, runId: "d1", action: "storyEdit", outcome: "ok", costUsd: { total: 0.01 }, sparks: { charged: 3 } },
    { ...base, runId: "e1", action: "coverIllustration", targetId: "front", outcome: "ok", costUsd: { total: 0.07, unpriced: true }, sparks: { charged: 12, printPrep: 1 } },
  ];
  const units = unitsFromRuns(runs, (action) => action !== "storyEdit" && action !== "anchorImage");
  const page = units.find((u) => u.key === "pageIllustration|s1");
  check(units.length === 2, "only delivered, charged units of checked actions become units");
  check(page !== undefined && Math.abs(page.costUsd - 0.13) < 1e-9, "a unit's cost includes its failed attempts");
  check(page?.charged === 26 && page.multiplier === 0.9, "a unit keeps its charge and multiplier");
  check(page?.paid === 6 && page.free === 20 && page.paidUsd === 0.15, "a unit keeps how it was paid");
  check(!units.some((u) => u.key.startsWith("pageIllustration|s2")), "a unit that never delivered is not a unit");
  const cover = units.find((u) => u.action === "coverIllustration");
  check(cover?.incomplete === true && cover.printPrep === 1, "an unpriced model marks the unit's cost incomplete");
}

// ---- Splitting a refund the way the charge was paid ---------------------------------
{
  for (const [refund, mix] of [
    [327, { paid: 300, free: 552, paidUsd: 8.97 }],
    [10, { paid: 1, free: 2, paidUsd: 0.03 }],
    [1, { paid: 1, free: 1, paidUsd: 0.03 }],
    [7, { paid: 0, free: 40, paidUsd: 0 }],
    [7, { paid: 40, free: 0, paidUsd: 1.2 }],
    [5, { paid: 0, free: 0, paidUsd: 0 }],
  ] as const) {
    const split = splitRefund(refund, mix);
    check(split.paid + split.free === refund, `a ${refund} ✦ refund is returned whole (${JSON.stringify(mix)})`);
    check(split.paid <= (refund * mix.paid) / Math.max(1, mix.paid + mix.free) + 1e-9, "the paid share rounds toward free");
    check(mix.paid === 0 ? split.paidUsd === 0 : split.paidUsd <= mix.paidUsd + 1e-9, "a refund never books back more revenue than was recognized");
  }
  check(splitRefund(7, { paid: 40, free: 0, paidUsd: 1.2 }).paid === 7, "an all-paid spend comes back all paid");
  check(splitRefund(0, { paid: 1, free: 1, paidUsd: 1 }).paid === 0, "nothing to return returns nothing");
}

// ---- refundFor, the admin's what-if ------------------------------------------------
{
  check(refundFor(852, 420, RULE) === 327, "refundFor matches the job check");
  check(refundFor(0, 0, RULE) === 0 && refundFor(10, 0, RULE) === 10, "a charge for work that cost nothing goes back whole");
  check(refundFor(10, 100, RULE) === 0, "an undercharge returns nothing");
}

// ---- Config -----------------------------------------------------------------------
{
  const def = normalizeSparksConfig({}).overchargeRefund;
  check(def.enabled && def.tolerancePct === 25 && def.refundSharePct === 100, "the guarantee defaults to on, 25%, 100%");
  check(normalizeSparksConfig({ overchargeRefund: { enabled: false, tolerancePct: 10, refundSharePct: 50 } }).overchargeRefund.enabled === false, "an admin can switch it off");
  const clamped = overchargeRefundOf({ overchargeRefund: { tolerancePct: 9999, refundSharePct: -5 } });
  check(
    clamped.tolerancePct === OVERCHARGE_REFUND.tolerancePct.max && clamped.refundSharePct === OVERCHARGE_REFUND.refundSharePct.min,
    "the two values stay within bounds",
  );
}

// ---- Admin summary -------------------------------------------------------------------
{
  const row = (charged: number, fair: number, extra: Partial<PriceCheckRow> = {}): PriceCheckRow => ({
    id: `j${charged}-${fair}`,
    at: 0,
    scope: "job",
    units: 1,
    excluded: 0,
    charged,
    fair,
    overchargePct: fair > 0 ? (charged / fair - 1) * 100 : null,
    refund: 0,
    refunded: false,
    byAction: { pageIllustration: { units: 1, charged, fair } },
    ...extra,
  });
  const rows = [row(852, 420, { refund: 327, refunded: true }), row(110, 100), row(120, 100), row(0, 0, { skipped: "nothingCharged" })];
  const s = summarizePriceChecks(rows, RULE);
  check(s.checks === 4 && s.compared === 3, "the summary counts compared jobs apart from empty ones");
  check(s.refunds === 1 && s.refundedSparks === 327, "the summary counts what was returned");
  check(s.whatIf.sparks === refundFor(852, 420, RULE) + refundFor(110, 100, RULE) + refundFor(120, 100, RULE), "the what-if is the sum of refundFor");
  check(summarizePriceChecks(rows, { ...RULE, enabled: false }).whatIf.sparks === 0, "switched off, the what-if returns nothing");
  check(s.byAction[0]?.action === "pageIllustration" && s.byAction[0].checks === 3, "the summary is broken down by action");
  check(medianOf([3, 1, 2]) === 2 && medianOf([1, 2, 3, 4]) === 2.5 && medianOf([]) === 0, "median");
  check(quantileOf([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9) === 9 && quantileOf([], 0.9) === 0, "nearest-rank quantile");
}

// ---- Every wallet line says what it was -----------------------------------------------
{
  // Every (type, reason) the backend writes today: sparks.ts, stripe.ts, gifts.ts,
  // referrals/, campaigns/, the fair-price refund and the carry-over forfeit.
  const written: [SparksLedgerEntry["type"], string][] = [
    ["grant", "starter"],
    ["grant", "signup bonus"],
    ["grant", "verify bonus"],
    ["grant", "subscription:plus"],
    ["grant", "subscription-bonus:plus"],
    ["grant", "referral:first-book"],
    ["grant", "campaign:spring:r1"],
    ["purchase", "pack:medium"],
    ["purchase", "gift"],
    ["refund", "overcharge"],
    ["refund", "campaign:spring:r1"],
    ["spend", "pageIllustration"],
    ["spend", "coverIllustration"],
    ["spend", "anchorImage"],
    ["spend", "portrait"],
    ["expiry", "promotional Sparks expired"],
    ["expiry", "carry-over limit"],
    ["adjust", "referral-clawback:first-book"],
    ["adjust", "campaign clawback: spring"],
    ["adjust", "Goodwill for a broken page"],
  ];
  for (const [type, reason] of written) {
    const label = ledgerLabel({ type, reason });
    check(label.length > 0 && label !== "Adjustment" && label !== reason, `a ${type} line for "${reason}" has its own words (${label})`);
  }
  check(
    ledgerLabel({ type: "refund", reason: "overcharge", title: "Hush at the Fence" }).includes("Hush at the Fence"),
    "a fair-price refund names its book",
  );
  const entry = normalizeLedgerEntry("x", { type: "refund", amount: 327, balanceAfter: 400, reason: "overcharge", projectId: "p1", jobId: "j1", title: "T", source: "refund", at: 5 });
  check(entry.projectId === "p1" && entry.jobId === "j1" && entry.title === "T" && entry.source === "refund", "a wallet line keeps its book, job and source");
  check(normalizeLedgerEntry("y", { type: "nonsense" }).type === "adjust", "an unknown line type reads as an adjustment");
}

// ---- The balance and the wallet agree -------------------------------------------------
{
  const lines = [
    { amount: 40, balanceAfter: 40, at: 1 },
    { amount: -22, balanceAfter: 18, at: 2 },
    { amount: 327, balanceAfter: 345, at: 3 },
  ];
  check(ledgerBalanceGap(lines, 345) === 0, "a balance that every line explains has no gap");
  check(ledgerBalanceGap(lines, 360) === 15, "a balance change without a line shows as a gap");
  check(ledgerBalanceGap([], 0) === 0, "an empty wallet has no gap");
}

// ---- Sparks arriving ----------------------------------------------------------------------
{
  const now = 1_000_000_000_000;
  const line = (id: string, amount: number, at: number, extra: Partial<SparksLedgerEntry> = {}): SparksLedgerEntry => ({
    id,
    type: amount > 0 ? "grant" : "spend",
    amount,
    balanceAfter: 0,
    reason: amount > 0 ? "starter" : "pageIllustration",
    at,
    ...extra,
  });
  const entries = [
    line("old", 40, now - 10_000),
    line("spend", -22, now - 500),
    line("new1", 100, now - 400, { type: "purchase", reason: "pack:small", balanceAfter: 118 }),
    line("new2", 327, now - 300, { type: "refund", reason: "overcharge", balanceAfter: 445 }),
    line("ancient", 50, now - ARRIVAL_REPLAY_MS - 1),
  ];
  const fresh = newArrivalLines(entries, now - 1_000, now, new Set());
  check(fresh.map((e) => e.id).join() === "new1,new2", "only positive lines newer than the last seen one arrive, oldest first");
  check(newArrivalLines(entries, 0, now, new Set()).every((e) => e.id !== "ancient"), "a line older than the replay window is not announced");
  check(newArrivalLines(entries, now - 1_000, now, new Set(["new1"])).length === 1, "a line already announced is not announced again");
  check(newArrivalLines(entries, now - 1_000, now, new Set()).every((e) => e.amount > 0), "a spend never plays as an arrival");
  const merged = mergeArrival(fresh)!;
  check(merged.amount === 427 && merged.ids.length === 2 && merged.id === "new2", "lines arriving together play as one");
  check(merged.balanceBefore === 18, "the count starts from the balance before the first line");
  check(merged.label === "Sparks added", "a mixed arrival says Sparks added");
  check(mergeArrival([fresh[1]!])!.label.startsWith("Returned"), "a single arrival says what it was");
  check(mergeArrival([]) === null, "nothing arrives from no lines");
  const both = combineArrivals(mergeArrival([fresh[1]!])!, mergeArrival([fresh[0]!])!);
  check(both.amount === 427 && both.balanceBefore === 18 && both.id === "new2", "two queued arrivals combine in time order");
  check(arrivalAnnouncement({ amount: 1, label: "Welcome Sparks" }) === "1 Spark added: Welcome Sparks.", "the announcement reads as a sentence");
  const start = new Date(ledgerWindowStart(new Date(2026, 0, 15).getTime()));
  check(start.getFullYear() === 2025 && start.getMonth() === 11 && start.getDate() === 1, "the live wallet starts on the first day of last month, across a year");
}

// ---- The estimate: outliers capped, priced by planned size, window pruned -----
{
  const rule = { ...DEFAULT_ESTIMATION_RULE };
  check(rule.statistic === "winsorizedMean" && rule.clipPercentile === 90, "new configs cap outliers at p90");
  const typical = 0.08;
  const oneDisaster = [...Array.from({ length: 49 }, () => typical), 0.8];
  const mean = applyStatistic(oneDisaster, { ...rule, statistic: "mean" });
  const capped = applyStatistic(oneDisaster, rule);
  check(mean > typical * 1.15, "under the plain mean one runaway render lifts a 50-render window by 18%");
  check(Math.abs(capped - typical) < 1e-12, "with outliers capped it lifts the price by nothing");
  const retries = [...Array.from({ length: 40 }, () => 0.04), ...Array.from({ length: 10 }, () => 0.08)];
  check(
    Math.abs(applyStatistic(retries, rule) - applyStatistic(retries, { ...rule, statistic: "mean" })) < 1e-12,
    "ordinary retries (a fifth of renders at twice the cost) stay in the price",
  );
  const small = [0.02, 0.04, 0.06, 0.04, 0.04];
  check(applyStatistic(small, rule) <= applyStatistic(small, { ...rule, statistic: "mean" }), "capping never raises a price");

  const tuning = generationTuningFor(createDefaultGenerationTuningConfig(), "pageIllustration");
  const model = { provider: "openai" as const, id: "gpt-image-test" };
  const quote = (outputSize?: string) =>
    estimateProfileForAction({ action: "pageIllustration", tier: "premium", model, tuning, kind: "fresh", ...(outputSize ? { outputSize } : {}) });
  const rendered = (size: string) => completeGenerationEstimateProfile(quote(), { outputSize: size, referenceCount: 2, billableImages: 1 });
  const now = Date.UTC(2026, 11, 1);
  const sparks = { ...createDefaultSparksConfig(), enabled: true };
  let stats: ImageCostStats = createDefaultImageCostStats();
  for (let i = 0; i < 10; i++) {
    stats = appendCostSample(stats, "pageIllustration", "premium", 0.1, rendered("1536x1024"), { at: now - (20 - i) * 1000, project: `w${i}` });
  }
  for (let i = 0; i < 3; i++) {
    stats = appendCostSample(stats, "pageIllustration", "premium", 0.04, rendered("1024x1024"), { at: now - (5 - i) * 1000, project: `s${i}` });
  }
  const price = (s: ImageCostStats, size?: string) =>
    estimateUnitCost({ stats: s, sparks, action: "pageIllustration", tier: "premium", profile: quote(size), rateUsd: null, now });
  const wide = price(stats, "1536x1024");
  check(Math.abs(wide.usd - 0.1) < 1e-12 && wide.sizeMatched === true, "a size with enough renders is priced from its own renders");
  const thin = price(stats, "1024x1024");
  const pooled = price(stats);
  check(thin.sizeMatched === undefined && Math.abs(thin.usd - pooled.usd) < 1e-12, "a thin size is priced like a quote without a size");
  check(price(stats, "640x480").usd === pooled.usd, "a size never measured is priced from every size");
  let more = stats;
  for (let i = 0; i < 3; i++) {
    more = appendCostSample(more, "pageIllustration", "premium", 0.04, rendered("1024x1024"), { at: now - (2 - i) * 100, project: `t${i}` });
  }
  const square = price(more, "1024x1024");
  check(square.sizeMatched === true && Math.abs(square.usd - 0.04) < 1e-12, "once the size has enough renders, it pays its own cost");

  const sized = withSizeKey("pageIllustration@r2", "1024x1536");
  check(sized === "pageIllustration@r2~s1024x1536", "a sized quote key names its size");
  check(withSizeKey("pageIllustration", undefined) === "pageIllustration", "an unplanned size leaves the key as it was");
  check(keyCarriesPrintPrep(withPrintPrepKey(sized)), "the print-prep suffix still ends a sized key");
  check(plannedRenderSize(null, "s1", "pageIllustration", model) === undefined, "no book, no planned size");
  check(plannedRenderSize({} as never, "s1", "portrait", model) === undefined, "only pages and covers are planned");

  let dirty = stats;
  dirty = appendCostSample(dirty, "pageIllustration", "premium", 0.9, rendered("1536x1024"), { at: now - 500, project: "runaway" });
  const group = costGroupHealth(dirty, sparks, now).find((g) => g.label.includes("2 refs"));
  check(group !== undefined && group.outliers === 1, `a render above ${OUTLIER_FACTOR}× the median is flagged`);
  check(group!.keys.length === 2, "a group names every raw key it stands for (both sizes)");
  const before = JSON.stringify(dirty);
  const outliers = pruneCostSamples(dirty, { keys: group!.keys, aboveUsd: group!.medianUsd * OUTLIER_FACTOR });
  check(outliers.removed === 1 && JSON.stringify(dirty) === before, "dropping outliers removes only the runaway, and is pure");
  const older = pruneCostSamples(dirty, { keys: group!.keys, before: now - 10_000 });
  check(older.removed === 10, "dropping by date removes only renders measured before it");
  const cleared = pruneCostSamples(dirty, { keys: group!.keys });
  check(cleared.removed === 14 && Object.keys(cleared.stats.stats).length === 0, "clearing a group removes its keys");
  check(pruneCostSamples(dirty, { keys: ["nope"] }).stats === dirty, "an unknown key changes nothing");
}

console.log(`\n${passed} checks passed.`);
