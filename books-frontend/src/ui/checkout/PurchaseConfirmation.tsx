/**
 * The post-purchase confirmation — a real screen, not a toast.
 *
 * A toast was the wrong instrument for two reasons. It's gone on refresh, and
 * the customer comes back from Stripe *before* our webhook has necessarily run,
 * so "success" isn't yet a fact worth asserting: the payment could still be
 * settling, and for print orders the leg that reaches the press happens after
 * the redirect and can fail with the money already taken.
 *
 * So this opens in a following state and resolves from the live payment (and
 * order) record — the same pattern a Shopify order-status page uses: one stable
 * place that shows where the purchase stands for as long as it takes, reachable
 * again later from the orders list rather than being a moment you can miss.
 *
 * It's an overlay rather than a route because the studio is a full-screen editor
 * with a project open; navigating away to confirm a purchase would cost the
 * customer their place in the book they just bought. The URL still carries the
 * payment id, so a refresh lands right back here.
 */
import { AddressCorrectionNote } from "./AddressCorrectionNote";
import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Copy,
  Download,
  Gift,
  Loader2,
  Package,
  Sparkles,
  TriangleAlert,
  Truck,
  Users,
  X,
} from "lucide-react";
import type { OrderRecord } from "../../core/fulfillment/types";
import { bindingNoun } from "../../core/fulfillment";
import { fetchDownloadLink } from "../../platform/downloads";
import { listMyGifts, type PrintPrepProgress, type UserPaymentRecord } from "../../platform/payments";
import { useCheckoutUiStore, type PurchaseKind } from "../../state/checkoutUiStore";
import { useOrdersStore } from "../../state/ordersStore";
import { usePaymentsStore } from "../../state/paymentsStore";
import { useSparksStore } from "../../state/sparksStore";
import { useDownloadsStore } from "../../state/downloadsStore";
import { useAccountUiStore } from "../../state/accountUiStore";
import { useAppConfigStore } from "../../state/appConfigStore";
import { createFulfillment } from "../../platform/fulfillment";
import { inviteTeaser, freezeTerms } from "../../core/config/referral";
import { PlanUpsell, type UpsellContext } from "../billing/PlanUpsell";
import { Button } from "../components/Button";
import { Celebrate } from "../components/Celebrate";
import { cn } from "../lib/cn";
import { notify } from "../lib/notify";
import { PREP_STAGE_LABEL, STAGE_STATUS, fulfillmentStatusOf, orderContents, orderHealth, orderStatusDetail } from "./orderStatus";
import { SurveyCard } from "./SurveyCard";
import { InvoiceLink } from "./InvoiceLink";
import { checkoutT, useCheckoutT, type CheckoutT } from "../i18n/checkoutT";

