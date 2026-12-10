"use client";

import { useEffect, useState } from "react";
import type { PaymentStepReport } from "../../../core/analytics/types";
import { backendFetch } from "../../../platform/backend";
import { cn } from "../../lib/cn";
import { fmtNumber } from "./format";
import { ErrorBanner, NoteBanner, Panel, SectionLabel, StatTile, tableHead, td, th } from "./kit";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Stripe's codes, said plainly. Anything unlisted shows its code. */
const REASONS: Record<string, string> = {
  card_declined: "Card declined (no reason given)",
  generic_decline: "Card declined (no reason given)",
  insufficient_funds: "Not enough money on the card",
  expired_card: "Card expired",
  incorrect_cvc: "Wrong security code",
  incorrect_number: "Wrong card number",
  processing_error: "Error at the card's bank",
  do_not_honor: "Bank refused, no reason given",
  fraudulent: "Bank suspected fraud",
  lost_card: "Card reported lost",
  stolen_card: "Card reported stolen",
  authentication_required: "Bank wanted 3-D Secure",
  payment_intent_authentication_failure: "3-D Secure not completed",
  card_not_supported: "Card type not supported",
  currency_not_supported: "Card can't pay in this currency",
  declined: "Declined",
  unknown: "Unknown",
};

const METHODS: Record<string, string> = {
  card: "Card",
  paypal: "PayPal",
  apple_pay: "Apple Pay",
  google_pay: "Google Pay",
  link: "Link",
  klarna: "Klarna",
  sepa_debit: "SEPA debit",
  sofort: "Sofort",
  giropay: "giropay",
  eps: "EPS",
  bancontact: "Bancontact",
  ideal: "iDEAL",
  amazon_pay: "Amazon Pay",
  revolut_pay: "Revolut Pay",
};

function reasonLabel(reason: string): string {
  if (reason.startsWith("form:")) return `Form not complete or invalid (${reason.slice(5)})`;
  if (reason.startsWith("load:")) return "The payment form didn't load";
  return REASONS[reason] ?? reason;
}

function fmtPct(n: number | null): string {
  return n == null ? "–" : `${n}%`;
}

function fmtSeconds(s: number | null): string {
  if (s == null) return "–";
  if (s < 90) return `${s}s`;
  return `${Math.round(s / 60)} min`;
}

/**
 * Inside the payment step: in-app against Stripe's page, where in-app buyers
 * stop, which methods they pick, and why payments fail. The funnel above it
 * stops at "checkout started → paid"; this is the part in between.
 */
export function PaymentStepCard({ days }: { days: number }) {
  const [report, setReport] = useState<PaymentStepReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const to = Date.now();
    const from = to - days * DAY_MS;
    backendFetch(`/admin/analytics/payment-step?from=${from}&to=${to}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("Could not load the payment-step figures.");
        return (await res.json()) as PaymentStepReport;
      })
      .then((r) => {
        if (!live) return;
        setReport(r);
        setError(null);
      })
      .catch((err: unknown) => live && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      live = false;
    };
  }, [days]);

  if (error) return <ErrorBanner>{error}</ErrorBanner>;
  if (!report) return null;

  const description = `Each Stripe checkout session in the last ${days} days (${report.env}). Recorded since this tracking was added; earlier checkouts aren't counted.`;

  if (report.sessions === 0) {
    return <Panel title="Inside the payment step" description={`${description} None yet.`} />;
  }

  const first = report.steps[0]?.value ?? 0;
  return (
    <Panel title="Inside the payment step" description={description} bodyClassName="space-y-5 p-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {report.byUi.map((row) => (
          <StatTile
            key={row.ui}
            label={row.ui === "inApp" ? "Paid · in the app" : "Paid · Stripe's page"}
            value={fmtPct(row.conversionPct)}
            hint={`${fmtNumber(row.paid)} of ${fmtNumber(row.started)} · typically ${fmtSeconds(row.medianSecondsToPay)} to pay`}
          />
        ))}
        <StatTile
          label="Closed without paying"
          value={fmtNumber(report.byUi.find((r) => r.ui === "inApp")?.closed ?? 0)}
          hint="in-app payment step closed"
          tone="warn"
        />
        <StatTile
          label="Paid after a decline"
          value={fmtNumber(report.declinedThenPaid)}
          hint="tried again and it worked"
          tone="good"
        />
      </div>

      {report.inAppSessions > 0 ? (
        <div>
          <SectionLabel>How far in-app buyers got</SectionLabel>
          <div className="space-y-1.5">
            {report.steps.map((s, i) => {
              const width = first > 0 ? Math.max(2, (s.value / first) * 100) : 0;
              return (
                <div key={s.key} className="flex items-center gap-3">
                  <div className="w-40 shrink-0 text-xs text-ink-500">{s.label}</div>
                  <div className="h-5 flex-1 overflow-hidden rounded-full bg-paper-200">
                    <div
                      className={cn("h-full rounded-full", i === report.steps.length - 1 ? "bg-success-400/70" : "bg-brand-400/70")}
                      style={{ width: `${width}%` }}
                    />
                  </div>
                  <div className="w-24 shrink-0 text-right text-xs tabular-nums text-ink-600">
                    {fmtNumber(s.value)}
                    {s.stepPct != null ? <span className="ml-1 text-ink-400">({s.stepPct}%)</span> : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        {report.methods.length > 0 ? (
          <div>
            <SectionLabel>Payment methods (in the app)</SectionLabel>
            <table className="w-full text-sm">
              <thead className={tableHead}>
                <tr>
                  <th className={th}>Method</th>
                  <th className={cn(th, "text-right")}>Picked</th>
                  <th className={cn(th, "text-right")}>Paid</th>
                </tr>
              </thead>
              <tbody>
                {report.methods.map((m) => (
                  <tr key={m.method} className="border-b border-ink-50 last:border-0">
                    <td className={td}>{METHODS[m.method] ?? m.method}</td>
                    <td className={cn(td, "text-right tabular-nums")}>{fmtNumber(m.chosen)}</td>
                    <td className={cn(td, "text-right tabular-nums")}>
                      {fmtNumber(m.paid)} <span className="text-ink-400">({fmtPct(m.conversionPct)})</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {report.failures.length > 0 ? (
          <div>
            <SectionLabel>Why payments didn&apos;t go through</SectionLabel>
            <table className="w-full text-sm">
              <thead className={tableHead}>
                <tr>
                  <th className={th}>Reason</th>
                  <th className={cn(th, "text-right")}>Checkouts</th>
                </tr>
              </thead>
              <tbody>
                {report.failures.map((f) => (
                  <tr key={f.reason} className="border-b border-ink-50 last:border-0">
                    <td className={td} title={f.reason}>
                      {reasonLabel(f.reason)}
                    </td>
                    <td className={cn(td, "text-right tabular-nums")}>{fmtNumber(f.sessions)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {report.pending > 0 || report.excludedStaff > 0 || report.capped ? (
        <NoteBanner>
          {[
            report.pending > 0 ? `${fmtNumber(report.pending)} checkouts from the last hour may still be paid.` : "",
            report.excludedStaff > 0 ? `${fmtNumber(report.excludedStaff)} checkouts by excluded (staff) accounts are left out.` : "",
            report.capped ? "More checkouts than one scan covers: figures are a lower bound." : "",
          ]
            .filter(Boolean)
            .join(" ")}
        </NoteBanner>
      ) : null}
    </Panel>
  );
}
