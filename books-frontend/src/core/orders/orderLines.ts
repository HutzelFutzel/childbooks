/**
 * The versions of a book on one print order — a hardcover and a paperback, two
 * paper stocks — resolved from what the browser sent into catalog products.
 *
 * One pure answer shared by every server route that takes an order (the quote,
 * the delivery-speed preview, checkout), so the three can't disagree about what
 * was ordered, and checkable offline by the invariants.
 *
 * Single-version orders keep the exact shape and rules they always had: the
 * request's top-level `productSku`, `variant` and `copies`. An order with
 * versions sends `items` instead, and the rules extend naturally: every version
 * must be orderable on its own, the same version twice is one line with the
 * copies added up, and the order as a whole may not hold more copies than the
 * strictest of its products allows (it is printed and shipped as one job).
 */
import { resolvePrintOrder, type ProductDefinition } from "../config/products";
import type { VariantSelection } from "../config/variants";
import { planPageCount } from "../print/pageCountPlan";

/** How many different versions one order may hold. */
export const MAX_ORDER_VERSIONS = 5;

/** One version as the browser sends it. Everything here is untrusted. */
export interface OrderLineRequest {
  productSku?: unknown;
  variant?: unknown;
  copies?: unknown;
}

export interface OrderRequest extends OrderLineRequest {
  /** The versions, when the order has more than one. Overrides the top-level fields. */
  items?: unknown;
  /** Interior pages the BOOK has, before any binding's rounding. One book, so one count for every version. */
  pageCount?: unknown;
}

export interface ResolvedOrderLine {
  product: ProductDefinition;
  variant: VariantSelection;
  /** The composed provider SKU this version prints as. */
  printSku: string;
  copies: number;
  /** Printed pages in THIS version's binding (blank pages added where it rounds up). */
  pages: number;
}

export type OrderLinesResult =
  | { ok: true; lines: ResolvedOrderLine[] }
  | {
      ok: false;
      /** `unavailable` is a product the catalog doesn't sell; callers word it for their own surface. */
      reason: "unavailable" | "invalid";
      error: string;
    };

function wholeCopies(raw: unknown): number {
  const n = Math.floor(Number(raw) || 1);
  return Math.max(1, Number.isFinite(n) ? n : 1);
}

/** The requested versions, whichever shape the request used. */
export function requestedLines(req: OrderRequest): OrderLineRequest[] {
  if (Array.isArray(req.items) && req.items.length > 0) {
    return req.items.map((item) =>
      item && typeof item === "object" ? (item as OrderLineRequest) : ({} as OrderLineRequest),
    );
  }
  return [{ productSku: req.productSku, variant: req.variant, copies: req.copies }];
}

/**
 * Resolve every version of an order against the catalog.
 *
 * `activeOnly` products only, as at every ordering surface. The order is refused
 * as a whole when any one version can't be made — a partial order would print
 * something the customer didn't ask for on its own.
 */
export function resolveOrderLines(products: readonly ProductDefinition[], req: OrderRequest): OrderLinesResult {
  const requested = requestedLines(req);
  if (requested.length > MAX_ORDER_VERSIONS) {
    return { ok: false, reason: "invalid", error: `An order can hold up to ${MAX_ORDER_VERSIONS} different versions of the book.` };
  }

  const lines: ResolvedOrderLine[] = [];
  for (const raw of requested) {
    const sku = typeof raw.productSku === "string" ? raw.productSku.trim() : "";
    if (!sku) return { ok: false, reason: "invalid", error: "Missing order details." };
    const resolved = resolvePrintOrder({
      products,
      productSku: sku,
      variant: raw.variant && typeof raw.variant === "object" ? (raw.variant as VariantSelection) : undefined,
      activeOnly: true,
    });
    if (!resolved) return { ok: false, reason: "unavailable", error: "This product isn't available for ordering." };
    const { product } = resolved;
    const cond = product.conditions;

    // A page count is never refused for being the wrong shape: a binding made in
    // sheets of four takes a book of 18 pages as 20. Only a book LONGER than the
    // binding can hold is turned away.
    const pagePlan = planPageCount(Math.max(1, Math.floor(Number(req.pageCount) || cond.pages.min)), cond.pages);
    if (pagePlan.status === "too-long") {
      return {
        ok: false,
        reason: "invalid",
        error: `This product takes up to ${cond.pages.max} pages — pick a binding that holds a longer book.`,
      };
    }

    const copies = wholeCopies(raw.copies);
    const existing = lines.find((l) => l.printSku === resolved.printSku);
    if (existing) existing.copies += copies;
    else lines.push({ ...resolved, copies, pages: pagePlan.printed });
  }

  for (const line of lines) {
    const { min, max } = line.product.conditions.copies;
    if (line.copies < min || line.copies > max) {
      return { ok: false, reason: "invalid", error: `You can order between ${min} and ${max} copies.` };
    }
  }
  if (lines.length > 1) {
    const total = lines.reduce((sum, l) => sum + l.copies, 0);
    const cap = Math.min(...lines.map((l) => l.product.conditions.copies.max));
    if (total > cap) {
      return { ok: false, reason: "invalid", error: `You can order up to ${cap} books in one order.` };
    }
  }
  return { ok: true, lines };
}

/** Every copy on the order. */
export function totalCopies(lines: readonly { copies: number }[]): number {
  return lines.reduce((sum, l) => sum + l.copies, 0);
}

/** The distinct catalog products on the order, first-seen order. */
export function orderProducts(lines: readonly { product: ProductDefinition }[]): ProductDefinition[] {
  const seen = new Map<string, ProductDefinition>();
  for (const l of lines) if (!seen.has(l.product.id)) seen.set(l.product.id, l.product);
  return [...seen.values()];
}
