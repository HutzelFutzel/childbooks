/**
 * The versions in the order dialog's mini-cart, as the browser holds them.
 *
 * The server is the authority on what an order may hold
 * (`core/orders/orderLines.resolveOrderLines`); this only keeps the dialog's
 * picture of the order in the same shape, so what it previews and asks a price
 * for is what checkout will resolve: the same print SKU twice is ONE version
 * with the copies added up, in first-seen order.
 */
import type { VariantSelection } from "../../core/config/variants";
import { MAX_ORDER_VERSIONS } from "../../core/orders/orderLines";

export { MAX_ORDER_VERSIONS };

/** One version the customer has put on the order. */
export interface OrderVersion {
  /** Stable for the dialog's lifetime; only used to key rows. */
  id: string;
  /** The format's base SKU (the binding). */
  productSku: string;
  variant: VariantSelection;
  copies: number;
}

/** A version as it will be sent: merged by the SKU it prints as. */
export interface MergedVersion {
  productSku: string;
  variant: VariantSelection;
  copies: number;
  printSku: string;
}

export function mergeVersions(versions: readonly (OrderVersion & { printSku: string })[]): MergedVersion[] {
  const out: MergedVersion[] = [];
  for (const v of versions) {
    const same = out.find((m) => m.printSku === v.printSku);
    if (same) same.copies += v.copies;
    else out.push({ productSku: v.productSku, variant: v.variant, copies: v.copies, printSku: v.printSku });
  }
  return out;
}

/**
 * The list with the version being edited put back in its place, so moving
 * between versions never reorders what the customer sees.
 */
export function withActive<T>(others: readonly T[], active: T, slot: number): T[] {
  const at = Math.max(0, Math.min(slot, others.length));
  return [...others.slice(0, at), active, ...others.slice(at)];
}
