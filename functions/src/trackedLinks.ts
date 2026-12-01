/**
 * Tracked marketing links: the public `/go/{slug}` hop and the admin registry.
 *
 * The model and every rule that matters (slug folding, destination safety, what
 * the redirect carries) live in `core/config/trackedLinks.ts` so the admin UI and
 * `yarn check:tracked-links` use the same code. This file only stores, counts
 * and serves.
 *
 * Storage:
 *   - `trackedLinks/{slug}` — the link. The slug is the document id, which makes
 *     uniqueness a `create()` and immutability a matter of never writing a new id.
 *   - `trackedLinkClicks/{slug}` — counters, kept apart from the link so a busy
 *     link's click increments never contend with an admin editing its label.
 *
 * The click is anonymous telemetry, exactly like a QR scan. The arrival it
 * becomes is recorded by the existing `/account/arrival` path once the visitor
 * has an identity (`?lt={slug}` → `link:{slug}`).
 */
import express, { type Express, type Request, type Response } from "express";
import { getFirestore } from "firebase-admin/firestore";
import { ZodError } from "zod";
import { ensureAdmin } from "./storage";
import { getCouponsConfig, getQrCodesConfig, getSeoConfig, saveCouponsConfig } from "./appConfig";
import type { PermissionedRequest } from "./permissions";
import { hasPermission } from "../../books-frontend/src/core/config/permissions";
import { couponSummary } from "../../books-frontend/src/core/config/coupons";
import { renderQrCode } from "./qrcode";
import { isBot } from "../../books-frontend/src/core/analytics/bots";
import type { AuthedRequest } from "./auth";
import {
  MAX_TRACKED_LINKS,
  linkRedirectTarget,
  linkShortUrl,
  linkSlugProblem,
  normalizeLinkDestination,
  normalizeLinkSlug,
  normalizeTrackedLink,
  suggestLinkSlug,
  trackedLinkCreateSchema,
  trackedLinkUpdateSchema,
  customLinkChannelsSchema,
  isLinkChannelId,
  normalizeCustomChannels,
  type LinkChannel,
  type LinkCouponOption,
  type LinkCouponsResponse,
  type TrackedLink,
  type TrackedLinkAccountStats,
  type TrackedLinkClickStats,
  type TrackedLinkListResponse,
} from "../../books-frontend/src/core/config/trackedLinks";
import { arrivalToken, normalizeArrivalId } from "../../books-frontend/src/core/profile/acquisition";
import { arrivalCounters } from "./acquisition";
import { arrivalHasOffer, countLinkClick, readClickDetail, withOfferFlag, type ClickInput } from "./linkClicks";

const LINKS = "trackedLinks";
const CLICKS = "trackedLinkClicks";

function db() {
  ensureAdmin();
  return getFirestore();
}

// ---- Custom channels -------------------------------------------------------------

const CHANNELS_DOC = "trackedLinkSettings/channels";
let channelsCache: { at: number; value: LinkChannel[] } | null = null;

/** Admin-added channels. Cached briefly: every click reads them for the UTM medium. */
export async function customChannels(): Promise<LinkChannel[]> {
  if (channelsCache && Date.now() - channelsCache.at < 60_000) return channelsCache.value;
  let value: LinkChannel[] = [];
  try {
    value = normalizeCustomChannels((await db().doc(CHANNELS_DOC).get()).get("channels"));
  } catch {
    value = channelsCache?.value ?? [];
  }
  channelsCache = { at: Date.now(), value };
  return value;
}

async function saveCustomChannels(raw: unknown): Promise<LinkChannel[]> {
  const list = customLinkChannelsSchema.parse(raw);
  await db().doc(CHANNELS_DOC).set({ channels: list, updatedAt: Date.now() });
  channelsCache = null;
  return customChannels();
}

async function assertKnownChannel(channel: string): Promise<void> {
  if (isLinkChannelId(channel)) return;
  if ((await customChannels()).some((c) => c.id === channel)) return;
  throw new UserError("That channel isn't available any more. Pick another one.");
}

