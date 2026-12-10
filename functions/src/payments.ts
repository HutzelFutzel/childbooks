/**
 * Payment persistence — the source of truth for Stripe payments + subscriptions.
 *
 * Mirrors the dual-record pattern used for orders:
 *   - `payments/{paymentId}` — ADMIN/internal record. Denied to clients; holds the
 *     Stripe ids, the buyer uid, the fulfillment plan (so the webhook can place the
 *     print order AFTER payment), fees/net, and the raw event trail.
 *   - `users/{uid}/payments/{paymentId}` — NEUTRAL, user-facing record (readable by
 *     its owner via `users/{uid}/**`). Powers the in-app receipts/history. No
 *     provider identity, no fulfillment internals.
 *
 * Subscriptions follow the same split under `subscriptions/{id}` +
 * `users/{uid}/subscriptions/{id}`.
 *
 * `paymentId` is our OWN id (a uuid), stable across the session → payment_intent →
 * charge lifecycle, so every webhook can find the record by the `paymentId` we
 * stamp into Checkout Session metadata.
 */
import { getFirestore, FieldValue, type Query } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
import { toUsd } from "./finance";
import { normalizeCountry, UNKNOWN_COUNTRY } from "../../books-frontend/src/core/analytics/markets";
import type { BillingEnv } from "../../books-frontend/src/core/config/plans";
import type { OrderDraft } from "../../books-frontend/src/core/fulfillment/types";
import type { DocumentRequest } from "./renders";
import type { DigitalWaiverConsent } from "../../books-frontend/src/core/config/consumerLaw";

function db() {
  ensureAdmin();
  return getFirestore();
}

/** Longer than the HTTPS function timeout; safe point to reclaim a dead worker. */
const FULFILLMENT_CLAIM_LEASE_MS = 10 * 60_000;

/** Recursively drop `undefined` (Firestore rejects it). */
function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => stripUndefined(v)) as unknown as T;
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = stripUndefined(v);
    }
    return out as T;
  }
  return value;
}

export type PaymentStatus =
  | "pending" // session created, not yet paid
  | "paid" // funds captured
  | "failed" // payment failed / session expired
  | "refunded" // fully refunded
  | "partially_refunded"; // partial refund

export type PaymentKind = "order" | "subscription" | "sparkPack" | "sparkGift" | "ebook";

/**
 * How far a PAID print order has got towards the print provider — the one part
 * of fulfillment the customer can see.
 *
 * Placement happens in a webhook and can fail after the money is taken, so
 * "paid" alone is not enough to tell somebody what's happening to their book.
 * `retrying` is deliberately distinct from `failed`: the sweep is still working
 * on it and there is nothing for the customer to do yet.
 */
export type FulfillmentState = "pending" | "placing" | "placed" | "retrying" | "failed";

/**
 * What the webhook needs to deliver a purchased ebook AFTER payment: where the
 * already-uploaded PDF lives plus the project it belongs to. Stored on the
 * admin payment doc only; once the payment settles the buyer gets a
 * `users/{uid}/downloads/{projectId}` entitlement and fetches the file through
 * the gated download-link endpoint (the location stays off the client doc).
 */
export interface EbookFulfillment {
  projectId: string;
  title: string;
  /**
   * Storage OBJECT PATH of the PDF. The download link is rebuilt from this on
   * every request (`publicUrlForPath`), which is what keeps an entitlement
   * valid across a bucket or host change and keeps the link revocable — delete
   * the object's download token and every previously handed-out URL dies.
   */
  filePath?: string;
  /**
   * Absolute download URL, as written by ebook payments made BEFORE `filePath`
   * existed. Read-only fallback: never set on new payments, because a stored
   * absolute URL outlives the hostname it was built from.
   */
  fileUrl?: string;
  /**
   * Content fingerprint (see `core/print/fingerprint`) the PDF was rendered
   * from, if known. Carried onto the download entitlement at delivery time so
   * a later visit can tell whether the book's design has moved on since this
   * copy was made — without it, an owned ebook can only ever be re-served,
   * never refreshed.
   */
  fingerprint?: string | null;
}

/**
 * The plan needed to fulfill an order AFTER payment. Built at checkout (assets
 * already uploaded → hosted URLs), persisted on the admin payment doc, and read
 * by the webhook to place the print order. No binary blobs (URLs only).
 */
export interface FulfillmentPlan {
  /**
   * The provider package id that actually prints — the format's base SKU with
   * the customer's variant composed in. Lookup of the catalog product uses
   * trim+binding equality against this, not string equality.
   */
  productSku: string;
  /**
   * Domain variant the customer chose (`premium-colour` / …). Optional on
   * orders placed before variants existed; derive from `productSku` when absent.
   */
  variant?: { print: string; paper: string; finish: string; linen?: string; foil?: string } | null;
  copies: number;
  shippingMethod: string;
  destinationCountry: string;
  currency: string;
  pageCount: number;
  merchantReference?: string | null;
  recipient: {
    name: string;
    email?: string | null;
    phoneNumber?: string | null;
    address: {
      line1: string;
      line2?: string | null;
      townOrCity: string;
      stateOrCounty?: string | null;
      postalOrZipCode: string;
      countryCode: string;
      /**
       * The recipient's own tax id, where customs demands one (Brazil CPF/CNPJ,
       * Chile RUT, Mexico RFC). Persisted because the print job is created from
       * this plan AFTER payment: checkout refuses the order without it, so
       * dropping it here charged the customer and then failed the print job on a
       * field they had already supplied.
       */
      taxId?: string | null;
    };
  };
  /**
   * Public URLs of the print-ready files. Empty at checkout when the book had
   * not been rendered yet: print preparation renders it after payment (from
   * `printPrep.documents`) and fills these in once the files pass the check.
   */
  sourceFileUrls: { interior?: string; cover?: string };
  /**
   * Where the checkout's files came from, when they came from the server render
   * cache — what print preparation needs to rebuild them at print resolution.
   * Absent for files that came from anywhere else (those are placed as they are).
   */
  printPrep?: {
    fingerprint: string;
    interiorKey: string;
    coverKey: string;
    /** Interior page count the order was checked against (padding included). */
    pages: number;
    printSku: string;
    baseSku: string;
    /** The book as paid for (see `orderSnapshots`); every render for this order reads it. */
    snapshotId?: string | null;
    /** What to render after payment when the files didn't exist at checkout (interior, cover). */
    documents?: DocumentRequest[] | null;
  } | null;
  /**
   * What the customer decided when the carrier suggested a different version of
   * the address: took the carrier's, or deliberately kept their own. Null when
   * no correction was on offer. Kept so a correction showing up after placement
   * can be told apart from one the customer already weighed — and so support can
   * see what they chose.
   */
  addressChoice?: "suggested" | "entered" | null;
  /**
   * The CONFIGURED cost estimate captured at checkout time (from the product's
   * cost table / live shipping quote via `computeMargin`). Stamped here so the
   * finance stream can compare "what the admin thinks it costs" against what
   * the print provider actually charges — the drift signal that keeps the cost
   * table (and with it the discount planner's numbers) honest.
   */
  estimatedCost?: {
    /** production + shipping, in `currency`. */
    amount: number;
    production: number;
    shipping: number;
    currency: string;
    /** Whether the shipping part came from a live provider quote or the table. */
    shippingSource: "live" | "table";
    /**
     * Whether the production part came from a live provider quote or the table.
     * Optional: orders placed before this was recorded have no value.
     */
    productionSource?: "live" | "table";
  } | null;
  /** Spine foil lines for a linen-wrap book, already fit to the provider's limits. */
  foilStamp?: { title: string; author?: string } | null;
  /**
   * Every version of the book on the order, when there is more than one (a
   * hardcover and a paperback). They print and ship as ONE job. When present it
   * is authoritative; the top-level SKU, variant, copies, pages, files, print
   * preparation and foil then repeat the first version, so a reader that only
   * knows single-version orders still sees a real book rather than nothing.
   * Single-version orders leave it out. Read {@link planItems}.
   */
  items?: FulfillmentPlanItem[] | null;
}

