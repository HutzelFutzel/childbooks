/**
 * Turn a paid purchase into invoice data (everything but the number).
 *
 * The source of truth is what Stripe Checkout actually charged: its line
 * items, with Stripe Tax's per-line VAT, discounts and the shipping rate, plus
 * the buyer's billing details. Nothing here knows about specific products: a
 * new product sold through Checkout produces its own lines automatically.
 */
import type Stripe from "stripe";
import { getFirestore } from "firebase-admin/firestore";
import { getStripe } from "../stripeClient";
import { ensureAdmin } from "../storage";
import type { AdminPaymentRecord } from "../payments";
import {
  invoiceLanguageFor,
  type InvoiceSettings,
} from "../../../books-frontend/src/core/invoices/settings";
import {
  isoDateIn,
  summarizeTaxes,
  sumTotals,
  type InvoiceBuyer,
  type InvoiceDocument,
  type InvoiceLine,
  type InvoiceTaxNote,
} from "../../../books-frontend/src/core/invoices/document";

/** Invoice data before a number is assigned. */
export type InvoiceDraft = Omit<InvoiceDocument, "number" | "series" | "sequence" | "issueDate" | "issuedAt">;

function db() {
  ensureAdmin();
  return getFirestore();
}

function countryLabel(code: string, language: string): string {
  try {
    return new Intl.DisplayNames([language], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function addressLines(address: Stripe.Address | null | undefined, language: string): string[] {
  if (!address) return [];
  const cityLine = [address.postal_code, address.city].filter(Boolean).join(" ");
  return [
    address.line1 ?? "",
    address.line2 ?? "",
    cityLine,
    address.state && address.state !== address.city ? address.state : "",
    address.country ? countryLabel(address.country, language) : "",
  ].filter((l) => l.trim());
}

/** "Visa •••• 4242", "PayPal", "SEPA Direct Debit" … from the charge. */
function paymentMethodLabel(charge: Stripe.Charge | null): string {
  const details = charge?.payment_method_details;
  if (!details) return "";
  if (details.card) {
    const brand = details.card.brand ? details.card.brand[0].toUpperCase() + details.card.brand.slice(1) : "Card";
    const wallet = details.card.wallet?.type;
    const walletLabel = wallet === "apple_pay" ? "Apple Pay" : wallet === "google_pay" ? "Google Pay" : null;
    const tail = details.card.last4 ? ` •••• ${details.card.last4}` : "";
    return walletLabel ? `${walletLabel} (${brand}${tail})` : `${brand}${tail}`;
  }
  const type = details.type ?? "";
  const known: Record<string, string> = {
    paypal: "PayPal",
    sepa_debit: "SEPA Direct Debit",
    klarna: "Klarna",
    link: "Link",
    ideal: "iDEAL",
    bancontact: "Bancontact",
    eps: "EPS",
    giropay: "giropay",
    sofort: "Sofort",
    revolut_pay: "Revolut Pay",
    amazon_pay: "Amazon Pay",
  };
  return known[type] ?? type.replace(/_/g, " ");
}

function taxNoteFor(reasons: (string | null | undefined)[], anyTax: boolean, settings: InvoiceSettings): InvoiceTaxNote {
  if (settings.tax.smallBusiness) return "smallBusiness";
  if (reasons.includes("reverse_charge")) return "reverseCharge";
  if (!anyTax && reasons.some((r) => r === "not_subject_to_tax" || r === "excluded_territory" || r === "not_collecting")) {
    return "notTaxed";
  }
  return null;
}

/** One invoice line from a Stripe amount set (line item or shipping). */
function lineFrom(args: {
  description: string;
  detail: string;
  quantity: number;
  totalMinor: number;
  taxMinor: number;
  taxes: { amount: number; rate: { percentage: number } }[] | undefined;
}): InvoiceLine {
  const quantity = Math.max(1, args.quantity);
  const netMinor = args.totalMinor - args.taxMinor;
  const rates = (args.taxes ?? []).map((t) => t.rate.percentage);
  const taxRate = rates.length ? rates.reduce((a, b) => a + b, 0) : null;
  return {
    description: args.description,
    detail: args.detail,
    quantity,
    unitNetMinor: Math.round(netMinor / quantity),
    netMinor,
    taxRate,
    taxMinor: args.taxMinor,
    grossMinor: args.totalMinor,
  };
}

/**
 * When the printed book left the printer, if the order has shipped. That is
 * the date of supply; until then the invoice prints the supply note instead.
 */
async function shippedDate(payment: AdminPaymentRecord, timeZone: string): Promise<string | null> {
  if (!payment.orderId) return null;
  try {
    const snap = await db().doc(`orders/${payment.orderId}`).get();
    const history = (snap.get("statusHistory") as { at?: number; stage?: string }[] | undefined) ?? [];
    // The neutral stage turns "complete" when the printer reports the order shipped.
    const shipped = history.find((h) => h.stage === "complete");
    if (shipped?.at) return isoDateIn(timeZone, shipped.at);
  } catch (err) {
    console.warn("[invoices] could not read the order's ship date", payment.orderId, err);
  }
  return null;
}

/**
 * Build the invoice for a paid purchase from its Checkout Session.
 * Throws when the purchase has no Checkout Session to read (it was never paid
 * through Checkout, or it predates storing the session id).
 */
export async function buildInvoiceDraft(
  payment: AdminPaymentRecord,
  settings: InvoiceSettings,
): Promise<InvoiceDraft> {
  const sessionId = payment.stripeSessionId ?? (await sessionIdFor(payment.id));
  if (!sessionId) throw new Error("This payment has no Stripe Checkout Session to invoice from.");
  const stripe = getStripe();
  const session = await stripe.checkout.sessions.retrieve(sessionId, {
    expand: ["shipping_cost.shipping_rate", "payment_intent.latest_charge"],
  });
  const items = await stripe.checkout.sessions.listLineItems(sessionId, {
    limit: 100,
    expand: ["data.taxes", "data.price.product"],
  });

  const customer = session.customer_details;
  const country = (customer?.address?.country ?? "").toUpperCase();
  const language = invoiceLanguageFor(settings, country || null);
  const labels = settings.texts[language].labels;
  const currency = (session.currency ?? payment.currency).toUpperCase();
  const reasons: (string | null)[] = [];

  const lines: InvoiceLine[] = items.data.map((item) => {
    const product = item.price?.product;
    const productDescription =
      product && typeof product === "object" && !("deleted" in product && product.deleted)
        ? ((product as Stripe.Product).description ?? "")
        : "";
    for (const t of item.taxes ?? []) reasons.push(t.taxability_reason);
    return lineFrom({
      description: item.description ?? "",
      detail: productDescription,
      quantity: item.quantity ?? 1,
      totalMinor: item.amount_total,
      taxMinor: item.amount_tax,
      taxes: item.taxes?.filter((t) => t.amount !== 0 || t.taxability_reason !== "not_collecting"),
    });
  });

  const shipping = session.shipping_cost;
  if (shipping && shipping.amount_total !== 0) {
    const rate = shipping.shipping_rate;
    const rateName = rate && typeof rate === "object" ? (rate.display_name ?? "") : "";
    for (const t of shipping.taxes ?? []) reasons.push(t.taxability_reason);
    lines.push(
      lineFrom({
        description: labels.shipping,
        detail: rateName && rateName !== labels.shipping ? rateName : "",
        quantity: 1,
        totalMinor: shipping.amount_total,
        taxMinor: shipping.amount_tax,
        taxes: shipping.taxes,
      }),
    );
  }

  const totals = sumTotals(lines);
  if (session.amount_total != null && totals.grossMinor !== session.amount_total) {
    // Never expected: every amount above is Stripe's own. Logged loudly rather
    // than "fixed", because an invoice must show what was actually charged.
    console.error("[invoices] line total differs from the session total", payment.id, totals.grossMinor, session.amount_total);
  }

  const pi = session.payment_intent && typeof session.payment_intent === "object" ? session.payment_intent : null;
  const charge = pi?.latest_charge && typeof pi.latest_charge === "object" ? pi.latest_charge : null;
  const vatId = (customer?.tax_ids ?? []).map((t) => t.value).find(Boolean) ?? "";
  const buyer: InvoiceBuyer = {
    name: customer?.individual_name || customer?.name || "",
    company: customer?.business_name || "",
    email: customer?.email ?? "",
    addressLines: addressLines(customer?.address, language),
    country,
    vatId,
  };
  const paidAt = payment.paidAt ?? (charge?.created ? charge.created * 1000 : session.created * 1000);
  // Downloads, Sparks and anything else delivered at once are supplied the
  // moment they're paid; a printed book on the day it ships.
  const supplyDate =
    payment.kind === "order" ? await shippedDate(payment, settings.timeZone) : isoDateIn(settings.timeZone, paidAt);

  return {
    version: 1,
    type: "invoice",
    language,
    currency,
    seller: { ...settings.seller },
    smallBusiness: settings.tax.smallBusiness,
    buyer,
    lines,
    taxes: summarizeTaxes(lines),
    totals,
    taxNote: taxNoteFor(reasons, totals.taxMinor !== 0, settings),
    supplyDate,
    payment: {
      paidAt,
      method: paymentMethodLabel(charge),
      reference: pi?.id ?? payment.stripePaymentIntentId ?? "",
    },
    refs: {
      paymentId: payment.id,
      kind: payment.kind,
      ownerUid: payment.ownerUid,
      orderId: payment.orderId,
      stripeSessionId: sessionId,
      stripePaymentIntentId: pi?.id ?? payment.stripePaymentIntentId,
      correctsNumber: null,
      reason: "",
    },
    test: payment.testOrder,
  };
}

async function sessionIdFor(paymentId: string): Promise<string | null> {
  const snap = await db().doc(`payments/${paymentId}`).get();
  const id = snap.get("stripeSessionId");
  return typeof id === "string" && id ? id : null;
}

/**
 * The lines of a credit note against `original`.
 *   - `amountMinor` undefined, or the whole remaining amount of a full credit:
 *     every original line, negated.
 *   - a partial amount: one "Refund" line per VAT rate, split in proportion to
 *     what each rate contributed to the invoice, so the VAT credited matches
 *     the VAT charged.
 */
export function creditLines(original: InvoiceDocument, amountMinor: number | undefined, refundLabel: string): InvoiceLine[] {
  const full = amountMinor === undefined || amountMinor >= original.totals.grossMinor;
  if (full) {
    return original.lines.map((l) => ({
      ...l,
      unitNetMinor: -l.unitNetMinor,
      netMinor: -l.netMinor,
      taxMinor: -l.taxMinor,
      grossMinor: -l.grossMinor,
    }));
  }
  const total = original.totals.grossMinor || 1;
  const rows = original.taxes.map((t) => ({ rate: t.rate, gross: t.netMinor + t.taxMinor }));
  let remaining = amountMinor;
  return rows
    .map((row, i) => {
      const gross = i === rows.length - 1 ? remaining : Math.round((amountMinor * row.gross) / total);
      remaining -= gross;
      const tax = row.rate ? Math.round((gross * row.rate) / (100 + row.rate)) : 0;
      const net = gross - tax;
      const line: InvoiceLine = {
        description: `${refundLabel} – ${original.number}`,
        detail: "",
        quantity: 1,
        unitNetMinor: -net,
        netMinor: -net,
        taxRate: original.smallBusiness ? null : row.rate,
        taxMinor: -tax,
        grossMinor: -gross,
      };
      return line;
    })
    .filter((l) => l.grossMinor !== 0);
}
