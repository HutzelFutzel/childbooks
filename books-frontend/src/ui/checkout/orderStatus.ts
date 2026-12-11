/**
 * How order + fulfillment state is described to customers.
 *
 * One place, because the same states are shown in three: the orders list, the
 * order-confirmation screen, and the receipts list. Wording that drifts between
 * them is worse than wording that's merely imperfect — someone comparing two
 * screens concludes something has gone wrong.
 */
import type { OrderRecord, OrderStage } from "../../core/fulfillment/types";
import type { FulfillmentState, PrintPrepProgress, UserPaymentRecord } from "../../platform/payments";
import { checkoutT } from "../i18n/checkoutT";

/*
 * The wording lives in `checkout.status.*`. The records below keep their plain
 * shape for callers (`STAGE_STATUS.onHold.label`, `STAGE_DETAIL[stage]`), but
 * each string is a getter, so it's read in the browser's language at the
 * moment it's shown rather than once at module load.
 */
const status = () => checkoutT("status");

/** A record whose values are looked up when read. */
function lazyRecord<K extends string, V>(keys: readonly K[], read: (key: K) => V): Record<K, V> {
  const out = {} as Record<K, V>;
  for (const key of keys) Object.defineProperty(out, key, { enumerable: true, get: () => read(key) });
  return out;
}

export interface StatusDescriptor {
  label: string;
  /** Tailwind classes for a pill badge. */
  badge: string;
}

const STAGES = ["draft", "onHold", "inProgress", "complete", "cancelled", "error"] as const satisfies readonly OrderStage[];

const STAGE_BADGE: Record<OrderStage, string> = {
  draft: "bg-ink-100 text-ink-600",
  // Labelled "Delayed", not "needs attention": nothing a customer can do clears a hold at the printer.
  onHold: "bg-accent-100 text-accent-700",
  inProgress: "bg-info-100 text-info-700",
  complete: "bg-success-100 text-success-700",
  cancelled: "bg-ink-100 text-ink-500",
  error: "bg-danger-100 text-danger-700",
};

export const STAGE_STATUS: Record<OrderStage, StatusDescriptor> = lazyRecord(STAGES, (stage) => ({
  get label() {
    return status()(`stage.${stage}`);
  },
  badge: STAGE_BADGE[stage],
}));

type FulfillmentDescriptor = { label: string; detail: string; tone: "info" | "success" | "warning" | "danger" };

function fulfillmentDescriptor(
  key: "preparing" | FulfillmentState,
  tone: FulfillmentDescriptor["tone"],
): FulfillmentDescriptor {
  return {
    get label() {
      return status()(`fulfillment.${key}.label`);
    },
    get detail() {
      return status()(`fulfillment.${key}.detail`);
    },
    tone,
  };
}

/**
 * What a paid order's fulfillment state means to the person who paid.
 *
 * `retrying` deliberately reads as reassurance rather than an error: the sweep
 * is still working on it and there is nothing for the customer to do. Only
 * `failed` — the retry budget spent — asks them to expect contact from us.
 *
 * The `retrying` wording covers both ways this goes wrong — never reaching the
 * press, and being turned away by it — because the customer can't tell those
 * apart and doesn't benefit from being asked to.
 */
export const FULFILLMENT_STATUS: Record<FulfillmentState, FulfillmentDescriptor> = {
  pending: fulfillmentDescriptor("pending", "info"),
  placed: fulfillmentDescriptor("placed", "success"),
  retrying: fulfillmentDescriptor("retrying", "warning"),
  failed: fulfillmentDescriptor("failed", "danger"),
};

/**
 * A paid order whose print files are still being made: its pages rendered, its
 * pictures brought up to full print resolution. It runs entirely on our side,
 * so the wording says the page needn't stay open.
 */
export const PREPARING_FILES_STATUS: FulfillmentDescriptor = fulfillmentDescriptor("preparing", "info");

