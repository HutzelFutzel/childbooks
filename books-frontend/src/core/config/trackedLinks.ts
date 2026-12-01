/**
 * **Tracked links** — short links marketers hand out per channel, post or
 * partner, so an arrival can be traced back to where it came from.
 *
 * A tracked link is `{site}/go/{slug}`. The hop counts the click, forwards to the
 * link's destination on our own site and attaches `?lt={slug}` plus the UTM
 * triple, which the existing arrival pipeline (`platform/acquisition`,
 * `core/profile/acquisition`) already records as a `link:{slug}` token. Nothing
 * downstream is new: coupon audiences, campaign conditions and the user
 * document's first/latest arrival all work for links the moment they exist.
 *
 * ## Why a registry and not hand-made UTM links
 *
 * A hand-typed `?utm_source=TikTok` and `?utm_source=tiktok` are two channels in
 * every report. The registry fixes the vocabulary (channel ids from
 * {@link LINK_CHANNELS}), gives every link a human label, and makes the URL short
 * enough to put in a bio. It also means the destination can change after the
 * link is posted, exactly as a tracked QR code's can.
 *
 * ## Rules that keep published links working
 *
 *   - **The slug never changes.** It is the document id and the URL. Label,
 *     channel, campaign and destination are editable; the slug is not.
 *   - **Nothing is deleted.** A link is archived, and an archived link still
 *     redirects. A link in a two-year-old video description must not 404.
 *   - **Destinations are on our own site.** A free-form URL would make `/go/` an
 *     open redirect lending our domain to anyone.
 *   - **`/q/` is untouched.** QR codes keep their own registry and route. Link
 *     slugs may not collide with a QR id, so the two never mean different
 *     things for the same name.
 *
 * Pure module: no Firebase, no browser APIs. Shared by the backend, the admin UI
 * and `scripts/tracked-link-invariants.ts`.
 */
import { z } from "zod";
import { normalizeArrivalId } from "../profile/acquisition";

// ---- Channels ----------------------------------------------------------------

/**
 * Where a link is published. Fixed ids so every report groups the same way; the
 * label and the "where to paste it" tip are what the admin UI shows.
 *
 * `medium` is the UTM medium the link sends, following the common GA4 channel
 * grouping (`social`, `email`, `referral`, …) so the same visits also land in the
 * right bucket of any third-party analytics tool.
 */
export const BUILT_IN_LINK_CHANNEL_IDS = [
  "tiktok",
  "instagram",
  "youtube",
  "facebook",
  "pinterest",
  "whatsapp",
  "newsletter",
  "website",
  "podcast",
  "print",
  "other",
] as const;

export type BuiltInLinkChannelId = (typeof BUILT_IN_LINK_CHANNEL_IDS)[number];
/** Kept for callers that only list the built-ins. */
export const LINK_CHANNEL_IDS = BUILT_IN_LINK_CHANNEL_IDS;

/**
 * A channel id: one of the built-ins, or one an admin added (`snapchat`,
 * `kita-flyer`, …). Same alphabet as arrival ids, so it can be a `utm_source`.
 */
export type LinkChannelId = string;

export interface LinkChannel {
  id: LinkChannelId;
  label: string;
  medium: string;
  /** One or two sentences: where on this platform a clickable link can go. */
  whereToPaste: string;
}

export const LINK_CHANNELS: Record<BuiltInLinkChannelId, LinkChannel> = {
  tiktok: {
    id: "tiktok",
    label: "TikTok",
    medium: "social",
    whereToPaste:
      "Profile → Edit profile → Website. Links in video captions aren't clickable, so for a single video say “link in bio” and point the bio link at it for a while.",
  },
  instagram: {
    id: "instagram",
    label: "Instagram",
    medium: "social",
    whereToPaste:
      "Edit profile → Links, or a Link sticker in a Story. Links in post captions aren't clickable.",
  },
  youtube: {
    id: "youtube",
    label: "YouTube",
    medium: "social",
    whereToPaste: "The video description, a pinned comment, or Channel → Customization → Links.",
  },
  facebook: {
    id: "facebook",
    label: "Facebook",
    medium: "social",
    whereToPaste: "Directly in the post text, a comment, or the page's website field.",
  },
  pinterest: {
    id: "pinterest",
    label: "Pinterest",
    medium: "social",
    whereToPaste: "The pin's destination link field when creating or editing a pin.",
  },
  whatsapp: {
    id: "whatsapp",
    label: "WhatsApp",
    medium: "social",
    whereToPaste: "Paste it into a message, a channel update or your business profile.",
  },
  newsletter: {
    id: "newsletter",
    label: "Newsletter / email",
    medium: "email",
    whereToPaste: "Use it as the link behind a button or text in the email.",
  },
  website: {
    id: "website",
    label: "Other website / blog",
    medium: "referral",
    whereToPaste: "Give it to the site owner to use as the link in their article or listing.",
  },
  podcast: {
    id: "podcast",
    label: "Podcast",
    medium: "audio",
    whereToPaste:
      "Put it in the show notes. For spoken mentions keep the slug short and easy to say.",
  },
  print: {
    id: "print",
    label: "Print (flyer, poster, packaging)",
    medium: "print",
    whereToPaste: "Download the QR code below and place it on the print file.",
  },
  other: {
    id: "other",
    label: "Other",
    medium: "other",
    whereToPaste: "Paste the short link wherever people can click or scan it.",
  },
};

