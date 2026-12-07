/**
 * Ebook (digital edition) sales — pricing + post-payment delivery.
 *
 * Fully admin-configurable via `PricingSettings.ebook` (enabled flag, per-
 * currency prices, print-bundle discount, tax code). The flow mirrors print
 * orders: the client renders + uploads the PDF at checkout, the webhook marks
 * the payment paid and only THEN grants the download by writing a
 * `users/{uid}/downloads/{id}` entitlement (owner-readable, backend-only
 * writes).
 *
 * Downloads are a GENERAL surface: each entitlement carries a `type` (today
 * only `"ebook"`, but future digital products slot in without a schema change),
 * a download counter, and an `events` audit subcollection (time + IP + device
 * per download). The private file URL is deliberately kept OFF the client-
 * readable entitlement doc — it lives on the admin payment record and is only
 * handed out through the gated `/account/downloads/:id/link` endpoint, so every
 * download is authorized and logged (and the link stays revocable).
 */
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
import { publicUrlForPath } from "./assets";
import { sendEbookPurchaseEmail } from "./email/triggers";
import {
  getAdminPayment,
  hasPaidPrintOrder,
  updatePayment,
} from "./payments";
import { ebookPlanPrice, type PricingSettings } from "../../books-frontend/src/core/config/products";
import { stackDiscounts, type StackEntry } from "../../books-frontend/src/core/billing/discountStack";
import { fromMinorUnits, toMinorUnits } from "../../books-frontend/src/core/billing/minorUnits";
import type { PlanDefinition } from "../../books-frontend/src/core/config/plans";

function db() {
  ensureAdmin();
  return getFirestore();
}

/** Firestore path for a user's download entitlements. */
function downloadsCol(uid: string): string {
  return `users/${uid}/downloads`;
}

export interface EbookQuote {
  enabled: boolean;
  currency: string;
  /** Final price after the member price + print-bundle discount (0 ⇒ nothing to pay). */
  price: number;
  /** Sticker price before any member pricing or discount. Every discount is a share of this. */
  listPrice: number;
  /** Applied print-bundle discount (0 when the buyer has no paid print order). */
  discountPct: number;
  /** Same as `discountPct`: the bundle, in points off the sticker. */
  bundlePct: number;
  /** What the member price takes off the sticker, in minor units (0 when none applies). */
  memberOffMinor: number;
  /** Whether the buyer already owns this ebook (re-download instead of re-buy). */
  owned: boolean;
  /**
   * The content fingerprint the owned copy was rendered from, if known (older
   * entitlements predate this field). Lets the client tell whether the design
   * has changed since that render and offer a free refresh instead of only
   * ever re-serving the original PDF.
   */
  ownedFingerprint: string | null;
  /** The buyer's plan, ONLY when it changed the price (drives the storefront wording). */
  planId: string | null;
  planName: string | null;
  /** True when the buyer's plan makes the ebook free (granted without checkout). */
  included: boolean;
}

/**
 * Price the ebook for a buyer + project.
 *
 * Every discount is a share of the STICKER price and they add up: the member
 * price (the plan's price, expressed as the exact amount it takes off the
 * sticker, 0 ⇒ included free) and the print-bundle discount for someone who
 * already bought a print copy. A 20% member price and a 50% bundle are 70% off
 * the sticker, not 50% off the member price.
 *
 * Nothing is clamped here. Whether a member price plus the bundle can go below
 * what covers the processor fee is a question for the admin saving the ebook
 * settings (`discountPolicy`), which warns about it; a buyer who qualifies for
 * both simply gets both.
 */