// ---- Public hop ------------------------------------------------------------------

/**
 * Resolve `/go/{slug}` to a site-relative destination, counting the click.
 *
 * An archived link still resolves: it was published somewhere, and the promise
 * is that published links keep working. An unknown slug resolves to null and
 * the caller sends the visitor home — no `lt`, because a token for a link that
 * doesn't exist would be attribution to nothing.
 */
export async function resolveLinkClick(
  rawSlug: string,
  query: URLSearchParams,
  click: ClickInput,
): Promise<string | null> {
  const slug = normalizeLinkSlug(rawSlug);
  if (!slug) return null;
  try {
    const snap = await db().doc(`${LINKS}/${slug}`).get();
    const link = snap.exists ? normalizeTrackedLink(snap.data(), slug) : null;
    if (!link) return null;
    // Bots and link previews are redirected like anyone else but not counted:
    // every share in TikTok, WhatsApp or Slack fetches the link once for its
    // preview card. Awaited for the same reason as QR scans: a function may
    // freeze once the response is sent, and fire-and-forget would drop clicks.
    const [, offer] = await Promise.all([
      isBot(click.userAgent) ? Promise.resolve() : countLinkClick(link.slug, click),
      arrivalHasOffer(arrivalToken("link", link.slug)),
    ]);
    const target = linkRedirectTarget(link, query, await customChannels());
    // A coupon waits for people arriving this way: tell the site, which may then
    // keep the arrival without waiting for the consent banner (see
    // platform/acquisition).
    return offer ? withOfferFlag(target) : target;
  } catch (err) {
    console.warn("[trackedLinks] could not resolve", rawSlug, err);
    return null;
  }
}

/**
 * `GET /go/:slug`. Registered before every auth guard: whoever clicks a link in
 * a TikTok bio has no session. Reached through Next.js `app/go/[slug]/route.ts`
 * on the site origin. 302, never 301 — the destination may change after the
 * link is posted, and a permanent redirect would be cached forever.
 */
/**
 * What the site's `/go` route forwards about the click (see
 * `app/go/[slug]/route.ts`). With `trust proxy` on, `req.ip` is the visitor's
 * address from the forwarded chain; it only ever feeds the in-memory daily hash.
 */
function clickInputFrom(req: Request): ClickInput {
  const header = (name: string) => req.get(name) ?? null;
  return {
    userAgent: header("user-agent"),
    acceptLanguage: header("accept-language"),
    referer: header("x-visitor-referer") ?? header("referer"),
    country: header("x-visitor-country") ?? header("x-vercel-ip-country") ?? header("cf-ipcountry"),
    ip: req.ip ?? null,
  };
}

export function registerLinkRedirectRoute(app: Express): void {
  app.get("/go/:slug", async (req: Request, res: Response) => {
    let destination = "/";
    try {
      const query = new URLSearchParams(req.originalUrl.split("?")[1] ?? "");
      // The site's `/go` route forwards the visitor's user agent; a request
      // without one is not a browser and is redirected without being counted.
      destination = (await resolveLinkClick(req.params.slug ?? "", query, clickInputFrom(req))) ?? "/";
    } catch {
      /* fall through to the homepage */
    }
    // Never cached: a cached redirect is a click nobody counts, and the
    // destination may change after the link is posted.
    res.set("Cache-Control", "no-store");
    res.redirect(302, destination);
  });
}

// ---- Registry ---------------------------------------------------------------------

export async function listLinks(): Promise<TrackedLink[]> {
  const snap = await db().collection(LINKS).orderBy("createdAt", "desc").limit(MAX_TRACKED_LINKS).get();
  return snap.docs
    .map((doc) => normalizeTrackedLink(doc.data(), doc.id))
    .filter((link): link is TrackedLink => link !== null);
}

