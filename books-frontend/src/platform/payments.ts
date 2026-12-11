/**
 * Client access to Stripe payments + the user's payment history.
 *
 * Checkout is server-authoritative: the browser sends the order draft (incl. the
 * rendered print files as base64) to `/checkout`; the backend prices it, uploads
 * the files, creates a Stripe Checkout Session, and returns its hosted URL. We
 * redirect there. Fulfillment happens only AFTER Stripe confirms payment (via a
 * webhook), so the client never places an unpaid order.
 *
 * Payment records live under `users/{uid}/payments/{paymentId}` — the NEUTRAL,
 * owner-readable record written by the backend (and updated from Stripe webhooks).
 */
import { collection, onSnapshot, type Unsubscribe } from "firebase/firestore";
import { getFirebaseAuth, getFirebaseDb } from "../lib/firebase";
import { backendFetch } from "./backend";
import type { AssembleRequest } from "./renders";
import type {
  AddressValidation,
  OrderDraft,
  PrintAsset,
  ShippingMethod,
} from "../core/fulfillment/types";
import type { VariantSelection } from "../core/config/variants";
import type { DigitalQuoteView, PrintQuoteView } from "../core/billing/printQuote";
import type { DigitalWaiverInput } from "../core/config/consumerLaw";

export type PaymentStatus =
  | "pending"
  | "paid"
  | "failed"
  | "refunded"
  | "partially_refunded";

/**
 * How far a paid print order has got towards the press. Written by the backend
 * after payment, because placement happens in a webhook and can fail with the
 * money already taken — "paid" on its own can't tell that story.
 */
export type FulfillmentState = "pending" | "placed" | "retrying" | "failed";

export interface UserPaymentRecord {
  id: string;
  kind: "order" | "subscription" | "sparkPack" | "sparkGift" | "ebook";
  status: PaymentStatus;
  amount: number;
  currency: string;
  description: string;
  items: { label: string; amount: number; quantity: number }[];
  /** Stripe's card receipt. Only shown for payments made before invoices existed. */
  receiptUrl: string | null;
  /** The number of our invoice for this sale, once issued (it is issued on first download). */
  invoiceNumber: string | null;
  /** Credit notes issued against that invoice (refunds, corrections). */
  creditNoteNumbers: string[];
  refundedAmount: number;
  orderId: string | null;
  /** Print orders only; null for every other kind of purchase. */
  fulfillmentState: FulfillmentState | null;
  /** A customer-facing explanation, set only when there's something to say. */
  fulfillmentIssue: string | null;
  /**
   * Print orders only: the book's files are being prepared at full print
   * resolution after payment ("preparing"), or that is over ("done"). Null when
   * the order never went through that step.
   */
  printPrepState: "preparing" | "done" | null;
  /** How far along preparing is, when the server has said: which stage, `done` of `total`. */
  printPrepProgress: PrintPrepProgress | null;
  /** An admin's test order: nothing was charged and nothing goes to the printer. */
  testOrder: boolean;
  /** § 356(5) BGB consent to immediate delivery, when given at checkout (ebooks). */
  digitalWaiver: { accepted: boolean; acceptedAt: number } | null;
  /** Set once the buyer withdrew from the contract (§ 356a BGB). */
  withdrawal: { requestedAt: number; declarationId: string; refunded: boolean } | null;
  createdAt: number | null;
  updatedAt: number | null;
}

/** `pages`: rendering the book · `pictures`: sharpening its pictures · `print`: rendering at print resolution. */
export interface PrintPrepProgress {
  stage: "pages" | "pictures" | "print";
  done: number;
  total: number;
}

interface WireAsset {
  printArea: string;
  base64: string;
  contentType?: string;
  pageCount?: number;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function assetToWire(asset: PrintAsset): Promise<WireAsset> {
  const bytes = new Uint8Array(await asset.blob.arrayBuffer());
  return {
    printArea: asset.printArea,
    pageCount: asset.pageCount,
    contentType: asset.blob.type || "application/octet-stream",
    base64: bytesToBase64(bytes),
  };
}

async function errorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    return body?.error?.message ?? fallback;
  } catch {
    return fallback;
  }
}

/**
 * The price the customer approved no longer holds (the quote expired, or the
 * order changed under it). Not a failure to retry: the caller fetches a fresh
 * quote, shows it, and lets the customer decide again.
 */
