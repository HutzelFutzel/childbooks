/**
 * What the develop-only "Pull from production" sync may copy, and how it
 * cleans a production doc before it lands in the local emulator.
 *
 * Three lists decide everything:
 *
 *   - {@link SYNC_GROUPS}: the docs and collections that can be pulled, in
 *     groups the admin ticks. Some groups are on by default, some are opt-in
 *     because they switch real integrations on or carry production statistics.
 *   - {@link DERIVED_DOCS}: public projections that depend on the ACTIVE
 *     billing environment. Never copied; rebuilt locally after a pull.
 *   - {@link NEVER_SYNC_COLLECTIONS}: personal, financial and operational data.
 *     Refused by {@link assertSyncable} even if a group were misconfigured.
 *
 * A doc in `appConfig` or `adminSettings` that no group names is shown in the
 * preview as "not classified" and is never pulled, so a new settings doc
 * added to production can't slip into develop unreviewed.
 *
 * Pure: no Firestore, no network. `yarn check:dev-sync` tests it.
 */

export type SyncGroupId =
  | "look"
  | "generation"
  | "commerce"
  | "marketing"
  | "content"
  | "integrations"
  | "stats";

export interface SyncGroup {
  id: SyncGroupId;
  label: string;
  description: string;
  /** Ticked when the card opens. */
  defaultOn: boolean;
  /** Single docs, as `collection/docId`. */
  docs: string[];
  /** Doc-id prefixes inside `appConfig` (per-locale docs). */
  appConfigPrefixes?: string[];
  /** Whole top-level collections (every doc, no sub-collections). */
  collections?: string[];
}

export const SYNC_GROUPS: SyncGroup[] = [
  {
    id: "look",
    label: "Look and site content",
    description: "Branding, site texts and images, typography, layouts, art styles, SEO, legal texts.",
    defaultOn: true,
    docs: [
      "appConfig/branding",
      "appConfig/siteContent",
      "appConfig/siteImages",
      "appConfig/catalogMedia",
      "appConfig/typography",
      "appConfig/layouts",
      "appConfig/artStyles",
      "appConfig/seo",
      "appConfig/legal",
      "appConfig/announcements",
      "appConfig/cookieConfig",
      "appConfig/qrCodes",
      "appConfig/bookLanguages",
      "appConfig/audience",
      "appConfig/ageWriting",
    ],
  },
  {
    id: "generation",
    label: "Story and image generation",
    description: "Prompts, models, story craft, the guide, generation tuning, image masks, model costs.",
    defaultOn: true,
    docs: [
      "appConfig/prompts",
      "appConfig/models",
      "appConfig/storyCraft",
      "appConfig/guide",
      "appConfig/generationTuning",
      "adminSettings/generationTuning",
      "appConfig/imageMasks",
      "appConfig/modelCosts",
      "appConfig/modelCostsPublic",
    ],
  },
  {
    id: "commerce",
    label: "Products, plans and prices",
    description:
      "Products, membership plans, markets, shipping, print SKUs, pricing, Sparks, invoice settings. Live Stripe ids are removed; plans and products are rebuilt for develop's billing environment.",
    defaultOn: true,
    docs: [
      "adminSettings/products",
      "adminSettings/plans",
      "adminSettings/markets",
      "appConfig/markets",
      "adminSettings/shipping",
      "adminSettings/skuMatrix",
      "adminSettings/printPrep",
      "adminSettings/invoices",
      "appConfig/pricingSettings",
      "appConfig/sparks",
    ],
  },
  {
    id: "marketing",
    label: "Coupons, campaigns and surveys",
    description: "Coupon and campaign settings, referral program, surveys. Coupon codes themselves are not pulled.",
    defaultOn: true,
    docs: [
      "adminSettings/coupons",
      "appConfig/coupons",
      "adminSettings/campaigns",
      "appConfig/campaigns",
      "appConfig/referral",
      "adminSettings/surveys",
    ],
  },
  {
    id: "content",
    label: "Blog, landing pages and customer stories",
    description: "Every blog post and landing page, and the customer stories with their translations.",
    defaultOn: true,
    docs: [
      "appConfig/blogIndex",
      "appConfig/landingPagesIndex",
      "adminSettings/customerStories",
      "appConfig/customerStories",
    ],
    appConfigPrefixes: ["customerStoryTranslations_"],
    collections: ["blog", "landingPages", "customerStoryTranslations"],
  },
  {
    id: "integrations",
    label: "Email, Slack and integrations",
    description:
      "Email senders and switches, Slack routing, integration URLs, affiliate settings, analytics exclusions. Off by default: these can make develop send real emails or post to production Slack.",
    defaultOn: false,
    docs: [
      "adminSettings/emailConfig",
      "appConfig/slackConfig",
      "adminSettings/integrations",
      "adminSettings/affiliates",
      "adminSettings/global",
    ],
  },
  {
    id: "stats",
    label: "Production statistics",
    description: "Email, latency and image-cost statistics and model probe results. Off by default.",
    defaultOn: false,
    docs: [
      "appConfig/emailStats",
      "appConfig/imageCostStats",
      "appConfig/latencyStats",
      "appConfig/modelProbes",
    ],
  },
];

