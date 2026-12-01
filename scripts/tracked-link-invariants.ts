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
  const stored = normalizeTrackedLink({ label: "x", channel: "myspace", destination: "//evil" }, "doc-id");
  check(
    "a malformed stored link is read defensively",
    stored?.slug === "doc-id" && stored.channel === "other" && stored.destination === "/" && stored.status === "active",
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