/** True for the built-in channels only. */
export function isLinkChannelId(value: unknown): value is BuiltInLinkChannelId {
  return typeof value === "string" && (BUILT_IN_LINK_CHANNEL_IDS as readonly string[]).includes(value);
}

// ---- Custom channels -------------------------------------------------------------

/** UTM mediums an admin can pick for a channel they add (GA4 default grouping). */
export const LINK_CHANNEL_MEDIUMS = [
  { id: "social", label: "Social media" },
  { id: "paid_social", label: "Paid social ads" },
  { id: "cpc", label: "Paid search ads" },
  { id: "email", label: "Email" },
  { id: "referral", label: "Other website" },
  { id: "affiliate", label: "Partner / affiliate" },
  { id: "audio", label: "Podcast / audio" },
  { id: "video", label: "Video" },
  { id: "print", label: "Print / offline" },
  { id: "sms", label: "Text message" },
  { id: "other", label: "Other" },
] as const;
export type LinkChannelMedium = (typeof LINK_CHANNEL_MEDIUMS)[number]["id"];

export const MAX_CUSTOM_CHANNELS = 50;
const CHANNEL_ID_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;

/** Fold a typed name into a channel id (`Kita Flyer` → `kita-flyer`). */
export function normalizeChannelId(raw: string): string {
  return normalizeArrivalId(raw).slice(0, 32).replace(/-+$/, "");
}

export function isValidChannelId(value: unknown): value is string {
  return typeof value === "string" && CHANNEL_ID_RE.test(value);
}

/**
 * Every channel an admin can pick: the built-ins first, then the ones they
 * added. A custom channel can't reuse a built-in id.
 */
export function allLinkChannels(custom: LinkChannel[] = []): LinkChannel[] {
  return [
    ...BUILT_IN_LINK_CHANNEL_IDS.map((id) => LINK_CHANNELS[id]),
    ...custom.filter((c) => !isLinkChannelId(c.id)),
  ];
}

/**
 * Look up a channel. A link whose custom channel was since removed still gets
 * a sensible answer (its id as the name, medium "other") instead of vanishing
 * from reports.
 */
export function linkChannel(id: string, custom: LinkChannel[] = []): LinkChannel {
  if (isLinkChannelId(id)) return LINK_CHANNELS[id];
  const found = custom.find((c) => c.id === id);
  if (found) return found;
  return { id, label: id, medium: "other", whereToPaste: LINK_CHANNELS.other.whereToPaste };
}

export const customLinkChannelSchema = z.object({
  id: z.string().regex(CHANNEL_ID_RE, "Use 2–32 lowercase letters, digits or dashes."),
  label: z.string().trim().min(1, "Give the channel a name.").max(40),
  medium: z.enum(LINK_CHANNEL_MEDIUMS.map((m) => m.id) as [LinkChannelMedium, ...LinkChannelMedium[]]),
  whereToPaste: z.string().trim().max(300).optional().default(""),
});
export const customLinkChannelsSchema = z
  .array(customLinkChannelSchema)
  .max(MAX_CUSTOM_CHANNELS)
  .superRefine((list, ctx) => {
    const seen = new Set<string>();
    for (const c of list) {
      if (isLinkChannelId(c.id)) {
        ctx.addIssue({ code: "custom", message: `“${c.id}” is already a built-in channel.` });
      }
      if (seen.has(c.id)) ctx.addIssue({ code: "custom", message: `“${c.id}” is listed twice.` });
      seen.add(c.id);
    }
  });