/** What each stage of that preparation is called, for the progress shown under it. */
export const PREP_STAGE_LABEL: Record<PrintPrepProgress["stage"], string> = lazyRecord(
  ["pages", "pictures", "print"] as const,
  (stage) => status()(`prepStage.${stage}`),
);

/** The fulfillment wording for a payment, with file preparation as its own step. */
export function fulfillmentStatusOf(payment: UserPaymentRecord | null): FulfillmentDescriptor {
  const state = payment?.fulfillmentState ?? "pending";
  if (state === "pending" && payment?.printPrepState === "preparing") return PREPARING_FILES_STATUS;
  return FULFILLMENT_STATUS[state];
}

/**
 * What each printer stage means, in our words. The printer's own notes are
 * written for its operators — file names, field codes — and stay with support.
 */
export const STAGE_DETAIL: Record<OrderStage, string> = lazyRecord(STAGES, (stage) =>
  stage === "error" ? FULFILLMENT_STATUS.failed.detail : status()(`stageDetail.${stage}`),
);

/** True when an order's state is one worth flagging to the customer. */
export function orderNeedsAttention(stage: OrderStage): boolean {
  return stage === "error";
}

/** How a paid print order is really doing. See {@link orderHealth}. */
export type OrderHealth =
  /** On its way, as far as anyone knows. */
  | "ok"
  /** Something went wrong and we're still trying, unprompted. */
  | "working"
  /** Nothing more will happen without a person. */
  | "stuck"
  /** Canceled, or refunded: no book is coming. */
  | "cancelled";

/**
 * The one sentence describing where a paid order stands, for every surface
 * that shows one. Our own note on the payment (set when we've told the customer
 * something specific) wins; then the refund; then the printer's stage.
 */
export function orderStatusDetail(payment: UserPaymentRecord | null, order: OrderRecord | null): string {
  if (payment?.fulfillmentIssue) return payment.fulfillmentIssue;
  if (payment?.status === "refunded") {
    return status()("refundedDetail");
  }
  // A dead job being replaced reads as "trying again", not as the dead job.
  if (payment?.fulfillmentState === "retrying") return FULFILLMENT_STATUS.retrying.detail;
  if (order && order.stage !== "draft") return STAGE_DETAIL[order.stage];
  return fulfillmentStatusOf(payment).detail;
}

/**
 * The single reading of a paid order's health, shared by every surface that
 * describes one.
 *
 * Both records have to be consulted, because they fail in different places. The
 * payment knows whether we ever reached the printer; the order knows what the
 * printer did with the job once we had. A job that was accepted and *then*
 * rejected leaves the payment looking perfectly healthy — its `fulfillmentState`
 * stays `"placed"` until the rejection webhook lands — so reading either one
 * alone gets this wrong. It did: the confirmation screen read only the payment
 * and congratulated customers on orders the printer had already refused.
 *
 * The one combination worth spelling out: an errored order whose payment says
 * `"retrying"` is `working`, not `stuck` — the sweep has been re-armed with a
 * replacement job, so there is genuinely nothing for anyone to do yet.
 */
export function orderHealth(
  payment: UserPaymentRecord | null,
  order: OrderRecord | null,
): OrderHealth {
  if (payment?.status === "refunded") return "cancelled";
  // A canceled job being replaced is still on its way.
  if (order?.stage === "cancelled") return payment?.fulfillmentState === "retrying" ? "working" : "cancelled";
  if (payment?.fulfillmentState === "failed") return "stuck";
  if (order?.stage === "error") {
    return payment?.fulfillmentState === "retrying" ? "working" : "stuck";
  }
  if (payment?.fulfillmentState === "retrying" || order?.stage === "onHold") return "working";
  return "ok";
}

/**
 * What an order holds, in a few words: the product, or for an order of several
 * versions each one with its copies ("2 × Hardcover + 1 × Paperback").
 */
export function orderContents(
  order: Pick<OrderRecord, "productSku" | "items">,
  label: (sku: string) => string,
): string {
  if (!order.items || order.items.length < 2) return label(order.productSku);
  return order.items.map((item) => `${item.copies} × ${label(item.productSku)}`).join(" + ");
}
