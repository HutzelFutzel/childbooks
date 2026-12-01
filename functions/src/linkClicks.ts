/**
 * Tracked-link click and tracked-QR scan statistics, cookieless.
 *
 * Data model (QR scans use the same shape under `qrScans/{id}`, with `scans`
 * and `lastScanAt` for the totals, and `qr~{id}` in the seen key):
 *   - `trackedLinkClicks/{slug}`            totals: `clicks`, `daily.{day}`,
 *                                            `uniqueDaily.{day}`, `lastClickAt`.
 *   - `trackedLinkClicks/{slug}/days/{day}` one UTC day: `clicks`, `unique` and
 *                                            `dims` (counts per country, device,
 *                                            system, browser, in-app browser,
 *                                            referrer family, local hour, language).
 *   - `linkVisitorSeen/{day}_{slug}_{hash}` "this visitor already clicked this link
 *                                            today", for unique counts. Expires via
 *                                            the Firestore TTL on `expireAt`.
 *
 * Privacy posture (same as the blog statistics, a bit stricter):
 *   - Nothing is stored on, or read from, the visitor's device.
 *   - The IP is used only in memory, for the CDN country and the daily hash, and
 *     never written.
 *   - The hash is keyed with a RANDOM salt that is replaced every UTC day and
 *     then gone, so yesterday's hashes can't be recomputed from an IP even by us.
 *   - Only counts per dimension are kept; no row ever combines several
 *     attributes of one click.
 */
import { createHash, randomBytes } from "node:crypto";
import type { Request } from "express";
import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
import { regionFromLocale } from "./geo";
import { getCouponsConfig, getSeoConfig } from "./appConfig";
import {
  CLICK_DIMENSIONS,
  addClickBreakdown,
  clickDimensions,
  emptyClickBreakdown,
  normalizeClickBreakdown,
  type ClickBreakdown,
  type ClickDay,
  type ClickRequestContext,
  type TrackedLinkClickDetail,
} from "../../books-frontend/src/core/analytics/clickContext";
import { matchesArrival } from "../../books-frontend/src/core/profile/acquisition";

const CLICKS = "trackedLinkClicks";
const SCANS = "qrScans";
const SEEN = "linkVisitorSeen";
const SALT_DOC = "systemFlags/linkVisitorSalt";
const DAY_MS = 86_400_000;

function db() {
  ensureAdmin();
  return getFirestore();
}

export function dayKey(at = Date.now()): string {
  return new Date(at).toISOString().slice(0, 10);
}

// ---- Daily salt -------------------------------------------------------------------

let saltCache: { day: string; salt: string } | null = null;

/**
 * Today's salt, shared by every instance through one document. The first click
 * of a new UTC day replaces it; the old one is overwritten and so is gone.
 */
async function dailySalt(day: string): Promise<string> {
  if (saltCache?.day === day) return saltCache.salt;
  const ref = db().doc(SALT_DOC);
  const salt = await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists && snap.get("day") === day && typeof snap.get("salt") === "string") {
      return snap.get("salt") as string;
    }
    const fresh = randomBytes(32).toString("base64url");
    tx.set(ref, { day, salt: fresh });
    return fresh;
  });
  saltCache = { day, salt };
  return salt;
}

export function visitorHash(salt: string, slug: string, ip: string, ua: string): string {
  return createHash("sha256").update(`${salt}|${slug}|${ip}|${ua}`).digest("base64url").slice(0, 22);
}

// ---- Counting ---------------------------------------------------------------------

let siteHostCache: { at: number; host: string | null } | null = null;

async function siteHost(): Promise<string | null> {
  if (siteHostCache && Date.now() - siteHostCache.at < 10 * 60_000) return siteHostCache.host;
  let host: string | null = null;
  try {
    const url = (await getSeoConfig()).siteUrl;
    host = url ? new URL(url).hostname : null;
  } catch {
    host = null;
  }
  siteHostCache = { at: Date.now(), host };
  return host;
}

export interface ClickInput extends ClickRequestContext {
  /** Used in memory for the daily hash only. Never stored. */
  ip: string | null;
}

/**
 * What the site's `/go` and `/q` routes forward about the visitor (see
 * `app/go/[slug]/route.ts`). With `trust proxy` on, `req.ip` is the visitor's
 * address from the forwarded chain; it only ever feeds the in-memory daily hash.
 */
export function clickInputFrom(req: Request): ClickInput {
  const header = (name: string) => req.get(name) ?? null;
  return {
    userAgent: header("user-agent"),
    acceptLanguage: header("accept-language"),
    referer: header("x-visitor-referer") ?? header("referer"),
    country: visitorCountry(header),
    ip: req.ip ?? null,
  };
}

