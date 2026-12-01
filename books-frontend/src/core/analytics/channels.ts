/**
 * **Channels report** — which marketing channels bring accounts, and what those
 * accounts are worth.
 *
 * Every number is a COHORT number: accounts are grouped by when they arrived,
 * and everything they did afterwards (made a book, bought, subscribed, revenue)
 * is counted within a fixed window after that arrival (7, 30 or 90 days). That
 * is what makes channels comparable: "revenue in December from TikTok" would
 * favour old channels over new ones, because buying lags arriving by weeks.
 *
 * Pure: the backend (`functions/src/channels.ts`) loads the facts, this module
 * turns them into the report, and `scripts/tracked-link-invariants.ts` pins the
 * rules against hand-built accounts.
 */
import { isLinkChannelId, linkChannel, type LinkChannel, type LinkChannelId } from "../config/trackedLinks";
import { normalizeArrivalId, parseArrivalToken, type ArrivalKind } from "../profile/acquisition";
import { addClickBreakdown, emptyClickBreakdown, type ClickBreakdown, type ClickDay } from "./clickContext";

export type AttributionModel = "first" | "latest";
export type ChannelGroupBy = "channel" | "campaign" | "link" | "kind";
export type ChannelAudience = "new" | "returning" | "all";
export const CHANNEL_WINDOWS = [7, 30, 90] as const;
export type ChannelWindow = (typeof CHANNEL_WINDOWS)[number];

/** Below this many accounts a row's rates are shown as "too few to tell". */
export const MIN_ACCOUNTS_FOR_RATES = 20;

const DAY_MS = 86_400_000;

/** Finance kinds that are money a customer paid us (gross). */
export const CUSTOMER_REVENUE_KINDS = ["printRevenue", "ebookRevenue", "packRevenue", "subscriptionRevenue"];

export interface ChannelArrival {
  token: string;
  kind: ArrivalKind;
  id: string;
  source: string | null;
  campaign: string | null;
  at: number;
}

export interface ChannelMoneyEvent {
  at: number;
  /** Signed USD: + revenue, − cost/refund. */
  amountUsd: number;
  kind: string;
}

/** Everything the report needs to know about one account. */
export interface ChannelAccountFacts {
  uid: string;
  createdAt: number | null;
  country: string | null;
  first: ChannelArrival | null;
  latest: ChannelArrival | null;
  firstBookAt: number | null;
  money: ChannelMoneyEvent[];
}

export interface ChannelLinkMeta {
  slug: string;
  label: string;
  channel: LinkChannelId;
  campaign: string | null;
}

export interface ChannelClickInput {
  /** slug → UTC day → clicks */
  linkDaily: Record<string, Record<string, number>>;
  /** slug → UTC day → distinct visitors (cookieless daily hash). */
  linkUniqueDaily?: Record<string, Record<string, number>>;
  /** slug → stored click days with breakdowns. */
  linkDays?: Record<string, ClickDay[]>;
  /**
   * token → UTC day → counters from `arrivalCounters` (`guestBooksFirst`,
   * `guestBooksLatest`, …): guests who started a book, by the day they did.
   */
  tokenDaily?: Record<string, Record<string, Record<string, number>>>;
  /** qrId → UTC day → scans */
  qrDaily: Record<string, Record<string, number>>;
  /** qrId → UTC day → distinct visitors. */
  qrUniqueDaily?: Record<string, Record<string, number>>;
  /** qrId → stored scan days with breakdowns. */
  qrDays?: Record<string, ClickDay[]>;
  qrNames: Record<string, string>;
}

/** Ad spend an admin entered, for one channel (and optionally one campaign). */
export interface AdSpendEntry {
  id: string;
  channel: string;
  /** Empty = the whole channel. */
  campaign: string | null;
  /** Inclusive UTC days the money was spent over. */
  fromDay: string;
  toDay: string;
  amountUsd: number;
  note?: string;
}

export interface ChannelReportQuery {
  from: number;
  to: number;
  model: AttributionModel;
  window: ChannelWindow;
  audience: ChannelAudience;
  groupBy: ChannelGroupBy;
  country: string | null;
}

