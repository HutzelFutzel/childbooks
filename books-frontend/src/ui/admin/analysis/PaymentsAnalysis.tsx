"use client";

/**
 * Orders → Payments: every purchase, whatever was bought — print books, digital
 * editions, Spark packs, Spark gifts and memberships.
 *
 * Built around the list (filter by what was bought and by status, search by
 * buyer), with the totals above it and Stripe's health at the bottom. A row
 * opens the purchase: what it was, who bought it, its invoice, and a refund.
 */
import { useEffect, useMemo, useState } from "react";
import { BookOpen, ChevronRight, CreditCard, ExternalLink, Gift, Sparkles, Tablet, Truck } from "lucide-react";
import { countryFlag, countryLabel } from "../../../core/analytics/markets";
import {
  useAdminPayments,
  type CountryRollup,
  type PaymentKind,
  type PaymentListItem,
  type PaymentStatus,
} from "../../../state/adminPaymentsStore";
import { Badge } from "../../components/Badge";
import { Button, ButtonLink } from "../../components/Button";
import { Field, Input } from "../../components/Input";
import { Modal } from "../../components/Modal";
import { cn } from "../../lib/cn";
import { CopyValue, DetailSheet, KeyFigures, PropertyList, SheetCallout, SheetSection } from "../DetailSheet";
import { LoadingState } from "../LoadingState";
import { useUrlState } from "../useUrlState";
import { fmtDateTime, fmtNumber, fmtRelative, fmtUsd } from "./format";
import { ErrorBanner, FilterChips, NoteBanner, Panel, SearchField, StatTile, Toolbar, tableHead, td, th, type ChipOption } from "./kit";
import { StripeHealthCard } from "./StripeHealthCard";
import { CheckoutUiCard } from "./CheckoutUiCard";
import { PaymentStepCard } from "./PaymentStepCard";

function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

export const KIND_LABEL: Record<PaymentKind, string> = {
  order: "Print book",
  ebook: "Digital edition",
  sparkPack: "Spark pack",
  sparkGift: "Spark gift",
  subscription: "Membership",
};

const KIND_ICON: Record<PaymentKind, typeof BookOpen> = {
  order: Truck,
  ebook: Tablet,
  sparkPack: Sparkles,
  sparkGift: Gift,
  subscription: CreditCard,
};

const STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: "Pending",
  paid: "Paid",
  failed: "Failed",
  refunded: "Refunded",
  partially_refunded: "Partly refunded",
};

const STATUS_TONE: Record<PaymentStatus, "accent" | "success" | "danger" | "neutral" | "brand"> = {
  pending: "accent",
  paid: "success",
  failed: "danger",
  refunded: "neutral",
  partially_refunded: "brand",
};

type KindFilter = PaymentKind | "all";
type StatusFilter = "any" | "paid" | "refunded" | "pending" | "failed";
const KIND_FILTERS: readonly KindFilter[] = ["all", "order", "ebook", "sparkPack", "sparkGift", "subscription"];
const STATUS_FILTERS: readonly StatusFilter[] = ["any", "paid", "refunded", "pending", "failed"];

function matchesStatus(p: PaymentListItem, f: StatusFilter): boolean {
  if (f === "any") return true;
  if (f === "refunded") return p.status === "refunded" || p.status === "partially_refunded";
  return p.status === f;
}

function titleOf(p: PaymentListItem): string {
  if (p.kind === "ebook" && p.ebookTitle) return p.ebookTitle;
  return p.description || KIND_LABEL[p.kind] || p.kind;
}