export class CheckoutPriceChangedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CheckoutPriceChangedError";
  }
}

/** Throws the right error for a failed checkout response, keeping `price_changed` distinct. */
async function checkoutError(res: Response, fallback: string): Promise<Error> {
  let message = fallback;
  let code: string | undefined;
  try {
    const body = (await res.json()) as { error?: { message?: string; code?: string } };
    message = body?.error?.message ?? fallback;
    code = body?.error?.code;
  } catch {
    /* keep the fallback */
  }
  if (code === "price_changed") return new CheckoutPriceChangedError(message);
  // Other codes (e.g. `waiver_required`) ride along for callers that branch on them.
  return Object.assign(new Error(message), code ? { code } : {});
}

export interface CheckoutInput {
  draft: OrderDraft;
  pageCount: number;
  /**
   * Content fingerprint of the render. The print files were assembled and
   * stored server-side, so the order is placed against them rather than
   * re-uploading tens of megabytes of PDF at checkout time.
   */
  fingerprint?: string;
  /**
   * How to render the interior and cover. Used only when they aren't rendered
   * yet: the order is then paid at once and its files are made after payment.
   */
  documents?: AssembleRequest[];
  /** Customer reviewed the carrier's suggested correction, when one exists. */
  addressConfirmed?: boolean;
  /** Which way they answered it. Recorded on the order so support can see what they chose. */
  addressChoice?: "suggested" | "entered";
  /**
   * The quote the customer was shown and is paying. Checkout charges THIS quote
   * and nothing else; it is refused (see {@link CheckoutPriceChangedError}) if
   * the order no longer matches it.
   */
  quoteId: string;
  /** The code the quote applied (`quote.discount.code`) — part of what the quote was made for. */
  couponCode?: string;
  /** Spine foil lines, for a linen-wrap book. Re-fit to the provider's limits server side. */
  foilStamp?: { title: string; author?: string };
  /**
   * Admins only, and checked by the server: run the order without charging or
   * printing. The returned `url` is then the confirmation page, not Stripe's.
   */
  testOrder?: boolean;
  /**
   * Every version on the order, when there is more than one (a hardcover and a
   * paperback). Overrides the draft's product, `variant` and copies; the order
   * then prints from the server's render, never from uploaded files.
   */
  items?: OrderVersionInput[];
}

/**
 * What a checkout endpoint answers. Either a Stripe-hosted `url` to send the
 * buyer to, or, when in-app payment is on (`appConfig/checkout`), what the
 * app's own payment step needs to show Stripe's payment form. Callers hand it
 * to `beginPayment` (`ui/checkout/payment`), which does the right one.
 */
export interface InAppPayment {
  clientSecret: string;
  publishableKey: string;
  /** Ask for a full billing address (the session's tax depends on it). */
  billingAddressRequired: boolean;
  /** Offer business buyers a VAT id field. */
  taxIdCollection: boolean;
  /** A subscription is confirmed with "subscribe now" wording. */
  subscription: boolean;
  /** Where Stripe returns after a redirect method; says what was bought (`inPlaceOrder`). */
  returnUrl?: string;
}
export type CheckoutStart = { url: string; inApp?: undefined } | { url?: undefined; inApp: InAppPayment };

function readCheckoutStart(json: CheckoutReplyJson): CheckoutStart {
  if (json.clientSecret && json.publishableKey) {
    return {
      inApp: {
        clientSecret: json.clientSecret,
        publishableKey: json.publishableKey,
        billingAddressRequired: json.billingAddressRequired === true,
        taxIdCollection: json.taxIdCollection === true,
        subscription: json.mode === "subscription",
        ...(json.returnUrl ? { returnUrl: json.returnUrl } : {}),
      },
    };
  }
  if (!json.url) throw new Error("Checkout did not return a way to pay.");
  return { url: json.url };
}

type CheckoutReplyJson = {
  url?: string;
  clientSecret?: string;
  publishableKey?: string;
  billingAddressRequired?: boolean;
  taxIdCollection?: boolean;
  mode?: string;
  returnUrl?: string;
};

/**
 * Start checkout for a print order. Returns the Stripe Checkout URL to redirect
 * to (the caller does `window.location.href = url`).
 */
