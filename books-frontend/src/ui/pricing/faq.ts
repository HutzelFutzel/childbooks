/**
 * The pricing FAQ: the admin's wording (Marketing → SEO → Pricing FAQ) with the
 * live catalog's numbers filled in.
 *
 * The figures are never typed into the text. Answers say `{fromPrice}`,
 * `{countries}` and so on, and this fills them from the page ranges, markets
 * and prices actually on sale — so withdrawing a market can't leave a page
 * promising it. The visible copy and the FAQPage structured data are built from
 * this one result, which is not just tidy but a requirement: markup whose
 * answers differ from the page is a rich-result violation.
 */
import type { PublicPlan } from "../../core/config/plans";
import type { PricingSettings, PublicProduct } from "../../core/config/products";
import { publicMarketsFor, publicUnitPrice } from "../../core/config/productMath";
import { countryLabel } from "../../core/analytics/markets";
import { bindingNoun } from "../../core/fulfillment";
import {
  defaultPricingFaq,
  renderPricingFaq,
  type PricingFaqTemplate,
  type PricingFaqValues,
} from "../../core/config/pricingFaq";
import { formatMoney } from "./format";
import { currencyFor } from "./plans";

export interface PricingFaqItem {
  question: string;
  answer: string;
}

function list(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** The live values the FAQ templates can use, in the page's currency. */
export function pricingFaqValues(
  products: PublicProduct[],
  settings: PricingSettings,
  currency: string,
  plans: readonly PublicPlan[] = [],
): PricingFaqValues {
  if (products.length === 0) return {};
  // The entry price: the shortest book each format can print.
  const cheapest = Math.min(
    ...products.map((p) => publicUnitPrice(p, settings, { currency, pages: p.conditions.pages.min })),
  );
  const markets = [...new Set(products.flatMap(publicMarketsFor))];
  const bindings = [...new Set(products.map((p) => bindingNoun(p.spec.binding)))];
  const taxInclusive = products.some((p) => p.taxBehavior[currency] === "inclusive");
  const discounts = products.flatMap((p) => Object.values(p.planPrintDiscountPct)).filter((v) => v > 0);

  const paid = plans.filter((p) => !p.isFree && p.status === "active");
  const monthly = paid
    .map((p) => {
      const curr = currencyFor(p, currency);
      return { amount: p.prices[curr]?.month?.amount ?? 0, curr };
    })
    .filter((m) => m.amount > 0)
    .sort((a, b) => Number(b.curr === currency) - Number(a.curr === currency) || a.amount - b.amount)[0];

  return {
    fromPrice: Number.isFinite(cheapest) && cheapest > 0 ? formatMoney(cheapest, currency) : null,
    minPages: String(Math.min(...products.map((p) => p.conditions.pages.min))),
    maxPages: String(Math.max(...products.map((p) => p.conditions.pages.max))),
    bindings: list(bindings),
    countries: markets.length > 0 ? list(markets.map(countryLabel)) : null,
    maxDiscount: discounts.length > 0 ? String(Math.max(...discounts)) : null,
    membershipFrom: monthly ? formatMoney(monthly.amount, monthly.curr) : null,
    taxNote: taxInclusive
      ? "Prices include VAT where it applies."
      : "Sales tax, where it applies, is added at checkout.",
  };
}

/**
 * Build the FAQ for a set of formats. Pass the whole offerable catalog and the
 * plans for `/pricing`, one product for a format page.
 */
export function pricingFaq(
  products: PublicProduct[],
  settings: PricingSettings,
  currency: string,
  options: {
    plans?: readonly PublicPlan[];
    page: "pricing" | "formats";
    /** The admin's entries (`seo.pricingFaq`); defaults when absent. */
    templates?: readonly PricingFaqTemplate[];
  },
): PricingFaqItem[] {
  if (products.length === 0) return [];
  const values = pricingFaqValues(products, settings, currency, options.plans);
  return renderPricingFaq(options.templates ?? defaultPricingFaq(), values, options.page);
}
