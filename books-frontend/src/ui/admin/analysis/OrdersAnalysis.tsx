"use client";

/**
 * Orders → Print orders.
 *
 * Three views, one job each:
 *   - Orders:       the work. "Needs you" first, then every order, searchable;
 *                   select several to resolve them together.
 *   - Performance:  how orders flowed in a window (volume, speed, reliability, money).
 *   - System:       the printer link and the print-file pipeline, with their settings.
 *
 * Opening an order shows its problem, the one action that fixes it, and a
 * manual "Mark resolved" for problems that were sorted out somewhere else.
 */
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ChevronRight, PartyPopper } from "lucide-react";
import { countryFlag } from "../../../core/analytics/markets";
import { ATTENTION_REASON_LABEL, RESOLUTION_LABEL, type PrintOrderRecord } from "../../../core/orders/lifecycle";
import { useAdminMarket } from "../../../state/adminMarketStore";
import { useAdminOrders, type OrderFilter } from "../../../state/adminOrdersStore";
import { Button } from "../../components/Button";
import { Tabs } from "../../components/Tabs";
import { cn } from "../../lib/cn";
import { LoadingState, useAdminBusy } from "../LoadingState";
import { useUrlState } from "../useUrlState";
import { fmtMoney, fmtNumber, fmtRelative } from "./format";
import { ErrorBanner, FilterChips, NoteBanner, Panel, SearchField, Toolbar, fmtAge, tableHead, td, th, type ChipOption } from "./kit";
import { OrderDrawer } from "./orders/OrderDrawer";
import { OrdersPerformance } from "./orders/OrdersPerformance";
import { OrdersSystem, useSystemTone } from "./orders/OrdersSystem";
import { RehearsalTag, ResolveDialog, StateBadge, isRehearsal } from "./orders/shared";

type View = "orders" | "performance" | "system";
const VIEWS: readonly View[] = ["orders", "performance", "system"];