export async function startOrderCheckout(
  input: CheckoutInput & { variant?: VariantSelection },
): Promise<CheckoutStart & { paymentId: string }> {
  await pendingCancel;
  const {
    draft,
    pageCount,
    variant,
    fingerprint,
    documents,
    addressConfirmed,
    addressChoice,
    quoteId,
    couponCode,
    foilStamp,
    testOrder,
    items,
  } = input;
  const assets = await Promise.all(draft.assets.map(assetToWire));
  const body = {
    // Format identity (base SKU). The server composes the print SKU from
    // `variant` so the client never invents a package id.
    productSku: draft.productSku,
    variant,
    copies: draft.copies,
    pageCount,
    currency: draft.currency,
    shippingMethod: draft.shippingMethod as ShippingMethod,
    destinationCountry: draft.destinationCountry,
    merchantReference: draft.merchantReference,
    recipient: draft.recipient,
    assets,
    fingerprint,
    documents,
    addressConfirmed,
    addressChoice,
    quoteId,
    couponCode,
    foilStamp,
    testOrder,
    ...(items && items.length > 1 ? { items } : {}),
    inApp: true,
  };
  const res = await backendFetch("/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await checkoutError(res, "We couldn't start checkout.");
  const json = (await res.json()) as CheckoutReplyJson & { paymentId?: string };
  return { ...readCheckoutStart(json), paymentId: json.paymentId ?? "" };
}

/** One version of the book on an order (a hardcover, a paperback) for the order endpoints. */
export interface OrderVersionInput {
  /** Format base SKU; the server composes the print SKU from `variant`. */
  productSku: string;
  variant?: VariantSelection;
  copies: number;
}

/**
 * The server's quote for a print order — every number the dialog shows, and the
 * thing checkout charges. The browser adds nothing to it and subtracts nothing
 * from it.
 */
export async function fetchPrintQuote(input: {
  productSku: string;
  variant?: VariantSelection;
  copies: number;
  /**
   * Every version on the order, when there is more than one. Overrides
   * `productSku` / `variant` / `copies` (send the first version there too). The
   * quote then carries `lines.items`, one per version, and shipping for them all.
   */
  items?: OrderVersionInput[];
  pageCount: number;
  shippingMethod: ShippingMethod;
  destinationCountry: string;
  line1?: string;
  /**
   * Sent even though it can't change the price: it's part of what the carrier
   * validates, and a quote that skipped it would clear an address the order
   * isn't going to ship to.
   */
  line2?: string;
  city: string;
  state?: string;
  postalCode: string;
  /** A code as typed. The quote says whether it applied. */
  couponCode?: string;
}): Promise<PrintQuoteView> {
  const res = await backendFetch("/checkout/quote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await errorMessage(res, "We couldn't price this destination."));
  return (await res.json()) as PrintQuoteView;
}

/** One delivery speed priced for a specific address. */
export type ShippingOptionQuote =
  | { method: ShippingMethod; available: true; shippingMinor: number }
  /** The provider or our policy won't ship this speed here; `message` says why. */
  | { method: ShippingMethod; available: false; message: string }
  /** Pricing this speed failed for a transient reason: fall back to the estimate. */
  | { method: ShippingMethod; available: null; message: null };

/**
 * What each delivery speed costs to this destination, in one provider call and
 * priced the way the full quote prices it — so the picker shows what the order
 * will be charged. Needs no street: the street doesn't move a shipping price.
 * A preview only: nothing is saved, and checkout still charges the full quote.
 */
export async function fetchShippingOptions(input: {
  productSku: string;
  variant?: VariantSelection;
  copies: number;
  /** Every version on the order, when there is more than one: shipping is charged once for all of them. */
  items?: OrderVersionInput[];
  pageCount: number;
  methods: ShippingMethod[];
  destinationCountry: string;
  /** Sent because the provider takes it; the price is set by postcode and state. */
  city?: string;
  state?: string;
  postalCode: string;
}): Promise<{ currency: string; options: ShippingOptionQuote[] }> {
  const res = await backendFetch("/checkout/shipping-options", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await errorMessage(res, "We couldn't price delivery to this destination."));
  return (await res.json()) as { currency: string; options: ShippingOptionQuote[] };
}

/**
 * Reorder a previously paid print order. The backend reuses the hosted print
 * files from the original payment and reprices at today's catalog price, so no
 * re-render/re-upload is needed. Returns the Stripe Checkout URL.
 */
export async function startReorderCheckout(
  paymentId: string,
  copies?: number,
): Promise<CheckoutStart & { paymentId: string }> {
  await pendingCancel;
  const res = await backendFetch("/checkout/reorder", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ paymentId, copies, inApp: true }),
  });
  if (!res.ok) throw new Error(await errorMessage(res, "We couldn't start checkout."));
  const json = (await res.json()) as CheckoutReplyJson & { paymentId?: string };
  return { ...readCheckoutStart(json), paymentId: json.paymentId ?? "" };
}