/**
 * Rebuilt locally after a pull instead of copied: each is a projection for the
 * ACTIVE billing environment, and production's would point develop's storefront
 * at live Stripe prices and the live print catalog.
 */
export const DERIVED_DOCS = ["appConfig/plans", "appConfig/products"];

/**
 * Settings docs that describe THIS environment, not the product. Listed so the
 * preview can say why they stay as they are; never pulled.
 */
export const KEEP_LOCAL_DOCS: Record<string, string> = {
  "appConfig/runtime": "The sandbox/live switch of this environment.",
  "appConfig/checkout": "In-app payment switch; needs this environment's own Stripe publishable key.",
  "appConfig/marketCapability": "Print catalog probe results for one billing environment.",
  "appConfig/productCapability": "Print catalog probe results for one billing environment.",
  "adminSettings/releaseState": "Release bookkeeping of production.",
  "adminSettings/affiliateSync": "Sync cursor of production's affiliate import.",
  "appConfig/emailConfig": "Legacy public copy of the email settings.",
  "appConfig/guideEval": "Guide evaluation runs.",
};

/** Personal, financial and operational data. Never read, never written. */
export const NEVER_SYNC_COLLECTIONS = new Set([
  "users",
  "checkoutSessions",
  "admins",
  "projects",
  "orders",
  "printOrders",
  "payments",
  "subscriptions",
  "invoices",
  "invoiceCounters",
  "membershipInvoices",
  "sparksLedger",
  "sparkGifts",
  "couponCodes",
  "couponGrants",
  "couponRedemptions",
  "couponAccountUsage",
  "couponCounters",
  "referralCodes",
  "referralInvitations",
  "referralRewards",
  "campaignEnrollments",
  "campaignRedemptions",
  "affiliatePartners",
  "affiliateCommissions",
  "affiliatePayouts",
  "affiliateApplications",
  "contactMessages",
  "surveyResponses",
  "emailLog",
  "emailMessages",
  "analyticsEvents",
  "financeEvents",
  "events",
  "actionRuns",
  "systemLogs",
  "adminAudit",
  "adminAuditLog",
  "secretAudit",
  "adminAlerts",
  "checkoutQuotes",
  "orderSnapshots",
]);

/** The two settings collections a pull lists in full to classify every doc. */
export const SETTINGS_COLLECTIONS = ["appConfig", "adminSettings"] as const;

export const SYNC_GROUP_IDS = SYNC_GROUPS.map((g) => g.id);

export function isSyncGroupId(value: unknown): value is SyncGroupId {
  return typeof value === "string" && (SYNC_GROUP_IDS as string[]).includes(value);
}

/** Every top-level collection a pull reads in full (settings + content). */
export function collectionsToRead(): string[] {
  const out = new Set<string>(SETTINGS_COLLECTIONS);
  for (const g of SYNC_GROUPS) for (const c of g.collections ?? []) out.add(c);
  return [...out];
}

export type DocClass =
  | { kind: "group"; group: SyncGroupId }
  | { kind: "derived" }
  | { kind: "keepLocal"; reason: string }
  | { kind: "unclassified" };

