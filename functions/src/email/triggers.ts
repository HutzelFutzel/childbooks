/**
 * Thin, best-effort trigger helpers called from the payment/gift/referral flows.
 *
 * Each wraps {@link sendTemplatedEmail} with a natural idempotency key so a
 * webhook retry (or a duplicate Stripe event) can't send the same email twice.
 * They resolve the recipient from a `uid` (via Admin Auth) unless an explicit
 * address is given. None of them throw — a failed email must never break the
 * money/reward flow that produced it.
 */
import { getAuth } from "firebase-admin/auth";
import { getLegalConfig, getSeoConfig } from "../appConfig";
import { getAdminPayment } from "../payments";
import { legalAbsoluteUrl, liveLegalLinkByRole } from "../../../books-frontend/src/core/config/legal";
import { sendTemplatedEmail, type SendTemplateResult } from "./service";

/**
 * Welcome (and, for unverified email/password signups, verify) email.
 *
 * Passing `verifyUrl` turns the primary CTA into an email-verification link (a
 * Firebase action link generated server-side — see `authRoutes.ts`). Because the
 * "resend" button must be able to re-send a FRESH link, the verify variant is
 * NOT deduped; the plain welcome variant (verified identities) dedupes on uid so
 * it's sent at most once.
 */
export async function sendWelcomeEmail(args: {
  uid?: string;
  to?: string | null;
  name?: string | null;
  verifyUrl?: string;
  /** Dedupe on uid (default true). Set false so a resend can re-send. */
  dedupe?: boolean;
}): Promise<SendTemplateResult> {
  return sendTemplatedEmail({
    templateId: "welcome",
    uid: args.uid,
    to: args.to,
    vars: { name: args.name ?? undefined, verifyUrl: args.verifyUrl },
    dedupeKey: args.dedupe === false ? undefined : args.uid,
  });
}

export async function sendOrderShippedEmail(args: {
  uid: string;
  orderRef: string;
  carrier?: string | null;
  trackingUrl?: string | null;
  /**
   * Whether this email carries tracking. The one with tracking is deduped
   * separately, so a "shipped" email sent before the carrier link existed can
   * be followed by the link.
   */
  withTracking?: boolean;
  /** Admin resend: bypass the once-per-order dedupe. */
  resend?: boolean;
}): Promise<SendTemplateResult> {
  return sendTemplatedEmail({
    templateId: "order_shipped",
    uid: args.uid,
    vars: {
      orderRef: args.orderRef,
      carrier: args.carrier ?? undefined,
      trackingUrl: args.trackingUrl ?? undefined,
    },
    // One "shipped" email per order and tracking state (the provider may re-post SHIPPED webhooks).
    dedupeKey: args.resend
      ? `shipped_${args.orderRef}_resend_${Date.now()}`
      : `shipped_${args.orderRef}${args.withTracking ? "_tracked" : ""}`,
  });
}

export async function sendOrderFailedEmail(args: {
  uid: string;
  orderRef: string;
  paymentId: string;
  /** The recipient detail the printer refused, when only the customer can fix it. */
  fix?: string;
  /** Admin resend: bypass the once-per-payment dedupe. */
  resend?: boolean;
}): Promise<SendTemplateResult> {
  return sendTemplatedEmail({
    templateId: "order_failed",
    uid: args.uid,
    vars: { orderRef: args.orderRef, ...(args.fix ? { fix: args.fix } : {}) },
    // One "problem" email per payment, even though retries exhaust over time.
    dedupeKey: args.resend ? `failed_${args.paymentId}_resend_${Date.now()}` : `failed_${args.paymentId}`,
  });
}

export async function sendOrderCancelledEmail(args: {
  uid: string;
  orderRef: string;
  /** The formatted refund, when one was issued. */
  refundAmount?: string;
  refunded: boolean;
}): Promise<SendTemplateResult> {
  return sendTemplatedEmail({
    templateId: "order_cancelled",
    uid: args.uid,
    vars: {
      orderRef: args.orderRef,
      refunded: args.refunded,
      ...(args.refundAmount ? { amount: args.refundAmount } : {}),
    },
    dedupeKey: `cancelled_${args.orderRef}`,
  });
}

