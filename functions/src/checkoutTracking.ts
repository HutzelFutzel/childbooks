/**
 * What happens between "checkout started" and "paid", per Stripe Checkout Session.
 *
 * One document per session in `checkoutSessions/{sessionId}`, written by the
 * server only (the rules deny clients). It covers every kind of purchase,
 * memberships included, which have no payment document of their own.
 *
 * - Created with the session: who, what, how much, and where the buyer pays
 *   (`ui`: in the app or on Stripe's hosted page). The funnel can then compare
 *   the two payment screens.
 * - The in-app payment step reports its moments (`POST /checkout/track`): the
 *   form was shown, it loaded, a method was picked, pay was pressed, Stripe
 *   declined it or a field was wrong. Only facts about the step: never what the
 *   buyer typed. Card details live in Stripe's frames and never reach us.
 * - Webhooks and the cancel route set the outcome: paid, closed by the buyer,
 *   expired, and Stripe's failure reason.
 *
 * Everything here is best-effort. A tracking write that fails must never fail a
 * checkout, so every writer swallows its errors.
 *
 * This is the record a later "finish your purchase" reminder would read, but no
 * email is sent from here: that needs confirmed marketing consent first.
 */

import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import express, { type Express, type Request, type Response } from "express";
import type Stripe from "stripe";
import type {
  PaymentStepFailure,
  PaymentStepReport,
  PaymentStepUiRow,
  PaymentUi,
} from "../../books-frontend/src/core/analytics/types";
import type { AuthedRequest } from "./auth";
import { getAdminSettings } from "./adminSettings";
import { parseRange, scanUsers } from "./analytics";
import { ensureAdmin } from "./storage";
import { activeBillingEnv } from "./stripeClient";

const COLLECTION = "checkoutSessions";
const json = express.json({ limit: "4kb" });
const MAX_SCAN = 20_000;
/** Reasons kept per session; a buyer retrying one card all evening needs one entry, not fifty. */
const MAX_REASONS = 10;

/** `failed`: a delayed method (SEPA debit) bounced after the session completed. */
export type PaymentOutcome = "open" | "processing" | "paid" | "failed" | "closed" | "expired";

/** The moments the in-app payment step reports. */
const CLIENT_STEPS = ["opened", "ready", "method", "pay", "declined", "formError", "loadFailed"] as const;
type ClientStep = (typeof CLIENT_STEPS)[number];

function col() {
  return getFirestore().collection(COLLECTION);
}

/** A short, safe token: Stripe codes and method types are lowercase words with underscores. */
function token(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim().slice(0, 64);
  return /^[A-Za-z0-9_.:-]+$/.test(t) ? t : null;
}

/** Called right after a session is created. */
export async function recordCheckoutCreated(session: Stripe.Checkout.Session, ui: PaymentUi): Promise<void> {
  try {
    const md = session.metadata ?? {};
    await col()
      .doc(session.id)
      .set({
        uid: md.uid || null,
        kind: md.kind || (session.mode === "subscription" ? "subscription" : "order"),
        paymentId: md.paymentId || session.client_reference_id || null,
        ui,
        env: session.livemode ? "live" : "sandbox",
        mode: session.mode,
        currency: (session.currency ?? "").toUpperCase() || null,
        amountMinor: session.amount_total ?? null,
        createdAt: Timestamp.now(),
        steps: {},
        method: null,
        attempts: 0,
        declines: 0,
        formErrors: 0,
        reasons: [],
        lastFailure: null,
        outcome: "open" satisfies PaymentOutcome,
        outcomeAt: null,
      });
  } catch (err) {
    console.warn("[checkoutTracking] could not record session", session.id, err);
  }
}

/**
 * Set the outcome. `paid` always wins; nothing else overwrites `paid`, and
 * `expired` (Stripe's sweep) doesn't overwrite `closed` (the buyer's own act).
 */
export async function recordCheckoutOutcome(sessionId: string, outcome: PaymentOutcome): Promise<void> {
  try {
    const ref = col().doc(sessionId);
    await getFirestore().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return;
      const current = snap.get("outcome") as PaymentOutcome | undefined;
      if (current === "paid") return;
      if (outcome === "expired" && current === "closed") return;
      const now = Date.now();
      tx.update(ref, {
        outcome,
        outcomeAt: now,
        ...(outcome === "paid" ? { "steps.paid": now } : {}),
      });
    });
  } catch (err) {
    console.warn("[checkoutTracking] could not record outcome", sessionId, outcome, err);
  }
}

/** The latest session of a payment (a payment can be retried in a new session). */
async function latestSessionOfPayment(paymentId: string) {
  const snap = await col().where("paymentId", "==", paymentId).limit(20).get();
  if (snap.empty) return null;
  return snap.docs.reduce((a, b) =>
    (a.get("createdAt") as Timestamp).toMillis() >= (b.get("createdAt") as Timestamp).toMillis() ? a : b,
  );
}

