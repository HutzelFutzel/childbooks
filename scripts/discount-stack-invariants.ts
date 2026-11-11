/**
 * Invariants for how discounts combine and when they are judged.
 *
 * The rules under test, from the product decision:
 *   - Discounts ADD UP on the same sticker price: 50% + 20% is 70% off, for a
 *     member and a non-member alike.
 *   - At checkout a coupon or plan perk is applied exactly as saved. The only
 *     thing that can shrink it is the books running out (never below free).
 *   - Whether a discount is too generous is decided when an admin saves it
 *     (`discountPolicy`), with a message that says what and why.
 *
 * Pure, offline, against the SHIPPED modules.
 */
import assert from "node:assert/strict";
import {
  isPerkSource,
  stackDiscounts,
  stackedPercent,
  type StackEntry,
} from "../books-frontend/src/core/billing/discountStack";
import { composeQuoteLines, offerDiscountMinor } from "../books-frontend/src/core/billing/printQuote";
import { createCoupon, createMechanic, createRestrictions } from "../books-frontend/src/core/config/coupons";
import {
  couponPolicyIssues,
  planPolicyIssues,
  policyErrorMessage,
  policyErrors,
} from "../books-frontend/src/core/config/discountPolicy";
import type { DiscountImpact } from "../books-frontend/src/core/config/discountImpact";

