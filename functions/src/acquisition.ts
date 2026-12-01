/**
 * Recording **how an account arrived**, and resolving the QR indirection that
 * makes a printed code trackable at all.
 *
 * ## Why QR codes needed a redirect
 *
 * The QR library (`appConfig/qrCodes`) encodes whatever URL the admin typed
 * straight into the image. That's fine for "put our homepage on the back cover"
 * and useless for attribution: the scan is indistinguishable from a direct
 * visit, the destination is frozen in ink the moment it's printed, and there's no
 * server hop where anything could be counted.
 *
 * So a code can now encode `{site}/q/{qrId}` instead. One hop through
 * {@link resolveQrArrival} buys three things that matter more than the extra
 * redirect: the scan is counted, the destination can be changed after the poster
 * is on a wall, and the arrival token is attached to the session that follows.
 * Codes that don't opt in are untouched and still encode their raw data — a code
 * already printed in a book must render byte-for-byte as it always has.
 *
 * ## Trust boundary
 *
 * The client PROPOSES an arrival (`POST /acquisition/arrival`); the server
 * decides what to record. Nothing here is taken on faith, because an arrival
 * token can entitle an account to a discount — a client that could write its own
 * would be a client that could grant itself any arrival-gated coupon in the
 * system.
 */
import { FieldValue } from "firebase-admin/firestore";
import { getFirestore } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
import { getAuth } from "firebase-admin/auth";
import { getQrCodesConfig, getSeoConfig } from "./appConfig";
import { getAdminSettings } from "./adminSettings";
import {
  arrivalToken,
  mergeArrival,
  normalizeAcquisitionProfile,
  normalizeArrival,
  normalizeArrivalId,
  normalizeClickIds,
  parseArrivalToken,
  type AcquisitionProfile,
  type ArrivalProposal,
  type ArrivalRecord,
} from "../../books-frontend/src/core/profile/acquisition";
import {
  findQrCode,
  qrScanDailyFromDoc,
  qrScanDestination,
  type QrScanStats,
} from "../../books-frontend/src/core/config/qrCodes";

function db() {
  ensureAdmin();
  return getFirestore();
}

/** Per-QR scan counters, so a poster's performance is visible without a join. */
const SCANS = "qrScans";

export async function readAcquisition(uid: string): Promise<AcquisitionProfile> {
  try {
    const snap = await db().doc(`users/${uid}`).get();
    return normalizeAcquisitionProfile(snap.exists ? snap.get("acquisition") : undefined);
  } catch {
    return normalizeAcquisitionProfile(undefined);
  }
}

/**
 * Fold an arrival into `users/{uid}.acquisition`.
 *
 * Transactional because `first` must be written exactly once and `tokens` is a
 * capped set — both of which a blind merge would get wrong under two concurrent
 * page loads. Returns the record when something was actually recorded, so the
 * caller knows whether to run the arrival's side effects (auto-granting a
 * coupon, most importantly) or whether this was a repeat it should ignore.
 */
export async function recordArrival(
  uid: string,
  proposal: ArrivalProposal,
): Promise<{ arrival: ArrivalRecord; isNewToken: boolean; becameFirst: boolean } | null> {
  const arrival = normalizeArrival(proposal);
  if (!arrival) return null;
  let result: { arrival: ArrivalRecord; isNewToken: boolean; becameFirst: boolean };
  try {
    result = await db().runTransaction(async (tx) => {
      const ref = db().doc(`users/${uid}`);
      const snap = await tx.get(ref);
      const current = normalizeAcquisitionProfile(snap.exists ? snap.get("acquisition") : undefined);
      const isNewToken = !current.tokens.includes(arrival.token);
      const becameFirst = current.first === null;
      tx.set(ref, { acquisition: mergeArrival(current, arrival) }, { merge: true });
      return { arrival, isNewToken, becameFirst };
    });
  } catch (err) {
    // An attribution failure must never break a page load.
    console.warn("[acquisition] could not record arrival for", uid, err);
    return null;
  }
  if (result.isNewToken) {
    await recordArrivalEvent(uid, result.arrival, result.becameFirst, normalizeClickIds(proposal.clickIds));
  }
  return result;
}

