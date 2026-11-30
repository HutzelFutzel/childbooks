/**
 * Account context for a contact-form submission — the extra signal that lets a
 * human triage a message before ever opening the admin dashboard: is this a
 * real customer, are they a member, have they paid us anything, and when did
 * they last buy?
 *
 * Best-effort and READ-ONLY: any lookup failure (or a lookup that overruns the
 * budget) degrades to a short "details unavailable" line rather than blocking
 * the Slack ping. The ping is the thing a human actually sees; this is garnish.
 */
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { ensureAdmin } from "../storage";
import { money } from "../notify";
import { getPlansConfig } from "../plans";
import { resolvePlanByPriceId } from "../../../books-frontend/src/core/config/plans";

/** Payment statuses that represent real (even if since-refunded) revenue. */
const PAID_LIKE_STATUSES = new Set(["paid", "refunded", "partially_refunded"]);

/** Subscription statuses that still make someone a member (mirrors `plans.ts`). */
const MEMBER_STATUSES = new Set(["active", "trialing", "past_due"]);

/** Cap the extra lookup so a slow payments query can't stall the Slack ping. */
const LOOKUP_BUDGET_MS = 2_000;

export interface ContactMembership {
  planName: string;
  /** Stripe subscription status (active, trialing, past_due, canceled, …). */
  status: string;
  cancelAtPeriodEnd: boolean;
  /** Epoch ms the current period ends (renewal, or the end of access when canceling). */
  currentPeriodEnd: number | null;
}

export interface ContactAccountContext {
  /** A Firebase session (including a guest/anonymous one) was attached to the request. */
  signedIn: boolean;
  /** A REAL, non-anonymous account — mirrors the frontend's `signedIn` concept. */
  hasAccount: boolean;
  /** Only meaningful when `hasAccount` — a guest uid is never "verified". */
  verified: boolean;
  /** Lifetime revenue net of refunds, across every purchase kind including memberships. */
  totalRevenue: number;
  currency: string;
  /** Epoch ms of the most recent purchase, or null if the uid never paid. */
  lastPurchaseAt: number | null;
  /** Their current (or most recent) membership, null when they never subscribed. */
  membership: ContactMembership | null;
  /**
   * Lookup timed out or threw before we knew anything useful. Format as
   * "details unavailable" rather than inventing a guest/zero-revenue line.
   */
  incomplete?: boolean;
}

const NOT_SIGNED_IN: ContactAccountContext = {
  signedIn: false,
  hasAccount: false,
  verified: false,
  totalRevenue: 0,
  currency: "USD",
  lastPurchaseAt: null,
  membership: null,
};

const SIGNED_IN_UNKNOWN: ContactAccountContext = {
  signedIn: true,
  hasAccount: false,
  verified: false,
  totalRevenue: 0,
  currency: "USD",
  lastPurchaseAt: null,
  membership: null,
  incomplete: true,
};

/** Firestore Timestamp → epoch ms (payment docs store `createdAt` as a Timestamp). */
function tsToMs(v: unknown): number | null {
  if (v && typeof v === "object" && typeof (v as { toMillis?: () => number }).toMillis === "function") {
    return (v as { toMillis: () => number }).toMillis();
  }
  return typeof v === "number" ? v : null;
}

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    p.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

/**
 * Revenue from the `lifetime` rollup the finance stream keeps on the profile
 * (see `finance.ts`). Profiles written before that rollup existed fall back to
 * summing `payments` — which never held memberships, so it under-reports them.
 */
async function lookupRevenue(
  uid: string,
): Promise<Pick<ContactAccountContext, "totalRevenue" | "currency" | "lastPurchaseAt">> {
  const profile = await getFirestore().doc(`users/${uid}`).get();
  const lifetime = (profile.get("lifetime") ?? {}) as Record<string, unknown>;
  if (typeof lifetime.revenueUsd === "number") {
    return {
      totalRevenue: lifetime.revenueUsd,
      currency: "USD",
      lastPurchaseAt: typeof lifetime.lastPurchaseAt === "number" ? lifetime.lastPurchaseAt : null,
    };
  }

  let totalRevenue = 0;
  let currency = "USD";
  let lastPurchaseAt: number | null = null;
  const snap = await getFirestore().collection("payments").where("ownerUid", "==", uid).limit(500).get();
  let sawCurrency = false;
  for (const doc of snap.docs) {
    const d = doc.data() as Record<string, unknown>;
    if (!PAID_LIKE_STATUSES.has(typeof d.status === "string" ? d.status : "") || d.testOrder === true) continue;
    totalRevenue += typeof d.amount === "number" ? d.amount : 0;
    if (!sawCurrency && typeof d.currency === "string" && d.currency) {
      currency = d.currency.toUpperCase();
      sawCurrency = true;
    }
    const at = tsToMs(d.createdAt);
    if (at != null && (lastPurchaseAt == null || at > lastPurchaseAt)) lastPurchaseAt = at;
  }
  return { totalRevenue, currency, lastPurchaseAt };
}

