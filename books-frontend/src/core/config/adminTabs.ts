/**
 * The ids of the admin's sections and tabs. Kept apart from the admin's UI
 * because the backend's permission checks (`permissions.ts`) are typed by them
 * and must not pull in React.
 */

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

/** Sub-tabs within the Communication section. */
export type CommunicationTabId = "contact" | "transactional-emails" | "admin-slack";

/** Sub-tabs within the Legal & Privacy section. */
export type LegalTabId = "documents" | "cookies" | "gdpr";
