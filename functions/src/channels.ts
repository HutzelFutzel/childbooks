/**
 * Channels report: `GET /admin/analytics/channels`.
 *
 * Loads the facts (accounts and how they arrived, first books, money, link
 * clicks and QR scans) and hands them to the pure `computeChannelReport` in
 * `core/analytics/channels.ts`, which owns every rule about what counts where.
 *
 * Read cost: one pass over Auth accounts and the `users` collection (both
 * shared with the other analysis reports through their caches), the finance
 * events in the period plus the longest window, first-book project mirrors in
 * the same span, and one document per tracked link / QR code.
 */
import type { Express, Request, Response } from "express";
import { getFirestore } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
import { getAdminSettings } from "./adminSettings";
import { fetchRevenueByUid, parseCountry, parseRange, scanUsers } from "./analytics";
import { clickStats, customChannels, listLinks } from "./trackedLinks";
import { arrivalCounterDays, qrScanStats } from "./acquisition";
import { dayKey, readClickDays, readQrScanDays } from "./linkClicks";
import { listAdSpend } from "./adSpend";
import type { ClickDay } from "../../books-frontend/src/core/analytics/clickContext";
import { getQrCodesConfig } from "./appConfig";
import { PROJECTS_COLLECTION } from "./projects";
import {
  CHANNEL_WINDOWS,
  computeChannelReport,
  type AttributionModel,
  type ChannelAccountFacts,
  type ChannelArrival,
  type ChannelAudience,
  type ChannelGroupBy,
  type ChannelMoneyEvent,
  type ChannelReport,
  type ChannelWindow,
} from "../../books-frontend/src/core/analytics/channels";
import { normalizeAcquisitionProfile, type ArrivalRecord } from "../../books-frontend/src/core/profile/acquisition";
import type { LinkChannelId } from "../../books-frontend/src/core/config/trackedLinks";
import { normalizeCountry, UNKNOWN_COUNTRY } from "../../books-frontend/src/core/analytics/markets";

const DAY_MS = 86_400_000;
/** Bounds on the two potentially big reads; hitting one flags the report. */
const MAX_FINANCE_EVENTS = 100_000;
const MAX_FIRST_BOOKS = 50_000;
/** The longest period the report accepts. */
const MAX_PERIOD_MS = 400 * DAY_MS;