let passed = 0;
function check(condition: unknown, message: string): void {
  assert.ok(condition, message);
  passed += 1;
}
function section(name: string): void {
  console.log(`  ${name}`);
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pct = (source: StackEntry["source"], percentOff: number, extra: Partial<StackEntry> = {}): StackEntry => ({
  source,
  label: source,
  percentOff,
  ...extra,
});

// ---------------------------------------------------------------------------------------------
section("discounts add up on the sticker");

{
  const r = stackDiscounts({ stickerMinor: 10000, currency: "USD", entries: [pct("plan", 20), pct("coupon", 50)] });
  check(r.discountMinor === 7000 && r.itemsMinor === 3000, "20% + 50% of $100.00 is $70.00 off");
  check(stackedPercent(10000, "USD", [pct("plan", 20), pct("coupon", 50)]) === 70, "reported as 70%");
  check(r.lines[0].amountMinor === 2000 && r.lines[1].amountMinor === 5000, "each line is a share of the SAME sticker");

  const member = stackDiscounts({ stickerMinor: 10000, currency: "USD", entries: [pct("coupon", 50)] });
  check(member.discountMinor === 5000, "a non-member's 50% is the same 50%");
}

section("the books never go below free, and nothing else shrinks a discount");

{
  const r = stackDiscounts({ stickerMinor: 10000, currency: "USD", entries: [pct("plan", 60), pct("coupon", 70)] });
  check(r.itemsMinor === 0 && r.discountMinor === 10000, "60% + 70% leaves the books free, not negative");
  check(r.lines[1].capped && r.lines[1].amountMinor === 4000, "the last discount is cut to what is left");
  check(!r.lines[0].capped, "the first is untouched");

  const big = stackDiscounts({ stickerMinor: 4199, currency: "EUR", entries: [pct("coupon", 50)] });
  check(big.discountMinor === 2100, "50% of €41.99 is rounded once, half up: €21.00");
}

section("a coupon's own cap limits that coupon, not the stack");

{
  const r = stackDiscounts({
    stickerMinor: 10000,
    currency: "USD",
    entries: [pct("plan", 10), pct("coupon", 50, { capMinor: 1500 })],
  });
  check(r.lines[1].amountMinor === 1500 && r.discountMinor === 2500, "the coupon stops at its own cap; the plan perk is whole");
}

section("an exact amount (a member price) and a percentage combine");

{
  const r = stackDiscounts({
    stickerMinor: 1000,
    currency: "USD",
    entries: [{ source: "member", label: "m", amountMinor: 300 }, pct("bundle", 20)],
  });
  check(r.itemsMinor === 500, "$10 sticker − $3 member price − 20% of $10 = $5");
}

section("totals are the sum of the lines, in any order, for any inputs");

{
  const next = rng(20260301);
  let ok = true;
  for (let i = 0; i < 4000; i++) {
    const sticker = Math.floor(next() * 200000);
    const entries: StackEntry[] = [];
    const n = 1 + Math.floor(next() * 4);
    for (let k = 0; k < n; k++) {
      entries.push(
        pct((["plan", "coupon", "referral", "campaign"] as const)[k % 4], Math.round(next() * 600) / 10),
      );
    }
    const r = stackDiscounts({ stickerMinor: sticker, currency: "USD", entries });
    const sum = r.lines.reduce((s, l) => s + l.amountMinor, 0);
    if (sum !== r.discountMinor || r.itemsMinor !== sticker - r.discountMinor || r.itemsMinor < 0) ok = false;
    // Without the books running out, the order they are listed in changes nothing.
    const wanted = entries.reduce((s, e) => s + stackDiscounts({ stickerMinor: sticker, currency: "USD", entries: [e] }).discountMinor, 0);
    if (wanted <= sticker) {
      const rev = stackDiscounts({ stickerMinor: sticker, currency: "USD", entries: [...entries].reverse() });
      if (rev.discountMinor !== r.discountMinor) ok = false;
    }
  }
  check(ok, "sum of lines = discount; items = sticker − discount; never negative; order-independent until free");
}

section("a quote: perks and an offer are separate lines, shipping is never discounted");

{
  const lines = composeQuoteLines({
    currency: "USD",
    copies: 2,
    listUnitMinor: 5000,
    listShippingMinor: 1200,
    perks: [pct("plan", 20)],
    discount: { kind: "stack", entries: [pct("coupon", 50)] },
    taxBehavior: "exclusive",
    taxMinor: 0,
  });
  check(lines.listItemsMinor === 10000, "two copies at the sticker price");
  check(lines.itemsMinor === 3000, "70% off the books line");
  check(lines.shippingMinor === 1200, "shipping is untouched");
  check(offerDiscountMinor(lines) === 5000, "the offer alone is the coupon's 50%");
  check(lines.discounts.filter((d) => isPerkSource(d.source)).length === 1, "the plan perk is its own line");
  check(lines.totalMinor === 4200, "books + shipping");
}

// ---------------------------------------------------------------------------------------------
section("the ceiling is enforced when a coupon is saved, never at checkout");

{
  const settings = { maxDiscountPct: 10 };
  const make = (over: Parameters<typeof createCoupon>[0], percentOff: number, ignore = false) =>
    createCoupon({
      name: "TEST",
      ...over,
      mechanic: { ...createMechanic("percentOff"), kind: "percentOff", percentOff, maxDiscountAmount: 0 },
      restrictions: { ...createRestrictions(), ignoreCatalogCeiling: ignore },
    });

  const above = couponPolicyIssues({ coupons: [make({ id: "a", status: "active" }, 50)] }, settings);
  check(above.length === 1 && above[0].severity === "error", "an active 50% coupon over a 10% ceiling is refused");
  check(above[0].message.includes("50%") && above[0].message.includes("10%"), "and the message says both numbers");
  check(
    above[0].message.includes("Allow above the catalog ceiling"),
    "and names the way out",
  );
  check(policyErrorMessage(above).length > 0, "and there is a message to throw");

  const draft = couponPolicyIssues({ coupons: [make({ id: "d", status: "draft" }, 50)] }, settings);
  check(draft.length === 1 && draft[0].severity === "warning", "a draft over the ceiling only warns — it can't go live like that");

  const allowed = couponPolicyIssues({ coupons: [make({ id: "o", status: "active", issuance: "generatedCodes" }, 50, true)] }, settings);
  check(allowed.length === 1 && allowed[0].severity === "warning" && policyErrors(allowed).length === 0, "with the override on it is allowed, with a warning");

  const open = couponPolicyIssues({ coupons: [make({ id: "p", status: "active", issuance: "sharedCode", sharedCode: "FREEBIE" }, 50, true)] }, settings);
  check(open.length === 1 && open[0].code === "above_ceiling_public" && open[0].severity === "warning", "an overridden PUBLIC coupon gets the stronger warning, not an error");

  check(couponPolicyIssues({ coupons: [make({ id: "ok", status: "active" }, 10)] }, settings).length === 0, "at the ceiling is fine");
  check(couponPolicyIssues({ coupons: [make({ id: "lo", status: "active" }, 5)] }, settings).length === 0, "below the ceiling is fine");

  const atCost = createCoupon({ id: "ac", status: "active", mechanic: createMechanic("printAtCost") });
  check(couponPolicyIssues({ coupons: [atCost] }, settings).length === 0, "print-at-cost has no percentage to hold to the ceiling");

  check(
    couponPolicyIssues({ coupons: [make({ id: "x", status: "active" }, 50)] }, { maxDiscountPct: 60 }).length === 0,
    "raising the ceiling clears it",
  );
}

section("plan perks are judged at save time too");

{
  const impact = (label: string, breakEven: number): DiscountImpact =>
    ({ itemLabel: label, basePct: 0, breakEvenDiscountPct: breakEven }) as unknown as DiscountImpact;
  const issues = planPolicyIssues(
    [
      { id: "p1", name: "Pro", printDiscountPct: 30 },
      { id: "p2", name: "Lite", printDiscountPct: 0 },
    ],
    [impact("Softcover", 25), impact("Hardcover", 60)],
    { maxDiscountPct: 20 },
  );
  check(issues.some((i) => i.code === "plan_above_ceiling"), "a perk above the ceiling is flagged");
  const below = issues.find((i) => i.code === "plan_below_cost");
  check(below?.message.includes("Softcover") === true && !below.message.includes("Hardcover"), "and names exactly the products it loses money on");
  check(policyErrors(issues).length === 0, "plans only warn: there is no override to ask for");
  check(!issues.some((i) => i.subjectId === "p2"), "a plan with no print discount has nothing to say");
}

console.log(`\n${passed} checks passed.`);
