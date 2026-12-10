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
import { InvoiceError } from "./errors";
import {
  invoiceLanguageFor,
  type InvoiceSettings,
} from "../../../books-frontend/src/core/invoices/settings";
import {
  formatInvoiceDate,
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

/**
 * What the register keeps of a paid membership invoice from Stripe Billing
 * (`membershipInvoices/{stripeInvoiceId}`): enough to list it, link the
 * invoice we issue for it, and keep its credit notes level with refunds.
 */
export interface MembershipInvoiceRecord {
  /** The Stripe invoice id (in_…), also the record id. */
  id: string;
  kind: "subscription";
  ownerUid: string;
  planId: string;
  /** The plan's name when paid, for the member's email. */
  planName?: string;
  interval: string;
  /** The service period billed (Unix seconds), when Stripe gave one. */
  periodStart?: number | null;
  periodEnd?: number | null;
  subscriptionId: string | null;
  /** Upper-case ISO code. */
  currency: string;
  /** What was charged, tax included, in minor units. */
  totalMinor: number;
  refundedMinor: number;
  status: "paid" | "partially_refunded" | "refunded";
  description: string;
  paidAt: number;
  stripePaymentIntentId: string | null;
  invoiceNumber?: string;
  creditNoteNumbers?: string[];
  /** Invoice and credit-note numbers already emailed to the member. */
  emailedNumbers?: string[];
}

/** The VAT percentage of each Stripe tax rate, read once per id. */
const taxRatePercent = new Map<string, number | null>();

async function percentageOf(tax: Stripe.InvoiceLineItem.Tax): Promise<number | null> {
  const ref = tax.tax_rate_details?.tax_rate;
  const id = typeof ref === "string" ? ref : null;
  if (id) {
    if (!taxRatePercent.has(id)) {
      try {
        const rate = await getStripe().taxRates.retrieve(id);
        taxRatePercent.set(id, rate.effective_percentage ?? rate.percentage ?? null);
      } catch (err) {
        console.warn("[invoices] could not read a Stripe tax rate", id, err);
        taxRatePercent.set(id, null);
      }
    }
    const known = taxRatePercent.get(id);
    if (known != null) return known;
  }
  // Fall back to what was actually charged on what: the simplest rate that
  // explains the (rounded) tax on this base, e.g. 160 on 839 is 19%, not 19.07%.
  if (tax.taxable_amount && tax.taxable_amount !== 0) return rateFromAmounts(tax.amount, tax.taxable_amount);
  return null;
}

/** The rate with the fewest decimals that, rounded to minor units, gives `taxMinor` on `baseMinor`. */
export function rateFromAmounts(taxMinor: number, baseMinor: number): number {
  const base = Math.abs(baseMinor);
  const tax = Math.abs(taxMinor);
  if (tax === 0) return 0;
  // Tax added on top is rounded from the net; tax included in a price is
  // rounded from the gross (net + tax). Any rate either way could produce is a fit.
  const gross = base + tax;
  const fromGross = (t: number) => (100 * (t / gross)) / (1 - t / gross);
  const low = Math.min(((tax - 0.5) / base) * 100, fromGross(tax - 0.5));
  const high = Math.max(((tax + 0.5) / base) * 100, fromGross(tax + 0.5));
  for (const step of [1, 0.1, 0.01]) {
    const candidate = Math.ceil(low / step - 1e-9) * step;
    if (candidate <= high + 1e-9) return Math.round(candidate * 100) / 100;
  }
  return Math.round((tax / base) * 10000) / 100;
}

/**
 * Build the invoice for a paid membership invoice from Stripe Billing.
 *
 * Its lines are Stripe's own invoice lines (the plan, prorations on a plan
 * change), each with the VAT Stripe Tax charged on it, after discounts. The
 * buyer is who Stripe billed: the name, address and VAT ids it snapshotted on
 * the invoice. The service period goes on each line; the date of supply is the
 * start of the period billed.
 */
export async function buildMembershipInvoiceDraft(
  record: MembershipInvoiceRecord,
  settings: InvoiceSettings,
): Promise<InvoiceDraft> {
  const stripe = getStripe();
  const invoice = await stripe.invoices.retrieve(record.id);
  const lineItems: Stripe.InvoiceLineItem[] = [];
  for await (const item of stripe.invoices.listLineItems(record.id, { limit: 100 })) lineItems.push(item);

  const country = (invoice.customer_address?.country ?? "").toUpperCase();
  const language = invoiceLanguageFor(settings, country || null);
  const currency = (invoice.currency ?? record.currency).toUpperCase();
  const period = (start: number, end: number) =>
    `${formatInvoiceDate(isoDateIn(settings.timeZone, start * 1000), language)} – ${formatInvoiceDate(
      isoDateIn(settings.timeZone, end * 1000),
      language,
    )}`;

  // Two readings of a Stripe line, and the one that adds up to what Stripe
  // charged wins:
  //   - "taxable": net = the amount Stripe calculated the tax on, gross = net + tax.
  //   - "amount":  the line amount after discounts, tax added on top when exclusive.
  // An invoice that doesn't add up to the charge is refused, never issued.
  const build = async (mode: "taxable" | "amount") => {
    const out: InvoiceLine[] = [];
    for (const item of lineItems) {
      const taxes = item.taxes ?? [];
      const discount = (item.discount_amounts ?? []).reduce((sum, d) => sum + d.amount, 0);
      const taxMinor = taxes.reduce((sum, t) => sum + t.amount, 0);
      const inclusive = taxes.some((t) => t.tax_behavior === "inclusive");
      // Several taxes on one line (state + county) are each on the same base.
      const taxable = taxes.find((t) => typeof t.taxable_amount === "number")?.taxable_amount;
      const totalMinor =
        mode === "taxable" && typeof taxable === "number"
          ? taxable + taxMinor
          : inclusive
            ? item.amount - discount
            : item.amount - discount + taxMinor;
      const charged = taxes.filter((t) => t.amount !== 0 || t.taxability_reason !== "not_collecting");
      const rates = await Promise.all(
        charged.map(async (t) => ({ amount: t.amount, rate: { percentage: (await percentageOf(t)) ?? 0 } })),
      );
      out.push(
        lineFrom({
          description: item.description ?? record.description,
          detail: item.period?.start && item.period?.end ? period(item.period.start, item.period.end) : "",
          quantity: item.quantity ?? 1,
          totalMinor,
          taxMinor,
          taxes: rates,
        }),
      );
    }
    return out;
  };

  let lines = await build("taxable");
  if (sumTotals(lines).grossMinor !== invoice.total) {
    const byAmount = await build("amount");
    if (sumTotals(byAmount).grossMinor !== invoice.total) {
      console.error("[invoices] membership lines don't add up to the Stripe invoice", record.id, invoice.total);
      throw new InvoiceError(
        `The lines of Stripe invoice ${record.id} don't add up to what was charged (${invoice.total}); not invoiced. Check the invoice in Stripe.`,
        422,
      );
    }
    lines = byAmount;
  }
  if (lineItems.length === 0) throw new InvoiceError(`Stripe invoice ${record.id} has no lines; not invoiced.`, 422);
  const totals = sumTotals(lines);
  const reasons: (string | null)[] = lineItems.flatMap((item) => (item.taxes ?? []).map((t) => t.taxability_reason));
  const periodStart = lineItems.reduce<number | null>(
    (min, item) => (item.period?.start && (min === null || item.period.start < min) ? item.period.start : min),
    null,
  );

  let charge: Stripe.Charge | null = null;
  if (record.stripePaymentIntentId) {
    try {
      const pi = await stripe.paymentIntents.retrieve(record.stripePaymentIntentId, { expand: ["latest_charge"] });
      charge = pi.latest_charge && typeof pi.latest_charge === "object" ? pi.latest_charge : null;
    } catch (err) {
      console.warn("[invoices] could not read the membership payment", record.id, err);
    }
  }

  const buyer: InvoiceBuyer = {
    name: invoice.customer_name ?? "",
    company: "",
    email: invoice.customer_email ?? "",
    addressLines: addressLines(invoice.customer_address, language),
    country,
    vatId: (invoice.customer_tax_ids ?? []).map((t) => t.value).find(Boolean) ?? "",
  };
  // A business buyer: Stripe keeps one name, which checkout fills with the
  // business name when a VAT id is given.
  if (buyer.vatId) {
    buyer.company = buyer.name;
    buyer.name = "";
  }
  const paidAt = record.paidAt || (invoice.status_transitions?.paid_at ?? invoice.created) * 1000;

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
    supplyDate: isoDateIn(settings.timeZone, periodStart ? periodStart * 1000 : paidAt),
    payment: {
      paidAt,
      method: paymentMethodLabel(charge),
      reference: record.stripePaymentIntentId ?? record.id,
    },
    refs: {
      paymentId: record.id,
      kind: "subscription",
      ownerUid: record.ownerUid,
      orderId: null,
      stripeSessionId: null,
      stripePaymentIntentId: record.stripePaymentIntentId,
      stripeInvoiceId: record.id,
      correctsNumber: null,
      reason: "",
    },
    // Like a sandbox payment, a sandbox membership is invoiced as a real one:
    // only an admin's test order is a test.
    test: false,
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
