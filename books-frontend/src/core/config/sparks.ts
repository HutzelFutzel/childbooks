/**
 * **Sparks** — the platform's internal currency, used to pay for the variable
 * backend cost of AI generation. The honest principle: *the book is the product,
 * Sparks just pay for the kitchen*. Sparks meter the one thing that genuinely
 * costs money per use (image generation); the thinking/text steps are free.
 *
 * Two pieces live here:
 *   1. {@link SparksConfig} — the admin-editable economics (`appConfig/sparks`,
 *      world-readable so the studio can show prices live). Peg + markup + per-
 *      action pricing + the starter grant + the small negative buffer + buyable
 *      top-up packs.
 *   2. The pure pricing calculator — turns a measured/estimated USD cost into a
 *      whole-Spark price using the peg + markup, with per-action overrides.
 *
 * SAFETY: when `enabled` is false (the default), every action prices to 0 and the
 * spend path is skipped, so the app behaves exactly as it did before Sparks — an
 * admin turns the economy on only once it's configured.
 */
import { z } from "zod";
import {
  ALL_IMAGE_ACTION_IDS,
  ALL_TEXT_ACTION_IDS,
  type ImageActionId,
  type TextActionId,
} from "../ai/actions";
import {
  createDefaultEstimationConfig,
  estimationConfigSchema,
  normalizeEstimationConfig,
  type EstimationConfig,
} from "./priceEstimation";

/** Any LLM action that can carry a Spark price. */
export type SparkActionId = TextActionId | ImageActionId;

/**
 * How an action's Spark price is determined:
 *   - `free`    — always 0 (the recommended default for text/thinking steps).
 *   - `derived` — estimated from recent measured provider costs × markup ÷ peg
 *                 (the recommended default for image generation). The estimate
 *                 is the price: it's what the user is shown and charged.
 *   - `fixed`   — a flat, admin-pinned number of Sparks regardless of cost.
 */
export type ActionPricingMode = "free" | "derived" | "fixed";

export interface ActionPricing {
  mode: ActionPricingMode;
  /** Flat price when `mode === "fixed"`. */
  fixedSparks: number;
  /**
   * The price of a `derived` action when nothing has been measured yet and the
   * model has no rate in the cost table (the last rung of the estimate chain).
   */
  estimatedSparks: number;
}

/** One buyable top-up pack (the power-user overflow valve). */
export interface SparkPack {
  id: string;
  label: string;
  /** Base Sparks granted. */
  sparks: number;
  /** Extra Sparks as a volume reward (shown as a "+N bonus"). */
  bonusSparks: number;
  /** Per-currency price (major units), e.g. `{ USD: 2.99 }`. */
  prices: Record<string, number>;
  active: boolean;
  sortOrder: number;
}

/**
 * The starter-grant LADDER — free Sparks are earned in rungs so a visitor can
 * try generation before signing up, but the full grant requires a verified
 * account (each rung is a separate one-time, idempotent grant):
 *   1. `guestSparks`       — any session, including anonymous guests.
 *   2. `signupBonusSparks` — when the guest becomes a real account.
 *   3. `verifyBonusSparks` — when the account's email is verified.
 */
export interface GrantLadder {
  guestSparks: number;
  signupBonusSparks: number;
  verifyBonusSparks: number;
}

/** Referral rewards: both sides get Sparks when the referred user first PAYS. */
export interface ReferralSettings {
  enabled: boolean;
  /** Sparks granted to the referrer when their invitee makes a first purchase. */
  referrerSparks: number;
  /** Sparks granted to the referred user on their first purchase. */
  referredSparks: number;
}