export interface EbookQuote {
  enabled: boolean;
  currency: string;
  /** Final price after plan pricing + any print-owner bundle discount (0 ⇒ included). */
  price: number;
  listPrice: number;
  discountPct: number;
  /** Whether the user already owns this ebook. */
  owned: boolean;
  /**
   * The content fingerprint the owned copy was rendered from, if known (older
   * entitlements predate this field and read back `null`). Compared against
   * the book's current fingerprint to offer a free refresh instead of only
   * ever re-serving the original PDF.
   */
  ownedFingerprint: string | null;
  /** Download URL when owned (token-guarded; only revealed to the owner). */
  downloadUrl: string | null;
  /** The buyer's plan, ONLY when it changed the price (drives the wording). */
  planId: string | null;
  planName: string | null;
  /** True when the buyer's plan includes the ebook (granted without checkout). */
  included: boolean;
  /**
   * The priced quote — what is shown and what checkout charges. Present only when
   * there is something to pay (not owned, not included, enabled).
   */
  priceQuote?: DigitalQuoteView | null;
}

/**
 * Server-authoritative ebook price + ownership for a project, with the quote to
 * pay. `couponCode` is a code as typed; the quote says whether it applied.
 */
export async function fetchEbookQuote(projectId: string, currency?: string, couponCode?: string): Promise<EbookQuote> {
  const res = await backendFetch("/checkout/ebook/quote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectId, currency, couponCode }),
  });
  if (!res.ok) throw new Error(await errorMessage(res, "We couldn't price the ebook."));
  return (await res.json()) as EbookQuote;
}

/**
 * Buy the digital edition (PDF).
 *
 * The file itself isn't sent: it was assembled and stored server-side from the
 * rendered pages, and `fingerprint` is how the server finds it. Two outcomes:
 * `{ url }` — a Stripe Checkout URL to redirect to (the download unlocks after
 * payment), or `{ granted: true }` — no payment was needed, because either the
 * buyer's plan includes the ebook, or they already own it and this is a free
 * refresh onto their latest design (the server tells these apart from the
 * fingerprint; the caller doesn't need to).
 */
export async function startEbookCheckout(input: {
  projectId: string;
  title: string;
  currency: string;
  fingerprint: string;
  /** The quote being paid, when there is one (a free grant has none). */
  quoteId?: string;
  /** The code that quote applied. */
  couponCode?: string;
  /** § 356(5) BGB consent to immediate delivery, when the buyer gave it. */
  digitalWaiver?: DigitalWaiverInput;
}): Promise<(CheckoutStart & { paymentId: string; granted?: undefined }) | { granted: true }> {
  await pendingCancel;
  const res = await backendFetch("/checkout/ebook", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      projectId: input.projectId,
      title: input.title,
      currency: input.currency,
      fingerprint: input.fingerprint,
      quoteId: input.quoteId,
      couponCode: input.couponCode,
      digitalWaiver: input.digitalWaiver,
      inApp: true,
    }),
  });
  if (!res.ok) throw await checkoutError(res, "We couldn't start the ebook checkout.");
  const json = (await res.json()) as CheckoutReplyJson & { granted?: boolean; paymentId?: string };
  if (json.granted) return { granted: true };
  return { ...readCheckoutStart(json), paymentId: json.paymentId ?? "" };
}

export interface SubscriptionCheckoutInput {
  /** The configured plan id (preferred — the server resolves the Stripe price). */
  planId?: string;
  /** A raw Stripe recurring price id (back-compat / tooling). */
  priceId?: string;
  interval?: "month" | "year";
  currency?: string;
  /**
   * A coupon code the customer typed. Validated server-side, where it competes
   * with any referral or campaign offer for the ONE Stripe coupon a
   * subscription can carry.
   */
  couponCode?: string;
}

/**
 * The buyer closed an in-app payment step: end its Checkout Session so the next
 * attempt starts at once and any reserved coupon is handed back. Best effort;
 * an unused session also expires on its own.
 */
