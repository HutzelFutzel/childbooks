/** Plan presentation helpers for the pricing page (safe on server and client). */
import type { PublicPlan } from "../../core/config/plans";

/** The currency to show a plan in: the page's when the plan is priced in it. */
export function currencyFor(plan: PublicPlan, preferredCurrency?: string): string {
  if (preferredCurrency && plan.prices[preferredCurrency]) return preferredCurrency;
  if (plan.prices.USD) return "USD";
  return Object.keys(plan.prices)[0] ?? "USD";
}