export interface ChannelRow {
  key: string;
  label: string;
  /** What kind of source this row is, for the icon/badge. */
  type: "link" | "qr" | "utm" | "referral" | "affiliate" | "direct" | "mixed";
  /** Link clicks / QR scans in the period. Null where we can't count clicks (UTM, direct). */
  clicks: number | null;
  /** Distinct visitors per link per day, summed (tracked links only). */
  uniqueVisitors: number | null;
  /** Guests who started a book in the period, credited by the same model. */
  guestBooks: number | null;
  /** Ad spend in the period credited to this row (prorated by day). Null when none entered. */
  spendUsd: number | null;
  accounts: number;
  /** Accounts whose full window has passed — the denominator for every rate. */
  matureAccounts: number;
  madeBook: number;
  bought: number;
  subscribed: number;
  revenueUsd: number;
  contributionUsd: number;
  /** Rates over mature accounts; null when there are none. */
  rates: {
    accountsPer100Clicks: number | null;
    madeBookPct: number | null;
    boughtPct: number | null;
    subscribedPct: number | null;
    revenuePerAccountUsd: number | null;
    contributionPerAccountUsd: number | null;
    /** Spend ÷ accounts. */
    costPerAccountUsd: number | null;
    /** Contribution ÷ spend, over accounts with a full window. 1.0 = break-even. */
    returnOnSpend: number | null;
  };
  /** Fewer than {@link MIN_ACCOUNTS_FOR_RATES} mature accounts. */
  fewData: boolean;
}

export interface ChannelSeriesPoint {
  day: string;
  /** row key → accounts that arrived that day */
  accounts: Record<string, number>;
}

export interface ChannelReport {
  query: ChannelReportQuery;
  generatedAt: number;
  rows: ChannelRow[];
  totals: ChannelRow;
  series: ChannelSeriesPoint[];
  /** Row keys in the series, busiest first (max 6, rest folded into "other"). */
  seriesKeys: { key: string; label: string }[];
  /** Accounts in the cohort whose window hasn't fully passed yet. */
  maturing: number;
  /** Any loader hit a cap; affected numbers are lower bounds. */
  capped: boolean;
  /** Accounts left out by the admin exclusion list. */
  excludedAccounts: number;
  /** Who clicks, per row key plus "total" (tracked links only). */
  clickBreakdowns: Record<string, ClickBreakdown>;
  /** Clicks in the period on days stored before breakdowns existed. */
  clicksWithoutBreakdown: number;
  /** Spend entries that couldn't be put on a row in this grouping. */
  spendUnassignedUsd: number;
}

// ---- Which row an arrival belongs to ---------------------------------------------

const TYPE_LABELS: Record<ArrivalKind, string> = {
  link: "Tracked links",
  qr: "QR codes",
  utm: "Campaign links (UTM)",
  referral: "Customer referrals",
  affiliate: "Affiliates",
  direct: "Direct / unknown",
};

const DIRECT = { key: "direct", label: "Direct / unknown", type: "direct" as const };

/** A `utm_source` that names a known channel (built-in or custom). */
function utmChannel(source: string | null, custom: LinkChannel[]): LinkChannelId | null {
  const id = normalizeArrivalId(source ?? "");
  if (!id) return null;
  return isLinkChannelId(id) || custom.some((x) => x.id === id) ? id : null;
}

/**
 * The row an arrival is counted in, for a grouping.
 *
 * By channel, a UTM link whose `utm_source` is a known channel (`tiktok`) lands
 * in the same row as tracked links on that channel: it's the same place, and
 * splitting it would make TikTok look smaller than it is.
 */