// ---- Arrival events + per-token counters -----------------------------------------

/** One doc per (account, token): when this account first arrived this way. */
const ARRIVAL_EVENTS = "arrivalEvents";
/** Running totals per token, so lists don't have to scan every user. */
const ARRIVAL_COUNTERS = "arrivalCounters";

/** Firestore-safe doc id for a token (tokens are already `[a-z0-9_:-]`). */
export function arrivalCounterId(token: string): string {
  return token.replace(/[^A-Za-z0-9_:-]/g, "_");
}

async function isExcludedAccount(uid: string): Promise<boolean> {
  try {
    const [settings, user] = await Promise.all([getAdminSettings(), getAuth().getUser(uid)]);
    const email = user.email?.toLowerCase();
    if (!email) return false;
    if (settings.excludedEmails.includes(email)) return true;
    return settings.excludedDomains.includes(email.slice(email.lastIndexOf("@") + 1));
  } catch {
    return false;
  }
}

/**
 * Record that an account arrived via a token for the first time.
 *
 * The event is what the Channels report reads (when, which token, first touch
 * or not); the counters are what the tracked-links list reads. Both are written
 * once per (account, token): the event id is deterministic and `create()` fails
 * on a repeat, and the counters are only bumped when the create succeeded, so a
 * replay every session can't inflate them.
 *
 * Accounts on the admin exclusion list get the event (the report applies the
 * CURRENT list when it reads) but not the counters, which can't be undone later.
 * Telemetry: never throws.
 */
async function recordArrivalEvent(
  uid: string,
  arrival: ArrivalRecord,
  isFirst: boolean,
  clickIds: Record<string, string> | null,
): Promise<void> {
  try {
    const event: Record<string, unknown> = {
      uid,
      token: arrival.token,
      kind: arrival.kind,
      id: arrival.id,
      source: arrival.source,
      medium: arrival.medium,
      campaign: arrival.campaign,
      landingPath: arrival.landingPath,
      referrerHost: arrival.referrerHost,
      at: arrival.at,
      recordedAt: Date.now(),
      isFirst,
    };
    if (clickIds) event.clickIds = clickIds;
    try {
      await db().doc(`${ARRIVAL_EVENTS}/${uid}__${arrivalCounterId(arrival.token)}`).create(event);
    } catch (err) {
      const code = (err as { code?: number | string }).code;
      if (code === 6 || code === "already-exists" || /already exists/i.test(String(err))) return;
      throw err;
    }
    if (await isExcludedAccount(uid)) return;
    const day = new Date(arrival.at).toISOString().slice(0, 10);
    await db()
      .doc(`${ARRIVAL_COUNTERS}/${arrivalCounterId(arrival.token)}`)
      .set(
        {
          token: arrival.token,
          kind: arrival.kind,
          id: arrival.id,
          anyTouch: FieldValue.increment(1),
          firstTouch: FieldValue.increment(isFirst ? 1 : 0),
          daily: { [day]: { anyTouch: FieldValue.increment(1), firstTouch: FieldValue.increment(isFirst ? 1 : 0) } },
          updatedAt: Date.now(),
        },
        { merge: true },
      );
  } catch (err) {
    console.warn("[acquisition] could not record arrival event for", uid, err);
  }
}

/** What a guest's browser says about how it arrived, when it starts a book. */
export interface GuestBookArrival {
  first: string;
  latest: string;
  tokens: string[];
}

const TOKEN_RE = /^(qr|link|utm|referral|affiliate):[a-z0-9_-]{1,64}$/;

