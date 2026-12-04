/**
 * Global, admin-managed **legal documents** configuration.
 *
 * A dynamic list of legal/policy documents (Terms, Privacy, Refund, Imprint,
 * withdrawal notice, …) — the admin can add or remove any number of them
 * without a deploy. Each document is EITHER a text pasted in the admin and
 * served by this site at `/legal/{slug}` (`source: "page"`, one text per
 * language, stored in `legalTexts/{id}` — see `legalTexts.ts`) OR a link to an
 * external URL (`source: "external"`), plus:
 *   - an optional `role` tag so other features can resolve a SPECIFIC document
 *     regardless of how many exist (the signup consent line needs "the privacy
 *     policy URL"; the cookie banner needs "the cookie policy URL");
 *   - a `version` (+ optional `effectiveDate`) that drives CONSENT VERSIONING —
 *     bump it and users are asked to re-accept / are re-notified;
 *   - `showInFooter` / `showAtSignup` placement flags;
 *   - a `region` (all / EU / US) gated by the EU- and US-mode switches.
 *
 * A document only appears anywhere once it is *live*: it has a pasted text (or
 * a URL) and its market is switched on.
 *
 * Stored at the world-readable `appConfig/legal` doc (URLs + labels are public
 * anyway). Writes go only through the admin-gated backend (`/admin/config/legal`).
 */
import { z } from "zod";

/**
 * Well-known roles other features resolve by (a link may have at most one).
 * The list doubles as the catalogue of documents the admin can add with one
 * click — see {@link LEGAL_DOC_CATALOG}.
 */
export const LEGAL_ROLES = [
  "terms",
  "privacy",
  "refund",
  "cookies",
  "imprint",
  "withdrawal",
  "accessibility",
  "aiTransparency",
  "dmca",
  "privacyChoices",
  "affiliates",
] as const;
export type LegalRole = (typeof LEGAL_ROLES)[number];

/**
 * Where a document applies. `eu` documents (Imprint, withdrawal notice) only
 * show while {@link LegalConfig.euMode} is on; `us` documents (DMCA, "Your
 * Privacy Choices") only while {@link LegalConfig.usMode} is on.
 */
export const LEGAL_REGIONS = ["all", "eu", "us"] as const;
export type LegalRegion = (typeof LEGAL_REGIONS)[number];

/**
 * How a document is published:
 *   - `page`: the text is pasted in the admin and served by this site at
 *     `/legal/{slug}` (one text per language, versions archived);
 *   - `external`: the document lives elsewhere (a legal-text provider, Notion…)
 *     and the link simply points at its URL.
 */
export const LEGAL_SOURCES = ["page", "external"] as const;
export type LegalSource = (typeof LEGAL_SOURCES)[number];

export interface LegalLink {
  /** Stable id (Firestore-independent); generated on add. Also keys the pasted texts. */
  id: string;
  /** Human label shown in the footer / links, e.g. "Terms of Service". */
  label: string;
  /** How the document is published — pasted text on our site, or an external URL. */
  source: LegalSource;
  /** URL path segment for `page` documents: served at `/legal/{slug}`. */
  slug: string;
  /** Absolute URL of the hosted document (used when `source` is `external`). */
  url: string;
  /** Optional well-known role so features can find this specific document. */
  role: LegalRole | null;
  /** Which market the document applies to (gated by the EU / US mode switches). */
  region: LegalRegion;
  /** Consent version — bump to force re-consent / re-notification. */
  version: string;
  /** Optional ISO date (yyyy-mm-dd) the current version takes effect. */
  effectiveDate: string;
  /** Show this link in the site footer. */
  showInFooter: boolean;
  /** Include this link in the signup consent line. */
  showAtSignup: boolean;
  /**
   * Languages a text has been pasted for (`page` documents). SERVER-OWNED:
   * maintained by the backend when a text is saved or removed, ignored on a
   * config save. A `page` document with no text is treated as not published.
   */
  localesWithText: string[];
}

export interface LegalConfig {
  version: 1;
  links: LegalLink[];
  /**
   * EU mode master switch. When off, `eu` documents (Imprint, withdrawal
   * notice) stay hidden; when on, they appear wherever they're placed. A
   * deliberate business toggle, not a per-visitor IP guess.
   */
  euMode: boolean;
  /** US mode master switch — the same for `us` documents (DMCA, privacy choices). */
  usMode: boolean;
  updatedAt: number;
}

/** How strongly a catalogue document is needed — drives the admin's checklist. */
export type LegalNeed = "required" | "conditional" | "recommended";