export async function sendOrderConfirmationEmail(args: {
  uid: string;
  orderRef: string;
  itemLabel: string;
  orderUrl?: string;
  paymentId: string;
  /**
   * Resend a copy that was already delivered. The dedupe key normally makes the
   * email once-only; an admin resending on a customer's request opts out of it.
   */
  resend?: boolean;
}): Promise<SendTemplateResult> {
  // Printed books are personalised, so excluded from the right of withdrawal
  // (§ 312g(2) no. 1 BGB). Said in the confirmation once the EU rules are on.
  const withdrawal = await withdrawalNotice();
  return sendTemplatedEmail({
    templateId: "order_confirmation",
    uid: args.uid,
    vars: {
      orderRef: args.orderRef,
      itemLabel: args.itemLabel,
      orderUrl: args.orderUrl,
      ...(withdrawal.euMode
        ? { withdrawalExcluded: true, ...(withdrawal.url ? { withdrawalUrl: withdrawal.url } : {}) }
        : {}),
    },
    dedupeKey: args.resend ? `${args.paymentId}_resend_${Date.now()}` : args.paymentId,
  });
}

export async function sendEbookPurchasedEmail(args: {
  uid: string;
  title: string;
  paymentId: string;
}): Promise<void> {
  await sendTemplatedEmail({
    templateId: "ebook_purchased",
    uid: args.uid,
    vars: { title: args.title },
    dedupeKey: args.paymentId,
  });
}

export async function sendSparksPurchasedEmail(args: {
  uid: string;
  sparks: number;
  paymentId: string;
}): Promise<void> {
  await sendTemplatedEmail({
    templateId: "sparks_purchased",
    uid: args.uid,
    vars: { sparks: args.sparks },
    dedupeKey: args.paymentId,
  });
}

/**
 * "You've got a discount waiting" — sent when a coupon is attached to an account
 * the customer never typed anything for.
 *
 * Deduped on (uid, coupon) rather than on a timestamp, because the grant itself
 * is created at most once per pair: re-running the auto-grant sweep must not
 * re-announce a discount somebody already knows about.
 */
export async function sendCouponGrantedEmail(args: {
  uid: string;
  couponId: string;
  summary: string;
  notes?: string[];
  code?: string | null;
  endsAt?: number;
}): Promise<void> {
  await sendTemplatedEmail({
    templateId: "coupon_granted",
    uid: args.uid,
    vars: {
      summary: args.summary,
      notes: args.notes,
      code: args.code ?? undefined,
      expiresOn: args.endsAt ? formatDate(args.endsAt) : undefined,
    },
    dedupeKey: `coupon_granted_${args.uid}_${args.couponId}`,
  });
}

/**
 * "You saved X" — sent when a coupon actually comes off a settled payment.
 *
 * Deduped on the payment AND the coupon: an order that carried two coupons
 * should say so twice, while a retried webhook says so once.
 */
export async function sendCouponRedeemedEmail(args: {
  uid: string;
  summary: string;
  savedAmount: string;
  itemLabel: string;
  orderRef?: string;
  code?: string | null;
  usesLeft?: number | null;
}): Promise<void> {
  await sendTemplatedEmail({
    templateId: "coupon_redeemed",
    uid: args.uid,
    vars: {
      summary: args.summary,
      savedAmount: args.savedAmount,
      itemLabel: args.itemLabel,
      orderRef: args.orderRef,
      code: args.code ?? undefined,
      usesLeft: args.usesLeft ?? undefined,
    },
    dedupeKey: `coupon_used_${args.orderRef ?? ""}_${args.code ?? args.summary}`,
  });
}

