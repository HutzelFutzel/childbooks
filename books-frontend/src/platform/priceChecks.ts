/**
 * Admin client for the fair-price guarantee's record (`/admin/sparks/price-checks`):
 * every finished job's charge held against its real cost; and for pruning the
 * cost window the prices are estimated from.
 */
import { backendFetch } from "./backend";
import type { PriceCheckRow } from "../core/billing/fairPrice";
import type { CostPrune } from "../core/config/imageCostStats";

export async function loadPriceChecks(days = 30): Promise<PriceCheckRow[]> {
  const res = await backendFetch(`/admin/sparks/price-checks?days=${encodeURIComponent(String(days))}`);
  if (!res.ok) {
    let message = "Could not load the price checks.";
    try {
      message = ((await res.json()) as { error?: { message?: string } }).error?.message ?? message;
    } catch {
      // keep the fallback
    }
    throw new Error(message);
  }
  const body = (await res.json()) as { checks?: PriceCheckRow[] };
  return Array.isArray(body.checks) ? body.checks : [];
}

/**
 * Drop samples from the cost window (`/admin/sparks/cost-window/prune`): a
 * group's outliers, everything measured before a date, or the whole group.
 */
export async function pruneCostWindow(prune: CostPrune): Promise<{ removed: number }> {
  const res = await backendFetch("/admin/sparks/cost-window/prune", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(prune),
  });
  if (!res.ok) {
    let message = "Could not prune the cost window.";
    try {
      message = ((await res.json()) as { error?: { message?: string } }).error?.message ?? message;
    } catch {
      // keep the fallback
    }
    throw new Error(message);
  }
  const body = (await res.json()) as { removed?: number };
  return { removed: typeof body.removed === "number" ? body.removed : 0 };
}
