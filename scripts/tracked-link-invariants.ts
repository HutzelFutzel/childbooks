/**
 * Tracked-link invariants — and the regression net for every arrival URL that
 * is already out in the world.
 *
 * Two halves, in this order on purpose:
 *
 *   1. **Existing URLs keep working.** `/q/{id}` is printed in books and on
 *      posters; `?qr=`, `?lt=`, `?utm_*`, `?ref=` and `?via=` are in bios, emails
 *      and affiliate dashboards. Adding tracked links must not change how any of
 *      them is read. These cases pin today's behaviour.
 *   2. **New `/go/{slug}` links** produce exactly the arrival the existing
 *      pipeline already records, never become an open redirect, and pass every
 *      parameter they don't own through untouched.
 *
 * Run by `yarn check:tracked-links`, which bundles this against the shipped
 * modules rather than restating the rules.
 */
import { existsSync, readFileSync } from "node:fs";
import {
  computeChannelReport,
  channelRowFor,
  type ChannelAccountFacts,
  type ChannelArrival,
  type ChannelReportQuery,
} from "../books-frontend/src/core/analytics/channels";
import { join } from "node:path";
import {
  ARRIVAL_QUERY_KEYS,
  MAX_PENDING_ARRIVALS,
  addPendingArrival,
  arrivalFromUrl,
  clickIdsFromUrl,
  stripArrivalSearchParams,
} from "../books-frontend/src/platform/acquisition";
import {
  MAX_ARRIVAL_AGE_MS,
  MAX_ARRIVAL_TOKEN_LENGTH,
  arrivalToken,
  emptyAcquisitionProfile,
  mergeArrival,
  normalizeArrival,
  normalizeClickIds,
  type ArrivalProposal,
} from "../books-frontend/src/core/profile/acquisition";
import {
  qrEncodedValue,
  qrScanDestination,
  qrTrackedUrl,
} from "../books-frontend/src/core/config/qrCodes";
import {
  LINK_CHANNELS,
  LINK_CHANNEL_IDS,
  MAX_LINK_SLUG_LENGTH,
  clicksInLastDays,
  linkRedirectTarget,
  linkShortUrl,
  linkSlugProblem,
  normalizeLinkDestination,
  normalizeLinkSlug,
  normalizeTrackedLink,
  suggestLinkSlug,
  trackedLinkCreateSchema,
  trackedLinkUpdateSchema,
} from "../books-frontend/src/core/config/trackedLinks";
import { isBot } from "../books-frontend/src/core/analytics/bots";
import {
  addClickBreakdown,
  clickDimensions,
  emptyClickBreakdown,
  inAppBrowser,
  localHour,
  normalizeClickBreakdown,
  primaryLanguage,
  referrerFamily,
} from "../books-frontend/src/core/analytics/clickContext";
import { overlapShare } from "../books-frontend/src/core/analytics/channels";
import { adSpendInputSchema, normalizeAdSpendEntry } from "../books-frontend/src/core/config/adSpend";
import {
  LINK_CHANNEL_MEDIUMS,
  allLinkChannels,
  isValidChannelId,
  linkChannel,
  linkUtm,
  normalizeChannelId,
  normalizeCustomChannels,
} from "../books-frontend/src/core/config/trackedLinks";
import {
  guestArrivalSummary,
  pendingArrivals,
  rememberArrival,
  setArrivalStorageAllowed,
} from "../books-frontend/src/platform/acquisition";

const failures: string[] = [];
const checks: string[] = [];

function check(name: string, ok: boolean, detail?: string): void {
  if (ok) checks.push(name);
  else failures.push(`${name}${detail ? `: ${detail}` : ""}`);
}

const SITE = "https://childbooks.test";

// ---- 1. Existing arrival URLs ---------------------------------------------------