/** The live membership if there is one, else the one that ended most recently. */
async function lookupMembership(uid: string): Promise<ContactMembership | null> {
  const snap = await getFirestore().collection(`users/${uid}/subscriptions`).get();
  const subs = snap.docs.map((d) => d.data() as Record<string, unknown>);
  if (subs.length === 0) return null;
  const periodEnd = (s: Record<string, unknown>) =>
    typeof s.currentPeriodEnd === "number" ? s.currentPeriodEnd : 0;
  const sub =
    subs.find((s) => MEMBER_STATUSES.has(String(s.status))) ??
    [...subs].sort((a, b) => periodEnd(b) - periodEnd(a))[0];
  const priceId = typeof sub.priceId === "string" ? sub.priceId : null;
  const plan = resolvePlanByPriceId(await getPlansConfig(), priceId);
  return {
    planName: plan?.presentation.name || "Membership",
    status: typeof sub.status === "string" ? sub.status : "unknown",
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd === true,
    currentPeriodEnd: periodEnd(sub) || null,
  };
}

async function lookupAccount(uid: string): Promise<ContactAccountContext> {
  ensureAdmin();

  let hasAccount = false;
  let verified = false;
  try {
    const user = await getAuth().getUser(uid);
    // Mirrors `isAnonymousUid` (auth.ts): no linked provider ⇒ guest session.
    hasAccount = user.providerData.length > 0;
    verified = hasAccount && user.emailVerified === true;
  } catch {
    // Auth user missing/unreachable — still report signedIn=true from the valid
    // token that got us here; account/verified stay conservatively false.
  }

  const [revenue, membership] = await Promise.all([
    // Degrade to zero revenue / no membership — a lookup hiccup shouldn't block the ping.
    lookupRevenue(uid).catch(() => ({ totalRevenue: 0, currency: "USD", lastPurchaseAt: null })),
    lookupMembership(uid).catch(() => null),
  ]);

  return { signedIn: true, hasAccount, verified, ...revenue, membership };
}

/** Best-effort account + lifetime-revenue lookup for a uid. Never throws. */
export async function contactAccountContext(
  uid: string | null | undefined,
): Promise<ContactAccountContext> {
  if (!uid) return NOT_SIGNED_IN;
  try {
    return await withTimeout(lookupAccount(uid), LOOKUP_BUDGET_MS, SIGNED_IN_UNKNOWN);
  } catch {
    return SIGNED_IN_UNKNOWN;
  }
}

function shortDate(ms: number): string {
  return new Date(ms).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

function formatMembership(m: ContactMembership): string {
  const until = m.currentPeriodEnd ? shortDate(m.currentPeriodEnd) : null;
  if (m.status === "past_due") return `⭐ ${m.planName} · payment past due`;
  if (m.status === "active" || m.status === "trialing") {
    const kind = m.status === "trialing" ? "trial" : "member";
    if (!until) return `⭐ ${m.planName} ${kind}`;
    return `⭐ ${m.planName} ${kind} · ${m.cancelAtPeriodEnd ? "cancels" : "renews"} ${until}`;
  }
  return `⭐ former ${m.planName} member (${m.status})`;
}

/** One Slack line summarizing account status, membership, lifetime spend, and recency. */
export function formatAccountLine(ctx: ContactAccountContext): string {
  if (ctx.incomplete) return "👤 signed in · 💰 details unavailable";
  const account = !ctx.signedIn
    ? "not signed in"
    : !ctx.hasAccount
      ? "guest (anonymous session)"
      : ctx.verified
        ? "registered · verified"
        : "registered · unverified";
  const last = ctx.lastPurchaseAt ? shortDate(ctx.lastPurchaseAt) : "never";
  const membership = ctx.membership ? ` · ${formatMembership(ctx.membership)}` : "";
  return `👤 ${account}${membership} · 💰 ${money(ctx.totalRevenue, ctx.currency)} lifetime · 🛒 last purchase ${last}`;
}
