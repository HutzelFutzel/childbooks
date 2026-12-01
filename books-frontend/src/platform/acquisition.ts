/**
 * Client half of arrival attribution.
 *
 * Same two-part shape the referral flow already uses, and for the same reason:
 * someone lands from a QR poster, and the account they'll be attributed to may
 * not exist for another two sessions. So the arrival is parked in localStorage
 * and offered to the backend on every identity change until the backend confirms
 * it recorded — clearing it on the first attempt would quietly lose attribution
 * for everyone who signs up on a second visit.
 *
 * The one difference from referrals: an arrival is worth REPLAYING even after
 * it's been recorded once, because a coupon whose audience was edited to include
 * a QR id should reach the people who already scanned it. So the token is kept
 * (not deleted) and re-offered at most once per session — the server's
 * `create`-based grant is what makes that idempotent.
 */
import { backendFetch } from "./backend";
import { CLICK_ID_KEYS, type ArrivalKind, type ArrivalProposal } from "../core/profile/acquisition";

const PENDING_KEY = "pendingArrival";
const PENDING_LIST_KEY = "pendingArrivals";
const REPLAYED_KEY = "arrivalReplayed";

/** Query keys `/q/{id}` and campaign links attach; stripped once parked. */
export const ARRIVAL_QUERY_KEYS = [
  "qr",
  "lt",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  // Sent by tracked links (`/go/{slug}`); stripped with the rest, never read.
  "utm_content",
] as const;

/** Drop arrival params from a query string. Returns true when anything was removed. */
export function stripArrivalSearchParams(params: URLSearchParams): boolean {
  let changed = false;
  for (const key of ARRIVAL_QUERY_KEYS) {
    if (!params.has(key)) continue;
    params.delete(key);
    changed = true;
  }
  return changed;
}

/**
 * Read an arrival out of a landing URL.
 *
 * `?qr=` is what `/q/{id}` appends after resolving a scan. The UTM triple is
 * recognized too, so an ordinary campaign link is attributable without anyone
 * having to mint a QR code for it — which is what stops the coupon audience
 * from being QR-only in practice.
 *
 * Returns null for a plain visit. `?ref=` and `?via=` are deliberately NOT read
 * here: those already have their own programs, and recording them twice would
 * double-count the acquisition.
 */
export function arrivalFromUrl(search: string, pathname = "/"): ArrivalProposal | null {
  const params = new URLSearchParams(search);
  const qr = params.get("qr");
  const utmSource = params.get("utm_source");
  const utmCampaign = params.get("utm_campaign");

  let kind: ArrivalKind | null = null;
  let id = "";
  if (qr) {
    kind = "qr";
    id = qr;
  } else if (params.get("lt")) {
    // A generic tracked link, for anything that isn't a QR code and isn't a UTM.
    kind = "link";
    id = params.get("lt") ?? "";
  } else if (utmSource || utmCampaign) {
    kind = "utm";
    // The id is derived server-side from source/campaign when it's absent, so a
    // bare `?utm_source=newsletter` still attributes.
    id = "";
  }
  if (!kind) return null;

  return {
    kind,
    id,
    source: utmSource ?? undefined,
    medium: params.get("utm_medium") ?? undefined,
    campaign: utmCampaign ?? undefined,
    landingPath: pathname,
    referrer: typeof document !== "undefined" ? document.referrer || undefined : undefined,
    at: Date.now(),
  };
}

/**
 * Most arrivals parked per browser before signup. The FIRST one is always kept
 * (it's the first touch a channel is credited for); past the cap the oldest of
 * the later ones are dropped.
 */
export const MAX_PENDING_ARRIVALS = 6;

/** The same link opened again within this window is a refresh, not a new arrival. */
const REPEAT_WINDOW_MS = 30 * 60_000;

/**
 * Fold a new arrival into the parked list. Pure, so the invariant script can
 * pin the rules: first entry kept forever, a repeat of the newest entry inside
 * {@link REPEAT_WINDOW_MS} ignored, list capped.
 */
export function addPendingArrival(list: ArrivalProposal[], proposal: ArrivalProposal): ArrivalProposal[] {
  const last = list[list.length - 1];
  if (
    last &&
    last.kind === proposal.kind &&
    (last.id ?? "") === (proposal.id ?? "") &&
    (last.source ?? "") === (proposal.source ?? "") &&
    (last.campaign ?? "") === (proposal.campaign ?? "") &&
    Math.abs((proposal.at ?? 0) - (last.at ?? 0)) < REPEAT_WINDOW_MS
  ) {
    return list;
  }
  const next = [...list, proposal];
  if (next.length <= MAX_PENDING_ARRIVALS) return next;
  return [next[0], ...next.slice(next.length - (MAX_PENDING_ARRIVALS - 1))];
}

function readPendingList(): ArrivalProposal[] {
  try {
    const raw = localStorage.getItem(PENDING_LIST_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (p): p is ArrivalProposal => !!p && typeof (p as ArrivalProposal).kind === "string",
        );
      }
    }
    // Browsers that parked an arrival before the list existed.
    const legacy = localStorage.getItem(PENDING_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy) as ArrivalProposal;
      if (parsed && typeof parsed.kind === "string") return [parsed];
    }
  } catch {
    /* unreadable — nothing parked */
  }
  return [];
}

