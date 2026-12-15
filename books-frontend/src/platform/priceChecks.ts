/**
 * Admin client for the fair-price guarantee's record (`/admin/sparks/price-checks`):
 * every finished job's charge held against its real cost.
 */
import { backendFetch } from "./backend";
import type { PriceCheckRow } from "../core/billing/fairPrice";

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