/** Which group (if any) a production doc path belongs to. */
export function classifyDoc(path: string): DocClass {
  const [collection, docId, ...rest] = path.split("/");
  if (!collection || !docId || rest.length > 0) return { kind: "unclassified" };
  if (NEVER_SYNC_COLLECTIONS.has(collection)) return { kind: "unclassified" };
  if (DERIVED_DOCS.includes(path)) return { kind: "derived" };
  if (KEEP_LOCAL_DOCS[path]) return { kind: "keepLocal", reason: KEEP_LOCAL_DOCS[path] };
  for (const g of SYNC_GROUPS) {
    if (g.docs.includes(path)) return { kind: "group", group: g.id };
    if (collection === "appConfig" && g.appConfigPrefixes?.some((p) => docId.startsWith(p))) {
      return { kind: "group", group: g.id };
    }
    if (g.collections?.includes(collection)) return { kind: "group", group: g.id };
  }
  return { kind: "unclassified" };
}

/** Last line of defence before any read or write: refuses personal and financial data. */
export function assertSyncable(path: string): void {
  const collection = path.split("/")[0] ?? "";
  if (NEVER_SYNC_COLLECTIONS.has(collection)) {
    throw new Error(`Refusing to sync "${path}": ${collection} holds personal or financial data.`);
  }
  const c = classifyDoc(path);
  if (c.kind !== "group") throw new Error(`Refusing to sync "${path}": it is not in a sync group.`);
}

// ---------------------------------------------------------------------------
// Cleaning a production doc for develop

/**
 * Stripe keeps test and live as separate ledgers, and develop runs against the
 * sandbox. Plans store their ids per environment (`stripePriceIds`,
 * `stripeProductIds`), so the pull keeps the sandbox id and drops the live one.
 * The legacy single-id fields (`stripePriceId`, `stripeProductId`) can hold a
 * live id in production, so they are set to the sandbox id (or null).
 *
 * Generic over the whole doc, so a future settings doc using the same field
 * names is cleaned too.
 */
export function cleanForDevelop(data: Record<string, unknown>): { data: Record<string, unknown>; removedLiveIds: number } {
  let removedLiveIds = 0;

  const envIds = (v: unknown): Record<string, unknown> | null =>
    v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value;
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) out[k] = walk(v);

    for (const [mapKey, legacyKey] of [
      ["stripePriceIds", "stripePriceId"],
      ["stripeProductIds", "stripeProductId"],
    ] as const) {
      const ids = envIds(out[mapKey]);
      if (ids) {
        if (ids.live != null) removedLiveIds += 1;
        const { live: _live, ...rest } = ids;
        out[mapKey] = rest;
      }
      if (legacyKey in out) {
        const sandbox = ids && typeof ids.sandbox === "string" ? ids.sandbox : null;
        if (out[legacyKey] != null && out[legacyKey] !== sandbox) removedLiveIds += 1;
        out[legacyKey] = sandbox;
      }
    }
    return out;
  };

  return { data: walk(data) as Record<string, unknown>, removedLiveIds };
}

// ---------------------------------------------------------------------------
// Preview

export type ChangeKind = "added" | "changed" | "unchanged" | "localOnly";

export interface PlannedDoc {
  path: string;
  group: SyncGroupId;
  change: ChangeKind;
}

/**
 * Compare production with local for the docs a pull would touch. Docs that only
 * exist locally inside a pulled collection are reported as `localOnly` and left
 * alone: a pull adds and overwrites, it never deletes.
 */
export function planChanges(
  prod: Map<string, string>,
  local: Map<string, string>,
): PlannedDoc[] {
  const out: PlannedDoc[] = [];
  for (const [path, fp] of prod) {
    const c = classifyDoc(path);
    if (c.kind !== "group") continue;
    const localFp = local.get(path);
    out.push({
      path,
      group: c.group,
      change: localFp === undefined ? "added" : localFp === fp ? "unchanged" : "changed",
    });
  }
  for (const path of local.keys()) {
    if (prod.has(path)) continue;
    const c = classifyDoc(path);
    if (c.kind === "group") out.push({ path, group: c.group, change: "localOnly" });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}
