import type { BillingInterval, PublicPlan } from "../../../core/config/plans";
import { ebookPlanPrice, type EbookSettings } from "../../../core/config/products";
import { formatMoney } from "../../pricing/format";

/**
 * Selling points of a plan, derived from its grant and entitlements. The one
 * list every plan screen shows (the public pricing page, the account and the
 * studio's dialog), so a plan never promises one thing in one place and
 * another elsewhere.
 */
export function planPerks(
  plan: PublicPlan,
  interval: BillingInterval,
  ebook: EbookSettings | null | undefined,
  currency: string,
): string[] {
  const out: string[] = [];
  if (plan.isFree) {
    out.push("Start your book for free");
    out.push("Full story & illustration preview online");
    out.push("Order printed books anytime at the standard price");
  }
  const g = plan.grant;
  if (g.monthlySparks > 0) out.push(`${g.monthlySparks.toLocaleString()} Sparks every month`);
  if (interval === "year" && g.annualBonusSparks > 0)
    out.push(`+${g.annualBonusSparks.toLocaleString()} bonus Sparks up front`);
  const e = plan.entitlements;
  if (e.printDiscountPct > 0) out.push(`${e.printDiscountPct}% off printed books`);
  // Member ebook pricing (data-driven, mirrors the checkout quote): included
  // when the plan price is 0, otherwise the member price vs the sticker price.
  if (ebook?.enabled && !plan.isFree) {
    const listPrice = ebook.prices[currency] ?? 0;
    const planPrice = ebookPlanPrice(ebook, plan.id, currency);
    if (listPrice > 0 && planPrice != null && planPrice < listPrice) {
      out.push(
        planPrice <= 0
          ? "Digital editions of your books — included"
          : `Digital editions for ${formatMoney(planPrice, currency)} (instead of ${formatMoney(listPrice, currency)})`,
      );
    }
  }
  if (e.formats.length > 0) out.push(`${e.formats.length} premium format${e.formats.length === 1 ? "" : "s"}`);
  if (e.layouts.length > 0) out.push(`${e.layouts.length} premium layout${e.layouts.length === 1 ? "" : "s"}`);
  if (e.fonts.length > 0) out.push(`${e.fonts.length} extra font${e.fonts.length === 1 ? "" : "s"}`);
  // NOTE: the removeWatermark entitlement is not advertised while the public
  // sharing feature is shelved — it has no visible effect right now.
  for (const f of e.features) out.push(f);
  return out;
}

/** What paying yearly saves over twelve monthly payments, in whole percent (rounded down). */
export function annualSavingPct(plan: PublicPlan, currency: string): number {
  const { month, year } = plan.prices[currency] ?? {};
  if (plan.isFree || !month || !year || month.amount <= 0) return 0;
  return Math.max(0, Math.floor((1 - year.amount / (month.amount * 12)) * 100));
}

/**
 * The yearly toggle's badge: "Save 20%", or "Save up to 20%" when plans
 * differ. Rounded down so it never over-promises; null when yearly saves nothing.
 */
export function annualSavingLabel(
  plans: readonly PublicPlan[],
  currencyFor: (plan: PublicPlan) => string,
): string | null {
  const savings = plans.filter((p) => !p.isFree).map((p) => annualSavingPct(p, currencyFor(p)));
  const best = Math.max(0, ...savings);
  if (best === 0) return null;
  return savings.every((pct) => pct === best) ? `Save ${best}%` : `Save up to ${best}%`;
}

/** Active plans in their storefront order (free first). */
export function storefrontPlans(plans: readonly PublicPlan[]): PublicPlan[] {
  return plans.filter((p) => p.status === "active").sort((a, b) => a.sortOrder - b.sortOrder);
}
