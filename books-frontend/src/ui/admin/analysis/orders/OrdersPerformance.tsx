"use client";

import { countryFlag, countryLabel } from "../../../../core/analytics/markets";
import type { OrderAnalytics, TimingBucket } from "../../../../core/orders/analytics";
import { PRINT_ORDER_STATES, PRINT_ORDER_STATE_LABEL } from "../../../../core/orders/lifecycle";
import { fmtDuration, fmtNumber, fmtPct, fmtUsd } from "../format";
import { Panel, StatTile, tableHead, td, th } from "../kit";

/** How orders flowed in the window: where they are, how fast, how reliably, at what margin. */
export function OrdersPerformance({ analytics }: { analytics: OrderAnalytics }) {
  const m = analytics.money;
  const r = analytics.reliability;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Orders paid" value={fmtNumber(analytics.orders)} hint={`${fmtNumber(analytics.open)} still open`} />
        <StatTile label="Revenue" value={fmtUsd(m.revenue)} hint="after refunds, USD" />
        <StatTile label="Margin" value={fmtPct(m.marginRate, 1)} hint={fmtUsd(m.margin)} tone={m.margin < 0 || (m.marginRate ?? 1) < 0.15 ? "bad" : "good"} />
        <StatTile
          label="Typical paid → shipped"
          value={analytics.timing.overall.paidToShipped.n ? fmtDuration(analytics.timing.overall.paidToShipped.p50) : "—"}
          hint={analytics.timing.overall.paidToShipped.n ? `slowest tenth ${fmtDuration(analytics.timing.overall.paidToShipped.p90)}` : undefined}
        />
      </div>

      <Pipeline analytics={analytics} />
      <Throughput analytics={analytics} />

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Reliability" bodyClassName="space-y-4 p-4">
          <div className="grid grid-cols-2 gap-3">
            <StatTile label="Placed first try" value={fmtPct(r.firstTryRate)} tone={(r.firstTryRate ?? 1) >= 0.95 ? "good" : "default"} />
            <StatTile label="Printer rejected" value={fmtPct(r.rejectionRate, 1)} tone={(r.rejectionRate ?? 0) > 0.03 ? "bad" : "default"} />
            <StatTile label="Needed a retry" value={fmtNumber(r.needed.retries)} />
            <StatTile label="Address corrected" value={fmtPct(r.addressCorrectionRate, 1)} />
            <StatTile
              label="Updates via webhook"
              value={fmtPct(analytics.sync.webhookShare)}
              tone={analytics.sync.webhookShare !== null && analytics.sync.webhookShare < 0.5 && analytics.sync.viaPoll > 5 ? "bad" : "default"}
            />
            <StatTile label="Webhook was late" value={fmtNumber(analytics.sync.drifts)} tone={analytics.sync.drifts > 3 ? "bad" : "default"} />
          </div>
          {r.topErrors.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-400">Most common errors</p>
              <ul className="space-y-1">
                {r.topErrors.map((e) => (
                  <li key={e.message} className="flex items-start gap-2 text-sm text-ink-600">
                    <span className="w-6 shrink-0 text-right font-semibold tabular-nums text-ink-800">{e.count}</span>
                    <span className="min-w-0 break-words">{e.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
        <Emails analytics={analytics} />
      </div>

      <Timing analytics={analytics} />
      <MoneyByMarket analytics={analytics} />
    </div>
  );
}

function Pipeline({ analytics }: { analytics: OrderAnalytics }) {
  // Empty states add nothing but noise.
  const shown = PRINT_ORDER_STATES.filter((s) => analytics.pipeline[s] > 0);
  return (
    <Panel title="Where they are now" description="Orders paid in this window, by their current state." bodyClassName="p-4">
      {shown.length === 0 ? (
        <p className="text-sm text-ink-500">No orders in this window.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {shown.map((s) => (
            <StatTile
              key={s}
              label={PRINT_ORDER_STATE_LABEL[s]}
              value={fmtNumber(analytics.pipeline[s])}
              tone={s === "failed" || s === "rejected" ? "bad" : s === "shipped" ? "good" : "default"}
            />
          ))}
        </div>
      )}
    </Panel>
  );
}

function Throughput({ analytics }: { analytics: OrderAnalytics }) {
  const rows = analytics.throughput;
  const max = Math.max(1, ...rows.map((r) => Math.max(r.paid, r.placed, r.shipped)));
  const total = (k: "paid" | "placed" | "shipped" | "failed") => rows.reduce((n, r) => n + r[k], 0);
  return (
    <Panel
      title="Volume per day"
      actions={
        <p className="flex flex-wrap gap-x-3 text-xs text-ink-500">
          <Legend className="bg-accent-400" label={`Paid ${total("paid")}`} />
          <Legend className="bg-info-400" label={`Sent to printer ${total("placed")}`} />
          <Legend className="bg-success-500" label={`Shipped ${total("shipped")}`} />
          {total("failed") > 0 && <Legend className="bg-danger-500" label={`Failed ${total("failed")}`} />}
        </p>
      }
      bodyClassName="p-4"
    >
      <div className="flex h-28 items-end gap-px" role="img" aria-label="Orders paid, placed and shipped per day">
        {rows.map((r) => (
          <div key={r.day} className="flex h-full flex-1 items-end justify-center gap-px" title={`${r.day}: ${r.paid} paid, ${r.placed} placed, ${r.shipped} shipped`}>
            <span className="w-full max-w-1.5 rounded-t bg-accent-400" style={{ height: `${(r.paid / max) * 100}%` }} />
            <span className="w-full max-w-1.5 rounded-t bg-info-400" style={{ height: `${(r.placed / max) * 100}%` }} />
            <span className="w-full max-w-1.5 rounded-t bg-success-500" style={{ height: `${(r.shipped / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-ink-400">
        <span>{rows[0]?.day}</span>
        <span>{rows[rows.length - 1]?.day}</span>
      </div>
    </Panel>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span aria-hidden className={`inline-block size-2 rounded-full ${className}`} />
      {label}
    </span>
  );
}

function Emails({ analytics }: { analytics: OrderAnalytics }) {
  const e = analytics.emails;
  const row = (label: string, v: { sent: number; expected: number }) => (
    <div className="flex items-center justify-between border-b border-ink-100 py-2.5 last:border-0">
      <span className="text-sm text-ink-700">{label}</span>
      <span className={`text-sm tabular-nums ${v.sent < v.expected ? "font-semibold text-danger-600" : "text-ink-600"}`}>
        {v.sent} of {v.expected}
      </span>
    </div>
  );
  return (
    <Panel title="Customer emails" description="Sent of expected. A gap means a customer wasn't told." bodyClassName="px-4 py-1">
      {row("Order confirmed", e.confirmation)}
      {row("Shipped", e.shipped)}
      {row("Problem with order", e.failed)}
      {e.failures > 0 && <p className="py-2 text-xs font-medium text-danger-600">{e.failures} order(s) have an email that failed to send.</p>}
    </Panel>
  );
}

function Timing({ analytics }: { analytics: OrderAnalytics }) {
  const t = analytics.timing;
  const rows: TimingBucket[] = [t.overall, ...t.byMarket];
  return (
    <Panel title="How long it takes" description="Typical (median) / slowest tenth (p90). The p90 is what your slowest customers feel.">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className={tableHead}>
              <th className={th}>Market</th>
              <th className={`${th} text-right`}>Orders</th>
              <th className={`${th} text-right`}>Paid → printer</th>
              <th className={`${th} text-right`}>Printer → shipped</th>
              <th className={`${th} text-right`}>Paid → shipped</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-ink-50 last:border-0">
                <td className={`${td} text-ink-700`}>{r.key === "all" ? <strong>All markets</strong> : `${countryFlag(r.key)} ${r.label}`}</td>
                <td className={`${td} text-right tabular-nums text-ink-600`}>{fmtNumber(r.orders)}</td>
                <Pair p={r.paidToPlaced} />
                <Pair p={r.placedToShipped} />
                <Pair p={r.paidToShipped} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function Pair({ p }: { p: { n: number; p50: number | null; p90: number | null } }) {
  if (p.n === 0) return <td className={`${td} text-right text-ink-300`}>—</td>;
  return (
    <td className={`${td} text-right tabular-nums text-ink-700`}>
      {fmtDuration(p.p50)} <span className="text-ink-400">/ {fmtDuration(p.p90)}</span>
    </td>
  );
}

function MoneyByMarket({ analytics }: { analytics: OrderAnalytics }) {
  const m = analytics.money;
  const basis = m.costBasis;
  if (m.byMarket.length === 0) return null;
  return (
    <Panel
      title="Money by market"
      description={`USD. Revenue is what customers paid after refunds; cost is what the printer charged${
        basis.estimated + basis.missing > 0 ? ` (${basis.estimated} estimated, ${basis.missing} not known yet)` : ""
      }.`}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className={tableHead}>
              <th className={th}>Market</th>
              <th className={`${th} text-right`}>Orders</th>
              <th className={`${th} text-right`}>Revenue</th>
              <th className={`${th} text-right`}>Printer cost</th>
              <th className={`${th} text-right`}>Margin</th>
            </tr>
          </thead>
          <tbody>
            {m.byMarket.map((r) => (
              <tr key={r.country} className="border-b border-ink-50 last:border-0">
                <td className={`${td} text-ink-700`}>{r.country === "??" ? "Unknown" : `${countryFlag(r.country)} ${countryLabel(r.country)}`}</td>
                <td className={`${td} text-right tabular-nums text-ink-600`}>{fmtNumber(r.orders)}</td>
                <td className={`${td} text-right tabular-nums text-ink-800`}>{fmtUsd(r.revenue)}</td>
                <td className={`${td} text-right tabular-nums text-ink-600`}>{fmtUsd(r.printCost)}</td>
                <td className={`${td} text-right font-medium tabular-nums ${r.margin < 0 ? "text-danger-600" : "text-success-600"}`}>{fmtUsd(r.margin)}</td>
              </tr>
            ))}
            <tr className="bg-ink-50/60 font-medium">
              <td className={`${td} text-ink-800`}>Total</td>
              <td className={td} />
              <td className={`${td} text-right tabular-nums text-ink-800`}>{fmtUsd(m.revenue)}</td>
              <td className={`${td} text-right tabular-nums text-ink-700`}>{fmtUsd(m.printCost)}</td>
              <td className={`${td} text-right tabular-nums ${m.margin < 0 ? "text-danger-600" : "text-success-600"}`}>{fmtUsd(m.margin)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
