"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { AlertTriangle, Download, Loader2, RefreshCw } from "lucide-react";
import { countryFlag, countryLabel } from "../../../core/analytics/markets";
import type {
  ActivityMetric,
  DeviceFilter,
  Timeframe,
  TimezoneMode,
} from "../../../core/analytics/types";
import { useAdminAnalytics } from "../../../state/adminAnalyticsStore";
import { useAdminFinance } from "../../../state/adminFinanceStore";
import { useAdminMarket } from "../../../state/adminMarketStore";
import { useAdminPayments } from "../../../state/adminPaymentsStore";
import { useAdminTab, type AnalysisTabId } from "../adminTabStore";
import { SectionGate } from "../AccessGate";
import { LoadingState, useAdminBusy } from "../LoadingState";
import { Button } from "../../components/Button";
import { Tabs } from "../../components/Tabs";
import { Kpis } from "./Kpis";
import { ActivityChart, HourChart, SourcesChart } from "./Charts";
import { Heatmap } from "./Heatmap";
import { UsersTable } from "./UsersTable";
import { SettingsCard } from "./SettingsCard";
import { DevicePicker } from "./DevicePicker";
import { MarketPicker } from "./MarketPicker";
import { MarketsCard } from "./MarketsCard";
import { FunnelCard } from "./FunnelCard";
import { downloadCsv } from "./csv";
import { fmtRelative, toDateInput } from "./format";

function SubTabLoader() {
  useAdminBusy(true);
  return <LoadingState label="Loading analytics…" className="min-h-48" />;
}

const PaymentsAnalysis = dynamic(() => import("./PaymentsAnalysis").then((m) => m.PaymentsAnalysis), { loading: SubTabLoader });
const OrdersAnalysis = dynamic(() => import("./OrdersAnalysis").then((m) => m.OrdersAnalysis), { loading: SubTabLoader });
const InvoicesTab = dynamic(() => import("./invoices/InvoicesTab").then((m) => m.InvoicesTab), { loading: SubTabLoader });
const FinanceAnalysis = dynamic(() => import("./FinanceAnalysis").then((m) => m.FinanceAnalysis), { loading: SubTabLoader });
const CostsAnalysis = dynamic(() => import("./CostsAnalysis").then((m) => m.CostsAnalysis), { loading: SubTabLoader });
const ProjectsAnalysis = dynamic(() => import("./ProjectsAnalysis").then((m) => m.ProjectsAnalysis), { loading: SubTabLoader });
const ProductsAnalysis = dynamic(() => import("./ProductsAnalysis").then((m) => m.ProductsAnalysis), { loading: SubTabLoader });
const DevicesAnalysis = dynamic(() => import("./DevicesAnalysis").then((m) => m.DevicesAnalysis), { loading: SubTabLoader });
const FlowsAnalysis = dynamic(() => import("./FlowsAnalysis").then((m) => m.FlowsAnalysis), { loading: SubTabLoader });
const GuideTurnsAnalysis = dynamic(() => import("./GuideTurnsAnalysis").then((m) => m.GuideTurnsAnalysis), { loading: SubTabLoader });
const ReferralsAnalysis = dynamic(() => import("./ReferralsAnalysis").then((m) => m.ReferralsAnalysis), { loading: SubTabLoader });
const AffiliatesAnalysis = dynamic(() => import("./AffiliatesAnalysis").then((m) => m.AffiliatesAnalysis), { loading: SubTabLoader });
const CampaignsAnalysis = dynamic(() => import("./CampaignsAnalysis").then((m) => m.CampaignsAnalysis), { loading: SubTabLoader });
const CouponsAnalysis = dynamic(() => import("./CouponsAnalysis").then((m) => m.CouponsAnalysis), { loading: SubTabLoader });
const ChannelsAnalysis = dynamic(() => import("./ChannelsAnalysis").then((m) => m.ChannelsAnalysis), { loading: SubTabLoader });
const QrCodesAnalysis = dynamic(() => import("./QrCodesAnalysis").then((m) => m.QrCodesAnalysis), { loading: SubTabLoader });
const SurveysAnalysis = dynamic(() => import("./SurveysAnalysis").then((m) => m.SurveysAnalysis), { loading: SubTabLoader });
const LogsAnalysis = dynamic(() => import("./LogsAnalysis").then((m) => m.LogsAnalysis), { loading: SubTabLoader });