/** One version of the book on an order. */
export interface FulfillmentPlanItem {
  productSku: string;
  variant?: FulfillmentPlan["variant"];
  copies: number;
  pageCount: number;
  sourceFileUrls: { interior?: string; cover?: string };
  printPrep?: FulfillmentPlan["printPrep"];
  foilStamp?: FulfillmentPlan["foilStamp"];
}

/** The versions on an order, whichever shape its plan was written in. */
export function planItems(plan: FulfillmentPlan): FulfillmentPlanItem[] {
  if (plan.items && plan.items.length > 0) return plan.items;
  return [
    {
      productSku: plan.productSku,
      variant: plan.variant ?? null,
      copies: plan.copies,
      pageCount: plan.pageCount,
      sourceFileUrls: plan.sourceFileUrls,
      printPrep: plan.printPrep ?? null,
      foilStamp: plan.foilStamp ?? null,
    },
  ];
}

/** Every copy on the order, across its versions. */
export function planCopies(plan: FulfillmentPlan): number {
  return planItems(plan).reduce((sum, item) => sum + item.copies, 0);
}

/**
 * Convert between the order draft's recipient and the plan's stored copy.
 *
 * The two shapes differ only in how they spell "absent" — `undefined` in the
 * domain type, `null` in Firestore — so these used to be written out
 * field-by-field at each of the three crossings. That is how `taxId` came to be
 * silently dropped on all three: a new address field is invisible to a
 * hand-copied literal, and the loss only surfaced after payment, when the print
 * job was rejected for a field the customer had actually entered. Spreading the
 * address means the next field added is carried by default.
 */
export function planRecipient(recipient: OrderDraft["recipient"]): FulfillmentPlan["recipient"] {
  const { line2, stateOrCounty, taxId, ...address } = recipient.address;
  return {
    name: recipient.name,
    email: recipient.email ?? null,
    phoneNumber: recipient.phoneNumber ?? null,
    address: {
      ...address,
      line2: line2 ?? null,
      stateOrCounty: stateOrCounty ?? null,
      taxId: taxId ?? null,
    },
  };
}

/** The inverse of {@link planRecipient}, for replaying a stored plan. */
export function draftRecipient(recipient: FulfillmentPlan["recipient"]): OrderDraft["recipient"] {
  const { line2, stateOrCounty, taxId, ...address } = recipient.address;
  return {
    name: recipient.name,
    email: recipient.email ?? undefined,
    phoneNumber: recipient.phoneNumber ?? undefined,
    address: {
      ...address,
      line2: line2 ?? undefined,
      stateOrCounty: stateOrCounty ?? undefined,
      taxId: taxId ?? undefined,
    },
  };
}

export interface CreatePendingPaymentArgs {
  paymentId: string;
  uid: string;
  kind: PaymentKind;
  /** Major-unit amount (e.g. 24.99), best-effort estimate before Stripe confirms. */
  amount: number;
  currency: string;
  description: string;
  /** Null for zero-amount grants (e.g. plan-included ebooks) with no Stripe session. */
  stripeSessionId: string | null;
  stripeCustomerId?: string | null;
  /** Present for `order` payments — drives fulfillment after payment. */
  fulfillment?: FulfillmentPlan | null;
  /** Present for `ebook` payments — drives digital delivery after payment. */
  ebook?: EbookFulfillment | null;
  /**
   * The buyer's § 356(5) BGB consent to immediate delivery of digital content,
   * when given at checkout. On BOTH copies: the buyer's order page and the
   * withdrawal function read it, and it is the trader's proof of consent.
   */
  digitalWaiver?: DigitalWaiverConsent | null;
  /** Free-form item summary for admin/user display. */
  items?: { label: string; amount: number; quantity: number }[];
  /**
   * Coarse form factor / OS the checkout was STARTED on, read from the request
   * headers (see `geo.ts:deviceFactsFromHeaders`).
   *
   * Stamped here rather than derived later because this is the only moment the
   * information exists: the webhook that settles the payment arrives from Stripe,
   * carrying Stripe's user-agent, not the buyer's. Admin record only — the buyer's
   * own copy has no use for it.
   */
  device?: string | null;
  deviceOs?: string | null;
  /**
   * The quote this payment was priced from, in minor units. Stored on the admin
   * record so the webhook can prove Stripe took exactly what the customer was
   * shown — and raise an alert, rather than say nothing, when it did not.
   */
  quote?: PaymentQuoteRecord | null;
  /**
   * An admin's test order: no Stripe session, nothing charged, never sent to the
   * printer. On both copies, so the buyer's own order page can say so.
   */
  testOrder?: boolean;
}

/**
 * The quote a payment was priced from, as the webhook later checks it. For a
 * print order the total and tax are exact. For a digital purchase whose tax is
 * left to Stripe's payment page (`taxDeferred`), only the part before tax is.
 */
export interface PaymentQuoteRecord {
  id: string;
  totalMinor: number;
  taxMinor: number;
  discountMinor: number;
  subtotalMinor?: number;
  taxBehavior?: "inclusive" | "exclusive";
  taxDeferred?: boolean;
}

/** Write the pending admin + user records for a freshly-created Checkout Session. */
export async function createPendingPayment(args: CreatePendingPaymentArgs): Promise<void> {
  const now = FieldValue.serverTimestamp();
  const currency = args.currency.toUpperCase();

  const userDoc = stripUndefined({
    id: args.paymentId,
    kind: args.kind,
    status: "pending" as PaymentStatus,
    amount: args.amount,
    currency,
    description: args.description,
    items: args.items ?? [],
    receiptUrl: null,
    // Our invoice for the sale, once issued (see `invoices/store.ts`), and any
    // credit notes against it. The PDFs are only served through the
    // authenticated `/account/...` routes, never linked from here.
    invoiceNumber: null,
    creditNoteNumbers: [],
    refundedAmount: 0,
    orderId: null,
    // Only print orders have a fulfillment leg to report on; for everything else
    // "paid" is the whole story and an always-pending field would just confuse.
    ...(args.kind === "order"
      ? { fulfillmentState: "pending" as FulfillmentState, fulfillmentIssue: null }
      : {}),
    ...(args.testOrder ? { testOrder: true } : {}),
    ...(args.digitalWaiver ? { digitalWaiver: args.digitalWaiver } : {}),
    createdAt: now,
    updatedAt: now,
  });

  const adminDoc = stripUndefined({
    ...userDoc,
    ownerUid: args.uid,
    stripeSessionId: args.stripeSessionId,
    stripeCustomerId: args.stripeCustomerId ?? null,
    stripePaymentIntentId: null,
    stripeChargeId: null,
    feeAmount: null,
    netAmount: null,
    fulfillment: args.fulfillment ?? null,
    ebook: args.ebook ?? null,
    ...(args.quote ? { quote: args.quote } : {}),
    // Omitted rather than nulled when unreadable, so "no device recorded" and
    // "recorded as unknown" stay distinguishable in the device analytics.
    ...(args.device && args.device !== "unknown"
      ? { device: args.device, deviceOs: args.deviceOs ?? null }
      : {}),
    events: [{ at: Date.now(), type: "checkout.created" }],
  });

  await Promise.all([
    db().doc(`payments/${args.paymentId}`).set(adminDoc, { merge: true }),
    db().doc(`users/${args.uid}/payments/${args.paymentId}`).set(userDoc, { merge: true }),
  ]);
}

