/**
 * Global, admin-managed configuration, read live from Firestore `appConfig/*`.
 *
 * Reads are public (anyone can read the model config, art-style examples and
 * model costs). Writes go exclusively through the backend `/admin/*` endpoints,
 * which enforce admin status; the live snapshot then reflects the change. The
 * client model resolver (`platform/ai/resolve`) reads `modelConfig` from here.
 */
import { create } from "zustand";
import { doc, onSnapshot, type Unsubscribe } from "firebase/firestore";
import { getFirebaseDb } from "../lib/firebase";
import { backendFetch } from "../platform/backend";
import {
  createDefaultModelConfig,
  normalizeModelConfig,
  type ModelConfig,
} from "../core/config/modelConfig";
import type {
  ModelCheckRun,
  ModelCheckTarget,
  ProbeCheck,
  ProbeCheckName,
  ProbeReport,
} from "../core/ai/modelProbe";
import {
  createDefaultArtStylesConfig,
  normalizeArtStylesConfig,
  type ArtStyleExample,
  type ArtStylesConfig,
} from "../core/config/artStyles";
import type { GenerationStyleReference } from "../core/types";
import {
  createDefaultLayoutsConfig,
  normalizeLayoutsConfig,
  type LayoutsConfig,
} from "../core/config/layouts";
import {
  createDefaultGenerationTuningConfig,
  normalizeGenerationTuningConfig,
  type GenerationTuningConfig,
} from "../core/config/generationTuning";
import {
  createDefaultImageMasksConfig,
  normalizeImageMasksConfig,
  type ImageMasksConfig,
} from "../core/config/imageMasks";
import {
  createDefaultAgeWritingConfig,
  normalizeAgeWritingConfig,
  type AgeWritingConfig,
} from "../core/config/ageWriting";
import {
  createDefaultAudienceConfig,
  normalizeAudienceConfig,
  type AudienceConfig,
} from "../core/config/audience";
import { setActiveAudienceSource } from "../core/config/activeAudience";
import {
  createDefaultStoryCraftConfig,
  normalizeStoryCraftConfig,
  type StoryCraftConfig,
} from "../core/config/storyCraft";
import {
  createDefaultTypographyConfig,
  normalizeTypographyConfig,
  type TypographyConfig,
} from "../core/config/typography";
import {
  createDefaultBookLanguagesConfig,
  normalizeBookLanguagesConfig,
  type BookLanguagesConfig,
} from "../core/config/bookLanguages";
import {
  createDefaultGuideConfig,
  normalizeGuideConfig,
  type GuideConfig,
  type GuideVersionSummary,
} from "../core/config/guide";
import {
  createDefaultModelCostTable,
  normalizeModelCostTable,
  type ModelCostTable,
} from "../core/config/modelCosts";
import {
  createDefaultImageCostStats,
  normalizeImageCostStats,
  type ImageCostStats,
} from "../core/config/imageCostStats";
import {
  createDefaultLatencyStats,
  normalizeLatencyStats,
  type LatencyStats,
} from "../core/config/latencyStats";
import type {
  CostSuggestionResult,
  ModelResolutionResult,
} from "../core/config/costSuggestion";
import type { ProviderId } from "../core/config/options";
import {
  createDefaultPricingSettings,
  normalizePricingSettings,
  normalizePublicProductsConfig,
  type PricingSettings,
  type ProductDefinition,
  type ProductsConfig,
  type ProviderEnv,
  type PublicProductsConfig,
} from "../core/config/products";
import {
  EMPTY_MARKET_REGISTRY,
  normalizeMarketsConfig,
  normalizePublicMarkets,
  registryFrom,
  registryOf,
  type MarketRegistry,
  type MarketsConfig,
} from "../core/config/markets";
import {
  createEmptyMarketCapability,
  normalizeMarketCapability,
  type MarketCapabilityConfig,
  type MarketSweepSummary,
} from "../core/config/marketCapability";
import type { MarketOnboardingReport } from "../core/config/marketOnboarding";
import {
  createEmptyProductCapability,
  normalizeProductCapability,
  type ProductCapabilityConfig,
  type ProductSweepSummary,
} from "../core/config/productCapability";
import {
  createDefaultShippingSettings,
  normalizeShippingSettings,
  type ShippingSettings,
} from "../core/config/shipping";
import type { ShippingPreview } from "../core/config/shippingPreview";
import type { MarginBreakdown } from "../core/config/productMath";
import type { VariantSelection } from "../core/config/variants";
import {
  createDefaultSparksConfig,
  normalizeSparksConfig,
  type SparksConfig,
} from "../core/config/sparks";
import {
  createDefaultReferralConfig,
  normalizeReferralConfig,
  referralConfigFromLegacy,
  type ReferralConfig,
  type ReferralStatsSummary,
} from "../core/config/referral";
import {
  createDefaultCampaignsConfig,
  normalizeCampaignsConfig,
  type Campaign,
  type CampaignReport,
  type CampaignTrigger,
  type CampaignsConfig,
  type HeldRedemptionView,
  type SimulationResult,
} from "../core/config/campaigns";
import {
  normalizeCouponsConfig,
  type Coupon,
  type CouponCodeRow,
  type CouponGrantRow,
  type CouponRedemptionRow,
  type CouponReport,
  type CouponRow,
  type CouponsConfig,
} from "../core/config/coupons";
import {
  normalizeSurveysConfig,
  type SurveyReport,
  type SurveysConfig,
} from "../core/config/surveys";
import type { DiscountItemType } from "../core/config/discountImpact";
import {
  createDefaultAffiliateConfig,
  normalizeAffiliateConfig,
  type AffiliateConfig,
  type AffiliateOverview,
  type AffiliateSyncStatus,
} from "../core/config/affiliates";
import {
  normalizePublicPlansConfig,
  type BillingEnv,
  type PlanDefinition,
  type PlansConfig,
  type PublicPlansConfig,
} from "../core/config/plans";
import {
  createDefaultBrandingConfig,
  normalizeBrandingConfig,
  type BrandAssetSlot,
  type BrandColors,
  type BrandingConfig,
} from "../core/config/branding";
import {
  createDefaultQrCodesConfig,
  findQrCode,
  normalizeQrCodesConfig,
  type QrCode,
  type QrCodesConfig,
  type QrCornerStyle,
  type QrDotStyle,
  type QrErrorCorrectionLevel,
  type QrFormat,
  type QrAnalysisReport,
  type QrScanStats,
} from "../core/config/qrCodes";

/** A draft the live model checks run against; a missing part means "as published". */
export interface ModelCheckDraft {
  config?: ModelConfig;
  tuning?: GenerationTuningConfig;
  /** Needed only to publish a model setup from a check run. */
  costs?: ModelCostTable;
}

/** What the admin form sends to create, update, or preview a QR code. */
export interface QrCodeInput {
  /** Present when previewing/downloading an already-saved code — lets the
   *  backend resolve a `"keep"` logo against that code's own stored copy.
   *  Ignored by create/update (those get the id from the URL instead). */
  id?: string;
  name: string;
  data: string;
  /** Encode `/q/{id}` and forward scans to `data`, instead of encoding `data`. */
  tracked: boolean;
  errorCorrectionLevel: QrErrorCorrectionLevel;
  margin: number;
  scalePx: number;
  colorDark: string;
  colorLight: string;
  format: QrFormat;
  /** QR version 1..40, or null to auto-select the smallest that fits. */
  version: number | null;
  /** Mask pattern 0..7, or null to auto-select the best-scoring one. Ignored
   *  once any styling below is turned on. */
  maskPattern: number | null;
  /** Data-module ("cell") shape — "square" keeps the plain classic look. */
  dotsStyle: QrDotStyle;
  /** Outer-ring eye shape, or null to match `dotsStyle`. */
  cornerSquareStyle: QrCornerStyle | null;
  /** Inner eye-dot shape, or null to match `dotsStyle`. */
  cornerDotStyle: QrCornerStyle | null;
  logo:
    | { source: "keep"; sizePct: number; quietPct: number; quietColor: string }
    | {
        source: "upload";
        base64: string;
        mimeType: string;
        sizePct: number;
        quietPct: number;
        quietColor: string;
      }
    | {
        source: "brandingAsset";
        brandingSlot: BrandAssetSlot;
        sizePct: number;
        quietPct: number;
        quietColor: string;
      }
    | null;
}
import {
  createDefaultSeoConfig,
  normalizeSeoConfig,
  type SeoConfig,
} from "../core/config/seo";
import {
  createDefaultSiteImagesConfig,
  normalizeSiteImagesConfig,
  type SiteImagesConfig,
  type SiteImageSlot,
} from "../core/config/siteImages";
import {
  createDefaultSiteContentConfig,
  normalizeSiteContentConfig,
  type SiteContentConfig,
  type SiteTextSlot,
} from "../core/config/siteContent";
import {
  normalizeCustomerStoriesConfig,
  type CustomerStoriesConfig,
  type CustomerStory,
  type StoryTranslationView,
} from "../core/config/customerStories";

/** What the admin's translations panel shows: the target languages and one row per story × language. */
export interface StoryTranslationsOverview {
  locales: string[];
  items: StoryTranslationView[];
}
import {
  createDefaultCatalogMediaConfig,
  normalizeCatalogMediaConfig,
  type CatalogMediaConfig,
} from "../core/config/catalogMedia";
import {
  createDefaultPromptsConfig,
  normalizePromptsConfig,
  type PromptsConfig,
} from "../core/config/prompts";
import {
  createDefaultEmailConfig,
  normalizeEmailConfig,
  type EmailConfig,
} from "../core/config/emailConfig";
import {
  createDefaultEmailStats,
  normalizeEmailStats,
  type EmailStats,
} from "../core/config/emailStats";
import {
  createDefaultSlackConfig,
  normalizeSlackConfig,
  type SlackConfig,
} from "../core/config/slackConfig";
import {
  createDefaultLegalConfig,
  normalizeLegalConfig,
  type LegalConfig,
  type LegalRole,
} from "../core/config/legal";
import {
  createDefaultCookieConfig,
  normalizeCookieConfig,
  type CookieConfig,
} from "../core/config/cookieConfig";
import {
  createDefaultAnnouncementsConfig,
  normalizeAnnouncementsConfig,
  type AnnouncementsConfig,
} from "../core/config/announcements";
import type { BlogImage, BlogIndex, BlogPost } from "../core/config/blog";
import type { BlogStats, BlogStatsListItem } from "../core/config/blogStats";
import type { LandingImage, LandingPage, LandingPagesIndex } from "../core/config/landingPages";
import type { SlackChannel } from "../core/notify/registry";
import type { EmailTemplateId } from "../core/email/types";
import type { ActionCostReport, CostGranularity } from "../core/analytics/types";

/** Result of a live margin preview (server fetches a provider quote when able). */
export interface MarginPreview {
  breakdown: MarginBreakdown;
  live: boolean;
  quoteError?: string;
}

/** One SKU's verdict from probing the print provider. */
export interface SkuVerifyResult {
  productId: string;
  sku: string;
  /** "inconclusive" means the probe failed, NOT that the SKU is bad. */
  outcome: "ok" | "rejected" | "inconclusive";
  message?: string;
}

/** What the provider knows about one assembled SKU. */
export interface SkuMatrixEntry {
  sku: string;
  env: ProviderEnv;
  ok: boolean;
  at: number;
  pages?: { min: number; max: number };
  unitCost?: number;
  currency?: string;
  message?: string;
}

export interface SkuCheck {
  entry: SkuMatrixEntry;
  /** False when the answer came from the cache rather than the provider. */
  fresh: boolean;
}

/** One probe taken while measuring cost against the provider. */
export interface CostSample {
  pages: number;
  copies: number;
  unitCost: number;
  /** Which variant was priced (`print/paper`); absent ⇒ the base variant. */
  variant?: string;
}

/** One variant's measured per-page rate. */
export interface VariantCostSample {
  key: string;
  label: string;
  perPage: number;
  residual: number;
}