export function channelRowFor(
  arrival: ChannelArrival | null,
  groupBy: ChannelGroupBy,
  links: Map<string, ChannelLinkMeta>,
  qrNames: Record<string, string> = {},
  custom: LinkChannel[] = [],
): { key: string; label: string; type: ChannelRow["type"] } {
  if (!arrival || arrival.kind === "direct") return DIRECT;
  const kind = arrival.kind;
  const type = kind as ChannelRow["type"];
  if (groupBy === "kind") return { key: `kind:${kind}`, label: TYPE_LABELS[kind], type };

  if (kind === "link") {
    const link = links.get(arrival.id);
    if (groupBy === "link") {
      return { key: `link:${arrival.id}`, label: link?.label ?? `${arrival.id} (not in the link list)`, type };
    }
    if (groupBy === "campaign") return campaignRow(link?.campaign ?? null, type);
    const channel = link?.channel ?? "other";
    return { key: `ch:${channel}`, label: linkChannel(channel, custom).label, type };
  }

  if (kind === "utm") {
    const source = arrival.source ?? arrival.id;
    if (groupBy === "campaign") return campaignRow(arrival.campaign, type);
    if (groupBy === "link") {
      const campaign = arrival.campaign ? ` · ${arrival.campaign}` : "";
      return { key: `utm:${normalizeArrivalId(source)}:${normalizeArrivalId(arrival.campaign ?? "")}`, label: `UTM ${source}${campaign}`, type };
    }
    const channel = utmChannel(source, custom);
    if (channel) return { key: `ch:${channel}`, label: linkChannel(channel, custom).label, type };
    return { key: `utm:${normalizeArrivalId(source)}`, label: `${source} (UTM)`, type };
  }

  if (kind === "qr") {
    if (groupBy === "link") return { key: `qr:${arrival.id}`, label: `QR · ${qrNames[arrival.id] ?? arrival.id}`, type };
    if (groupBy === "campaign") return campaignRow(null, type);
    return { key: "qr", label: "QR codes", type };
  }

  // referral / affiliate
  if (groupBy === "campaign") return campaignRow(arrival.campaign, type);
  if (groupBy === "link") return { key: `${kind}:${arrival.id}`, label: `${TYPE_LABELS[kind]} · ${arrival.id}`, type };
  return { key: `kind:${kind}`, label: TYPE_LABELS[kind], type };
}

function campaignRow(campaign: string | null, type: ChannelRow["type"]) {
  const id = normalizeArrivalId(campaign ?? "");
  return id
    ? { key: `cp:${id}`, label: campaign ?? id, type }
    : { key: "cp:none", label: "No campaign", type };
}

// ---- Aggregation ----------------------------------------------------------------

interface Acc {
  key: string;
  label: string;
  types: Set<ChannelRow["type"]>;
  clicks: number | null;
  uniqueVisitors: number | null;
  guestBooks: number | null;
  spendUsd: number | null;
  accounts: number;
  matureAccounts: number;
  madeBook: number;
  bought: number;
  subscribed: number;
  revenueUsd: number;
  contributionUsd: number;
}

function emptyAcc(key: string, label: string): Acc {
  return {
    key,
    label,
    types: new Set(),
    clicks: null,
    uniqueVisitors: null,
    guestBooks: null,
    spendUsd: null,
    accounts: 0,
    matureAccounts: 0,
    madeBook: 0,
    bought: 0,
    subscribed: 0,
    revenueUsd: 0,
    contributionUsd: 0,
  };
}

function pct(n: number, d: number): number | null {
  return d > 0 ? Math.round((n / d) * 1000) / 10 : null;
}

function money(n: number, d: number): number | null {
  return d > 0 ? Math.round((n / d) * 100) / 100 : null;
}

function finish(a: Acc): ChannelRow {
  const types = Array.from(a.types);
  return {
    key: a.key,
    label: a.label,
    type: types.length === 1 ? types[0] : "mixed",
    clicks: a.clicks,
    uniqueVisitors: a.uniqueVisitors,
    guestBooks: a.guestBooks,
    spendUsd: a.spendUsd === null ? null : Math.round(a.spendUsd * 100) / 100,
    accounts: a.accounts,
    matureAccounts: a.matureAccounts,
    madeBook: a.madeBook,
    bought: a.bought,
    subscribed: a.subscribed,
    revenueUsd: Math.round(a.revenueUsd * 100) / 100,
    contributionUsd: Math.round(a.contributionUsd * 100) / 100,
    rates: {
      accountsPer100Clicks: a.clicks ? Math.round((a.accounts / a.clicks) * 1000) / 10 : null,
      madeBookPct: pct(a.madeBook, a.matureAccounts),
      boughtPct: pct(a.bought, a.matureAccounts),
      subscribedPct: pct(a.subscribed, a.matureAccounts),
      revenuePerAccountUsd: money(a.revenueUsd, a.matureAccounts),
      contributionPerAccountUsd: money(a.contributionUsd, a.matureAccounts),
      costPerAccountUsd: a.spendUsd !== null && a.accounts > 0 ? Math.round((a.spendUsd / a.accounts) * 100) / 100 : null,
      returnOnSpend:
        a.spendUsd !== null && a.spendUsd > 0 && a.matureAccounts > 0
          ? Math.round((a.contributionUsd / (a.spendUsd * (a.matureAccounts / Math.max(a.accounts, 1)))) * 100) / 100
          : null,
    },
    fewData: a.matureAccounts < MIN_ACCOUNTS_FOR_RATES,
  };
}