export interface AdminPaymentRecord {
  id: string;
  ownerUid: string;
  kind: PaymentKind;
  status: PaymentStatus;
  amount: number;
  currency: string;
  description: string;
  feeAmount: number | null;
  refundedAmount: number;
  stripePaymentIntentId: string | null;
  stripeChargeId: string | null;
  stripeCustomerId: string | null;
  /** A Stripe invoice for this sale (memberships; sales before our own invoicing). */
  stripeInvoiceId: string | null;
  /** The Checkout Session the buyer paid through (what invoices are built from). */
  stripeSessionId: string | null;
  /** Our own invoice for this sale, once issued (see `invoices/`). */
  invoiceNumber: string | null;
  /** Credit notes issued against that invoice, oldest first. */
  creditNoteNumbers: string[];
  orderId: string | null;
  fulfillment: FulfillmentPlan | null;
  ebook: EbookFulfillment | null;
  /** § 356(5) BGB consent recorded at checkout (ebooks), if any. */
  digitalWaiver: DigitalWaiverConsent | null;
  /** Set once the buyer withdrew from the contract (§ 356a BGB). */
  withdrawal: PaymentWithdrawal | null;
  /** When checkout started (≈ contract conclusion), ms; null if unreadable. */
  createdAtMs: number | null;
  /** Form factor checkout was started on, or null for pre-capture payments. */
  device: string | null;
  /** Retry bookkeeping for paid orders whose print placement failed. */
  fulfillmentAttempts: number;
  fulfillmentFailedAt: number | null;
  /** The payment's own view of how far placement got. */
  fulfillmentState: FulfillmentState | null;
  /** The last placement/rejection error, admin-side only. */
  lastFulfillmentError: string | null;
  /** Print jobs the provider accepted and then killed (the replacement trail). */
  rejectedOrderIds: string[];
  /** When Stripe first told us the payment settled (epoch ms), if recorded. */
  paidAt: number | null;
  /** The files the printer was actually given, when they differ from the plan's (print-resolution ones). */
  placedFileUrls: { interior?: string; cover?: string } | null;
  /** Every version's placed files, in order, for an order of several versions (`placedFileUrls` is the first's). */
  placedItemFileUrls: { interior?: string; cover?: string }[] | null;
  /** An admin's test order — see {@link CreatePendingPaymentArgs.testOrder}. */
  testOrder: boolean;
}

/** Fetch the admin payment record (with the fulfillment plan) by our id. */
/** A buyer's withdrawal from the contract (§ 356a BGB), as stamped on the payment. */
export interface PaymentWithdrawal {
  /** Server time the declaration was received, ms. */
  requestedAt: number;
  /** `contractDeclarations/{id}`, the declaration's own record. */
  declarationId: string;
  /** Whether support has refunded it yet. */
  refunded: boolean;
}

function timestampMs(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (value && typeof (value as { toMillis?: unknown }).toMillis === "function") {
    try {
      return (value as { toMillis: () => number }).toMillis();
    } catch {
      return null;
    }
  }
  return null;
}

export async function getAdminPayment(paymentId: string): Promise<AdminPaymentRecord | null> {
  const snap = await db().doc(`payments/${paymentId}`).get();
  if (!snap.exists) return null;
  const d = snap.data() as Record<string, unknown>;
  return {
    id: paymentId,
    ownerUid: (d.ownerUid as string) ?? "",
    kind: (d.kind as PaymentKind) ?? "order",
    status: (d.status as PaymentStatus) ?? "pending",
    amount: (d.amount as number) ?? 0,
    currency: (d.currency as string) ?? "USD",
    description: typeof d.description === "string" ? d.description : "",
    feeAmount: (d.feeAmount as number) ?? null,
    refundedAmount: (d.refundedAmount as number) ?? 0,
    stripePaymentIntentId: (d.stripePaymentIntentId as string) ?? null,
    stripeChargeId: (d.stripeChargeId as string) ?? null,
    stripeCustomerId: (d.stripeCustomerId as string) ?? null,
    stripeInvoiceId: typeof d.stripeInvoiceId === "string" ? d.stripeInvoiceId : null,
    stripeSessionId: typeof d.stripeSessionId === "string" ? d.stripeSessionId : null,
    invoiceNumber: typeof d.invoiceNumber === "string" ? d.invoiceNumber : null,
    creditNoteNumbers: Array.isArray(d.creditNoteNumbers)
      ? (d.creditNoteNumbers as unknown[]).filter((x): x is string => typeof x === "string")
      : [],
    orderId: (d.orderId as string) ?? null,
    fulfillment: (d.fulfillment as FulfillmentPlan) ?? null,
    ebook: (d.ebook as EbookFulfillment) ?? null,
    digitalWaiver: (d.digitalWaiver as DigitalWaiverConsent) ?? null,
    withdrawal: (d.withdrawal as PaymentWithdrawal) ?? null,
    createdAtMs: timestampMs(d.createdAt),
    device: typeof d.device === "string" ? d.device : null,
    fulfillmentAttempts: (d.fulfillmentAttempts as number) ?? 0,
    fulfillmentFailedAt: (d.fulfillmentFailedAt as number) ?? null,
    fulfillmentState: (d.fulfillmentState as FulfillmentState) ?? null,
    lastFulfillmentError: typeof d.lastFulfillmentError === "string" ? d.lastFulfillmentError : null,
    rejectedOrderIds: Array.isArray(d.rejectedOrderIds)
      ? (d.rejectedOrderIds as unknown[]).filter((x): x is string => typeof x === "string")
      : [],
    paidAt: paidAtFromEvents(d.events),
    placedFileUrls:
      d.placedFileUrls && typeof d.placedFileUrls === "object"
        ? (d.placedFileUrls as { interior?: string; cover?: string })
        : null,
    placedItemFileUrls: Array.isArray(d.placedItemFileUrls)
      ? (d.placedItemFileUrls as { interior?: string; cover?: string }[])
      : null,
    testOrder: d.testOrder === true,
  };
}

/** What a test order records instead of Stripe's settlement. */
export const TEST_ORDER_PAID_EVENT = "test_order.paid";

/** The first time a settlement event was recorded on the payment's event trail. */
function paidAtFromEvents(events: unknown): number | null {
  if (!Array.isArray(events)) return null;
  let first: number | null = null;
  for (const e of events as { at?: unknown; type?: unknown }[]) {
    if (
      (e?.type === "checkout.session.completed" ||
        e?.type === "payment_intent.succeeded" ||
        e?.type === TEST_ORDER_PAID_EVENT) &&
      typeof e.at === "number" &&
      (first === null || e.at < first)
    ) {
      first = e.at;
    }
  }
  return first;
}