export interface CalibrationResult {
  ok: boolean;
  message?: string;
  /**
   * Set when the cost fit worked but shipping couldn't be measured. Reported
   * separately because a passthrough product is still unsellable in that state,
   * and folding it into `ok` is how it used to go unnoticed.
   */
  shippingMessage?: string;
  /**
   * The provider rate-limited part of this run. Distinct from failure: the
   * numbers we did get are good, but the gaps are ours, not the catalog's.
   */
  throttled?: boolean;
  /** How many variants went unmeasured because we were throttled. */
  variantsThrottled?: number;
  env: ProviderEnv;
  currency?: string;
  table?: ProductDefinition["cost"]["table"];
  variantPerPage?: Record<string, number>;
  variants: VariantCostSample[];
  shippingRows?: ProductDefinition["shipping"]["fallback"];
  shippingFallback?: number;
  /** Page bounds the provider itself reported. */
  discoveredPages?: { min: number; max: number };
  samples: CostSample[];
  /** How far the worst sample missed the fitted line. */
  fitResidual?: number;
}

/** Per-step outcome of {@link AppConfigState.remeasureShipping}. */
export interface RemeasureSummary {
  ok: boolean;
  steps: { step: "coverage" | "formats" | "rates" | "publish"; ok: boolean; detail: string }[];
}

export interface CalibrationOutcome {
  result: CalibrationResult;
  config: ProductsConfig;
  /** This product's row for the catalog-wide report, when it ran as part of one. */
  run?: CatalogCalibrationRun;
}

/** One product's outcome from a catalog-wide cost measurement. */
export interface CatalogCalibrationRun {
  productId: string;
  name: string;
  sku: string;
  ok: boolean;
  message?: string;
  shippingMessage?: string;
  /** The provider rate-limited this product: re-run rather than reconfigure. */
  throttled?: boolean;
  currency?: string;
  before: { basePerUnit: number; perPage: number };
  after?: { basePerUnit: number; perPage: number };
  variants?: { measured: number; offered: number };
  variantsThrottled?: number;
}

export interface SkuVerifySummary {
  env: ProviderEnv;
  results: SkuVerifyResult[];
  ok: number;
  rejected: number;
  inconclusive: number;
  /** The catalog after the verdicts were persisted. */
  config: ProductsConfig;
}

interface AppConfigState {
  modelConfig: ModelConfig;
  artStyles: ArtStylesConfig;
  /** Admin overlay for the structural page layouts (titles, sizes, showcase). */
  layouts: LayoutsConfig;
  /** Public estimate projection of the operational image controls. */
  generationTuning: GenerationTuningConfig;
  /** Reusable, immutable SVG shapes applied non-destructively to images. */
  imageMasks: ImageMasksConfig;
  /**
   * LEGACY age guidance. Still subscribed because the audience resolver layers
   * it underneath the new document for deployments that customised it.
   */
  ageWriting: AgeWritingConfig;
  /** Age bands and every editorial guardrail attached to them. */
  audience: AudienceConfig;
  /** Per-age-band story themes, stylistic devices and drafting rules. */
  storyCraft: StoryCraftConfig;
  /** Age/format-aware font-size recommendation coefficients. */
  typography: TypographyConfig;
  /** Book-content languages and the certified fonts offered for each one. */
  bookLanguages: BookLanguagesConfig;
  /**
   * PUBLIC cost projection (`appConfig/modelCostsPublic`): flat per-image
   * estimates only, derived server-side. Powers storefront Spark estimates.
   * The full provider rate table is admin-only — see `adminModelCosts`.
   */
  modelCosts: ModelCostTable;
  /**
   * Full rate table (admin-only doc). Empty until subscribeAdminModelCosts is
   * called (the admin dashboard does) and the admin-gated read succeeds.
   */
  adminModelCosts: ModelCostTable;
  /** Rolling window of recent per-call image costs (for Spark estimate ranges). */
  imageCostStats: ImageCostStats;
  /** Rolling window of recent render durations (for time estimate ranges). */
  latencyStats: LatencyStats;
  /** Public product projection (storefront-facing; resolved prices, no internals). */
  products: PublicProductsConfig;
  /**
   * The countries we currently sell to — the ceiling every destination check
   * intersects with.
   *
   * Starts EMPTY, which allows nothing. That's deliberate: before the snapshot
   * arrives the honest answer is "we don't know yet", and a picker that briefly
   * offers a country we don't ship to sends the customer down a path checkout
   * will refuse.
   */
  markets: MarketRegistry;
  /** Whether the public markets snapshot has resolved (success or failure). */
  marketsLoaded: boolean;
  /**
   * What the print provider was discovered to run to each country. Read-only
   * evidence from the backend sweep; the admin Markets tab renders it beside
   * the enabled flags so opening a country nobody can ship to is visible.
   */
  marketCapability: MarketCapabilityConfig;
  /**
   * The same evidence, per FORMAT — what the printer will make and how it gets
   * it there, for each book in each open market.
   *
   * Separate from `marketCapability` because it answers a different question:
   * that one is "do we reach this country at all", this one is "does this
   * binding exist there, and on which speeds". A hardcover to Australia is
   * imported and loses Standard Plus; the country-level answer can't see that.
   * The storefront doesn't read this directly — the rates baked into `products`
   * already carry the verdict — but the admin needs the matrix to explain one.
   */
  productCapability: ProductCapabilityConfig;
  /** Catalog-wide pricing economics (currencies, FX, fees, tax). */
  pricingSettings: PricingSettings;
  /** The Sparks economy (world-readable; also used by the admin editor). */
  sparks: SparksConfig;
  /** The referral program (world-readable so the studio can show the live offer). */
  referral: ReferralConfig;
  /**
   * False when `appConfig/referral` hasn't been written yet, in which case
   * `referral` is the projection of the legacy `sparks.referral` settings — the
   * same fallback the backend applies.
   */
  referralDocExists: boolean;
  /**
   * Live marketing campaigns, as the PUBLIC projection: drafts, budgets, admin
   * notes and allowlists are stripped server-side. It's world-readable because the
   * studio has to answer "what would this action earn me?" without a round trip,
   * and it can only do that from the real rules.
   */
  campaigns: CampaignsConfig;
  /**
   * Whether the coupon engine is on — the ONLY thing the coupon catalog
   * publishes.
   *
   * Unlike campaigns, no rules are exposed: every code is validated server-side
   * on entry, so the client needs none, and a world-readable copy of the catalog
   * would hand out every unredeemed code in the system. This one boolean exists
   * purely so checkout knows whether to render a code field at all — offering
   * one that can never work is worse than not offering one.
   */
  couponsEnabled: boolean;
  /**
   * Buyers pay inside the app (Stripe Elements) instead of on Stripe's page
   * (`appConfig/checkout.inApp`, written only by the server, which refuses to
   * switch it on without a publishable key). While on, the button that opens
   * the pay step says "Continue to payment" and the pay step's own button
   * carries the binding § 312j wording.
   */
  inAppPayment: boolean;
  /**
   * The affiliate scope map. NOT a live snapshot like the rest: it lives in the
   * admin-only `adminSettings/affiliates` doc, so it's fetched through the
   * backend when the admin tab opens.
   */
  affiliates: AffiliateConfig;
  /**
   * The FULL market registry with admin notes — the private
   * `adminSettings/markets` doc, fetched through the backend when the Markets
   * tab opens. Distinct from `markets`, which is the world-readable projection
   * every geo check uses.
   */
  adminMarkets: MarketsConfig;
  /**
   * The catalog-wide shipping policy — private `adminSettings/shipping`,
   * fetched through the backend when an admin tab needs it.
   *
   * Deliberately has NO public counterpart. Everything the storefront needs is
   * already baked into `products` by the catalog projection, so the picker and
   * the price table can't disagree with each other about what's on sale.
   *
   * Until it loads this is the seeded default (every speed, cost at no markup),
   * which understates shipping revenue and therefore understates margin — the
   * conservative direction for the admin panels that read it.
   */
  shippingSettings: ShippingSettings;
  /** Public subscription plans (storefront-facing; no Stripe internals). */
  plans: PublicPlansConfig;
  /** Global branding (the share watermark asset + appearance). */
  branding: BrandingConfig;
  /** The admin-built QR code library (Marketing → QR codes). */
  qrCodes: QrCodesConfig;
  /** Marketing SEO config (landing-page metadata + structured data). */
  seo: SeoConfig;
  /** Landing-page illustrations (inline drag-&-drop editor). */
  siteImages: SiteImagesConfig;
  /** Landing-page copy overrides (inline text editor). */
  siteContent: SiteContentConfig;
  /** Catalog pictures (print options, books, the ebook, packs), by `scope/id`. */
  catalogMedia: CatalogMediaConfig;
  /** Admin-editable LLM prompt templates. */
  prompts: PromptsConfig;
  /**
   * The Chat studio's settings. The document is absent until an admin saves
   * one, so this is the shipped default until then — see `core/config/guide.ts`.
   */
  guide: GuideConfig;
  /**
   * System + marketing email config (senders, toggles, footer). Admin-only —
   * it holds the support inbox and contact recipient, so it is NOT part of the
   * public snapshot set; call {@link loadEmailConfig} to populate it.
   */
  emailConfig: EmailConfig;
  /** Aggregate email delivery statistics (sent/delivered/opened/bounced…). */
  emailStats: EmailStats;
  /** Per-message Slack notification toggles. */
  slackConfig: SlackConfig;
  /** Legal documents (dynamic URL list + roles + consent versions). */
  legal: LegalConfig;
  /** Cookie consent banner config (copy, categories, consent version). */
  cookieConfig: CookieConfig;
  /** Marketing announcement banners (Marketing → Announcements). */
  announcements: AnnouncementsConfig;
  loaded: boolean;
  /**
   * Config docs (by `appConfig/{id}`) whose first snapshot has arrived — or
   * failed. Until then the matching fields above hold DEFAULTS, not the saved
   * values, so a screen that renders them should wait (see `useConfigDocsStatus`).
   */
  loadedDocs: Record<string, boolean>;
  /** Docs whose listener errored (permission denied, offline…). Their fields stay at defaults. */
  failedDocs: Record<string, boolean>;
  unsubs: Unsubscribe[];
  subscribedDocs: Set<string>;
  adminCostsUnsub: Unsubscribe | null;

  /**
   * Begin live subscriptions to the config docs for a surface (idempotent and
   * additive — calling `subscribe("admin")` after `subscribe("studio")` attaches
   * only the remaining admin-only listeners).
   */
  subscribe: (scope?: "studio" | "account" | "marketing-edit" | "admin") => void;
  stop: () => void;
  /**
   * Live-subscribe to the FULL rate table (admin-only Firestore doc). Called by
   * the admin dashboard; rules deny it for everyone else (state stays null).
   */
  subscribeAdminModelCosts: () => void;