/** The full admin-editable Sparks economy (the `appConfig/sparks` document). */
export interface SparksConfig {
  version: 1;
  /** Master switch. When false the whole economy is dormant (everything free). */
  enabled: boolean;
  /** USD value of one Spark (the peg), e.g. 0.02. */
  sparkValueUsd: number;
  /** Markup over raw provider cost when deriving a price, e.g. 2.5. */
  markupMultiplier: number;
  /**
   * The free-Sparks ladder (guest → signup → verified). The rungs together
   * should be enough for ~one complete book; the guest rung alone should cover
   * a taste of generation (a character or two) so value lands before signup.
   */
  grants: GrantLadder;
  /**
   * How far a balance may go negative so an in-flight action (whose real cost
   * landed above the reserved estimate) can always finish — never fail a render
   * mid-book. Once negative the user must top up before the next action.
   */
  maxNegativeSparks: number;
  /** Per-action pricing rules (keyed by {@link SparkActionId}). */
  actions: Record<string, ActionPricing>;
  /** Buyable top-up packs. */
  packs: SparkPack[];
  /** Referral rewards (paid-gated so they can't be farmed with fake accounts). */
  referral: ReferralSettings;
  /** How `derived` image prices are estimated from measured costs. */
  estimation: EstimationConfig;
  /** The print-resolution surcharge folded into a page's or cover's first render. */
  printPrep: PrintPrepPricing;
  /**
   * Hours the pages' price stays frozen after a reader starts a book with the
   * covers only ("Start with the cover"). The rest of the book is drawn from the
   * same stored estimate within this time, at that price or less.
   */
  priceFreezeHours: number;
  /**
   * The fair-price guarantee: a finished job charged clearly more than its real
   * cost at list prices gets the difference back automatically.
   */
  overchargeRefund: OverchargeRefundConfig;
}

/**
 * When a charge counts as overcharged and how much of the excess goes back.
 *
 * Prices are statistical: a quote is the window mean of what renders cost,
 * retries included, so a job that needed no retries always looks a little
 * "over". The tolerance is that buffer; only the part of a charge above
 * `fair × (1 + tolerance)` is excess, and `refundShare` of it is returned.
 */
export interface OverchargeRefundConfig {
  enabled: boolean;
  /** x: how far above its fair price a job may be charged before it counts as overcharged, % (0–200). */
  tolerancePct: number;
  /** y: share of the excess above the tolerance that is returned, % (0–100). */
  refundSharePct: number;
}

/** Defaults and bounds of {@link OverchargeRefundConfig}. */
export const OVERCHARGE_REFUND = {
  default: { enabled: true, tolerancePct: 25, refundSharePct: 100 },
  tolerancePct: { min: 0, max: 200 },
  refundSharePct: { min: 0, max: 100 },
} as const;

function clampPct(v: unknown, bounds: { min: number; max: number }, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(bounds.max, Math.max(bounds.min, v)) : fallback;
}

/** The guarantee an admin set, kept within bounds (on unless switched off). */
export function overchargeRefundOf(config: { overchargeRefund?: Partial<OverchargeRefundConfig> | null }): OverchargeRefundConfig {
  const raw = config.overchargeRefund ?? {};
  const def = OVERCHARGE_REFUND.default;
  return {
    enabled: raw.enabled !== false,
    tolerancePct: clampPct(raw.tolerancePct, OVERCHARGE_REFUND.tolerancePct, def.tolerancePct),
    refundSharePct: clampPct(raw.refundSharePct, OVERCHARGE_REFUND.refundSharePct, def.refundSharePct),
  };
}

/** Default and bounds of {@link SparksConfig.priceFreezeHours}. */
export const PRICE_FREEZE_HOURS = { default: 12, min: 1, max: 336 } as const;

/** The freeze length an admin set, kept within bounds. */
export function priceFreezeHoursOf(config: Pick<SparksConfig, "priceFreezeHours">): number {
  const hours = config.priceFreezeHours;
  return typeof hours === "number" && Number.isFinite(hours)
    ? Math.min(PRICE_FREEZE_HOURS.max, Math.max(PRICE_FREEZE_HOURS.min, Math.round(hours)))
    : PRICE_FREEZE_HOURS.default;
}

/**
 * Making an ordered book print-ready upscales each page and cover picture once.
 * That cost is folded into the FIRST render of each page/cover slot — never
 * billed at checkout, never again on edits or redraws of a slot already paid for.
 * It is added in USD before the price is rounded, so it moves a price by a
 * fraction of a Spark on average rather than a whole one every time.
 */
export interface PrintPrepPricing {
  enabled: boolean;
  /** Expected cost of preparing one picture for print, USD (before markup). */
  usdPerImage: number;
}

// ---- Defaults --------------------------------------------------------------

/**
 * Recommended defaults: text actions free, image actions cost-derived. The
 * economy ships DISABLED so turning it on is a deliberate admin action.
 */