/**
 * The totals row. Clicks only exist for links and QR codes, so accounts per
 * click count only the accounts of rows that have clicks; dividing every
 * account (direct ones too) by link clicks would flatter the links.
 */
function totalsRow(total: ChannelRow, rows: ChannelRow[]): ChannelRow {
  const clicked = rows.filter((r) => r.clicks !== null).reduce((n, r) => n + r.accounts, 0);
  return {
    ...total,
    type: "mixed",
    rates: {
      ...total.rates,
      accountsPer100Clicks: total.clicks ? Math.round((clicked / total.clicks) * 1000) / 10 : null,
    },
  };
}

function dayKey(at: number): string {
  return new Date(at).toISOString().slice(0, 10);
}

/**
 * Was this arrival how a NEW account found us, or an existing customer coming
 * back? New when it happened before signup or within a day after it (the
 * arrival is often recorded right after the account is created).
 */
export function isNewAccountArrival(arrivalAt: number, createdAt: number | null): boolean {
  return createdAt === null || arrivalAt <= createdAt + DAY_MS;
}

export function computeChannelReport(input: {
  query: ChannelReportQuery;
  accounts: ChannelAccountFacts[];
  links: ChannelLinkMeta[];
  clicks: ChannelClickInput;
  spend?: AdSpendEntry[];
  /** Admin-added channels, for names and for matching `utm_source`. */
  channels?: LinkChannel[];
  now?: number;
  capped?: boolean;
  excludedAccounts?: number;
}): ChannelReport {
  const { query } = input;
  const now = input.now ?? Date.now();
  const windowMs = query.window * DAY_MS;
  const links = new Map(input.links.map((l) => [l.slug, l]));
  const custom = input.channels ?? [];
  const revenueKinds = new Set(CUSTOMER_REVENUE_KINDS);
  const rows = new Map<string, Acc>();
  const total = emptyAcc("total", "All channels");
  const byDay = new Map<string, Map<string, number>>();
  let maturing = 0;

  const rowAcc = (r: { key: string; label: string; type: ChannelRow["type"] }) => {
    const acc = rows.get(r.key) ?? emptyAcc(r.key, r.label);
    acc.types.add(r.type);
    rows.set(r.key, acc);
    return acc;
  };

  for (const account of input.accounts) {
    const arrival = query.model === "first" ? account.first : account.latest;
    // No recorded arrival: the account "arrived" when it signed up, directly.
    const arrivalAt = arrival?.at ?? account.createdAt;
    if (arrivalAt === null || arrivalAt < query.from || arrivalAt > query.to) continue;
    if (query.country && account.country !== query.country) continue;
    const isNew = isNewAccountArrival(arrivalAt, account.createdAt);
    if (query.audience === "new" && !isNew) continue;
    if (query.audience === "returning" && isNew) continue;

    const row = rowAcc(channelRowFor(arrival, query.groupBy, links, input.clicks.qrNames, custom));
    const windowEnd = arrivalAt + windowMs;
    const mature = windowEnd <= now;
    // Small grace before the arrival: the arrival can be recorded a moment
    // after the first action it led to.
    const inWindow = (at: number) => at >= arrivalAt - 60 * 60_000 && at <= windowEnd;

    let revenue = 0;
    let contribution = 0;
    let bought = false;
    let subscribed = false;
    for (const m of account.money) {
      if (!inWindow(m.at)) continue;
      contribution += m.amountUsd;
      if (revenueKinds.has(m.kind) || m.kind === "refund") revenue += m.amountUsd;
      if (revenueKinds.has(m.kind) && m.amountUsd > 0) bought = true;
      if (m.kind === "subscriptionRevenue" && m.amountUsd > 0) subscribed = true;
    }
    const madeBook = account.firstBookAt !== null && inWindow(account.firstBookAt);

    for (const acc of [row, total]) {
      acc.accounts += 1;
      if (!mature) continue;
      acc.matureAccounts += 1;
      if (madeBook) acc.madeBook += 1;
      if (bought) acc.bought += 1;
      if (subscribed) acc.subscribed += 1;
      acc.revenueUsd += revenue;
      acc.contributionUsd += contribution;
    }
    if (!mature) maturing += 1;

    const day = dayKey(arrivalAt);
    const perDay = byDay.get(day) ?? new Map<string, number>();
    perDay.set(row.key, (perDay.get(row.key) ?? 0) + 1);
    byDay.set(day, perDay);
  }

  // Clicks and scans in the period, onto the same rows.
  const fromDay = dayKey(query.from);
  const toDay = dayKey(query.to);
  const sumDays = (daily: Record<string, number> | undefined) =>
    Object.entries(daily ?? {}).reduce((s, [d, n]) => (d >= fromDay && d <= toDay ? s + n : s), 0);
  const addClicks = (r: { key: string; label: string; type: ChannelRow["type"] }, n: number) => {
    if (n <= 0 && !rows.has(r.key)) return;
    const acc = rowAcc(r);
    acc.clicks = (acc.clicks ?? 0) + n;
    total.clicks = (total.clicks ?? 0) + n;
  };
  const breakdowns: Record<string, ClickBreakdown> = { total: emptyClickBreakdown() };
  let clicksWithoutBreakdown = 0;
  const addTo = (acc: Acc, field: "uniqueVisitors" | "guestBooks", n: number) => {
    acc[field] = (acc[field] ?? 0) + n;
    total[field] = (total[field] ?? 0) + n;
  };
  // Clicks, unique visitors and breakdowns for one link or QR code.
  const addTraffic = (
    arrival: ChannelArrival,
    daily: Record<string, number>,
    uniqueDaily: Record<string, number> | undefined,
    stored: ClickDay[] | undefined,
  ) => {
    const r = channelRowFor(arrival, query.groupBy, links, input.clicks.qrNames, custom);
    const clicks = sumDays(daily);
    addClicks(r, clicks);
    const unique = sumDays(uniqueDaily);
    if (rows.has(r.key)) addTo(rows.get(r.key)!, "uniqueVisitors", unique);
    // Breakdowns: stored per day; days from before they existed are noted.
    const days = (stored ?? []).filter((d) => d.day >= fromDay && d.day <= toDay);
    const covered = days.reduce((n, d) => n + d.clicks, 0);
    clicksWithoutBreakdown += Math.max(0, clicks - covered);
    if (days.length > 0) {
      const into = (breakdowns[r.key] ??= emptyClickBreakdown());
      for (const d of days) {
        addClickBreakdown(into, d.dims);
        addClickBreakdown(breakdowns.total, d.dims);
      }
    }
  };
  for (const [slug, daily] of Object.entries(input.clicks.linkDaily)) {
    const meta = links.get(slug);
    if (!meta) continue;
    addTraffic(
      { token: `link:${slug}`, kind: "link", id: slug, source: meta.channel, campaign: meta.campaign, at: 0 },
      daily,
      input.clicks.linkUniqueDaily?.[slug],
      input.clicks.linkDays?.[slug],
    );
  }
  for (const [qrId, daily] of Object.entries(input.clicks.qrDaily)) {
    addTraffic(
      { token: `qr:${qrId}`, kind: "qr", id: qrId, source: null, campaign: null, at: 0 },
      daily,
      input.clicks.qrUniqueDaily?.[qrId],
      input.clicks.qrDays?.[qrId],
    );
  }

  // Guests who started a book, credited by the same model as accounts.
  const guestField = query.model === "first" ? "guestBooksFirst" : "guestBooksLatest";
  for (const [token, days] of Object.entries(input.clicks.tokenDaily ?? {})) {
    let n = 0;
    for (const [day, v] of Object.entries(days)) if (day >= fromDay && day <= toDay) n += v[guestField] ?? 0;
    if (n <= 0) continue;
    const { kind, id } = parseArrivalToken(token);
    if (kind === "direct" || !id) continue;
    const link = kind === "link" ? links.get(id) : undefined;
    const arrival: ChannelArrival = {
      token,
      kind,
      id,
      source: kind === "utm" ? id : (link?.channel ?? null),
      campaign: link?.campaign ?? null,
      at: 0,
    };
    addTo(rowAcc(channelRowFor(arrival, query.groupBy, links, input.clicks.qrNames, custom)), "guestBooks", n);
  }

  // Ad spend, prorated to the days of the period it overlaps.
  let spendUnassignedUsd = 0;
  for (const entry of input.spend ?? []) {
    const share = overlapShare(entry, fromDay, toDay);
    if (share <= 0) continue;
    const amount = entry.amountUsd * share;
    total.spendUsd = (total.spendUsd ?? 0) + amount;
    const r = spendRowFor(entry, query.groupBy, custom);
    if (!r) {
      spendUnassignedUsd += amount;
      continue;
    }
    // An existing row keeps its own type; spend alone doesn't make it a link row.
    const acc = rows.get(r.key) ?? rowAcc(r);
    acc.spendUsd = (acc.spendUsd ?? 0) + amount;
  }

  const finished = Array.from(rows.values())
    .map(finish)
    .sort((a, b) => b.accounts - a.accounts || (b.clicks ?? 0) - (a.clicks ?? 0) || a.label.localeCompare(b.label));

  const seriesKeys = finished.filter((r) => r.accounts > 0).slice(0, 6).map((r) => ({ key: r.key, label: r.label }));
  const shown = new Set(seriesKeys.map((s) => s.key));
  const days: string[] = [];
  for (let t = Date.parse(`${fromDay}T00:00:00Z`); dayKey(t) <= toDay; t += DAY_MS) days.push(dayKey(t));
  const series = days.map((day) => {
    const perDay = byDay.get(day) ?? new Map<string, number>();
    const accounts: Record<string, number> = {};
    let other = 0;
    for (const [key, n] of perDay) {
      if (shown.has(key)) accounts[key] = n;
      else other += n;
    }
    if (other > 0) accounts.other = other;
    return { day, accounts };
  });
  if (series.some((p) => p.accounts.other)) seriesKeys.push({ key: "other", label: "Other" });

  return {
    query,
    generatedAt: now,
    rows: finished,
    totals: totalsRow(finish(total), finished),
    series,
    seriesKeys,
    maturing,
    capped: input.capped ?? false,
    excludedAccounts: input.excludedAccounts ?? 0,
    clickBreakdowns: breakdowns,
    clicksWithoutBreakdown,
    spendUnassignedUsd: Math.round(spendUnassignedUsd * 100) / 100,
  };
}

/** Share (0..1) of a spend entry's days that fall inside [fromDay, toDay]. */
export function overlapShare(entry: Pick<AdSpendEntry, "fromDay" | "toDay">, fromDay: string, toDay: string): number {
  const a = Date.parse(`${entry.fromDay}T00:00:00Z`);
  const b = Date.parse(`${entry.toDay}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  const lo = Math.max(a, Date.parse(`${fromDay}T00:00:00Z`));
  const hi = Math.min(b, Date.parse(`${toDay}T00:00:00Z`));
  if (hi < lo) return 0;
  return (hi - lo + DAY_MS) / (b - a + DAY_MS);
}

/** The row a spend entry belongs to, or null when the grouping can't take it. */
function spendRowFor(entry: AdSpendEntry, groupBy: ChannelGroupBy, custom: LinkChannel[]): { key: string; label: string; type: ChannelRow["type"] } | null {
  if (groupBy === "channel") {
    const id = normalizeArrivalId(entry.channel);
    return { key: `ch:${id}`, label: linkChannel(id, custom).label, type: "link" };
  }
  if (groupBy === "campaign" && entry.campaign) return campaignRow(entry.campaign, "link");
  return null;
}
