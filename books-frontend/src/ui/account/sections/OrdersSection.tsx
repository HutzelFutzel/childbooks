"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, FileText, Package, Receipt, Truck, XCircle } from "lucide-react";
import type { OrderRecord, OrderStage } from "../../../core/fulfillment/types";
import { startReorderCheckout, type PaymentStatus, type UserPaymentRecord } from "../../../platform/payments";
import { createFulfillment } from "../../../platform/fulfillment";
import { useOrdersStore } from "../../../state/ordersStore";
import { usePaymentsStore } from "../../../state/paymentsStore";
import { useCheckoutUiStore } from "../../../state/checkoutUiStore";
import { AddressCorrectionNote } from "../../checkout/AddressCorrectionNote";
import { FulfillmentNotice } from "../../checkout/OrdersDialog";
import {
  STAGE_DETAIL,
  STAGE_STATUS,
  fulfillmentStatusOf,
  orderContents,
  orderHealth,
  orderNeedsAttention,
  orderStatusDetail,
} from "../../checkout/orderStatus";
import { Button } from "../../components/Button";
import { cn } from "../../lib/cn";
import {
  Chip,
  EmptyPage,
  InkTabs,
  LoadingLine,
  PaperCard,
  PillLink,
  formatDay,
  formatMoment,
  type ChipTone,
  type SpineTone,
} from "../parts";