{
  const qr = arrivalFromUrl("?qr=berlin-window", "/studio");
  check("legacy ?qr= is read as a QR arrival", qr?.kind === "qr" && qr.id === "berlin-window");
  check("legacy ?qr= keeps its landing path", qr?.landingPath === "/studio");

  const lt = arrivalFromUrl("?lt=spring-flyer", "/");
  check(
    "legacy ?lt= (made before the registry) is still read as a link arrival",
    lt?.kind === "link" && lt.id === "spring-flyer",
  );
  const ltRecord = normalizeArrival(lt ?? {});
  check(
    "an unregistered ?lt= is still recorded as link:{id}, not rejected",
    ltRecord?.token === "link:spring-flyer",
    ltRecord?.token,
  );

  const utm = arrivalFromUrl("?utm_source=newsletter&utm_medium=email&utm_campaign=xmas", "/");
  check(
    "legacy UTM link is read as a UTM arrival with its triple",
    utm?.kind === "utm" && utm.source === "newsletter" && utm.medium === "email" && utm.campaign === "xmas",
  );
  check(
    "a bare ?utm_source= still attributes",
    normalizeArrival(arrivalFromUrl("?utm_source=newsletter", "/") ?? {})?.token === "utm:newsletter",
  );

  check("?qr= outranks ?lt= (unchanged precedence)", arrivalFromUrl("?qr=a&lt=b", "/")?.kind === "qr");
  check("?lt= outranks UTM (unchanged precedence)", arrivalFromUrl("?lt=a&utm_source=b", "/")?.kind === "link");

  check("?ref= is not an arrival (referral program owns it)", arrivalFromUrl("?ref=ABC123", "/") === null);
  check("?via= is not an arrival (affiliate program owns it)", arrivalFromUrl("?via=partner", "/") === null);
  check("a plain visit is not an arrival", arrivalFromUrl("", "/") === null);

  const params = new URLSearchParams("qr=a&lt=b&utm_source=c&ref=R&via=V&fbclid=F");
  stripArrivalSearchParams(params);
  check(
    "stripping arrival params leaves ?ref= ?via= and click ids alone",
    params.get("ref") === "R" && params.get("via") === "V" && params.get("fbclid") === "F" &&
      !params.has("qr") && !params.has("lt") && !params.has("utm_source"),
    params.toString(),
  );
  check(
    "arrival query keys still include every legacy key",
    ["qr", "lt", "utm_source", "utm_medium", "utm_campaign"].every((k) =>
      (ARRIVAL_QUERY_KEYS as readonly string[]).includes(k),
    ),
  );
}

{
  check("tracked QR URL format is still {site}/q/{id}", qrTrackedUrl(SITE, "abc-123") === `${SITE}/q/abc-123`);
  check(
    "an untracked QR still encodes its raw data byte-for-byte",
    qrEncodedValue({ id: "x", data: "https://example.org/a?b=1", tracked: false }, SITE) ===
      "https://example.org/a?b=1",
  );
  const dest = new URL(qrScanDestination("/shop", "berlin-window", SITE));
  check(
    "a QR scan still forwards with ?qr={id}",
    dest.pathname === "/shop" && dest.searchParams.get("qr") === "berlin-window",
  );
  check("QR tokens keep the qr: namespace", arrivalToken("qr", "berlin-window") === "qr:berlin-window");
}

// ---- 2. Tracked links -----------------------------------------------------------

const link = {
  slug: "tiktok-bio",
  channel: "tiktok" as const,
  campaign: "Christmas 2026",
  destination: "/lp/bedtime?lang=de",
};

{
  const target = linkRedirectTarget(link);
  const url = new URL(target, SITE);
  check("redirect stays on our own site (relative path)", target.startsWith("/") && !target.startsWith("//"), target);
  check("redirect keeps the destination path and its own query", url.pathname === "/lp/bedtime" && url.searchParams.get("lang") === "de");
  check("redirect sets lt={slug}", url.searchParams.get("lt") === "tiktok-bio");
  check(
    "redirect sets UTM from the registry, not typed by hand",
    url.searchParams.get("utm_source") === "tiktok" &&
      url.searchParams.get("utm_medium") === "social" &&
      url.searchParams.get("utm_campaign") === "christmas-2026" &&
      url.searchParams.get("utm_content") === "tiktok-bio",
    url.search,
  );

  const arrival = arrivalFromUrl(url.search, url.pathname);
  const record = normalizeArrival(arrival ?? {});
  check(
    "a /go/ click lands as the existing link arrival (link:{slug})",
    arrival?.kind === "link" && record?.token === "link:tiktok-bio" && record.source === "tiktok",
    record?.token,
  );
}

{
  const incoming = new URLSearchParams(
    "ref=FRIEND1&via=partner&ttclid=T&fbclid=F&gclid=G&qr=spoof&lt=spoof&utm_source=spoof&utm_content=spoof",
  );
  const url = new URL(linkRedirectTarget(link, incoming), SITE);
  check(
    "redirect passes ?ref= ?via= and ad click ids through",
    url.searchParams.get("ref") === "FRIEND1" &&
      url.searchParams.get("via") === "partner" &&
      url.searchParams.get("ttclid") === "T" &&
      url.searchParams.get("fbclid") === "F" &&
      url.searchParams.get("gclid") === "G",
    url.search,
  );
  check(
    "an incoming ?qr= / ?lt= / utm can't relabel the click",
    !url.searchParams.has("qr") &&
      url.searchParams.getAll("lt").join() === "tiktok-bio" &&
      url.searchParams.getAll("utm_source").join() === "tiktok" &&
      url.searchParams.getAll("utm_content").join() === "tiktok-bio",
    url.search,
  );
  check(
    "a link without a campaign sends no utm_campaign",
    !new URL(linkRedirectTarget({ ...link, campaign: null }), SITE).searchParams.has("utm_campaign"),
  );
}