export interface LegalCatalogEntry {
  role: LegalRole;
  label: string;
  slug: string;
  region: LegalRegion;
  showInFooter: boolean;
  showAtSignup: boolean;
  need: LegalNeed;
  /** One-line admin hint: what the document is and which rule asks for it. */
  why: string;
}

/**
 * The documents a B2C shop selling personalised (AI-illustrated) books in the
 * EU and US typically needs. Not legal advice — it's the checklist the admin
 * tab offers one-click "add" for, so the only thing left is pasting the text.
 */
export const LEGAL_DOC_CATALOG: readonly LegalCatalogEntry[] = [
  {
    role: "terms",
    label: "Terms of Service",
    slug: "terms",
    region: "all",
    showInFooter: true,
    showAtSignup: true,
    need: "required",
    why: "AGB / Terms: contract, delivery, payment, rights to uploads and AI output, liability.",
  },
  {
    role: "privacy",
    label: "Privacy Policy",
    slug: "privacy",
    region: "all",
    showInFooter: true,
    showAtSignup: true,
    need: "required",
    why: "GDPR Art. 13/14 (EU) and CalOPPA (US). Must cover children's photos, AI providers, Stripe, analytics.",
  },
  {
    role: "cookies",
    label: "Cookie Policy",
    slug: "cookies",
    region: "all",
    showInFooter: true,
    showAtSignup: false,
    need: "recommended",
    why: "§ 25 TDDDG. Linked from the cookie banner; may also be a section of the privacy policy.",
  },
  {
    role: "refund",
    label: "Refund Policy",
    slug: "refund",
    region: "all",
    showInFooter: true,
    showAtSignup: false,
    need: "recommended",
    why: "Expected by card networks / Stripe; returns and reprint rules for personalised books.",
  },
  {
    role: "imprint",
    label: "Imprint",
    slug: "imprint",
    region: "eu",
    showInFooter: true,
    showAtSignup: false,
    need: "required",
    why: "Impressum — § 5 DDG and § 18 MStV (blog). Must be reachable from every page.",
  },
  {
    role: "withdrawal",
    label: "Right of Withdrawal",
    slug: "withdrawal",
    region: "eu",
    showInFooter: true,
    showAtSignup: false,
    need: "required",
    why: "Widerrufsbelehrung + Muster-Widerrufsformular (§§ 312g, 355 BGB) incl. the personalised-goods exception.",
  },
  {
    role: "accessibility",
    label: "Accessibility Statement",
    slug: "accessibility",
    region: "all",
    showInFooter: true,
    showAtSignup: false,
    need: "conditional",
    why: "BFSG (EU) once you're above micro-enterprise size; reduces ADA risk in the US.",
  },
  {
    role: "aiTransparency",
    label: "AI Transparency",
    slug: "ai",
    region: "all",
    showInFooter: true,
    showAtSignup: false,
    need: "recommended",
    why: "EU AI Act Art. 50: say which content is AI-generated and how uploaded photos are used.",
  },
  {
    role: "dmca",
    label: "Copyright & DMCA",
    slug: "dmca",
    region: "us",
    showInFooter: true,
    showAtSignup: false,
    need: "recommended",
    why: "DMCA safe harbour for user uploads: notice-and-takedown process + designated agent.",
  },
  {
    role: "privacyChoices",
    label: "Your Privacy Choices",
    slug: "privacy-choices",
    region: "us",
    showInFooter: true,
    showAtSignup: false,
    need: "conditional",
    why: "\"Do Not Sell or Share\" (CCPA/CPRA and other state laws) once you use ad pixels or pass thresholds.",
  },
  {
    role: "affiliates",
    label: "Affiliate Program Terms",
    slug: "affiliate-terms",
    region: "all",
    showInFooter: false,
    showAtSignup: false,
    need: "conditional",
    why: "Terms for affiliates / referral rewards, if you run those programmes.",
  },
];

/** The catalogue entry for a role. */
export function legalCatalogEntry(r: LegalRole): LegalCatalogEntry | undefined {
  return LEGAL_DOC_CATALOG.find((e) => e.role === r);
}