function db() {
  ensureAdmin();
  return getFirestore();
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function toArrival(r: ArrivalRecord | null): ChannelArrival | null {
  if (!r) return null;
  return { token: r.token, kind: r.kind, id: r.id, source: r.source, campaign: r.campaign, at: r.at };
}

interface UserFacts {
  first: ChannelArrival | null;
  latest: ChannelArrival | null;
  country: string | null;
  signedUpAt: number | null;
}

async function loadUserFacts(): Promise<Map<string, UserFacts>> {
  const out = new Map<string, UserFacts>();
  const snap = await db().collection("users").select("acquisition", "country", "signedUpAt").get();
  for (const doc of snap.docs) {
    const acq = normalizeAcquisitionProfile(doc.get("acquisition"));
    out.set(doc.id, {
      first: toArrival(acq.first),
      latest: toArrival(acq.latest),
      country: normalizeCountry(doc.get("country")),
      signedUpAt: num(doc.get("signedUpAt")),
    });
  }
  return out;
}

async function loadMoney(from: number, to: number): Promise<{ byUid: Map<string, ChannelMoneyEvent[]>; capped: boolean }> {
  const byUid = new Map<string, ChannelMoneyEvent[]>();
  const snap = await db()
    .collection("financeEvents")
    .where("at", ">=", from)
    .where("at", "<=", to)
    .select("uid", "kind", "amountUsd", "at")
    .limit(MAX_FINANCE_EVENTS)
    .get();
  for (const doc of snap.docs) {
    const uid = doc.get("uid");
    const at = num(doc.get("at"));
    const amountUsd = num(doc.get("amountUsd"));
    if (typeof uid !== "string" || !uid || at === null || !amountUsd) continue;
    const list = byUid.get(uid) ?? [];
    list.push({ at, amountUsd, kind: String(doc.get("kind") ?? "") });
    byUid.set(uid, list);
  }
  return { byUid, capped: snap.size >= MAX_FINANCE_EVENTS };
}

async function loadFirstBooks(from: number, to: number): Promise<{ byUid: Map<string, number>; capped: boolean }> {
  const byUid = new Map<string, number>();
  // Equality on `seq` only (no composite index needed); the time filter is
  // applied here. First books are one per account, so this stays small.
  const snap = await db()
    .collection(PROJECTS_COLLECTION)
    .where("seq", "==", 1)
    .select("uid", "createdAt")
    .limit(MAX_FIRST_BOOKS)
    .get();
  for (const doc of snap.docs) {
    const uid = doc.get("uid");
    const at = num(doc.get("createdAt"));
    if (typeof uid !== "string" || at === null || at < from || at > to) continue;
    const prev = byUid.get(uid);
    if (prev === undefined || at < prev) byUid.set(uid, at);
  }
  return { byUid, capped: snap.size >= MAX_FIRST_BOOKS };
}

async function loadClicks(fromDay: string, toDay: string): Promise<{
  links: { slug: string; label: string; channel: LinkChannelId; campaign: string | null }[];
  linkDaily: Record<string, Record<string, number>>;
  qrDaily: Record<string, Record<string, number>>;
  qrNames: Record<string, string>;
  linkUniqueDaily: Record<string, Record<string, number>>;
  linkDays: Record<string, ClickDay[]>;
  tokenDaily: Record<string, Record<string, Record<string, number>>>;
  qrUniqueDaily: Record<string, Record<string, number>>;
  qrDays: Record<string, ClickDay[]>;
}> {
  const [links, qr] = await Promise.all([
    listLinks(),
    getQrCodesConfig().catch(() => ({ codes: [] as { id: string; name: string; tracked?: boolean }[] })),
  ]);
  const tracked = qr.codes.filter((c) => (c as { tracked?: boolean }).tracked);
  const slugs = links.map((l) => l.slug);
  const qrIds = tracked.map((c) => c.id);
  const [clicks, scans, days, counters, scanDays] = await Promise.all([
    clickStats(slugs),
    qrScanStats(qrIds),
    readClickDays(slugs, fromDay, toDay),
    arrivalCounterDays(fromDay, toDay).catch(() => new Map()),
    readQrScanDays(qrIds, fromDay, toDay),
  ]);
  return {
    links: links.map((l) => ({ slug: l.slug, label: l.label, channel: l.channel, campaign: l.campaign || null })),
    linkDaily: Object.fromEntries(Object.entries(clicks).map(([slug, s]) => [slug, s.daily])),
    qrDaily: Object.fromEntries(Object.entries(scans).map(([id, s]) => [id, s.daily])),
    qrNames: Object.fromEntries(qr.codes.map((c) => [c.id, c.name || c.id])),
    linkUniqueDaily: Object.fromEntries(Object.entries(clicks).map(([slug, s]) => [slug, s.uniqueDaily])),
    linkDays: Object.fromEntries(days),
    tokenDaily: Object.fromEntries(counters),
    qrUniqueDaily: Object.fromEntries(Object.entries(scans).map(([id, s]) => [id, s.uniqueDaily ?? {}])),
    qrDays: Object.fromEntries(scanDays),
  };
}

function pick<T extends string>(raw: unknown, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(String(raw)) ? (raw as T) : fallback;
}

export async function computeChannels(req: Request): Promise<ChannelReport> {
  const range = parseRange(req);
  const from = Math.max(range.from, range.to - MAX_PERIOD_MS);
  const to = range.to;
  const model = pick<AttributionModel>(req.query.model, ["first", "latest"], "first");
  const groupBy = pick<ChannelGroupBy>(req.query.groupBy, ["channel", "campaign", "link", "kind"], "channel");
  const audience = pick<ChannelAudience>(req.query.audience, ["new", "returning", "all"], "new");
  const windowDays = Number(req.query.window);
  const window: ChannelWindow = (CHANNEL_WINDOWS as readonly number[]).includes(windowDays)
    ? (windowDays as ChannelWindow)
    : 30;
  const country = parseCountry(req);

  // Facts happen after the arrival: read up to the end of the window of the
  // last arrival in the period (an hour earlier for the arrival grace).
  const factsFrom = from - 60 * 60_000;
  const factsTo = to + window * DAY_MS;

  const settings = await getAdminSettings();
  const [scan, userFacts, revenue, money, firstBooks, clicks, spend, channels] = await Promise.all([
    scanUsers(settings),
    loadUserFacts(),
    fetchRevenueByUid(),
    loadMoney(factsFrom, factsTo),
    loadFirstBooks(factsFrom, factsTo),
    loadClicks(dayKey(from), dayKey(to)),
    listAdSpend().catch(() => []),
    customChannels(),
  ]);

  const accounts: ChannelAccountFacts[] = [];
  for (const u of scan.users) {
    // Guests that never signed up aren't customers we acquired (yet).
    if (u.isAnonymous) continue;
    const facts = userFacts.get(u.uid);
    accounts.push({
      uid: u.uid,
      createdAt: facts?.signedUpAt ?? u.createdAt,
      country: revenue.get(u.uid)?.country ?? facts?.country ?? UNKNOWN_COUNTRY,
      first: facts?.first ?? null,
      latest: facts?.latest ?? null,
      firstBookAt: firstBooks.byUid.get(u.uid) ?? null,
      money: money.byUid.get(u.uid) ?? [],
    });
  }

  return computeChannelReport({
    query: { from, to, model, window, audience, groupBy, country },
    accounts,
    links: clicks.links,
    clicks: {
      linkDaily: clicks.linkDaily,
      qrDaily: clicks.qrDaily,
      qrNames: clicks.qrNames,
      linkUniqueDaily: clicks.linkUniqueDaily,
      linkDays: clicks.linkDays,
      tokenDaily: clicks.tokenDaily,
      qrUniqueDaily: clicks.qrUniqueDaily,
      qrDays: clicks.qrDays,
    },
    spend,
    channels,
    capped: scan.capped || money.capped || firstBooks.capped,
    excludedAccounts: scan.excludedCount,
  });
}

export function registerChannelRoutes(app: Express): void {
  app.get("/admin/analytics/channels", async (req: Request, res: Response) => {
    try {
      res.json(await computeChannels(req));
    } catch (err) {
      res.status(500).json({ error: { message: (err as Error)?.message ?? "Request failed." } });
    }
  });
}