export async function clickStats(slugs: string[]): Promise<Record<string, TrackedLinkClickStats>> {
  const out: Record<string, TrackedLinkClickStats> = {};
  for (const slug of slugs) out[slug] = { slug, clicks: 0, lastClickAt: 0, daily: {}, uniqueDaily: {} };
  if (slugs.length === 0) return out;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  try {
    // getAll in chunks: one round trip per 300 links instead of one per link.
    for (let i = 0; i < slugs.length; i += 300) {
      const chunk = slugs.slice(i, i + 300);
      const snaps = await db().getAll(...chunk.map((slug) => db().doc(`${CLICKS}/${slug}`)));
      snaps.forEach((snap, j) => {
        if (!snap.exists) return;
        const daily = (snap.get("daily") ?? {}) as Record<string, unknown>;
        out[chunk[j]] = {
          slug: chunk[j],
          clicks: n(snap.get("clicks")),
          lastClickAt: n(snap.get("lastClickAt")),
          daily: Object.fromEntries(Object.entries(daily).map(([day, count]) => [day, n(count)])),
          uniqueDaily: Object.fromEntries(
            Object.entries((snap.get("uniqueDaily") ?? {}) as Record<string, unknown>).map(([day, count]) => [day, n(count)]),
          ),
        };
      });
    }
  } catch (err) {
    // A stats failure leaves the list without counts, which is fine.
    console.warn("[trackedLinks] click stats failed", err);
  }
  return out;
}

/**
 * Accounts per link, first touch and any touch, from the per-token counters
 * that `recordArrival` maintains (`arrivalCounters`). One document read per
 * link instead of a scan of every user on every page load. Accounts on the
 * admin exclusion list are never counted.
 */
async function accountStats(slugs: string[]): Promise<Map<string, TrackedLinkAccountStats>> {
  const bySlug = new Map<string, TrackedLinkAccountStats>();
  try {
    const counters = await arrivalCounters(slugs.map((slug) => arrivalToken("link", slug)));
    for (const slug of slugs) {
      const c = counters.get(arrivalToken("link", slug));
      if (c) bySlug.set(slug, { firstTouch: c.firstTouch, anyTouch: c.anyTouch, guestBooks: c.guestBooks });
    }
  } catch (err) {
    console.warn("[trackedLinks] account counters failed", err);
  }
  return bySlug;
}

async function siteUrl(): Promise<string> {
  try {
    return ((await getSeoConfig()).siteUrl ?? "").replace(/\/+$/, "");
  } catch {
    return "";
  }
}

async function listResponse(): Promise<TrackedLinkListResponse> {
  const [links, site, channels] = await Promise.all([listLinks(), siteUrl(), customChannels()]);
  const slugs = links.map((l) => l.slug);
  const [clicks, accounts] = await Promise.all([clickStats(slugs), accountStats(slugs)]);
  return {
    siteUrl: site,
    channels,
    accountsCapped: false,
    links: links.map((link) => ({
      ...link,
      shortUrl: linkShortUrl(site, link.slug),
      clicks: clicks[link.slug] ?? { slug: link.slug, clicks: 0, lastClickAt: 0, daily: {}, uniqueDaily: {} },
      accounts: accounts.get(link.slug) ?? { firstTouch: 0, anyTouch: 0, guestBooks: 0 },
    })),
  };
}

/** QR ids, folded the way arrival ids are, so a link can't shadow a code's name. */
async function qrIds(): Promise<Set<string>> {
  try {
    return new Set((await getQrCodesConfig()).codes.map((c) => normalizeArrivalId(c.id)));
  } catch {
    return new Set();
  }
}

class UserError extends Error {}

// ---- Coupons on a link -------------------------------------------------------------

async function linkCouponOptions(slug: string): Promise<LinkCouponOption[]> {
  const token = arrivalToken("link", slug);
  const config = await getCouponsConfig();
  return config.coupons
    .filter((c) => c.issuance === "autoGrant" && c.status !== "ended")
    .map((c) => {
      const targets = c.audience.arrivedVia;
      return {
        id: c.id,
        name: c.name,
        summary: couponSummary(c),
        status: c.status,
        linked: targets.includes(token),
        coversAllLinks: targets.length === 0 || targets.includes("link"),
        otherTargets: targets.filter((t) => t !== token),
      };
    });
}

