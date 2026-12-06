/**
 * Consumer-rights declarations: cancelling a contract (§ 312k BGB, "Verträge
 * hier kündigen") and withdrawing from one (§ 356a BGB, "Vertrag widerrufen").
 *
 *   POST /contracts/declare              PUBLIC: the `/cancel` page. No login,
 *                                        because § 312k forbids making the
 *                                        cancellation depend on one.
 *   POST /account/payments/:id/withdraw  The in-account withdrawal button on a
 *                                        purchase that still carries a right of
 *                                        withdrawal (`withdrawalEligibility`).
 *
 * Every declaration is stored in `contractDeclarations/{id}` (admin-only, the
 * system of record), confirmed to the consumer by email with its content and
 * the time it was received, and raised to the admin inbox. What can be applied
 * automatically is applied: a signed-in subscriber's ordinary cancellation sets
 * the subscription to end at the period end. Refunds stay with support.
 *
 * NOT LEGAL ADVICE: see `core/config/consumerLaw.ts`.
 */
import express, { type Express, type Response } from "express";
import { randomBytes } from "node:crypto";
import { getFirestore } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
import type { AuthedRequest } from "./auth";
import { raiseAlert } from "./alerts";
import { notifySlack } from "./notify";
import { getAdminPayment } from "./payments";
import { getStripe, stripeConfigured } from "./stripeClient";
import { sendTemplatedEmail } from "./email/service";
import { formatLegalTimestamp } from "./email/triggers";
import { consumeRateLimit, fingerprint } from "./contact/abuse";
import {
  contractDeclarationSchema,
  withdrawalEligibility,
  type ContractDeclarationType,
} from "../../books-frontend/src/core/config/consumerLaw";

function db() {
  ensureAdmin();
  return getFirestore();
}

const DECLARATIONS = "contractDeclarations";

/** A short, readable reference ("CX-7KQ2M4"). No 0/O/1/I to misread. */
function newRef(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(6);
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return `CX-${out}`;
}

interface StoredDeclaration {
  ref: string;
  type: ContractDeclarationType;
  source: "public_form" | "account";
  name: string;
  email: string;
  contract: string;
  mode: "ordinary" | "extraordinary" | null;
  reason: string;
  endDate: string;
  locale: string;
  uid: string | null;
  paymentId: string | null;
  receivedAt: number;
  /** `received`: needs support; `applied`: carried out automatically. */
  status: "received" | "applied";
  appliedSubscriptionIds: string[];
  effectiveOn: number | null;
  senderHash: string | null;
  userAgent: string | null;
}

async function saveDeclaration(d: StoredDeclaration): Promise<void> {
  await db().collection(DECLARATIONS).doc(d.ref).set(d);
}

function formatDate(ms: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(ms));
}

/**
 * Confirmation email + admin inbox + Slack, all awaited before responding (Cloud
 * Run freezes the instance after the response). Failures are logged, not
 * thrown: the declaration is already stored and legally received.
 */
async function announce(d: StoredDeclaration): Promise<void> {
  const effects: Promise<unknown>[] = [
    sendTemplatedEmail({
      templateId: "contract_declaration_received",
      to: d.email,
      dedupeKey: d.ref,
      vars: {
        name: d.name,
        type: d.type,
        ref: d.ref,
        receivedAt: formatLegalTimestamp(d.receivedAt),
        contract: d.contract,
        ...(d.type === "cancel"
          ? {
              mode: d.mode ?? "ordinary",
              ...(d.reason ? { reason: d.reason } : {}),
              endDate: d.endDate === "earliest" ? "At the earliest possible date" : d.endDate,
            }
          : {}),
        ...(d.effectiveOn ? { effectiveOn: formatDate(d.effectiveOn) } : {}),
      },
    }).then((r) => {
      if (!r.ok && r.skipped !== "duplicate") console.error("[consumerRights] confirmation not sent", d.ref, r);
    }),
    raiseAlert({
      severity: "warning",
      kind: d.type === "cancel" ? "consumer.cancellation" : "consumer.withdrawal",
      ref: d.ref,
      message:
        d.type === "cancel"
          ? `Contract cancellation ${d.ref} (${d.mode}) for "${d.contract}" from ${d.email}${
              d.status === "applied" ? " — subscription set to end at period end" : " — needs handling"
            }.`
          : `Withdrawal ${d.ref} for "${d.contract}" from ${d.email} — refund within 14 days.`,
      meta: { ref: d.ref, uid: d.uid, paymentId: d.paymentId, email: d.email, type: d.type },
    }),
    notifySlack({
      channel: "contact",
      ref: d.ref,
      text:
        `📄 ${d.ref} · ${d.type === "cancel" ? `cancellation (${d.mode})` : "withdrawal"}` +
        `${d.status === "applied" ? " · applied" : ""}\n` +
        `${d.name} <${d.email}>${d.uid ? ` · uid ${d.uid}` : ""}\n` +
        `Contract: ${d.contract.slice(0, 300)}${d.paymentId ? ` · payment ${d.paymentId}` : ""}`,
    }),
  ];
  const results = await Promise.allSettled(effects);
  for (const r of results) {
    if (r.status === "rejected") console.error("[consumerRights] side effect failed", d.ref, r.reason);
  }
}