/** Defensive read of the stored custom channel list. */
export function normalizeCustomChannels(raw: unknown): LinkChannel[] {
  if (!Array.isArray(raw)) return [];
  const out: LinkChannel[] = [];
  for (const item of raw) {
    const parsed = customLinkChannelSchema.safeParse(item);
    if (parsed.success && !isLinkChannelId(parsed.data.id) && !out.some((c) => c.id === parsed.data.id)) {
      out.push({ ...parsed.data, whereToPaste: parsed.data.whereToPaste || LINK_CHANNELS.other.whereToPaste });
    }
  }
  return out.slice(0, MAX_CUSTOM_CHANNELS);
}

// ---- Usage -------------------------------------------------------------------

/**
 * What the link is for. It doesn't change how the link works; it sets sensible
 * defaults in the admin form and lets reports group "all influencer links".
 */
export const LINK_USAGES = ["bio", "post", "partner", "print"] as const;
export type LinkUsage = (typeof LINK_USAGES)[number];

export const LINK_USAGE_META: Record<
  LinkUsage,
  { title: string; description: string; labelPlaceholder: string; defaultChannel: LinkChannelId | null }
> = {
  bio: {
    title: "Profile / bio link",
    description: "One long-lived link for a channel, e.g. the website field in your TikTok profile.",
    labelPlaceholder: "e.g. TikTok bio",
    defaultChannel: null,
  },
  post: {
    title: "Single post or story",
    description: "Its own link for one post, video or story, so you can see which one worked.",
    labelPlaceholder: "e.g. Reel 12 Dec – bedtime book",
    defaultChannel: null,
  },
  partner: {
    title: "Influencer or partner",
    description: "One link per person or partner, so their audience is measured separately.",
    labelPlaceholder: "e.g. Anna (@annareads)",
    defaultChannel: null,
  },
  print: {
    title: "Printed (QR code)",
    description: "For flyers, posters and packaging. Download the QR code after saving.",
    labelPlaceholder: "e.g. Flyer Christmas market Munich",
    defaultChannel: "print",
  },
};

export function isLinkUsage(value: unknown): value is LinkUsage {
  return typeof value === "string" && (LINK_USAGES as readonly string[]).includes(value);
}

// ---- The link ------------------------------------------------------------------

export type LinkStatus = "active" | "archived";

export interface TrackedLink {
  /** URL id and document id. Immutable once created. */
  slug: string;
  /** Internal name, only shown in the admin. */
  label: string;
  channel: LinkChannelId;
  usage: LinkUsage;
  /** Optional grouping across channels, e.g. "Christmas 2026". Free text. */
  campaign: string | null;
  /** Site-relative path (may carry a query) the click is forwarded to. */
  destination: string;
  /** Free-text note for colleagues. */
  note: string | null;
  status: LinkStatus;
  createdAt: number;
  updatedAt: number;
  createdBy: { uid: string; email: string | null } | null;
}

/** Longest slug. `link:` + slug must stay under the 64-char arrival token cap. */
export const MAX_LINK_SLUG_LENGTH = 48;
export const MIN_LINK_SLUG_LENGTH = 2;
export const MAX_LINK_LABEL_LENGTH = 120;
export const MAX_LINK_CAMPAIGN_LENGTH = 60;
export const MAX_LINK_NOTE_LENGTH = 500;
export const MAX_LINK_DESTINATION_LENGTH = 300;
/** Upper bound on links read for one admin list. */
export const MAX_TRACKED_LINKS = 2_000;

/**
 * Fold a slug to the arrival-id alphabet (`a-z0-9_-`), the same rule the arrival
 * pipeline applies to `?lt=`. Using one rule is what guarantees that the token a
 * click records (`link:{slug}`) is the token the admin sees.
 */
export function normalizeLinkSlug(raw: string): string {
  return normalizeArrivalId(raw).slice(0, MAX_LINK_SLUG_LENGTH).replace(/-+$/, "");
}

/** A readable default slug from channel + label, e.g. `tiktok-bio`. */
export function suggestLinkSlug(channel: LinkChannelId, label: string): string {
  const base = normalizeLinkSlug(label);
  if (!base) return channel;
  if (base === channel || base.startsWith(`${channel}-`)) return base;
  return normalizeLinkSlug(`${channel}-${base}`);
}

/** Why a slug can't be used, or null when it can. Collisions are checked server-side. */
export function linkSlugProblem(slug: string): string | null {
  if (slug.length < MIN_LINK_SLUG_LENGTH) return "Use at least two letters or digits.";
  if (slug !== normalizeLinkSlug(slug))
    return "Use only lower-case letters, digits, “-” and “_”.";
  return null;
}

/**
 * Normalize a destination to a site-relative path, or explain why it can't be
 * one. Full URLs on our own site are accepted and reduced to their path.
 *
 * Refused: other hosts (open redirect), protocol-relative `//x` (same thing in
 * disguise), backslashes (browsers treat `/\x` like `//x`), and `/go/` or `/q/`
 * (a redirect loop through our own hops).
 */