/** The session whose payment is being confirmed right now (see `markPaymentInProgress`). */
let payingSecret: string | null = null;

/**
 * Set while Stripe confirms a payment (wallet sheet, 3-D Secure, the redirect
 * starting). A session in that state is never cancelled from here: Stripe would
 * refuse anyway, and a payment that goes through must keep its coupons.
 */
export function markPaymentInProgress(clientSecret: string | null): void {
  payingSecret = clientSecret;
}

export function cancelInAppCheckout(payment: Pick<InAppPayment, "clientSecret">): Promise<void> {
  const sessionId = payment.clientSecret.split("_secret_")[0];
  if (!sessionId.startsWith("cs_")) return Promise.resolve();
  if (payingSecret === payment.clientSecret) return Promise.resolve();
  const done = endSession(sessionId);
  // A new checkout started right after waits for this, so it isn't refused as a repeat.
  pendingCancel = Promise.all([pendingCancel, done]).then(() => undefined);
  return done;
}

let pendingCancel: Promise<void> = Promise.resolve();

/**
 * Where a checkout stands when the buyer comes back from Stripe: "complete",
 * "open" (a redirect method was cancelled or failed), "expired", or null when
 * it can't be told (then the caller carries on as if it were paid).
 */
export async function checkoutReturnStatus(sessionId: string): Promise<"complete" | "open" | "expired" | null> {
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) return null;
  try {
    const res = await backendFetch(`/checkout/status?sessionId=${encodeURIComponent(sessionId)}`);
    if (!res.ok) return null;
    const json = (await res.json()) as { status?: string };
    return json.status === "complete" || json.status === "open" || json.status === "expired" ? json.status : null;
  } catch {
    return null;
  }
}

/** A moment of the in-app payment step, for the admin's payment-step analysis. */
export type PaymentStep = "opened" | "ready" | "method" | "pay" | "declined" | "formError" | "loadFailed";

/**
 * Report a moment of the payment step. Fire-and-forget: never awaited by the
 * buyer's flow, and only facts about the step (a method type, Stripe's code),
 * never anything the buyer typed.
 */
export function trackPaymentStep(
  payment: Pick<InAppPayment, "clientSecret">,
  step: PaymentStep,
  detail: { method?: string | null; code?: string | null; declineCode?: string | null } = {},
): void {
  const sessionId = payment.clientSecret.split("_secret_")[0];
  if (!sessionId.startsWith("cs_")) return;
  void backendFetch("/checkout/track", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId, step, ...detail }),
    // "pay" is followed by the redirect to Stripe or the return page.
    keepalive: true,
    background: true,
  }).catch(() => {});
}

async function endSession(sessionId: string): Promise<void> {
  try {
    await backendFetch("/checkout/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
    });
  } catch {
    // The session lapses by itself; nothing for the buyer to do.
  }
}

/** Start a subscription checkout for a configured plan (or a raw Stripe price). */
export async function startSubscriptionCheckout(input: SubscriptionCheckoutInput): Promise<CheckoutStart> {
  await pendingCancel;
  const res = await backendFetch("/checkout/subscription", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...input, inApp: true }),
  });
  if (!res.ok) throw new Error(await errorMessage(res, "We couldn't start checkout."));
  return readCheckoutStart((await res.json()) as CheckoutReplyJson);
}

/** Buy a one-time Spark top-up pack. Returns the Stripe Checkout URL. */
export async function buySparkPack(
  packId: string,
  currency: string,
  couponCode?: string,
  returnProjectId?: string,
  /** The quote this purchase is for: its price is held and it starts on return. */
  resumeQuoteId?: string,
  /** The price quote the buyer was shown (see {@link fetchPackQuote}); `couponCode` is the code it applied. */
  priceQuoteId?: string,
): Promise<CheckoutStart & { paymentId: string; quoteExpiresAt?: number }> {
  await pendingCancel;
  const res = await backendFetch("/checkout/sparks-pack", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      packId,
      currency,
      couponCode,
      returnProjectId,
      resumeQuoteId,
      quoteId: priceQuoteId,
      inApp: true,
    }),
  });
  if (!res.ok) throw await checkoutError(res, "We couldn't start checkout.");
  const json = (await res.json()) as CheckoutReplyJson & { quoteExpiresAt?: number; paymentId?: string };
  return {
    ...readCheckoutStart(json),
    paymentId: json.paymentId ?? "",
    ...(typeof json.quoteExpiresAt === "number" ? { quoteExpiresAt: json.quoteExpiresAt } : {}),
  };
}