/**
 * Record a failed fulfillment attempt on the admin payment doc (retry state).
 * Clears the fulfillment claim so the scheduled retry can claim it again.
 *
 * Also mirrors a NEUTRAL state onto the buyer's own copy. The raw `error` is a
 * provider diagnosis and stays admin-side; the customer gets a state and, once
 * retries are spent, a message they can act on. Before this, a paid order whose
 * placement failed looked identical to one on its way to the press.
 */
export async function markFulfillmentFailed(args: {
  paymentId: string;
  uid: string;
  error: string;
  /** True once the retry budget is spent — the customer needs to hear from us. */
  exhausted: boolean;
  /** The recipient detail the printer refused ("phone number"), when only the customer can fix it. */
  customerFix?: string | null;
}): Promise<void> {
  const now = Date.now();
  await Promise.all([
    db()
      .doc(`payments/${args.paymentId}`)
      .set(
        {
          fulfillmentAttempts: FieldValue.increment(1),
          fulfillmentFailedAt: now,
          lastFulfillmentError: args.error.slice(0, 1000),
          fulfillmentClaimedAt: FieldValue.delete(),
          fulfillmentState: args.exhausted ? "failed" : "retrying",
          events: FieldValue.arrayUnion({ at: now, type: "fulfillment.failed" }),
        },
        { merge: true },
      ),
    args.uid
      ? db()
          .doc(`users/${args.uid}/payments/${args.paymentId}`)
          .set(
            {
              fulfillmentState: args.exhausted ? "failed" : "retrying",
              fulfillmentIssue: !args.exhausted
                ? null
                : args.customerFix
                  ? `Our print partner couldn't accept the ${args.customerFix} on this order. ` +
                    `We've emailed you — reply with the correct ${args.customerFix} and we'll send your book to print. ` +
                    "You won't be charged again."
                  : "We couldn't send this book to the press. Our team is on it — " +
                    "we'll email you, and you won't be charged twice.",
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          )
      : Promise.resolve(),
  ]);
}

/** Recipient fields an operator may correct after payment. The country is fixed: it priced the order. */
export interface RecipientCorrection {
  name?: string;
  email?: string;
  phoneNumber?: string;
  line1?: string;
  line2?: string;
  townOrCity?: string;
  stateOrCounty?: string;
  postalOrZipCode?: string;
  taxId?: string;
}

/**
 * Correct the stored recipient of a paid order — what the printer refused, as
 * supplied by the customer. Only the given fields change; an empty string clears
 * an optional one.
 */
export async function correctFulfillmentRecipient(paymentId: string, fix: RecipientCorrection): Promise<void> {
  const field: Record<keyof RecipientCorrection, string> = {
    name: "fulfillment.recipient.name",
    email: "fulfillment.recipient.email",
    phoneNumber: "fulfillment.recipient.phoneNumber",
    line1: "fulfillment.recipient.address.line1",
    line2: "fulfillment.recipient.address.line2",
    townOrCity: "fulfillment.recipient.address.townOrCity",
    stateOrCounty: "fulfillment.recipient.address.stateOrCounty",
    postalOrZipCode: "fulfillment.recipient.address.postalOrZipCode",
    taxId: "fulfillment.recipient.address.taxId",
  };
  const update: Record<string, unknown> = {};
  for (const [key, path] of Object.entries(field) as [keyof RecipientCorrection, string][]) {
    const value = fix[key];
    if (value === undefined) continue;
    update[path] = value.trim() || null;
  }
  if (Object.keys(update).length === 0) return;
  update.events = FieldValue.arrayUnion({ at: Date.now(), type: "fulfillment.recipient_corrected" });
  await db().doc(`payments/${paymentId}`).update(update);
}

/**
 * An order canceled for good from the admin. Stops every automatic placement
 * (the retry sweep only looks at "retrying") and tells the customer in their own
 * order view, ahead of the refund webhook.
 */
export async function markFulfillmentCancelled(args: { paymentId: string; uid: string; refunded: boolean }): Promise<void> {
  const now = Date.now();
  await Promise.all([
    db()
      .doc(`payments/${args.paymentId}`)
      .set(
        {
          fulfillmentState: "failed",
          fulfillmentClaimedAt: FieldValue.delete(),
          events: FieldValue.arrayUnion({ at: now, type: "fulfillment.cancelled" }),
        },
        { merge: true },
      ),
    args.uid
      ? db()
          .doc(`users/${args.uid}/payments/${args.paymentId}`)
          .set(
            {
              fulfillmentState: "failed",
              fulfillmentIssue: args.refunded
                ? "This order was canceled and refunded in full. Refunds usually show on your statement within 5–10 days."
                : "This order was canceled. Our team will email you about a reprint or a refund.",
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          )
      : Promise.resolve(),
  ]);
}

/**
 * Give a stuck order a fresh start from the admin: clear the failure bookkeeping
 * so the next placement attempt is allowed, and the retry sweep sees a normal
 * order again. Does NOT place anything itself.
 */
export async function rearmFulfillment(paymentId: string, uid: string): Promise<void> {
  const now = Date.now();
  await Promise.all([
    db()
      .doc(`payments/${paymentId}`)
      .set(
        {
          fulfillmentAttempts: 0,
          fulfillmentFailedAt: FieldValue.delete(),
          fulfillmentClaimedAt: FieldValue.delete(),
          fulfillmentState: "retrying",
          events: FieldValue.arrayUnion({ at: now, type: "fulfillment.rearmed" }),
        },
        { merge: true },
      ),
    uid
      ? db()
          .doc(`users/${uid}/payments/${paymentId}`)
          .set(
            { fulfillmentState: "retrying", fulfillmentIssue: null, updatedAt: FieldValue.serverTimestamp() },
            { merge: true },
          )
      : Promise.resolve(),
  ]);
}

/**
 * The provider ACCEPTED a print job and then rejected it — bad print file, a
 * destination it won't serve, a package it won't make. The customer has paid and
 * nothing is being printed.
 *
 * This is a different shape of failure from {@link markFulfillmentFailed}: there
 * the order never reached the provider, so the retry sweep could simply try
 * again. Here a job id exists and `orderId` is set, which is precisely what the
 * sweep (and {@link claimFulfillment}) treat as "done" — so a rejection was
 * terminal and, worse, silent. Moving the dead job id aside re-arms the same
 * bounded machinery instead of inventing a parallel one.
 *
 * The rejected order document is left intact: it's what happened, and support
 * needs it. `supersededOrderIds` keeps the trail.
 */
export async function markFulfillmentRejected(args: {
  paymentId: string;
  uid: string;
  /** The provider job that was rejected. */
  orderId: string;
  /** The provider's reason (admin-only; the customer gets neutral wording). */
  reason: string;
  /**
   * Whether to re-arm the retry sweep. False for failures a retry can't fix, or
   * where we can't be sure nothing was produced — those wait for a human.
   */
  replace: boolean;
  /** True once the retry budget is spent. */
  exhausted: boolean;
}): Promise<void> {
  const now = Date.now();
  const state: FulfillmentState = args.exhausted || !args.replace ? "failed" : "retrying";
  const adminPatch: Record<string, unknown> = {
    fulfillmentState: state,
    lastFulfillmentError: args.reason.slice(0, 1000),
    rejectedOrderIds: FieldValue.arrayUnion(args.orderId),
    events: FieldValue.arrayUnion({ at: now, type: "fulfillment.rejected" }),
  };
  if (args.replace && !args.exhausted) {
    adminPatch.fulfillmentAttempts = FieldValue.increment(1);
    adminPatch.fulfillmentFailedAt = now;
    // Both of these are "already fulfilled" signals. Clearing them is what lets
    // the sweep pick this payment up again; `rejectedOrderIds` above preserves
    // the link to the job that died.
    adminPatch.orderId = FieldValue.delete();
    adminPatch.fulfillmentClaimedAt = FieldValue.delete();
    adminPatch.supersededOrderIds = FieldValue.arrayUnion(args.orderId);
  }

  await Promise.all([
    db().doc(`payments/${args.paymentId}`).set(adminPatch, { merge: true }),
    args.uid
      ? db()
          .doc(`users/${args.uid}/payments/${args.paymentId}`)
          .set(
            {
              fulfillmentState: state,
              // Never the provider's words — they name our supplier and mean
              // nothing to a customer. What they need is what we're doing about it.
              fulfillmentIssue:
                state === "retrying"
                  ? "The press couldn't accept this book on the first try. We're sending it " +
                    "again automatically — nothing for you to do, and you won't be charged twice."
                  : "The press couldn't accept this book. Our team has been alerted and will " +
                    "be in touch about a reprint or a refund. You won't be charged twice.",
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          )
      : Promise.resolve(),
  ]);
}

/**
 * Paid payments whose print order still isn't placed after a failure — the
 * scheduled retry sweep works through these (bounded attempts).
 */
export async function listFailedFulfillments(maxAttempts: number): Promise<AdminPaymentRecord[]> {
  // Include both explicit failures and abandoned claims. `placing` is queried
  // separately so old completed records cannot consume the query limit before
  // the stale active claim we need to recover.
  // `fulfillmentFailedAt > 0` used to be the filter here, but that field stays set
  // on payments that failed and were later recovered, so after a hundred of those
  // the limit was spent on history and a NEW failure was never picked up.
  // "retrying" is exactly the set still waiting for another attempt.
  const [failed, abandoned] = await Promise.all([
    db().collection("payments").where("fulfillmentState", "==", "retrying").limit(500).get(),
    db()
      .collection("payments")
      .where("fulfillmentState", "==", "placing")
      .limit(500)
      .get(),
  ]);
  const docs = new Map([...failed.docs, ...abandoned.docs].map((doc) => [doc.id, doc]));
  const out: AdminPaymentRecord[] = [];
  for (const doc of docs.values()) {
    const d = doc.data() as Record<string, unknown>;
    if (d.orderId) continue;
    if ((d.status as string) !== "paid") continue;
    const claimedAt = (d.fulfillmentClaimedAt as number) ?? 0;
    if (
      d.fulfillmentState === "placing" &&
      claimedAt >= Date.now() - FULFILLMENT_CLAIM_LEASE_MS
    ) {
      continue;
    }
    const attempts = (d.fulfillmentAttempts as number) ?? 0;
    if (attempts >= maxAttempts) continue;
    const rec = await getAdminPayment(doc.id);
    if (rec) out.push(rec);
  }
  return out;
}

/**
 * Paid print orders that never reached the placement machinery at all: the
 * payment settled but the webhook handler died (or timed out) before it claimed
 * the order, so there is no failure record for the retry sweep to find. Equality
 * filters only, so no composite index is needed.
 */
export async function listStrandedPaidOrders(minAgeMs: number): Promise<AdminPaymentRecord[]> {
  const snap = await db()
    .collection("payments")
    .where("status", "==", "paid")
    .where("fulfillmentState", "==", "pending")
    .limit(200)
    .get();
  const out: AdminPaymentRecord[] = [];
  const cutoff = Date.now() - minAgeMs;
  for (const doc of snap.docs) {
    const d = doc.data() as Record<string, unknown>;
    if ((d.kind as string) !== "order" || d.orderId || !d.fulfillment) continue;
    // Waiting for its print files on purpose. Past this moment it counts again,
    // and re-driving it makes the placement gate fall back to the standard files.
    if (typeof d.printPrepUntil === "number" && d.printPrepUntil > Date.now()) continue;
    const rec = await getAdminPayment(doc.id);
    if (!rec) continue;
    // "How long has it been paid" — fall back to creation time for payments whose
    // event trail predates the timestamps.
    const since = rec.paidAt ?? tsToMs(d.updatedAt) ?? tsToMs(d.createdAt) ?? 0;
    if (since <= cutoff) out.push(rec);
  }
  return out;
}

export interface PendingOrderCheckout {
  id: string;
  ownerUid: string;
  stripeSessionId: string;
  createdAt: number;
}

/**
 * Print-order checkouts still marked pending after `minAgeMs`. Stripe expires an
 * abandoned session within a day and tells us, so a pending record this old is
 * either still being paid, or a payment whose webhook we never received.
 */
export async function listPendingOrderCheckouts(
  minAgeMs: number,
  maxAgeMs: number,
): Promise<PendingOrderCheckout[]> {
  const snap = await db()
    .collection("payments")
    .where("status", "==", "pending")
    .where("kind", "==", "order")
    .limit(300)
    .get();
  const now = Date.now();
  const out: PendingOrderCheckout[] = [];
  for (const doc of snap.docs) {
    const d = doc.data() as Record<string, unknown>;
    const createdAt = tsToMs(d.createdAt) ?? 0;
    const age = now - createdAt;
    const sessionId = d.stripeSessionId;
    if (typeof sessionId !== "string" || !sessionId) continue;
    if (age < minAgeMs || age > maxAgeMs) continue;
    out.push({ id: doc.id, ownerUid: (d.ownerUid as string) ?? "", stripeSessionId: sessionId, createdAt });
  }
  return out;
}

/**
 * This buyer's still-open checkouts for one book — what a new checkout of the
 * same book replaces. Filtered in memory on a single equality, like its
 * neighbours, so it needs no composite index.
 */
export async function listOpenCheckoutsForBook(
  uid: string,
  merchantReference: string,
): Promise<{ paymentId: string; stripeSessionId: string }[]> {
  const q = await db().collection("payments").where("ownerUid", "==", uid).limit(300).get();
  const out: { paymentId: string; stripeSessionId: string }[] = [];
  for (const doc of q.docs) {
    const d = doc.data() as Record<string, unknown>;
    if (d.kind !== "order" || d.status !== "pending") continue;
    const plan = d.fulfillment as { merchantReference?: string | null } | null;
    if (plan?.merchantReference !== merchantReference) continue;
    const sessionId = d.stripeSessionId;
    if (typeof sessionId !== "string" || !sessionId) continue;
    out.push({ paymentId: doc.id, stripeSessionId: sessionId });
  }
  return out;
}

/** The quote a payment was priced from, if it carries one. */
export async function getPaymentQuote(paymentId: string): Promise<PaymentQuoteRecord | null> {
  const snap = await db().doc(`payments/${paymentId}`).get();
  const q = snap.exists ? (snap.data() as { quote?: unknown }).quote : null;
  if (!q || typeof q !== "object") return null;
  const r = q as Record<string, unknown>;
  if (typeof r.id !== "string" || typeof r.totalMinor !== "number") return null;
  return {
    id: r.id,
    totalMinor: r.totalMinor,
    taxMinor: typeof r.taxMinor === "number" ? r.taxMinor : 0,
    discountMinor: typeof r.discountMinor === "number" ? r.discountMinor : 0,
    ...(typeof r.subtotalMinor === "number" ? { subtotalMinor: r.subtotalMinor } : {}),
    ...(r.taxBehavior === "inclusive" || r.taxBehavior === "exclusive" ? { taxBehavior: r.taxBehavior } : {}),
    ...(r.taxDeferred === true ? { taxDeferred: true } : {}),
  };
}

/**
 * Whether the user has a PAID print order for a given project (matched via the
 * fulfillment plan's merchantReference). Drives the ebook print-bundle
 * discount. Single equality filter + in-memory refinement (no composite index).
 */
export async function hasPaidPrintOrder(uid: string, projectId: string): Promise<boolean> {
  const q = await db()
    .collection("payments")
    .where("ownerUid", "==", uid)
    .limit(300)
    .get();
  return q.docs.some((doc) => {
    const d = doc.data() as Record<string, unknown>;
    if ((d.kind as string) !== "order" || d.testOrder === true) return false;
    const status = d.status as string;
    if (status !== "paid" && status !== "partially_refunded") return false;
    const plan = d.fulfillment as { merchantReference?: string | null } | null;
    return plan?.merchantReference === projectId;
  });
}

/** Resolve our paymentId from a Stripe PaymentIntent or Charge id (webhook lookups). */
export async function findPaymentIdByStripeId(
  field: "stripePaymentIntentId" | "stripeSessionId" | "stripeChargeId",
  value: string,
): Promise<string | null> {
  const q = await db().collection("payments").where(field, "==", value).limit(1).get();
  return q.empty ? null : q.docs[0].id;
}

export interface UpdatePaymentArgs {
  paymentId: string;
  uid: string;
  status?: PaymentStatus;
  amount?: number;
  currency?: string;
  receiptUrl?: string | null;
  refundedAmount?: number;
  stripePaymentIntentId?: string;
  stripeChargeId?: string;
  stripeCustomerId?: string;
  feeAmount?: number | null;
  netAmount?: number | null;
  orderId?: string;
  /**
   * ISO-3166 alpha-2 billing market, resolved from the settled charge. Kept on
   * the admin record only (the buyer's own copy has no need for it) so the
   * payments analytics can be sliced per market without re-reading Stripe.
   */
  billingCountry?: string | null;
  /** Mirrored to the buyer's copy so they can see where their order stands. */
  fulfillmentState?: FulfillmentState;
  /** Admin-only: the files the printer was given (see {@link AdminPaymentRecord.placedFileUrls}). */
  placedFileUrls?: { interior?: string; cover?: string };
  /** Admin-only: every version's placed files, for an order of several versions. */
  placedItemFileUrls?: { interior?: string; cover?: string }[];
  event?: string;
}

/** Patch both the admin + user records and append an event marker (admin only). */
export async function updatePayment(args: UpdatePaymentArgs): Promise<void> {
  const userPatch: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  if (args.status !== undefined) userPatch.status = args.status;
  if (args.amount !== undefined) userPatch.amount = args.amount;
  if (args.currency !== undefined) userPatch.currency = args.currency.toUpperCase();
  if (args.receiptUrl !== undefined) userPatch.receiptUrl = args.receiptUrl;
  if (args.refundedAmount !== undefined) userPatch.refundedAmount = args.refundedAmount;
  if (args.orderId !== undefined) userPatch.orderId = args.orderId;
  if (args.fulfillmentState !== undefined) {
    userPatch.fulfillmentState = args.fulfillmentState;
    // Reaching a good state clears whatever the last failure told the customer.
    if (args.fulfillmentState === "placed" || args.fulfillmentState === "pending") {
      userPatch.fulfillmentIssue = null;
    }
  }

  const adminPatch: Record<string, unknown> = { ...userPatch };
  if (args.fulfillmentState === "placed" || args.status === "refunded") {
    adminPatch.fulfillmentClaimedAt = FieldValue.delete();
    adminPatch.fulfillmentFailedAt = FieldValue.delete();
    adminPatch.lastFulfillmentError = FieldValue.delete();
  }
  if (args.stripePaymentIntentId !== undefined) adminPatch.stripePaymentIntentId = args.stripePaymentIntentId;
  if (args.stripeChargeId !== undefined) adminPatch.stripeChargeId = args.stripeChargeId;
  if (args.stripeCustomerId !== undefined) adminPatch.stripeCustomerId = args.stripeCustomerId;
  if (args.feeAmount !== undefined) adminPatch.feeAmount = args.feeAmount;
  if (args.netAmount !== undefined) adminPatch.netAmount = args.netAmount;
  if (args.billingCountry) adminPatch.billingCountry = args.billingCountry;
  if (args.placedFileUrls) adminPatch.placedFileUrls = args.placedFileUrls;
  if (args.placedItemFileUrls) adminPatch.placedItemFileUrls = args.placedItemFileUrls;
  if (args.event) adminPatch.events = FieldValue.arrayUnion({ at: Date.now(), type: args.event });

  await Promise.all([
    db().doc(`payments/${args.paymentId}`).set(stripUndefined(adminPatch), { merge: true }),
    db().doc(`users/${args.uid}/payments/${args.paymentId}`).set(stripUndefined(userPatch), { merge: true }),
  ]);
}

// ---- Admin listing + analytics ---------------------------------------------

export interface PaymentListItem {
  id: string;
  ownerUid: string;
  status: PaymentStatus;
  kind: PaymentKind;
  amount: number;
  currency: string;
  refundedAmount: number;
  feeAmount: number | null;
  netAmount: number | null;
  description: string;
  receiptUrl: string | null;
  orderId: string | null;
  stripePaymentIntentId: string | null;
  createdAt: number | null;
  /** Billing market, or the shipping destination when billing is unknown. */
  country: string | null;
  /** An admin's test order: listed, never counted. */
  testOrder: boolean;
  /** Our invoice for the sale, once issued. */
  invoiceNumber: string | null;
  /** The book, for a digital edition. */
  ebookTitle: string | null;
  /** Who to contact: the shipping email on a print order, else filled in from the account by the admin route. */
  customerEmail: string | null;
  /** The buyer withdrew from the contract (§ 356a BGB). */
  withdrawn: boolean;
}

function tsToMs(v: unknown): number | null {
  if (v && typeof v === "object" && typeof (v as { toMillis?: () => number }).toMillis === "function") {
    return (v as { toMillis: () => number }).toMillis();
  }
  return null;
}

function toListItem(id: string, d: Record<string, unknown>): PaymentListItem {
  const plan = d.fulfillment as { destinationCountry?: unknown } | null;
  return {
    id,
    // Billing first (who paid), destination as a fallback so pre-capture
    // orders still land in a market rather than in "unknown".
    country:
      normalizeCountry(d.billingCountry) ?? normalizeCountry(plan?.destinationCountry) ?? null,
    ownerUid: (d.ownerUid as string) ?? "",
    status: (d.status as PaymentStatus) ?? "pending",
    kind: (d.kind as PaymentKind) ?? "order",
    amount: (d.amount as number) ?? 0,
    currency: (d.currency as string) ?? "USD",
    refundedAmount: (d.refundedAmount as number) ?? 0,
    feeAmount: (d.feeAmount as number) ?? null,
    netAmount: (d.netAmount as number) ?? null,
    description: (d.description as string) ?? "",
    receiptUrl: (d.receiptUrl as string) ?? null,
    orderId: (d.orderId as string) ?? null,
    stripePaymentIntentId: (d.stripePaymentIntentId as string) ?? null,
    createdAt: tsToMs(d.createdAt),
    testOrder: d.testOrder === true,
    invoiceNumber: (d.invoiceNumber as string) ?? null,
    ebookTitle: ((d.ebook as { title?: string } | null)?.title as string) ?? null,
    customerEmail:
      ((d.fulfillment as { recipient?: { email?: string | null } } | null)?.recipient?.email as string) ?? null,
    withdrawn: Boolean(d.withdrawal),
  };
}

/**
 * List payments for the admin dashboard, newest first, within an optional
 * window. `country` filters in memory (the field is derived from billing OR
 * shipping, so it isn't a single indexable field) — which means the display cap
 * must be applied AFTER filtering, or a market's list would be truncated by
 * payments from other markets.
 */
export async function listPayments(opts: {
  sinceMs?: number;
  limit?: number;
  country?: string | null;
}): Promise<PaymentListItem[]> {
  const limit = Math.min(opts.limit ?? 200, 500);
  let q: Query = db().collection("payments").orderBy("createdAt", "desc");
  if (opts.sinceMs) {
    q = db()
      .collection("payments")
      .where("createdAt", ">=", new Date(opts.sinceMs))
      .orderBy("createdAt", "desc");
  }
  // Over-fetch when filtering so the cap bounds the RESULT, not the candidates.
  q = q.limit(opts.country ? Math.min(limit * 10, MAX_PAYMENT_SCAN) : limit);
  const snap = await q.get();
  const items = snap.docs.map((doc) => toListItem(doc.id, doc.data() as Record<string, unknown>));
  const filtered = opts.country
    ? items.filter((p) => (p.country ?? UNKNOWN_COUNTRY) === opts.country)
    : items;
  return filtered.slice(0, limit);
}

/**
 * Cap for whole-window payment scans (analytics, not display). Well above the
 * display cap so a market's aggregates are computed from every payment in the
 * window rather than from whatever happened to fit in the first page.
 */
const MAX_PAYMENT_SCAN = 20_000;

/** Every payment in `[sinceMs, now]`, paged, up to {@link MAX_PAYMENT_SCAN}. */
async function scanPaymentsSince(
  sinceMs: number,
): Promise<{ items: PaymentListItem[]; capped: boolean }> {
  const items: PaymentListItem[] = [];
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | null = null;
  const PAGE = 1_000;
  for (;;) {
    let q: Query = db()
      .collection("payments")
      .where("createdAt", ">=", new Date(sinceMs))
      .orderBy("createdAt", "desc")
      .limit(PAGE);
    if (cursor) q = q.startAfter(cursor);
    const snap = await q.get();
    if (snap.empty) break;
    for (const doc of snap.docs) {
      items.push(toListItem(doc.id, doc.data() as Record<string, unknown>));
    }
    cursor = snap.docs[snap.docs.length - 1];
    if (items.length >= MAX_PAYMENT_SCAN) return { items, capped: true };
    if (snap.size < PAGE) break;
  }
  return { items, capped: false };
}

export interface PaymentsAnalytics {
  windowDays: number;
  /** Per-currency rollups (we don't FX-convert; admin sees real currencies). */
  byCurrency: {
    currency: string;
    grossVolume: number; // sum of paid amounts
    netVolume: number; // gross − fees − refunds
    fees: number;
    refunds: number;
    orderCount: number;
    paidCount: number;
    refundCount: number;
    averageOrderValue: number;
  }[];
  /** Daily gross volume time series (base buckets), per currency. */
  series: { date: string; currency: string; gross: number; count: number }[];
  /**
   * Per-market rollup. Reported in USD (unlike {@link byCurrency}) because a
   * market comparison is only meaningful on one scale — a market's currency is
   * a property OF the market, so per-currency splitting would defeat the point.
   */
  byCountry: {
    country: string;
    grossUsd: number;
    netUsd: number;
    refundsUsd: number;
    paidCount: number;
    orderCount: number;
    averageOrderUsd: number;
    /** Share of paid checkouts that were refunded. */
    refundRatePct: number;
  }[];
  /** The market filter this report was computed under, if any. */
  country: string | null;
  /** True when the window held more payments than one scan covers. */
  capped: boolean;
  totalPayments: number;
  pendingCount: number;
  failedCount: number;
}

/** Aggregate payments in a rolling window for the admin "Payments" analysis tab. */
export async function paymentsAnalytics(
  windowDays: number,
  country?: string | null,
): Promise<PaymentsAnalytics> {
  const sinceMs = Date.now() - windowDays * 86_400_000;
  // A full windowed scan, not the display page: aggregating the first 500 rows
  // would silently under-report every total, and filtering that page by market
  // would under-report it again.
  const { items: scanned, capped } = await scanPaymentsSince(sinceMs);
  const all = scanned.filter((p) => !p.testOrder);
  const items = country ? all.filter((p) => (p.country ?? UNKNOWN_COUNTRY) === country) : all;

  const byCountry = new Map<
    string,
    { grossUsd: number; feesUsd: number; refundsUsd: number; paidCount: number; orderCount: number; refundCount: number }
  >();
  const byCurrency = new Map<
    string,
    {
      grossVolume: number;
      fees: number;
      refunds: number;
      orderCount: number;
      paidCount: number;
      refundCount: number;
    }
  >();
  const seriesMap = new Map<string, { gross: number; count: number }>();
  let pendingCount = 0;
  let failedCount = 0;

  for (const p of items) {
    const cur = p.currency.toUpperCase();
    const bucket = byCurrency.get(cur) ?? {
      grossVolume: 0,
      fees: 0,
      refunds: 0,
      orderCount: 0,
      paidCount: 0,
      refundCount: 0,
    };
    const market = p.country ?? "ZZ";
    const cn = byCountry.get(market) ?? {
      grossUsd: 0,
      feesUsd: 0,
      refundsUsd: 0,
      paidCount: 0,
      orderCount: 0,
      refundCount: 0,
    };
    bucket.orderCount += 1;
    cn.orderCount += 1;
    if (p.status === "pending") pendingCount += 1;
    if (p.status === "failed") failedCount += 1;
    const isPaidLike = p.status === "paid" || p.status === "refunded" || p.status === "partially_refunded";
    if (isPaidLike) {
      bucket.paidCount += 1;
      bucket.grossVolume += p.amount;
      bucket.fees += p.feeAmount ?? 0;
      cn.paidCount += 1;
      cn.grossUsd += await toUsd(p.amount, cur);
      cn.feesUsd += p.feeAmount ? await toUsd(p.feeAmount, cur) : 0;
      if (p.refundedAmount > 0) {
        bucket.refunds += p.refundedAmount;
        bucket.refundCount += 1;
        cn.refundsUsd += await toUsd(p.refundedAmount, cur);
        cn.refundCount += 1;
      }
      const day = p.createdAt ? new Date(p.createdAt).toISOString().slice(0, 10) : "unknown";
      const key = `${day}|${cur}`;
      const s = seriesMap.get(key) ?? { gross: 0, count: 0 };
      s.gross += p.amount;
      s.count += 1;
      seriesMap.set(key, s);
    }
    byCurrency.set(cur, bucket);
    byCountry.set(market, cn);
  }

  return {
    windowDays,
    country: country ?? null,
    capped,
    byCountry: [...byCountry.entries()]
      .map(([market, c]) => ({
        country: market,
        grossUsd: round2(c.grossUsd),
        netUsd: round2(c.grossUsd - c.feesUsd - c.refundsUsd),
        refundsUsd: round2(c.refundsUsd),
        paidCount: c.paidCount,
        orderCount: c.orderCount,
        averageOrderUsd: c.paidCount > 0 ? round2(c.grossUsd / c.paidCount) : 0,
        refundRatePct:
          c.paidCount > 0 ? Math.round((c.refundCount / c.paidCount) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.grossUsd - a.grossUsd),
    byCurrency: [...byCurrency.entries()].map(([currency, b]) => ({
      currency,
      grossVolume: round2(b.grossVolume),
      netVolume: round2(b.grossVolume - b.fees - b.refunds),
      fees: round2(b.fees),
      refunds: round2(b.refunds),
      orderCount: b.orderCount,
      paidCount: b.paidCount,
      refundCount: b.refundCount,
      averageOrderValue: b.paidCount > 0 ? round2(b.grossVolume / b.paidCount) : 0,
    })),
    series: [...seriesMap.entries()]
      .map(([key, s]) => {
        const [date, currency] = key.split("|");
        return { date, currency, gross: round2(s.gross), count: s.count };
      })
      .sort((a, b) => a.date.localeCompare(b.date)),
    totalPayments: items.length,
    pendingCount,
    failedCount,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---- Subscriptions ----------------------------------------------------------

export interface SubscriptionUpsert {
  id: string;
  uid: string;
  status: string;
  priceId: string | null;
  productId: string | null;
  currentPeriodEnd: number | null;
  cancelAtPeriodEnd: boolean;
  amount: number | null;
  currency: string | null;
  stripeCustomerId: string | null;
}

/** Upsert the admin + user subscription records from a subscription event. */
export async function upsertSubscription(sub: SubscriptionUpsert): Promise<void> {
  const now = FieldValue.serverTimestamp();
  const userDoc = stripUndefined({
    id: sub.id,
    status: sub.status,
    priceId: sub.priceId,
    productId: sub.productId,
    currentPeriodEnd: sub.currentPeriodEnd,
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
    amount: sub.amount,
    currency: sub.currency ? sub.currency.toUpperCase() : null,
    updatedAt: now,
  });
  const adminDoc = stripUndefined({
    ...userDoc,
    ownerUid: sub.uid,
    stripeCustomerId: sub.stripeCustomerId,
  });
  await Promise.all([
    db().doc(`subscriptions/${sub.id}`).set(adminDoc, { merge: true }),
    sub.uid
      ? db().doc(`users/${sub.uid}/subscriptions/${sub.id}`).set(userDoc, { merge: true })
      : Promise.resolve(),
  ]);
}

/**
 * Look up the buyer uid for a Stripe customer id (set during checkout).
 *
 * Searches the full history of ids rather than just the active one: a webhook
 * can arrive for a customer in the environment we are no longer pointed at
 * (a late event, a refund on an old sandbox charge), and dropping it on the
 * floor would silently skip fulfillment bookkeeping.
 */
export async function findUidByCustomerId(customerId: string): Promise<string | null> {
  const byHistory = await db()
    .collection("users")
    .where("stripeCustomerIds", "array-contains", customerId)
    .limit(1)
    .get();
  if (!byHistory.empty) return byHistory.docs[0].id;
  // Profiles last written before the environment split only have the flat field.
  const byActive = await db().collection("users").where("stripeCustomerId", "==", customerId).limit(1).get();
  return byActive.empty ? null : byActive.docs[0].id;
}

/**
 * Persist the Stripe customer id for a user in one billing environment
 * (idempotent).
 *
 * Three fields, because they answer three different questions:
 *   - `stripeCustomerIdByEnv.<env>` — the customer to use when THIS environment
 *     is active. The load-bearing one: without the scoping, a live-mode key gets
 *     handed a test-mode `cus_…` after the toggle flips and every checkout for
 *     that user dies on `resource_missing`.
 *   - `stripeCustomerId` — mirror of whichever environment is active, so
 *     existing readers and Firestore rules keep working unchanged.
 *   - `stripeCustomerIds` — every id ever issued to the user, for the reverse
 *     lookup in `findUidByCustomerId`.
 */
export async function saveStripeCustomerId(uid: string, customerId: string, env: BillingEnv): Promise<void> {
  await db()
    .doc(`users/${uid}`)
    .set(
      {
        stripeCustomerIdByEnv: { [env]: customerId },
        stripeCustomerId: customerId,
        stripeCustomerIds: FieldValue.arrayUnion(customerId),
      },
      { merge: true },
    );
}

/**
 * Read the saved Stripe customer id for a user in one billing environment.
 *
 * Falls back to the flat pre-split field, which records no environment: it is
 * correct for whichever account minted it and missing in the other, so callers
 * must confirm it still resolves before using it (see `ensureCustomer`).
 */
export async function getStripeCustomerId(uid: string, env: BillingEnv): Promise<string | null> {
  const snap = await db().doc(`users/${uid}`).get();
  if (!snap.exists) return null;
  const scoped = snap.get(`stripeCustomerIdByEnv.${env}`) as string | undefined;
  return scoped ?? ((snap.get("stripeCustomerId") as string) ?? null);
}

/**
 * Drop a customer id that Stripe no longer recognizes, so the next checkout
 * mints a fresh one instead of retrying an id that can never resolve.
 */
export async function forgetStripeCustomerId(uid: string, customerId: string): Promise<void> {
  const ref = db().doc(`users/${uid}`);
  const snap = await ref.get();
  if (!snap.exists) return;
  const patch: Record<string, unknown> = { stripeCustomerIds: FieldValue.arrayRemove(customerId) };
  if (snap.get("stripeCustomerId") === customerId) patch.stripeCustomerId = FieldValue.delete();
  for (const env of ["sandbox", "live"] as const) {
    if (snap.get(`stripeCustomerIdByEnv.${env}`) === customerId) {
      patch[`stripeCustomerIdByEnv.${env}`] = FieldValue.delete();
    }
  }
  await ref.update(patch);
}

/**
 * Atomically claim the right to fulfill a paid payment, exactly once. Returns
 * true only for the first caller (others — webhook retries, duplicate events —
 * get false and must skip), preventing a paid order from being placed twice.
 */
export async function claimFulfillment(paymentId: string): Promise<boolean> {
  const ref = db().doc(`payments/${paymentId}`);
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    const d = snap.data() as Record<string, unknown>;
    const claimedAt = typeof d.fulfillmentClaimedAt === "number" ? d.fulfillmentClaimedAt : 0;
    if (d.orderId || (claimedAt > 0 && Date.now() - claimedAt < FULFILLMENT_CLAIM_LEASE_MS)) {
      return false;
    }
    tx.set(ref, { fulfillmentClaimedAt: Date.now(), fulfillmentState: "placing" }, { merge: true });
    return true;
  });
}