/**
 * Make `couponId` the coupon for this link: add the link's token to its
 * audience and take it out of any other coupon that named it explicitly.
 *
 * Two refusals keep a click from quietly changing who gets a discount:
 *   - a coupon whose audience is empty (= everyone who arrived anyhow) is never
 *     narrowed to this one link;
 *   - a coupon that's ONLY for this link is never left with an empty audience,
 *     which would open it to every arrival.
 * Saved through `saveCouponsConfig`, so all the coupon rules still apply.
 */
async function setLinkCoupon(slug: string, couponId: string | null): Promise<void> {
  const token = arrivalToken("link", slug);
  const config = await getCouponsConfig();
  const coupons = config.coupons.map((c) => {
    if (c.issuance !== "autoGrant") return c;
    const targets = c.audience.arrivedVia;
    if (c.id === couponId) {
      if (targets.length === 0) {
        throw new UserError(`“${c.name}” is already for everyone who arrives through any link, including this one.`);
      }
      if (targets.includes(token)) return c;
      return { ...c, audience: { ...c.audience, arrivedVia: [...targets, token] } };
    }
    if (!targets.includes(token)) return c;
    const rest = targets.filter((t) => t !== token);
    if (rest.length === 0) {
      throw new UserError(
        `“${c.name}” is only for this link. Pause it in Marketing → Coupons instead; removing the link would give it to everyone.`,
      );
    }
    return { ...c, audience: { ...c.audience, arrivedVia: rest } };
  });
  if (couponId && !coupons.some((c) => c.id === couponId && c.issuance === "autoGrant")) {
    throw new UserError("That coupon doesn't exist or isn't an automatic one.");
  }
  await saveCouponsConfig({ ...config, coupons });
}

async function createLink(raw: unknown, actor: { uid: string; email: string | null }): Promise<TrackedLink> {
  const input = trackedLinkCreateSchema.parse(raw);
  await assertKnownChannel(input.channel);
  const site = await siteUrl();
  const destination = normalizeLinkDestination(input.destination, site);
  if (!destination.ok) throw new UserError(destination.problem);

  const explicit = input.slug?.trim() ? normalizeLinkSlug(input.slug) : "";
  if (input.slug?.trim()) {
    const problem = linkSlugProblem(explicit);
    if (problem) throw new UserError(problem);
  }
  const base = explicit || suggestLinkSlug(input.channel, input.label);
  const reserved = await qrIds();
  const now = Date.now();

  // An admin-chosen slug must be exactly that or fail; a suggested one gets a
  // numeric suffix until it's free (a second "TikTok bio" becomes tiktok-bio-2).
  const attempts = explicit ? [explicit] : [base, ...Array.from({ length: 49 }, (_, i) => `${base}-${i + 2}`)];
  for (const candidate of attempts) {
    const slug = normalizeLinkSlug(candidate);
    if (!slug || linkSlugProblem(slug)) continue;
    if (reserved.has(slug)) {
      if (explicit) throw new UserError(`“${slug}” is already used by a QR code. Pick another address.`);
      continue;
    }
    const link: TrackedLink = {
      slug,
      label: input.label.trim(),
      channel: input.channel,
      usage: input.usage,
      campaign: input.campaign?.trim() || null,
      destination: destination.path,
      note: input.note?.trim() || null,
      status: "active",
      createdAt: now,
      updatedAt: now,
      createdBy: actor,
    };
    try {
      await db().doc(`${LINKS}/${slug}`).create(link);
      return link;
    } catch (err) {
      const code = (err as { code?: number | string }).code;
      const exists = code === 6 || code === "already-exists" || /already exists/i.test(String(err));
      if (!exists) throw err;
      if (explicit) throw new UserError(`The address “${slug}” is already taken. Pick another one.`);
    }
  }
  throw new UserError("Couldn't find a free address for this link. Set one under Advanced.");
}