{
  const refused = [
    "https://evil.example/phish",
    "//evil.example/phish",
    "/\\evil.example",
    "javascript:alert(1)",
    "pricing",
    "/go/other-link",
    "/q/abc",
    "/GO/x",
    "/pricing page",
  ];
  for (const value of refused) {
    check(`destination refused: ${value}`, !normalizeLinkDestination(value, SITE).ok);
  }
  const ownFull = normalizeLinkDestination(`${SITE}/pricing?plan=family#faq`, SITE);
  check(
    "a full URL on our own site is reduced to its path",
    ownFull.ok && ownFull.path === "/pricing?plan=family#faq",
  );
  check("an empty destination means the homepage", (() => {
    const r = normalizeLinkDestination("", SITE);
    return r.ok && r.path === "/";
  })());
  check(
    "a stored destination that went bad redirects home, never off-site",
    linkRedirectTarget({ ...link, destination: "https://evil.example" }).startsWith("/?"),
  );
  check(
    "/goals is a normal page, not the link hop",
    normalizeLinkDestination("/goals", SITE).ok,
  );
}

{
  const longest = normalizeLinkSlug("x".repeat(200));
  check("slugs are capped", longest.length === MAX_LINK_SLUG_LENGTH);
  check(
    "the longest slug's token fits the arrival token cap uncut",
    arrivalToken("link", longest) === `link:${longest}` &&
      `link:${longest}`.length <= MAX_ARRIVAL_TOKEN_LENGTH,
  );
  check("slug folding matches the arrival pipeline", normalizeLinkSlug("TikTok Bio!") === "tiktok-bio");
  check("suggested slug prefixes the channel", suggestLinkSlug("tiktok", "Reel 12 Dec") === "tiktok-reel-12-dec");
  check("suggested slug doesn't double the channel", suggestLinkSlug("tiktok", "TikTok bio") === "tiktok-bio");
  check("suggested slug falls back to the channel", suggestLinkSlug("instagram", "!!!") === "instagram");
  check("a one-letter slug is refused", linkSlugProblem("a") !== null);
  check("an unfolded slug is refused", linkSlugProblem("Has Spaces") !== null);
  check("a good slug passes", linkSlugProblem("tiktok-bio") === null);
  check("short URL format is {site}/go/{slug}", linkShortUrl(`${SITE}/`, "tiktok-bio") === `${SITE}/go/tiktok-bio`);
}

{
  check(
    "every channel has a label, medium and paste tip",
    LINK_CHANNEL_IDS.every((id) => {
      const c = LINK_CHANNELS[id];
      return c.id === id && c.label && c.medium && c.whereToPaste;
    }),
  );
  const parsed = trackedLinkUpdateSchema.parse({ slug: "renamed", label: "New name" }) as Record<string, unknown>;
  check("the update schema can't change a slug", !("slug" in parsed));
  check(
    "create requires a label",
    !trackedLinkCreateSchema.safeParse({ label: " ", channel: "tiktok", usage: "bio", destination: "/" }).success,
  );
  const stored = normalizeTrackedLink({ label: "x", channel: "My Space!", destination: "//evil" }, "doc-id");
  check(
    "a malformed stored link is read defensively",
    stored?.slug === "doc-id" && stored.channel === "other" && stored.destination === "/" && stored.status === "active",
  );
  check(
    "a link on a custom channel keeps it when read back",
    normalizeTrackedLink({ label: "x", channel: "book-fair", destination: "/" }, "d2")?.channel === "book-fair",
  );
  check("archived status survives a read", normalizeTrackedLink({ status: "archived" }, "a1")?.status === "archived");
}

{
  const now = Date.parse("2026-12-10T12:00:00Z");
  const daily = { "2026-12-10": 3, "2026-12-04": 2, "2026-12-03": 100 };
  check("clicks in the last 7 days include today and exclude day 8", clicksInLastDays(daily, 7, now) === 5);
}

// ---- Phase 2: first touch before signup, click ids ---------------------------------

