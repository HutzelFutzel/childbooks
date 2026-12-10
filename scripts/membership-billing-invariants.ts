/**
 * Membership billing invariants: the SHIPPED membership invoice builder and the
 * plan ↔ Stripe price sync, run offline against a fake Stripe
 * (`membership-billing/fakeStripe.ts`). See `check-membership-billing.mjs`.
 *
 * What must never happen:
 *   - an invoice that doesn't add up to what Stripe charged, or shows a VAT
 *     rate like 19.07%;
 *   - a subscriber on a replaced price no longer resolving to their plan (no
 *     perks, no Sparks, no invoice);
 *   - a sync that fails half-way leaving the config on an archived price;
 *   - saved invoice settings still excluding memberships after the switch.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { fake, pricingState, resetFake } from "./membership-billing/fakeStripe";
import { buildMembershipInvoiceDraft, rateFromAmounts, type MembershipInvoiceRecord } from "../functions/src/invoices/build";
import { syncPlanToStripeCollecting } from "../functions/src/plans";
import {
  createDefaultPlan,
  findPublicPlanByPriceId,
  normalizePlan,
  planTaxDrift,
  resolvePlanByPriceId,
  toPublicPlan,
  type PlanDefinition,
} from "../books-frontend/src/core/config/plans";
import { createDefaultInvoiceSettings, kindIsInvoiced, normalizeInvoiceSettings } from "../books-frontend/src/core/invoices/settings";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown): void {
  if (ok) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
  }
}
async function rejects(fn: () => Promise<unknown>): Promise<Error | null> {
  try {
    await fn();
    return null;
  } catch (err) {
    return err as Error;
  }
}

// ---- VAT rate from rounded amounts --------------------------------------------

console.log("VAT rate from amounts");
check("160 tax on 839 is 19%", rateFromAmounts(160, 839) === 19, rateFromAmounts(160, 839));
check("810 on 10000 is 8.1%", rateFromAmounts(810, 10000) === 8.1, rateFromAmounts(810, 10000));
check("55 on 1000 is 5.5%", rateFromAmounts(55, 1000) === 5.5);
check("negative proration keeps the rate", rateFromAmounts(-160, -839) === 19);
check("no tax is 0%", rateFromAmounts(0, 999) === 0);

// ---- Membership invoices -----------------------------------------------------------

const settings = createDefaultInvoiceSettings();
const PERIOD = { start: Date.UTC(2027, 0, 1) / 1000, end: Date.UTC(2027, 1, 1) / 1000 };

function record(id: string, currency: string, totalMinor: number): MembershipInvoiceRecord {
  return {
    id,
    kind: "subscription",
    ownerUid: "u1",
    planId: "storyteller",
    interval: "month",
    subscriptionId: "sub_1",
    currency,
    totalMinor,
    refundedMinor: 0,
    status: "paid",
    description: "Storyteller membership · monthly",
    paidAt: Date.UTC(2027, 0, 1),
    stripePaymentIntentId: null,
  };
}

function stripeInvoice(id: string, total: number, extra: Record<string, unknown> = {}) {
  fake.invoices[id] = {
    id,
    total,
    currency: "eur",
    created: PERIOD.start,
    status_transitions: { paid_at: PERIOD.start },
    customer_name: "Ada Lovelace",
    customer_email: "ada@example.com",
    customer_address: { country: "DE", line1: "Str. 1", postal_code: "10115", city: "Berlin" },
    customer_tax_ids: [],
    ...extra,
  };
}

function line(amount: number, taxes: any[], discount = 0) {
  return {
    amount,
    description: "1 × Storyteller (at €9.99 / month)",
    quantity: 1,
    period: PERIOD,
    discount_amounts: discount ? [{ amount: discount, discount: "di_1" }] : [],
    taxes,
  };
}

function tax(amount: number, taxable: number, behavior: "inclusive" | "exclusive", rateId: string | null, reason = "standard_rated") {
  return {
    amount,
    taxable_amount: taxable,
    tax_behavior: behavior,
    taxability_reason: reason,
    type: "tax_rate_details",
    tax_rate_details: rateId ? { tax_rate: rateId } : null,
  };
}

async function draftFor(rec: MembershipInvoiceRecord) {
  return buildMembershipInvoiceDraft(rec, settings);
}

console.log("\nMembership invoices");
{
  resetFake();
  fake.taxRates.txr_de = { percentage: 19, effective_percentage: 19 };
  stripeInvoice("in_incl", 999);
  fake.lineItems.in_incl = [line(999, [tax(160, 839, "inclusive", "txr_de")])];
  const d = await draftFor(record("in_incl", "EUR", 999));
  check("VAT-inclusive: gross is what was charged", d.totals.grossMinor === 999, d.totals);
  check("VAT-inclusive: net + VAT", d.totals.netMinor === 839 && d.totals.taxMinor === 160, d.totals);
  check("VAT-inclusive: rate is Stripe's 19%", d.lines[0].taxRate === 19, d.lines[0]);
  check("service period on the line", /2027/.test(d.lines[0].detail), d.lines[0].detail);
  check("supply date is the period start", d.supplyDate === "2027-01-01", d.supplyDate);
  check("invoices the membership by its Stripe invoice id", d.refs.paymentId === "in_incl" && d.refs.stripeInvoiceId === "in_incl" && d.refs.kind === "subscription");
}
{
  // Same invoice if Stripe's `amount` excluded the inclusive tax: still 9.99.
  resetFake();
  fake.taxRates.txr_de = { percentage: 19, effective_percentage: 19 };
  stripeInvoice("in_incl2", 999);
  fake.lineItems.in_incl2 = [line(839, [tax(160, 839, "inclusive", "txr_de")])];
  const d = await draftFor(record("in_incl2", "EUR", 999));
  check("either reading of a line's amount gives the charged total", d.totals.grossMinor === 999, d.totals);
}
{
  resetFake();
  fake.taxRates.txr_ny = { percentage: 8.875, effective_percentage: 8.875 };
  stripeInvoice("in_excl", 1088, { currency: "usd", customer_address: { country: "US", state: "NY" } });
  fake.lineItems.in_excl = [line(999, [tax(89, 999, "exclusive", "txr_ny")])];
  const d = await draftFor(record("in_excl", "USD", 1088));
  check("tax added at checkout: gross = price + tax", d.totals.grossMinor === 1088 && d.totals.netMinor === 999, d.totals);
}
{
  resetFake();
  // Tax rate not retrievable: the rate is worked out from the amounts.
  stripeInvoice("in_coupon", 499);
  fake.lineItems.in_coupon = [line(999, [tax(80, 419, "inclusive", "txr_gone")], 500)];
  const d = await draftFor(record("in_coupon", "EUR", 499));
  check("50% coupon: gross is the discounted charge", d.totals.grossMinor === 499, d.totals);
  check("unreadable tax rate falls back to the simplest fitting rate", d.lines[0].taxRate === 19, d.lines[0].taxRate);
}
{
  resetFake();
  fake.taxRates.txr_rc = { percentage: 0, effective_percentage: 0 };
  stripeInvoice("in_rc", 839, {
    customer_name: "Acme GmbH",
    customer_address: { country: "AT" },
    customer_tax_ids: [{ type: "eu_vat", value: "ATU12345678" }],
  });
  fake.lineItems.in_rc = [line(839, [tax(0, 839, "inclusive", "txr_rc", "reverse_charge")])];
  const d = await draftFor(record("in_rc", "EUR", 839));
  check("reverse charge: note and no VAT", d.taxNote === "reverseCharge" && d.totals.taxMinor === 0, { note: d.taxNote, totals: d.totals });
  check("business buyer: company and VAT id", d.buyer.company === "Acme GmbH" && d.buyer.vatId === "ATU12345678", d.buyer);
}
{
  resetFake();
  stripeInvoice("in_bad", 1500);
  fake.lineItems.in_bad = [line(999, [tax(160, 839, "inclusive", null)])];
  const err = await rejects(() => draftFor(record("in_bad", "EUR", 1500)));
  check("lines that don't add up to the charge are refused, not invoiced", Boolean(err && /don't add up/.test(err.message)), err?.message);
}
{
  resetFake();
  // A plan change: a credit for unused time and the new plan.
  fake.taxRates.txr_de = { percentage: 19, effective_percentage: 19 };
  stripeInvoice("in_prorate", 1500);
  fake.lineItems.in_prorate = [
    line(-999, [tax(-160, -839, "inclusive", "txr_de")]),
    line(2499, [tax(399, 2100, "inclusive", "txr_de")]),
  ];
  const d = await draftFor(record("in_prorate", "EUR", 1500));
  check("plan change: credit and new plan net to the charge", d.totals.grossMinor === 1500 && d.lines.length === 2, d.totals);
}

// ---- Plan ↔ Stripe price sync --------------------------------------------------------

function plan(prices: PlanDefinition["billing"]["prices"], legacyTax?: "inclusive" | "exclusive"): PlanDefinition {
  const base = createDefaultPlan();
  return normalizePlan({
    ...base,
    id: "storyteller",
    isFree: false,
    presentation: { ...base.presentation, name: "Storyteller" },
    billing: { stripeProductId: "prod_1", prices, ...(legacyTax ? { taxBehavior: legacyTax } : {}) },
  });
}
const settingsWith = (usd: "inclusive" | "exclusive") => ({
  tax: { perCurrency: { USD: { behavior: usd }, EUR: { behavior: "inclusive" }, GBP: { behavior: "inclusive" } } },
});

console.log("\nPlan prices");
{
  // A plan synced before prices recorded their tax behavior (plan-wide "inclusive").
  const legacy = plan(
    { USD: { month: { amount: 9.99, stripePriceId: "price_usd_old", active: true } } } as any,
    "inclusive",
  );
  check("legacy prices are known to be tax-inclusive", legacy.billing.prices.USD.month?.taxBehaviors?.sandbox === "inclusive");
  const drift = planTaxDrift(legacy, settingsWith("exclusive"));
  check("switching USD to exclusive shows the drift", drift.length === 1 && drift[0].currency === "USD" && drift[0].env === "sandbox", drift);
  check("no drift when the setting matches", planTaxDrift(legacy, settingsWith("inclusive")).length === 0);
}
{
  resetFake();
  pricingState.settings = settingsWith("exclusive");
  fake.prices.price_usd_old = { id: "price_usd_old", product: "prod_1", active: true, currency: "usd", unit_amount: 999, recurring: { interval: "month" }, tax_behavior: "inclusive" };
  fake.prices.price_eur = { id: "price_eur", product: "prod_1", active: true, currency: "eur", unit_amount: 999, recurring: { interval: "month" }, tax_behavior: "inclusive" };
  // Replaced before the config remembered superseded prices: only Stripe knows it.
  fake.prices.price_usd_ancient = { id: "price_usd_ancient", product: "prod_1", active: false, currency: "usd", unit_amount: 899, recurring: { interval: "month" }, tax_behavior: "inclusive" };
  const before = plan(
    {
      USD: { month: { amount: 9.99, stripePriceId: null, stripePriceIds: { sandbox: "price_usd_old" }, active: true } },
      EUR: { month: { amount: 9.99, stripePriceId: null, stripePriceIds: { sandbox: "price_eur" }, active: true } },
    } as any,
    "inclusive",
  );
  const { plan: after, errors } = await syncPlanToStripeCollecting(before, "sandbox");
  const usd = after.billing.prices.USD.month!;
  const eur = after.billing.prices.EUR.month!;
  check("sync ran clean", errors.length === 0, errors);
  check("USD gets a new tax-exclusive price", usd.stripePriceIds?.sandbox !== "price_usd_old" && fake.prices[usd.stripePriceIds!.sandbox!].tax_behavior === "exclusive");
  check("new price created before the old one is archived", fake.log.findIndex((l) => l.startsWith("create")) < fake.log.findIndex((l) => l === "update price_usd_old active=false"), fake.log);
  check("old USD price archived", fake.prices.price_usd_old.active === false);
  check("USD records it is exclusive in sandbox", usd.taxBehaviors?.sandbox === "exclusive");
  check("EUR (unchanged) keeps its price", eur.stripePriceIds?.sandbox === "price_eur" && !fake.log.some((l) => l.includes(" eur ")), fake.log);
  check("replaced price remembered", usd.supersededPriceIds?.includes("price_usd_old") === true, usd.supersededPriceIds);
  check("price history rebuilt from Stripe", usd.supersededPriceIds?.includes("price_usd_ancient") === true, usd.supersededPriceIds);
  check("no drift left", planTaxDrift(after, settingsWith("exclusive")).length === 0);

  // Subscribers on any old price still belong to the plan, server and storefront.
  const config = { version: 1 as const, plans: [after] };
  check("server: old price resolves to the plan", resolvePlanByPriceId(config, "price_usd_old")?.id === "storyteller");
  check("server: ancient price resolves to the plan", resolvePlanByPriceId(config, "price_usd_ancient")?.id === "storyteller");
  const pub = [toPublicPlan(after, "sandbox")];
  check("storefront: old price resolves to the plan", findPublicPlanByPriceId(pub, "price_usd_old")?.id === "storyteller");
  check("storefront: checkout uses the new price", pub[0].prices.USD.month?.priceId === usd.stripePriceIds?.sandbox);
  check("storefront: says tax is added", pub[0].prices.USD.month?.taxBehavior === "exclusive");
  check("an unknown price resolves to nothing", resolvePlanByPriceId(config, "price_other") === null);

  // Normalizing (a save round-trip) keeps all of it.
  const again = normalizePlan(JSON.parse(JSON.stringify(after)));
  check("history and tax behavior survive a save", again.billing.prices.USD.month?.supersededPriceIds?.length === 2 && again.billing.prices.USD.month?.taxBehaviors?.sandbox === "exclusive");
}
{
  resetFake();
  pricingState.settings = settingsWith("exclusive");
  // Both prices need replacing; Stripe refuses GBP.
  pricingState.settings.tax.perCurrency.GBP.behavior = "exclusive";
  fake.prices.price_usd = { id: "price_usd", product: "prod_1", active: true, currency: "usd", unit_amount: 999, recurring: { interval: "month" }, tax_behavior: "inclusive" };
  fake.prices.price_gbp = { id: "price_gbp", product: "prod_1", active: true, currency: "gbp", unit_amount: 899, recurring: { interval: "month" }, tax_behavior: "inclusive" };
  fake.failCreateFor = ["gbp"];
  const before = plan(
    {
      USD: { month: { amount: 9.99, stripePriceId: null, stripePriceIds: { sandbox: "price_usd" }, active: true } },
      GBP: { month: { amount: 8.99, stripePriceId: null, stripePriceIds: { sandbox: "price_gbp" }, active: true } },
    } as any,
    "inclusive",
  );
  const { plan: after, errors } = await syncPlanToStripeCollecting(before, "sandbox");
  check("a failed price is reported", errors.length === 1 && /GBP/.test(errors[0]), errors);
  check("the price that worked is kept (to be saved)", after.billing.prices.USD.month?.stripePriceIds?.sandbox !== "price_usd");
  check("the failed price stays on its old, still-active price", after.billing.prices.GBP.month?.stripePriceIds?.sandbox === "price_gbp" && fake.prices.price_gbp.active === true);
  check("the failed price still shows the drift, so it is retried", planTaxDrift(after, pricingState.settings).some((d) => d.currency === "GBP"));
}

// ---- Invoice settings --------------------------------------------------------------

console.log("\nInvoice settings");
{
  const v1 = normalizeInvoiceSettings({ version: 1, automation: { enabled: true, excludedKinds: ["subscription", "ebook"] } });
  check("saved v1 settings now invoice memberships", kindIsInvoiced(v1, "subscription") && !kindIsInvoiced(v1, "ebook"), v1.automation.excludedKinds);
  const v2 = normalizeInvoiceSettings({ ...v1, automation: { ...v1.automation, excludedKinds: ["subscription"] } });
  check("an exclusion chosen after the switch is kept", !kindIsInvoiced(v2, "subscription"));
  check("defaults invoice memberships", kindIsInvoiced(createDefaultInvoiceSettings(), "subscription"));
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