async function updateLink(rawSlug: string, raw: unknown): Promise<TrackedLink> {
  const slug = normalizeLinkSlug(rawSlug);
  const patch = trackedLinkUpdateSchema.parse(raw);
  if (patch.channel !== undefined) await assertKnownChannel(patch.channel);
  const ref = db().doc(`${LINKS}/${slug}`);
  const site = await siteUrl();
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.exists ? normalizeTrackedLink(snap.data(), slug) : null;
    if (!current) throw new UserError("That link doesn't exist.");
    const next: TrackedLink = { ...current, updatedAt: Date.now() };
    if (patch.label !== undefined) next.label = patch.label.trim();
    if (patch.channel !== undefined) next.channel = patch.channel;
    if (patch.usage !== undefined) next.usage = patch.usage;
    if (patch.campaign !== undefined) next.campaign = patch.campaign?.trim() || null;
    if (patch.note !== undefined) next.note = patch.note?.trim() || null;
    if (patch.destination !== undefined) {
      const destination = normalizeLinkDestination(patch.destination, site);
      if (!destination.ok) throw new UserError(destination.problem);
      next.destination = destination.path;
    }
    // `slug` and `createdBy` are carried from the stored doc, never from input.
    tx.set(ref, next);
    return next;
  });
}

async function setLinkStatus(rawSlug: string, status: TrackedLink["status"]): Promise<TrackedLink> {
  const slug = normalizeLinkSlug(rawSlug);
  const ref = db().doc(`${LINKS}/${slug}`);
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.exists ? normalizeTrackedLink(snap.data(), slug) : null;
    if (!current) throw new UserError("That link doesn't exist.");
    const next = { ...current, status, updatedAt: Date.now() };
    tx.set(ref, next);
    return next;
  });
}

