/**
 * Who clicks a tracked link, in counts that can't point at a person.
 *
 * Everything here comes from what the browser sends with every request anyway
 * (user agent, `Accept-Language`, `Referer`) plus the country the CDN already
 * derived from the IP. Nothing is read from the device, nothing is stored on
 * it, and each dimension is counted on its own — never one row per click — so
 * "DE, iPhone, 14:03, Safari" never exists as a record. That is what keeps this
 * consent-free web statistics rather than tracking.
 *
 * Every value is folded into a small, fixed vocabulary (referrers become
 * "tiktok", "google", …; languages a two-letter code) so the counters stay
 * small and nothing rare enough to single someone out is ever written.
 *
 * Pure: no Node or browser APIs.
 */
import { parseDeviceFacts } from "./device";
import { normalizeCountry, timezoneForCountry, UNKNOWN_COUNTRY } from "./markets";

export const CLICK_DIMENSIONS = ["country", "device", "os", "browser", "app", "referrer", "hour", "lang"] as const;
export type ClickDimension = (typeof CLICK_DIMENSIONS)[number];

export const CLICK_DIMENSION_LABELS: Record<ClickDimension, string> = {
  country: "Country",
  device: "Device",
  os: "System",
  browser: "Browser",
  app: "Opened inside",
  referrer: "Came from",
  hour: "Time of day (local)",
  lang: "Language",
};

export type ClickDimensions = Record<ClickDimension, string>;

export interface ClickRequestContext {
  userAgent: string | null;
  acceptLanguage: string | null;
  referer: string | null;
  /** ISO-2 from the CDN geo header, when there is one. */
  country: string | null;
  /** Our own site host, so internal referrers read as "our site". */
  siteHost?: string | null;
}

/** In-app browsers worth naming. Order matters: first match wins. */
const IN_APP: [string, RegExp][] = [
  ["tiktok", /musical_ly|bytedancewebview|trill_|\btiktok/i],
  ["instagram", /instagram/i],
  ["facebook", /FBAN|FBAV|FB_IAB|FBIOS/],
  ["messenger", /messenger/i],
  ["snapchat", /snapchat/i],
  ["pinterest", /pinterest/i],
  ["linkedin", /linkedinapp/i],
  ["threads", /barcelona/i],
  ["twitter", /twitter/i],
  ["telegram", /telegram/i],
  ["line", /\bLine\//],
];

export const IN_APP_LABELS: Record<string, string> = {
  none: "Normal browser",
  tiktok: "TikTok app",
  instagram: "Instagram app",
  facebook: "Facebook app",
  messenger: "Messenger",
  snapchat: "Snapchat app",
  pinterest: "Pinterest app",
  linkedin: "LinkedIn app",
  threads: "Threads app",
  twitter: "X / Twitter app",
  telegram: "Telegram",
  line: "LINE",
};

export function inAppBrowser(ua: string | null | undefined): string {
  const s = ua ?? "";
  for (const [id, re] of IN_APP) if (re.test(s)) return id;
  return "none";
}

/** Referrer host → a family. Anything not listed is "other". */
const REFERRERS: [string, RegExp][] = [
  ["tiktok", /(^|\.)tiktok\.com$/],
  ["instagram", /(^|\.)instagram\.com$/],
  ["facebook", /(^|\.)(facebook\.com|fb\.com|fb\.me|m\.me)$/],
  ["youtube", /(^|\.)(youtube\.com|youtu\.be)$/],
  ["pinterest", /(^|\.)pinterest\.[a-z.]+$|(^|\.)pin\.it$/],
  ["twitter", /(^|\.)(twitter\.com|x\.com|t\.co)$/],
  ["linkedin", /(^|\.)(linkedin\.com|lnkd\.in)$/],
  ["reddit", /(^|\.)reddit\.com$/],
  ["whatsapp", /(^|\.)(whatsapp\.com|wa\.me)$/],
  ["telegram", /(^|\.)(t\.me|telegram\.org)$/],
  ["linktree", /(^|\.)(linktr\.ee|linktree\.com|beacons\.ai|lnk\.bio)$/],
  ["google", /(^|\.)google\.[a-z.]+$/],
  ["bing", /(^|\.)bing\.com$/],
  ["duckduckgo", /(^|\.)duckduckgo\.com$/],
  ["email", /^(mail|webmail|outlook|email)\.|(^|\.)(mail\.google\.com|outlook\.live\.com|gmx\.[a-z]+|web\.de|t-online\.de)$/],
];

export const REFERRER_LABELS: Record<string, string> = {
  none: "No referrer (app, QR, typed)",
  site: "Our own site",
  other: "Other websites",
  tiktok: "TikTok",
  instagram: "Instagram",
  facebook: "Facebook",
  youtube: "YouTube",
  pinterest: "Pinterest",
  twitter: "X / Twitter",
  linkedin: "LinkedIn",
  reddit: "Reddit",
  whatsapp: "WhatsApp",
  telegram: "Telegram",
  linktree: "Link-in-bio page",
  google: "Google",
  bing: "Bing",
  duckduckgo: "DuckDuckGo",
  email: "Webmail",
};

export function referrerFamily(referer: string | null | undefined, siteHost?: string | null): string {
  if (!referer) return "none";
  let host: string;
  try {
    host = new URL(referer).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "none";
  }
  if (!host) return "none";
  const own = (siteHost ?? "").toLowerCase().replace(/^www\./, "");
  if (own && host === own) return "site";
  for (const [id, re] of REFERRERS) if (re.test(host)) return id;
  return "other";
}

/** Primary language of `Accept-Language`, two letters, or "other". */
export function primaryLanguage(acceptLanguage: string | null | undefined): string {
  const first = (acceptLanguage ?? "").split(",")[0]?.split(";")[0]?.trim().toLowerCase() ?? "";
  const lang = first.split("-")[0] ?? "";
  return /^[a-z]{2}$/.test(lang) ? lang : "other";
}

/**
 * Hour of day where the visitor is, from the click time and the country's
 * time zone (never from the device). Countries spanning several zones get
 * their main one, which is close enough for "evening vs. morning".
 */
export function localHour(at: number, country: string | null): string {
  const tz = timezoneForCountry(country, "UTC");
  try {
    const h = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: tz }).format(at);
    const n = Number(h);
    return Number.isFinite(n) ? String(n % 24).padStart(2, "0") : "unknown";
  } catch {
    return String(new Date(at).getUTCHours()).padStart(2, "0");
  }
}