/** A short, stable-ish id for a new link (works in browser + node). */
export function newLegalLinkId(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  } catch {
    // fall through
  }
  return `legal_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** A link pre-filled from a catalogue entry (id = role, so texts key nicely). */
export function legalLinkFromCatalog(entry: LegalCatalogEntry, id: string = entry.role): LegalLink {
  return {
    id,
    label: entry.label,
    source: "page",
    slug: entry.slug,
    url: "",
    role: entry.role,
    region: entry.region,
    version: "1",
    effectiveDate: "",
    showInFooter: entry.showInFooter,
    showAtSignup: entry.showAtSignup,
    localesWithText: [],
  };
}

/** A blank, unassigned document. */
export function blankLegalLink(): LegalLink {
  return {
    id: newLegalLinkId(),
    label: "",
    source: "page",
    slug: "",
    url: "",
    role: null,
    region: "all",
    version: "1",
    effectiveDate: "",
    showInFooter: true,
    showAtSignup: false,
    localesWithText: [],
  };
}

/** Catalogue roles that are part of a fresh install. */
const DEFAULT_ROLES: readonly LegalRole[] = ["terms", "privacy", "refund", "cookies", "imprint", "withdrawal"];

export function createDefaultLegalConfig(): LegalConfig {
  return {
    version: 1,
    euMode: false,
    usMode: true,
    links: LEGAL_DOC_CATALOG.filter((e) => DEFAULT_ROLES.includes(e.role)).map((e) =>
      legalLinkFromCatalog(e),
    ),
    updatedAt: Date.now(),
  };
}

// ---- Normalization ---------------------------------------------------------

function str(v: unknown, fallback = "", max = 2000): string {
  return typeof v === "string" ? v.slice(0, max) : fallback;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function role(v: unknown): LegalRole | null {
  return typeof v === "string" && (LEGAL_ROLES as readonly string[]).includes(v)
    ? (v as LegalRole)
    : null;
}

/** `Terms of Service!` → `terms-of-service`. Only `a-z`, `0-9`, `-`; ≤ 60 chars. */
export function toLegalSlug(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

/** Our own pre-seeded legal URLs (`https://<domain>/legal/<slug>`) from before texts were hosted here. */
const LEGACY_OWN_URL = /^https:\/\/(?:www\.)?childbook\.studio\/legal\/([a-z0-9-]+)\/?$/;

function locales(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    if (typeof x === "string" && /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/.test(x) && !out.includes(x)) out.push(x);
    if (out.length >= 20) break;
  }
  return out;
}

function normalizeLink(input: unknown): LegalLink {
  const l = (input ?? {}) as Partial<LegalLink> & { euOnly?: unknown };
  const r = role(l.role);
  const url = str(l.url, "", 2000).trim();

  // Older configs had no `source`: our own pre-seeded `/legal/*` URLs become
  // hosted pages, anything else stays an external link.
  let source: LegalSource;
  let slug = toLegalSlug(str(l.slug, "", 120));
  if (l.source === "page" || l.source === "external") {
    source = l.source;
  } else {
    const own = LEGACY_OWN_URL.exec(url);
    source = own || !url ? "page" : "external";
    if (own && !slug) slug = own[1];
  }
  if (!slug) slug = toLegalSlug((r && legalCatalogEntry(r)?.slug) || str(l.label, "", 120) || str(l.id, "", 120));

  // Older configs carried a boolean `euOnly` instead of `region`.
  const region: LegalRegion = (LEGAL_REGIONS as readonly string[]).includes(l.region as string)
    ? (l.region as LegalRegion)
    : l.euOnly === true
      ? "eu"
      : "all";

  return {
    id: str(l.id, newLegalLinkId(), 120) || newLegalLinkId(),
    label: str(l.label, "", 120),
    source,
    slug,
    url: source === "page" && LEGACY_OWN_URL.test(url) ? "" : url,
    role: r,
    region,
    version: str(l.version, "1", 40) || "1",
    effectiveDate: str(l.effectiveDate, "", 20),
    showInFooter: bool(l.showInFooter, true),
    showAtSignup: bool(l.showAtSignup, false),
    localesWithText: locales(l.localesWithText),
  };
}

export function normalizeLegalConfig(input: unknown): LegalConfig {
  const c = (input ?? {}) as Partial<LegalConfig>;
  const rawLinks = Array.isArray(c.links) ? c.links : [];
  // De-dupe roles: only the FIRST link claiming a role keeps it (so resolvers
  // are deterministic). Same for slugs (a URL can only serve one document).
  // Empty labels/urls are dropped.
  const seenRoles = new Set<LegalRole>();
  const seenIds = new Set<string>();
  const seenSlugs = new Set<string>();
  const links: LegalLink[] = [];
  for (const raw of rawLinks.slice(0, 50)) {
    const link = normalizeLink(raw);
    if (!link.label && !link.url && link.localesWithText.length === 0) continue;
    while (seenIds.has(link.id)) link.id = newLegalLinkId();
    seenIds.add(link.id);
    if (link.role) {
      if (seenRoles.has(link.role)) link.role = null;
      else seenRoles.add(link.role);
    }
    const base = link.slug || "document";
    let slug = base;
    for (let n = 2; seenSlugs.has(slug); n++) slug = `${base}-${n}`;
    link.slug = slug;
    seenSlugs.add(slug);
    links.push(link);
  }
  return {
    version: 1,
    euMode: bool(c.euMode, false),
    usMode: bool(c.usMode, true),
    links,
    updatedAt: typeof c.updatedAt === "number" ? c.updatedAt : Date.now(),
  };
}