function money(amount: string | number, currency: string): string {
  const n = Number(amount);
  if (Number.isNaN(n)) return `${amount} ${currency}`;
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

const STAGE_TONE: Record<OrderStage, { chip: ChipTone; spine: SpineTone }> = {
  draft: { chip: "neutral", spine: "ink" },
  onHold: { chip: "amber", spine: "amber" },
  inProgress: { chip: "sky", spine: "sky" },
  complete: { chip: "emerald", spine: "emerald" },
  cancelled: { chip: "neutral", spine: "ink" },
  error: { chip: "rose", spine: "rose" },
};

/** Printed-book orders and every payment, with receipts. */
export function OrdersSection() {
  const orders = useOrdersStore((s) => s.orders);
  const loading = useOrdersStore((s) => s.loading);
  const payments = usePaymentsStore((s) => s.payments);
  const paymentsLoading = usePaymentsStore((s) => s.loading);
  const [view, setView] = useState<"orders" | "payments">("orders");

  const productLabel = useMemo(() => {
    const map = new Map<string, string>();
    try {
      for (const p of createFulfillment().listProducts()) map.set(p.sku, p.label);
    } catch {
      /* catalog optional */
    }
    return (sku: string) => map.get(sku) ?? "Printed book";
  }, []);

  return (
    <div>
      <InkTabs
        label="Orders and payments"
        items={[
          { id: "orders", label: `Printed books${orders.length ? ` · ${orders.length}` : ""}` },
          { id: "payments", label: `Payments & receipts${payments.length ? ` · ${payments.length}` : ""}` },
        ]}
        value={view}
        onChange={setView}
      />

      <div className="mt-6">
        {view === "orders" ? (
          loading ? (
            <LoadingLine>Loading your orders…</LoadingLine>
          ) : orders.length === 0 ? (
            <EmptyPage
              icon={<Package className="size-6" />}
              title="No printed books yet"
              note="When you order one, it'll show up here with live status, tracking and its print files."
            />
          ) : (
            <ol className="space-y-4">
              {orders.map((order) => (
                <OrderCard key={order.id} order={order} productLabel={productLabel} />
              ))}
            </ol>
          )
        ) : paymentsLoading ? (
          <LoadingLine>Loading your payments…</LoadingLine>
        ) : payments.length === 0 ? (
          <EmptyPage
            icon={<Receipt className="size-6" />}
            title="No payments yet"
            note="Receipts for your orders and memberships will appear here once you've paid."
          />
        ) : (
          <ol className="space-y-3">
            {payments.map((p) => (
              <PaymentRow key={p.id} payment={p} />
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

/** Received → In production → Shipped, for an order on its normal path. */
const TRACK: { stage: OrderStage; label: string }[] = [
  { stage: "draft", label: "Received" },
  { stage: "inProgress", label: "In production" },
  { stage: "complete", label: "Shipped" },
];

function OrderTrack({ stage }: { stage: OrderStage }) {
  const reached = TRACK.findIndex((t) => t.stage === stage);
  return (
    <ol className="grid grid-cols-3" aria-label="Order progress">
      {TRACK.map((step, i) => {
        const done = i <= reached;
        return (
          <li key={step.stage} className="relative flex flex-col items-start" aria-current={i === reached ? "step" : undefined}>
            {i > 0 && (
              <span
                aria-hidden
                className={cn("absolute top-[7px] right-[calc(100%-8px)] h-0.5 w-[calc(100%-16px)] rounded-full", done ? "bg-emerald-400" : "bg-ink-100")}
              />
            )}
            <span
              aria-hidden
              className={cn(
                "relative z-10 flex size-4 items-center justify-center rounded-full ring-4 ring-white",
                done ? "bg-emerald-500" : "bg-ink-200",
              )}
            >
              {done && <span className="size-1.5 rounded-full bg-white" />}
            </span>
            <span className={cn("mt-2 text-xs", done ? "font-semibold text-ink-800" : "text-ink-500")}>{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function OrderCard({ order, productLabel }: { order: OrderRecord; productLabel: (sku: string) => string }) {
  const [openHistory, setOpenHistory] = useState(false);
  const stage = STAGE_STATUS[order.stage] ?? STAGE_STATUS.draft;
  const tone = STAGE_TONE[order.stage] ?? STAGE_TONE.draft;
  const needsAttention = orderNeedsAttention(order.stage);
  const offPath = needsAttention || order.stage === "onHold" || order.stage === "cancelled";
  const total = order.charges.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
  const currency = order.charges[0]?.currency ?? "USD";
  const { address } = order.recipient;
  const tracking = order.shipments.filter((s) => s.trackingUrl || s.trackingNumber);

  return (
    <PaperCard as="li" spine={tone.spine} className="p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-editorial text-xl font-semibold text-ink-900">{orderContents(order, productLabel)}</p>
          <p className="mt-1 text-xs text-ink-500">
            {formatDay(order.createdAt)} · {order.copies} {order.copies === 1 ? "copy" : "copies"} ·{" "}
            <span className="font-mono">{order.id}</span>
          </p>
        </div>
        <Chip tone={tone.chip}>{stage.label}</Chip>
      </div>

      {!offPath && (
        <div className="mt-5">
          <OrderTrack stage={order.stage} />
        </div>
      )}

      {offPath && (
        <div
          className={cn(
            "mt-4 flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-sm",
            order.stage === "error" || order.stage === "cancelled" ? "bg-rose-50 text-rose-800" : "bg-amber-50 text-amber-900",
          )}
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{STAGE_DETAIL[order.stage]}</span>
        </div>
      )}

      <AddressCorrectionNote order={order} className="mt-4" />

      <dl className="mt-5 grid gap-4 border-t border-dashed border-ink-200 pt-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-semibold tracking-wide text-ink-500 uppercase">Ship to</dt>
          <dd className="mt-1 leading-relaxed text-ink-700">
            {order.recipient.name}
            <br />
            {[address.townOrCity, address.stateOrCounty, address.postalOrZipCode].filter(Boolean).join(", ")}
            <br />
            {address.countryCode} · {order.shippingMethod}
          </dd>
        </div>
        {total > 0 && (
          <div className="sm:text-right">
            <dt className="text-xs font-semibold tracking-wide text-ink-500 uppercase">Charged</dt>
            <dd className="mt-1 font-editorial text-2xl font-semibold text-ink-900">{money(total, currency)}</dd>
          </div>
        )}
      </dl>

      {(tracking.length > 0 || order.fileUrls.interior || order.fileUrls.cover) && (
        <div className="mt-4 flex flex-wrap gap-2">
          {tracking.map((s, i) =>
            s.trackingUrl ? (
              <PillLink key={i} href={s.trackingUrl} icon={<Truck className="size-3.5" />}>
                {[s.carrier, s.service].filter(Boolean).join(" ") || "Track parcel"}
                {s.trackingNumber ? ` · ${s.trackingNumber}` : ""}
              </PillLink>
            ) : (
              <span key={i} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink-50 px-3.5 text-xs font-medium text-ink-600">
                <Truck className="size-3.5" />
                {[s.carrier, s.service].filter(Boolean).join(" ") || "Shipment"} · {s.trackingNumber}
              </span>
            ),
          )}
          {order.fileUrls.interior && (
            <PillLink href={order.fileUrls.interior} icon={<FileText className="size-3.5" />}>
              Interior PDF
            </PillLink>
          )}
          {order.fileUrls.cover && (
            <PillLink href={order.fileUrls.cover} icon={<FileText className="size-3.5" />}>
              Cover PDF
            </PillLink>
          )}
        </div>
      )}

      {order.statusHistory.length > 0 && (
        <div className="mt-4 border-t border-ink-100 pt-3">
          <button
            type="button"
            aria-expanded={openHistory}
            onClick={() => setOpenHistory((v) => !v)}
            className="flex w-full items-center justify-between rounded-md text-sm font-medium text-ink-500 outline-none hover:text-ink-800 focus-visible:ring-2 focus-visible:ring-brand-400/40"
          >
            <span>Status history ({order.statusHistory.length})</span>
            <ChevronDown className={cn("size-4 transition-transform duration-300", openHistory && "rotate-180")} />
          </button>
          {openHistory && (
            <ol className="mt-3 ml-1.5 space-y-3 border-l-2 border-ink-100 pl-4">
              {[...order.statusHistory]
                .sort((a, b) => b.at - a.at)
                .map((entry, i) => (
                  <li key={i} className="relative text-sm">
                    <span className="absolute top-1 -left-[23px] rounded-full bg-white">
                      <StageDot stage={entry.stage} />
                    </span>
                    <p className="font-medium text-ink-800">{(STAGE_STATUS[entry.stage] ?? STAGE_STATUS.draft).label}</p>
                    <p className="text-xs text-ink-500">{formatMoment(entry.at)}</p>
                  </li>
                ))}
            </ol>
          )}
        </div>
      )}
    </PaperCard>
  );
}

function StageDot({ stage }: { stage: OrderStage }) {
  if (stage === "complete") return <CheckCircle2 className="size-3.5 text-emerald-500" />;
  if (stage === "error" || stage === "cancelled") return <XCircle className="size-3.5 text-rose-500" />;
  if (stage === "onHold") return <AlertTriangle className="size-3.5 text-amber-500" />;
  return <span className="block size-3.5 rounded-full border-[3px] border-white bg-sky-400" />;
}

const PAYMENT_STATUS: Record<PaymentStatus, { label: string; tone: ChipTone }> = {
  pending: { label: "Pending", tone: "amber" },
  paid: { label: "Paid", tone: "emerald" },
  failed: { label: "Failed", tone: "rose" },
  refunded: { label: "Refunded", tone: "neutral" },
  partially_refunded: { label: "Partly refunded", tone: "sky" },
};

function PaymentRow({ payment }: { payment: UserPaymentRecord }) {
  const status = PAYMENT_STATUS[payment.status] ?? PAYMENT_STATUS.pending;
  const [reordering, setReordering] = useState(false);
  const [reorderError, setReorderError] = useState<string | null>(null);
  const canReorder = payment.kind === "order" && payment.status === "paid";
  const openConfirmation = useCheckoutUiStore((s) => s.openConfirmation);

  // Cross-checked against the order, not just the payment's own state: older
  // records infer "placed" from an order id, which is also true of an order the
  // printer later rejected.
  const orders = useOrdersStore((s) => s.orders);
  const order = payment.orderId ? (orders.find((o) => o.id === payment.orderId) ?? null) : null;
  const health = payment.kind === "order" ? orderHealth(payment, order) : "ok";

  const reorder = async () => {
    setReordering(true);
    setReorderError(null);
    try {
      const { url } = await startReorderCheckout(payment.id);
      window.location.href = url;
    } catch (err) {
      setReorderError((err as Error)?.message ?? "We couldn't start checkout.");
      setReordering(false);
    }
  };

  return (
    <PaperCard as="li" className="p-5">
      <div className="flex items-start gap-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#f6f1e8] text-ink-600 ring-1 ring-[#ece4d6]">
          {payment.kind === "order" ? <Package className="size-4.5" /> : <Receipt className="size-4.5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-ink-900">
            {payment.description || (payment.kind === "subscription" ? "Membership" : "Order")}
          </p>
          <p className="mt-0.5 text-xs text-ink-500">{formatMoment(payment.createdAt)}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <span className="font-editorial text-lg font-semibold text-ink-900">{money(payment.amount, payment.currency)}</span>
          <Chip tone={status.tone}>{status.label}</Chip>
        </div>
      </div>

      {payment.refundedAmount > 0 && (
        <p className="mt-2 pl-14 text-xs text-ink-500">Refunded {money(payment.refundedAmount, payment.currency)}</p>
      )}

      {payment.status === "paid" && payment.fulfillmentState && health !== "ok" && (
        <FulfillmentNotice
          state={health === "working" ? "retrying" : "failed"}
          label={
            health === "cancelled"
              ? "Canceled"
              : order?.stage === "onHold" && payment.fulfillmentState !== "retrying"
                ? STAGE_STATUS.onHold.label
                : undefined
          }
          issue={orderStatusDetail(payment, order)}
          className="mt-3 sm:ml-14"
        />
      )}
      {payment.status === "paid" && payment.fulfillmentState === "pending" && health === "ok" && (
        <FulfillmentNotice
          state="pending"
          label={fulfillmentStatusOf(payment).label}
          issue={fulfillmentStatusOf(payment).detail}
          className="mt-3 sm:ml-14"
        />
      )}

      {reorderError && <p className="mt-2 text-xs text-rose-600 sm:pl-14">{reorderError}</p>}

      {(payment.receiptUrl || canReorder) && (
        <div className="mt-4 flex flex-wrap items-center gap-2 sm:pl-14">
          {payment.receiptUrl && (
            <PillLink href={payment.receiptUrl} icon={<Receipt className="size-3.5" />}>
              View receipt
            </PillLink>
          )}
          {canReorder && (
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => openConfirmation({ kind: "order", paymentId: payment.id })}
              >
                Order status
              </Button>
              <Button size="sm" variant="ghost" loading={reordering} onClick={() => void reorder()}>
                Order again
              </Button>
            </>
          )}
        </div>
      )}
    </PaperCard>
  );
}