export function normalizeLinkDestination(
  raw: string,
  siteUrl = "",
): { ok: true; path: string } | { ok: false; problem: string } {
  const value = raw.trim();
  if (!value) return { ok: true, path: "/" };
  if (/\s/.test(value) || value.includes("\\"))
    return { ok: false, problem: "A destination can't contain spaces or backslashes." };
  if (value.length > MAX_LINK_DESTINATION_LENGTH)
    return { ok: false, problem: "That destination is too long." };

  let url: URL;
  const base = "https://site.invalid";
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    try {
      url = new URL(value);
    } catch {
      return { ok: false, problem: "That isn't a valid address." };
    }
    const ourHost = hostOf(siteUrl);
    if (!ourHost || url.host !== ourHost)
      return {
        ok: false,
        problem: "Links can only point to pages on our own site. Use a path like /pricing.",
      };
  } else if (value.startsWith("/") && !value.startsWith("//")) {
    try {
      url = new URL(value, base);
    } catch {
      return { ok: false, problem: "That isn't a valid path." };
    }
  } else {
    return { ok: false, problem: "Start the destination with “/”, e.g. /pricing." };
  }
  if (/^\/(go|q)(\/|$)/i.test(url.pathname))
    return { ok: false, problem: "A link can't point at another tracked link or QR code." };
  return { ok: true, path: `${url.pathname}${url.search}${url.hash}` };
}

function hostOf(value: string): string | null {
  try {
    return value ? new URL(value).host : null;
  } catch {
    return null;
  }
}