export function PaymentsAnalysis() {
  const days = useAdminPayments((s) => s.days);
  const setDays = useAdminPayments((s) => s.setDays);
  const analytics = useAdminPayments((s) => s.analytics);
  const payments = useAdminPayments((s) => s.payments);
  const loading = useAdminPayments((s) => s.loading);
  const error = useAdminPayments((s) => s.error);
  const lastUpdated = useAdminPayments((s) => s.lastUpdated);
  const refresh = useAdminPayments((s) => s.refresh);
  const [kind, setKind] = useUrlState<KindFilter>("kind", "all", KIND_FILTERS);
  const [status, setStatus] = useUrlState<StatusFilter>("status", "any", STATUS_FILTERS);
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    if (!analytics) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const kindCounts = useMemo(() => {
    const n: Partial<Record<KindFilter, number>> = { all: payments.length };
    for (const p of payments) n[p.kind] = (n[p.kind] ?? 0) + 1;
    return n;
  }, [payments]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return payments.filter(
      (p) =>
        (kind === "all" || p.kind === kind) &&
        matchesStatus(p, status) &&
        (!q ||
          [p.id, p.customerEmail, p.description, p.ebookTitle, p.invoiceNumber, p.ownerUid, p.orderId]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q))),
    );
  }, [payments, kind, status, query]);

  const kindChips: ChipOption<KindFilter>[] = KIND_FILTERS
    // A kind nobody bought in this window is just noise — unless it's the one selected.
    .filter((k) => k === "all" || k === kind || (kindCounts[k] ?? 0) > 0)
    .map((k) => ({ id: k, label: k === "all" ? "Everything" : `${KIND_LABEL[k]}s`, count: kindCounts[k] ?? 0 }));
  const statusChips: ChipOption<StatusFilter>[] = STATUS_FILTERS.map((s) => ({
    id: s,
    label: s === "any" ? "Any status" : s === "refunded" ? "Refunded" : STATUS_LABEL[s as PaymentStatus],
  }));

  const open = payments.find((p) => p.id === openId) ?? null;

  return (
    <div className="space-y-5">
      <Toolbar days={days} onDays={setDays} lastUpdated={lastUpdated} loading={loading} onRefresh={() => void refresh()} />

      {error && <ErrorBanner>{error}</ErrorBanner>}
      {!analytics && loading && <LoadingState label="Loading payments…" className="min-h-48" />}

      {analytics && (
        <>
          <Totals />

          {analytics.capped && (
            <NoteBanner>
              This window holds more payments than one scan covers — totals are a lower bound. Pick a shorter window for exact
              figures.
            </NoteBanner>
          )}

          <div className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-2">
                <FilterChips label="What was bought" options={kindChips} value={kind} onChange={setKind} />
                <FilterChips label="Status" options={statusChips} value={status} onChange={setStatus} />
              </div>
              <SearchField className="w-full sm:w-72" value={query} onChange={setQuery} placeholder="Search email, book, invoice or id" />
            </div>
            <PaymentsTable rows={rows} onOpen={setOpenId} />
          </div>

          <MarketVolumeTable rows={analytics.byCountry} />
        </>
      )}

      <PaymentStepCard days={days} />

      <StripeHealthCard />
      <CheckoutUiCard />

      <PaymentDrawer payment={open} rows={rows} onOpen={setOpenId} onClose={() => setOpenId(null)} />
    </div>
  );
}