export function createDefaultSparksConfig(): SparksConfig {
  const actions: Record<string, ActionPricing> = {};
  for (const id of ALL_TEXT_ACTION_IDS) {
    actions[id] = { mode: "free", fixedSparks: 0, estimatedSparks: 0 };
  }
  for (const id of ALL_IMAGE_ACTION_IDS) {
    // ~5 Sparks at $0.02/Spark, 2.5× markup ≈ a $0.04 image; estimate covers it.
    actions[id] = { mode: "derived", fixedSparks: 5, estimatedSparks: 5 };
  }
  return {
    version: 1,
    enabled: false,
    sparkValueUsd: 0.02,
    markupMultiplier: 2.5,
    grants: { guestSparks: 40, signupBonusSparks: 60, verifyBonusSparks: 50 },
    maxNegativeSparks: 10,
    actions,
    packs: [
      { id: "small", label: "Small", sparks: 100, bonusSparks: 0, prices: { USD: 2.99, EUR: 2.99, GBP: 2.49 }, active: true, sortOrder: 0 },
      { id: "medium", label: "Medium", sparks: 300, bonusSparks: 30, prices: { USD: 7.99, EUR: 7.99, GBP: 6.99 }, active: true, sortOrder: 1 },
      { id: "large", label: "Large", sparks: 800, bonusSparks: 120, prices: { USD: 17.99, EUR: 17.99, GBP: 15.99 }, active: true, sortOrder: 2 },
    ],
    referral: { enabled: false, referrerSparks: 100, referredSparks: 50 },
    estimation: createDefaultEstimationConfig(),
    printPrep: { enabled: false, usdPerImage: 0.003 },
    priceFreezeHours: PRICE_FREEZE_HOURS.default,
    overchargeRefund: { ...OVERCHARGE_REFUND.default },
  };
}

function coerceActionPricing(raw: unknown, fallback: ActionPricing): ActionPricing {
  const p = (raw ?? {}) as Partial<ActionPricing>;
  const mode: ActionPricingMode =
    p.mode === "free" || p.mode === "derived" || p.mode === "fixed" ? p.mode : fallback.mode;
  return {
    mode,
    fixedSparks: typeof p.fixedSparks === "number" && p.fixedSparks >= 0 ? p.fixedSparks : fallback.fixedSparks,
    estimatedSparks:
      typeof p.estimatedSparks === "number" && p.estimatedSparks >= 0 ? p.estimatedSparks : fallback.estimatedSparks,
  };
}

function nonNegative(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback;
}

/**
 * Coerce the grant ladder. Older docs stored a single `starterGrant` (granted
 * only to verified accounts) — map that entirely onto the verify rung so the
 * admin's configured total is preserved exactly.
 */
function normalizeGrants(p: Partial<SparksConfig>, def: GrantLadder): GrantLadder {
  const legacy = (p as { starterGrant?: unknown }).starterGrant;
  if (!p.grants && typeof legacy === "number" && legacy >= 0) {
    return { guestSparks: 0, signupBonusSparks: 0, verifyBonusSparks: legacy };
  }
  return {
    guestSparks: nonNegative(p.grants?.guestSparks, def.guestSparks),
    signupBonusSparks: nonNegative(p.grants?.signupBonusSparks, def.signupBonusSparks),
    verifyBonusSparks: nonNegative(p.grants?.verifyBonusSparks, def.verifyBonusSparks),
  };
}

/** The total free Sparks a fully verified account can earn from the ladder. */
export function totalGrantSparks(config: SparksConfig): number {
  const g = config.grants;
  return g.guestSparks + g.signupBonusSparks + g.verifyBonusSparks;
}