export async function priceEbook(
  uid: string,
  projectId: string,
  currency: string,
  pricing: PricingSettings,
  plan: PlanDefinition | null,
): Promise<EbookQuote> {
  const settings = pricing.ebook;
  const cur = currency.toUpperCase();
  const listPrice = settings.prices[cur] ?? 0;
  // Sticker price gates availability for everyone; the plan price only
  // re-prices an ebook that is on sale.
  const paidPlan = plan && !plan.isFree ? plan : null;
  const planPrice = paidPlan ? ebookPlanPrice(settings, paidPlan.id, cur) : null;
  const planApplied = paidPlan != null && planPrice != null && planPrice < listPrice;
  const stickerMinor = toMinorUnits(listPrice, cur);
  const memberOffMinor = planApplied ? Math.max(0, stickerMinor - toMinorUnits(planPrice, cur)) : 0;
  const base: EbookQuote = {
    enabled: settings.enabled && listPrice > 0,
    currency: cur,
    price: fromMinorUnits(stickerMinor - memberOffMinor, cur),
    listPrice,
    discountPct: 0,
    bundlePct: 0,
    memberOffMinor,
    owned: false,
    ownedFingerprint: null,
    planId: planApplied && paidPlan ? paidPlan.id : null,
    planName: planApplied && paidPlan ? paidPlan.presentation.name : null,
    included: false,
  };
  if (!base.enabled) return base;

  const memberPays = stickerMinor - memberOffMinor;
  const [ownership, hasPrint] = await Promise.all([
    ebookOwnership(uid, projectId),
    settings.printBundleDiscountPct > 0 && memberPays > 0
      ? hasPaidPrintOrder(uid, projectId)
      : Promise.resolve(false),
  ]);
  const bundlePct = hasPrint ? Math.max(0, Math.min(100, settings.printBundleDiscountPct)) : 0;
  const stacked = stackDiscounts({
    stickerMinor,
    currency: cur,
    entries: ebookPerkEntries(memberOffMinor, bundlePct, base.planName),
  });
  return {
    ...base,
    owned: ownership.owned,
    ownedFingerprint: ownership.fingerprint,
    discountPct: bundlePct,
    bundlePct,
    price: fromMinorUnits(stacked.itemsMinor, cur),
    included: planApplied && planPrice <= 0,
  };
}

/** The member price and the print bundle, as the stack takes them off the ebook sticker. */
export function ebookPerkEntries(
  memberOffMinor: number,
  bundlePct: number,
  planName: string | null,
): StackEntry[] {
  const entries: StackEntry[] = [];
  if (memberOffMinor > 0) {
    entries.push({
      source: "member",
      label: planName ? `${planName} member price` : "Member price",
      amountMinor: memberOffMinor,
    });
  }
  if (bundlePct > 0) {
    entries.push({ source: "bundle", label: "Print-owner discount", percentOff: bundlePct });
  }
  return entries;
}

export async function ownsEbook(uid: string, projectId: string): Promise<boolean> {
  const snap = await db().doc(`${downloadsCol(uid)}/${projectId}`).get();
  return snap.exists;
}

/** Ownership PLUS the fingerprint the owned copy was rendered from, if known. */
async function ebookOwnership(
  uid: string,
  projectId: string,
): Promise<{ owned: boolean; fingerprint: string | null }> {
  const snap = await db().doc(`${downloadsCol(uid)}/${projectId}`).get();
  if (!snap.exists) return { owned: false, fingerprint: null };
  const d = snap.data() as Record<string, unknown>;
  return { owned: true, fingerprint: typeof d.fingerprint === "string" ? d.fingerprint : null };
}

/**
 * Deliver a PAID ebook payment: write the owner-readable download entitlement.
 * Idempotent — re-delivery refreshes the same doc WITHOUT resetting the download
 * counter/seen state, so duplicate webhooks are harmless. The file URL is NOT
 * stored here (it stays on the admin payment doc and is served via the gated
 * link endpoint), so the raw storage URL is never exposed to the client.
 */
export async function deliverPaidEbook(paymentId: string): Promise<void> {
  const payment = await getAdminPayment(paymentId);
  if (!payment || payment.kind !== "ebook" || !payment.ebook) return;
  const { projectId, title, filePath, fileUrl, fingerprint } = payment.ebook;
  if (!projectId || !(filePath || fileUrl)) return;
  const ref = db().doc(`${downloadsCol(payment.ownerUid)}/${projectId}`);
  const snap = await ref.get();
  const existing = snap.data() as Record<string, unknown> | undefined;
  await ref.set(
    {
      id: projectId,
      type: "ebook",
      projectId,
      title,
      paymentId,
      // Which render this copy is: read on the NEXT quote to tell whether the
      // design has moved on since. Re-delivery (a free update to an existing
      // owner) overwrites this with the new fingerprint, same as `paymentId`.
      fingerprint: fingerprint ?? null,
      purchasedAt: (existing?.purchasedAt as number) ?? Date.now(),
      downloadCount: (existing?.downloadCount as number) ?? 0,
      lastDownloadedAt: (existing?.lastDownloadedAt as number) ?? null,
      seenAt: (existing?.seenAt as number) ?? null,
    },
    { merge: true },
  );
  await updatePayment({
    paymentId,
    uid: payment.ownerUid,
    event: "ebook.delivered",
  });
}