export function clickDimensions(ctx: ClickRequestContext, at: number): ClickDimensions {
  const facts = parseDeviceFacts({ ua: ctx.userAgent });
  const country = normalizeCountry(ctx.country) ?? UNKNOWN_COUNTRY;
  return {
    country,
    device: facts.device,
    os: facts.os,
    browser: facts.browser,
    app: inAppBrowser(ctx.userAgent),
    referrer: referrerFamily(ctx.referer, ctx.siteHost),
    hour: localHour(at, country === UNKNOWN_COUNTRY ? null : country),
    lang: primaryLanguage(ctx.acceptLanguage),
  };
}

/** Counts per dimension value: `{ country: { DE: 41, AT: 6 }, device: {...}, ... }`. */
export type ClickBreakdown = Record<ClickDimension, Record<string, number>>;

export function emptyClickBreakdown(): ClickBreakdown {
  return Object.fromEntries(CLICK_DIMENSIONS.map((d) => [d, {}])) as unknown as ClickBreakdown;
}

/** Read a stored `dims` map defensively. */
export function normalizeClickBreakdown(raw: unknown): ClickBreakdown {
  const out = emptyClickBreakdown();
  if (!raw || typeof raw !== "object") return out;
  for (const dim of CLICK_DIMENSIONS) {
    const m = (raw as Record<string, unknown>)[dim];
    if (!m || typeof m !== "object") continue;
    for (const [k, v] of Object.entries(m as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v) && v > 0) out[dim][k] = v;
    }
  }
  return out;
}

export function addClickBreakdown(into: ClickBreakdown, add: ClickBreakdown): ClickBreakdown {
  for (const dim of CLICK_DIMENSIONS) {
    for (const [k, v] of Object.entries(add[dim])) into[dim][k] = (into[dim][k] ?? 0) + v;
  }
  return into;
}

/** One stored click-stats day: totals plus the breakdown. */
export interface ClickDay {
  day: string;
  clicks: number;
  unique: number;
  dims: ClickBreakdown;
}

/** Per-link click detail for a period (the links tab drawer). */
export interface TrackedLinkClickDetail {
  slug: string;
  from: string;
  to: string;
  clicks: number;
  unique: number;
  daily: { day: string; clicks: number; unique: number }[];
  breakdown: ClickBreakdown;
  /** Days before breakdowns existed show only totals. */
  daysWithoutBreakdown: number;
}