function handleError(res: Response, err: unknown): void {
  if (err instanceof ZodError) {
    res.status(400).json({ error: { message: err.issues[0]?.message ?? "Some fields are invalid." } });
    return;
  }
  if (err instanceof UserError) {
    res.status(/doesn't exist/.test(err.message) ? 404 : 400).json({ error: { message: err.message } });
    return;
  }
  console.error("[trackedLinks]", err);
  res.status(500).json({ error: { message: "Something went wrong. Try again." } });
}

/**
 * Admin routes. Gated by `marketing.links` in `permissions.ts` (reads need
 * `read`, every write needs `write`).
 */
export function registerTrackedLinkAdminRoutes(app: Express): void {
  const json = express.json({ limit: "16kb" });

  // The admin-added channels (the built-ins are in code). Separate path so it
  // can't collide with `/admin/links/:slug`; gated by marketing.links too.
  app.get("/admin/link-channels", async (_req: Request, res: Response) => {
    try {
      res.json({ channels: await customChannels() });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/link-channels", json, async (req: Request, res: Response) => {
    try {
      const next = (req.body as { channels?: unknown })?.channels;
      // A channel still used by a link can't be removed: its links would lose
      // their name and UTM medium.
      const ids = new Set(Array.isArray(next) ? next.map((c) => (c as { id?: unknown })?.id) : []);
      const removed = (await customChannels()).filter((c) => !ids.has(c.id)).map((c) => c.id);
      if (removed.length > 0) {
        const used = (await listLinks()).filter((l) => removed.includes(l.channel));
        if (used.length > 0) {
          throw new UserError(
            `“${used[0].channel}” is still used by ${used.length} link${used.length === 1 ? "" : "s"} (e.g. “${used[0].label}”). Move them to another channel first.`,
          );
        }
      }
      res.json({ channels: await saveCustomChannels(next) });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get("/admin/links", async (_req: Request, res: Response) => {
    try {
      res.json(await listResponse());
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/admin/links", json, async (req: AuthedRequest, res: Response) => {
    try {
      const link = await createLink(req.body, {
        uid: req.uid ?? "unknown",
        email: typeof req.authToken?.email === "string" ? req.authToken.email : null,
      });
      res.json({ link, shortUrl: linkShortUrl(await siteUrl(), link.slug) });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/links/:slug", json, async (req: Request, res: Response) => {
    try {
      res.json({ link: await updateLink(req.params.slug ?? "", req.body) });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/admin/links/:slug/archive", async (req: Request, res: Response) => {
    try {
      res.json({ link: await setLinkStatus(req.params.slug ?? "", "archived") });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/admin/links/:slug/restore", async (req: Request, res: Response) => {
    try {
      res.json({ link: await setLinkStatus(req.params.slug ?? "", "active") });
    } catch (err) {
      handleError(res, err);
    }
  });

  // A plain, high-contrast QR of the short link, for print. Styled codes with
  // logos stay in Marketing → QR codes.
  // Who clicked one link: totals, unique visitors and the cookieless breakdowns.
  app.get("/admin/links/:slug/clicks", async (req: Request, res: Response) => {
    try {
      const slug = normalizeLinkSlug(req.params.slug ?? "");
      if (!slug) throw new UserError("Unknown link.");
      const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
      res.json(await readClickDetail(slug, days));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Automatic coupons for people arriving through this link.
  app.get("/admin/links/:slug/coupons", async (req: Request, res: Response) => {
    try {
      const slug = normalizeLinkSlug(req.params.slug ?? "");
      if (!slug) throw new UserError("Unknown link.");
      const admin = (req as PermissionedRequest).admin;
      res.json({
        options: await linkCouponOptions(slug),
        canEdit: !!admin && hasPermission(admin, "marketing.coupons", "write"),
      } satisfies LinkCouponsResponse);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Attach a coupon to this link (or detach with `couponId: null`). Changes a
  // coupon's audience, so it also needs coupon write access, not just links.
  app.put("/admin/links/:slug/coupon", json, async (req: Request, res: Response) => {
    try {
      const admin = (req as PermissionedRequest).admin;
      if (!admin || !hasPermission(admin, "marketing.coupons", "write")) {
        res.status(403).json({ error: { message: "Changing coupons needs write access to Marketing → Coupons." } });
        return;
      }
      const slug = normalizeLinkSlug(req.params.slug ?? "");
      if (!slug || !(await db().doc(`${LINKS}/${slug}`).get()).exists) throw new UserError("That link doesn't exist.");
      const raw = (req.body as { couponId?: unknown })?.couponId;
      const couponId = typeof raw === "string" && raw ? raw : null;
      await setLinkCoupon(slug, couponId);
      res.json({ options: await linkCouponOptions(slug), canEdit: true } satisfies LinkCouponsResponse);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get("/admin/links/:slug/qr", async (req: Request, res: Response) => {
    try {
      const slug = normalizeLinkSlug(req.params.slug ?? "");
      const snap = await db().doc(`${LINKS}/${slug}`).get();
      if (!snap.exists) throw new UserError("That link doesn't exist.");
      const site = await siteUrl();
      if (!site)
        throw new UserError("Set the site URL under Marketing → SEO first, so the QR code has an address to point to.");
      const format = req.query.format === "svg" ? "svg" : "png";
      const rendered = await renderQrCode({
        data: linkShortUrl(site, slug),
        format,
        errorCorrectionLevel: "M",
        margin: 4,
        scalePx: 1024,
        colorDark: "#000000",
        colorLight: "#ffffff",
        version: null,
        maskPattern: null,
        dotsStyle: "square",
        cornerSquareStyle: null,
        cornerDotStyle: null,
      });
      res.setHeader("Content-Type", rendered.contentType);
      res.setHeader("Content-Disposition", `attachment; filename="qr-${slug}.${rendered.format}"`);
      res.send(rendered.buffer);
    } catch (err) {
      handleError(res, err);
    }
  });
}