/** Merge a stored (possibly partial/older) doc onto the current defaults. */
export function normalizeSparksConfig(input: unknown): SparksConfig {
  const def = createDefaultSparksConfig();
  const p = (input ?? {}) as Partial<SparksConfig>;
  const actions: Record<string, ActionPricing> = {};
  // Keep the fixed key set authoritative (every known action always present).
  for (const id of Object.keys(def.actions)) {
    actions[id] = coerceActionPricing(p.actions?.[id], def.actions[id]);
  }
  const packs = Array.isArray(p.packs)
    ? p.packs.map((raw, i) => {
        const pk = (raw ?? {}) as Partial<SparkPack>;
        return {
          id: typeof pk.id === "string" && pk.id ? pk.id : `pack-${i}`,
          label: typeof pk.label === "string" ? pk.label : `Pack ${i + 1}`,
          sparks: typeof pk.sparks === "number" && pk.sparks >= 0 ? pk.sparks : 0,
          bonusSparks: typeof pk.bonusSparks === "number" && pk.bonusSparks >= 0 ? pk.bonusSparks : 0,
          prices: pk.prices && typeof pk.prices === "object" ? { ...pk.prices } : {},
          active: pk.active !== false,
          sortOrder: typeof pk.sortOrder === "number" ? pk.sortOrder : i,
        } satisfies SparkPack;
      })
    : def.packs;
  return {
    version: 1,
    enabled: p.enabled === true,
    sparkValueUsd: typeof p.sparkValueUsd === "number" && p.sparkValueUsd > 0 ? p.sparkValueUsd : def.sparkValueUsd,
    markupMultiplier:
      typeof p.markupMultiplier === "number" && p.markupMultiplier > 0 ? p.markupMultiplier : def.markupMultiplier,
    grants: normalizeGrants(p, def.grants),
    maxNegativeSparks:
      typeof p.maxNegativeSparks === "number" && p.maxNegativeSparks >= 0 ? p.maxNegativeSparks : def.maxNegativeSparks,
    actions,
    packs,
    referral: {
      enabled: p.referral?.enabled === true,
      referrerSparks:
        typeof p.referral?.referrerSparks === "number" && p.referral.referrerSparks >= 0
          ? p.referral.referrerSparks
          : def.referral.referrerSparks,
      referredSparks:
        typeof p.referral?.referredSparks === "number" && p.referral.referredSparks >= 0
          ? p.referral.referredSparks
          : def.referral.referredSparks,
    },
    estimation: normalizeEstimationConfig(p.estimation),
    printPrep: {
      enabled: p.printPrep?.enabled === true,
      usdPerImage: nonNegative(p.printPrep?.usdPerImage, def.printPrep.usdPerImage),
    },
    priceFreezeHours: priceFreezeHoursOf({ priceFreezeHours: p.priceFreezeHours as number }),
    overchargeRefund: overchargeRefundOf(p),
  };
}

/**
 * USD the print-resolution surcharge adds to one page/cover render that is the
 * first for its slot. 0 when the surcharge is off.
 */
export function printPrepSurchargeUsd(config: SparksConfig): number {
  if (!config.enabled || !config.printPrep?.enabled) return 0;
  return Math.max(0, config.printPrep.usdPerImage);
}

/**
 * The surcharge for a `fixed`-priced action (which has no USD to fold it into):
 * the same USD at the peg and markup, rounded on its own, × multiplier.
 */
export function printPrepFixedSparks(config: SparksConfig, multiplier = 1): number {
  const usd = printPrepSurchargeUsd(config);
  if (usd <= 0 || config.sparkValueUsd <= 0) return 0;
  const m = multiplier > 0 ? multiplier : 1;
  return Math.max(0, Math.round(((usd * config.markupMultiplier) / config.sparkValueUsd) * m));
}

// ---- Pricing calculator ----------------------------------------------------

const DEFAULT_ACTION: ActionPricing = { mode: "free", fixedSparks: 0, estimatedSparks: 0 };

function actionPricing(config: SparksConfig, action: string): ActionPricing {
  return config.actions[action] ?? DEFAULT_ACTION;
}

/** Whole Sparks for a USD amount at the configured peg + markup (min 1 if >0). */
export function sparksForCostUsd(config: SparksConfig, costUsd: number): number {
  if (costUsd <= 0 || config.sparkValueUsd <= 0) return 0;
  const raw = (costUsd * config.markupMultiplier) / config.sparkValueUsd;
  return Math.max(1, Math.ceil(raw));
}

/**
 * A Spark price as a range. Prices are exact now, so min and max are equal for
 * one action; a range only appears when several model bindings could serve it.
 */
export interface SparkEstimateRange {
  minSparks: number;
  maxSparks: number;
}

/**
 * The Spark price for one action given the measured USD cost of the call.
 * Applies the per-action mode, then an optional per-plan multiplier (subscribers
 * can get certain actions discounted). Returns 0 when the economy is disabled.
 */