/**
 * The money of a delayed method arrived (`paid`) or bounced (`failed`), after
 * the session had already completed as `processing`.
 */
export async function recordPaymentSettled(paymentId: string, outcome: "paid" | "failed"): Promise<void> {
  try {
    const latest = await latestSessionOfPayment(paymentId);
    if (!latest) return;
    const current = latest.get("outcome") as PaymentOutcome | undefined;
    if (outcome === "failed" && current !== "processing") return;
    if (current === "paid") return;
    await recordCheckoutOutcome(latest.id, outcome);
  } catch (err) {
    console.warn("[checkoutTracking] could not record settlement", paymentId, outcome, err);
  }
}

/** Stripe's reason a payment failed, from the webhook. Recorded once per reason per session. */
export async function recordPaymentFailure(paymentId: string, reason: string | null): Promise<void> {
  const r = token(reason) ?? "unknown";
  try {
    const latest = await latestSessionOfPayment(paymentId);
    if (!latest) return;
    const reasons = (latest.get("reasons") as string[] | undefined) ?? [];
    if (reasons.includes(r) || reasons.length >= MAX_REASONS) return;
    await latest.ref.update({
      reasons: FieldValue.arrayUnion(r),
      lastFailure: { reason: r, source: "stripe", at: Date.now() },
    });
  } catch (err) {
    console.warn("[checkoutTracking] could not record failure", paymentId, err);
  }
}

/** The reason Stripe gives on a failed PaymentIntent. */
export function failureReasonOf(pi: Stripe.PaymentIntent): string | null {
  const e = pi.last_payment_error;
  return e?.decline_code || e?.code || e?.type || null;
}

async function recordClientStep(
  uid: string,
  sessionId: string,
  step: ClientStep,
  detail: { method: string | null; code: string | null; declineCode: string | null },
): Promise<boolean> {
  const ref = col().doc(sessionId);
  return getFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.get("uid") !== uid) return false;
    const steps = (snap.get("steps") as Record<string, number> | undefined) ?? {};
    const reasons = (snap.get("reasons") as string[] | undefined) ?? [];
    const now = Date.now();
    const patch: Record<string, unknown> = {};
    // The first time each moment happened; repeats only move the counters.
    const first = (key: string) => {
      if (steps[key] == null) patch[`steps.${key}`] = now;
    };
    const reason = (r: string) => {
      if (!reasons.includes(r) && reasons.length < MAX_REASONS) patch.reasons = FieldValue.arrayUnion(r);
      patch.lastFailure = { reason: r, source: "app", at: now };
    };
    switch (step) {
      case "opened":
      case "ready":
        first(step);
        break;
      case "method":
        if (!detail.method) return true;
        first("method");
        patch.method = detail.method;
        break;
      case "pay":
        first("pay");
        patch.attempts = FieldValue.increment(1);
        if (detail.method) patch.method = detail.method;
        break;
      case "declined":
        first("declined");
        patch.declines = FieldValue.increment(1);
        reason(detail.declineCode ?? detail.code ?? "declined");
        break;
      case "formError":
        patch.formErrors = FieldValue.increment(1);
        reason(`form:${detail.code ?? "invalid"}`);
        break;
      case "loadFailed":
        first("loadFailed");
        reason(`load:${detail.code ?? "failed"}`);
        break;
    }
    if (Object.keys(patch).length > 0) tx.update(ref, patch);
    return true;
  });
}

// ─── Report ────────────────────────────────────────────────────────────────

const STEP_LABELS: Record<string, string> = {
  opened: "Payment step shown",
  ready: "Payment form loaded",
  method: "Payment method picked",
  pay: "Pay pressed",
  paid: "Paid",
};