/**
 * The price of a Spark pack, with a code if the buyer typed one: what the wallet
 * shows, and what checkout charges when handed its id. A gift costs the same.
 */
export async function fetchPackQuote(input: {
  packId: string;
  currency: string;
  /** A code as typed; the quote says whether it applied. */
  couponCode?: string;
}): Promise<DigitalQuoteView> {
  const res = await backendFetch("/checkout/sparks-pack/quote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await errorMessage(res, "We couldn't price this pack."));
  return (await res.json()) as DigitalQuoteView;
}

/**
 * Buy a Spark pack as a GIFT: pays now, receives a claim code (shown on the
 * success page + receipt) that anyone can redeem. Returns the Checkout URL.
 */
export async function buySparkGift(input: {
  packId: string;
  currency: string;
  recipientEmail?: string;
  message?: string;
  /** The code the shown quote applied. */
  couponCode?: string;
  /** The price quote the buyer was shown, when they were shown one. */
  quoteId?: string;
}): Promise<CheckoutStart & { paymentId: string }> {
  await pendingCancel;
  const res = await backendFetch("/checkout/sparks-gift", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...input, inApp: true }),
  });
  if (!res.ok) throw await checkoutError(res, "We couldn't start checkout.");
  const json = (await res.json()) as CheckoutReplyJson & { paymentId?: string };
  return { ...readCheckoutStart(json), paymentId: json.paymentId ?? "" };
}

export interface SparkGiftSummary {
  code: string;
  sparks: number;
  status: "pending" | "claimed";
  recipientEmail: string | null;
  message: string | null;
  createdAt: number;
  claimedAt: number | null;
  /** The payment that bought it (absent from older backends). */
  paymentId?: string | null;
}

/** The gifts the signed-in user has bought (claim codes + redeemed status). */
export async function listMyGifts(): Promise<SparkGiftSummary[]> {
  const res = await backendFetch("/account/gifts");
  if (!res.ok) throw new Error(await errorMessage(res, "Could not load your gifts."));
  const json = (await res.json()) as { gifts?: SparkGiftSummary[] };
  return json.gifts ?? [];
}

/** Redeem a Spark gift code — the Sparks are granted to the signed-in user. */
export async function claimSparkGift(code: string): Promise<number> {
  const res = await backendFetch("/account/sparks/claim-gift", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  if (!res.ok) throw new Error(await errorMessage(res, "Could not claim this gift."));
  const json = (await res.json()) as { sparks?: number };
  return json.sparks ?? 0;
}

/**
 * Claim every starter-grant ladder rung the caller qualifies for (guest →
 * signup → verify). Each rung is granted once; safe to call repeatedly.
 */
export async function claimSparkGrants(): Promise<void> {
  try {
    await backendFetch("/sparks/claim", { method: "POST" });
  } catch {
    // Best-effort — non-fatal.
  }
}

/** Open the Stripe Customer Portal (manage subscription / payment methods). */
export async function openBillingPortal(): Promise<{ url: string }> {
  const res = await backendFetch("/account/portal", { method: "POST" });
  if (!res.ok) throw new Error(await errorMessage(res, "We couldn't open billing."));
  const json = (await res.json()) as { url?: string };
  if (!json.url) throw new Error("No billing URL returned.");
  return { url: json.url };
}

function toMs(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "number") return value;
  if (typeof value === "object" && typeof (value as { toMillis?: unknown }).toMillis === "function") {
    try {
      return (value as { toMillis: () => number }).toMillis();
    } catch {
      return null;
    }
  }
  return null;
}

const FULFILLMENT_STATES: FulfillmentState[] = ["pending", "placed", "retrying", "failed"];

function mapPrintPrepState(kind: UserPaymentRecord["kind"], value: unknown): UserPaymentRecord["printPrepState"] {
  if (kind !== "order" || !value || typeof value !== "object") return null;
  const state = (value as Record<string, unknown>).state;
  return state === "preparing" || state === "done" ? state : null;
}

function mapPrintPrepProgress(kind: UserPaymentRecord["kind"], value: unknown): PrintPrepProgress | null {
  if (kind !== "order" || !value || typeof value !== "object") return null;
  const { stage, done, total } = value as Record<string, unknown>;
  if (stage !== "pages" && stage !== "pictures" && stage !== "print") return null;
  if (typeof done !== "number" || typeof total !== "number" || total <= 0) return null;
  return { stage, done: Math.min(Math.max(0, done), total), total };
}

