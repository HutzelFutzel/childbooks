/**
 * Tracked-link click statistics, cookieless.
 *
 * Data model:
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
import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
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
 * Count one human click: totals, the day's breakdown, and whether this visitor
 * is new for the link today. Telemetry: never allowed to fail a redirect.
 */
export async function countLinkClick(slug: string, input: ClickInput, at = Date.now()): Promise<void> {
  try {
    const day = dayKey(at);
    const dims = clickDimensions({ ...input, siteHost: await siteHost() }, at);
    let unique = false;
    if (input.ip) {
      const hash = visitorHash(await dailySalt(day), slug, input.ip, input.userAgent ?? "");
      try {
        await db()
          .doc(`${SEEN}/${day}_${slug}_${hash}`)
          .create({ expireAt: Timestamp.fromMillis(at + 2 * DAY_MS) });
        unique = true;
      } catch {
        // Already exists: a repeat click today.
      }
    }
    const inc = FieldValue.increment(1);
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
    batch.set(
      db().doc(`${CLICKS}/${slug}/days/${day}`),
      {
        day,
        clicks: inc,
        ...(unique ? { unique: inc } : {}),
        dims: Object.fromEntries(CLICK_DIMENSIONS.map((d) => [d, { [dims[d]]: inc }])),
      },
      { merge: true },
    );
    await batch.commit();
  } catch (err) {
    console.warn("[linkClicks] could not count", slug, err);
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

/** Stored days for several links between two UTC days (inclusive). */
export async function readClickDays(slugs: string[], fromDay: string, toDay: string): Promise<Map<string, ClickDay[]>> {
  const out = new Map<string, ClickDay[]>();
  await Promise.all(
    slugs.map(async (slug) => {
      try {
        const snap = await db()
          .collection(`${CLICKS}/${slug}/days`)
          .where("day", ">=", fromDay)
          .where("day", "<=", toDay)
          .get();
        const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
        out.set(
          slug,
          snap.docs.map((d) => ({
            day: String(d.get("day")),
            clicks: n(d.get("clicks")),
            unique: n(d.get("unique")),
            dims: normalizeClickBreakdown(d.get("dims")),
          })),
        );
      } catch {
        out.set(slug, []);
      }
    }),
  );
  return out;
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