{
  const t0 = Date.parse("2026-12-01T10:00:00Z");
  const tiktok: ArrivalProposal = { kind: "link", id: "tiktok-bio", at: t0 };
  const insta: ArrivalProposal = { kind: "link", id: "insta-story", at: t0 + 86_400_000 };

  let list = addPendingArrival([], tiktok);
  list = addPendingArrival(list, insta);
  check("a later link before signup doesn't replace the first", list[0].id === "tiktok-bio" && list.length === 2);
  check(
    "the same link opened again within 30 minutes is not a new arrival",
    addPendingArrival(list, { ...insta, at: (insta.at ?? 0) + 60_000 }).length === 2,
  );
  check(
    "the same link a day later is a new arrival",
    addPendingArrival(list, { ...insta, at: (insta.at ?? 0) + 86_400_000 }).length === 3,
  );
  let many: ArrivalProposal[] = [];
  for (let i = 0; i < 20; i++) many = addPendingArrival(many, { kind: "link", id: `l${i}`, at: t0 + i * 86_400_000 });
  check(
    "the parked list is capped but always keeps the very first arrival",
    many.length === MAX_PENDING_ARRIVALS && many[0].id === "l0" && many[many.length - 1].id === "l19",
  );

  // The server folds them oldest first: the first becomes the first touch.
  let profile = emptyAcquisitionProfile();
  for (const p of [tiktok, insta]) {
    const record = normalizeArrival(p, t0 + 2 * 86_400_000);
    if (record) profile = mergeArrival(profile, record);
  }
  check(
    "replaying the parked list oldest-first credits the first link as first touch",
    profile.first?.token === "link:tiktok-bio" && profile.latest?.token === "link:insta-story",
  );

  const now = Date.now();
  check(
    "a client arrival time from last week is kept",
    normalizeArrival({ kind: "link", id: "x", at: now - 7 * 86_400_000 }, now)?.at === now - 7 * 86_400_000,
  );
  check(
    "an absurdly old client arrival time becomes now",
    normalizeArrival({ kind: "link", id: "x", at: now - MAX_ARRIVAL_AGE_MS - 1 }, now)?.at === now,
  );
  check(
    "a future client arrival time becomes now",
    normalizeArrival({ kind: "link", id: "x", at: now + 3_600_000 }, now)?.at === now,
  );

  const ids = clickIdsFromUrl("?ttclid=abc&fbclid=F1&utm_source=x&foo=bar&GCLID=G1");
  check(
    "click ids are read from the landing URL (any case), nothing else",
    ids?.ttclid === "abc" && ids?.fbclid === "F1" && ids?.gclid === "G1" && Object.keys(ids).length === 3,
    JSON.stringify(ids),
  );
  check("no click ids on a plain landing", clickIdsFromUrl("?lt=x") === null);
  const cleaned = normalizeClickIds({ ttclid: "ok", evil: "x", gclid: "has space", fbclid: "y".repeat(600) });
  check(
    "the server keeps only known, sane click ids",
    JSON.stringify(cleaned) === JSON.stringify({ ttclid: "ok" }),
    JSON.stringify(cleaned),
  );
  check("no usable click ids → null", normalizeClickIds({ evil: "x" }) === null);
}

// ---- Clicks: link previews and bots are not people -------------------------------