/**
 * A signed-in subscriber's ordinary cancellation "at the earliest date": end
 * their one live subscription at the period end. Anything else (several
 * subscriptions, a specific date, extraordinary cancellation, no login) is
 * left for support, who can see the declaration in the admin inbox.
 */
async function applyCancellation(
  uid: string | null,
  mode: "ordinary" | "extraordinary",
  endDate: string,
): Promise<{ ids: string[]; effectiveOn: number | null }> {
  if (!uid || mode !== "ordinary" || endDate !== "earliest" || !stripeConfigured()) {
    return { ids: [], effectiveOn: null };
  }
  const snap = await db().collection(`users/${uid}/subscriptions`).get();
  const live = snap.docs.filter((doc) => {
    const status = doc.get("status");
    return (status === "active" || status === "trialing" || status === "past_due") && doc.get("cancelAtPeriodEnd") !== true;
  });
  if (live.length !== 1) return { ids: [], effectiveOn: null };
  const sub = await getStripe().subscriptions.update(live[0].id, { cancel_at_period_end: true });
  // Stripe moved `current_period_end` onto subscription items in newer API
  // versions; read whichever is present.
  const raw = sub as unknown as {
    current_period_end?: number;
    items?: { data?: { current_period_end?: number }[] };
  };
  const end = raw.current_period_end ?? raw.items?.data?.[0]?.current_period_end ?? null;
  return { ids: [sub.id], effectiveOn: end ? end * 1000 : null };
}

export function registerConsumerRightsPublicRoutes(app: Express): void {
  const json = express.json({ limit: "32kb" });

  app.post("/contracts/declare", json, async (req: AuthedRequest, res: Response) => {
    try {
      const parsed = contractDeclarationSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: { message: "Please check the form and try again." } });
        return;
      }
      const input = parsed.data;
      if (input.company.trim()) {
        res.status(400).json({ error: { message: "Please check the form and try again." } });
        return;
      }
      // Generous limits: a legitimate consumer must never be locked out of
      // cancelling, but the form sends email to the address it is given.
      const ip = (req.ip || "unknown").toString();
      if (
        (await consumeRateLimit(`declare_ip_${ip}`, 10)) ||
        (await consumeRateLimit(`declare_email_${input.email.toLowerCase()}`, 5))
      ) {
        res.status(429).json({ error: { message: "Too many requests. Please try again in a few minutes." } });
        return;
      }

      const receivedAt = Date.now();
      const uid = req.uid ?? null;
      let applied: { ids: string[]; effectiveOn: number | null } = { ids: [], effectiveOn: null };
      if (input.type === "cancel") {
        try {
          applied = await applyCancellation(uid, input.mode, input.endDate);
        } catch (err) {
          // The declaration stands regardless; support applies it by hand.
          console.error("[consumerRights] automatic cancellation failed", uid, err);
        }
      }
      const declaration: StoredDeclaration = {
        ref: newRef(),
        type: input.type,
        source: "public_form",
        name: input.name,
        email: input.email,
        contract: input.contract,
        mode: input.type === "cancel" ? input.mode : null,
        reason: input.type === "cancel" && input.mode === "extraordinary" ? input.reason : "",
        endDate: input.type === "cancel" ? input.endDate : "",
        locale: input.locale,
        uid,
        paymentId: null,
        receivedAt,
        status: applied.ids.length > 0 ? "applied" : "received",
        appliedSubscriptionIds: applied.ids,
        effectiveOn: applied.effectiveOn,
        senderHash: fingerprint(ip),
        userAgent: req.get("user-agent")?.slice(0, 300) ?? null,
      };
      await saveDeclaration(declaration);
      await announce(declaration);
      res.json({ ok: true, ref: declaration.ref, receivedAt, effectiveOn: applied.effectiveOn });
    } catch (err) {
      console.error("[consumerRights] declare failed", err);
      res.status(500).json({ error: { message: "We couldn't record your declaration. Please try again." } });
    }
  });
}