/**
 * Tell the buyer a PAID digital edition is in their Downloads, and where the
 * invoice is. Free grants and re-deliveries don't call this. Best-effort and
 * once per payment (the email dedupes on the payment id).
 */
export async function announcePaidEbook(paymentId: string): Promise<void> {
  try {
    const payment = await getAdminPayment(paymentId);
    if (!payment || payment.kind !== "ebook" || !payment.ebook?.projectId) return;
    // One email per purchase: the contract confirmation on a durable medium (§ 312f(3) BGB),
    // restating any § 356(5) consent, with the download link. Deduped per payment.
    await sendEbookPurchaseEmail({ paymentId });
  } catch (err) {
    console.warn("[ebooks] purchase email failed", paymentId, err);
  }
}

/**
 * Revoke the download entitlement granted by a now-fully-refunded ebook
 * payment. Only removes the entitlement if it still points at THIS payment —
 * a later re-purchase writes a fresh paymentId and must survive the refund of
 * the earlier one. Idempotent (deleting a missing doc is a no-op).
 */
export async function revokeRefundedEbook(paymentId: string): Promise<void> {
  const payment = await getAdminPayment(paymentId);
  if (!payment || payment.kind !== "ebook" || !payment.ebook?.projectId) return;
  const ref = db().doc(`${downloadsCol(payment.ownerUid)}/${payment.ebook.projectId}`);
  const snap = await ref.get();
  if (!snap.exists) return;
  if ((snap.data() as Record<string, unknown>).paymentId !== paymentId) return;
  await ref.delete();
  await updatePayment({ paymentId, uid: payment.ownerUid, event: "ebook.revoked" });
}

export interface DownloadContext {
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * Authorize + record a download, then return the private file URL to fetch.
 *
 * Verifies the caller owns the entitlement, appends an audit event (time, IP,
 * device) to its `events` subcollection, bumps the counter, and marks it seen.
 * Returns null when the entitlement (or its backing file) can't be found, so the
 * caller can 404 without leaking whether the id exists.
 */
export async function logDownloadAndResolveUrl(
  uid: string,
  id: string,
  ctx: DownloadContext,
): Promise<string | null> {
  const ref = db().doc(`${downloadsCol(uid)}/${id}`);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const d = snap.data() as Record<string, unknown>;

  // The file location is kept off the client-readable entitlement; resolve it
  // from the (admin-only) payment record that granted this download, then build
  // the link fresh. Deriving it per request rather than replaying a stored URL
  // is what keeps an entitlement working after the bucket or storage host
  // changes, and keeps the link revocable — clearing the object's download
  // token invalidates everything handed out before.
  const paymentId = (d.paymentId as string) ?? "";
  if (!paymentId) return null;
  const payment = await getAdminPayment(paymentId);
  if (!payment || payment.ownerUid !== uid) return null;
  const fileUrl = payment.ebook?.filePath
    ? await publicUrlForPath(payment.ebook.filePath)
    : // Entitlements granted before paths were stored carry an absolute URL.
      payment.ebook?.fileUrl ?? null;
  if (!fileUrl) return null;

  const at = Date.now();
  await ref.collection("events").add({
    at,
    ip: ctx.ip ?? null,
    userAgent: ctx.userAgent ? ctx.userAgent.slice(0, 400) : null,
  });
  await ref.set(
    {
      downloadCount: FieldValue.increment(1),
      lastDownloadedAt: at,
      seenAt: (d.seenAt as number) ?? at,
    },
    { merge: true },
  );
  return fileUrl;
}

/** Stamp `seenAt` on every not-yet-seen entitlement (clears the "new" badge). */
export async function markDownloadsSeen(uid: string): Promise<void> {
  const snap = await db().collection(downloadsCol(uid)).get();
  const now = Date.now();
  const batch = db().batch();
  let pending = 0;
  for (const doc of snap.docs) {
    if ((doc.data() as Record<string, unknown>).seenAt == null) {
      batch.set(doc.ref, { seenAt: now }, { merge: true });
      pending += 1;
    }
  }
  if (pending > 0) await batch.commit();
}