{
  const previews: [string, string][] = [
    ["Facebook / Instagram preview", "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)"],
    ["iMessage preview", "Mozilla/5.0 (Macintosh) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0"],
    ["WhatsApp preview", "WhatsApp/2.23.20.0 A"],
    ["Slack unfurl", "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)"],
    ["Telegram preview", "TelegramBot (like TwitterBot)"],
    ["Discord preview", "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)"],
    ["TikTok crawler", "Mozilla/5.0 (compatible; TikTokSpider; ttspider-feedback@tiktok.com)"],
    ["LinkedIn preview", "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)"],
    ["Pinterest", "Pinterestbot/1.0 (+http://www.pinterest.com/bot.html)"],
    ["Googlebot", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"],
    ["curl", "curl/8.4.0"],
    ["no user agent", ""],
  ];
  for (const [name, ua] of previews) check(`not counted as a click: ${name}`, isBot(ua), ua);

  const people: [string, string][] = [
    ["Safari iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"],
    ["Chrome Android", "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36"],
    ["Instagram in-app browser", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.0 (iPhone15,2; iOS 17_5; de_DE)"],
    ["TikTok in-app browser", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_34.5.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/de Region/DE"],
    ["Facebook in-app browser", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/460.0]"],
    ["Firefox desktop", "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:126.0) Gecko/20100101 Firefox/126.0"],
  ];
  for (const [name, ua] of people) check(`counted as a click: ${name}`, !isBot(ua), ua);
}

// ---- Phase 3: channels report ---------------------------------------------------
{
  const DAY = 86_400_000;
  const NOW = Date.parse("2026-06-30T12:00:00Z");
  const from = NOW - 90 * DAY;
  const links = [
    { slug: "tiktok-bio", label: "TikTok bio", channel: "tiktok" as const, campaign: "spring" },
    { slug: "ig-anna", label: "Instagram · Anna", channel: "instagram" as const, campaign: null },
  ];
  const arr = (kind: ChannelArrival["kind"], id: string, at: number, extra: Partial<ChannelArrival> = {}): ChannelArrival => ({
    token: `${kind}:${id}`,
    kind,
    id,
    source: null,
    campaign: null,
    at,
    ...extra,
  });
  const acct = (uid: string, over: Partial<ChannelAccountFacts>): ChannelAccountFacts => ({
    uid,
    createdAt: null,
    country: "DE",
    first: null,
    latest: null,
    firstBookAt: null,
    money: [],
    ...over,
  });
  const base: ChannelReportQuery = { from, to: NOW, model: "first", window: 30, audience: "new", groupBy: "channel", country: null };
  const t0 = NOW - 60 * DAY; // mature for a 30-day window
  const accounts: ChannelAccountFacts[] = [
    // TikTok via tracked link: book on day 2, bought on day 10, refund later inside window.
    acct("a", {
      createdAt: t0 + 1000,
      first: arr("link", "tiktok-bio", t0),
      latest: arr("link", "ig-anna", t0 + 40 * DAY),
      firstBookAt: t0 + 2 * DAY,
      money: [
        { at: t0 + 10 * DAY, amountUsd: 30, kind: "printRevenue" },
        { at: t0 + 10 * DAY, amountUsd: -12, kind: "printCost" },
        { at: t0 + 12 * DAY, amountUsd: -5, kind: "refund" },
        // Outside the 30-day window: not counted.
        { at: t0 + 45 * DAY, amountUsd: 100, kind: "printRevenue" },
      ],
    }),
    // TikTok via a UTM link (utm_source=tiktok) — same row as the tracked link.
    acct("b", { createdAt: t0, first: arr("utm", "tiktok", t0, { source: "TikTok", campaign: "spring" }) }),
    // Unknown UTM source keeps its own row.
    acct("c", { createdAt: t0, first: arr("utm", "mybloggy", t0, { source: "mybloggy" }) }),
    // No arrival at all: direct, dated by signup.
    acct("d", { createdAt: t0 }),
    // Arrived 5 days ago: in the cohort, not yet mature.
    acct("e", { createdAt: NOW - 5 * DAY, first: arr("link", "tiktok-bio", NOW - 5 * DAY), firstBookAt: NOW - 4 * DAY }),
    // Arrived before the period: out.
    acct("f", { createdAt: NOW - 200 * DAY, first: arr("link", "tiktok-bio", NOW - 200 * DAY) }),
    // A customer coming back: signed up long ago, latest touch in the period.
    acct("g", { createdAt: NOW - 300 * DAY, first: arr("qr", "flyer", NOW - 300 * DAY), latest: arr("link", "ig-anna", t0) }),
    // US account, for the market filter.
    acct("h", { createdAt: t0, country: "US", first: arr("link", "ig-anna", t0) }),
  ];
  const clicks = {
    linkDaily: { "tiktok-bio": { "2026-05-01": 40, "2026-01-01": 999 }, "ig-anna": { "2026-05-02": 10 } },
    qrDaily: { flyer: { "2026-05-03": 7 } },
    qrNames: { flyer: "Flyer" },
  };
  const run = (q: Partial<ChannelReportQuery>) =>
    computeChannelReport({ query: { ...base, ...q }, accounts, links, clicks, now: NOW });

  const r = run({});
  const row = (key: string, rep = r) => rep.rows.find((x) => x.key === key);
  const tiktok = row("ch:tiktok");
  check("channels: tracked link and utm_source=tiktok land in one TikTok row", tiktok?.accounts === 3, JSON.stringify(tiktok));
  check("channels: that row is marked as links + UTM", tiktok?.type === "mixed");
  check("channels: unknown UTM source keeps its own row", row("utm:mybloggy")?.accounts === 1);
  check("channels: no arrival counts as direct", row("direct")?.accounts === 1);
  check("channels: arrivals before the period are left out", r.totals.accounts === 6, String(r.totals.accounts));
  check("channels: 'new' leaves out returning customers", !r.rows.some((x) => x.key === "ch:instagram" && x.accounts > 1));
  check("channels: recent arrivals are maturing, not in the rates", r.maturing === 1 && tiktok?.matureAccounts === 2);
  check("channels: book within window counts", tiktok?.madeBook === 1 && tiktok?.rates.madeBookPct === 50);
  check("channels: revenue counts refunds, not money after the window", tiktok?.revenueUsd === 25, String(tiktok?.revenueUsd));
  check("channels: contribution includes costs", tiktok?.contributionUsd === 13, String(tiktok?.contributionUsd));
  check("channels: bought = a positive customer payment", tiktok?.bought === 1);
  check("channels: clicks only inside the period", tiktok?.clicks === 40, String(tiktok?.clicks));
  check("channels: accounts per 100 clicks", tiktok?.rates.accountsPer100Clicks === 7.5);
  check("channels: QR scans appear even without accounts", row("qr")?.clicks === 7 && row("qr")?.accounts === 0);
  check("channels: small rows are flagged", tiktok?.fewData === true);

  const ret = run({ audience: "returning", model: "latest" });
  check("channels: returning + last touch credits the comeback link", row("ch:instagram", ret)?.accounts === 2 && ret.totals.accounts === 2);

  const us = run({ country: "US" });
  check("channels: market filter", us.totals.accounts === 1 && row("ch:instagram", us)?.accounts === 1);

  const byLink = run({ groupBy: "link" });
  check("channels: by link uses the link's name", row("link:tiktok-bio", byLink)?.label === "TikTok bio");
  const byCampaign = run({ groupBy: "campaign" });
  check(
    "channels: by campaign joins a link's campaign with the same utm_campaign",
    row("cp:spring", byCampaign)?.accounts === 3,
    JSON.stringify(byCampaign.rows.map((x) => [x.key, x.accounts])),
  );
  check(
    "channels: a deleted link still gets a row",
    channelRowFor(arr("link", "gone", 0), "link", new Map()).label.includes("gone"),
  );
  const series = r.series.reduce((n, p) => n + Object.values(p.accounts).reduce((a, b) => a + b, 0), 0);
  check("channels: daily series adds up to the accounts", series === r.totals.accounts, `${series} vs ${r.totals.accounts}`);
}

// ---- Who clicks: cookieless per-dimension counts ---------------------------------

{
  const IPHONE_TIKTOK =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_34.1.0 BytedanceWebview/d8a21c6";
  const IG =
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36 Instagram 330.0.0.40.92 Android";
  const FB = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) Mobile/15E148 [FBAN/FBIOS;FBAV/460.0]";
  const DESKTOP =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
  check("in-app: TikTok", inAppBrowser(IPHONE_TIKTOK) === "tiktok");
  check("in-app: Instagram", inAppBrowser(IG) === "instagram");
  check("in-app: Facebook", inAppBrowser(FB) === "facebook");
  check("in-app: a normal browser is none", inAppBrowser(DESKTOP) === "none" && inAppBrowser(null) === "none");

  check("referrer: none without a header", referrerFamily(null) === "none" && referrerFamily("not a url") === "none");
  check("referrer: TikTok", referrerFamily("https://www.tiktok.com/@shop") === "tiktok");
  check("referrer: Google in any country", referrerFamily("https://www.google.de/") === "google");
  check("referrer: link-in-bio pages", referrerFamily("https://linktr.ee/anna") === "linktree");
  check("referrer: t.co is X", referrerFamily("https://t.co/abc") === "twitter");
  check("referrer: our own site", referrerFamily("https://www.childbooks.test/pricing", "childbooks.test") === "site");
  check("referrer: anything else is other", referrerFamily("https://someblog.example/post") === "other");
  check("referrer: only the host family is kept, never the path", !referrerFamily("https://someblog.example/anna-mueller").includes("anna"));

  check("language: primary subtag", primaryLanguage("de-AT,de;q=0.9,en;q=0.8") === "de");
  check("language: garbage is other", primaryLanguage("*") === "other" && primaryLanguage(null) === "other");

  const noonUtc = Date.parse("2026-01-15T12:00:00Z");
  check("local hour: Germany is UTC+1 in January", localHour(noonUtc, "DE") === "13", localHour(noonUtc, "DE"));
  check("local hour: unknown country falls back to UTC", localHour(noonUtc, null) === "12");

  const dims = clickDimensions(
    { userAgent: IPHONE_TIKTOK, acceptLanguage: "de-DE", referer: null, country: "de" },
    noonUtc,
  );
  check(
    "dimensions: one click becomes country, device, OS, app, referrer, hour, language",
    dims.country === "DE" && dims.device === "mobile" && dims.os === "ios" && dims.app === "tiktok" &&
      dims.referrer === "none" && dims.hour === "13" && dims.lang === "de",
    JSON.stringify(dims),
  );
  const unknown = clickDimensions({ userAgent: "", acceptLanguage: null, referer: null, country: "XX-bad" }, noonUtc);
  check("dimensions: a bad country header is unknown, hour in UTC", unknown.hour === "12" && unknown.country !== "XX-bad", JSON.stringify(unknown));
  check(
    "dimensions: nothing that identifies a person (no IP, no UA string)",
    !Object.values(dims).some((v) => v.length > 16),
  );

  const stored = normalizeClickBreakdown({ country: { DE: 3, AT: -1, US: "x" }, device: { mobile: 2 }, evil: { a: 1 } });
  check(
    "breakdown: stored maps are read defensively",
    stored.country.DE === 3 && !("AT" in stored.country) && !("US" in stored.country) && !("evil" in stored),
  );
  const sum = addClickBreakdown(addClickBreakdown(emptyClickBreakdown(), stored), stored);
  check("breakdown: days add up", sum.country.DE === 6 && sum.device.mobile === 4);
}

// ---- Channels: custom channels, spend, visitors, guest books ----------------------

{
  check("channel ids: built-ins stay valid", isValidChannelId("tiktok") && isValidChannelId("other"));
  check("channel ids: names become ids", normalizeChannelId("Book Fair 2026!") === "book-fair-2026", normalizeChannelId("Book Fair 2026!"));
  check("channel ids: junk is refused", !isValidChannelId("A") && !isValidChannelId("-x") && !isValidChannelId("a b"));
  const medium = LINK_CHANNEL_MEDIUMS[0].id;
  const custom = normalizeCustomChannels([
    { id: "book-fair", label: "Book fair", medium },
    { id: "tiktok", label: "Shadow TikTok", medium }, // can't shadow a built-in
    { id: "book-fair", label: "Duplicate", medium },
    { id: "BAD ID", label: "x", medium },
  ]);
  check("custom channels: valid, unique, never shadowing a built-in", custom.length === 1 && custom[0].label === "Book fair", JSON.stringify(custom));
  check("custom channels: listed after the built-ins", allLinkChannels(custom).at(-1)?.id === "book-fair");
  check("custom channels: a removed one still resolves", linkChannel("gone-channel", []).label === "gone-channel");
  const utm = linkUtm({ slug: "fair-flyer", channel: "book-fair", campaign: null }, custom);
  check("custom channels: links send the channel as utm_source and its medium", utm.utm_source === "book-fair" && utm.utm_medium === medium, JSON.stringify(utm));

  check("spend: the whole entry inside the period", overlapShare({ fromDay: "2026-05-01", toDay: "2026-05-31" }, "2026-04-01", "2026-06-30") === 1);
  check("spend: half a month overlapping", Math.abs(overlapShare({ fromDay: "2026-04-01", toDay: "2026-04-30" }, "2026-04-16", "2026-06-30") - 0.5) < 1e-9);
  check("spend: no overlap", overlapShare({ fromDay: "2026-01-01", toDay: "2026-01-31" }, "2026-04-01", "2026-06-30") === 0);
  check("spend: a reversed entry is refused", !adSpendInputSchema.safeParse({ channel: "tiktok", fromDay: "2026-05-02", toDay: "2026-05-01", amountUsd: 5 }).success);
  check("spend: amounts round to cents", normalizeAdSpendEntry({ channel: "tiktok", fromDay: "2026-05-01", toDay: "2026-05-01", amountUsd: 10.005 }, "x")?.amountUsd === 10.01);

  const DAY = 86_400_000;
  const NOW = Date.parse("2026-06-30T12:00:00Z");
  const t0 = NOW - 60 * DAY;
  const links = [
    { slug: "tiktok-bio", label: "TikTok bio", channel: "tiktok", campaign: "spring" },
    { slug: "fair", label: "Fair flyer", channel: "book-fair", campaign: null },
  ];
  const acct = (uid: string, slug: string, contribution: number): ChannelAccountFacts => ({
    uid,
    createdAt: t0,
    country: "DE",
    first: { token: `link:${slug}`, kind: "link", id: slug, source: null, campaign: null, at: t0 },
    latest: null,
    firstBookAt: null,
    money: contribution ? [{ at: t0 + DAY, amountUsd: contribution, kind: "printRevenue" }] : [],
  });
  const report = computeChannelReport({
    query: { from: NOW - 90 * DAY, to: NOW, model: "first", window: 30, audience: "new", groupBy: "channel", country: null },
    accounts: [acct("a", "tiktok-bio", 60), acct("b", "tiktok-bio", 0), acct("c", "fair", 0)],
    links,
    clicks: {
      linkDaily: { "tiktok-bio": { "2026-05-01": 40 }, fair: { "2026-05-01": 5 } },
      linkUniqueDaily: { "tiktok-bio": { "2026-05-01": 31 } },
      linkDays: {
        "tiktok-bio": [{ day: "2026-05-01", clicks: 30, unique: 25, dims: { ...emptyClickBreakdown(), country: { DE: 30 } } }],
      },
      tokenDaily: {
        "link:tiktok-bio": { "2026-05-01": { guestBooksFirst: 4, guestBooksLatest: 1 }, "2025-01-01": { guestBooksFirst: 99 } },
        "utm:tiktok": { "2026-05-02": { guestBooksFirst: 2 } },
      },
      qrDaily: { flyer: { "2026-05-03": 7 } },
      qrUniqueDaily: { flyer: { "2026-05-03": 5 } },
      qrDays: { flyer: [{ day: "2026-05-03", clicks: 7, unique: 5, dims: { ...emptyClickBreakdown(), country: { AT: 7 } } }] },
      qrNames: { flyer: "Flyer" },
    },
    spend: [
      { id: "s1", channel: "tiktok", campaign: null, fromDay: "2026-05-01", toDay: "2026-05-31", amountUsd: 40 },
      { id: "s2", channel: "nowhere-yet", campaign: null, fromDay: "2026-05-01", toDay: "2026-05-31", amountUsd: 10 },
    ],
    channels: custom,
    now: NOW,
  });
  const tt = report.rows.find((r) => r.key === "ch:tiktok");
  const fair = report.rows.find((r) => r.key === "ch:book-fair");
  check("report: a custom channel gets its own named row", fair?.accounts === 1 && fair.label === "Book fair", JSON.stringify(fair));
  check("report: unique visitors per row", tt?.uniqueVisitors === 31, String(tt?.uniqueVisitors));
  check("report: guest books by first touch, link and UTM together, only in the period", tt?.guestBooks === 6, String(tt?.guestBooks));
  check("report: spend lands on its channel", tt?.spendUsd === 40, String(tt?.spendUsd));
  check("report: cost per account", tt?.rates.costPerAccountUsd === 20, String(tt?.rates.costPerAccountUsd));
  check("report: return on spend = contribution / spend", tt?.rates.returnOnSpend === 1.5, String(tt?.rates.returnOnSpend));
  check("report: a channel with no links still shows its spend", report.rows.some((r) => r.spendUsd === 10) || report.spendUnassignedUsd === 10);
  check("report: total spend", report.totals.spendUsd === 50, String(report.totals.spendUsd));
  check(
    "report: total accounts per click only count accounts from rows with clicks",
    report.totals.rates.accountsPer100Clicks === Math.round((3 / 52) * 1000) / 10,
    String(report.totals.rates.accountsPer100Clicks),
  );
  const qrRow = report.rows.find((r) => r.key === "qr");
  check("report: QR scans have visitors and their own breakdown", qrRow?.uniqueVisitors === 5 && report.clickBreakdowns.qr?.country.AT === 7, JSON.stringify(qrRow));
  check("report: QR scans join the total breakdown", report.clickBreakdowns.total.country.AT === 7);
  check("report: breakdowns per row and in total", report.clickBreakdowns["ch:tiktok"]?.country.DE === 30 && report.clickBreakdowns.total.country.DE === 30);
  check("report: clicks from before breakdowns existed are counted as such", report.clicksWithoutBreakdown === 15, String(report.clicksWithoutBreakdown));
}

// ---- Arrivals stay in memory until consent ----------------------------------------

{
  const store = new Map<string, string>();
  const fake = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  };
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
  Object.defineProperty(globalThis, "sessionStorage", { value: { ...fake, getItem: () => null }, configurable: true });

  const t = Date.now();
  rememberArrival({ kind: "link", id: "tiktok-bio", at: t - 60_000 }, false);
  check("no consent: the arrival is not written to the device", store.size === 0, JSON.stringify([...store.keys()]));
  check("no consent: it is still there for this page view", pendingArrivals().length === 1);
  check("no consent: a guest's book is still counted under it", guestArrivalSummary()?.first === "link:tiktok-bio");

  rememberArrival({ kind: "qr", id: "flyer", at: t }, true, true);
  check("an offer arrival is stored even without consent, so the coupon isn't lost", store.size > 0);

  setArrivalStorageAllowed(false, true);
  const kept = JSON.parse(store.get([...store.keys()].find((k) => k.includes("list")) ?? [...store.keys()][0]) ?? "[]");
  check(
    "declining consent keeps only the offer arrival on the device",
    Array.isArray(kept) ? kept.length === 1 && kept[0].id === "flyer" : kept.id === "flyer",
    JSON.stringify(kept),
  );

  setArrivalStorageAllowed(true, true);
  const all = pendingArrivals().map((p) => p.id);
  check("consent: memory arrivals are written, first touch kept first", all.join(",") === "tiktok-bio,flyer", all.join(","));
  check("consent: nothing left only in memory", JSON.stringify([...store.values()]).includes("tiktok-bio"));
  store.clear();
}

// ---- Middleware: the hops are never locale-rewritten ----------------------------

{
  // Read back from the shipped file, like `locale-invariants.ts` does: Next
  // only accepts a literal there, so the literal is the thing to test.
  const file = join(process.cwd(), "books-frontend", "src", "middleware.ts");
  const matcher = existsSync(file)
    ? /matcher:\s*\[\s*"((?:[^"\\]|\\.)*)"/.exec(readFileSync(file, "utf8"))?.[1]
    : undefined;
  check("middleware matcher found (run from the repo root)", matcher !== undefined, file);
  if (matcher) {
    const pattern = new RegExp(`^${matcher.replace(/\\\\/g, "\\")}$`);
    const cases: [string, boolean][] = [
      ["/q/abc-123", false],
      ["/q", false],
      ["/go/tiktok-bio", false],
      ["/go", false],
      ["/goals", true],
      ["/questions", true],
      ["/", true],
    ];
    const wrong = cases
      .filter(([path, shouldRun]) => pattern.test(path) !== shouldRun)
      .map(([path, shouldRun]) => `${path} should ${shouldRun ? "" : "not "}be matched`);
    check("middleware leaves /q/ and /go/ alone and still runs on pages", wrong.length === 0, wrong.join("; "));
  }
}

// ---- Report -------------------------------------------------------------------

for (const name of checks) console.log(`  ✓ ${name}`);
if (failures.length) {
  console.log("");
  for (const failure of failures) console.log(`  ✗ ${failure}`);
  console.log(`\n${failures.length} failed, ${checks.length} passed`);
  process.exitCode = 1;
} else {
  console.log(`\nAll ${checks.length} passed`);
}