  // Admin writes (enforced server-side; the snapshot reflects the result).
  saveModelConfig: (config: ModelConfig) => Promise<void>;
  /** Atomically publish model routing and the matching private/public costs. */
  saveModelSetup: (config: ModelConfig, costs: ModelCostTable) => Promise<void>;
  /**
   * Which live model checks a draft needs before it can be saved (free: nothing
   * is sent to a provider). A draft is a model setup, generation tuning, or both;
   * what is missing means "as published". `scope: "all"` lists every call the
   * setup makes, not only what changed.
   */
  planModelChecks: (
    draft: ModelCheckDraft,
    opts?: { scope?: "changed" | "all"; force?: boolean },
  ) => Promise<ProbeReport>;
  /** Run one live check (one provider call) and keep its result on the server. */
  runModelCheck: (draft: ModelCheckDraft, signature: string, check: ProbeCheckName) => Promise<ProbeCheck>;
  /**
   * Start a durable check run on the server (it survives a closed tab). With
   * `publish`, the server saves the draft when every check passes.
   */
  startModelCheckRun: (
    target: ModelCheckTarget,
    draft: ModelCheckDraft,
    opts: { publish: boolean; force?: boolean },
  ) => Promise<ModelCheckRun>;
  modelCheckRunOp: (target: ModelCheckTarget, op: "stop" | "resume" | "dismiss") => Promise<void>;
  saveArtStyles: (config: ArtStylesConfig) => Promise<ArtStylesConfig>;
  saveLayouts: (config: LayoutsConfig) => Promise<void>;
  loadGenerationTuning: () => Promise<GenerationTuningConfig>;
  saveGenerationTuning: (config: GenerationTuningConfig) => Promise<void>;
  /** Upload a showcase image for a layout; returns the stored example. */
  uploadLayoutImage: (
    layoutId: string,
    base64: string,
    mimeType: string,
    meta?: { shape?: string; side?: string; alt?: string },
  ) => Promise<void>;
  uploadImageMask: (name: string, base64: string, mimeType: string) => Promise<void>;
  patchImageMask: (
    id: string,
    patch: { name?: string; archived?: boolean; starter?: boolean },
  ) => Promise<void>;
  saveAgeWriting: (config: AgeWritingConfig) => Promise<void>;
  saveAudience: (config: AudienceConfig) => Promise<void>;
  saveStoryCraft: (config: StoryCraftConfig) => Promise<void>;
  saveTypography: (config: TypographyConfig) => Promise<void>;
  saveBookLanguages: (config: BookLanguagesConfig) => Promise<void>;
  /**
   * Publish the Chat studio's settings. The server re-normalizes, so the
   * response — not the draft that was sent — is what lands in the store.
   */
  saveGuide: (config: GuideConfig) => Promise<void>;
  /** What the guide settings were before each of the last saves (admin-only). */
  loadGuideVersions: () => Promise<GuideVersionSummary[]>;
  /** Put a kept version back; the settings it replaces are kept in turn. */
  restoreGuideVersion: (id: string) => Promise<void>;
  saveModelCosts: (table: ModelCostTable) => Promise<void>;
  /**
   * Save the Financial settings. When a currency's tax behavior changed, the
   * backend re-syncs the membership prices into Stripe; `planSync` says how
   * that went (empty lists when nothing needed syncing).
   */
  savePricingSettings: (
    settings: PricingSettings,
  ) => Promise<{ planSync: { synced: string[]; failed: { env: string; error: string }[] } }>;
  saveSparksConfig: (config: SparksConfig) => Promise<void>;
  /** Authoritative config (projects legacy sparks.referral when no doc exists yet). */
  loadReferralConfig: () => Promise<ReferralConfig>;
  saveReferralConfig: (config: ReferralConfig) => Promise<void>;
  /** Funnel report for the referral program (admin-only). */
  loadReferralStats: (from?: number, to?: number) => Promise<ReferralStatsSummary>;
  /** Pay out a reward the limits held for review, or decline it for good. */
  resolveHeldReward: (rewardId: string, verdict: "release" | "decline") => Promise<void>;
  /** Void every still-unaccepted invitation (misconfiguration emergency). */
  voidUnacceptedInvitations: (reason?: string) => Promise<number>;
  /** The full campaign config, including drafts (admin-only, so an explicit fetch). */
  loadCampaignsConfig: () => Promise<CampaignsConfig>;
  saveCampaignsConfig: (config: CampaignsConfig) => Promise<CampaignsConfig>;
  /**
   * Dry-run a campaign against real accounts. Takes the campaign by value rather
   * than by id so a draft that hasn't been saved yet can be costed — which is the
   * only moment the number is any use.
   */
  simulateCampaign: (
    campaign: Campaign,
    event?: { trigger?: CampaignTrigger; itemType?: DiscountItemType; amount?: number },
  ) => Promise<SimulationResult>;
  /** Daily series + measured lift for one campaign. */
  loadCampaignReport: (campaignId: string, from?: number, to?: number) => Promise<CampaignReport>;
  /** The full coupon catalog, including drafts (admin-only, so an explicit fetch). */
  loadCouponsConfig: () => Promise<CouponsConfig>;
  saveCouponsConfig: (config: CouponsConfig) => Promise<CouponsConfig>;
  /** Every coupon with its live counters — the Coupons tab's list. */
  loadCouponRows: () => Promise<{ enabled: boolean; coupons: CouponRow[] }>;
  /** Daily series, rejection breakdown and remaining caps for one coupon. */
  loadCouponReport: (couponId: string, from?: number, to?: number) => Promise<CouponReport>;
  /**
   * Mint a batch of single-use codes. The strings come back ONCE, in this
   * response — afterwards they're only ever shown masked, so the caller has to
   * hand them to the operator now or not at all.
   */
  generateCouponCodes: (
    couponId: string,
    args: { count: number; length?: number; prefix?: string },
  ) => Promise<{ batchId: string; created: number; codes: string[] }>;
  /** Every code for a coupon, masked, with its usage — the leak-hunting view. */
  loadCouponCodes: (couponId: string) => Promise<CouponCodeRow[]>;
  /** Kill a leaked batch, or every code for a coupon. */
  revokeCouponCodes: (couponId: string, batchId?: string) => Promise<number>;
  /**
   * Attach a no-code coupon to one account by hand (the make-good path).
   *
   * Takes a uid or an email, because an operator working a support ticket has
   * the latter. The server resolves it and returns the uid it landed on, so the
   * caller can say who actually got it.
   */
  grantCoupon: (
    couponId: string,
    account: { uid?: string; email?: string },
  ) => Promise<{ granted: boolean; uid?: string; summary?: string; message?: string }>;
  /** Who holds this coupon, newest first — including revoked grants. */
  loadCouponGrants: (couponId: string) => Promise<CouponGrantRow[]>;
  /** Take a hand-granted coupon back off an account. */
  revokeCouponGrant: (couponId: string, uid: string) => Promise<void>;
  /** Recent redemptions, for the report's activity list and for support. */
  loadCouponRedemptions: (couponId?: string) => Promise<CouponRedemptionRow[]>;
  /** Cancel one redemption, handing the use back. */
  voidCouponRedemption: (id: string) => Promise<boolean>;
  /** What a (possibly unsaved) coupon would take off an order of this size. */
  simulateCoupon: (
    coupon: Coupon,
    subtotal: number,
  ) => Promise<{ percentOff: number; discountAmount: number }>;
  /** Payouts waiting on a human decision, oldest first. */
  loadHeldRedemptions: () => Promise<HeldRedemptionView[]>;
  /** Pay out a redemption an approval or a limit held, or void it for good. */
  resolveHeldRedemption: (redemptionId: string, verdict: "release" | "void") => Promise<void>;
  /**
   * The profiling question sets (admin-only doc, so an explicit fetch).
   *
   * There's no store slot for these and no snapshot listener: no customer-facing
   * screen renders a survey it picked for itself. The capture card asks the server
   * what to show and gets back at most one, already targeted and sampled.
   */
  loadSurveysConfig: () => Promise<SurveysConfig>;
  saveSurveysConfig: (config: SurveysConfig) => Promise<SurveysConfig>;
  /** Answers cross-tabulated against lifetime revenue, per survey. */
  loadSurveyReports: (surveyId?: string, filter?: SurveyReportFilter) => Promise<SurveyReport[]>;
  /** Download one survey's responses as a CSV, with the same filter as the report. */
  downloadSurveyCsv: (surveyId: string, filter?: SurveyReportFilter) => Promise<void>;
  /** The market registry with admin notes (admin-only doc, so an explicit fetch). */
  loadMarketsConfig: () => Promise<MarketsConfig>;
  saveMarketsConfig: (config: MarketsConfig) => Promise<MarketsConfig>;
  /**
   * Re-ask the print provider what it ships where. Long-running (~one request
   * per country) and resumable: a throttled run leaves the countries it
   * couldn't reach as `unknown` and re-running fills only those.
   */
  sweepMarketCapability: (opts?: { force?: boolean; sku?: string }) => Promise<MarketSweepSummary>;
  /**
   * Where each open market stands (sellable products, refusals, gaps), and
   * which still have work the scheduled onboarding job will finish.
   */
  loadMarketOnboarding: () => Promise<{ markets: MarketOnboardingReport[]; pending: string[] }>;
  /**
   * Make one open market sellable: probe coverage, measure shipping per format,
   * republish the catalog. One country per call so it stays inside the request
   * timeout; the caller loops over the markets it just opened.
   */
  onboardMarket: (country: string) => Promise<MarketOnboardingReport>;
  /**
   * Re-ask the printer what it will make for each format in each open market.
   *
   * Far cheaper than the country sweep — active formats × open markets rather
   * than the whole world — but the same resumable contract: a throttled run
   * leaves cells `unknown` and re-running fills only those.
   */
  sweepProductCapability: (opts?: { force?: boolean }) => Promise<ProductSweepSummary>;
  /** The catalog-wide shipping policy (admin-only doc, so an explicit fetch). */
  loadShippingSettings: () => Promise<ShippingSettings>;
  /**
   * Save it, and re-project the catalog — which the backend does, because the
   * published rates are derived from this document and would otherwise keep
   * advertising the old policy until something else happened to trigger a
   * projection.
   */
  saveShippingSettings: (config: ShippingSettings) => Promise<ShippingSettings>;
  /**
   * What saving a policy would change, without saving it.
   *
   * The consequences of a shipping edit are two joins from the form — one
   * unticked speed can withdraw it from ninety countries — so the diff is the
   * only honest way to review one.
   */
  previewShippingSettings: (candidate: ShippingSettings) => Promise<ShippingPreview>;
  /**
   * Rebuild the public product projection from the private documents.
   *
   * Every write that affects it already does this, so needing it by hand means
   * something got out of step. Cheap and idempotent.
   */
  reprojectProducts: () => Promise<void>;
  /**
   * Coverage, then rates, then publish — the whole derivation, in order.
   *
   * Orchestrated here rather than in one backend route because the middle step
   * is a per-product loop: a full catalog is far more provider round trips than
   * fit in a single request, and each product persists as it goes so a late
   * failure keeps the earlier work.
   */
  remeasureShipping: (opts?: {
    env?: ProviderEnv;
    force?: boolean;
    onProgress?: (step: string) => void;
  }) => Promise<RemeasureSummary>;
  /** The affiliate scope map (admin-only doc, so an explicit fetch). */
  loadAffiliateConfig: () => Promise<AffiliateConfig>;
  saveAffiliateConfig: (config: AffiliateConfig) => Promise<void>;
  /** Everything the affiliate dashboard shows, read from the local mirror. */
  loadAffiliateOverview: (ping?: boolean) => Promise<AffiliateOverview>;
  /** Pull Rewardful now instead of waiting for tonight's reconcile. */
  syncAffiliates: (prune?: boolean) => Promise<AffiliateSyncStatus>;
  saveSeoConfig: (config: SeoConfig) => Promise<void>;
  savePrompts: (config: PromptsConfig) => Promise<void>;
  /**
   * Fetch the admin-only email config. Also reports whether the ZeptoMail token
   * secret is present, so the editor can warn when sending is unconfigured.
   */
  loadEmailConfig: () => Promise<{ config: EmailConfig; configured: boolean }>;
  saveEmailConfig: (config: EmailConfig) => Promise<void>;
  /** Send a template with its sample vars to a test recipient (admin by default). */
  sendTestEmail: (templateId: EmailTemplateId, to?: string) => Promise<void>;
  saveSlackConfig: (config: SlackConfig) => Promise<void>;
  /** Post a real test notification to a Slack channel to verify the webhook. */
  sendTestSlack: (channel: SlackChannel) => Promise<void>;
  saveLegal: (config: LegalConfig) => Promise<void>;
  /** Email every user about a material change to a legal document (bulk send). */
  notifyPolicyUpdate: (role: LegalRole) => Promise<{ recipients: number; sent: number }>;
  saveCookieConfig: (config: CookieConfig) => Promise<void>;
  saveAnnouncementsConfig: (config: AnnouncementsConfig) => Promise<void>;
  /** Send a sample contact-form message to the configured contact inbox. */
  sendTestContact: () => Promise<void>;
  uploadArtStyleImage: (
    styleId: string,
    base64: string,
    mimeType: string,
  ) => Promise<ArtStyleExample>;
  removeArtStyleImage: (styleId: string, storagePath: string) => Promise<void>;
  uploadArtStyleReference: (
    styleId: string,
    base64: string,
    mimeType: string,
  ) => Promise<GenerationStyleReference>;
  clearArtStyleReference: (styleId: string) => Promise<void>;