export function OrdersAnalysis() {
  const days = useAdminOrders((s) => s.days);
  const setDays = useAdminOrders((s) => s.setDays);
  const analytics = useAdminOrders((s) => s.analytics);
  const loading = useAdminOrders((s) => s.loading);
  const error = useAdminOrders((s) => s.error);
  const lastUpdated = useAdminOrders((s) => s.lastUpdated);
  const refresh = useAdminOrders((s) => s.refresh);
  const open = useAdminOrders((s) => s.open);
  const country = useAdminMarket((s) => s.country);
  const [view, setView] = useUrlState<View>("view", "orders", VIEWS);
  const systemTone = useSystemTone();
  useAdminBusy(loading);

  // Re-fetch when the market filter changes (the Analysis shell only handles the
  // sections it knows about).
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country]);

  // Deep link from an alert: ?order=<key>
  useEffect(() => {
    const key = new URLSearchParams(window.location.search).get("order");
    if (key) void open(key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const needs = analytics?.attention.count ?? 0;
  const tabs = [
    { id: "orders", label: needs > 0 ? `Orders · ${needs} need you` : "Orders" },
    { id: "performance", label: "Performance" },
    { id: "system", label: systemTone === "bad" ? "System · problem" : "System" },
  ];

  return (
    <div className="space-y-5">
      <Toolbar
        days={view === "performance" ? days : undefined}
        onDays={setDays}
        lastUpdated={lastUpdated}
        loading={loading}
        onRefresh={() => void refresh({ force: true })}
      >
        <Tabs items={tabs} value={view} onChange={(id) => setView(id as View)} />
      </Toolbar>

      {error && <ErrorBanner>{error}</ErrorBanner>}

      {!analytics && loading && <LoadingState label="Loading orders…" className="min-h-48" />}

      {analytics && view === "orders" && (
        <>
          {systemTone === "bad" && (
            <NoteBanner
              tone="danger"
              action={
                <Button size="xs" variant="secondary" onClick={() => setView("system")}>
                  Open System
                </Button>
              }
            >
              <strong>The printer connection or print-file pipeline has a problem.</strong> Orders may not be moving — open System
              to see what.
            </NoteBanner>
          )}
          <OrdersList />
        </>
      )}
      {analytics && view === "performance" && <OrdersPerformance analytics={analytics} />}
      {view === "system" && <OrdersSystem analytics={analytics} />}

      <OrderDrawer />
    </div>
  );
}

// ---- The list ------------------------------------------------------------------------

function OrdersList() {
  const analytics = useAdminOrders((s) => s.analytics);
  const orders = useAdminOrders((s) => s.orders);
  const total = useAdminOrders((s) => s.total);
  const filter = useAdminOrders((s) => s.filter);
  const setFilter = useAdminOrders((s) => s.setFilter);
  const query = useAdminOrders((s) => s.query);
  const setQuery = useAdminOrders((s) => s.setQuery);
  const refreshList = useAdminOrders((s) => s.refreshList);
  const open = useAdminOrders((s) => s.open);
  const resolveMany = useAdminOrders((s) => s.resolveMany);
  const busy = useAdminOrders((s) => s.busyAction === "resolve-many");
  const actionError = useAdminOrders((s) => s.actionError);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [resolving, setResolving] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  // A selection only makes sense for the rows on screen.
  useEffect(() => setSelected(new Set()), [filter, orders]);

  const needs = analytics?.attention.count ?? 0;
  const chips: ChipOption<OrderFilter>[] = [
    { id: "needs", label: "Needs you", count: needs, urgent: true },
    { id: "active", label: "In progress" },
    { id: "shipped", label: "Shipped" },
    { id: "problem", label: "Failed & rejected" },
    { id: "closed", label: "Canceled & refunded" },
    { id: "resolved", label: "Resolved by hand" },
    { id: "all", label: "All" },
  ];

  const selectable = orders.filter((o) => !o.resolution);
  const allOn = selectable.length > 0 && selectable.every((o) => selected.has(o.key));
  const toggle = (key: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const picked = orders.filter((o) => selected.has(o.key));
  const allRehearsals = picked.length > 0 && picked.every(isRehearsal);
  const rehearsalsNeeding = filter === "needs" ? orders.filter((o) => isRehearsal(o) && !o.resolution) : [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterChips label="Show" options={chips} value={filter} onChange={setFilter} />
        <SearchField
          className="w-full sm:w-72"
          value={query}
          onChange={setQuery}
          onSubmit={() => void refreshList()}
          placeholder="Search email, name, order or job id"
        />
      </div>

      {done && (
        <div className="flex items-center gap-2 rounded-xl bg-success-50 px-4 py-2.5 text-sm text-success-700 ring-1 ring-success-100" role="status">
          <CheckCircle2 className="size-4" /> {done}
        </div>
      )}

      {/* The common clean-up: sandbox and test orders nobody is waiting for. */}
      {rehearsalsNeeding.length > 1 && selected.size === 0 && (
        <NoteBanner>
          {rehearsalsNeeding.length} of these are sandbox or test orders.{" "}
          <button
            type="button"
            className="font-semibold underline underline-offset-2"
            onClick={() => {
              setSelected(new Set(rehearsalsNeeding.map((o) => o.key)));
              setResolving(true);
            }}
          >
            Resolve them all as test orders
          </button>
        </NoteBanner>
      )}

      {selected.size > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-3 rounded-2xl bg-ink-900 px-4 py-2.5 text-sm text-white shadow-lg">
          <span className="font-medium">{selected.size} selected</span>
          <Button size="xs" variant="inverse" onClick={() => setResolving(true)}>
            Mark resolved…
          </Button>
          <button type="button" className="ml-auto text-sm text-white/80 underline-offset-2 hover:underline" onClick={() => setSelected(new Set())}>
            Clear selection
          </button>
        </div>
      )}

      <Panel>
        {orders.length === 0 ? (
          <EmptyList filter={filter} hasQuery={Boolean(query.trim())} openCount={analytics?.open ?? 0} onShowAll={() => setFilter("all")} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={tableHead}>
                  <th className="w-10 py-2.5 pl-4">
                    <input
                      type="checkbox"
                      aria-label="Select all"
                      checked={allOn}
                      disabled={selectable.length === 0}
                      onChange={() => setSelected(allOn ? new Set() : new Set(selectable.map((o) => o.key)))}
                      className="size-4 rounded accent-brand-500"
                    />
                  </th>
                  <th className={th}>Customer</th>
                  <th className={th}>Status</th>
                  <th className={th}>Paid</th>
                  <th className={`${th} text-right`}>Amount</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <OrderRow key={o.key} order={o} selected={selected.has(o.key)} onToggle={() => toggle(o.key)} onOpen={() => void open(o.key)} />
                ))}
              </tbody>
            </table>
            {total > orders.length && (
              <p className="border-t border-ink-100 px-4 py-2.5 text-xs text-ink-500">
                Showing the first {fmtNumber(orders.length)} of {fmtNumber(total)} — search to narrow it down.
              </p>
            )}
          </div>
        )}
      </Panel>

      <ResolveDialog
        open={resolving}
        onClose={() => setResolving(false)}
        count={selected.size}
        defaultKind={allRehearsals ? "not_real" : "fixed_elsewhere"}
        busy={busy}
        error={resolving ? actionError : null}
        onConfirm={async (kind, note) => {
          const n = await resolveMany([...selected], kind, note);
          if (n === null) return;
          setResolving(false);
          setSelected(new Set());
          setDone(`${n} ${n === 1 ? "order" : "orders"} marked resolved — ${RESOLUTION_LABEL[kind].toLowerCase()}.`);
          setTimeout(() => setDone(null), 6000);
        }}
      />
    </div>
  );
}

