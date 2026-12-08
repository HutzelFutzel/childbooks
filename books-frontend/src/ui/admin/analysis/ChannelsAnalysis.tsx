"use client";

/**
 * Channels: which marketing channels bring accounts, and what those accounts
 * are worth. Written for marketers, not analysts — every column says in plain
 * words what it counts, and rates on small groups are greyed out instead of
 * shouting "50% conversion!" off two accounts.
 *
 * The rules (cohorts, windows, which row an arrival lands in) live in
 * `core/analytics/channels.ts`; this file only asks and shows.
 */
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, Download, HelpCircle, Loader2, RefreshCw, X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  CHANNEL_WINDOWS,
  MIN_ACCOUNTS_FOR_RATES,
  type AttributionModel,
  type ChannelAudience,
  type ChannelGroupBy,
  type ChannelReport,
  type ChannelRow,
  type ChannelWindow,
} from "../../../core/analytics/channels";
import { loadChannelReport } from "../../../platform/trackedLinks";
import { useAdminMarket } from "../../../state/adminMarketStore";
import { useAdminTab } from "../adminTabStore";
import { Button } from "../../components/Button";
import { InfoHint } from "../../components/InfoHint";
import { Select } from "../../components/Select";
import { Tabs } from "../../components/Tabs";
import { cn } from "../../lib/cn";
import { downloadCsv } from "./csv";
import { ClickBreakdown } from "./ClickBreakdown";
import { fmtDayKey, fmtNumber, fmtRelative } from "./format";
import { useUrlNumber } from "../useUrlState";

const DAY_MS = 86_400_000;
const PERIODS = [
  { id: "30", label: "Last 30d" },
  { id: "90", label: "Last 90d" },
  { id: "180", label: "Last 180d" },
  { id: "365", label: "Last 12 months" },
];
const INTRO_KEY = "admin.channels.introDismissed";
const SERIES_COLORS = ["#6366f1", "#0ea5e9", "#f59e0b", "#10b981", "#ec4899", "#8b5cf6", "#94a3b8"];

const TOOLTIP_STYLE: React.CSSProperties = {
  borderRadius: 12,
  border: "1px solid #eef0f3",
  boxShadow: "0 8px 24px rgba(0,0,0,0.08)",
  fontSize: 12,
};