  // Landing-page inline editing (admin, gated in the UI; enforced server-side).
  uploadSiteImage: (slot: SiteImageSlot, base64: string, mimeType: string, alt?: string) => Promise<void>;
  updateSiteImageAlt: (slot: SiteImageSlot, alt: string) => Promise<void>;
  removeSiteImage: (slot: SiteImageSlot) => Promise<void>;
  restoreSiteImage: (slot: SiteImageSlot, storagePath: string) => Promise<void>;
  deleteSiteImageVersion: (slot: SiteImageSlot, storagePath: string) => Promise<void>;
  saveSiteText: (slot: SiteTextSlot, value: string) => Promise<void>;
  resetSiteText: (slot: SiteTextSlot) => Promise<void>;
  /**
   * Customer stories. The full record (drafts, consent, source) is admin-only,
   * so it is fetched/saved through the backend rather than live-subscribed; the
   * public, published-only projection is what the landing page reads.
   */
  loadCustomerStories: () => Promise<CustomerStoriesConfig>;
  saveCustomerStories: (stories: CustomerStory[]) => Promise<CustomerStoriesConfig>;
  /** Per story × language: state and text of the machine translations (admin only). */
  loadStoryTranslations: () => Promise<StoryTranslationsOverview>;
  /** Replace the machine's text with the admin's own wording. */
  saveStoryTranslationOverride: (input: {
    storyId: string;
    locale: string;
    quote: string;
    detail: string;
  }) => Promise<StoryTranslationsOverview>;
  /** Discard one translation and make a fresh one. */
  retranslateStory: (storyId: string, locale: string) => Promise<StoryTranslationsOverview>;
  /** Queue every missing/failed translation now; resolves with how many were queued. */
  translateMissingStories: () => Promise<StoryTranslationsOverview & { queued: number }>;

  // Catalog pictures, keyed `scope/id` (see `catalogMedia.ts`).
  uploadCatalogPhoto: (
    key: string,
    base64: string,
    mimeType: string,
    alt: string,
    caption?: string,
  ) => Promise<void>;
  /** Retire, reinstate, retitle, or promote a picture to the item's thumbnail. */
  patchCatalogPhoto: (
    key: string,
    storagePath: string,
    patch: { active?: boolean; alt?: string; caption?: string; makePrimary?: boolean },
  ) => Promise<void>;
  /** Permanently forget a picture and delete the stored file. */
  deleteCatalogPhoto: (key: string, storagePath: string) => Promise<void>;

  // Branding — brand identity, image assets, and the share watermark.
  saveBrandingInfo: (patch: {
    brandName?: string;
    tagline?: string;
    colors?: Partial<BrandColors>;
    backCoverLogoSizeCm?: number;
  }) => Promise<void>;
  uploadBrandingAsset: (slot: BrandAssetSlot, base64: string, mimeType: string, alt?: string) => Promise<void>;
  removeBrandingAsset: (slot: BrandAssetSlot) => Promise<void>;
  restoreBrandingAsset: (slot: BrandAssetSlot, storagePath: string) => Promise<void>;
  deleteBrandingAssetVersion: (slot: BrandAssetSlot, storagePath: string) => Promise<void>;
  uploadWatermark: (base64: string, mimeType: string, opacity?: number, scale?: number) => Promise<void>;
  updateWatermarkAppearance: (patch: { opacity?: number; scale?: number }) => Promise<void>;
  removeWatermark: () => Promise<void>;
  restoreWatermark: (storagePath: string) => Promise<void>;
  deleteWatermarkVersion: (storagePath: string) => Promise<void>;

  // QR code library (Marketing → QR codes) — a named, reusable set of QR codes
  // rendered by our own generator, any of which other features can point at by id.
  createQrCode: (input: QrCodeInput) => Promise<QrCode>;
  updateQrCode: (id: string, input: QrCodeInput) => Promise<QrCode>;
  deleteQrCode: (id: string) => Promise<void>;
  restoreQrCodeVersion: (id: string, storagePath: string) => Promise<void>;
  deleteQrCodeVersion: (id: string, storagePath: string) => Promise<void>;
  /** Render without saving — no Storage write, no history entry. */
  previewQrCode: (input: QrCodeInput) => Promise<{ contentType: string; base64: string }>;
  /** Scan counts per tracked code id. Untracked codes never appear — their
   *  scans go straight to the destination without touching a server. */
  loadQrScanStats: () => Promise<Record<string, QrScanStats>>;
  /** Complete scan → account → coupon grant → paid-use acquisition funnel. */
  loadQrAnalysis: (from?: number, to?: number) => Promise<QrAnalysisReport>;

  // Subscription plans (admin). The PUBLIC projection lives in `plans`; the full
  // config (incl. Stripe ids) is fetched on demand from the backend.
  loadAdminPlans: () => Promise<PlansConfig>;
  savePlan: (plan: PlanDefinition) => Promise<PlanDefinition>;
  savePlansConfig: (config: PlansConfig) => Promise<PlansConfig>;
  deletePlanById: (id: string) => Promise<PlansConfig>;
  /** `env` targets a specific Stripe environment (default: whichever is active). */
  syncPlans: (env?: BillingEnv) => Promise<PlansConfig>;

  /** Per-action cost intelligence (avg/high/low + frequency + realized margin + time-series). */
  loadActionCosts: (opts: {
    from: number;
    to: number;
    granularity: CostGranularity;
  }) => Promise<ActionCostReport>;

  // Product catalog (admin). The full config (incl. cost/margin) is fetched on
  // demand — the private doc is not client-readable; only the public projection
  // is in `products`.
  loadAdminProducts: () => Promise<ProductsConfig>;
  saveProduct: (product: ProductDefinition) => Promise<ProductDefinition>;
  deleteProductById: (id: string) => Promise<ProductsConfig>;
  seedProducts: () => Promise<ProductsConfig>;
  previewMargin: (
    product: ProductDefinition,
    scenario: {
      pages: number;
      copies: number;
      currency: string;
      country?: string;
      region?: string;
      /** Quote and price this variant instead of the product's base SKU. */
      variant?: VariantSelection;
    },
  ) => Promise<MarginPreview>;
  /** Probe SKUs against a provider environment and persist the verdicts. */
  verifyProducts: (opts?: { env?: ProviderEnv; id?: string }) => Promise<SkuVerifySummary>;
  /**
   * Derive a product's cost table from live provider quotes.
   *
   * Also how the catalog is measured: the admin calls this in a loop rather
   * than hitting the catalog-wide endpoint, because a full sweep is far too
   * many provider round trips to finish inside one request, and per-product
   * calls persist as they go.
   */
  calibrateProductCost: (id: string, env?: ProviderEnv) => Promise<CalibrationOutcome>;
  /** Ask the provider whether an assembled SKU exists. */
  checkSku: (sku: string, opts?: { env?: ProviderEnv; pages?: number; refresh?: boolean }) => Promise<SkuCheck>;

  // Blog / articles (admin). Full posts live in the `blog` Firestore collection
  // (not client-writable); the public projection is read server-side. These
  // admin actions go through the admin-gated backend.
  loadAdminPosts: () => Promise<BlogPost[]>;
  savePost: (post: BlogPost, originalSlug?: string) => Promise<{ post: BlogPost; index: BlogIndex }>;
  deletePost: (slug: string) => Promise<BlogIndex>;
  seedPosts: () => Promise<{ added: number; index: BlogIndex }>;
  uploadPostImage: (
    slug: string,
    base64: string,
    mimeType: string,
    alt?: string,
  ) => Promise<BlogImage>;
  /** Full analytics aggregate for one post (admin dashboard). */
  loadBlogStats: (slug: string) => Promise<BlogStats>;
  /** Lightweight per-post totals for the admin list. */
  loadAllBlogStats: () => Promise<BlogStatsListItem[]>;

  // Landing pages (admin). Full pages live in the `landingPages` collection;
  // the public projection is read server-side. Like the blog, every write goes
  // through the admin-gated backend. `originalId` is the doc id the editor
  // opened, so a rename moves the document rather than duplicating it.
  loadAdminLandingPages: () => Promise<LandingPage[]>;
  saveLandingPage: (
    page: LandingPage,
    originalId?: string,
  ) => Promise<{ page: LandingPage; index: LandingPagesIndex }>;
  deleteLandingPage: (id: string) => Promise<LandingPagesIndex>;
  seedLandingPages: () => Promise<{ added: number }>;
  uploadLandingImage: (
    slug: string,
    base64: string,
    mimeType: string,
    alt?: string,
  ) => Promise<LandingImage>;
  /** Analytics aggregate for one page (keyed by `landingStatsKey`). */
  loadLandingStats: (key: string) => Promise<BlogStats>;
  /** Per-page totals for the admin list, keyed by `landingStatsKey`. */
  loadAllLandingStats: () => Promise<BlogStatsListItem[]>;

  /** Ask the server to read the provider's pricing docs and suggest a cost. */
  suggestCost: (
    provider: ProviderId,
    modelId: string,
    modality: "text" | "image",
  ) => Promise<CostSuggestionResult>;
  /** Validate a live OpenAI/Google model and fetch its official rates. */
  resolveModel: (modelId: string, provider?: ProviderId) => Promise<ModelResolutionResult>;

  /**
   * Batch suggest: one server call, grouped by provider (one LLM call each, run
   * in parallel). Returns one result per requested model.
   */
  suggestCosts: (
    targets: Array<{ provider: ProviderId; modelId: string }>,
  ) => Promise<CostSuggestionResult[]>;
}

async function putJson(path: string, body: unknown): Promise<unknown> {
  const res = await backendFetch(path, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error((await safeError(res)) ?? "Request failed.");
  return res.json();
}

async function postJsonBody(path: string, body: unknown): Promise<unknown> {
  const res = await backendFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error((await safeError(res)) ?? "Request failed.");
  return res.json();
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * The server refused to delete a plan because subscriptions have used it. The
 * message explains why and points to the "Retired" status instead.
 */
export class PlanInUseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlanInUseError";
  }
}

async function safeError(res: Response): Promise<string | null> {
  try {
    const json = (await res.json()) as { error?: { message?: string } };
    return json.error?.message ?? null;
  } catch {
    return null;
  }
}

function publishAudienceSource(state: {
  audience: AudienceConfig;
  ageWriting: AgeWritingConfig;
  storyCraft: StoryCraftConfig;
}): void {
  setActiveAudienceSource({
    audience: state.audience,
    ageWriting: state.ageWriting,
    storyCraft: state.storyCraft,
  });
}