/** Validate the client's tokens; null when there's nothing usable. */
export function normalizeGuestBookArrival(raw: unknown): GuestBookArrival | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const ok = (t: unknown): t is string => typeof t === "string" && TOKEN_RE.test(t);
  const tokens = Array.isArray(r.tokens) ? Array.from(new Set(r.tokens.filter(ok))).slice(0, 6) : [];
  if (!ok(r.first) || !ok(r.latest)) return null;
  if (!tokens.includes(r.first)) tokens.unshift(r.first);
  if (!tokens.includes(r.latest)) tokens.push(r.latest);
  return { first: r.first, latest: r.latest, tokens: tokens.slice(0, 8) };
}

/**
 * A guest (no account yet) started their FIRST book: count it for the links
 * they came through. The step between "clicked" and "signed up" that shows
 * whether a channel's visitors try the product at all.
 *
 * Only counts are written. The guest's id is used to check this really is
 * their first book and to mark that book as counted (a flag without the
 * token), so the same book can't be counted twice; which link they came
 * through is never stored against them.
 */
export async function countGuestBook(uid: string, projectId: string, arrival: GuestBookArrival): Promise<boolean> {
  try {
    const user = await getAuth().getUser(uid);
    if (user.providerData.length > 0) return false; // signed-up accounts are counted at signup
    const mirror = db().doc(`projects/${uid}__${projectId}`);
    const day = new Date().toISOString().slice(0, 10);
    return await db().runTransaction(async (tx) => {
      const snap = await tx.get(mirror);
      if (!snap.exists || snap.get("seq") !== 1 || snap.get("guestBookCounted") === true) return false;
      tx.set(mirror, { guestBookCounted: true }, { merge: true });
      for (const token of arrival.tokens) {
        const { kind, id } = parseArrivalToken(token);
        const first = token === arrival.first ? 1 : 0;
        const latest = token === arrival.latest ? 1 : 0;
        tx.set(
          db().doc(`${ARRIVAL_COUNTERS}/${arrivalCounterId(token)}`),
          {
            token,
            kind,
            id,
            guestBooks: {
              any: FieldValue.increment(1),
              first: FieldValue.increment(first),
              latest: FieldValue.increment(latest),
            },
            daily: {
              [day]: {
                guestBooksAny: FieldValue.increment(1),
                guestBooksFirst: FieldValue.increment(first),
                guestBooksLatest: FieldValue.increment(latest),
              },
            },
            updatedAt: Date.now(),
          },
          { merge: true },
        );
      }
      return true;
    });
  } catch (err) {
    console.warn("[acquisition] could not count guest book", err);
    return false;
  }
}

/** Per-token daily counters between two UTC days, for the Channels report. */
export async function arrivalCounterDays(
  fromDay: string,
  toDay: string,
): Promise<Map<string, Record<string, Record<string, number>>>> {
  const out = new Map<string, Record<string, Record<string, number>>>();
  const snap = await db().collection(ARRIVAL_COUNTERS).select("token", "daily").get();
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  for (const doc of snap.docs) {
    const token = doc.get("token");
    if (typeof token !== "string") continue;
    const daily = (doc.get("daily") ?? {}) as Record<string, Record<string, unknown>>;
    const days: Record<string, Record<string, number>> = {};
    for (const [day, v] of Object.entries(daily)) {
      if (day < fromDay || day > toDay || !v || typeof v !== "object") continue;
      days[day] = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, n(x)]));
    }
    out.set(token, days);
  }
  return out;
}

/** Counters for a set of tokens, for lists that would otherwise scan every user. */
export async function arrivalCounters(
  tokens: string[],
): Promise<Map<string, { anyTouch: number; firstTouch: number; guestBooks: number }>> {
  const out = new Map<string, { anyTouch: number; firstTouch: number; guestBooks: number }>();
  if (tokens.length === 0) return out;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  for (let i = 0; i < tokens.length; i += 300) {
    const chunk = tokens.slice(i, i + 300);
    const snaps = await db().getAll(...chunk.map((t) => db().doc(`${ARRIVAL_COUNTERS}/${arrivalCounterId(t)}`)));
    snaps.forEach((snap, j) => {
      if (snap.exists) {
        out.set(chunk[j], {
          anyTouch: n(snap.get("anyTouch")),
          firstTouch: n(snap.get("firstTouch")),
          guestBooks: n(snap.get("guestBooks.any")),
        });
      }
    });
  }
  return out;
}