function money(amount: number | string, currency: string): string {
  const n = Number(amount);
  if (!Number.isFinite(n)) return `${amount} ${currency}`;
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

function formatDate(ms: number | null, t: CheckoutT<"confirmation">): string {
  if (!ms) return t("justNow");
  try {
    return new Intl.DateTimeFormat(t.locale, { dateStyle: "medium", timeStyle: "short" }).format(
      new Date(ms),
    );
  } catch {
    return new Date(ms).toLocaleString();
  }
}

const UPSELL_CONTEXT: Partial<Record<PurchaseKind, UpsellContext>> = {
  order: "print",
  ebook: "ebook",
  sparks: "sparks",
};

export function PurchaseConfirmation() {
  const router = useRouter();
  const pathname = usePathname();
  const confirmation = useCheckoutUiStore((s) => s.confirmation);
  const close = useCheckoutUiStore((s) => s.closeConfirmation);
  const t = useCheckoutT("confirmation");

  // The payment id lives in the URL so a refresh returns here. Clear it on
  // dismiss — the screen is re-openable from the orders list, so nothing is
  // lost, and a stale param must not reopen it on the next visit.
  const dismiss = () => {
    close();
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      for (const key of ["checkout", "ebook", "sparks", "gift", "subscription", "payment", "project", "session_id"]) {
        params.delete(key);
      }
      const qs = params.toString();
      router.replace(pathname + (qs ? `?${qs}` : ""), { scroll: false });
    }
  };

  useEffect(() => {
    if (!confirmation) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirmation]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {confirmation && (
        <motion.div
          className="fixed inset-0 z-50 overflow-y-auto bg-canvas"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <button
            onClick={dismiss}
            aria-label={t("close")}
            className="absolute right-4 top-4 z-10 rounded-xl p-2 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
          >
            <X className="size-5" />
          </button>
          <motion.div
            className="mx-auto w-full max-w-2xl px-5 py-10 sm:py-14"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 300, damping: 30 }}
          >
            <Body kind={confirmation.kind} paymentId={confirmation.paymentId} projectId={confirmation.projectId} />

            <ConfirmationUpsell kind={confirmation.kind} paymentId={confirmation.paymentId} />

            <ConfirmationSurvey
              kind={confirmation.kind}
              paymentId={confirmation.paymentId}
              projectId={confirmation.projectId}
            />

            <InviteAfterPurchase onInvite={dismiss} />

            <div className="mt-8 flex justify-center">
              <Button variant="ghost" onClick={dismiss} rightIcon={<ArrowRight className="size-4" />}>
                {t("backToBook")}
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** Pride-moment invite CTA — the highest-converting placement for the program. */
function InviteAfterPurchase({ onInvite }: { onInvite: () => void }) {
  const router = useRouter();
  const referral = useAppConfigStore((s) => s.referral);
  const t = useCheckoutT("confirmation");
  if (!referral.enabled) return null;
  const teaser = inviteTeaser(freezeTerms(referral));
  return (
    <button
      type="button"
      onClick={() => {
        onInvite();
        router.push("/account/invites");
      }}
      className="mt-6 flex w-full items-center gap-3 rounded-2xl border border-success-200 bg-success-50/80 px-4 py-3 text-left transition hover:bg-success-50"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-success-100 text-success-700">
        <Users className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-success-900">{t("inviteHeading")}</span>
        <span className="block text-xs text-success-800/80">{teaser}</span>
      </span>
      <ArrowRight className="size-4 shrink-0 text-success-700" />
    </button>
  );
}

/**
 * The post-purchase membership offer, withheld when the purchase is in trouble.
 * A confirmation screen is a good place to offer a plan; one that's currently
 * explaining why someone's book didn't make it onto the press is not.
 */
function ConfirmationUpsell({ kind, paymentId }: { kind: PurchaseKind; paymentId: string | null }) {
  const context = UPSELL_CONTEXT[kind];
  const { payment } = usePayment(paymentId);
  const orders = useOrdersStore((s) => s.orders);
  const order = payment?.orderId ? orders.find((o) => o.id === payment.orderId) ?? null : null;
  if (!context) return null;
  if (kind === "order" && orderHealth(payment, order) !== "ok") return null;
  return <PlanUpsell context={context} className="mt-8" />;
}

function Body({
  kind,
  paymentId,
  projectId,
}: {
  kind: PurchaseKind;
  paymentId: string | null;
  projectId: string | null;
}) {
  switch (kind) {
    case "order":
      return <OrderBody paymentId={paymentId} />;
    case "ebook":
      return <EbookBody projectId={projectId} paymentId={paymentId} />;
    case "sparks":
      return <SparksBody paymentId={paymentId} />;
    case "gift":
      return <GiftBody paymentId={paymentId} />;
    case "subscription":
      return <SubscriptionBody />;
  }
}

// ---- Shared chrome ---------------------------------------------------------

function Hero({
  icon,
  eyebrow,
  title,
  subtitle,
  celebrate,
  tone = "brand",
}: {
  icon: React.ReactNode;
  eyebrow: string;
  title: string;
  subtitle: string;
  celebrate?: boolean;
  tone?: "brand" | "neutral";
}) {
  return (
    <div className="relative flex flex-col items-center text-center">
      <Celebrate play={celebrate ?? false} />
      <span
        className={cn(
          "flex size-14 items-center justify-center rounded-2xl shadow-soft",
          tone === "brand"
            ? "bg-brand-600 text-(--color-brand-foreground)"
            : "bg-ink-100 text-ink-600",
        )}
      >
        {icon}
      </span>
      <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-brand-600">{eyebrow}</p>
      <h1 className="mt-1 font-display text-2xl font-bold text-ink-900 sm:text-3xl">{title}</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-500">{subtitle}</p>
    </div>
  );
}

function Panel({
  title,
  children,
  className,
}: {
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-2xl border border-ink-100 bg-white p-4 shadow-soft", className)}>
      {title && (
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-400">{title}</h2>
      )}
      {children}
    </section>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className={bold ? "font-semibold text-ink-800" : "text-ink-500"}>{label}</span>
      <span className={bold ? "font-semibold text-ink-900" : "text-ink-700"}>{value}</span>
    </div>
  );
}

/**
 * Waiting for the webhook. Shown until the payment record settles, because the
 * browser gets back from Stripe before we've necessarily heard from it.
 */
function Settling({ what }: { what: string }) {
  // Usually seconds. If the confirmation is slow, say so rather than spin forever:
  // the customer has paid, and "a few seconds" turning into minutes reads as a fault.
  const t = useCheckoutT("confirmation");
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 45_000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="mt-8 flex flex-col items-center gap-3 rounded-2xl border border-ink-100 bg-white px-4 py-10 text-center shadow-soft">
      <Loader2 className="size-6 animate-spin text-brand-600" />
      <p className="text-sm font-medium text-ink-700">
        {late ? t("settling.titleLate") : t("settling.title")}
      </p>
      <p className="max-w-sm text-xs leading-relaxed text-ink-500">
        {late ? t("settling.bodyLate") : t("settling.body", { what })}
      </p>
    </div>
  );
}

/** Find a payment by id, tolerating the moment before the store has caught up. */
/**
 * The profiling questions, withheld until the purchase is a fact.
 *
 * Same gate as the upsell, for a sharper version of the same reason: asking a
 * customer to help with market research while their money is still in the air —
 * or worse, while we're explaining that their book didn't reach the press — reads
 * as not having noticed. The questions cost nothing to defer; showing them at the
 * wrong moment costs the answer and some of the goodwill.
 */
function ConfirmationSurvey({
  kind,
  paymentId,
  projectId,
}: {
  kind: PurchaseKind;
  paymentId: string | null;
  projectId: string | null;
}) {
  const { payment } = usePayment(paymentId);
  const orders = useOrdersStore((s) => s.orders);
  const order = payment?.orderId ? orders.find((o) => o.id === payment.orderId) ?? null : null;

  // A subscription confirmation has no payment record to wait on; everything else
  // has to have cleared. `partially_refunded` still counts as a purchase that
  // happened — the customer bought something and their reasons are still worth
  // knowing.
  const settled =
    kind === "subscription" ||
    !paymentId ||
    payment?.status === "paid" ||
    payment?.status === "partially_refunded";
  const healthy = kind !== "order" || orderHealth(payment, order) === "ok";

  return (
    <SurveyCard kind={kind} paymentId={paymentId} projectId={projectId} ready={settled && healthy} />
  );
}

function usePayment(paymentId: string | null): { payment: UserPaymentRecord | null; loading: boolean } {
  const payments = usePaymentsStore((s) => s.payments);
  const loading = usePaymentsStore((s) => s.loading);
  const payment = useMemo(
    () => (paymentId ? payments.find((p) => p.id === paymentId) ?? null : null),
    [payments, paymentId],
  );
  return { payment, loading };
}

// ---- Print order -----------------------------------------------------------

function OrderBody({ paymentId }: { paymentId: string | null }) {
  const t = useCheckoutT("confirmation");
  const { payment } = usePayment(paymentId);
  const orders = useOrdersStore((s) => s.orders);
  const openOrders = useAccountUiStore((s) => s.openOrders);
  const order = useMemo<OrderRecord | null>(
    () => (payment?.orderId ? orders.find((o) => o.id === payment.orderId) ?? null : null),
    [orders, payment?.orderId],
  );

  const productLabel = useMemo(() => {
    const map = new Map<string, string>();
    try {
      for (const p of createFulfillment().listProducts()) map.set(p.sku, p.label);
    } catch {
      /* catalog optional */
    }
    return (sku: string) => map.get(sku) ?? t("printedBook");
  }, [t]);

  // A fully refunded order is settled too — just not in the customer's favour of a book.
  const settled =
    payment?.status === "paid" || payment?.status === "partially_refunded" || payment?.status === "refunded";
  // ONE reading of how this order is doing, so the headline and the status panel
  // below can't contradict each other. They did: the headline asked only whether
  // Stripe took the money, so a job the printer had already rejected still got
  // "Your book is on its way" — with confetti — above the word "Issue".
  const health = orderHealth(payment, order);

  return (
    <>
      <Hero
        icon={<Package className="size-6" />}
        eyebrow={
          health === "ok"
            ? t("order.eyebrowConfirmed")
            : health === "cancelled"
              ? t("order.eyebrowCancelled")
              : t("order.eyebrowReceived")
        }
        title={
          !settled
            ? t("order.titleSettling")
            : health === "ok"
              ? t("order.titleOk")
              : health === "working"
                ? t("order.titleWorking")
                : health === "cancelled"
                  ? t("order.titleCancelled")
                  : t("order.titleStuck")
        }
        subtitle={
          !settled
            ? t("order.subtitleSettling")
            : health === "ok"
              ? t("order.subtitleOk")
              : health === "working"
                ? t("order.subtitleWorking")
                : health === "cancelled"
                  ? payment?.status === "refunded"
                    ? t("order.subtitleRefunded")
                    : t("order.subtitleCancelled")
                  : t("order.subtitleStuck")
        }
        tone={health === "ok" ? "brand" : "neutral"}
        // Never celebrate an order that isn't actually going to arrive.
        celebrate={settled && health === "ok"}
      />

      {!payment || !settled ? (
        <Settling what={t("order.settlingNote")} />
      ) : (
        <div className="mt-8 space-y-4">
          {payment.testOrder && (
            <p className="rounded-2xl border border-dashed border-accent-300 bg-accent-50 px-4 py-3 text-sm text-accent-900">
              {t.rich("order.testOrder", { b: (chunks) => <strong>{chunks}</strong> })}
            </p>
          )}
          {/* Where it stands. The one thing someone opens this screen to learn. */}
          <FulfillmentPanel payment={payment} order={order} />

          <Panel title={t("order.summary")}>
            <p className="text-sm font-semibold text-ink-800">{payment.description || t("printedBook")}</p>
            <p className="mt-0.5 text-xs text-ink-500">
              {!order
                ? formatDate(payment.createdAt, t)
                : order.items
                  ? `${formatDate(payment.createdAt, t)} · ${orderContents(order, productLabel)}`
                  : t("order.summaryMeta", {
                      date: formatDate(payment.createdAt, t),
                      count: order.copies,
                      product: productLabel(order.productSku),
                    })}
            </p>
            <div className="mt-3 space-y-1 border-t border-ink-100 pt-3">
              {payment.items.map((item, i) => (
                <Row
                  key={i}
                  label={item.quantity > 1 ? t("order.lineTimes", { label: item.label, quantity: item.quantity }) : item.label}
                  value={money(item.amount, payment.currency)}
                />
              ))}
              <div className="my-1 h-px bg-ink-100" />
              <Row
                label={payment.testOrder ? t("order.wouldHaveCost") : t("order.totalPaid")}
                value={money(payment.amount, payment.currency)}
                bold
              />
            </div>
            <InvoiceLink payment={payment} variant="link" className="mt-3" />
          </Panel>

          {order && <ShipToPanel order={order} />}

          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="secondary" size="sm" onClick={openOrders}>
              {t("order.track")}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

function FulfillmentPanel({
  payment,
  order,
}: {
  payment: UserPaymentRecord;
  order: OrderRecord | null;
}) {
  // The order record is the better source once it exists (it carries the
  // printer's own stage); before then, the payment's fulfillment state is all
  // we have — and saying nothing there is what left people in the dark.
  const t = useCheckoutT("confirmation");
  const tStatus = useCheckoutT("status");
  const state = payment.fulfillmentState ?? "pending";
  const fulfillment = fulfillmentStatusOf(payment);
  const stage = order ? STAGE_STATUS[order.stage] : null;
  const shipment = order?.shipments.find((s) => s.trackingUrl) ?? order?.shipments[0] ?? null;
  // Derived from the SAME reading as the headline. Keying the colour off the
  // payment alone painted a rejected order green, because placement had in fact
  // succeeded — the printer only refused the job afterwards.
  const health = orderHealth(payment, order);
  const tone =
    health === "stuck" || health === "cancelled"
      ? "danger"
      : health === "working"
        ? "warning"
        : state === "pending"
          ? "info"
          : "success";

  const TONES = {
    info: "border-info-200 bg-info-50",
    success: "border-success-200 bg-success-50",
    warning: "border-accent-200 bg-accent-50",
    danger: "border-danger-200 bg-danger-50",
  } as const;

  return (
    <section className={cn("rounded-2xl border p-4", TONES[tone])}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 shrink-0">
          {tone === "danger" ? (
            <TriangleAlert className="size-5 text-danger-600" />
          ) : tone === "warning" ? (
            <Truck className="size-5 text-accent-600" />
          ) : tone === "info" ? (
            <Loader2 className="size-5 animate-spin text-info-600" />
          ) : (
            <CheckCircle2 className="size-5 text-success-600" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          {/* When things are fine the printer's own stage is the informative one
              ("In production", "Shipped"). When they aren't, its vocabulary is
              too terse to be useful — "Issue" tells a customer nothing — so the
              fulfillment wording, which says what we're doing, leads instead. */}
          <p className="text-sm font-semibold text-ink-800">
            {health === "ok"
              ? (stage?.label ?? fulfillment.label)
              : health === "cancelled"
                ? payment.status === "refunded"
                  ? t("order.cancelledRefunded")
                  : tStatus("stage.cancelled")
                : fulfillment.label}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-600">{orderStatusDetail(payment, order)}</p>
          {state === "pending" && payment.printPrepState === "preparing" && (
            <PrepProgress progress={payment.printPrepProgress} />
          )}
          {order && (
            <p className="mt-1.5 text-xs text-ink-400">
              {t("order.orderId")} <span className="font-mono">{order.id}</span>
            </p>
          )}
        </div>
      </div>

      {shipment?.trackingUrl && (
        <a
          href={shipment.trackingUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 flex items-center gap-2 rounded-xl border border-ink-200 bg-white px-3 py-2 text-xs font-medium text-brand-700 transition hover:bg-brand-50"
        >
          <Truck className="size-3.5 shrink-0" />
          {t("order.trackParcel")}
          {shipment.carrier ? ` · ${shipment.carrier}` : ""}
        </a>
      )}
    </section>
  );
}

/** Where preparing the print files is, live from the payment record; indeterminate until the server says. */
function PrepProgress({ progress }: { progress: PrintPrepProgress | null }) {
  const t = useCheckoutT("confirmation");
  const percent = progress ? Math.round((progress.done / progress.total) * 100) : null;
  return (
    <div className="mt-2.5">
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={progress?.total ?? 1}
        aria-valuenow={progress?.done ?? 0}
        aria-label={t("order.preparingFiles")}
        className="relative h-1.5 overflow-hidden rounded-full bg-info-100"
      >
        {percent != null ? (
          <motion.div
            className="h-full rounded-full bg-info-500"
            initial={false}
            animate={{ width: `${percent}%` }}
            transition={{ duration: 0.5, ease: "easeOut" }}
          />
        ) : (
          <motion.div
            className="absolute inset-y-0 w-1/3 rounded-full bg-info-500"
            animate={{ x: ["-100%", "300%"] }}
            transition={{ duration: 1.4, ease: "easeInOut", repeat: Infinity }}
          />
        )}
      </div>
      {progress && (
        <p className="mt-1 text-xs text-ink-500">
          {t("order.prepProgress", {
            stage: PREP_STAGE_LABEL[progress.stage],
            done: progress.done,
            total: progress.total,
          })}
        </p>
      )}
    </div>
  );
}

function ShipToPanel({ order }: { order: OrderRecord }) {
  const t = useCheckoutT("confirmation");
  const tShipping = useCheckoutT("shipping");
  const tBinding = useCheckoutT("binding");
  const { address } = order.recipient;
  const binding = bindingOf(order.productSku);
  const methodKey = `method.${order.shippingMethod}`;
  const method = tShipping.has(methodKey)
    ? tShipping(methodKey as Parameters<typeof tShipping>[0])
    : t("order.methodFallback", { method: order.shippingMethod });
  const bindingKey = `${binding}.noun`;
  const bindingLabel = tBinding.has(bindingKey)
    ? tBinding(bindingKey as Parameters<typeof tBinding>[0])
    : bindingNoun(binding);
  return (
    <Panel title={t("order.shippingTo")}>
      <p className="text-sm leading-relaxed text-ink-700">
        {order.recipient.name}
        <br />
        {[address.line1, address.line2].filter(Boolean).join(", ")}
        <br />
        {[address.townOrCity, address.stateOrCounty, address.postalOrZipCode]
          .filter(Boolean)
          .join(", ")}
        <br />
        {address.countryCode}
      </p>
      <p className="mt-2 text-xs text-ink-500">
        {t("order.methodAndBinding", { method, binding: bindingLabel })}
      </p>
      <AddressCorrectionNote order={order} className="mt-2" />
    </Panel>
  );
}

/** The binding of a print SKU, from the local catalog (falls back gracefully). */
function bindingOf(sku: string) {
  try {
    const product = createFulfillment()
      .listProducts()
      .find((p) => p.sku === sku);
    return product?.binding ?? "perfect-bound";
  } catch {
    return "perfect-bound";
  }
}

// ---- Ebook -----------------------------------------------------------------

function EbookBody({ projectId, paymentId }: { projectId: string | null; paymentId: string | null }) {
  const t = useCheckoutT("confirmation");
  const [downloading, setDownloading] = useState(false);
  const { payment } = usePayment(paymentId);
  // The entitlement is written by the same webhook that confirms the payment, so
  // on arrival from Stripe it may not exist yet. Waiting for it turns what would
  // be a rejected download into an honest "nearly there".
  const downloads = useDownloadsStore((s) => s.downloads);
  const entitled = !projectId || downloads.some((d) => d.id === projectId);

  async function download() {
    if (!projectId) return;
    // Opened up front so the click that started this still counts as a user
    // gesture by the time the (async) signed link comes back.
    const win = window.open("", "_blank");
    setDownloading(true);
    try {
      const url = await fetchDownloadLink(projectId);
      if (win) win.location.href = url;
      else window.location.href = url;
    } catch (err) {
      win?.close();
      notify.error(err);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <>
      <Hero
        icon={<BookOpen className="size-6" />}
        eyebrow={t("ebook.eyebrow")}
        title={t("ebook.title")}
        subtitle={t("ebook.subtitle")}
        celebrate
      />
      {entitled ? (
        <Panel className="mt-8">
          <div className="flex flex-col items-center gap-3 py-2 text-center">
            <Button
              size="lg"
              leftIcon={<Download className="size-4" />}
              loading={downloading}
              disabled={!projectId}
              onClick={() => void download()}
            >
              {t("ebook.download")}
            </Button>
            <p className="text-xs text-ink-400">
              {t("ebook.savedNote")}
            </p>
            {payment && <InvoiceLink payment={payment} variant="link" />}
          </div>
        </Panel>
      ) : (
        <Settling what={t("ebook.settlingNote")} />
      )}
    </>
  );
}

// ---- Sparks ----------------------------------------------------------------

function SparksBody({ paymentId }: { paymentId: string | null }) {
  const t = useCheckoutT("confirmation");
  const { payment } = usePayment(paymentId);
  const balance = useSparksStore((s) => s.balance);
  const settled = !paymentId || payment?.status === "paid";

  return (
    <>
      <Hero
        icon={<Sparkles className="size-6" />}
        eyebrow={t("sparks.eyebrow")}
        title={t("sparks.title")}
        subtitle={t("sparks.subtitle")}
        celebrate={settled}
      />
      {!settled ? (
        <Settling what={t("sparks.settlingNote")} />
      ) : (
        <Panel className="mt-8">
          <div className="flex items-center justify-between">
            <span className="text-sm text-ink-500">{t("sparks.balance")}</span>
            <span className="flex items-center gap-1.5 text-xl font-bold text-ink-900">
              <Sparkles className="size-4 text-brand-600" />
              {balance.toLocaleString(t.locale)}
            </span>
          </div>
          {payment && <InvoiceLink payment={payment} variant="link" className="mt-3" />}
        </Panel>
      )}
    </>
  );
}

// ---- Spark gift ------------------------------------------------------------

function GiftBody({ paymentId }: { paymentId: string | null }) {
  const t = useCheckoutT("confirmation");
  const { payment } = usePayment(paymentId);
  const [code, setCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  // The claim code is the whole product here, so it's fetched and shown large
  // rather than left for the customer to hunt for in their wallet. It must be
  // THIS payment's code, not the newest gift: someone who bought two would
  // otherwise be shown the other one. The webhook that creates the gift can
  // land after this screen opens, so look again a few times before giving up.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = (tries: number) => {
      void listMyGifts()
        .then((gifts) => {
          if (cancelled) return;
          const mine = paymentId ? gifts.find((g) => g.paymentId === paymentId) : undefined;
          if (mine) {
            setCode(mine.code);
            setLoading(false);
          } else if (tries > 1) {
            timer = setTimeout(() => attempt(tries - 1), 2500);
          } else {
            setCode(null);
            setLoading(false);
          }
        })
        .catch(() => {
          if (cancelled) return;
          setCode(null);
          setLoading(false);
        });
    };
    setLoading(true);
    setCode(null);
    attempt(paymentId ? 8 : 1);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [paymentId]);

  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      notify.error(checkoutT("confirmation")("gift.copyFailed"));
    }
  };

  return (
    <>
      <Hero
        icon={<Gift className="size-6" />}
        eyebrow={t("gift.eyebrow")}
        title={t("gift.title")}
        subtitle={t("gift.subtitle")}
        celebrate
      />
      <Panel className="mt-8" title={t("gift.claimCode")}>
        {loading ? (
          <div className="flex items-center gap-2 py-3 text-sm text-ink-500">
            <Loader2 className="size-4 animate-spin" /> {t("gift.fetching")}
          </div>
        ) : code ? (
          <div className="flex flex-wrap items-center gap-3">
            <code className="flex-1 rounded-xl bg-ink-50 px-3 py-2.5 text-center font-mono text-lg font-semibold tracking-widest text-ink-900">
              {code}
            </code>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<Copy className="size-3.5" />}
              onClick={() => void copy()}
            >
              {copied ? t("gift.copied") : t("gift.copy")}
            </Button>
          </div>
        ) : (
          <p className="py-2 text-sm text-ink-500">
            {t("gift.generating")}
          </p>
        )}
        {payment?.status === "paid" && <InvoiceLink payment={payment} variant="link" className="mt-3" />}
      </Panel>
    </>
  );
}

// ---- Subscription ----------------------------------------------------------

function SubscriptionBody() {
  const t = useCheckoutT("confirmation");
  return (
    <>
      <Hero
        icon={<Sparkles className="size-6" />}
        eyebrow={t("subscription.eyebrow")}
        title={t("subscription.title")}
        subtitle={t("subscription.subtitle")}
        celebrate
      />
      <Panel className="mt-8">
        <p className="text-sm leading-relaxed text-ink-600">
          {t("subscription.body")}
        </p>
      </Panel>
    </>
  );
}