function pct(num: number, den: number): number | null {
  return den > 0 ? Math.round((num / den) * 1000) / 10 : null;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export async function computePaymentStepReport(opts: { from: number; to: number }): Promise<PaymentStepReport> {
  ensureAdmin();
  const env = activeBillingEnv();
  const [snap, { excludedUids }] = await Promise.all([
    col()
      .where("createdAt", ">=", Timestamp.fromMillis(opts.from))
      .where("createdAt", "<=", Timestamp.fromMillis(opts.to))
      .orderBy("createdAt", "desc")
      .limit(MAX_SCAN)
      .get(),
    scanUsers(await getAdminSettings()),
  ]);

  const ui = new Map<PaymentUi, { started: number; paid: number; closed: number; secondsToPay: number[] }>();
  const reached: Record<string, number> = { opened: 0, ready: 0, method: 0, pay: 0, paid: 0 };
  const methods = new Map<string, { chosen: number; paid: number }>();
  const failures = new Map<string, number>();
  let excludedStaff = 0;
  let otherEnv = 0;
  let inAppSessions = 0;
  let declinedThenPaid = 0;
  let pending = 0;
  const now = Date.now();

  for (const doc of snap.docs) {
    const d = doc.data();
    if (d.env !== env) {
      otherEnv += 1;
      continue;
    }
    if (typeof d.uid === "string" && excludedUids.has(d.uid)) {
      excludedStaff += 1;
      continue;
    }
    const created = (d.createdAt as Timestamp).toMillis();
    const which: PaymentUi = d.ui === "inApp" ? "inApp" : "hosted";
    const outcome = (d.outcome as PaymentOutcome) ?? "open";
    const paid = outcome === "paid";
    // A session from the last hour may still be paid; counting it as lost would overstate the leak.
    if (outcome === "open" && now - created < 60 * 60 * 1000) pending += 1;

    const row = ui.get(which) ?? { started: 0, paid: 0, closed: 0, secondsToPay: [] };
    row.started += 1;
    if (paid) {
      row.paid += 1;
      const paidAt = typeof d.outcomeAt === "number" ? d.outcomeAt : null;
      if (paidAt) row.secondsToPay.push(Math.max(0, (paidAt - created) / 1000));
    }
    if (outcome === "closed") row.closed += 1;
    ui.set(which, row);

    const reasons = Array.isArray(d.reasons) ? (d.reasons as string[]) : [];
    for (const r of reasons) failures.set(r, (failures.get(r) ?? 0) + 1);
    if (paid && (d.declines ?? 0) > 0) declinedThenPaid += 1;

    if (which !== "inApp") continue;
    inAppSessions += 1;
    const steps = (d.steps ?? {}) as Record<string, number>;
    // A later moment implies the earlier ones, even if that report got lost.
    const order = ["opened", "ready", "method", "pay", "paid"];
    const furthest = paid ? 4 : Math.max(-1, ...order.map((k, i) => (steps[k] != null ? i : -1)));
    for (let i = 0; i <= furthest; i++) reached[order[i]] += 1;

    const method = typeof d.method === "string" ? d.method : null;
    if (method) {
      const m = methods.get(method) ?? { chosen: 0, paid: 0 };
      m.chosen += 1;
      if (paid) m.paid += 1;
      methods.set(method, m);
    }
  }

  const byUi: PaymentStepUiRow[] = (["inApp", "hosted"] as const)
    .filter((k) => ui.has(k))
    .map((k) => {
      const r = ui.get(k)!;
      const s = median(r.secondsToPay);
      return {
        ui: k,
        started: r.started,
        paid: r.paid,
        closed: r.closed,
        conversionPct: pct(r.paid, r.started),
        medianSecondsToPay: s == null ? null : Math.round(s),
      };
    });

  const keys = ["opened", "ready", "method", "pay", "paid"];
  const steps = keys.map((key, i) => ({
    key,
    label: STEP_LABELS[key],
    value: reached[key],
    stepPct: i === 0 ? null : pct(reached[key], reached[keys[i - 1]]),
  }));

  const failureRows: PaymentStepFailure[] = [...failures.entries()]
    .map(([reason, sessions]): PaymentStepFailure => ({
      reason,
      kind: reason.startsWith("form:") ? "form" : reason.startsWith("load:") ? "load" : "payment",
      sessions,
    }))
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 12);

  return {
    range: { from: opts.from, to: opts.to },
    generatedAt: now,
    env,
    sessions: snap.size - otherEnv - excludedStaff,
    inAppSessions,
    pending,
    byUi,
    steps,
    methods: [...methods.entries()]
      .map(([method, m]) => ({ method, chosen: m.chosen, paid: m.paid, conversionPct: pct(m.paid, m.chosen) }))
      .sort((a, b) => b.chosen - a.chosen),
    failures: failureRows,
    declinedThenPaid,
    excludedStaff,
    otherEnv,
    capped: snap.size >= MAX_SCAN,
  };
}

// ─── Routes ────────────────────────────────────────────────────────────────

export function registerCheckoutTrackingRoutes(app: Express): void {
  // The in-app payment step reports its moments. Answers 204 whatever happens:
  // the buyer's page never waits on, or learns anything from, tracking.
  app.post("/checkout/track", json, async (req: AuthedRequest, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const sessionId = String(body.sessionId ?? "");
    const step = String(body.step ?? "") as ClientStep;
    if (req.uid && /^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId) && CLIENT_STEPS.includes(step)) {
      try {
        await recordClientStep(req.uid, sessionId, step, {
          method: token(body.method),
          code: token(body.code),
          declineCode: token(body.declineCode),
        });
      } catch (err) {
        console.warn("[checkoutTracking] step not recorded", sessionId, step, err);
      }
    }
    res.status(204).end();
  });

  // Where buyers drop out of the payment step, in-app against hosted, and why payments fail.
  app.get("/admin/analytics/payment-step", async (req: Request, res: Response) => {
    try {
      res.json(await computePaymentStepReport(parseRange(req)));
    } catch (err) {
      res.status(500).json({ error: { message: err instanceof Error ? err.message : String(err) } });
    }
  });
}
