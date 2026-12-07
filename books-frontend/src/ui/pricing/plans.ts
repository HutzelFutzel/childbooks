/** Plan presentation helpers for the pricing page (safe on server and client). */
import type { PublicPlan } from "../../core/config/plans";

/** The currency to show a plan in: the page's when the plan is priced in it. */
export function currencyFor(plan: PublicPlan, preferredCurrency?: string): string {
  if (preferredCurrency && plan.prices[preferredCurrency]) return preferredCurrency;
  if (plan.prices.USD) return "USD";
  return Object.keys(plan.prices)[0] ?? "USD";
}

export function bulletsForPlan(plan: PublicPlan): string[] {
  const out: string[] = [];
  if (plan.grant.monthlySparks > 0) {
    out.push(`${plan.grant.monthlySparks.toLocaleString()} Sparks to create with every month`);
  }
  if (plan.grant.annualBonusSparks > 0) {
    out.push(`+${plan.grant.annualBonusSparks.toLocaleString()} bonus Sparks on annual plan`);
  }
  if (plan.entitlements.printDiscountPct > 0) {
    out.push(`${plan.entitlements.printDiscountPct}% discount on every printed book order`);
  }
  if (plan.entitlements.removeWatermark) {
    out.push("No watermark on shared stories");
  }
  if (plan.isFree) {
    out.push("Make a complete book for free");
    out.push("Full story & illustration preview online");
    out.push("Order high-quality print anytime at standard price");
  }
  return out;
}