// ---- Resolution ------------------------------------------------------------

/** Path of a hosted (`page`) document on this site. */
export function legalPagePath(link: Pick<LegalLink, "slug">): string {
  return `/legal/${link.slug}`;
}

/**
 * Where a link points: our own `/legal/{slug}` page for pasted texts, the
 * external URL otherwise. Relative for pages, so it works on every host.
 */
export function legalHref(link: LegalLink): string {
  return link.source === "page" ? legalPagePath(link) : link.url;
}

/** The same, made absolute (for emails) against the site origin. */
export function legalAbsoluteUrl(link: LegalLink, origin: string): string {
  const href = legalHref(link);
  return href.startsWith("/") ? `${origin.replace(/\/+$/, "")}${href}` : href;
}

/** True when the document has something to show: a pasted text, or an external URL. */
export function isLegalLinkPublished(link: LegalLink): boolean {
  return link.source === "page" ? link.localesWithText.length > 0 : !!link.url;
}

/** True when the document's market is switched on (EU / US mode). */
export function isLegalRegionActive(config: LegalConfig, link: LegalLink): boolean {
  if (link.region === "eu") return config.euMode;
  if (link.region === "us") return config.usMode;
  return true;
}

/** Published AND in an active market — i.e. safe to link to right now. */
export function isLegalLinkLive(config: LegalConfig, link: LegalLink): boolean {
  return isLegalLinkPublished(link) && isLegalRegionActive(config, link);
}

/** Resolve the first link tagged with a given role, or undefined (raw — ignores visibility). */
export function legalLinkByRole(config: LegalConfig, r: LegalRole): LegalLink | undefined {
  return config.links.find((l) => l.role === r);
}

/** The role's link, but only when it is live (published + market active). */
export function liveLegalLinkByRole(config: LegalConfig, r: LegalRole): LegalLink | undefined {
  const link = legalLinkByRole(config, r);
  return link && isLegalLinkLive(config, link) ? link : undefined;
}

/** The hosted document served at `/legal/{slug}`, when live. */
export function liveLegalLinkBySlug(config: LegalConfig, slug: string): LegalLink | undefined {
  return config.links.find((l) => l.slug === slug && isLegalLinkLive(config, l));
}

/**
 * The legal links to actually show for a placement: live documents (published
 * and in an active market) with the placement flag set. Used by the footer,
 * the in-app menus, and the signup line.
 */
export function visibleLegalLinks(
  config: LegalConfig,
  placement: "footer" | "signup",
): LegalLink[] {
  return config.links.filter((l) => {
    if (!isLegalLinkLive(config, l)) return false;
    return placement === "footer" ? l.showInFooter : l.showAtSignup;
  });
}

/** Convenience: the href for a role (empty string when absent or not live). */
export function legalUrlByRole(config: LegalConfig, r: LegalRole): string {
  const link = liveLegalLinkByRole(config, r);
  return link ? legalHref(link) : "";
}

// ---- Validation (backend, before persisting) -------------------------------

export const legalConfigSchema = z.object({
  version: z.literal(1).optional(),
  euMode: z.boolean().optional(),
  usMode: z.boolean().optional(),
  links: z
    .array(
      z
        .object({
          id: z.string().max(120),
          label: z.string().max(120),
          source: z.enum(LEGAL_SOURCES),
          slug: z.string().max(120),
          url: z.string().max(2000),
          role: z.enum(LEGAL_ROLES).nullable(),
          region: z.enum(LEGAL_REGIONS),
          version: z.string().max(40),
          effectiveDate: z.string().max(20),
          showInFooter: z.boolean(),
          showAtSignup: z.boolean(),
          // Server-owned; accepted so a round-tripped config parses, then
          // overwritten from the stored doc on save.
          localesWithText: z.array(z.string().max(20)).max(20),
          // Legacy flag from before `region` existed.
          euOnly: z.boolean(),
        })
        .partial(),
    )
    .max(50)
    .optional(),
  updatedAt: z.number().optional(),
});