/**
 * Park an arrival until there's an identity to attach it to.
 *
 * Kept as a LIST: someone who clicks a TikTok link today and an Instagram link
 * tomorrow, then signs up, arrived first via TikTok. With a single slot the
 * Instagram click overwrote that, and the last link before signup got the
 * first-touch credit.
 */
export function rememberArrival(proposal: ArrivalProposal): void {
  try {
    const list = addPendingArrival(readPendingList(), proposal);
    localStorage.setItem(PENDING_LIST_KEY, JSON.stringify(list));
    // The newest one stays in the old single slot too, for any reader of it.
    localStorage.setItem(PENDING_KEY, JSON.stringify(list[list.length - 1]));
    // A fresh arrival is always worth replaying, even if an older one already
    // was: this is a new scan, not a repeat of the parked one.
    sessionStorage.removeItem(REPLAYED_KEY);
  } catch {
    /* storage unavailable — the scan just isn't attributed */
  }
}

/** The newest parked arrival. */
export function pendingArrival(): ArrivalProposal | null {
  const list = readPendingList();
  return list[list.length - 1] ?? null;
}

/** Every parked arrival, oldest first. */
export function pendingArrivals(): ArrivalProposal[] {
  return readPendingList();
}

// ---- Ad click ids ---------------------------------------------------------------

/**
 * Click ids ad platforms append to links (`ttclid` TikTok, `fbclid` Meta,
 * `gclid` Google, …). They're what a later server-side conversion report to
 * that platform would key on.
 *
 * They identify a click on someone else's platform, so they're only kept with
 * MARKETING consent: held in memory for the page view, written to the parked
 * arrival only once consent exists ({@link attachClickIdsIfConsented}), and sent
 * to the backend only while it still exists.
 */
export type ClickIds = Partial<Record<(typeof CLICK_ID_KEYS)[number], string>>;

export function clickIdsFromUrl(search: string): ClickIds | null {
  const params = new URLSearchParams(search);
  const out: ClickIds = {};
  for (const key of CLICK_ID_KEYS) {
    const value = params.get(key) ?? params.get(key.toUpperCase());
    if (value && value.length <= 500) out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Click ids seen on this page view, not yet written anywhere. */
let heldClickIds: ClickIds | null = null;

/**
 * Write the held click ids onto the newest parked arrival, if marketing consent
 * exists. Called at capture and again whenever consent changes, so a visitor
 * who accepts the banner a few seconds after landing still counts.
 */
export function attachClickIdsIfConsented(marketingConsent: boolean): void {
  if (!marketingConsent || !heldClickIds) return;
  try {
    const list = readPendingList();
    const last = list[list.length - 1];
    if (!last) return;
    list[list.length - 1] = { ...last, clickIds: { ...(last.clickIds ?? {}), ...heldClickIds } };
    localStorage.setItem(PENDING_LIST_KEY, JSON.stringify(list));
    heldClickIds = null;
  } catch {
    /* storage unavailable */
  }
}

/**
 * Capture an arrival from the current URL, if there is one.
 *
 * Returns true when something was parked, so the caller can strip the parameter
 * from the address bar — a tracking parameter that survives into a shared link
 * would attribute the recipient to the sharer's poster.
 */
export function captureArrival(marketingConsent = false): boolean {
  if (typeof window === "undefined") return false;
  const proposal = arrivalFromUrl(window.location.search, window.location.pathname);
  if (!proposal) return false;
  rememberArrival(proposal);
  heldClickIds = clickIdsFromUrl(window.location.search);
  attachClickIdsIfConsented(marketingConsent);
  return true;
}

/**
 * Offer the parked arrivals to the backend for the current identity, oldest
 * first, so the first one becomes the account's first touch.
 *
 * Returns the coupons they earned, if any, so the caller can say so out loud.
 * At most once per session: the grant is idempotent server-side, but there's no
 * value in a write per page view. Click ids are dropped from the request unless
 * marketing consent still exists.
 */
export async function claimPendingArrival(
  marketingConsent = false,
): Promise<{ couponId: string; summary: string }[]> {
  const list = readPendingList();
  if (list.length === 0) return [];
  try {
    if (sessionStorage.getItem(REPLAYED_KEY) === "1") return [];
  } catch {
    /* no session storage — fall through and just send it */
  }
  const arrivals = list.map(({ clickIds, ...rest }) =>
    marketingConsent && clickIds ? { ...rest, clickIds } : rest,
  );
  try {
    const res = await backendFetch("/account/arrival", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ arrivals }),
      background: true,
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      recorded?: boolean;
      granted?: { couponId: string; summary: string }[];
    };
    // Marked replayed only on a real answer. A network blip leaves it parked for
    // the next identity change, which is the whole point of parking it.
    try {
      sessionStorage.setItem(REPLAYED_KEY, "1");
    } catch {
      /* ignore */
    }
    return json.granted ?? [];
  } catch {
    return [];
  }
}