/**
 * Resolve `/q/{qrId}` to the URL a scanner should be sent to, and count the scan.
 *
 * The arrival token is appended to the destination as `?qr=` rather than being
 * recorded here, because at scan time there is usually no account yet — the
 * person may not sign up for two more sessions. The client parks the token and
 * offers it back once there's an identity to attach it to, exactly as the
 * referral flow already does with `?ref=`.
 *
 * A code that isn't in the library, or has nowhere safe to send the scan,
 * resolves to null and the caller sends them to the homepage. A dead QR that
 * lands somewhere sensible is a bad scan; a dead QR that 404s is a bad brand.
 */
export async function resolveQrArrival(
  rawId: string,
): Promise<{ destination: string; token: string } | null> {
  const qrId = normalizeArrivalId(rawId);
  if (!qrId) return null;
  try {
    const [config, seo] = await Promise.all([getQrCodesConfig(), getSeoConfig()]);
    // Match on the normalized id so a code whose stored id has different casing
    // or punctuation still resolves — the id travels through a printed image and
    // a URL, and both flatten it.
    const code =
      findQrCode(config, rawId) ??
      config.codes.find((c) => normalizeArrivalId(c.id) === qrId);
    if (!code) return null;

    const token = arrivalToken("qr", code.id);
    // Await the best-effort write before returning the redirect. A Cloud
    // Function may freeze as soon as the response is sent, so fire-and-forget
    // telemetry here silently loses scans under load. `countScan` catches its
    // own failures, which preserves the more important guarantee that a person
    // always reaches the destination.
    await countScan(code.id);

    // The destination rules live in the shared model beside `qrEncodedValue`,
    // so the half that decides what a code encodes and the half that decides
    // where its scans land can't drift apart.
    const destination = qrScanDestination(code.data, code.id, seo.siteUrl ?? "");
    return destination ? { destination, token } : null;
  } catch (err) {
    console.warn("[acquisition] could not resolve QR", rawId, err);
    return null;
  }
}

/** Count one scan. Telemetry: never allowed to fail a redirect. */
async function countScan(qrId: string): Promise<void> {
  try {
    const day = new Date().toISOString().slice(0, 10);
    await db()
      .doc(`${SCANS}/${qrId.replace(/[^A-Za-z0-9_-]/g, "_")}`)
      .set(
        {
          qrId,
          scans: FieldValue.increment(1),
          // A nested map: `set` stores a `"daily.<day>"` key as a literal field
          // name, which is how days used to go missing (see `qrScanDailyFromDoc`).
          daily: { [day]: FieldValue.increment(1) },
          lastScanAt: Date.now(),
        },
        { merge: true },
      );
  } catch {
    // telemetry only
  }
}

/** Scan counters for the admin QR list. */
export async function qrScanStats(qrIds: string[]): Promise<Record<string, QrScanStats>> {
  const out: Record<string, QrScanStats> = {};
  if (qrIds.length === 0) return out;
  try {
    const refs = qrIds
      .slice(0, 200)
      .map((id) => db().doc(`${SCANS}/${id.replace(/[^A-Za-z0-9_-]/g, "_")}`));
    const snaps = await db().getAll(...refs);
    snaps.forEach((snap, i) => {
      const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
      const daily = qrScanDailyFromDoc(snap.data());
      out[qrIds[i]] = {
        qrId: qrIds[i],
        scans: n(snap.get("scans")),
        lastScanAt: n(snap.get("lastScanAt")),
        daily,
      };
    });
  } catch {
    // A stats failure leaves the admin list without counts, which is fine.
  }
  return out;
}