export const useAppConfigStore = create<AppConfigState>((set, get) => ({
  modelConfig: createDefaultModelConfig(),
  artStyles: createDefaultArtStylesConfig(),
  layouts: createDefaultLayoutsConfig(),
  generationTuning: createDefaultGenerationTuningConfig(),
  imageMasks: createDefaultImageMasksConfig(),
  ageWriting: createDefaultAgeWritingConfig(),
  audience: createDefaultAudienceConfig(),
  storyCraft: createDefaultStoryCraftConfig(),
  typography: createDefaultTypographyConfig(),
  bookLanguages: createDefaultBookLanguagesConfig(),
  modelCosts: createDefaultModelCostTable(),
  adminModelCosts: createDefaultModelCostTable(),
  imageCostStats: createDefaultImageCostStats(),
  latencyStats: createDefaultLatencyStats(),
  products: { version: 1, products: [], projectedAt: 0 },
  markets: EMPTY_MARKET_REGISTRY,
  marketsLoaded: false,
  marketCapability: createEmptyMarketCapability(),
  productCapability: createEmptyProductCapability(),
  pricingSettings: createDefaultPricingSettings(),
  sparks: createDefaultSparksConfig(),
  referral: createDefaultReferralConfig(),
  referralDocExists: false,
  campaigns: createDefaultCampaignsConfig(),
  couponsEnabled: false,
  inAppPayment: false,
  affiliates: createDefaultAffiliateConfig(),
  adminMarkets: { version: 1, markets: [], updatedAt: 0 },
  shippingSettings: createDefaultShippingSettings(),
  plans: { version: 1, plans: [] },
  branding: createDefaultBrandingConfig(),
  qrCodes: createDefaultQrCodesConfig(),
  seo: createDefaultSeoConfig(),
  siteImages: createDefaultSiteImagesConfig(),
  siteContent: createDefaultSiteContentConfig(),
  catalogMedia: createDefaultCatalogMediaConfig(),
  prompts: createDefaultPromptsConfig(),
  guide: createDefaultGuideConfig(),
  emailConfig: createDefaultEmailConfig(),
  emailStats: createDefaultEmailStats(),
  slackConfig: createDefaultSlackConfig(),
  legal: createDefaultLegalConfig(),
  cookieConfig: createDefaultCookieConfig(),
  announcements: createDefaultAnnouncementsConfig(),
  loaded: false,
  loadedDocs: {},
  failedDocs: {},
  unsubs: [],
  subscribedDocs: new Set<string>(),

  subscribe(scope = "studio") {
    const db = getFirebaseDb();
    const subscribed = get().subscribedDocs;
    const newUnsubs: Unsubscribe[] = [];

    const listen = (
      docId: string,
      onNext: (snap: { exists: () => boolean; data: () => unknown; get: (field: string) => unknown }) => void,
      onError?: () => void,
    ) => {
      if (subscribed.has(docId)) return;
      subscribed.add(docId);
      newUnsubs.push(
        onSnapshot(
          doc(db, "appConfig", docId),
          (snap) => {
            onNext(snap);
            // After `onNext`, so a reader that sees "loaded" also sees the data.
            const { loadedDocs, failedDocs } = get();
            if (!loadedDocs[docId] || failedDocs[docId]) {
              const { [docId]: _recovered, ...stillFailed } = failedDocs;
              set({ loadedDocs: { ...loadedDocs, [docId]: true }, failedDocs: stillFailed });
            }
          },
          () => {
            onError?.();
            set({
              loadedDocs: { ...get().loadedDocs, [docId]: true },
              failedDocs: { ...get().failedDocs, [docId]: true },
            });
          },
        ),
      );
    };

    const includeStudio = scope === "studio" || scope === "admin";
    const includeAccount = scope === "account" || includeStudio;
    const includeMarketingEdit = scope === "marketing-edit" || scope === "admin";
    const includeAdmin = scope === "admin";

    if (includeAccount) {
      listen(
        "models",
        (snap) => {
          set({ modelConfig: normalizeModelConfig(snap.exists() ? snap.data() : undefined), loaded: true });
        },
        () => set({ loaded: true }),
      );
      listen("products", (snap) => {
        set({ products: normalizePublicProductsConfig(snap.exists() ? snap.data() : undefined) });
      });
      listen(
        "markets",
        (snap) => {
          // A missing document leaves the registry empty rather than falling back
          // to the seed list: the seed is the BACKEND's answer for a first run,
          // and duplicating it here would let the client offer countries the
          // server hasn't actually opened.
          set({
            markets: registryOf(normalizePublicMarkets(snap.exists() ? snap.data() : undefined).enabled),
            marketsLoaded: true,
          });
        },
        () => set({ markets: EMPTY_MARKET_REGISTRY, marketsLoaded: true }),
      );
      listen("pricingSettings", (snap) => {
        set({ pricingSettings: normalizePricingSettings(snap.exists() ? snap.data() : undefined) });
      });
      listen("sparks", (snap) => {
        const sparks = normalizeSparksConfig(snap.exists() ? snap.data() : undefined);
        set({ sparks });
        // The legacy projection is derived from this doc, so a Sparks change has
        // to re-derive it (either doc can arrive first).
        if (!get().referralDocExists) set({ referral: referralConfigFromLegacy(sparks.referral) });
      });
      // With `models` and `sparks`, everything a picture is priced from: the
      // account page and wallet quote "pages left" too, not just the studio.
      listen("generationTuning", (snap) => {
        set({
          generationTuning: normalizeGenerationTuningConfig(
            snap.exists() ? snap.data() : undefined,
          ),
        });
      });
      // The public projection (per-image estimates only); the raw rate table
      // is admin-only and subscribed separately via subscribeAdminModelCosts.
      listen("modelCostsPublic", (snap) => {
        set({ modelCosts: normalizeModelCostTable(snap.exists() ? snap.data() : undefined) });
      });
      listen("imageCostStats", (snap) => {
        set({ imageCostStats: normalizeImageCostStats(snap.exists() ? snap.data() : undefined) });
      });
      listen("referral", (snap) => {
        // The backend projects the OLD `sparks.referral` settings until an admin
        // saves the new program once, so the client has to project them too —
        // otherwise the invite entry points stay hidden on a program that is
        // live server-side.
        set({ referralDocExists: snap.exists() });
        set({
          referral: snap.exists()
            ? normalizeReferralConfig(snap.data())
            : referralConfigFromLegacy(get().sparks.referral),
        });
      });
      listen("coupons", (snap) => {
        set({ couponsEnabled: snap.exists() && snap.get("enabled") === true });
      });
      listen("checkout", (snap) => {
        set({ inAppPayment: snap.exists() && snap.get("inApp") === true });
      });
      listen("plans", (snap) => {
        set({ plans: normalizePublicPlansConfig(snap.exists() ? snap.data() : undefined) });
      });
      listen("branding", (snap) => {
        set({ branding: normalizeBrandingConfig(snap.exists() ? snap.data() : undefined) });
      });
      listen("catalogMedia", (snap) => {
        set({
          catalogMedia: normalizeCatalogMediaConfig(snap.exists() ? snap.data() : undefined),
        });
      });
      listen("legal", (snap) => {
        set({ legal: normalizeLegalConfig(snap.exists() ? snap.data() : undefined) });
      });
      listen("cookieConfig", (snap) => {
        set({ cookieConfig: normalizeCookieConfig(snap.exists() ? snap.data() : undefined) });
      });
    }

    if (includeStudio) {
      listen("artStyles", (snap) => {
        set({ artStyles: normalizeArtStylesConfig(snap.exists() ? snap.data() : undefined) });
      });
      listen("layouts", (snap) => {
        set({ layouts: normalizeLayoutsConfig(snap.exists() ? snap.data() : undefined) });
      });
      listen("imageMasks", (snap) => {
        set({ imageMasks: normalizeImageMasksConfig(snap.exists() ? snap.data() : undefined) });
      });
      // The three age-band documents publish a shared snapshot as well as
      // store state: a few pure validators resolve bands with nowhere to thread
      // a config argument. See `core/config/activeAudience`.
      listen("ageWriting", (snap) => {
        set({ ageWriting: normalizeAgeWritingConfig(snap.exists() ? snap.data() : undefined) });
        publishAudienceSource(get());
      });
      listen("audience", (snap) => {
        set({ audience: normalizeAudienceConfig(snap.exists() ? snap.data() : undefined) });
        publishAudienceSource(get());
      });
      listen("storyCraft", (snap) => {
        set({ storyCraft: normalizeStoryCraftConfig(snap.exists() ? snap.data() : undefined) });
        publishAudienceSource(get());
      });
      listen("typography", (snap) => {
        set({ typography: normalizeTypographyConfig(snap.exists() ? snap.data() : undefined) });
      });
      listen("bookLanguages", (snap) => {
        set({
          bookLanguages: normalizeBookLanguagesConfig(snap.exists() ? snap.data() : undefined),
        });
      });
      listen("latencyStats", (snap) => {
        set({ latencyStats: normalizeLatencyStats(snap.exists() ? snap.data() : undefined) });
      });
      // Subscribed rather than fetched once: a saved change has to reach an open
      // studio without waiting for a reload.
      listen("guide", (snap) => {
        set({ guide: normalizeGuideConfig(snap.exists() ? snap.data() : undefined) });
      });
    }

    if (includeMarketingEdit) {
      listen("siteImages", (snap) => {
        set({ siteImages: normalizeSiteImagesConfig(snap.exists() ? snap.data() : undefined) });
      });
      listen("siteContent", (snap) => {
        set({ siteContent: normalizeSiteContentConfig(snap.exists() ? snap.data() : undefined) });
      });
      if (!subscribed.has("models")) {
        set({ loaded: true });
      }
    }

    if (includeAdmin) {
      listen("marketCapability", (snap) => {
        set({
          marketCapability: snap.exists()
            ? normalizeMarketCapability(snap.data())
            : createEmptyMarketCapability(),
        });
      });
      listen("productCapability", (snap) => {
        set({
          productCapability: snap.exists()
            ? normalizeProductCapability(snap.data())
            : createEmptyProductCapability(),
        });
      });
      listen("campaigns", (snap) => {
        set({ campaigns: normalizeCampaignsConfig(snap.exists() ? snap.data() : undefined) });
      });
      listen("qrCodes", (snap) => {
        set({ qrCodes: normalizeQrCodesConfig(snap.exists() ? snap.data() : undefined) });
      });
      listen("seo", (snap) => {
        set({ seo: normalizeSeoConfig(snap.exists() ? snap.data() : undefined) });
      });
      listen("prompts", (snap) => {
        set({ prompts: normalizePromptsConfig(snap.exists() ? snap.data() : undefined) });
      });
      // NOTE: `emailConfig` is deliberately NOT subscribed here. It holds the
      // support inbox, the contact recipient and every sender identity, so it
      // lives in an admin-only doc and is fetched by the admin editor via
      // `loadEmailConfig()` instead of being streamed to every visitor.
      listen("emailStats", (snap) => {
        set({ emailStats: normalizeEmailStats(snap.exists() ? snap.data() : undefined) });
      });
      listen("slackConfig", (snap) => {
        set({ slackConfig: normalizeSlackConfig(snap.exists() ? snap.data() : undefined) });
      });
      listen("announcements", (snap) => {
        set({ announcements: normalizeAnnouncementsConfig(snap.exists() ? snap.data() : undefined) });
      });
    }

    if (newUnsubs.length > 0) {
      set({ unsubs: [...get().unsubs, ...newUnsubs], subscribedDocs: subscribed });
    }
  },

  adminCostsUnsub: null,

  stop() {
    get().unsubs.forEach((u) => u());
    get().adminCostsUnsub?.();
    set({ unsubs: [], subscribedDocs: new Set<string>(), adminCostsUnsub: null, loadedDocs: {}, failedDocs: {} });
  },

  subscribeAdminModelCosts() {
    if (get().adminCostsUnsub) return;
    const unsub = onSnapshot(
      doc(getFirebaseDb(), "appConfig", "modelCosts"),
      (snap) => {
        set({ adminModelCosts: normalizeModelCostTable(snap.exists() ? snap.data() : undefined) });
      },
      () => {
        // Permission denied (not an admin) — the tabs that need it are behind
        // the admin gate anyway, so just leave it empty.
      },
    );
    set({ adminCostsUnsub: unsub });
  },

  async saveModelConfig(config) {
    await putJson("/admin/config/models", config);
  },

  async planModelChecks(draft, opts = {}) {
    return (await postJsonBody("/admin/config/models/probe", {
      ...draft,
      mode: "plan",
      scope: opts.scope ?? "changed",
      force: opts.force === true,
    })) as ProbeReport;
  },

  async startModelCheckRun(target, draft, opts) {
    return (await postJsonBody("/admin/config/models/check-runs", {
      target,
      ...draft,
      publish: opts.publish,
      force: opts.force === true,
    })) as ModelCheckRun;
  },

  async modelCheckRunOp(target, op) {
    await postJsonBody(`/admin/config/models/check-runs/${op}`, { target });
  },

  async runModelCheck(draft, signature, check) {
    return (await postJsonBody("/admin/config/models/probe", {
      ...draft,
      mode: "run",
      signature,
      check,
    })) as ProbeCheck;
  },

  async saveModelSetup(config, costs) {
    const result = (await putJson("/admin/config/model-setup", {
      config,
      costs,
    })) as { config: ModelConfig; costs: ModelCostTable };
    set({ modelConfig: result.config, adminModelCosts: result.costs });
  },

  async saveArtStyles(config) {
    const saved = normalizeArtStylesConfig(
      await putJson("/admin/config/art-styles", config),
    );
    set({ artStyles: saved });
    return saved;
  },

  async saveLayouts(config) {
    await putJson("/admin/config/layouts", config);
  },

  async loadGenerationTuning() {
    const res = await backendFetch("/admin/config/generation-tuning");
    if (!res.ok) {
      throw new Error((await safeError(res)) ?? "Could not load image generation settings.");
    }
    const config = normalizeGenerationTuningConfig(await res.json());
    set({ generationTuning: config });
    return config;
  },

  async saveGenerationTuning(config) {
    const saved = normalizeGenerationTuningConfig(
      await putJson("/admin/config/generation-tuning", config),
    );
    set({ generationTuning: saved });
  },

  async saveAgeWriting(config) {
    await putJson("/admin/config/age-writing", config);
  },

  async saveAudience(config) {
    set({ audience: normalizeAudienceConfig(await putJson("/admin/config/audience", config)) });
    publishAudienceSource(get());
  },

  async saveStoryCraft(config) {
    set({ storyCraft: normalizeStoryCraftConfig(await putJson("/admin/config/story-craft", config)) });
  },

  async saveTypography(config) {
    set({ typography: normalizeTypographyConfig(await putJson("/admin/config/typography", config)) });
  },

  async saveBookLanguages(config) {
    set({
      bookLanguages: normalizeBookLanguagesConfig(
        await putJson("/admin/config/book-languages", config),
      ),
    });
  },

  async saveGuide(config) {
    set({ guide: normalizeGuideConfig(await putJson("/admin/config/guide", config)) });
  },

  async loadGuideVersions() {
    const res = await backendFetch("/admin/config/guide/versions");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load the saved versions.");
    const body = (await res.json()) as { versions?: GuideVersionSummary[] };
    return Array.isArray(body.versions) ? body.versions : [];
  },

  async restoreGuideVersion(id) {
    const res = await backendFetch(`/admin/config/guide/versions/${encodeURIComponent(id)}/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not restore that version.");
    set({ guide: normalizeGuideConfig(await res.json()) });
  },

  async saveModelCosts(table) {
    await putJson("/admin/config/model-costs", table);
  },

  async savePricingSettings(settings) {
    const body = (await putJson("/admin/config/pricing-settings", settings)) as {
      planSync?: { synced?: string[]; failed?: { env: string; error: string }[] };
    } | null;
    return { planSync: { synced: body?.planSync?.synced ?? [], failed: body?.planSync?.failed ?? [] } };
  },

  async saveSparksConfig(config) {
    await putJson("/admin/config/sparks", config);
  },

  async loadReferralConfig() {
    const res = await backendFetch("/admin/config/referral");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load referral config.");
    const config = normalizeReferralConfig(await res.json());
    set({ referral: config });
    return config;
  },

  async saveReferralConfig(config) {
    set({
      referral: normalizeReferralConfig(await putJson("/admin/config/referral", config)),
      // The doc now exists, so the legacy projection must stop overwriting it.
      referralDocExists: true,
    });
  },

  async loadCouponsConfig() {
    const res = await backendFetch("/admin/config/coupons");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load coupons.");
    // Deliberately NOT written into a shared slot. Unlike campaigns — whose
    // public projection every screen reads — there is no client-side coupon
    // state at all: every code is validated server-side, and a snapshot of the
    // catalog in the browser would publish every unredeemed code.
    return normalizeCouponsConfig(await res.json());
  },

  async saveCouponsConfig(config) {
    return normalizeCouponsConfig(await putJson("/admin/config/coupons", config));
  },

  async loadCouponRows() {
    const res = await backendFetch("/admin/coupons");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load coupons.");
    const json = (await res.json()) as { enabled?: boolean; coupons?: CouponRow[] };
    return { enabled: json.enabled === true, coupons: json.coupons ?? [] };
  },

  async loadCouponReport(couponId, from, to) {
    const params = new URLSearchParams();
    if (from != null) params.set("from", String(from));
    if (to != null) params.set("to", String(to));
    const qs = params.toString();
    const res = await backendFetch(
      `/admin/coupons/${encodeURIComponent(couponId)}/report${qs ? `?${qs}` : ""}`,
    );
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load the coupon report.");
    return (await res.json()) as CouponReport;
  },

  async generateCouponCodes(couponId, args) {
    const res = await backendFetch(`/admin/coupons/${encodeURIComponent(couponId)}/codes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not generate codes.");
    return (await res.json()) as { batchId: string; created: number; codes: string[] };
  },

  async loadCouponCodes(couponId) {
    const res = await backendFetch(`/admin/coupons/${encodeURIComponent(couponId)}/codes`);
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load codes.");
    const json = (await res.json()) as { codes?: CouponCodeRow[] };
    return json.codes ?? [];
  },

  async revokeCouponCodes(couponId, batchId) {
    const res = await backendFetch(
      `/admin/coupons/${encodeURIComponent(couponId)}/codes/revoke`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId: batchId ?? null }),
      },
    );
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not revoke these codes.");
    const json = (await res.json()) as { revoked?: number };
    return json.revoked ?? 0;
  },

  async grantCoupon(couponId, account) {
    const res = await backendFetch(`/admin/coupons/${encodeURIComponent(couponId)}/grant`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(account),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not grant this coupon.");
    return (await res.json()) as {
      granted: boolean;
      uid?: string;
      summary?: string;
      message?: string;
    };
  },

  async loadCouponGrants(couponId) {
    const res = await backendFetch(`/admin/coupons/${encodeURIComponent(couponId)}/grants`);
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load who holds this.");
    const json = (await res.json()) as { grants?: CouponGrantRow[] };
    return json.grants ?? [];
  },

  async revokeCouponGrant(couponId, uid) {
    const res = await backendFetch(
      `/admin/coupons/${encodeURIComponent(couponId)}/revoke-grant`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid }),
      },
    );
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not revoke this grant.");
  },

  async loadCouponRedemptions(couponId) {
    const qs = couponId ? `?couponId=${encodeURIComponent(couponId)}` : "";
    const res = await backendFetch(`/admin/coupons/redemptions${qs}`);
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load redemptions.");
    const json = (await res.json()) as { redemptions?: CouponRedemptionRow[] };
    return json.redemptions ?? [];
  },

  async voidCouponRedemption(id) {
    const res = await backendFetch(
      `/admin/coupons/redemptions/${encodeURIComponent(id)}/void`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
    );
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not void this redemption.");
    const json = (await res.json()) as { voided?: boolean };
    return json.voided === true;
  },

  async simulateCoupon(coupon, subtotal) {
    const res = await backendFetch("/admin/coupons/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ coupon, subtotal }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not price this coupon.");
    return (await res.json()) as { percentOff: number; discountAmount: number };
  },

  async loadCampaignsConfig() {
    const res = await backendFetch("/admin/config/campaigns");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load campaigns.");
    // Deliberately NOT written into `campaigns`: that slot holds the public
    // projection every screen reads, and this response includes drafts and
    // budgets. The editor owns the full config as local draft state.
    return normalizeCampaignsConfig(await res.json());
  },

  async saveCampaignsConfig(config) {
    return normalizeCampaignsConfig(await putJson("/admin/config/campaigns", config));
  },

  async loadSurveysConfig() {
    const res = await backendFetch("/admin/config/surveys");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load surveys.");
    return normalizeSurveysConfig(await res.json());
  },

  async saveSurveysConfig(config) {
    return normalizeSurveysConfig(await putJson("/admin/config/surveys", config));
  },

  async loadSurveyReports(surveyId, filter) {
    const qs = surveyReportQuery({ surveyId, ...filter });
    const res = await backendFetch(`/admin/surveys/report${qs}`);
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load survey answers.");
    const json = (await res.json()) as { reports?: SurveyReport[] };
    return json.reports ?? [];
  },

  async downloadSurveyCsv(surveyId, filter) {
    const res = await backendFetch(`/admin/surveys/export${surveyReportQuery({ surveyId, ...filter })}`);
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not export answers.");
    const blob = await res.blob();
    const name =
      /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? `survey-${surveyId}.csv`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  async simulateCampaign(campaign, event) {
    const res = await backendFetch("/admin/campaigns/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ campaign, event: event ?? {} }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not simulate this campaign.");
    return (await res.json()) as SimulationResult;
  },

  async loadCampaignReport(campaignId, from, to) {
    const params = new URLSearchParams();
    if (from != null) params.set("from", String(from));
    if (to != null) params.set("to", String(to));
    const qs = params.toString();
    const res = await backendFetch(
      `/admin/campaigns/${encodeURIComponent(campaignId)}/report${qs ? `?${qs}` : ""}`,
    );
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load the campaign report.");
    return (await res.json()) as CampaignReport;
  },

  async loadHeldRedemptions() {
    const res = await backendFetch("/admin/campaigns/held");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load held payouts.");
    const json = (await res.json()) as { held?: HeldRedemptionView[] };
    return json.held ?? [];
  },

  async resolveHeldRedemption(redemptionId, verdict) {
    const res = await backendFetch(
      `/admin/campaigns/redemptions/${encodeURIComponent(redemptionId)}/${verdict}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(verdict === "void" ? { reason: "voided from the Campaigns tab" } : {}),
      },
    );
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not update this payout.");
    const json = (await res.json()) as { outcome?: string };
    const expected = verdict === "release" ? "granted" : "voided";
    if (json.outcome !== expected) {
      // A release can come straight back held: the reason it couldn't be
      // delivered (the Sparks economy switched off, a cancelled membership) is
      // recorded on the payout for the next look.
      throw new Error(
        json.outcome === "held"
          ? "Still can't be delivered — check the note on the payout."
          : json.outcome === "not_held"
            ? "This payout has already been settled."
            : `Could not ${verdict === "release" ? "release" : "void"} this payout.`,
      );
    }
  },

  async loadMarketsConfig() {
    const res = await backendFetch("/admin/config/markets");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load the markets config.");
    const config = normalizeMarketsConfig(await res.json());
    set({ adminMarkets: config });
    return config;
  },

  async saveMarketsConfig(config) {
    const saved = normalizeMarketsConfig(await putJson("/admin/config/markets", config));
    // The public projection arrives on its own snapshot, but the admin's own
    // view must not wait for the round trip — the checkboxes it just toggled
    // would flicker back to their old state.
    set({ adminMarkets: saved, markets: registryFrom(saved) });
    return saved;
  },

  async loadShippingSettings() {
    const res = await backendFetch("/admin/config/shipping");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load the shipping settings.");
    const config = normalizeShippingSettings(await res.json());
    set({ shippingSettings: config });
    return config;
  },

  async saveShippingSettings(config) {
    const saved = normalizeShippingSettings(await putJson("/admin/config/shipping", config));
    set({ shippingSettings: saved });
    return saved;
  },

  async previewShippingSettings(candidate) {
    const res = await backendFetch("/admin/config/shipping/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(candidate),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not preview the change.");
    return (await res.json()) as ShippingPreview;
  },

  async reprojectProducts() {
    const res = await backendFetch("/admin/config/products/reproject", { method: "POST" });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not republish the catalog.");
  },

  async remeasureShipping(opts = {}) {
    const steps: RemeasureSummary["steps"] = [];
    const note = (step: string) => opts.onProgress?.(step);

    note("Asking the printer what it ships where…");
    try {
      const summary = await get().sweepMarketCapability({ force: opts.force });
      steps.push({
        step: "coverage",
        ok: true,
        detail:
          `${summary.available} reachable, ${summary.refused} refused, ${summary.unknown} unknown` +
          (summary.throttled ? " (throttled — run again to finish)" : ""),
      });
    } catch (err) {
      steps.push({ step: "coverage", ok: false, detail: message(err) });
    }

    // Then per format. Runs before the rate measurement because it decides
    // which speeds are on offer at all, and measuring the price of a speed the
    // printer doesn't run for this book is work thrown away.
    note("Checking which formats the printer makes for each market…");
    try {
      const summary = await get().sweepProductCapability({ force: opts.force });
      steps.push({
        step: "formats",
        ok: true,
        detail:
          `${summary.formats} formats: ${summary.available} routes available, ` +
          `${summary.refused} refused, ${summary.unknown} unknown` +
          (summary.throttled ? " (throttled — run again to finish)" : ""),
      });
    } catch (err) {
      steps.push({ step: "formats", ok: false, detail: message(err) });
    }

    // Fetched rather than read from state: the private catalog isn't held in
    // the store, and it's the one that carries the SKUs and statuses this loop
    // filters on.
    const catalog = await get().loadAdminProducts();
    // Only products the provider prints have rates to measure. Retired ones are
    // excluded because measuring a book nobody can buy spends the same provider
    // budget as measuring one they can.
    const targets = catalog.products.filter(
      (p) => p.provider.id === "lulu" && p.provider.sku.trim() && p.status !== "retired",
    );
    let measured = 0;
    const failures: string[] = [];
    for (const [index, product] of targets.entries()) {
      const name = product.presentation.name;
      note(`Measuring rates (${index + 1}/${targets.length}): ${name}`);
      try {
        const { result } = await get().calibrateProductCost(product.id, opts.env);
        // A cost fit that worked but a shipping sweep that didn't is not a
        // success here: this button exists to fill the rate table, and calling
        // it green with no rows is how that used to go unnoticed until checkout.
        if (result.ok && !result.shippingMessage) measured += 1;
        else failures.push(`${name}: ${result.shippingMessage ?? result.message ?? "failed"}`);
      } catch (err) {
        failures.push(`${name}: ${message(err)}`);
      }
    }
    steps.push({
      step: "rates",
      ok: failures.length === 0,
      detail:
        `${measured}/${targets.length} products measured` +
        (failures.length > 0 ? ` — ${failures[0]}` : ""),
    });

    // Runs even when the steps above failed: both persist as they go, so there
    // is usually something new to publish, and the projection is stale anyway.
    note("Republishing the catalog…");
    try {
      await get().reprojectProducts();
      steps.push({ step: "publish", ok: true, detail: "Catalog republished." });
    } catch (err) {
      steps.push({ step: "publish", ok: false, detail: message(err) });
    }

    return { ok: steps.every((s) => s.ok), steps };
  },

  async sweepMarketCapability(opts = {}) {
    const params = new URLSearchParams();
    if (opts.force) params.set("force", "1");
    if (opts.sku) params.set("sku", opts.sku);
    const res = await backendFetch(`/admin/markets/sweep?${params}`, { method: "POST" });
    if (!res.ok) throw new Error((await safeError(res)) ?? "The coverage sweep failed.");
    const summary = (await res.json()) as MarketSweepSummary;
    set({ marketCapability: normalizeMarketCapability(summary.capability) });
    return summary;
  },

  async loadMarketOnboarding() {
    const res = await backendFetch("/admin/markets/onboarding");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load market status.");
    return (await res.json()) as { markets: MarketOnboardingReport[]; pending: string[] };
  },

  async onboardMarket(country) {
    const res = await backendFetch(`/admin/markets/${encodeURIComponent(country)}/onboard`, {
      method: "POST",
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? `Could not set up ${country}.`);
    return (await res.json()) as MarketOnboardingReport;
  },

  async sweepProductCapability(opts = {}) {
    const params = new URLSearchParams();
    if (opts.force) params.set("force", "1");
    const res = await backendFetch(`/admin/markets/formats/sweep?${params}`, { method: "POST" });
    if (!res.ok) throw new Error((await safeError(res)) ?? "The format sweep failed.");
    const summary = (await res.json()) as ProductSweepSummary;
    set({ productCapability: normalizeProductCapability(summary.capability) });
    return summary;
  },

  async loadAffiliateConfig() {
    const res = await backendFetch("/admin/config/affiliates");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load the affiliate config.");
    const config = normalizeAffiliateConfig(await res.json());
    set({ affiliates: config });
    return config;
  },

  async saveAffiliateConfig(config) {
    set({ affiliates: normalizeAffiliateConfig(await putJson("/admin/config/affiliates", config)) });
  },

  async loadAffiliateOverview(ping = false) {
    const res = await backendFetch(`/admin/affiliates/overview${ping ? "?ping=1" : ""}`);
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load the affiliate overview.");
    const overview = (await res.json()) as AffiliateOverview;
    // The overview carries the authoritative config, so the editor and the
    // dashboard can never disagree about what's currently in scope.
    set({ affiliates: normalizeAffiliateConfig(overview.config) });
    return overview;
  },

  async syncAffiliates(prune = false) {
    const res = await backendFetch(`/admin/affiliates/sync${prune ? "?prune=1" : ""}`, { method: "POST" });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Sync failed.");
    return (await res.json()) as AffiliateSyncStatus;
  },

  async loadReferralStats(from, to) {
    const params = new URLSearchParams();
    if (from != null) params.set("from", String(from));
    if (to != null) params.set("to", String(to));
    const qs = params.toString();
    const res = await backendFetch(`/admin/referrals/stats${qs ? `?${qs}` : ""}`);
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load referral stats.");
    return (await res.json()) as ReferralStatsSummary;
  },

  async resolveHeldReward(rewardId, verdict) {
    const res = await backendFetch(`/admin/referrals/rewards/${encodeURIComponent(rewardId)}/${verdict}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(verdict === "decline" ? { reason: "declined from Referrals tab" } : {}),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not update this reward.");
    const json = (await res.json()) as { ok?: boolean; outcome?: string };
    // A release can come straight back as held — the reason it couldn't be
    // delivered (a cancelled membership) is on the reward for the next look.
    if (json.ok === false) {
      throw new Error(
        json.outcome === "held"
          ? "Still can't be delivered — check the note on the reward."
          : "Could not release this reward.",
      );
    }
  },

  async voidUnacceptedInvitations(reason) {
    const res = await backendFetch("/admin/referrals/void-unaccepted", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: reason ?? "voided by admin" }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not void invitations.");
    const json = (await res.json()) as { voided?: number };
    return json.voided ?? 0;
  },

  async saveSeoConfig(config) {
    set({ seo: normalizeSeoConfig(await putJson("/admin/config/seo", config)) });
  },

  async savePrompts(config) {
    set({ prompts: normalizePromptsConfig(await putJson("/admin/config/prompts", config)) });
  },

  async loadEmailConfig() {
    const res = await backendFetch("/admin/config/email");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load email settings.");
    const json = (await res.json()) as { config?: unknown; configured?: boolean };
    const config = normalizeEmailConfig(json.config);
    set({ emailConfig: config });
    return { config, configured: Boolean(json.configured) };
  },

  async saveEmailConfig(config) {
    set({ emailConfig: normalizeEmailConfig(await putJson("/admin/config/email", config)) });
  },

  async sendTestEmail(templateId, to) {
    const res = await backendFetch("/admin/email/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ templateId, to }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Test send failed.");
  },

  async saveSlackConfig(config) {
    set({ slackConfig: normalizeSlackConfig(await putJson("/admin/config/slack", config)) });
  },

  async sendTestSlack(channel) {
    const res = await backendFetch("/admin/slack/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channel }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Slack test failed.");
  },

  async saveLegal(config) {
    set({ legal: normalizeLegalConfig(await putJson("/admin/config/legal", config)) });
  },

  async notifyPolicyUpdate(role) {
    const res = await backendFetch("/admin/legal/notify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not send notifications.");
    const json = (await res.json()) as { recipients: number; sent: number };
    return { recipients: json.recipients, sent: json.sent };
  },

  async saveCookieConfig(config) {
    set({ cookieConfig: normalizeCookieConfig(await putJson("/admin/config/cookies", config)) });
  },

  async saveAnnouncementsConfig(config) {
    set({ announcements: normalizeAnnouncementsConfig(await putJson("/admin/config/announcements", config)) });
  },

  async sendTestContact() {
    const res = await backendFetch("/admin/contact/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Contact test failed.");
  },

  async loadAdminPlans() {
    const res = await backendFetch("/admin/config/plans");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load plans.");
    return (await res.json()) as PlansConfig;
  },

  async savePlan(plan) {
    const res = await backendFetch("/admin/config/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(plan),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not save plan.");
    return (await res.json()) as PlanDefinition;
  },

  async savePlansConfig(config) {
    return (await putJson("/admin/config/plans", config)) as PlansConfig;
  },

  async deletePlanById(id) {
    const res = await backendFetch(`/admin/config/plans/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) {
      const message = (await safeError(res)) ?? "Could not delete plan.";
      // 409: the plan has (or had) subscribers and can only be retired.
      throw res.status === 409 ? new PlanInUseError(message) : new Error(message);
    }
    return (await res.json()) as PlansConfig;
  },

  async syncPlans(env) {
    const res = await backendFetch("/admin/config/plans/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(env ? { env } : {}),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not sync plans.");
    return (await res.json()) as PlansConfig;
  },

  async loadActionCosts({ from, to, granularity }) {
    const qs = new URLSearchParams({
      from: String(Math.round(from)),
      to: String(Math.round(to)),
      granularity,
    });
    const res = await backendFetch(`/admin/analytics/action-costs?${qs.toString()}`);
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load cost report.");
    return (await res.json()) as ActionCostReport;
  },

  async uploadArtStyleImage(styleId, base64, mimeType) {
    const res = await backendFetch(`/admin/art-styles/${encodeURIComponent(styleId)}/image`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ base64, mimeType }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Upload failed.");
    const result = (await res.json()) as {
      config: ArtStylesConfig;
      example?: ArtStyleExample;
    };
    const config = normalizeArtStylesConfig(result.config);
    set({ artStyles: config });
    const example =
      result.example ??
      config.styles
        .find((style) => style.id === styleId)
        ?.examples.at(-1);
    if (!example) throw new Error("The preview uploaded but could not be read back.");
    return example;
  },

  async removeArtStyleImage(styleId, storagePath) {
    const res = await backendFetch(`/admin/art-styles/${encodeURIComponent(styleId)}/image`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storagePath }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not remove preview.");
    set({ artStyles: normalizeArtStylesConfig(await res.json()) });
  },

  async uploadArtStyleReference(styleId, base64, mimeType) {
    const res = await backendFetch(`/admin/art-styles/${encodeURIComponent(styleId)}/reference`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ base64, mimeType }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Reference upload failed.");
    const result = (await res.json()) as {
      config: ArtStylesConfig;
      reference?: GenerationStyleReference;
    };
    const config = normalizeArtStylesConfig(result.config);
    set({ artStyles: config });
    const reference =
      result.reference ??
      config.styles.find((style) => style.id === styleId)?.generationReference;
    if (!reference) throw new Error("The reference uploaded but could not be read back.");
    return reference;
  },

  async clearArtStyleReference(styleId) {
    const res = await backendFetch(`/admin/art-styles/${encodeURIComponent(styleId)}/reference`, {
      method: "DELETE",
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not clear generation reference.");
    set({ artStyles: normalizeArtStylesConfig(await res.json()) });
  },

  async uploadLayoutImage(layoutId, base64, mimeType, meta) {
    const res = await backendFetch(`/admin/layouts/${encodeURIComponent(layoutId)}/image`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ base64, mimeType, ...meta }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Upload failed.");
  },

  async uploadImageMask(name, base64, mimeType) {
    const res = await backendFetch("/admin/image-masks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, base64, mimeType }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Upload failed.");
    set({ imageMasks: normalizeImageMasksConfig(await res.json()) });
  },

  async patchImageMask(id, patch) {
    const res = await backendFetch(`/admin/image-masks/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not update image shape.");
    set({ imageMasks: normalizeImageMasksConfig(await res.json()) });
  },

  async uploadSiteImage(slot, base64, mimeType, alt) {
    const res = await backendFetch("/admin/site-image", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slot, base64, mimeType, alt }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Upload failed.");
    set({ siteImages: normalizeSiteImagesConfig(await res.json()) });
  },

  async updateSiteImageAlt(slot, alt) {
    const res = await backendFetch("/admin/site-image/alt", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slot, alt }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not save alt text.");
    set({ siteImages: normalizeSiteImagesConfig(await res.json()) });
  },

  async removeSiteImage(slot) {
    const res = await backendFetch(`/admin/site-image/${encodeURIComponent(slot)}`, { method: "DELETE" });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not remove image.");
    set({ siteImages: normalizeSiteImagesConfig(await res.json()) });
  },

  async restoreSiteImage(slot, storagePath) {
    const res = await backendFetch("/admin/site-image/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slot, storagePath }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not restore version.");
    set({ siteImages: normalizeSiteImagesConfig(await res.json()) });
  },

  async deleteSiteImageVersion(slot, storagePath) {
    const res = await backendFetch("/admin/site-image/version/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slot, storagePath }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not delete version.");
    set({ siteImages: normalizeSiteImagesConfig(await res.json()) });
  },

  async uploadCatalogPhoto(key, base64, mimeType, alt, caption) {
    const res = await backendFetch("/admin/catalog/media", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, base64, mimeType, alt, caption }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Upload failed.");
    set({ catalogMedia: normalizeCatalogMediaConfig(await res.json()) });
  },

  async patchCatalogPhoto(key, storagePath, patch) {
    const res = await backendFetch("/admin/catalog/media/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, storagePath, ...patch }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not update the picture.");
    set({ catalogMedia: normalizeCatalogMediaConfig(await res.json()) });
  },

  async deleteCatalogPhoto(key, storagePath) {
    const res = await backendFetch("/admin/catalog/media/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, storagePath }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not delete the picture.");
    set({ catalogMedia: normalizeCatalogMediaConfig(await res.json()) });
  },

  async saveSiteText(slot, value) {
    const res = await backendFetch("/admin/site-content", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slot, value }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not save text.");
    set({ siteContent: normalizeSiteContentConfig(await res.json()) });
  },

  async loadCustomerStories() {
    const res = await backendFetch("/admin/customer-stories");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load customer stories.");
    return normalizeCustomerStoriesConfig(await res.json());
  },

  async saveCustomerStories(stories) {
    return normalizeCustomerStoriesConfig(await putJson("/admin/customer-stories", { stories }));
  },

  async loadStoryTranslations() {
    const res = await backendFetch("/admin/customer-stories/translations");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load translations.");
    return (await res.json()) as StoryTranslationsOverview;
  },

  async saveStoryTranslationOverride(input) {
    return (await putJson("/admin/customer-stories/translations/override", input)) as StoryTranslationsOverview;
  },

  async retranslateStory(storyId, locale) {
    return (await postJsonBody("/admin/customer-stories/translations/retranslate", {
      storyId,
      locale,
    })) as StoryTranslationsOverview;
  },

  async translateMissingStories() {
    return (await postJsonBody("/admin/customer-stories/translations/missing", {})) as StoryTranslationsOverview & {
      queued: number;
    };
  },

  async resetSiteText(slot) {
    const res = await backendFetch(`/admin/site-content/${encodeURIComponent(slot)}`, { method: "DELETE" });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not reset text.");
    set({ siteContent: normalizeSiteContentConfig(await res.json()) });
  },

  async saveBrandingInfo(patch) {
    const res = await backendFetch("/admin/branding", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not save branding.");
    set({ branding: normalizeBrandingConfig(await res.json()) });
  },

  async uploadBrandingAsset(slot, base64, mimeType, alt) {
    const res = await backendFetch("/admin/branding/asset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slot, base64, mimeType, alt }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Upload failed.");
    set({ branding: normalizeBrandingConfig(await res.json()) });
  },

  async removeBrandingAsset(slot) {
    const res = await backendFetch(`/admin/branding/asset/${encodeURIComponent(slot)}`, {
      method: "DELETE",
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not remove asset.");
    set({ branding: normalizeBrandingConfig(await res.json()) });
  },

  async restoreBrandingAsset(slot, storagePath) {
    const res = await backendFetch("/admin/branding/asset/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slot, storagePath }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not restore version.");
    set({ branding: normalizeBrandingConfig(await res.json()) });
  },

  async deleteBrandingAssetVersion(slot, storagePath) {
    const res = await backendFetch("/admin/branding/asset/version/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slot, storagePath }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not delete version.");
    set({ branding: normalizeBrandingConfig(await res.json()) });
  },

  async uploadWatermark(base64, mimeType, opacity, scale) {
    const res = await backendFetch("/admin/branding/watermark", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ base64, mimeType, opacity, scale }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Upload failed.");
    set({ branding: normalizeBrandingConfig(await res.json()) });
  },

  async updateWatermarkAppearance(patch) {
    const res = await backendFetch("/admin/branding/watermark", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Update failed.");
    set({ branding: normalizeBrandingConfig(await res.json()) });
  },

  async removeWatermark() {
    const res = await backendFetch("/admin/branding/watermark", { method: "DELETE" });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not remove watermark.");
    set({ branding: normalizeBrandingConfig(await res.json()) });
  },

  async restoreWatermark(storagePath) {
    const res = await backendFetch("/admin/branding/watermark/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storagePath }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not restore watermark.");
    set({ branding: normalizeBrandingConfig(await res.json()) });
  },

  async deleteWatermarkVersion(storagePath) {
    const res = await backendFetch("/admin/branding/watermark/version/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storagePath }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not delete version.");
    set({ branding: normalizeBrandingConfig(await res.json()) });
  },

  async createQrCode(input) {
    const res = await backendFetch("/admin/qrcodes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not create the QR code.");
    const qrCodes = normalizeQrCodesConfig(await res.json());
    set({ qrCodes });
    const created = qrCodes.codes[qrCodes.codes.length - 1];
    if (!created) throw new Error("The QR code was saved but could not be found.");
    return created;
  },

  async updateQrCode(id, input) {
    const res = await backendFetch(`/admin/qrcodes/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not update the QR code.");
    const qrCodes = normalizeQrCodesConfig(await res.json());
    set({ qrCodes });
    const updated = findQrCode(qrCodes, id);
    if (!updated) throw new Error("The QR code was saved but could not be found.");
    return updated;
  },

  async deleteQrCode(id) {
    const res = await backendFetch(`/admin/qrcodes/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not delete the QR code.");
    set({ qrCodes: normalizeQrCodesConfig(await res.json()) });
  },

  async restoreQrCodeVersion(id, storagePath) {
    const res = await backendFetch(`/admin/qrcodes/${encodeURIComponent(id)}/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storagePath }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not restore that version.");
    set({ qrCodes: normalizeQrCodesConfig(await res.json()) });
  },

  async deleteQrCodeVersion(id, storagePath) {
    const res = await backendFetch(`/admin/qrcodes/${encodeURIComponent(id)}/version/delete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storagePath }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not delete that version.");
    set({ qrCodes: normalizeQrCodesConfig(await res.json()) });
  },

  async previewQrCode(input) {
    const res = await backendFetch("/admin/qrcodes/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not render a preview.");
    return (await res.json()) as { contentType: string; base64: string };
  },

  async loadQrScanStats() {
    const res = await backendFetch("/admin/qrcodes/scans");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load scan counts.");
    const json = (await res.json()) as { scans?: Record<string, QrScanStats> };
    return json.scans ?? {};
  },

  async loadQrAnalysis(from, to) {
    const params = new URLSearchParams();
    if (from != null) params.set("from", String(from));
    if (to != null) params.set("to", String(to));
    const qs = params.toString();
    const res = await backendFetch(`/admin/qrcodes/analysis${qs ? `?${qs}` : ""}`);
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load QR analysis.");
    return (await res.json()) as QrAnalysisReport;
  },

  async loadAdminPosts() {
    const res = await backendFetch("/admin/blog");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load posts.");
    const json = (await res.json()) as { posts: BlogPost[] };
    return json.posts;
  },

  async savePost(post, originalSlug) {
    const res = await backendFetch("/admin/blog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...post, originalSlug }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not save post.");
    return (await res.json()) as { post: BlogPost; index: BlogIndex };
  },

  async deletePost(slug) {
    const res = await backendFetch(`/admin/blog/${encodeURIComponent(slug)}`, { method: "DELETE" });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not delete post.");
    const json = (await res.json()) as { index: BlogIndex };
    return json.index;
  },

  async seedPosts() {
    const res = await backendFetch("/admin/blog/seed", { method: "POST" });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not seed posts.");
    return (await res.json()) as { added: number; index: BlogIndex };
  },

  async uploadPostImage(slug, base64, mimeType, alt) {
    const res = await backendFetch(`/admin/blog/${encodeURIComponent(slug)}/image`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ base64, mimeType, alt }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Upload failed.");
    return (await res.json()) as BlogImage;
  },

  async loadBlogStats(slug) {
    const res = await backendFetch(`/admin/blog/${encodeURIComponent(slug)}/stats`);
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load stats.");
    return (await res.json()) as BlogStats;
  },

  async loadAllBlogStats() {
    const res = await backendFetch("/admin/blog/stats");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load stats.");
    const json = (await res.json()) as { stats: BlogStatsListItem[] };
    return json.stats;
  },

  async loadAdminLandingPages() {
    const res = await backendFetch("/admin/landing-pages");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load landing pages.");
    return ((await res.json()) as { pages: LandingPage[] }).pages;
  },

  async saveLandingPage(page, originalId) {
    const res = await backendFetch("/admin/landing-pages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...page, originalId }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not save the landing page.");
    return (await res.json()) as { page: LandingPage; index: LandingPagesIndex };
  },

  async deleteLandingPage(id) {
    const res = await backendFetch(`/admin/landing-pages/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not delete the landing page.");
    return ((await res.json()) as { index: LandingPagesIndex }).index;
  },

  async seedLandingPages() {
    const res = await backendFetch("/admin/landing-pages/seed", { method: "POST" });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not seed landing pages.");
    return (await res.json()) as { added: number };
  },

  async uploadLandingImage(slug, base64, mimeType, alt) {
    const res = await backendFetch("/admin/landing-pages/image", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug, base64, mimeType, alt }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Upload failed.");
    return (await res.json()) as LandingImage;
  },

  async loadLandingStats(key) {
    const res = await backendFetch(`/admin/landing-pages/stats/${encodeURIComponent(key)}`);
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load stats.");
    return (await res.json()) as BlogStats;
  },

  async loadAllLandingStats() {
    const res = await backendFetch("/admin/landing-pages/stats");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load stats.");
    return ((await res.json()) as { stats: BlogStatsListItem[] }).stats;
  },

  async suggestCost(provider, modelId, modality) {
    const res = await backendFetch("/admin/suggest-cost", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider, modelId, modality }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Suggestion failed.");
    return (await res.json()) as CostSuggestionResult;
  },

  async resolveModel(modelId, provider) {
    const res = await backendFetch("/admin/resolve-model", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ modelId, ...(provider ? { provider } : {}) }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Model validation failed.");
    return (await res.json()) as ModelResolutionResult;
  },

  async suggestCosts(targets) {
    const res = await backendFetch("/admin/suggest-costs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: targets }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Suggestion failed.");
    const json = (await res.json()) as { results: CostSuggestionResult[] };
    return json.results;
  },

  async loadAdminProducts() {
    const res = await backendFetch("/admin/config/products");
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not load products.");
    return (await res.json()) as ProductsConfig;
  },

  async saveProduct(product) {
    const res = await backendFetch("/admin/config/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(product),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not save product.");
    return (await res.json()) as ProductDefinition;
  },

  async deleteProductById(id) {
    const res = await backendFetch(`/admin/config/products/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not delete product.");
    return (await res.json()) as ProductsConfig;
  },

  async seedProducts() {
    const res = await backendFetch("/admin/config/products/seed", { method: "POST" });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Could not seed products.");
    return (await res.json()) as ProductsConfig;
  },

  async previewMargin(product, scenario) {
    const res = await backendFetch("/admin/config/products/margin-preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ product, scenario }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Margin preview failed.");
    return (await res.json()) as MarginPreview;
  },

  async calibrateProductCost(id, env) {
    const res = await backendFetch(`/admin/config/products/${encodeURIComponent(id)}/calibrate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(env ? { env } : {}),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Calibration failed.");
    return (await res.json()) as CalibrationOutcome;
  },

  async checkSku(sku, opts) {
    const res = await backendFetch("/admin/print/sku/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sku, ...opts }),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "SKU check failed.");
    return (await res.json()) as SkuCheck;
  },

  async verifyProducts(opts) {
    const res = await backendFetch("/admin/config/products/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(opts ?? {}),
    });
    if (!res.ok) throw new Error((await safeError(res)) ?? "Verification failed.");
    return (await res.json()) as SkuVerifySummary;
  },
}));

/** Narrows the survey report and export: one country ("??" = unknown) and/or a recent period. */
export interface SurveyReportFilter {
  country?: string | null;
  days?: number | null;
}

function surveyReportQuery(args: { surveyId?: string } & SurveyReportFilter): string {
  const qs = new URLSearchParams();
  if (args.surveyId) qs.set("surveyId", args.surveyId);
  if (args.country) qs.set("country", args.country);
  if (args.days) qs.set("days", String(args.days));
  return qs.size ? `?${qs}` : "";
}