/**
 * A CDN geo header when there is one (Cloudflare, Vercel; App Hosting sends
 * none), else the region of a non-English browser language (`de-AT` → AT), the
 * same fallback as `geo.ts`. English tags say nothing about location and stay
 * unknown.
 */
function visitorCountry(header: (name: string) => string | null): string | null {
  const cdn = header("x-visitor-country") ?? header("x-vercel-ip-country") ?? header("cf-ipcountry");
  const fromCdn = cdn && /^[A-Za-z]{2}$/.test(cdn.trim()) && !/^(xx|zz|t1|a1|a2)$/i.test(cdn.trim()) ? cdn.trim() : null;
  return fromCdn ?? regionFromLocale(header("accept-language") ?? "");
}

/**
 * Whether the site's hop forwarded the visitor's headers. Requests straight to
 * the function, or from a site deploy older than the forwarding, carry the
 * server's own user agent, so their details would describe our server.
 */
export function visitorForwarded(req: Request): boolean {
  return req.get("x-visitor-forwarded") === "1";
}

/**
 * The day's breakdown and whether this visitor is new for `scope` today.
 * `scope` keys both the hash and the seen document, so a link and a QR code
 * never share a visitor.
 */
async function visitDetails(scope: string, input: ClickInput, at: number) {
  const day = dayKey(at);
  const dims = clickDimensions({ ...input, siteHost: await siteHost() }, at);
  let unique = false;
  if (input.ip) {
    const hash = visitorHash(await dailySalt(day), scope, input.ip, input.userAgent ?? "");
    try {
      await db()
        .doc(`${SEEN}/${day}_${scope}_${hash}`)
        .create({ expireAt: Timestamp.fromMillis(at + 2 * DAY_MS) });
      unique = true;
    } catch {
      // Already exists: a repeat visit today.
    }
  }
  const inc = FieldValue.increment(1);
  const dayDoc = {
    day,
    clicks: inc,
    ...(unique ? { unique: inc } : {}),
    dims: Object.fromEntries(CLICK_DIMENSIONS.map((d) => [d, { [dims[d]]: inc }])),
  };
  return { day, unique, inc, dayDoc };
}

/**
 * Count one human click: totals, the day's breakdown, and whether this visitor
 * is new for the link today. Telemetry: never allowed to fail a redirect.
 */
export async function countLinkClick(slug: string, input: ClickInput, at = Date.now()): Promise<void> {
  try {
    const { day, unique, inc, dayDoc } = await visitDetails(slug, input, at);
    const batch = db().batch();
    // Nested maps, not dotted keys: `set` treats a dotted key as a literal name.
    batch.set(
      db().doc(`${CLICKS}/${slug}`),
      {
        slug,
        clicks: inc,
        daily: { [day]: inc },
        ...(unique ? { uniqueDaily: { [day]: inc } } : {}),
        lastClickAt: at,
      },
      { merge: true },
    );
    batch.set(db().doc(`${CLICKS}/${slug}/days/${day}`), dayDoc, { merge: true });
    await batch.commit();
  } catch (err) {
    console.warn("[linkClicks] could not count", slug, err);
  }
}

/** The `qrScans` document id for a code (ids travel through print; keep them safe). */
export function qrScanDocId(qrId: string): string {
  return qrId.replace(/[^A-Za-z0-9_-]/g, "_");
}

/**
 * Count one QR scan. With the visitor's headers it also records the day's
 * breakdown and unique visitors, the same way as link clicks; without them
 * (an older site deploy) only the totals, exactly as before.
 * Telemetry: never allowed to fail a redirect.
 */
export async function countQrScan(qrId: string, input: ClickInput | null, at = Date.now()): Promise<void> {
  const id = qrScanDocId(qrId);
  try {
    const details = input ? await visitDetails(`qr~${id}`, input, at) : null;
    const day = dayKey(at);
    const inc = FieldValue.increment(1);
    const batch = db().batch();
    batch.set(
      db().doc(`${SCANS}/${id}`),
      {
        qrId,
        scans: inc,
        // A nested map: `set` stores a `"daily.<day>"` key as a literal field
        // name, which is how days used to go missing (see `qrScanDailyFromDoc`).
        daily: { [day]: inc },
        ...(details?.unique ? { uniqueDaily: { [day]: inc } } : {}),
        lastScanAt: at,
      },
      { merge: true },
    );
    if (details) batch.set(db().doc(`${SCANS}/${id}/days/${day}`), details.dayDoc, { merge: true });
    await batch.commit();
  } catch (err) {
    console.warn("[linkClicks] could not count scan", qrId, err);
  }
}

