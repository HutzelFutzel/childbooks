/**
 * The print-order quote: the ONE definition of what an order costs.
 *
 * Pricing used to be computed in three places that never compared notes — the
 * order dialog subtracted a coupon on its own, the coupon preview ran a
 * different evaluator from checkout, and checkout then re-priced from scratch
 * and charged whatever came out. Each was individually reasonable; together a
 * customer could be shown one total, told "50% off" by Stripe, and charged a
 * third.
 *
 * The rule here is the standard one for money: the server decides every number
 * exactly once, writes it down (a quote), shows exactly that to the customer,
 * and charges exactly that. Nothing downstream re-derives a price.
 *
 * Everything in this file is pure integer arithmetic in the currency's minor
 * units, so the same function can be run by the server that produces a quote,
 * by the check that proves its invariants, and by anything that wants to audit
 * one — and so rounding happens in exactly one place, once, on the line total.
 * It deliberately never rounds per copy and multiplies, which is how two copies
 * of a €41.99 book at 50% off used to come out a cent away from what was shown.
 */
import type { AddressValidation } from "../fulfillment/types";

// ---- Minor units ------------------------------------------------------------

import { minorStep, toMinorUnits, fromMinorUnits } from "./minorUnits";
import { isPerkSource, stackDiscounts, type StackEntry, type StackedLine } from "./discountStack";

export { minorStep, toMinorUnits, fromMinorUnits };
export type { StackEntry, StackedLine };

// ---- The arithmetic ---------------------------------------------------------

export type QuoteTaxBehavior = "inclusive" | "exclusive";

/**
 * How the offers a buyer holds are taken off, decided upstream by the one resolver.
 *
 * Perks (plan, member price, bundle) are not part of this: they are passed as
 * `perks` and always apply. Everything here is on top of them.
 */
export type QuoteDiscountPlan =
  | {
      /** One percentage of the sticker books line. Kept for callers with a single offer. */
      kind: "percent";
      percentOff: number;
      /** The offer's "up to" amount. The discount never exceeds it. */
      capMinor?: number | null;
    }
  | {
      /** Several offers, each its own percentage (or exact amount) of the same sticker line. */
      kind: "stack";
      entries: StackEntry[];
    }
  | {
      /** Print at cost: replaces both the books and the shipping charge. */
      kind: "atCost";
      itemsMinor: number;
      shippingMinor: number;
    };

/** Every number on the order, as integers. What is shown is what is charged. */
export interface QuoteLines {
  currency: string;
  copies: number;
  /** One copy's STICKER price: every discount, a plan perk included, is taken off this. */
  listUnitMinor: number;
  /** `listUnitMinor × copies`. */
  listItemsMinor: number;
  /** Shipping before any offer. */
  listShippingMinor: number;
  /** Everything taken off, books and (for at-cost) shipping: the sum of `discounts`. */
  discountMinor: number;
  /** Each discount as its own line, in the order it was taken off. Their sum is `discountMinor`. */
  discounts: StackedLine[];
  /** What the books line is actually charged. */
  itemsMinor: number;
  /** What shipping is actually charged. */
  shippingMinor: number;
  /** `itemsMinor + shippingMinor`. Includes tax when `taxBehavior` is inclusive. */
  subtotalMinor: number;
  taxBehavior: QuoteTaxBehavior;
  /** Tax contained in (inclusive) or added on top of (exclusive) the subtotal. */
  taxMinor: number;
  /** The exact amount Stripe will take. */
  totalMinor: number;
}

export class QuoteArithmeticError extends Error {}

function isMinor(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
}

/**
 * Build the lines of a quote.
 *
 * Every discount is a share of the SAME sticker books line and they add up (see
 * `discountStack.ts`). Each is computed ONCE, on the whole line, rounding half up
 * in exact integer arithmetic — never per copy: per-copy rounding then
 * multiplying is a different number from rounding the line, and having both in
 * the system is how a preview and a charge drift apart.
 *
 * `perks` (plan, member price, bundle) always apply. `discount` is what the buyer
 * holds or typed, on top of them.
 */