function mapPayment(id: string, d: Record<string, unknown>): UserPaymentRecord {
  const items = Array.isArray(d.items)
    ? (d.items as Record<string, unknown>[]).map((it) => ({
        label: typeof it.label === "string" ? it.label : "",
        amount: typeof it.amount === "number" ? it.amount : 0,
        quantity: typeof it.quantity === "number" ? it.quantity : 1,
      }))
    : [];
  const kind =
    d.kind === "subscription" || d.kind === "sparkPack" || d.kind === "sparkGift" || d.kind === "ebook"
      ? d.kind
      : ("order" as const);
  const status = (typeof d.status === "string" ? d.status : "pending") as PaymentStatus;
  return {
    id: typeof d.id === "string" ? d.id : id,
    kind,
    status,
    // Orders placed before this field existed have none. A paid order with an
    // order id is plainly at the press; one without is still on its way there —
    // which beats showing nothing at all for the whole back catalogue.
    fulfillmentState:
      kind !== "order"
        ? null
        : FULFILLMENT_STATES.includes(d.fulfillmentState as FulfillmentState)
          ? (d.fulfillmentState as FulfillmentState)
          : typeof d.orderId === "string" && d.orderId
            ? "placed"
            : status === "paid"
              ? "pending"
              : null,
    fulfillmentIssue: typeof d.fulfillmentIssue === "string" ? d.fulfillmentIssue : null,
    printPrepState: mapPrintPrepState(kind, d.printPrep),
    printPrepProgress: mapPrintPrepProgress(kind, d.printPrep),
    testOrder: d.testOrder === true,
    digitalWaiver:
      d.digitalWaiver && typeof d.digitalWaiver === "object"
        ? (d.digitalWaiver as { accepted: boolean; acceptedAt: number })
        : null,
    withdrawal:
      d.withdrawal && typeof d.withdrawal === "object"
        ? (d.withdrawal as { requestedAt: number; declarationId: string; refunded: boolean })
        : null,
    amount: typeof d.amount === "number" ? d.amount : 0,
    currency: typeof d.currency === "string" ? d.currency : "USD",
    description: typeof d.description === "string" ? d.description : "",
    items,
    receiptUrl: typeof d.receiptUrl === "string" ? d.receiptUrl : null,
    invoiceNumber: typeof d.invoiceNumber === "string" ? d.invoiceNumber : null,
    creditNoteNumbers: Array.isArray(d.creditNoteNumbers)
      ? (d.creditNoteNumbers as unknown[]).filter((x): x is string => typeof x === "string")
      : [],
    refundedAmount: typeof d.refundedAmount === "number" ? d.refundedAmount : 0,
    orderId: typeof d.orderId === "string" ? d.orderId : null,
    createdAt: toMs(d.createdAt),
    updatedAt: toMs(d.updatedAt),
  };
}

/** Subscribe to the signed-in user's payments, newest-first. */
export function subscribeUserPayments(cb: (payments: UserPaymentRecord[]) => void): Unsubscribe {
  const uid = getFirebaseAuth().currentUser?.uid;
  if (!uid) {
    cb([]);
    return () => {};
  }
  const col = collection(getFirebaseDb(), `users/${uid}/payments`);
  return onSnapshot(
    col,
    (snap) => {
      const list = snap.docs.map((doc) => mapPayment(doc.id, doc.data() as Record<string, unknown>));
      list.sort(
        (a, b) => (b.createdAt ?? Number.POSITIVE_INFINITY) - (a.createdAt ?? Number.POSITIVE_INFINITY),
      );
      cb(list);
    },
    () => cb([]),
  );
}

/**
 * A print order paid in the app, read from its return URL: the payment and the
 * book it is for. A card that needs no redirect then confirms in place, without
 * reloading the studio. Null for anything else (it returns through the URL).
 */
export function inPlaceOrder(payment: InAppPayment): { paymentId: string; projectId: string | null } | null {
  if (!payment.returnUrl) return null;
  try {
    const params = new URL(payment.returnUrl).searchParams;
    const paymentId = params.get("payment");
    if (params.get("checkout") !== "success" || !paymentId) return null;
    return { paymentId, projectId: params.get("project") };
  } catch {
    return null;
  }
}