function usd(n: number | null): string {
  if (n === null) return "—";
  const abs = Math.abs(n);
  return `${n < 0 ? "-" : ""}$${abs.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function pctText(n: number | null): string {
  return n === null ? "—" : `${n.toFixed(1)}%`;
}

const TYPE_BADGE: Record<ChannelRow["type"], string> = {
  link: "Tracked link",
  qr: "QR",
  utm: "UTM",
  referral: "Referral",
  affiliate: "Affiliate",
  direct: "Direct",
  mixed: "Links + UTM",
};

function readIntroDismissed(): boolean {
  try {
    return window.localStorage.getItem(INTRO_KEY) === "1";
  } catch {
    return false;
  }
}

export function ChannelsAnalysis() {
  const country = useAdminMarket((s) => s.country);
  const openMarketingTab = useAdminTab((s) => s.openMarketingTab);
  const [days, setDays] = useUrlNumber("days", 90, PERIODS.map((w) => Number(w.id)));
  const [win, setWin] = useState<ChannelWindow>(30);
  const [model, setModel] = useState<AttributionModel>("first");
  const [audience, setAudience] = useState<ChannelAudience>("new");
  const [groupBy, setGroupBy] = useState<ChannelGroupBy>("channel");
  const [nonce, setNonce] = useState(0);
  const [report, setReport] = useState<ChannelReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [introHidden, setIntroHidden] = useState(true);

  useEffect(() => setIntroHidden(readIntroDismissed()), []);

  useEffect(() => {
    let live = true;
    const to = Date.now();
    setLoading(true);
    setError(null);
    void loadChannelReport({ from: to - days * DAY_MS, to, model, window: win, audience, groupBy, country })
      .then((next) => live && setReport(next))
      .catch((err) => live && setError(err instanceof Error ? err.message : "Could not load the report."))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [days, win, model, audience, groupBy, country, nonce]);

  const chart = useMemo(
    () =>
      (report?.series ?? []).map((p) => ({
        label: fmtDayKey(p.day),
        ...Object.fromEntries((report?.seriesKeys ?? []).map((k) => [k.key, p.accounts[k.key] ?? 0])),
      })),
    [report],
  );

  const dismissIntro = () => {
    setIntroHidden(true);
    try {
      window.localStorage.setItem(INTRO_KEY, "1");
    } catch {
      // per-viewer convenience only
    }
  };

  const exportRows = () => {
    if (!report) return;
    downloadCsv(
      `channels-${groupBy}-${model}-touch-${win}d`,
      [...report.rows, report.totals].map((r) => ({
        row: r.label,
        type: r.type,
        clicks: r.clicks ?? "",
        uniqueVisitors: r.uniqueVisitors ?? "",
        guestsStartedBook: r.guestBooks ?? "",
        accounts: r.accounts,
        accountsWithFullWindow: r.matureAccounts,
        madeBook: r.madeBook,
        bought: r.bought,
        subscribed: r.subscribed,
        revenueUsd: r.revenueUsd,
        contributionUsd: r.contributionUsd,
        madeBookPct: r.rates.madeBookPct ?? "",
        boughtPct: r.rates.boughtPct ?? "",
        revenuePerAccountUsd: r.rates.revenuePerAccountUsd ?? "",
        contributionPerAccountUsd: r.rates.contributionPerAccountUsd ?? "",
        spendUsd: r.spendUsd ?? "",
        costPerAccountUsd: r.rates.costPerAccountUsd ?? "",
        returnOnSpend: r.rates.returnOnSpend ?? "",
        fewData: r.fewData ? "yes" : "",
      })),
    );
  };

  const t = report?.totals;

  return (
    <div className="space-y-5">
      {!introHidden && <Intro window={win} onDismiss={dismissIntro} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs items={PERIODS} value={String(days)} onChange={(id) => setDays(Number(id))} />
        <div className="flex items-center gap-2">
          {introHidden && (
            <button
              type="button"
              onClick={() => setIntroHidden(false)}
              className="inline-flex items-center gap-1.5 text-xs text-ink-500 hover:text-ink-800"
            >
              <HelpCircle className="size-3.5" /> How to read this
            </button>
          )}
          {report && <span className="hidden text-xs text-ink-400 sm:inline">Updated {fmtRelative(report.generatedAt)}</span>}
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Download className="size-3.5" />}
            onClick={exportRows}
            disabled={!report || report.rows.length === 0}
          >
            Export CSV
          </Button>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw className={cn("size-3.5", loading && "animate-spin")} />}
            onClick={() => setNonce((n) => n + 1)}
            disabled={loading}
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <Control label="Compare by">
          <Select
            aria-label="Compare by"
            value={groupBy}
            onChange={(e) => setGroupBy(e.target.value as ChannelGroupBy)}
            options={[
              { value: "channel", label: "Channel (TikTok, Instagram…)" },
              { value: "campaign", label: "Campaign" },
              { value: "link", label: "Single link / QR code" },
              { value: "kind", label: "Type of source" },
            ]}
            className="w-60"
          />
        </Control>
        <Control label="Who gets the credit" hint={<CreditHint />}>
          <Select
            aria-label="Who gets the credit"
            value={model}
            onChange={(e) => setModel(e.target.value as AttributionModel)}
            options={[
              { value: "first", label: "First touch: how they found us" },
              { value: "latest", label: "Last touch: what brought them back" },
            ]}
            className="w-64"
          />
        </Control>
        <Control label="Accounts">
          <Select
            aria-label="Accounts"
            value={audience}
            onChange={(e) => setAudience(e.target.value as ChannelAudience)}
            options={[
              { value: "new", label: "New accounts" },
              { value: "returning", label: "Existing customers coming back" },
              { value: "all", label: "Both" },
            ]}
            className="w-60"
          />
        </Control>
        <Control label="Count results within" hint={<WindowHint />}>
          <Select
            aria-label="Count results within"
            value={String(win)}
            onChange={(e) => setWin(Number(e.target.value) as ChannelWindow)}
            options={CHANNEL_WINDOWS.map((d) => ({ value: String(d), label: `${d} days of arriving` }))}
            className="w-48"
          />
        </Control>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl bg-danger-50 px-4 py-3 text-sm text-danger-700 ring-1 ring-danger-100">
          <AlertTriangle className="size-4 shrink-0" />
          {error}
        </div>
      )}

      {report?.capped && (
        <div className="flex items-start gap-2 rounded-xl bg-accent-50 px-4 py-3 text-xs leading-relaxed text-accent-800 ring-1 ring-accent-100">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          This report hit a read limit, so some numbers are lower than reality. Try a shorter period.
        </div>
      )}

      {!report && loading && (
        <div className="flex items-center justify-center py-20 text-ink-400">
          <Loader2 className="size-6 animate-spin" />
        </div>
      )}

      {report && t && (
        <>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
            <Stat label="Accounts" value={fmtNumber(t.accounts)} note={`arrived in the last ${days} days`} />
            <Stat
              label="Made a book"
              value={pctText(t.rates.madeBookPct)}
              note={`${fmtNumber(t.madeBook)} of ${fmtNumber(t.matureAccounts)} within ${win} days`}
            />
            <Stat
              label="Bought something"
              value={pctText(t.rates.boughtPct)}
              note={`${fmtNumber(t.bought)} of ${fmtNumber(t.matureAccounts)} within ${win} days`}
              tone={t.bought > 0 ? "good" : "plain"}
            />
            <Stat label="Revenue" value={usd(t.revenueUsd)} note={`${usd(t.rates.revenuePerAccountUsd)} per account, after refunds`} />
            <Stat
              label="Still maturing"
              value={fmtNumber(report.maturing)}
              note={`arrived less than ${win} days ago — not in the rates yet`}
              tone={report.maturing > 0 ? "warn" : "plain"}
            />
          </div>

          {report.rows.length === 0 ? (
            <EmptyReport onCreate={() => openMarketingTab("links")} />
          ) : (
            <>
              <div className="rounded-2xl bg-white ring-1 ring-ink-100 shadow-soft">
                <div className="px-5 pt-4">
                  <p className="text-sm font-semibold text-ink-800">New accounts per day</p>
                  <p className="mt-0.5 text-xs text-ink-400">By the day they arrived, split by the biggest rows below.</p>
                </div>
                <div className="h-64 w-full px-2 pb-3 pt-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chart} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f2f4" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#9aa1ab" }} tickLine={false} axisLine={false} minTickGap={24} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#9aa1ab" }} tickLine={false} axisLine={false} />
                      <Tooltip contentStyle={TOOLTIP_STYLE} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      {report.seriesKeys.map((k, i) => (
                        <Bar
                          key={k.key}
                          dataKey={k.key}
                          name={k.label}
                          stackId="a"
                          fill={k.key === "other" ? "#cbd5e1" : SERIES_COLORS[i % SERIES_COLORS.length]}
                        />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <ChannelTable report={report} window={win} />
              {report.spendUnassignedUsd > 0 && (
                <p className="text-xs text-ink-400">
                  {usd(report.spendUnassignedUsd)} of ad spend can&apos;t be split by {groupBy === "link" ? "single link" : "source type"}; it&apos;s
                  only in the total. Compare by channel or campaign to see it per row.
                </p>
              )}
              <WhoClicks report={report} />
            </>
          )}

          {report.excludedAccounts > 0 && (
            <p className="text-xs text-ink-400">
              {fmtNumber(report.excludedAccounts)} test or internal account{report.excludedAccounts === 1 ? " is" : "s are"} left
              out (Analysis settings).
            </p>
          )}
        </>
      )}
    </div>
  );
}

function Control({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="flex items-center gap-1 text-2xs font-semibold uppercase tracking-wide text-ink-400">
        {label}
        {hint}
      </span>
      {children}
    </label>
  );
}

function CreditHint() {
  return (
    <InfoHint title="Who gets the credit">
      <p>
        <strong>First touch</strong> credits the link someone used the very first time they came. Best for &quot;which
        channel finds new customers&quot;.
      </p>
      <p className="mt-1.5">
        <strong>Last touch</strong> credits the most recent link they came through. Best for &quot;which posts bring
        people back to buy&quot;.
      </p>
    </InfoHint>
  );
}

function WindowHint() {
  return (
    <InfoHint title="Why a fixed window?">
      <p>
        Everyone gets the same amount of time to make a book or buy, counted from the day they arrived. That keeps a
        channel you started last week comparable with one that has run for months.
      </p>
      <p className="mt-1.5">Accounts that arrived more recently than the window are shown as &quot;still maturing&quot; and left out of the rates.</p>
    </InfoHint>
  );
}

function Intro({ window, onDismiss }: { window: number; onDismiss: () => void }) {
  return (
    <div className="rounded-2xl border border-brand-200 bg-brand-50/60 p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold text-ink-800">How to read this report</p>
        <button type="button" onClick={onDismiss} aria-label="Hide" className="text-ink-400 hover:text-ink-700">
          <X className="size-4" />
        </button>
      </div>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-ink-600">
        <li>Each row is a place people came from: a channel, a campaign or a single link.</li>
        <li>
          <strong>Accounts</strong> are people who signed up. Visitors who never created an account are only visible as
          clicks.
        </li>
        <li>
          Everything after that (made a book, bought, revenue) is counted within {window} days of arriving, so channels
          are compared fairly.
        </li>
        <li>
          Rows with fewer than {MIN_ACCOUNTS_FOR_RATES} accounts are greyed out: a few people can make any rate look
          great or terrible.
        </li>
        <li>Links typed with UTM tags (utm_source=tiktok) count towards the matching channel.</li>
      </ul>
    </div>
  );
}

function Stat({ label, value, note, tone = "plain" }: { label: string; value: string; note?: string; tone?: "plain" | "good" | "warn" }) {
  return (
    <div
      className={cn(
        "rounded-xl px-3.5 py-3 ring-1 ring-inset",
        tone === "good" ? "bg-success-50 ring-success-100" : tone === "warn" ? "bg-accent-50 ring-accent-100" : "bg-white ring-ink-100",
      )}
    >
      <p className="text-2xs font-semibold uppercase tracking-wide text-ink-400">{label}</p>
      <p
        className={cn(
          "mt-0.5 text-xl font-semibold tabular-nums",
          tone === "good" ? "text-success-800" : tone === "warn" ? "text-accent-800" : "text-ink-800",
        )}
      >
        {value}
      </p>
      {note && <p className="mt-0.5 text-2xs leading-relaxed text-ink-400">{note}</p>}
    </div>
  );
}

function EmptyReport({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="rounded-2xl bg-white px-5 py-6 ring-1 ring-ink-100 shadow-soft">
      <p className="text-sm font-semibold text-ink-800">No accounts arrived in this period</p>
      <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink-500">
        Create a tracked link for each place you post, so new accounts show up here by channel.
      </p>
      <button
        type="button"
        onClick={onCreate}
        className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline"
      >
        Create tracked links <ArrowRight className="size-3.5" />
      </button>
    </div>
  );
}

function Th({ children, hint, className }: { children: React.ReactNode; hint?: React.ReactNode; className?: string }) {
  return (
    <th className={cn("whitespace-nowrap px-3 py-2 text-right text-2xs font-semibold uppercase tracking-wide text-ink-400", className)}>
      <span className="inline-flex items-center gap-1">
        {children}
        {hint}
      </span>
    </th>
  );
}

function ChannelTable({ report, window }: { report: ChannelReport; window: number }) {
  const rows = [...report.rows, report.totals];
  return (
    <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-ink-100 shadow-soft">
      <table className="w-full min-w-[1200px] text-sm">
        <thead className="border-b border-ink-100">
          <tr>
            <Th className="text-left">Source</Th>
            <Th hint={<InfoHint title="Clicks">Taps on tracked links and scans of tracked QR codes in the period. Link previews and bots are not counted. Empty for sources we can&apos;t count clicks for (UTM, referrals, direct).</InfoHint>}>
              Clicks
            </Th>
            <Th hint={<InfoHint title="Visitors">Different people who opened a tracked link, counted per day without cookies. Someone who comes back on another day counts again.</InfoHint>}>
              Visitors
            </Th>
            <Th hint={<InfoHint title="Tried it as a guest">Visitors who started a book in the period before creating an account. Credited with the same first/last-touch rule as accounts.</InfoHint>}>
              Started a book
            </Th>
            <Th hint={<InfoHint title="Accounts">People who signed up and were credited to this row in the period.</InfoHint>}>Accounts</Th>
            <Th hint={<InfoHint title="Made a book">Share of accounts that started their first book within {window} days of arriving.</InfoHint>}>
              Made a book
            </Th>
            <Th hint={<InfoHint title="Bought">Share of accounts that paid for anything (print, ebook, Sparks, subscription) within {window} days.</InfoHint>}>
              Bought
            </Th>
            <Th hint={<InfoHint title="Revenue per account">What customers paid within {window} days, after refunds, divided by all accounts in the row (buyers and non-buyers).</InfoHint>}>
              Revenue / account
            </Th>
            <Th hint={<InfoHint title="Contribution per account">Revenue minus what those accounts cost us (AI, printing, payment fees, taxes) within {window} days. What a new account is really worth — compare it with what you pay per account on that channel.</InfoHint>}>
              Contribution / account
            </Th>
            <Th>Revenue</Th>
            <Th hint={<InfoHint title="Ad spend">What you entered under Marketing → Tracked links → Ad spend for this period, spread evenly over each entry&apos;s days.</InfoHint>}>
              Spend
            </Th>
            <Th hint={<InfoHint title="Cost per account">Spend ÷ new accounts in this row.</InfoHint>}>Cost / account</Th>
            <Th hint={<InfoHint title="Return on spend">Contribution ÷ spend, for accounts that had the full window. 1.0× means the channel paid for itself within {window} days; below 1 it hasn&apos;t (yet).</InfoHint>}>
              Return
            </Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const isTotal = r.key === "total";
            const dim = r.fewData && !isTotal;
            return (
              <tr key={r.key} className={cn("border-b border-ink-50 last:border-0", isTotal && "bg-ink-50/60 font-semibold")}>
                <td className="min-w-[220px] px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-ink-800">{r.label}</span>
                    {!isTotal && (
                      <span className="rounded-full bg-ink-50 px-1.5 py-0.5 text-2xs font-medium text-ink-500 ring-1 ring-ink-100">
                        {TYPE_BADGE[r.type]}
                      </span>
                    )}
                  </div>
                  {dim && r.accounts > 0 && (
                    <p className="mt-0.5 text-2xs text-ink-400">
                      {r.matureAccounts < r.accounts
                        ? `${r.matureAccounts} of ${r.accounts} accounts have had ${window} days — too few to judge yet`
                        : "Too few accounts to judge yet"}
                    </p>
                  )}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink-600">
                  {r.clicks === null ? "—" : fmtNumber(r.clicks)}
                  {r.rates.accountsPer100Clicks !== null && r.clicks !== null && r.clicks > 0 && (
                    <p className="text-2xs text-ink-400">{r.rates.accountsPer100Clicks} accounts / 100</p>
                  )}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink-600">{r.uniqueVisitors === null ? "—" : fmtNumber(r.uniqueVisitors)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink-600">{r.guestBooks === null ? "—" : fmtNumber(r.guestBooks)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink-800">{fmtNumber(r.accounts)}</td>
                <td className={cn("px-3 py-2.5 text-right tabular-nums", dim ? "text-ink-300" : "text-ink-700")}>{pctText(r.rates.madeBookPct)}</td>
                <td className={cn("px-3 py-2.5 text-right tabular-nums", dim ? "text-ink-300" : "text-ink-700")}>{pctText(r.rates.boughtPct)}</td>
                <td className={cn("px-3 py-2.5 text-right tabular-nums", dim ? "text-ink-300" : "text-ink-700")}>{usd(r.rates.revenuePerAccountUsd)}</td>
                <td
                  className={cn(
                    "px-3 py-2.5 text-right tabular-nums",
                    dim
                      ? "text-ink-300"
                      : (r.rates.contributionPerAccountUsd ?? 0) < 0
                        ? "text-danger-700"
                        : "text-ink-700",
                  )}
                >
                  {usd(r.rates.contributionPerAccountUsd)}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink-600">{usd(r.revenueUsd)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink-600">{usd(r.spendUsd)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink-600">{usd(r.rates.costPerAccountUsd)}</td>
                <td
                  className={cn(
                    "px-3 py-2.5 text-right tabular-nums",
                    r.rates.returnOnSpend === null || dim
                      ? "text-ink-300"
                      : r.rates.returnOnSpend >= 1
                        ? "text-success-700"
                        : "text-accent-700",
                  )}
                >
                  {r.rates.returnOnSpend === null ? "—" : `${r.rates.returnOnSpend.toFixed(2)}×`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function WhoClicks({ report }: { report: ChannelReport }) {
  const options = useMemo(
    () => [
      { key: "total", label: "All links and QR codes" },
      ...report.rows.filter((r) => report.clickBreakdowns[r.key]).map((r) => ({ key: r.key, label: r.label })),
    ],
    [report],
  );
  const [key, setKey] = useState("total");
  const current = report.clickBreakdowns[key] ? key : "total";
  const breakdown = report.clickBreakdowns[current];
  if (!breakdown || Object.values(breakdown).every((m) => Object.keys(m).length === 0)) return null;
  return (
    <div className="space-y-3 rounded-2xl bg-ink-50/40 p-4 ring-1 ring-ink-100">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-ink-800">Who clicks</p>
          <p className="text-xs text-ink-400">
            Tracked-link clicks and QR scans in this period. Counted without cookies; nothing about a person is stored.
          </p>
        </div>
        {options.length > 2 && (
          <Select
            aria-label="Show clicks for"
            value={current}
            onChange={(e) => setKey(e.target.value)}
            options={options.map((o) => ({ value: o.key, label: o.label }))}
            className="w-56"
          />
        )}
      </div>
      <ClickBreakdown breakdown={breakdown} />
      {report.clicksWithoutBreakdown > 0 && (
        <p className="text-2xs text-ink-400">
          {fmtNumber(report.clicksWithoutBreakdown)} older clicks and scans have no details (recorded before details existed).
        </p>
      )}
    </div>
  );
}
