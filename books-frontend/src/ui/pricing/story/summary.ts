/**
 * The handful of facts `/pricing` states in prose before any calculator: what
 * making costs (nothing), where printing starts per binding, where memberships
 * start. Used for the answer-first hero, the contents page, the "at a glance"
 * list and the structured data, so all four say the same thing.
 *
 * Every number is read from the public catalog and plans in the page's
 * currency, never typed — the summary can't drift from checkout.
 */
import type { PublicPlan } from "../../../core/config/plans";
import type { PricingSettings, PublicProduct } from "../../../core/config/products";
import { publicMarketsFor, publicUnitPrice } from "../../../core/config/productMath";
import { bindingNoun } from "../../../core/fulfillment";
import { currencyFor } from "../plans";
import { trimLabel } from "../format";

export interface PrintFrom {
  /** "hardcover", "stapled paperback", … */
  label: string;
  price: number;
  minPages: number;
  maxPages: number;
  trim: string;
}

export interface PricingSummary {
  /** Cheapest book per binding, cheapest first. */
  print: PrintFrom[];
  membership: { amount: number; currency: string; planName: string } | null;
  minPages: number;
  maxPages: number;
  markets: number;
  taxInclusive: boolean;
}

export function pricingSummary(
  products: PublicProduct[],
  settings: PricingSettings,
  plans: PublicPlan[],
  currency: string,
): PricingSummary {
  const byBinding = new Map<string, PrintFrom>();
  for (const p of products) {
    const label = bindingNoun(p.spec.binding);
    const price = publicUnitPrice(p, settings, { currency, pages: p.conditions.pages.min });
    if (!(price > 0)) continue;
    const prev = byBinding.get(label);
    if (!prev || price < prev.price) {
      byBinding.set(label, {
        label,
        price,
        minPages: p.conditions.pages.min,
        maxPages: Math.max(p.conditions.pages.max, prev?.maxPages ?? 0),
        trim: trimLabel(p.spec.pageTrim),
      });
    }
  }
  const print = [...byBinding.values()].sort((a, b) => a.price - b.price);

  // Cheapest monthly membership, preferring plans priced in the page's own
  // currency: a "from" across two currencies would compare apples with pears.
  const offers = plans
    .filter((plan) => !plan.isFree && plan.status === "active")
    .map((plan) => {
      const curr = currencyFor(plan, currency);
      return { amount: plan.prices[curr]?.month?.amount ?? 0, currency: curr, planName: plan.name };
    })
    .filter((o) => o.amount > 0);
  const local = offers.filter((o) => o.currency === currency);
  const membership = (local.length ? local : offers).sort((a, b) => a.amount - b.amount)[0] ?? null;

  return {
    print,
    membership,
    minPages: products.length ? Math.min(...products.map((p) => p.conditions.pages.min)) : 0,
    maxPages: products.length ? Math.max(...products.map((p) => p.conditions.pages.max)) : 0,
    markets: new Set(products.flatMap(publicMarketsFor)).size,
    taxInclusive: products.some((p) => p.taxBehavior[currency] === "inclusive"),
  };
}