export function composeQuoteLines(input: {
  currency: string;
  copies: number;
  /** One copy's sticker price, before any perk. */
  listUnitMinor: number;
  listShippingMinor: number;
  perks?: StackEntry[];
  discount: QuoteDiscountPlan | null;
  taxBehavior: QuoteTaxBehavior;
  taxMinor: number;
}): QuoteLines {
  const { currency, copies, listUnitMinor, listShippingMinor, taxBehavior, taxMinor } = input;
  if (!Number.isSafeInteger(copies) || copies < 1) throw new QuoteArithmeticError("copies must be a positive integer");
  if (!isMinor(listUnitMinor) || !isMinor(listShippingMinor) || !isMinor(taxMinor)) {
    throw new QuoteArithmeticError("amounts must be non-negative integers in minor units");
  }
  const listItemsMinor = listUnitMinor * copies;
  const perks = input.perks ?? [];
  const plan = input.discount;

  let entries: StackEntry[] = perks;
  if (plan?.kind === "percent") {
    entries = [
      ...perks,
      { source: "coupon", label: "Discount", percentOff: plan.percentOff, capMinor: plan.capMinor ?? null },
    ];
  } else if (plan?.kind === "stack") {
    entries = [...perks, ...plan.entries];
  }
  const stacked = stackDiscounts({ stickerMinor: listItemsMinor, currency, entries });
  let itemsMinor = stacked.itemsMinor;
  let shippingMinor = listShippingMinor;
  let discounts = stacked.lines;

  if (plan?.kind === "atCost") {
    if (!isMinor(plan.itemsMinor) || !isMinor(plan.shippingMinor)) {
      throw new QuoteArithmeticError("at-cost amounts must be non-negative integers");
    }
    // An at-cost price above what the buyer would otherwise pay is not a
    // discount. Refusing to apply it here, rather than trusting the caller, is
    // what keeps this offer from ever raising the price it was meant to lower.
    if (plan.itemsMinor + plan.shippingMinor < stacked.itemsMinor + listShippingMinor) {
      itemsMinor = plan.itemsMinor;
      shippingMinor = plan.shippingMinor;
      const off = listItemsMinor + listShippingMinor - itemsMinor - shippingMinor;
      discounts = [
        {
          source: "coupon",
          label: "Printed at cost",
          percentOff: listItemsMinor > 0 ? Math.round((off / listItemsMinor) * 1000) / 10 : 0,
          amountMinor: off,
          capped: false,
        },
      ];
    }
  }

  const subtotalMinor = itemsMinor + shippingMinor;
  if (taxBehavior === "inclusive" && taxMinor > subtotalMinor) {
    throw new QuoteArithmeticError("inclusive tax cannot exceed the subtotal");
  }
  const totalMinor = taxBehavior === "exclusive" ? subtotalMinor + taxMinor : subtotalMinor;
  const lines: QuoteLines = {
    currency: currency.toUpperCase(),
    copies,
    listUnitMinor,
    listItemsMinor,
    listShippingMinor,
    discountMinor: listItemsMinor + listShippingMinor - subtotalMinor,
    discounts,
    itemsMinor,
    shippingMinor,
    subtotalMinor,
    taxBehavior,
    taxMinor,
    totalMinor,
  };
  const problems = quoteProblems(lines);
  if (problems.length > 0) throw new QuoteArithmeticError(problems.join("; "));
  return lines;
}

/** What the buyer's own offers took off — everything that isn't a standing perk. */
export function offerDiscountMinor(l: QuoteLines): number {
  return l.discounts.reduce((sum, d) => (isPerkSource(d.source) ? sum : sum + d.amountMinor), 0);
}

/**
 * Everything that must be true of a set of lines. Empty means sound.
 *
 * Run before a quote is stored and again before it is charged, so a quote that
 * was damaged on the way (a hand edit, a partial write) cannot reach Stripe.
 */
export function quoteProblems(l: QuoteLines): string[] {
  const out: string[] = [];
  const ints: [string, number][] = [
    ["listUnitMinor", l.listUnitMinor],
    ["listItemsMinor", l.listItemsMinor],
    ["listShippingMinor", l.listShippingMinor],
    ["discountMinor", l.discountMinor],
    ["itemsMinor", l.itemsMinor],
    ["shippingMinor", l.shippingMinor],
    ["subtotalMinor", l.subtotalMinor],
    ["taxMinor", l.taxMinor],
    ["totalMinor", l.totalMinor],
  ];
  for (const [name, value] of ints) {
    if (!isMinor(value)) out.push(`${name} is not a non-negative integer (${String(value)})`);
  }
  if (out.length > 0) return out;
  const step = minorStep(l.currency);
  if (l.listItemsMinor !== l.listUnitMinor * l.copies) out.push("list items ≠ unit × copies");
  if (l.itemsMinor + l.shippingMinor !== l.subtotalMinor) out.push("items + shipping ≠ subtotal");
  if (l.listItemsMinor + l.listShippingMinor - l.discountMinor !== l.subtotalMinor) {
    out.push("list − discount ≠ subtotal");
  }
  if (l.discountMinor > l.listItemsMinor + l.listShippingMinor) out.push("discount exceeds the order");
  // A quote stored before discounts were itemised has no lines to show or audit:
  // refused here, so the customer is re-quoted rather than charged a price whose
  // parts nobody can read back.
  if (!Array.isArray(l.discounts)) {
    out.push("discount lines are missing");
  } else {
    let sum = 0;
    for (const d of l.discounts) {
      if (!isMinor(d?.amountMinor)) {
        out.push("a discount line is not a non-negative integer");
        break;
      }
      sum += d.amountMinor;
    }
    if (sum !== l.discountMinor) out.push("discount lines ≠ total discount");
  }
  const expectedTotal = l.taxBehavior === "exclusive" ? l.subtotalMinor + l.taxMinor : l.subtotalMinor;
  if (l.totalMinor !== expectedTotal) out.push("total ≠ subtotal (+ exclusive tax)");
  if (l.taxBehavior === "inclusive" && l.taxMinor > l.subtotalMinor) out.push("inclusive tax exceeds subtotal");
  if (step > 1) {
    for (const [name, value] of ints) {
      if (value % step !== 0) out.push(`${name} is not a multiple of ${step} in ${l.currency}`);
    }
  }
  return out;
}