export function priceForAction(
  config: SparksConfig,
  action: string,
  costUsd: number,
  planMultiplier = 1,
): number {
  if (!config.enabled) return 0;
  const rule = actionPricing(config, action);
  let base: number;
  switch (rule.mode) {
    case "free":
      base = 0;
      break;
    case "fixed":
      base = Math.max(0, Math.round(rule.fixedSparks));
      break;
    case "derived":
    default:
      base = sparksForCostUsd(config, costUsd);
      break;
  }
  const m = planMultiplier > 0 ? planMultiplier : 1;
  return Math.max(0, Math.round(base * m));
}

/**
 * The price of an action that has no measured cost window (text actions, or an
 * image action priced before the window exists). Free actions cost nothing;
 * fixed actions their flat price; derived actions the configured estimate —
 * each × plan multiplier. Like every quote, this is what gets charged.
 */
export function estimateForAction(config: SparksConfig, action: string, planMultiplier = 1): number {
  if (!config.enabled) return 0;
  const rule = actionPricing(config, action);
  const m = planMultiplier > 0 ? planMultiplier : 1;
  if (rule.mode === "free") return 0;
  if (rule.mode === "fixed") return Math.max(0, Math.round(rule.fixedSparks * m));
  return Math.max(0, Math.round(rule.estimatedSparks * m));
}

/** Total Sparks a pack delivers (base + bonus). */
export function packTotalSparks(pack: SparkPack): number {
  return pack.sparks + pack.bonusSparks;
}

/** Effective USD per Spark for a pack in a currency (for transparency / display). */
export function packPricePerSpark(pack: SparkPack, currency: string): number | null {
  const price = pack.prices[currency];
  const total = packTotalSparks(pack);
  if (typeof price !== "number" || total <= 0) return null;
  return Math.round((price / total) * 10000) / 10000;
}

// ---- Ledger ----------------------------------------------------------------

/**
 * One immutable entry in a user's Spark ledger (`users/{uid}/sparksLedger`). The
 * ledger is the audit trail; the cached `sparkBalance` on the profile doc is a
 * fast read derived from it. Amounts are signed: grants/purchases/refunds are
 * positive, spends negative.
 */
export type LedgerEntryType = "grant" | "spend" | "refund" | "purchase" | "adjust" | "expiry";

export interface SparksLedgerEntry {
  id: string;
  type: LedgerEntryType;
  /** Signed Spark delta. */
  amount: number;
  /** Balance immediately after applying this entry. */
  balanceAfter: number;
  /** Human/audit reason, e.g. an action id, "starter", "subscription", "pack". */
  reason: string;
  /** Optional external linkage for idempotency (invoiceId / paymentId / jobId). */
  ref?: string;
  at: number;
  /** Where the Sparks came from or went to (the lot source: pack, starter, refund…). */
  source?: string;
  /** The book a spend or refund was for. */
  projectId?: string;
  /** The generation job a spend or refund was for. */
  jobId?: string;
  /** The book's title when the line was written (refunds carry it). */
  title?: string;
}

const LEDGER_TYPES: readonly LedgerEntryType[] = ["grant", "spend", "refund", "purchase", "adjust", "expiry"];

/** Coerce a stored ledger doc into a typed entry (tolerant of partial data). */
export function normalizeLedgerEntry(id: string, raw: unknown): SparksLedgerEntry {
  const d = (raw ?? {}) as Record<string, unknown>;
  const type = (typeof d.type === "string" && (LEDGER_TYPES as readonly string[]).includes(d.type) ? d.type : "adjust") as LedgerEntryType;
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  return {
    id,
    type,
    amount: typeof d.amount === "number" ? d.amount : 0,
    balanceAfter: typeof d.balanceAfter === "number" ? d.balanceAfter : 0,
    reason: typeof d.reason === "string" ? d.reason : "",
    ref: str(d.ref),
    at: typeof d.at === "number" ? d.at : 0,
    ...(str(d.source) ? { source: str(d.source) } : {}),
    ...(str(d.projectId) ? { projectId: str(d.projectId) } : {}),
    ...(str(d.jobId) ? { jobId: str(d.jobId) } : {}),
    ...(str(d.title) ? { title: str(d.title) } : {}),
  };
}

/**
 * What one wallet line says, for every type and reason the backend writes.
 * `title` names the book when the line knows it.
 */