function OrderRow({
  order: o,
  selected,
  onToggle,
  onOpen,
}: {
  order: PrintOrderRecord;
  selected: boolean;
  onToggle: () => void;
  onOpen: () => void;
}) {
  return (
    <tr
      onClick={onOpen}
      className={cn("cursor-pointer border-b border-ink-50 last:border-0 hover:bg-ink-50", selected && "bg-brand-50/60")}
    >
      <td className="py-3 pl-4" onClick={(e) => e.stopPropagation()}>
        <input
          type="checkbox"
          aria-label={`Select order of ${o.recipientEmail ?? o.key}`}
          checked={selected}
          disabled={Boolean(o.resolution)}
          onChange={onToggle}
          className="size-4 rounded accent-brand-500"
        />
      </td>
      <td className={cn(td, "max-w-72")}>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          className="block max-w-full truncate text-left font-medium text-ink-800 hover:underline focus-visible:outline-2 focus-visible:outline-brand-400"
        >
          {o.recipientName ?? o.recipientEmail ?? o.uid ?? o.key}
        </button>
        <span className="block truncate text-xs text-ink-500">
          {o.recipientName && o.recipientEmail ? o.recipientEmail : ""}
          {o.destinationCountry ? `${o.recipientName && o.recipientEmail ? " · " : ""}${countryFlag(o.destinationCountry)} ${o.destinationCountry}` : ""}
        </span>
      </td>
      <td className={td}>
        <div className="flex flex-wrap items-center gap-1.5">
          <StateBadge state={o.state} />
          <RehearsalTag order={o} />
        </div>
        {o.attention ? (
          <p className="mt-1 text-xs font-medium text-danger-600">
            {ATTENTION_REASON_LABEL[o.attention.reason]} · {fmtAge(Date.now() - o.attention.since)}
          </p>
        ) : o.resolution ? (
          <p className="mt-1 text-xs text-success-700">Resolved · {RESOLUTION_LABEL[o.resolution.kind].toLowerCase()}</p>
        ) : null}
      </td>
      <td className={cn(td, "whitespace-nowrap text-ink-500")}>{fmtRelative(o.paidAt ?? o.createdAt)}</td>
      <td className={cn(td, "whitespace-nowrap text-right tabular-nums text-ink-800")}>{fmtMoney(o.amountPaid, o.currency)}</td>
      <td className="pr-3 text-ink-300">
        <ChevronRight aria-hidden className="size-4" />
      </td>
    </tr>
  );
}

function EmptyList({
  filter,
  hasQuery,
  openCount,
  onShowAll,
}: {
  filter: OrderFilter;
  hasQuery: boolean;
  openCount: number;
  onShowAll: () => void;
}) {
  const copy = useMemo(() => {
    if (hasQuery) return { title: "No orders match your search.", body: "Try an email, a name, an order id or a printer job id." };
    if (filter === "needs")
      return {
        title: "Nothing needs you.",
        body: `Every open order is moving${openCount ? ` — ${fmtNumber(openCount)} in progress right now` : ""}.`,
      };
    if (filter === "resolved") return { title: "No orders were resolved by hand.", body: "" };
    return { title: "No orders here.", body: "" };
  }, [filter, hasQuery, openCount]);
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
      {filter === "needs" && !hasQuery && <PartyPopper aria-hidden className="size-8 text-success-500" />}
      <p className="text-sm font-semibold text-ink-800">{copy.title}</p>
      {copy.body && <p className="max-w-sm text-sm text-ink-500">{copy.body}</p>}
      {filter !== "all" && (
        <Button size="sm" variant="secondary" className="mt-2" onClick={onShowAll}>
          Show all orders
        </Button>
      )}
    </div>
  );
}