export function registerConsumerRightsUserRoutes(app: Express): void {
  const json = express.json({ limit: "8kb" });

  app.post("/account/payments/:paymentId/withdraw", json, async (req: AuthedRequest, res: Response) => {
    try {
      const uid = req.uid!;
      const paymentId = String(req.params.paymentId ?? "");
      const payment = paymentId ? await getAdminPayment(paymentId) : null;
      if (!payment || payment.ownerUid !== uid) {
        res.status(404).json({ error: { message: "We couldn't find that purchase." } });
        return;
      }
      const now = Date.now();
      const verdict = withdrawalEligibility(
        {
          kind: payment.kind,
          status: payment.status,
          amount: payment.amount,
          refundedAmount: payment.refundedAmount,
          createdAt: payment.createdAtMs,
          testOrder: payment.testOrder,
          digitalWaiver: payment.digitalWaiver,
          withdrawal: payment.withdrawal,
        },
        now,
      );
      if (!verdict.eligible) {
        res.status(409).json({
          error: { message: "This purchase can't be withdrawn from here.", code: `withdrawal_${verdict.reason}` },
        });
        return;
      }
      const user = req.authToken;
      const email = (user?.email ?? "").trim();
      if (!email) {
        res.status(400).json({ error: { message: "Your account has no email address for the confirmation." } });
        return;
      }
      const locale = typeof req.body?.locale === "string" ? req.body.locale.slice(0, 10) : "en";
      const declaration: StoredDeclaration = {
        ref: newRef(),
        type: "withdraw",
        source: "account",
        name: (user?.name as string | undefined)?.slice(0, 120) || email,
        email,
        contract: `${payment.description || payment.kind} (payment ${payment.id.slice(0, 8)})`,
        mode: null,
        reason: "",
        endDate: "",
        locale,
        uid,
        paymentId: payment.id,
        receivedAt: now,
        status: "received",
        appliedSubscriptionIds: [],
        effectiveOn: null,
        senderHash: null,
        userAgent: req.get("user-agent")?.slice(0, 300) ?? null,
      };
      // Stamp the payment first, inside a transaction, so a double click can't
      // file two withdrawals for one purchase.
      const stamp = { requestedAt: now, declarationId: declaration.ref, refunded: false };
      const adminRef = db().doc(`payments/${payment.id}`);
      const userRef = db().doc(`users/${uid}/payments/${payment.id}`);
      const fresh = await db().runTransaction(async (tx) => {
        const snap = await tx.get(adminRef);
        if (snap.get("withdrawal")) return false;
        tx.set(adminRef, { withdrawal: stamp }, { merge: true });
        tx.set(userRef, { withdrawal: stamp }, { merge: true });
        tx.set(db().collection(DECLARATIONS).doc(declaration.ref), declaration);
        return true;
      });
      if (!fresh) {
        res.status(409).json({
          error: { message: "You've already withdrawn from this purchase.", code: "withdrawal_already_withdrawn" },
        });
        return;
      }
      await announce(declaration);
      res.json({ ok: true, ref: declaration.ref, receivedAt: now });
    } catch (err) {
      console.error("[consumerRights] withdraw failed", err);
      res.status(500).json({ error: { message: "We couldn't record your withdrawal. Please try again." } });
    }
  });
}
