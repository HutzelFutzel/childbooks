"use client";
import { AddressCorrectionNote } from "./AddressCorrectionNote";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Loader2,
  Package,
  Truck,
  XCircle,
} from "lucide-react";
import { Receipt } from "lucide-react";
import { InvoiceLink, hasInvoiceDocument } from "./InvoiceLink";
import type { OrderRecord, OrderStage } from "../../core/fulfillment/types";
import type { PaymentStatus, UserPaymentRecord } from "../../platform/payments";
import { startReorderCheckout } from "../../platform/payments";
import {
  FULFILLMENT_STATUS,
  STAGE_DETAIL,
  STAGE_STATUS,
  fulfillmentStatusOf,
  orderContents,
  orderHealth,
  orderNeedsAttention,
  orderStatusDetail,
} from "./orderStatus";
import { createFulfillment } from "../../platform/fulfillment";
import { useOrdersStore } from "../../state/ordersStore";
import { usePaymentsStore } from "../../state/paymentsStore";
import { useAccountUiStore } from "../../state/accountUiStore";
import { useCheckoutUiStore } from "../../state/checkoutUiStore";
import { Button } from "../components/Button";
import { Modal } from "../components/Modal";
import { Tabs } from "../components/Tabs";
import { cn } from "../lib/cn";
import { OtherContractsLink, WithdrawalControl } from "./WithdrawalControl";
import { beginPayment } from "./payment/beginPayment";
import { checkoutT, useCheckoutT, type CheckoutT } from "../i18n/checkoutT";

const STAGE = STAGE_STATUS;

function money(amount: string, currency: string): string {
  const n = Number(amount);
  if (Number.isNaN(n)) return `${amount} ${currency}`;
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

function formatDate(ms: number | null, t: CheckoutT<"orders">): string {
  if (!ms) return t("justNow");
  try {
    return new Intl.DateTimeFormat(t.locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

export function OrdersDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useCheckoutT("orders");
  return (
    <Modal open={open} onClose={onClose} title={t("title")} size="max-w-2xl">
      <OrdersContent />
    </Modal>
  );
}

/** Route-friendly order and receipt history shared with the legacy modal. */
export function OrdersContent() {
  const t = useCheckoutT("orders");
  const orders = useOrdersStore((s) => s.orders);
  const loading = useOrdersStore((s) => s.loading);
  const payments = usePaymentsStore((s) => s.payments);
  const paymentsLoading = usePaymentsStore((s) => s.loading);
  const [view, setView] = useState<"orders" | "payments">("orders");

  // Friendly product labels from the local catalog (sku → label).
  const productLabel = useMemo(() => {
    const map = new Map<string, string>();
    try {
      for (const p of createFulfillment().listProducts()) map.set(p.sku, p.label);
    } catch {
      /* catalog optional */
    }
    return (sku: string) => map.get(sku) ?? t("printedBook");
  }, [t]);

  return (
    <>
      <div className="mb-4">
        <Tabs
          items={[
            { id: "orders", label: t("tabOrders") },
            { id: "payments", label: t("tabPayments") },
          ]}
          value={view}
          onChange={(id) => setView(id as "orders" | "payments")}
        />
      </div>

      {view === "orders" ? (
        loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-ink-500">
            <Loader2 className="size-5 animate-spin" /> {t("loadingOrders")}
          </div>
        ) : orders.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-12 text-center">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
              <Package className="size-6" />
            </span>
            <p className="text-sm font-medium text-ink-700">{t("noOrdersTitle")}</p>
            <p className="max-w-sm text-sm text-ink-500">
              {t("noOrdersBody")}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {orders.map((order) => (
              <OrderCard key={order.id} order={order} productLabel={productLabel} />
            ))}
          </div>
        )
      ) : paymentsLoading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-ink-500">
          <Loader2 className="size-5 animate-spin" /> {t("loadingPayments")}
        </div>
      ) : payments.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
            <Receipt className="size-6" />
          </span>
          <p className="text-sm font-medium text-ink-700">{t("noPaymentsTitle")}</p>
          <p className="max-w-sm text-sm text-ink-500">
            {t("noPaymentsBody")}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {payments.map((p) => (
            <PaymentCard key={p.id} payment={p} />
          ))}
        </div>
      )}
      <OtherContractsLink />
    </>
  );
}