/** The books line as Stripe will be asked to charge it. */
export interface BookChargeLine {
  quantity: number;
  /** Per unit, in minor units. `quantity × unitAmountMinor` is exactly the books charge. */
  unitAmountMinor: number;
  /**
   * True when the copies could not be split into equal whole-cent units, so the
   * line is sent as one item. The alternative — a per-copy price rounded to a
   * cent — would make the Stripe total differ from the quote by up to a cent
   * per copy.
   */
  collapsed: boolean;
}

export function bookChargeLine(itemsMinor: number, copies: number): BookChargeLine {
  if (copies >= 1 && itemsMinor % copies === 0 && (itemsMinor / copies) % 1 === 0) {
    return { quantity: copies, unitAmountMinor: itemsMinor / copies, collapsed: false };
  }
  return { quantity: 1, unitAmountMinor: itemsMinor, collapsed: true };
}

// ---- Identity ---------------------------------------------------------------

/**
 * What a quote was priced for. Checkout recomputes this from the order it was
 * given and refuses a quote that was made for something else — so a quote can
 * never be spent on a different book, address, speed or code than the customer
 * was shown.
 */
export interface QuoteInputs {
  /** The composed print SKU (it already encodes the chosen variant). */
  printSku: string;
  copies: number;
  /** The page count that is printed, after the binding's own rounding. */
  pages: number;
  shippingMethod: string;
  destinationCountry: string;
  address: {
    line1: string;
    line2: string;
    city: string;
    state: string;
    postalCode: string;
  };
  /** The normalised code that was APPLIED, or null. A rejected code is not part of a quote. */
  couponCode: string | null;
}

function clean(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ");
}

/** A stable string for the inputs: same order, same normalisation, every time. */
export function canonicalQuoteInputs(i: QuoteInputs): string {
  return JSON.stringify([
    clean(i.printSku),
    i.copies,
    i.pages,
    clean(i.shippingMethod),
    clean(i.destinationCountry).toUpperCase(),
    clean(i.address.line1),
    clean(i.address.line2),
    clean(i.address.city),
    clean(i.address.state),
    clean(i.address.postalCode),
    i.couponCode ? clean(i.couponCode).toUpperCase() : "",
  ]);
}

// ---- What the customer is shown ----------------------------------------------

export type QuoteTaxStatus =
  /** Stripe Tax computed this order's tax (which may legitimately be none). */
  | "calculated"
  /** Stripe Tax is on but we hold no registration where this ships, so none is collected. */
  | "not_collecting"
  /** Tax is not configured for print orders. */
  | "off";

/** The quote as the browser receives it: integers and labels, nothing to derive. */
export interface PrintQuoteView {
  quoteId: string;
  /** Epoch ms after which checkout refuses this quote. */
  expiresAt: number;
  /** Includes `lines.discounts`: every discount as its own line, plan perk first. */
  lines: QuoteLines;
  /** The buyer's own offer (a code, a referral or campaign reward), apart from standing perks. */
  discount: {
    /** What the offer alone takes off. */
    amountMinor: number;
    percentOff: number;
    summary: string;
    notes: string[];
    /** The code that earned it, when a typed code did. */
    code: string | null;
    atCost: boolean;
  } | null;
  /** Why a code the customer typed did not apply. The quote itself is still valid. */
  couponRejection: { message: string } | null;
  taxStatus: QuoteTaxStatus;
  addressValidation: AddressValidation | null;
}

// ---- Digital purchases (ebook, Spark packs) -----------------------------------
//
// The same quote, for things with no shipping and one unit. Tax for these is
// worked out by Stripe Tax from the billing address typed on its payment page —
// nothing on our side knows the buyer's country — so a digital quote is exact up
// to tax: its lines are what Stripe is asked to charge before tax, and the
// payment is checked against them once Stripe has added its own.

/** What a digital quote was made for. Spark gifts price exactly like the pack itself. */
export interface DigitalQuoteInputs {
  kind: "ebook" | "pack";
  /** The project id (ebook) or the pack id. */
  subject: string;
  currency: string;
  /** The normalised code that was APPLIED, or null. */
  couponCode: string | null;
}

export function canonicalDigitalInputs(i: DigitalQuoteInputs): string {
  return JSON.stringify([
    i.kind,
    clean(i.subject),
    clean(i.currency).toUpperCase(),
    i.couponCode ? clean(i.couponCode).toUpperCase() : "",
  ]);
}

/** A digital quote as the browser receives it. */
export interface DigitalQuoteView {
  quoteId: string;
  expiresAt: number;
  lines: QuoteLines;
  /** The buyer's own offer, apart from standing perks (a member price, a print-owner bundle). */
  discount: {
    amountMinor: number;
    percentOff: number;
    summary: string;
    notes: string[];
    code: string | null;
  } | null;
  couponRejection: { message: string } | null;
}