/** The public short URL: `{site}/go/{slug}`, or a bare path while no site URL is set. */
export function linkShortUrl(siteUrl: string, slug: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/go/${encodeURIComponent(slug)}`;
}

/** The UTM triple (+ content) a link sends, derived, never typed. */
export function linkUtm(
  link: Pick<TrackedLink, "slug" | "channel" | "campaign">,
  custom: LinkChannel[] = [],
): {
  utm_source: string;
  utm_medium: string;
  utm_campaign: string | null;
  utm_content: string;
} {
  const campaign = link.campaign ? normalizeArrivalId(link.campaign) : "";
  return {
    utm_source: link.channel,
    utm_medium: linkChannel(link.channel, custom).medium,
    utm_campaign: campaign || null,
    utm_content: link.slug,
  };
}

/**
 * Query keys the hop sets itself. Incoming values for these are dropped: an
 * incoming `?qr=` would outrank `lt` in `arrivalFromUrl` and let anyone re-label
 * a link click as a QR scan.
 */
const OWNED_PARAMS = ["lt", "qr", "utm_source", "utm_medium", "utm_campaign", "utm_content"];

/**
 * Where a click on `/go/{slug}` is forwarded: the destination path with `lt`
 * and the UTM fields set, and every other incoming parameter passed through —
 * `?ref=` (referrals), `?via=` (affiliates) and ad-platform click ids such as
 * `ttclid`/`fbclid`/`gclid` must survive the hop untouched.
 *
 * Always returns a site-relative path; the caller resolves it on our origin.
 */
export function linkRedirectTarget(
  link: Pick<TrackedLink, "slug" | "channel" | "campaign" | "destination">,
  incoming: URLSearchParams = new URLSearchParams(),
  custom: LinkChannel[] = [],
): string {
  const resolved = normalizeLinkDestination(link.destination);
  const url = new URL(resolved.ok ? resolved.path : "/", "https://site.invalid");
  for (const [key, value] of incoming) {
    if (OWNED_PARAMS.includes(key)) continue;
    if (!url.searchParams.has(key)) url.searchParams.append(key, value);
  }
  for (const key of OWNED_PARAMS) url.searchParams.delete(key);
  url.searchParams.set("lt", link.slug);
  const utm = linkUtm(link, custom);
  url.searchParams.set("utm_source", utm.utm_source);
  url.searchParams.set("utm_medium", utm.utm_medium);
  if (utm.utm_campaign) url.searchParams.set("utm_campaign", utm.utm_campaign);
  url.searchParams.set("utm_content", utm.utm_content);
  return `${url.pathname}${url.search}${url.hash}`;
}

// ---- Normalization + input -------------------------------------------------------

function text(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().slice(0, max);
  return value || null;
}

function num(raw: unknown): number {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
}

/** Defensive read of a stored link. Returns null for a document that isn't one. */
export function normalizeTrackedLink(raw: unknown, slugFallback = ""): TrackedLink | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const slug = normalizeLinkSlug(typeof r.slug === "string" ? r.slug : slugFallback);
  if (!slug) return null;
  const destination = normalizeLinkDestination(typeof r.destination === "string" ? r.destination : "/");
  const by = r.createdBy as Record<string, unknown> | null | undefined;
  return {
    slug,
    label: text(r.label, MAX_LINK_LABEL_LENGTH) ?? slug,
    channel: isValidChannelId(r.channel) ? r.channel : "other",
    usage: isLinkUsage(r.usage) ? r.usage : "post",
    campaign: text(r.campaign, MAX_LINK_CAMPAIGN_LENGTH),
    destination: destination.ok ? destination.path : "/",
    note: text(r.note, MAX_LINK_NOTE_LENGTH),
    status: r.status === "archived" ? "archived" : "active",
    createdAt: num(r.createdAt),
    updatedAt: num(r.updatedAt),
    createdBy:
      by && typeof by.uid === "string"
        ? { uid: by.uid, email: typeof by.email === "string" ? by.email : null }
        : null,
  };
}

/** What the admin sends to create a link. `slug` empty → suggested from the label. */
export const trackedLinkCreateSchema = z.object({
  slug: z.string().max(80).optional(),
  label: z.string().trim().min(1, "Give the link a name.").max(MAX_LINK_LABEL_LENGTH),
  // Built-in or custom; the backend checks it against the current list.
  channel: z.string().regex(CHANNEL_ID_RE, "Pick a channel."),
  usage: z.enum(LINK_USAGES),
  campaign: z.string().max(MAX_LINK_CAMPAIGN_LENGTH).nullable().optional(),
  destination: z.string().max(MAX_LINK_DESTINATION_LENGTH),
  note: z.string().max(MAX_LINK_NOTE_LENGTH).nullable().optional(),
});
export type TrackedLinkCreateInput = z.infer<typeof trackedLinkCreateSchema>;

/** What the admin may change later. Deliberately no `slug`. */
export const trackedLinkUpdateSchema = trackedLinkCreateSchema.omit({ slug: true }).partial();
export type TrackedLinkUpdateInput = z.infer<typeof trackedLinkUpdateSchema>;

// ---- Stats --------------------------------------------------------------------

export interface TrackedLinkClickStats {
  slug: string;
  clicks: number;
  lastClickAt: number;
  /** UTC day (`YYYY-MM-DD`) → clicks. */
  daily: Record<string, number>;
  /**
   * UTC day → distinct visitors that day (cookieless daily hash, see
   * `functions/src/linkClicks.ts`). Empty for days before it was counted.
   */
  uniqueDaily: Record<string, number>;
}

export interface TrackedLinkAccountStats {
  /** Accounts whose FIRST recorded arrival was this link. */
  firstTouch: number;
  /** Accounts that arrived through this link at any point. */
  anyTouch: number;
  /** Guests (no account yet) who came through this link and started a book. */
  guestBooks: number;
}

export interface TrackedLinkListItem extends TrackedLink {
  shortUrl: string;
  clicks: TrackedLinkClickStats;
  accounts: TrackedLinkAccountStats;
}

export interface TrackedLinkListResponse {
  links: TrackedLinkListItem[];
  siteUrl: string;
  /** Channels admins added; the built-ins come from code. */
  channels: LinkChannel[];
  /** True when the account scan hit its cap; account numbers are then lower bounds. */
  accountsCapped: boolean;
}

/** Clicks in the last `days` UTC days, today included. */
export function clicksInLastDays(daily: Record<string, number>, days: number, now = Date.now()): number {
  let total = 0;
  for (let i = 0; i < days; i++) {
    const key = new Date(now - i * 86_400_000).toISOString().slice(0, 10);
    total += daily[key] ?? 0;
  }
  return total;
}

// ---- Coupons on a link -----------------------------------------------------------

/** An automatic coupon as the link form shows it. */
export interface LinkCouponOption {
  id: string;
  name: string;
  /** What it gives, e.g. "10% off print books". */
  summary: string;
  status: string;
  /** This link is one of the arrivals the coupon is for. */
  linked: boolean;
  /**
   * The coupon is for every arrival (empty audience) or for every tracked link
   * (`link`): people through this link get it already, and attaching it here
   * would narrow it, so the form only explains it.
   */
  coversAllLinks: boolean;
  /** Other arrivals the coupon is also for (shown so nobody is surprised). */
  otherTargets: string[];
}

export interface LinkCouponsResponse {
  options: LinkCouponOption[];
  /** The caller may change coupons (needs `marketing.coupons` write). */
  canEdit: boolean;
}