function formatDate(at: number): string {
  return new Date(at).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export async function sendGiftPurchasedEmail(args: {
  uid: string;
  sparks: number;
  code: string;
  recipientEmail?: string | null;
  paymentId: string;
}): Promise<void> {
  await sendTemplatedEmail({
    templateId: "gift_purchased",
    uid: args.uid,
    vars: { sparks: args.sparks, code: args.code, recipientEmail: args.recipientEmail ?? undefined },
    dedupeKey: args.paymentId,
  });
}

export async function sendGiftReceivedEmail(args: {
  to: string;
  sparks: number;
  code: string;
  message?: string | null;
  senderName?: string | null;
  paymentId: string;
}): Promise<void> {
  await sendTemplatedEmail({
    templateId: "gift_received",
    to: args.to,
    vars: {
      sparks: args.sparks,
      code: args.code,
      message: args.message ?? undefined,
      senderName: args.senderName ?? undefined,
    },
    dedupeKey: `${args.paymentId}_recipient`,
  });
}

export async function sendGiftClaimedEmail(args: {
  uid: string;
  sparks: number;
  code: string;
}): Promise<void> {
  await sendTemplatedEmail({
    templateId: "gift_claimed",
    uid: args.uid,
    vars: { sparks: args.sparks },
    dedupeKey: `claim_${args.code}`,
  });
}

/**
 * The invitation email. Sent to an address that may not have an account, so the
 * recipient is an explicit `to` and the dedupe key is the invitation — one
 * invitation, one email, however many times the send path retries.
 */
export async function sendReferralInviteEmail(args: {
  to: string;
  inviterName?: string | null;
  benefit: string;
  acceptUrl: string;
  declineUrl: string;
  message?: string | null;
  expiresOn?: string | null;
  invitationId: string;
}): Promise<boolean> {
  const result = await sendTemplatedEmail({
    templateId: "referral_invite",
    to: args.to,
    vars: {
      inviterName: args.inviterName ?? undefined,
      benefit: args.benefit,
      acceptUrl: args.acceptUrl,
      declineUrl: args.declineUrl,
      message: args.message ?? undefined,
      expiresOn: args.expiresOn ?? undefined,
    },
    dedupeKey: `invite_${args.invitationId}`,
  });
  return result.ok;
}

/** The one reminder an unopened invitation ever gets. */
export async function sendReferralReminderEmail(args: {
  to: string;
  inviterName?: string | null;
  benefit: string;
  acceptUrl: string;
  declineUrl: string;
  expiresOn?: string | null;
  invitationId: string;
}): Promise<boolean> {
  const result = await sendTemplatedEmail({
    templateId: "referral_reminder",
    to: args.to,
    vars: {
      inviterName: args.inviterName ?? undefined,
      benefit: args.benefit,
      acceptUrl: args.acceptUrl,
      declineUrl: args.declineUrl,
      expiresOn: args.expiresOn ?? undefined,
    },
    dedupeKey: `reminder_${args.invitationId}`,
  });
  return result.ok;
}

/** Receipt to the inviter, so both sides know what was promised. */
export async function sendReferralInviteSentEmail(args: {
  uid: string;
  recipientEmail: string;
  benefit: string;
  inviteUrl: string;
  invitationId: string;
}): Promise<void> {
  await sendTemplatedEmail({
    templateId: "referral_invite_sent",
    uid: args.uid,
    vars: { recipientEmail: args.recipientEmail, benefit: args.benefit, inviteUrl: args.inviteUrl },
    dedupeKey: `invite_sent_${args.invitationId}`,
  });
}

export async function sendReferralAcceptedEmail(args: {
  uid: string;
  friendName?: string | null;
  benefit: string;
  pending?: string | null;
  invitationId: string;
}): Promise<void> {
  await sendTemplatedEmail({
    templateId: "referral_invite_accepted",
    uid: args.uid,
    vars: {
      friendName: args.friendName ?? undefined,
      benefit: args.benefit,
      pending: args.pending ?? undefined,
    },
    dedupeKey: `accepted_${args.invitationId}`,
  });
}

/**
 * A granted reward. `benefit` is the frozen description ("100 Sparks", "15% off
 * your next book"), and `rewardId` is the dedupe key — the same id the reward
 * document uses, so a re-run can't re-notify.
 */
export async function sendReferralRewardEmail(args: {
  uid: string;
  kind: "referrer" | "referred";
  benefit: string;
  sparks?: number;
  balance?: number;
  howToUse?: string;
  rewardId: string;
}): Promise<void> {
  await sendTemplatedEmail({
    templateId: "referral_reward",
    uid: args.uid,
    vars: {
      kind: args.kind,
      benefit: args.benefit,
      sparks: args.sparks,
      balance: args.balance,
      howToUse: args.howToUse,
    },
    dedupeKey: args.rewardId,
  });
}

export async function sendSubscriptionStartedEmail(args: {
  uid: string;
  planName: string;
  sparks?: number;
  subscriptionId: string;
}): Promise<void> {
  await sendTemplatedEmail({
    templateId: "subscription_started",
    uid: args.uid,
    vars: { planName: args.planName, sparks: args.sparks },
    dedupeKey: args.subscriptionId,
  });
}

export async function sendSubscriptionCancelledEmail(args: {
  uid: string;
  planName: string;
  endDate?: string;
  subscriptionId: string;
}): Promise<void> {
  await sendTemplatedEmail({
    templateId: "subscription_cancelled",
    uid: args.uid,
    vars: { planName: args.planName, endDate: args.endDate },
    dedupeKey: `${args.subscriptionId}_cancel`,
  });
}

/** The site origin emails link to. */
async function siteOrigin(): Promise<string> {
  try {
    const seo = await getSeoConfig();
    return (seo.siteUrl || "https://childbook.studio").replace(/\/+$/, "");
  } catch {
    return "https://childbook.studio";
  }
}

/** EU mode, and the live withdrawal notice's absolute URL (if published). */
async function withdrawalNotice(): Promise<{ euMode: boolean; url: string | null }> {
  try {
    const [legal, origin] = await Promise.all([getLegalConfig(), siteOrigin()]);
    const link = liveLegalLinkByRole(legal, "withdrawal");
    return { euMode: legal.euMode, url: link ? legalAbsoluteUrl(legal, link, origin) : null };
  } catch {
    return { euMode: false, url: null };
  }
}

function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

/** "4 Dec 2026, 14:03 UTC" — unambiguous across locales, for legal records. */
export function formatLegalTimestamp(ms: number): string {
  return `${new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }).format(new Date(ms))} UTC`;
}

/**
 * The contract confirmation for a paid ebook (§ 312f(3) BGB), restating the
 * § 356(5) BGB consent when it was given. Once per payment.
 */
export async function sendEbookPurchaseEmail(args: { paymentId: string }): Promise<SendTemplateResult> {
  const payment = await getAdminPayment(args.paymentId);
  if (!payment || payment.kind !== "ebook" || payment.amount <= 0) {
    return { ok: false, skipped: "no_recipient" };
  }
  const [origin, withdrawal] = await Promise.all([siteOrigin(), withdrawalNotice()]);
  const waiver = payment.digitalWaiver;
  return sendTemplatedEmail({
    templateId: "ebook_purchase_confirmation",
    uid: payment.ownerUid,
    vars: {
      title: payment.ebook?.title || "Your book",
      amount: formatMoney(payment.amount, payment.currency),
      paymentRef: payment.id.slice(0, 8),
      downloadsUrl: `${origin}/account/downloads`,
      ...(waiver?.accepted
        ? {
            waiverAt: formatLegalTimestamp(waiver.acceptedAt),
            waiverTextVersion: waiver.textVersion,
            ...(withdrawal.url ? { withdrawalUrl: withdrawal.url } : {}),
          }
        : {}),
    },
    dedupeKey: args.paymentId,
  });
}

/** Where the password-set link returns to once it's used (the studio, signed in). */
async function studioUrl(): Promise<string> {
  try {
    const seo = await getSeoConfig();
    const base = (seo.siteUrl || "https://childbook.studio").replace(/\/+$/, "");
    return `${base}/studio`;
  } catch {
    return "https://childbook.studio/studio";
  }
}

/**
 * Draw the book finished. One email per job: the worker can finalize the same
 * job from two paths (last task, reaper), and the dedupe key absorbs that.
 */
export async function sendBookDrawnEmail(args: {
  uid: string;
  jobId: string;
  projectId: string;
  bookTitle: string;
  drawn: number;
  missing: number;
}): Promise<void> {
  const bookUrl = `${await studioUrl()}/${encodeURIComponent(args.projectId)}/pages`;
  await sendTemplatedEmail({
    templateId: "book_drawn",
    uid: args.uid,
    vars: { bookTitle: args.bookTitle, bookUrl, drawn: args.drawn, missing: args.missing },
    dedupeKey: `book_drawn_${args.jobId}`,
  });
}

/**
 * A brand-new admin invite: generates a Firebase password-RESET action link
 * (the account was created with no password, so "reset" is really "set for
 * the first time") and sends it. Not deduped — an owner may re-send the
 * invite if it goes astray; each send is a fresh, single-use link.
 */
export async function sendAdminInviteEmail(args: {
  uid: string;
  email: string;
  inviterName?: string | null;
}): Promise<SendTemplateResult> {
  const setPasswordUrl = await getAuth()
    .generatePasswordResetLink(args.email, { url: await studioUrl() })
    .catch((err) => {
      console.warn("[email] could not generate admin-invite password link", err);
      return null;
    });
  if (!setPasswordUrl) return { ok: false, error: "Could not generate a password-set link." };
  return sendTemplatedEmail({
    templateId: "admin_invite",
    uid: args.uid,
    to: args.email,
    vars: { inviterName: args.inviterName ?? undefined, setPasswordUrl },
  });
}
