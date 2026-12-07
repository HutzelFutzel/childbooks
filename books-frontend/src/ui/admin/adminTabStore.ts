"use client";

import { useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { guardedPush } from "./AdminNavigationGuard";
import { canonicalAdminPathname, viewForLegacy, viewForPath, type LegacyView } from "./adminRoutes";

/** Top-level admin sections (rendered as the left sidebar). */
export type AdminSection =
  | "configuration"
  | "analysis"
  | "marketing"
  | "communication"
  | "legal"
  // Owner-only: who has access to this dashboard, and to what. Never shown to
  // a plain admin — see `AdminAccessContext`/`useAdminAccess`.
  | "permissions";

/** Configuration section groups (second-level nav). */
export type ConfigGroupId = "business" | "ai" | "creative" | "operations";

/** Sub-tabs within the Configuration section. */
export type ConfigTabId =
  // Business group — the whole business model, ordered by revenue stream.
  | "overview" // read-only summary of the entire business model
  | "catalog" // things you sell once: print books, the ebook, Spark packs
  | "memberships" // subscription plans (incl. member ebook pricing)
  | "sparks" // the Sparks economy internals (peg, grants, action pricing)
  | "financial" // currencies, FX, fees, rounding, tax — the money plumbing
  | "discounts" // sale planner: per-item break-even & safe max discount + slider
  | "markets" // which countries we ship to, and what the printer reaches
  // AI pipeline group. (Cost *reporting* lives in Analysis → Costs; this group
  // only holds the knobs that set what things cost.)
  | "models"
  | "modelCosts"
  | "prompts"
  // Creative defaults group.
  | "artStyles"
  | "layouts"
  | "audience"
  | "storyCraft"
  | "bookLanguages"
  | "typography"
  // The guided studio: how wide the chat flow is open, and which questions it
  // asks in what order. Grouped with the creative defaults because it is the
  // flow that collects them, not a separate kind of setting.
  | "guide"
  // Operations group.
  | "system";

/** Segments within the combined Catalog tab (things sold once). */
export type CatalogSegment = "print" | "options" | "ebook" | "packs";

/** Every segment, in the order they're listed in the header and sidebar. */
export const CATALOG_SEGMENTS: readonly CatalogSegment[] = ["print", "options", "ebook", "packs"];

/** The segment named by `?segment=`; anything unknown (or absent) is the print books. */
export function parseCatalogSegment(raw: string | null | undefined): CatalogSegment {
  return CATALOG_SEGMENTS.find((s) => s === raw) ?? "print";
}

/** Analysis section groups (second-level nav, mirroring Configuration). */
export type AnalysisGroupId = "people" | "money" | "growth";

/** Sub-tabs within the Analysis section. */
export type AnalysisTabId =
  // Who is using it and what they're making.
  | "users"
  | "projects"
  | "devices"
  | "flows"
  // What it costs and what it earns.
  | "costs"
  | "finance"
  | "payments"
  | "orders"
  | "invoices"
  | "products"
  // Where new users come from.
  | "channels"
  | "referrals"
  | "affiliates"
  | "campaigns"
  | "coupons"
  | "qrCodes"
  | "surveys"
  // Operational & diagnostic logs.
  | "logs";

/**
 * Analysis is grouped rather than shown as one long tab strip: an admin
 * arrives with a question ("who's using this", "are we making money", "is the
 * referral program working") and the groups answer it before they have to read
 * eight tab labels.
 */
export const ANALYSIS_GROUPS: {
  id: AnalysisGroupId;
  label: string;
  /** One-line orientation shown under the group pills, mirroring `CONFIG_GROUPS`. */
  description: string;
  tabs: AnalysisTabId[];
}[] = [
  {
    id: "people",
    label: "People & books",
    description: "Who's using the product, what they're making, and what they're using to do it.",
    tabs: ["users", "projects", "devices", "flows", "logs"],
  },
  {
    id: "money",
    label: "Money",
    description: "What it costs to run, what it earns, and how each product line performs.",
    tabs: ["costs", "finance", "payments", "orders", "invoices", "products"],
  },
  {
    id: "growth",
    label: "Growth",
    description:
      "Where new users come from, whether the referral, affiliate, campaign and coupon programs pay for themselves, and who your customers actually are.",
    tabs: ["channels", "referrals", "affiliates", "campaigns", "coupons", "qrCodes", "surveys"],
  },
];

export function analysisGroupForTab(tab: AnalysisTabId): AnalysisGroupId {
  return ANALYSIS_GROUPS.find((g) => g.tabs.includes(tab))?.id ?? "people";
}

/** Marketing section groups (second-level nav, mirroring Configuration). */
export type MarketingGroupId = "growth" | "site";

/** Sub-tabs within the Marketing section. */
export type MarketingTabId =
  // Growth — mechanisms with real money / targeting impact.
  | "referrals" // invite-a-friend program (rules, impact, funnel)
  | "affiliates" // Rewardful affiliate program (master switch + what earns)
  | "campaigns" // promotions: refunds, gifts, price breaks, purchase discounts
  | "coupons" // codes a customer types, and codes that apply themselves
  | "links" // tracked short links per channel, post or partner (`/go/{slug}`)
  | "surveys" // the questions asked after checkout, and who gets asked them
  // Site & content — how the brand shows up publicly.
  | "homepage"
  | "announcements"
  | "seo"
  | "blog"
  | "landingPages"
  | "branding"
  | "qrCodes";

/**
 * Marketing is grouped the same way Analysis → Growth is the metrics side of
 * the same four programs: an admin arrives asking either "how do we acquire /
 * reward / learn about customers?" or "how does the public site look?".
 */
export const MARKETING_GROUPS: {
  id: MarketingGroupId;
  label: string;
  description: string;
  tabs: MarketingTabId[];
}[] = [
  {
    id: "growth",
    label: "Growth",
    description:
      "Programs that acquire, reward, or learn from customers — referrals, affiliates, campaigns, coupon codes, and the surveys that feed targeting.",
    tabs: ["referrals", "affiliates", "campaigns", "coupons", "links", "surveys"],
  },
  {
    id: "site",
    label: "Site & content",
    description:
      "How the brand shows up on the public site: homepage illustrations & copy, announcements, SEO, blog, landing pages, branding and QR codes.",
    tabs: ["homepage", "announcements", "seo", "blog", "landingPages", "branding", "qrCodes"],
  },
];

export function marketingGroupForTab(tab: MarketingTabId): MarketingGroupId {
  return MARKETING_GROUPS.find((g) => g.tabs.includes(tab))?.id ?? "growth";
}

/** Sub-tabs within the Communication section. */
export type CommunicationTabId = "contact" | "transactional-emails" | "admin-slack";

/** Sub-tabs within the Legal & Privacy section. */
export type LegalTabId = "documents" | "cookies" | "gdpr";

export const CONFIG_GROUPS: {
  id: ConfigGroupId;
  label: string;
  /** One-line orientation shown under the group pills — the "what lives here"
   * answer for a group an admin hasn't opened before. */
  description: string;
  tabs: ConfigTabId[];
}[] = [
  {
    id: "business",
    label: "Business",
    description:
      "Everything that makes money: what you sell, how memberships work, and the plumbing (currencies, discounts) behind every price.",
    tabs: ["overview", "catalog", "markets", "memberships", "sparks", "financial", "discounts"],
  },
  {
    id: "ai",
    label: "AI pipeline",
    description: "Which models run each generation step, what they cost, and the prompts they use.",
    tabs: ["models", "prompts"],
  },
  {
    id: "creative",
    label: "Creative defaults",
    description:
      "Defaults for the creative pipeline — art direction, page layout, age-appropriate writing and story structure — and the guided flow that asks readers for them.",
    tabs: ["artStyles", "layouts", "audience", "storyCraft", "bookLanguages", "typography", "guide"],
  },
  {
    id: "operations",
    label: "Operations",
    description: "Runtime health and the sandbox/live billing switch.",
    tabs: ["system"],
  },
];

export function configGroupForTab(tab: ConfigTabId): ConfigGroupId {
  return CONFIG_GROUPS.find((g) => g.tabs.includes(tab))?.id ?? "business";
}

interface AdminNavState {
  section: AdminSection;
  configGroup: ConfigGroupId;
  configTab: ConfigTabId;
  /** Which sub-section of the Catalog tab is showing. */
  catalogSegment: CatalogSegment;
  analysisGroup: AnalysisGroupId;
  analysisTab: AnalysisTabId;
  marketingGroup: MarketingGroupId;
  marketingTab: MarketingTabId;
  communicationTab: CommunicationTabId;
  legalTab: LegalTabId;
  setSection: (section: AdminSection) => void;
  setConfigGroup: (group: ConfigGroupId) => void;
  setConfigTab: (tab: ConfigTabId) => void;
  /** Jump straight to a Catalog segment (used by the overview cross-links). */
  openCatalog: (segment: CatalogSegment) => void;
  setCatalogSegment: (segment: CatalogSegment) => void;
  /** Jump straight to a Configuration tab (the mirror of `openAnalysis`). */
  openConfigTab: (tab: ConfigTabId) => void;
  /** Jump straight to an Analysis sub-tab (used by cross-links from Configuration). */
  openAnalysis: (tab: AnalysisTabId) => void;
  setAnalysisGroup: (group: AnalysisGroupId) => void;
  setAnalysisTab: (tab: AnalysisTabId) => void;
  setMarketingGroup: (group: MarketingGroupId) => void;
  setMarketingTab: (tab: MarketingTabId) => void;
  setCommunicationTab: (tab: CommunicationTabId) => void;
  setLegalTab: (tab: LegalTabId) => void;
  /** Jump straight to a Marketing/Communication/Legal tab from anywhere (e.g.
   * the command palette) — the flat-section equivalent of `openConfigTab`. */
  openMarketingTab: (tab: MarketingTabId) => void;
  openCommunicationTab: (tab: CommunicationTabId) => void;
  openLegalTab: (tab: LegalTabId) => void;
}

const DEFAULT_TAB = {
  analysis: "users",
  configuration: "overview",
  marketing: "referrals",
  communication: "contact",
  legal: "documents",
} as const satisfies Record<Exclude<AdminSection, "permissions">, string>;

export function adminHref(section: "permissions"): string;
export function adminHref(section: "analysis", tab?: AnalysisTabId): string;
export function adminHref(section: "configuration", tab?: ConfigTabId): string;
export function adminHref(section: "marketing", tab?: MarketingTabId): string;
export function adminHref(section: "communication", tab?: CommunicationTabId): string;
export function adminHref(section: "legal", tab?: LegalTabId): string;
/**
 * The URL of a screen addressed by its section and tab. The address is
 * resolved through the route registry (`adminRoutes.tsx`), so callers keep
 * using section/tab while the visible URL follows the new structure.
 */
export function adminHref(section: AdminSection, tab?: string): string {
  const legacy = (
    section === "permissions"
      ? { section }
      : { section, tab: tab ?? DEFAULT_TAB[section] }
  ) as LegacyView;
  return viewForLegacy(legacy)?.href ?? "/admin/home";
}

/** The URL of a Catalog segment (Print books, Print options, Digital edition, Spark packs). */
export function catalogSegmentHref(segment: CatalogSegment): string {
  return viewForLegacy({ section: "configuration", tab: "catalog", segment })?.href ?? "/admin/home";
}

export function adminSectionHref(section: AdminSection): string {
  return section === "permissions" ? adminHref("permissions") : adminHref(section as "analysis");
}

/**
 * The canonical path for any admin URL, old or new — see
 * `canonicalAdminUrl` in `adminRoutes.tsx` for the redirects it applies.
 */
export function canonicalAdminPath(pathname: string): string {
  return canonicalAdminPathname(pathname);
}

function routeState(pathname: string) {
  const legacy = viewForPath(canonicalAdminPath(pathname))?.view.legacy ?? {
    section: "configuration" as const,
    tab: "overview" as const,
  };
  const section = legacy.section as AdminSection;
  const tab = legacy.section === "permissions" ? undefined : legacy.tab;

  const configTab = section === "configuration" ? (tab as ConfigTabId) : DEFAULT_TAB.configuration;
  const analysisTab = section === "analysis" ? (tab as AnalysisTabId) : DEFAULT_TAB.analysis;
  const marketingTab = section === "marketing" ? (tab as MarketingTabId) : DEFAULT_TAB.marketing;
  const communicationTab =
    section === "communication" ? (tab as CommunicationTabId) : DEFAULT_TAB.communication;
  const legalTab = section === "legal" ? (tab as LegalTabId) : DEFAULT_TAB.legal;
  const catalogSegment: CatalogSegment =
    legacy.section === "configuration" && legacy.tab === "catalog" ? (legacy.segment ?? "print") : "print";

  return {
    section,
    configTab,
    configGroup: configGroupForTab(configTab),
    analysisTab,
    analysisGroup: analysisGroupForTab(analysisTab),
    marketingTab,
    marketingGroup: marketingGroupForTab(marketingTab),
    communicationTab,
    legalTab,
    catalogSegment,
  };
}

/**
 * URL-backed replacement for the former Zustand navigation store. The selector
 * API is retained so feature tabs can keep their focused cross-link calls while
 * pathname changes now support refresh, Back/Forward, and shareable deep links.
 */
export function useAdminTab<T>(selector: (state: AdminNavState) => T): T {
  const pathname = usePathname();
  const router = useRouter();

  const state = useMemo<AdminNavState>(() => {
    const route = routeState(pathname);
    // Cross-links ask before dropping an unsaved draft, like every other way out.
    const push = (href: string) => void guardedPush(router, href);

    return {
      ...route,
      setSection: (section) => push(adminSectionHref(section)),
      setConfigGroup: (configGroup) => {
        const tab = CONFIG_GROUPS.find((group) => group.id === configGroup)?.tabs[0] ?? "overview";
        push(adminHref("configuration", tab));
      },
      setConfigTab: (configTab) => push(adminHref("configuration", configTab)),
      openCatalog: (segment) => push(catalogSegmentHref(segment)),
      setCatalogSegment: (segment) => push(catalogSegmentHref(segment)),
      openConfigTab: (configTab) => push(adminHref("configuration", configTab)),
      openAnalysis: (analysisTab) => push(adminHref("analysis", analysisTab)),
      setAnalysisGroup: (analysisGroup) => {
        const tab = ANALYSIS_GROUPS.find((group) => group.id === analysisGroup)?.tabs[0] ?? "users";
        push(adminHref("analysis", tab));
      },
      setAnalysisTab: (analysisTab) => push(adminHref("analysis", analysisTab)),
      setMarketingGroup: (marketingGroup) => {
        const tab =
          MARKETING_GROUPS.find((group) => group.id === marketingGroup)?.tabs[0] ?? "referrals";
        push(adminHref("marketing", tab));
      },
      setMarketingTab: (marketingTab) => push(adminHref("marketing", marketingTab)),
      setCommunicationTab: (communicationTab) =>
        push(adminHref("communication", communicationTab)),
      setLegalTab: (legalTab) => push(adminHref("legal", legalTab)),
      openMarketingTab: (marketingTab) => push(adminHref("marketing", marketingTab)),
      openCommunicationTab: (communicationTab) =>
        push(adminHref("communication", communicationTab)),
      openLegalTab: (legalTab) => push(adminHref("legal", legalTab)),
    };
  }, [pathname, router]);

  return selector(state);
}