const PAYMENT_STATUS: Record<PaymentStatus, { key: "pending" | "paid" | "failed" | "refunded" | "partiallyRefunded"; badge: string }> = {
  pending: { key: "pending", badge: "bg-accent-100 text-accent-700" },
  paid: { key: "paid", badge: "bg-success-100 text-success-700" },
  failed: { key: "failed", badge: "bg-danger-100 text-danger-700" },
  refunded: { key: "refunded", badge: "bg-ink-100 text-ink-600" },
  partially_refunded: { key: "partiallyRefunded", badge: "bg-info-100 text-info-700" },
};

function PaymentCard({ payment }: { payment: UserPaymentRecord }) {
  const t = useCheckoutT("orders");
  const tStatus = useCheckoutT("status");
  const status = PAYMENT_STATUS[payment.status] ?? PAYMENT_STATUS.pending;
  const [reordering, setReordering] = useState(false);
  const [reorderError, setReorderError] = useState<string | null>(null);
  const canReorder = payment.kind === "order" && payment.status === "paid";
  const openConfirmation = useCheckoutUiStore((s) => s.openConfirmation);
  const closeOrders = useAccountUiStore((s) => s.closeOrders);

  // Cross-checked against the order, not just the payment's own state. Records
  // written before `fulfillmentState` existed have it INFERRED as "placed" from
  // the presence of an order id — which is exactly true of an order the printer
  // later rejected, so trusting the payment alone would show those as fine.
  const orders = useOrdersStore((s) => s.orders);
  const order = payment.orderId ? orders.find((o) => o.id === payment.orderId) ?? null : null;
  const health = payment.kind === "order" ? orderHealth(payment, order) : "ok";

  // The confirmation screen is the order's status page, so it has to be
  // reachable after the moment of purchase — not only from the Stripe redirect.
  const viewStatus = () => {
    closeOrders();
    openConfirmation({ kind: "order", paymentId: payment.id });
  };

  const reorder = async () => {
    setReordering(true);
    setReorderError(null);
    try {
      const start = await startReorderCheckout(payment.id);
      const tNow = checkoutT("orders");
      const paying = beginPayment(start, {
        kind: "order",
        title: payment.description || tNow("orderAgain"),
        detail: tNow("reorderDetail"),
      });
      if (paying === "sheet") setReordering(false);
    } catch (err) {
      setReorderError((err as Error)?.message ?? checkoutT("orders")("reorderFailed"));
      setReordering(false);
    }
  };

  return (
    <div className="rounded-2xl border border-ink-100 bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink-800">
            {payment.description || (payment.kind === "subscription" ? t("subscription") : t("order"))}
          </p>
          <p className="mt-0.5 text-xs text-ink-500">{formatDate(payment.createdAt, t)}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className="text-sm font-semibold text-ink-900">
            {money(String(payment.amount), payment.currency)}
          </span>
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", status.badge)}>
            {t(`paymentStatus.${status.key}`)}
          </span>
        </div>
      </div>

      {payment.refundedAmount > 0 && (
        <p className="mt-2 text-xs text-ink-500">
          {t("refunded", { amount: money(String(payment.refundedAmount), payment.currency) })}
        </p>
      )}

      {/* Where a PAID print order stands with the press. Shown because placement
          happens after payment and can fail with the money already taken — which
          used to be invisible here until a "sorry" email hours later. */}
      {payment.status === "paid" && payment.fulfillmentState && health !== "ok" && (
        <FulfillmentNotice
          state={health === "working" ? "retrying" : "failed"}
          label={
            health === "cancelled"
              ? tStatus("stage.cancelled")
              : order?.stage === "onHold" && payment.fulfillmentState !== "retrying"
                ? STAGE_STATUS.onHold.label
                : undefined
          }
          issue={orderStatusDetail(payment, order)}
          className="mt-3"
        />
      )}
      {payment.status === "paid" && payment.fulfillmentState === "pending" && health === "ok" && (
        <FulfillmentNotice
          state="pending"
          label={fulfillmentStatusOf(payment).label}
          issue={fulfillmentStatusOf(payment).detail}
          className="mt-3"
        />
      )}

      {reorderError && <p className="mt-2 text-xs text-danger-600">{reorderError}</p>}

      <WithdrawalControl payment={payment} />

      {(hasInvoiceDocument(payment) || canReorder) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <InvoiceLink payment={payment} />
          {canReorder && (
            <>
              <Button size="sm" variant="secondary" onClick={viewStatus}>
                {t("orderStatus")}
              </Button>
              <Button size="sm" variant="ghost" loading={reordering} onClick={() => void reorder()}>
                {t("orderAgain")}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

const FULFILLMENT_TONE: Record<"info" | "success" | "warning" | "danger", string> = {
  info: "border-info-200 bg-info-50 text-info-800",
  success: "border-success-200 bg-success-50 text-success-800",
  warning: "border-accent-200 bg-accent-50 text-accent-800",
  danger: "border-danger-200 bg-danger-50 text-danger-800",
};

/** One paid order's progress towards the press, in the customer's words. */
export function FulfillmentNotice({
  state,
  issue,
  label,
  className,
}: {
  state: NonNullable<UserPaymentRecord["fulfillmentState"]>;
  issue: string | null;
  /** Overrides the state's own label, when the printer's stage says it better. */
  label?: string;
  className?: string;
}) {
  const s = FULFILLMENT_STATUS[state];
  const Icon = state === "pending" ? Loader2 : state === "placed" ? CheckCircle2 : AlertTriangle;
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-xl border px-3 py-2 text-xs",
        FULFILLMENT_TONE[s.tone],
        className,
      )}
    >
      <Icon className={cn("mt-0.5 size-3.5 shrink-0", state === "pending" && "animate-spin")} />
      <span>
        <span className="font-semibold">{label ?? s.label}</span> — {issue ?? s.detail}
      </span>
    </div>
  );
}

function OrderCard({
  order,
  productLabel,
}: {
  order: OrderRecord;
  productLabel: (sku: string) => string;
}) {
  const t = useCheckoutT("orders");
  const [openDetails, setOpenDetails] = useState(false);
  const stage = STAGE[order.stage] ?? STAGE.draft;
  const needsAttention = orderNeedsAttention(order.stage);
  const total = order.charges.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
  const currency = order.charges[0]?.currency ?? "USD";
  const { address } = order.recipient;

  return (
    <div
      className={cn(
        "rounded-2xl border bg-white p-4",
        needsAttention ? "border-accent-200" : "border-ink-100",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink-800">
            {orderContents(order, productLabel)}
          </p>
          <p className="mt-0.5 text-xs text-ink-500">
            {t("copiesOn", { date: formatDate(order.createdAt, t), count: order.copies })} ·{" "}
            <span className="font-mono">{order.id}</span>
          </p>
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full px-2.5 py-1 text-xs font-medium",
            stage.badge,
          )}
        >
          {stage.label}
        </span>
      </div>

      {/* Attention banner — the actionable bit (bad address, page count, etc.).
          Tone follows the stage so it can't read amber under a rose badge. */}
      {(needsAttention || order.stage === "onHold" || order.stage === "cancelled") && (
        <div
          className={cn(
            "mt-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs",
            order.stage === "error" || order.stage === "cancelled"
              ? "border-danger-200 bg-danger-50 text-danger-800"
              : "border-accent-200 bg-accent-50 text-accent-800",
          )}
        >
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>{STAGE_DETAIL[order.stage]}</span>
        </div>
      )}

      {/* The carrier's verdict on the address, and what the customer decided
          about it at checkout. Seeing it here at all means it slipped through
          or was knowingly kept. */}
      <AddressCorrectionNote order={order} className="mt-3" />

      {/* Ship-to + cost */}
      <div className="mt-3 grid grid-cols-2 gap-3 text-xs text-ink-600">
        <div>
          <p className="font-medium text-ink-700">{t("shipTo")}</p>
          <p className="mt-0.5 leading-relaxed">
            {order.recipient.name}
            <br />
            {[address.townOrCity, address.stateOrCounty, address.postalOrZipCode]
              .filter(Boolean)
              .join(", ")}
            <br />
            {address.countryCode} · {order.shippingMethod}
          </p>
        </div>
        {total > 0 && (
          <div className="text-right">
            <p className="font-medium text-ink-700">{t("charged")}</p>
            <p className="mt-0.5 text-sm font-semibold text-ink-900">
              {money(String(total), currency)}
            </p>
          </div>
        )}
      </div>

      {/* Tracking */}
      {order.shipments.some((s) => s.trackingUrl || s.trackingNumber) && (
        <div className="mt-3 space-y-1.5">
          {order.shipments.map((s, i) =>
            s.trackingUrl || s.trackingNumber ? (
              <a
                key={i}
                href={s.trackingUrl ?? "#"}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  "flex items-center gap-2 rounded-lg border border-ink-100 px-3 py-2 text-xs",
                  s.trackingUrl
                    ? "text-brand-700 hover:bg-brand-50"
                    : "pointer-events-none text-ink-600",
                )}
              >
                <Truck className="size-3.5 shrink-0" />
                <span className="truncate">
                  {[s.carrier, s.service].filter(Boolean).join(" ") || t("shipment")}
                  {s.trackingNumber ? ` · ${s.trackingNumber}` : ""}
                </span>
              </a>
            ) : null,
          )}
        </div>
      )}

      {/* History toggle */}
      {order.statusHistory.length > 0 && (
        <div className="mt-3 border-t border-ink-100 pt-2">
          <button
            onClick={() => setOpenDetails((v) => !v)}
            className="flex w-full items-center justify-between text-xs font-medium text-ink-500 hover:text-ink-700"
          >
            <span>{t("statusHistory", { count: order.statusHistory.length })}</span>
            <ChevronDown
              className={cn("size-4 transition-transform", openDetails && "rotate-180")}
            />
          </button>
          {openDetails && (
            <ol className="mt-2 space-y-2">
              {[...order.statusHistory]
                .sort((a, b) => b.at - a.at)
                .map((entry, i) => {
                  const s = STAGE[entry.stage] ?? STAGE.draft;
                  return (
                    <li key={i} className="flex items-start gap-2 text-xs">
                      <StageDot stage={entry.stage} />
                      <div className="min-w-0">
                        <p className="font-medium text-ink-700">{s.label}</p>
                        <p className="text-ink-400">{formatDate(entry.at, t)}</p>
                      </div>
                    </li>
                  );
                })}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}

function StageDot({ stage }: { stage: OrderStage }) {
  if (stage === "complete")
    return <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success-500" />;
  if (stage === "error" || stage === "cancelled")
    return <XCircle className="mt-0.5 size-3.5 shrink-0 text-danger-500" />;
  if (stage === "onHold")
    return <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-accent-500" />;
  return <span className="mt-1 size-2 shrink-0 rounded-full bg-info-400" />;
}

/** Toolbar trigger: opens the orders dialog. Shows a dot when any need attention. */
export function OrdersButton() {
  const t = useCheckoutT("orders");
  const [open, setOpen] = useState(false);
  const needsAttention = useOrdersStore((s) =>
    s.orders.some((o) => orderNeedsAttention(o.stage)),
  );

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        leftIcon={
          <span className="relative">
            <Package className="size-4" />
            {needsAttention && (
              <span className="absolute -right-1 -top-1 size-2 rounded-full bg-accent-500 ring-2 ring-white" />
            )}
          </span>
        }
        onClick={() => setOpen(true)}
      >
        {t("tabOrders")}
      </Button>
      <OrdersDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}