/** Headline numbers. One currency: tiles. Several: a row per currency, since they don't add up. */
function Totals() {
  const analytics = useAdminPayments((s) => s.analytics)!;
  const cur = analytics.byCurrency;
  if (cur.length === 0) {
    return <Panel title="No payments in this window yet." description="Pick a longer window above." />;
  }
  if (cur.length === 1) {
    const c = cur[0];
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatTile label="Gross" value={money(c.grossVolume, c.currency)} hint={`${fmtNumber(c.paidCount)} paid`} />
        <StatTile label="Net" value={money(c.netVolume, c.currency)} hint="after fees & refunds" tone="good" />
        <StatTile label="Fees" value={money(c.fees, c.currency)} />
        <StatTile label="Refunds" value={money(c.refunds, c.currency)} hint={`${fmtNumber(c.refundCount)} refunded`} />
        <StatTile label="Average order" value={money(c.averageOrderValue, c.currency)} />
        <StatTile
          label="Pending · failed"
          value={`${fmtNumber(analytics.pendingCount)} · ${fmtNumber(analytics.failedCount)}`}
          tone={analytics.failedCount > 0 ? "warn" : "default"}
        />
      </div>
    );
  }
  return (
    <Panel
      title="Volume"
      description={`${fmtNumber(analytics.totalPayments)} payments · ${fmtNumber(analytics.pendingCount)} pending · ${fmtNumber(analytics.failedCount)} failed. Each currency on its own row — they don't add up.`}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className={tableHead}>
              <th className={th}>Currency</th>
              <th className={`${th} text-right`}>Gross</th>
              <th className={`${th} text-right`}>Net</th>
              <th className={`${th} text-right`}>Fees</th>
              <th className={`${th} text-right`}>Refunds</th>
              <th className={`${th} text-right`}>Paid</th>
              <th className={`${th} text-right`}>Avg order</th>
            </tr>
          </thead>
          <tbody>
            {cur.map((c) => (
              <tr key={c.currency} className="border-b border-ink-50 last:border-0">
                <td className={`${td} font-medium text-ink-800`}>{c.currency}</td>
                <td className={`${td} text-right tabular-nums`}>{money(c.grossVolume, c.currency)}</td>
                <td className={`${td} text-right font-medium tabular-nums text-success-700`}>{money(c.netVolume, c.currency)}</td>
                <td className={`${td} text-right tabular-nums text-ink-600`}>{money(c.fees, c.currency)}</td>
                <td className={`${td} text-right tabular-nums text-ink-600`}>{money(c.refunds, c.currency)}</td>
                <td className={`${td} text-right tabular-nums text-ink-600`}>{fmtNumber(c.paidCount)}</td>
                <td className={`${td} text-right tabular-nums text-ink-600`}>{money(c.averageOrderValue, c.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function PaymentsTable({ rows, onOpen }: { rows: PaymentListItem[]; onOpen: (id: string) => void }) {
  return (
    <Panel>
      {rows.length === 0 ? (
        <p className="px-4 py-12 text-center text-sm text-ink-500">No purchases match.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className={tableHead}>
                <th className={th}>Purchase</th>
                <th className={th}>Buyer</th>
                <th className={th}>Status</th>
                <th className={th}>When</th>
                <th className={`${th} text-right`}>Amount</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const Icon = KIND_ICON[p.kind] ?? CreditCard;
                return (
                  <tr key={p.id} onClick={() => onOpen(p.id)} className="cursor-pointer border-b border-ink-50 last:border-0 hover:bg-ink-50">
                    <td className={cn(td, "max-w-80")}>
                      <div className="flex items-center gap-3">
                        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-ink-50 text-ink-500">
                          <Icon aria-hidden className="size-4" />
                        </span>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen(p.id);
                            }}
                            className="block max-w-full truncate text-left font-medium text-ink-800 hover:underline focus-visible:outline-2 focus-visible:outline-brand-400"
                          >
                            {titleOf(p)}
                          </button>
                          <span className="block text-xs text-ink-500">
                            {KIND_LABEL[p.kind] ?? p.kind}
                            {p.testOrder ? " · test order" : ""}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className={cn(td, "max-w-56 truncate text-ink-600")}>
                      {p.customerEmail ?? <span className="text-ink-400">—</span>}
                      {p.country && <span className="ml-1 text-xs text-ink-400">{countryFlag(p.country)}</span>}
                    </td>
                    <td className={cn(td, "whitespace-nowrap")}>
                      <Badge tone={STATUS_TONE[p.status] ?? "neutral"}>{STATUS_LABEL[p.status] ?? p.status}</Badge>
                      {p.withdrawn && <Badge tone="accent" className="ml-1">Withdrawn</Badge>}
                    </td>
                    <td className={cn(td, "whitespace-nowrap text-ink-500")}>{fmtRelative(p.createdAt)}</td>
                    <td className={cn(td, "whitespace-nowrap text-right tabular-nums")}>
                      <span className="font-medium text-ink-900">{money(p.amount, p.currency)}</span>
                      {p.refundedAmount > 0 && <span className="block text-xs text-ink-400">−{money(p.refundedAmount, p.currency)}</span>}
                    </td>
                    <td className="pr-3 text-ink-300">
                      <ChevronRight aria-hidden className="size-4" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function PaymentDrawer({
  payment: p,
  rows,
  onOpen,
  onClose,
}: {
  payment: PaymentListItem | null;
  /** The list it was opened from, to step through with ↑/↓. */
  rows: PaymentListItem[];
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const refundingId = useAdminPayments((s) => s.refundingId);
  const [refunding, setRefunding] = useState(false);
  const remaining = p ? p.amount - p.refundedAmount : 0;
  const canRefund = Boolean(p && (p.status === "paid" || p.status === "partially_refunded") && remaining > 0 && p.stripePaymentIntentId);
  const Icon = p ? (KIND_ICON[p.kind] ?? CreditCard) : CreditCard;

  const index = p ? rows.findIndex((r) => r.id === p.id) : -1;
  const nav =
    index >= 0
      ? {
          onPrev: index > 0 ? () => onOpen(rows[index - 1].id) : null,
          onNext: index < rows.length - 1 ? () => onOpen(rows[index + 1].id) : null,
          position: `${index + 1} of ${rows.length}`,
        }
      : undefined;

  return (
    <DetailSheet
      open={Boolean(p)}
      onClose={onClose}
      size="lg"
      nav={nav}
      eyebrow={
        p && (
          <span className="inline-flex items-center gap-1.5">
            <Icon aria-hidden className="size-3.5" />
            {KIND_LABEL[p.kind] ?? p.kind} · {fmtDateTime(p.createdAt)}
          </span>
        )
      }
      title={p ? titleOf(p) : undefined}
      subtitle={p?.customerEmail ?? (p ? "Buyer unknown" : undefined)}
      badges={
        p && (
          <>
            <Badge tone={STATUS_TONE[p.status] ?? "neutral"}>{STATUS_LABEL[p.status] ?? p.status}</Badge>
            {p.testOrder && <Badge tone="accent">Test order</Badge>}
            {p.withdrawn && <Badge tone="accent">Withdrawn</Badge>}
          </>
        )
      }
      footer={
        p && (
          <>
            {p.receiptUrl && (
              <a
                href={p.receiptUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mr-auto inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:underline"
              >
                Stripe receipt <ExternalLink aria-hidden className="size-3.5" />
              </a>
            )}
            {canRefund && (
              <Button size="sm" variant={p.kind === "order" ? "ghost" : "danger"} loading={refundingId === p.id} onClick={() => setRefunding(true)}>
                Refund…
              </Button>
            )}
            {p.kind === "order" ? (
              <ButtonLink href={`/admin/orders/print-orders?order=${encodeURIComponent(p.id)}`} size="sm" leftIcon={<Truck className="size-4" />}>
                Open print order
              </ButtonLink>
            ) : (
              p.customerEmail && (
                <ButtonLink href={`/admin/customers/users?search=${encodeURIComponent(p.customerEmail)}`} size="sm" variant="secondary">
                  Find customer
                </ButtonLink>
              )
            )}
          </>
        )
      }
    >
      {p && (
        <>
          <KeyFigures
            items={[
              {
                label: "Amount",
                value: money(p.amount, p.currency),
                hint: p.refundedAmount > 0 ? `${money(p.refundedAmount, p.currency)} refunded` : undefined,
              },
              { label: "Stripe fee", value: p.feeAmount != null ? money(p.feeAmount, p.currency) : "—" },
              { label: "You keep", value: p.netAmount != null ? money(p.netAmount, p.currency) : "—" },
            ]}
          />

          {p.kind === "order" && canRefund && (
            <SheetCallout tone="neutral" icon={<Truck />} title="Refunding a print book?">
              If it hasn&apos;t shipped, use <strong>Cancel &amp; refund</strong> on the print order instead — it stops the job at
              the printer and emails the customer.
            </SheetCallout>
          )}

          <SheetSection
            title="Buyer"
            action={
              p.kind === "order" &&
              p.customerEmail && (
                <ButtonLink href={`/admin/customers/users?search=${encodeURIComponent(p.customerEmail)}`} size="xs" variant="ghost">
                  Find customer
                </ButtonLink>
              )
            }
          >
            <PropertyList
              items={[
                { label: "Email", value: p.customerEmail ? <CopyValue text={p.customerEmail} mono={false} /> : "—" },
                { label: "Market", value: p.country ? `${countryFlag(p.country)} ${countryLabel(p.country)}` : "—" },
                { label: "Account", value: p.ownerUid ? <CopyValue text={p.ownerUid} /> : "Guest" },
              ]}
            />
          </SheetSection>

          <SheetSection title="Payment">
            <PropertyList
              items={[
                { label: "Invoice", value: p.invoiceNumber ?? "Not issued" },
                { label: "Payment id", value: <CopyValue text={p.id} /> },
                { label: "Stripe payment", value: p.stripePaymentIntentId ? <CopyValue text={p.stripePaymentIntentId} /> : "—" },
              ]}
            />
          </SheetSection>

          <RefundDialog payment={p} open={refunding} onClose={() => setRefunding(false)} />
        </>
      )}
    </DetailSheet>
  );
}

function RefundDialog({ payment: p, open, onClose }: { payment: PaymentListItem; open: boolean; onClose: () => void }) {
  const refund = useAdminPayments((s) => s.refund);
  const busy = useAdminPayments((s) => s.refundingId === p.id);
  const error = useAdminPayments((s) => s.error);
  const max = Math.round((p.amount - p.refundedAmount) * 100) / 100;
  const [amount, setAmount] = useState("");
  useEffect(() => {
    if (open) setAmount("");
  }, [open]);
  const value = amount.trim() === "" ? max : Number(amount.replace(",", "."));
  const valid = Number.isFinite(value) && value > 0 && value <= max;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Refund this purchase?"
      size="max-w-md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={!valid}
            loading={busy}
            onClick={async () => {
              if (await refund(p.id, value < max ? value : undefined)) onClose();
            }}
          >
            Refund {valid ? money(value, p.currency) : ""}
          </Button>
        </>
      }
    >
      <p className="text-sm text-ink-600">
        The money goes back to the buyer&apos;s card through Stripe. This can&apos;t be undone.
        {p.kind === "ebook" ? " A full refund also removes the download from their library." : ""}
      </p>
      <Field className="mt-4" label={`Amount (${p.currency})`} hint={`Leave empty to refund everything left: ${money(max, p.currency)}.`}>
        <Input inputMode="decimal" placeholder={max.toFixed(2)} value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      {amount.trim() !== "" && !valid && <p className="mt-2 text-xs text-danger-600">Enter an amount between 0 and {max.toFixed(2)}.</p>}
      {error && <p className="mt-3 rounded-lg bg-danger-50 px-3 py-2 text-xs text-danger-700">{error}</p>}
    </Modal>
  );
}

/**
 * Payment volume per market, in USD — a market's currency is a property of the
 * market, so per-currency figures would make markets incomparable.
 */
function MarketVolumeTable({ rows }: { rows: CountryRollup[] }) {
  if (rows.length === 0) return null;
  return (
    <Panel title="By market" description="In USD so markets compare. A high refund rate in one market usually means a shipping or expectation problem there.">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className={tableHead}>
              <th className={th}>Market</th>
              <th className={`${th} text-right`}>Gross</th>
              <th className={`${th} text-right`}>Net</th>
              <th className={`${th} text-right`}>Paid</th>
              <th className={`${th} text-right`}>Avg order</th>
              <th className={`${th} text-right`}>Refund rate</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.country} className="border-b border-ink-50 last:border-0">
                <td className={`${td} text-ink-700`}>
                  {countryFlag(r.country)} {countryLabel(r.country)}
                </td>
                <td className={`${td} text-right tabular-nums text-ink-800`}>{fmtUsd(r.grossUsd)}</td>
                <td className={`${td} text-right font-medium tabular-nums text-success-600`}>{fmtUsd(r.netUsd)}</td>
                <td className={`${td} text-right tabular-nums text-ink-600`}>{fmtNumber(r.paidCount)}</td>
                <td className={`${td} text-right tabular-nums text-ink-600`}>{fmtUsd(r.averageOrderUsd)}</td>
                <td className={`${td} text-right tabular-nums ${r.refundRatePct > 5 ? "font-semibold text-danger-600" : "text-ink-500"}`}>
                  {r.refundRatePct > 0 ? `${r.refundRatePct}%` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