export function ledgerLabel(entry: Pick<SparksLedgerEntry, "type" | "reason" | "title">): string {
  const { type, reason } = entry;
  const r = reason.toLowerCase();
  switch (type) {
    case "grant":
      if (r.startsWith("subscription-bonus")) return "Membership bonus Sparks";
      if (r.startsWith("subscription")) return "Membership Sparks";
      if (r === "starter") return "Welcome Sparks";
      if (r === "signup bonus") return "Signup bonus";
      if (r === "verify bonus") return "Verification bonus";
      if (r.startsWith("referral")) return "Referral reward";
      if (r.startsWith("campaign")) return "Promotion Sparks";
      return "Sparks granted";
    case "purchase":
      return r === "gift" ? "Gift redeemed" : "Top-up purchase";
    case "refund":
      if (r === "overcharge") {
        return entry.title
          ? `Returned: “${entry.title}” cost less than estimated`
          : "Returned: cost less than estimated";
      }
      if (r.startsWith("campaign")) return "Promotion refund";
      return "Refund";
    case "spend":
      return spendLabel(r);
    case "expiry":
      if (r === "carry-over limit") return "Unused membership Sparks over the carry-over limit";
      if (r.includes("promotional")) return "Promotional Sparks expired";
      return "Sparks expired";
    case "adjust":
    default:
      if (r.includes("clawback")) return "Reward reversed";
      return reason ? `Adjustment: ${reason}` : "Adjustment";
  }
}

function spendLabel(r: string): string {
  if (r.includes("anchor") || r.includes("portrait")) return "Character art";
  if (r.includes("cover")) return "Cover art";
  if (r.includes("page") || r.includes("illustration")) return "Page art";
  if (r.includes("style")) return "Style art";
  return "Generation";
}

/**
 * How far the cached balance sits from what the ledger adds up to (0 = in
 * step). Only meaningful over the WHOLE ledger; the admin user view uses it to
 * flag a balance that moved without a wallet line.
 */
export function ledgerBalanceGap(entries: readonly Pick<SparksLedgerEntry, "amount" | "balanceAfter" | "at">[], balance: number): number {
  const sum = entries.reduce((total, e) => total + (Number.isFinite(e.amount) ? e.amount : 0), 0);
  return Math.round((balance - sum) * 100) / 100;
}

// ---- Validation (used by the backend before persisting) --------------------

const actionPricingSchema = z.object({
  mode: z.enum(["free", "derived", "fixed"]),
  fixedSparks: z.number().min(0),
  estimatedSparks: z.number().min(0),
});

const sparkPackSchema = z.object({
  id: z.string().min(1),
  label: z.string(),
  sparks: z.number().min(0),
  bonusSparks: z.number().min(0),
  prices: z.record(z.string(), z.number().min(0)),
  active: z.boolean(),
  sortOrder: z.number(),
});

export const sparksConfigSchema = z.object({
  version: z.literal(1),
  enabled: z.boolean(),
  sparkValueUsd: z.number().positive(),
  markupMultiplier: z.number().positive(),
  grants: z.object({
    guestSparks: z.number().min(0),
    signupBonusSparks: z.number().min(0),
    verifyBonusSparks: z.number().min(0),
  }),
  maxNegativeSparks: z.number().min(0),
  actions: z.record(z.string(), actionPricingSchema),
  packs: z.array(sparkPackSchema),
  referral: z
    .object({
      enabled: z.boolean(),
      referrerSparks: z.number().min(0),
      referredSparks: z.number().min(0),
    })
    .optional(),
  estimation: estimationConfigSchema.optional(),
  printPrep: z
    .object({
      enabled: z.boolean(),
      usdPerImage: z.number().min(0).max(1),
    })
    .optional(),
  priceFreezeHours: z.number().int().min(PRICE_FREEZE_HOURS.min).max(PRICE_FREEZE_HOURS.max).optional(),
  overchargeRefund: z
    .object({
      enabled: z.boolean(),
      tolerancePct: z.number().min(OVERCHARGE_REFUND.tolerancePct.min).max(OVERCHARGE_REFUND.tolerancePct.max),
      refundSharePct: z.number().min(OVERCHARGE_REFUND.refundSharePct.min).max(OVERCHARGE_REFUND.refundSharePct.max),
    })
    .optional(),
});