// ---- Coupon offer flag ------------------------------------------------------------

/**
 * Does arriving through this token earn a coupon? Then the visitor came for
 * something we promised, and keeping the arrival on their device until they
 * sign up is part of delivering it — the site may store it without waiting
 * for the consent banner. Everything else waits for consent.
 */
export async function arrivalHasOffer(token: string): Promise<boolean> {
  try {
    const config = await getCouponsConfig();
    if (!config.enabled) return false;
    const now = Date.now();
    return config.coupons.some(
      (c) =>
        c.status === "active" &&
        c.issuance === "autoGrant" &&
        c.audience.arrivedVia.length > 0 &&
        matchesArrival([token], c.audience.arrivedVia) &&
        !(c.restrictions.endsAt > 0 && now > c.restrictions.endsAt),
    );
  } catch {
    return false;
  }
}

/** Append the offer flag (`ao=1`) to a site-relative or absolute destination. */
export function withOfferFlag(destination: string): string {
  const [base, hash = ""] = destination.split("#");
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}ao=1${hash ? `#${hash}` : ""}`;
}

// ---- Reading ----------------------------------------------------------------------

async function readDays(
  collection: string,
  ids: string[],
  docId: (id: string) => string,
  fromDay: string,
  toDay: string,
): Promise<Map<string, ClickDay[]>> {
  const out = new Map<string, ClickDay[]>();
  await Promise.all(
    ids.map(async (id) => {
      try {
        const snap = await db()
          .collection(`${collection}/${docId(id)}/days`)
          .where("day", ">=", fromDay)
          .where("day", "<=", toDay)
          .get();
        const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
        out.set(
          id,
          snap.docs.map((d) => ({
            day: String(d.get("day")),
            clicks: n(d.get("clicks")),
            unique: n(d.get("unique")),
            dims: normalizeClickBreakdown(d.get("dims")),
          })),
        );
      } catch {
        out.set(id, []);
      }
    }),
  );
  return out;
}

/** Stored days for several links between two UTC days (inclusive). */
export function readClickDays(slugs: string[], fromDay: string, toDay: string): Promise<Map<string, ClickDay[]>> {
  return readDays(CLICKS, slugs, (s) => s, fromDay, toDay);
}

/** Stored days for several QR codes between two UTC days (inclusive). */
export function readQrScanDays(qrIds: string[], fromDay: string, toDay: string): Promise<Map<string, ClickDay[]>> {
  return readDays(SCANS, qrIds, qrScanDocId, fromDay, toDay);
}

/** Sum breakdowns over links and days. */
export function sumBreakdown(days: Iterable<ClickDay[]>): { breakdown: ClickBreakdown; clicks: number; unique: number } {
  const breakdown = emptyClickBreakdown();
  let clicks = 0;
  let unique = 0;
  for (const list of days) {
    for (const d of list) {
      addClickBreakdown(breakdown, d.dims);
      clicks += d.clicks;
      unique += d.unique;
    }
  }
  return { breakdown, clicks, unique };
}

/** One link's clicks for the last `days` days, with breakdowns. */
export async function readClickDetail(slug: string, days: number): Promise<TrackedLinkClickDetail> {
  const to = dayKey();
  const from = dayKey(Date.now() - (days - 1) * DAY_MS);
  const [main, stored] = await Promise.all([
    db().doc(`${CLICKS}/${slug}`).get(),
    readClickDays([slug], from, to),
  ]);
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const daily = (main.get("daily") ?? {}) as Record<string, unknown>;
  const uniqueDaily = (main.get("uniqueDaily") ?? {}) as Record<string, unknown>;
  const list = stored.get(slug) ?? [];
  const withDims = new Set(list.map((d) => d.day));
  const series: TrackedLinkClickDetail["daily"] = [];
  let daysWithoutBreakdown = 0;
  for (let t = Date.parse(`${from}T00:00:00Z`); dayKey(t) <= to; t += DAY_MS) {
    const day = dayKey(t);
    const clicks = n(daily[day]);
    if (clicks > 0 && !withDims.has(day)) daysWithoutBreakdown += 1;
    series.push({ day, clicks, unique: n(uniqueDaily[day]) });
  }
  const sum = sumBreakdown([list]);
  return {
    slug,
    from,
    to,
    clicks: series.reduce((s, d) => s + d.clicks, 0),
    unique: series.reduce((s, d) => s + d.unique, 0),
    daily: series,
    breakdown: sum.breakdown,
    daysWithoutBreakdown,
  };
}