type Section = AnalysisTabId;

const TIMEFRAMES: { id: Timeframe; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "7d", label: "Last 7d" },
  { id: "30d", label: "Last 30d" },
  { id: "custom", label: "Custom" },
];

const METRICS: { id: ActivityMetric; label: string }[] = [
  { id: "all", label: "All activity" },
  { id: "signups", label: "Signups" },
  { id: "logins", label: "Logins" },
];

const TZ_MODES: { id: TimezoneMode; label: string }[] = [
  { id: "market", label: "User local time" },
  { id: "fixed", label: "Single timezone" },
];

const METRIC_LABEL: Record<ActivityMetric, string> = {
  all: "Activity",
  signups: "Signups",
  logins: "Logins",
};

export function AnalysisTab() {
  const init = useAdminAnalytics((s) => s.init);
  const refresh = useAdminAnalytics((s) => s.refresh);
  const loading = useAdminAnalytics((s) => s.loading);
  useAdminBusy(loading);
  const error = useAdminAnalytics((s) => s.error);
  const overview = useAdminAnalytics((s) => s.overview);
  const funnel = useAdminAnalytics((s) => s.funnel);
  const lastUpdated = useAdminAnalytics((s) => s.lastUpdated);
  const timeframe = useAdminAnalytics((s) => s.timeframe);
  const setTimeframe = useAdminAnalytics((s) => s.setTimeframe);
  const customFrom = useAdminAnalytics((s) => s.customFrom);
  const customTo = useAdminAnalytics((s) => s.customTo);
  const setCustomRange = useAdminAnalytics((s) => s.setCustomRange);
  const autoRefreshSec = useAdminAnalytics((s) => s.settings.autoRefreshSec);
  const setCountry = useAdminAnalytics((s) => s.setCountry);
  const tzMode = useAdminAnalytics((s) => s.tzMode);
  const setTzMode = useAdminAnalytics((s) => s.setTzMode);
  const metric = useAdminAnalytics((s) => s.metric);
  const setMetric = useAdminAnalytics((s) => s.setMetric);
  const countUniqueUsers = useAdminAnalytics((s) => s.countUniqueUsers);
  const setCountUniqueUsers = useAdminAnalytics((s) => s.setCountUniqueUsers);
  const device = useAdminAnalytics((s) => s.device);
  const setDevice = useAdminAnalytics((s) => s.setDevice);

  const refreshProducts = useAdminAnalytics((s) => s.refreshProducts);
  const refreshDevices = useAdminAnalytics((s) => s.refreshDevices);
  const refreshPayments = useAdminPayments((s) => s.refresh);
  const refreshFinance = useAdminFinance((s) => s.refresh);

  const country = useAdminMarket((s) => s.country);
  const knownMarkets = useAdminMarket((s) => s.known);

  const [, forceTick] = useState(0);
  // Lifted to the nav store (not local state) so other tabs can deep-link
  // straight to a specific Analysis section, e.g. Marketing → Referrals'
  // "see the funnel" cross-link.
  const section = useAdminTab((s) => s.analysisTab);

  useEffect(() => {
    if (section !== "users") return;
    // ⌘K "Find users matching …" arrives with ?search=; apply it before the first fetch.
    const fromUrl = new URLSearchParams(window.location.search).get("search")?.trim();
    if (fromUrl) useAdminAnalytics.setState({ search: fromUrl });
    void init();
  }, [init, section]);

  // Auto-refresh: poll on the configured interval, but pause while the tab is
  // hidden so a backgrounded dashboard doesn't keep re-scanning every user.
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    if (!autoRefreshSec || section !== "users") return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshRef.current();
    }, autoRefreshSec * 1000);
    return () => window.clearInterval(id);
  }, [autoRefreshSec, section]);

  // Re-render the "updated Xs ago" label every 30s.
  useEffect(() => {
    const id = window.setInterval(() => forceTick((n) => n + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Keep the visible section in sync with the market filter. Each section
  // remembers the market its data was fetched under, so switching markets
  // re-fetches only what's on screen and switching back to a stale section
  // refreshes it then — rather than re-scanning all four on every click.
  const loadedFor = useRef<Partial<Record<Section, string>>>({});
  useEffect(() => {
    const key = country ?? "all";
    const previous = loadedFor.current[section];
    loadedFor.current[section] = key;
    // The first time a section is shown, its own mount effect does the initial
    // fetch; this effect only handles going stale afterwards.
    if (previous === undefined || previous === key) return;
    if (section === "users") void refresh();
    if (section === "products") void refreshProducts();
    if (section === "payments") void refreshPayments();
    if (section === "finance") void refreshFinance();
    if (section === "devices") void refreshDevices();
  }, [section, country, refresh, refreshProducts, refreshPayments, refreshFinance, refreshDevices]);

  const grid = overview?.activity[metric] ?? null;

  return (
    <div className="space-y-5">
      {section !== "qrCodes" && section !== "logs" && (
        <div className="flex justify-end">
          <MarketPicker
            value={country}
            markets={knownMarkets}
            onChange={setCountry}
            disabled={loading}
          />
        </div>
      )}

      {country && section !== "qrCodes" && section !== "logs" && (
        <div className="flex items-center gap-2 rounded-xl bg-brand-50 px-3.5 py-2 text-sm text-brand-800 ring-1 ring-brand-100">
          <span>
            Showing <strong>{countryFlag(country)} {countryLabel(country)}</strong> only — every
            number below is scoped to this market.
          </span>
          <button
            type="button"
            onClick={() => setCountry(null)}
            className="ml-auto text-xs font-medium text-brand-600 hover:underline"
          >
            Clear
          </button>
        </div>
      )}

      <SectionGate permissionKey={`analysis.${section}`}>
      {section === "projects" && <ProjectsAnalysis />}
      {section === "costs" && <CostsAnalysis />}
      {section === "products" && <ProductsAnalysis />}
      {section === "payments" && <PaymentsAnalysis />}
      {section === "orders" && <OrdersAnalysis />}
      {section === "invoices" && <InvoicesTab />}
      {section === "finance" && <FinanceAnalysis />}
      {section === "referrals" && <ReferralsAnalysis />}
      {section === "affiliates" && <AffiliatesAnalysis />}
      {section === "campaigns" && <CampaignsAnalysis />}
      {section === "coupons" && <CouponsAnalysis />}
      {section === "channels" && <ChannelsAnalysis />}
      {section === "qrCodes" && <QrCodesAnalysis />}
      {section === "surveys" && <SurveysAnalysis />}
      {section === "devices" && <DevicesAnalysis />}
      {section === "logs" && <LogsAnalysis />}
      {section === "flows" && (
        <div className="space-y-8">
          <FlowsAnalysis />
          <GuideTurnsAnalysis />
        </div>
      )}

      {section === "users" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs items={TIMEFRAMES} value={timeframe} onChange={(id) => setTimeframe(id as Timeframe)} />
            <div className="flex items-center gap-3">
              <DevicePicker
                value={device}
                onChange={(d) => setDevice(d as DeviceFilter)}
                disabled={loading}
              />
              {lastUpdated && (
                <span className="text-xs text-ink-400">Updated {fmtRelative(lastUpdated)}</span>
              )}
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />}
                onClick={() => void refresh()}
                disabled={loading}
              >
                Refresh
              </Button>
            </div>
          </div>

          {timeframe === "custom" && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-ink-500">From</span>
              <input
                type="date"
                value={toDateInput(customFrom)}
                onChange={(e) => setCustomRange(new Date(e.target.value).getTime(), customTo)}
                className="h-9 rounded-lg bg-white px-3 text-sm ring-1 ring-inset ring-ink-200 focus:outline-none focus:ring-2 focus:ring-brand-400"
              />
              <span className="text-ink-500">to</span>
              <input
                type="date"
                value={toDateInput(customTo)}
                onChange={(e) =>
                  setCustomRange(customFrom, new Date(e.target.value).getTime() + 24 * 60 * 60 * 1000 - 1)
                }
                className="h-9 rounded-lg bg-white px-3 text-sm ring-1 ring-inset ring-ink-200 focus:outline-none focus:ring-2 focus:ring-brand-400"
              />
            </div>
          )}

          {device !== "all" && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-brand-50 px-3.5 py-2 text-sm text-brand-800 ring-1 ring-brand-100">
              <span>
                Showing people who <strong>arrived on {device === "mobile" ? "a phone" : device === "tablet" ? "a tablet" : "desktop"}</strong>
                {" "}— including what they did later on other devices. Accounts with no recorded
                device are excluded.
              </span>
              <button
                type="button"
                onClick={() => setDevice("all")}
                className="ml-auto text-xs font-medium text-brand-600 hover:underline"
              >
                Clear
              </button>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 rounded-xl bg-danger-50 px-4 py-3 text-sm text-danger-700 ring-1 ring-danger-100">
              <AlertTriangle className="size-4 shrink-0" />
              {error}
            </div>
          )}

          {!overview && loading && (
            <div
              className="flex flex-col items-center justify-center gap-3 py-20 text-ink-400"
              role="status"
              aria-live="polite"
            >
              <Loader2 className="size-6 animate-spin text-brand-400" />
              <p className="text-sm font-medium text-ink-500">Scanning user activity &amp; funnel…</p>
            </div>
          )}

          {overview && grid && (
            <>
              {overview.capped && (
                <div className="rounded-xl bg-accent-50 px-4 py-2.5 text-xs text-accent-700 ring-1 ring-accent-100">
                  Showing a partial scan (project exceeds the per-request user cap) — totals are a
                  lower bound.
                </div>
              )}
              {overview.eventsCapped && (
                <div className="rounded-xl bg-accent-50 px-4 py-2.5 text-xs text-accent-700 ring-1 ring-accent-100">
                  The auth event log exceeded the per-request scan cap for this window — login and
                  activity counts are a lower bound. Narrow the window for exact numbers.
                </div>
              )}

              <Kpis
                totals={overview.totals}
                previous={overview.previousTotals}
                activeUsersSource={overview.activeUsersSource}
                activeUsersComparable={overview.activeUsersComparable}
              />

              <div className="grid gap-4 lg:grid-cols-3">
                <div className="lg:col-span-2">
                  <ActivityChart overview={overview} />
                </div>
                <SourcesChart overview={overview} />
              </div>

              {funnel && <FunnelCard funnel={funnel} />}

              {/* Activity controls, shared by the heatmap and the hour chart. */}
              <div className="flex flex-wrap items-center gap-3">
                <Tabs items={METRICS} value={metric} onChange={(id) => setMetric(id as ActivityMetric)} />
                <Tabs items={TZ_MODES} value={tzMode} onChange={(id) => setTzMode(id as TimezoneMode)} />
                <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-600">
                  <input
                    type="checkbox"
                    checked={countUniqueUsers}
                    onChange={(e) => setCountUniqueUsers(e.target.checked)}
                    className="size-4 rounded border-ink-300 text-brand-500 focus:ring-brand-400"
                  />
                  Count people, not events
                </label>
              </div>

              <Heatmap
                grid={grid}
                timezone={overview.timezone}
                tzMode={overview.tzMode}
                countUniqueUsers={countUniqueUsers}
                metricLabel={METRIC_LABEL[metric]}
              />

              <div className="grid gap-4 lg:grid-cols-2">
                <HourChart
                  grid={grid}
                  tzMode={overview.tzMode}
                  timezone={overview.timezone}
                  metricLabel={METRIC_LABEL[metric]}
                />
                <MarketsCard
                  countries={overview.countries}
                  selected={country}
                  onSelect={setCountry}
                />
              </div>

              <div className="flex justify-end">
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Download className="size-4" />}
                  onClick={() =>
                    downloadCsv(
                      "markets",
                      overview.countries.map((c) => ({
                        country: c.country,
                        name: countryLabel(c.country),
                        accounts: c.totalUsers,
                        signups: c.signups,
                        logins: c.logins,
                        activeUsers: c.activeUsers,
                        timezone: c.timezone,
                      })),
                    )
                  }
                >
                  Export markets CSV
                </Button>
              </div>

              <UsersTable />
              <SettingsCard />
            </>
          )}
        </div>
      )}
      </SectionGate>
    </div>
  );
}
