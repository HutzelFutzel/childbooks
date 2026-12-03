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

/**
 * One version of the book on an order that mixes several (a hardcover and a
 * paperback, say). Absent from single-version orders, whose numbers are the
 * order-level ones exactly as before.
 */
export interface QuoteItemLine {
  /** The composed print SKU this line prints. */
  printSku: string;
  copies: number;
  /** One copy's sticker price for THIS version. */
  listUnitMinor: number;
  /** `listUnitMinor × copies`. */
  listItemsMinor: number;
  /**
   * This line's share of the order's charged books total. The discounts are
   * worked out once, on the whole books line, and the result is split across the
   * versions by their sticker share — so the lines always add up to exactly
   * `itemsMinor` and no version is discounted by a rounding the others aren't.
   */
  itemsMinor: number;
}

/** What the arithmetic needs to know about one version of the book. */
export interface QuoteItemInput {
  printSku: string;
  copies: number;
  listUnitMinor: number;
}

/** Every number on the order, as integers. What is shown is what is charged. */
export interface QuoteLines {
  currency: string;
  /** Every copy on the order, across all versions. */
  copies: number;
  /**
   * One copy's STICKER price: every discount, a plan perk included, is taken off
   * this. 0 when the order mixes versions at different prices — read `items`.
   */
  listUnitMinor: number;
  /** `listUnitMinor × copies`, or the sum of `items` when the order mixes versions. */
  listItemsMinor: number;
  /**
   * The versions, when there is more than one. Their copies, sticker and charged
   * totals add up to the order's; a single-version order leaves this out.
   */
  items?: QuoteItemLine[];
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
  /** Single-version orders: how many copies. Ignored when `items` is given. */
  copies?: number;
  /** Single-version orders: one copy's sticker price, before any perk. Ignored when `items` is given. */
  listUnitMinor?: number;
  /**
   * The versions on the order. One item is the same as passing `copies` and
   * `listUnitMinor`; two or more put an `items` breakdown on the result.
   */
  items?: QuoteItemInput[];
  listShippingMinor: number;
  perks?: StackEntry[];
  discount: QuoteDiscountPlan | null;
  taxBehavior: QuoteTaxBehavior;
  taxMinor: number;
}): QuoteLines {
  const { currency, listShippingMinor, taxBehavior, taxMinor } = input;
  const itemInputs: QuoteItemInput[] =
    input.items && input.items.length > 0
      ? input.items
      : [{ printSku: "", copies: input.copies ?? NaN, listUnitMinor: input.listUnitMinor ?? NaN }];
  for (const item of itemInputs) {
    if (!Number.isSafeInteger(item.copies) || item.copies < 1) {
      throw new QuoteArithmeticError("copies must be a positive integer");
    }
    if (!isMinor(item.listUnitMinor)) throw new QuoteArithmeticError("amounts must be non-negative integers in minor units");
  }
  if (!isMinor(listShippingMinor) || !isMinor(taxMinor)) {
    throw new QuoteArithmeticError("amounts must be non-negative integers in minor units");
  }
  const mixed = itemInputs.length > 1;
  const copies = itemInputs.reduce((sum, item) => sum + item.copies, 0);
  const listUnitMinor = mixed ? 0 : itemInputs[0].listUnitMinor;
  const listItemsMinor = itemInputs.reduce((sum, item) => sum + item.listUnitMinor * item.copies, 0);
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
  const items = mixed ? splitItems(itemInputs, itemsMinor, currency) : undefined;
  const lines: QuoteLines = {
    currency: currency.toUpperCase(),
    copies,
    listUnitMinor,
    listItemsMinor,
    ...(items ? { items } : {}),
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

/**
 * Split `totalMinor` into whole steps of the currency, in proportion to
 * `weights`, so the parts add up to exactly the total. Largest remainder, ties
 * to the earlier part: the same inputs always split the same way.
 */
export function allocateMinor(totalMinor: number, weights: readonly number[], currency: string): number[] {
  if (weights.length === 0) return [];
  const step = minorStep(currency);
  const units = Math.round(totalMinor / step);
  const weightSum = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  if (weightSum <= 0) return weights.map((_, i) => (i === 0 ? units * step : 0));
  const exact = weights.map((w) => (units * Math.max(0, w)) / weightSum);
  const parts = exact.map((x) => Math.floor(x));
  let left = units - parts.reduce((sum, p) => sum + p, 0);
  const order = exact
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; left > 0 && k < order.length; k++, left--) parts[order[k].i] += 1;
  return parts.map((p) => p * step);
}

function splitItems(inputs: QuoteItemInput[], itemsMinor: number, currency: string): QuoteItemLine[] {
  const list = inputs.map((item) => item.listUnitMinor * item.copies);
  const charged = allocateMinor(itemsMinor, list, currency);
  return inputs.map((item, i) => ({
    printSku: item.printSku,
    copies: item.copies,
    listUnitMinor: item.listUnitMinor,
    listItemsMinor: list[i],
    itemsMinor: charged[i],
  }));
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
  if (l.items !== undefined) {
    out.push(...itemProblems(l, step));
  } else if (l.listItemsMinor !== l.listUnitMinor * l.copies) {
    out.push("list items ≠ unit × copies");
  }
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

function itemProblems(l: QuoteLines, step: number): string[] {
  const out: string[] = [];
  const items = l.items;
  if (!Array.isArray(items) || items.length < 2) return ["an order with versions must list at least two"];
  let copies = 0;
  let list = 0;
  let charged = 0;
  for (const item of items) {
    if (
      !Number.isSafeInteger(item?.copies) ||
      item.copies < 1 ||
      !isMinor(item.listUnitMinor) ||
      !isMinor(item.listItemsMinor) ||
      !isMinor(item.itemsMinor)
    ) {
      return ["a version line is not made of non-negative integers"];
    }
    if (typeof item.printSku !== "string" || !item.printSku.trim()) out.push("a version line has no print SKU");
    if (item.listItemsMinor !== item.listUnitMinor * item.copies) out.push("a version's list items ≠ unit × copies");
    if (step > 1 && (item.listUnitMinor % step !== 0 || item.itemsMinor % step !== 0)) {
      out.push(`a version line is not a multiple of ${step} in ${l.currency}`);
    }
    copies += item.copies;
    list += item.listItemsMinor;
    charged += item.itemsMinor;
  }
  if (copies !== l.copies) out.push("version copies ≠ order copies");
  if (list !== l.listItemsMinor) out.push("version list items ≠ order list items");
  if (charged !== l.itemsMinor) out.push("version charges ≠ order items");
  if (l.listUnitMinor !== 0) out.push("a mixed order has no single unit price");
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

/** One books line per version, each charged exactly its share (see {@link QuoteItemLine}). */
export function bookChargeLines(l: QuoteLines): (BookChargeLine & { printSku: string | null; copies: number })[] {
  if (!l.items) return [{ ...bookChargeLine(l.itemsMinor, l.copies), printSku: null, copies: l.copies }];
  return l.items.map((item) => ({ ...bookChargeLine(item.itemsMinor, item.copies), printSku: item.printSku, copies: item.copies }));
}

// ---- Identity ---------------------------------------------------------------

/**
 * What a quote was priced for. Checkout recomputes this from the order it was
 * given and refuses a quote that was made for something else — so a quote can
 * never be spent on a different book, address, speed or code than the customer
 * was shown.
 */
export interface QuoteInputs {
  /** The composed print SKU (it already encodes the chosen variant). The first version's, on a mixed order. */
  printSku: string;
  copies: number;
  /** The page count that is printed, after the binding's own rounding. */
  pages: number;
  /**
   * Every version, when the order has more than one (the top-level fields then
   * repeat the first). Left out of single-version orders, so their identity is
   * exactly what it always was.
   */
  items?: QuoteInputItem[];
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

export interface QuoteInputItem {
  printSku: string;
  copies: number;
  pages: number;
}

/** The versions a quote was made for, whichever shape it was stored in. */
export function quoteInputItems(i: QuoteInputs): QuoteInputItem[] {
  return i.items && i.items.length > 0 ? i.items : [{ printSku: i.printSku, copies: i.copies, pages: i.pages }];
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
    ...(i.items && i.items.length > 1
      ? [i.items.map((item) => [clean(item.printSku), item.copies, item.pages])]
      : []),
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
