/**
 * Server-side access to the admin-managed **subscription plans**, plus the
 * Stripe reconciliation that keeps them in sync.
 *
 * Two documents (mirrors the product catalog pattern):
 *   - PRIVATE `adminSettings/plans` — the full {@link PlansConfig} incl. the
 *     Stripe product/price ids. Backend-only (rules deny clients).
 *   - PUBLIC  `appConfig/plans` — a derived {@link PublicPlansConfig} the
 *     storefront reads live (active price ids + amounts + entitlements + grant).
 *
 * On save, {@link syncPlanToStripe} reconciles a plan into Stripe: it ensures a
 * Product exists and, for each currency×interval, creates a recurring Price when
 * the amount is new or changed (archiving the superseded Price — Stripe Prices
 * are immutable). Existing subscribers stay on their archived price, which still
 * resolves to the plan via {@link resolvePlanByPriceId}.
 */
import { getFirestore } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
import { getStripeFor, stripeConfiguredFor } from "./stripeClient";
import { serverConfig } from "./config";
import {
  BILLING_INTERVALS,
  createDefaultPlansConfig,
  freePlan,
  normalizePlan,
  normalizePlansConfig,
  planSchema,
  plansConfigSchema,
  priceIdForEnv,
  productIdForEnv,
  resolvePlanByPriceId,
  toPublicPlan,
  type BillingEnv,
  type PlanDefinition,
  type PlansConfig,
  type PublicPlansConfig,
} from "../../books-frontend/src/core/config/plans";
import { featureAllowed } from "../../books-frontend/src/core/config/features";
import { EMPTY_ENTITLEMENTS } from "../../books-frontend/src/core/config/entitlements";

const PRIVATE_DOC = "adminSettings/plans";
const PUBLIC_DOC = "appConfig/plans";

const CACHE_TTL_MS = 30_000;
let cache: { value: PlansConfig; at: number } | null = null;

const ZERO_DECIMAL = new Set(["JPY", "KRW", "VND", "CLP", "ISK"]);
function toMinor(amount: number, currency: string): number {
  const factor = ZERO_DECIMAL.has(currency.toUpperCase()) ? 1 : 100;
  return Math.round(amount * factor);
}

async function readConfig(): Promise<PlansConfig> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.value;
  ensureAdmin();
  let raw: unknown = undefined;
  try {
    const snap = await getFirestore().doc(PRIVATE_DOC).get();
    raw = snap.exists ? snap.data() : undefined;
  } catch {
    // fall back to defaults
  }
  const value = raw ? normalizePlansConfig(raw) : createDefaultPlansConfig();
  cache = { value, at: Date.now() };
  return value;
}

function projectPublic(config: PlansConfig, env: BillingEnv): PublicPlansConfig {
  return {
    version: 1,
    plans: config.plans
      .filter((p) => p.status !== "retired")
      .map((p) => toPublicPlan(p, env))
      .sort((a, b) => a.sortOrder - b.sortOrder),
  };
}

/** The active billing environment (honors the runtime sandbox↔live toggle). */
function activeEnv(): BillingEnv {
  return serverConfig().stripe.env;
}

/** Deep-strip `undefined` (Firestore rejects it) without changing array shape. */
function clean<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

async function writeConfig(config: PlansConfig): Promise<PlansConfig> {
  ensureAdmin();
  const db = getFirestore();
  await db.doc(PRIVATE_DOC).set(clean(config) as unknown as Record<string, unknown>, { merge: false });
  await db.doc(PUBLIC_DOC).set(clean(projectPublic(config, activeEnv())) as unknown as Record<string, unknown>, { merge: false });
  cache = { value: config, at: Date.now() };
  return config;
}

export function getPlansConfig(): Promise<PlansConfig> {
  return readConfig();
}

/**
 * Re-derive the PUBLIC plans doc for the current active environment. Called
 * after the sandbox↔live toggle flips so the storefront immediately starts
 * checkout against the right (test vs live) Stripe price ids.
 */
export async function reprojectPublicPlans(): Promise<void> {
  ensureAdmin();
  const config = await readConfig();
  await getFirestore()
    .doc(PUBLIC_DOC)
    .set(clean(projectPublic(config, activeEnv())) as unknown as Record<string, unknown>, { merge: false });
}

export function defaultPlansConfig(): PlansConfig {
  return createDefaultPlansConfig();
}

/**
 * Reconcile one plan into Stripe: ensure its Product, then create/refresh a
 * recurring Price for each currency×interval. A new Price is minted (and the old
 * one archived) when the amount, currency, interval or active flag drifts from
 * Stripe — Prices are immutable, so editing means replace. The free plan and an
 * unconfigured Stripe account are passed through untouched.
 *
 * `targetEnv` lets a caller reconcile against a SPECIFIC environment (e.g.
 * "live") regardless of which one the sandbox↔live runtime toggle currently
 * has active — this is what lets you create live Stripe prices ahead of
 * flipping the toggle (see `/admin/config/plans/sync`), the same way print SKU
 * verification can target live while still serving sandbox. Defaults to the
 * active environment, matching the normal save-a-plan flow.
 */
export async function syncPlanToStripe(plan: PlanDefinition, targetEnv?: BillingEnv): Promise<PlanDefinition> {
  const env = targetEnv ?? activeEnv();
  if (plan.isFree || !stripeConfiguredFor(env)) return plan;
  const stripe = getStripeFor(env);

  const name = plan.presentation.name || "Subscription plan";
  const description = plan.presentation.tagline || plan.presentation.description || undefined;

  let productId = productIdForEnv(plan.billing, env);
  if (!productId) {
    const product = await stripe.products.create({ name, description, metadata: { planId: plan.id } });
    productId = product.id;
  } else {
    try {
      await stripe.products.update(productId, { name, description, metadata: { planId: plan.id } });
    } catch {
      // Product was deleted in Stripe (or belongs to the other env) — recreate it.
      const product = await stripe.products.create({ name, description, metadata: { planId: plan.id } });
      productId = product.id;
    }
  }

  const prices = clean(plan.billing.prices);
  for (const [currency, byInterval] of Object.entries(prices)) {
    for (const interval of BILLING_INTERVALS) {
      const pp = byInterval?.[interval];
      if (!pp || pp.amount <= 0) continue;
      const desiredMinor = toMinor(pp.amount, currency);
      const currentId = priceIdForEnv(pp, env);
      let needNew = !currentId;
      if (currentId) {
        try {
          const existing = await stripe.prices.retrieve(currentId);
          if (
            existing.unit_amount !== desiredMinor ||
            existing.currency !== currency.toLowerCase() ||
            existing.recurring?.interval !== interval ||
            !existing.active
          ) {
            needNew = true;
          }
        } catch {
          needNew = true;
        }
      }
      if (needNew) {
        if (currentId) {
          try {
            await stripe.prices.update(currentId, { active: false });
          } catch {
            // ignore — archiving a missing price is fine
          }
        }
        const created = await stripe.prices.create({
          product: productId,
          currency: currency.toLowerCase(),
          unit_amount: desiredMinor,
          recurring: { interval },
          tax_behavior: plan.billing.taxBehavior,
          metadata: { planId: plan.id },
        });
        pp.stripePriceIds = { ...(pp.stripePriceIds ?? {}), [env]: created.id };
        pp.stripePriceId = created.id;
        pp.active = true;
      } else {
        pp.active = true;
      }
    }
  }

  return {
    ...plan,
    billing: {
      ...plan.billing,
      stripeProductId: productId,
      stripeProductIds: { ...(plan.billing.stripeProductIds ?? {}), [env]: productId },
      prices,
    },
  };
}

/** Replace the whole plans config (validated, no Stripe sync). */
export async function savePlansConfig(input: unknown): Promise<PlansConfig> {
  const parsed = plansConfigSchema.parse(input);
  const next = normalizePlansConfig(parsed);
  // A bulk save that leaves a plan out deletes it just the same: same guard.
  const current = await readConfig();
  const keptIds = new Set(next.plans.map((p) => p.id));
  await assertPlansUnused(current.plans.filter((p) => !keptIds.has(p.id)));
  return writeConfig(next);
}

/** Create or update a single plan (validated), syncing it to Stripe first. */
export async function upsertPlan(input: unknown, uid?: string): Promise<PlanDefinition> {
  const parsed = planSchema.parse(input);
  const normalized = normalizePlan({ ...parsed, updatedAt: Date.now(), updatedBy: uid });
  const synced = await syncPlanToStripe(normalized);
  const current = await readConfig();
  const idx = current.plans.findIndex((p) => p.id === synced.id);
  const plans =
    idx === -1 ? [...current.plans, synced] : current.plans.map((p) => (p.id === synced.id ? synced : p));
  await writeConfig({ version: 1, plans });
  return synced;
}

/**
 * Re-sync every active-billing plan into a SPECIFIC Stripe environment
 * (defaults to whichever is active) and persist the result. This is how you
 * create the live Stripe prices/products ahead of flipping the sandbox↔live
 * toggle — the go-live readiness check requires them to already exist.
 */
export async function syncAllPlansToStripe(targetEnv?: BillingEnv): Promise<PlansConfig> {
  const config = await readConfig();
  const synced = await Promise.all(config.plans.map((p) => syncPlanToStripe(normalizePlan(p), targetEnv)));
  return writeConfig({ version: 1, plans: synced });
}

/**
 * Thrown when an admin tries to remove a plan that a subscription has ever been
 * on. Mapped to HTTP 409 by the admin routes; the message is shown as-is.
 */
export class PlanInUseError extends Error {
  readonly planId: string;
  constructor(plan: PlanDefinition, detail: string) {
    const name = plan.presentation.name || plan.id;
    super(
      `"${name}" can't be deleted: ${detail}. Renewals look the plan up by its Stripe price, so deleting it ` +
        `would stop their Sparks and raise "belongs to no plan" alerts. Set its status to ` +
        `"Retired (hidden, subs kept)" instead: it disappears from the storefront and existing subscribers keep it.`,
    );
    this.name = "PlanInUseError";
    this.planId = plan.id;
  }
}

/** Every Stripe price id a plan carries (all price points, all environments, legacy id included). */
function planPriceIds(plan: PlanDefinition): { env: BillingEnv; id: string }[] {
  const out = new Map<string, BillingEnv>();
  for (const byInterval of Object.values(plan.billing.prices)) {
    for (const interval of BILLING_INTERVALS) {
      const pp = byInterval?.[interval];
      if (!pp) continue;
      // A legacy single id was minted in test mode (see `priceIdForEnv`).
      if (pp.stripePriceId) out.set(pp.stripePriceId, "sandbox");
      if (pp.stripePriceIds?.sandbox) out.set(pp.stripePriceIds.sandbox, "sandbox");
      if (pp.stripePriceIds?.live) out.set(pp.stripePriceIds.live, "live");
    }
  }
  return [...out].map(([id, env]) => ({ env, id }));
}

/** Every Stripe product id a plan carries, per environment (legacy id ⇒ sandbox). */
function planProductIds(plan: PlanDefinition): { env: BillingEnv; id: string }[] {
  const out = new Map<string, BillingEnv>();
  const b = plan.billing;
  if (b.stripeProductId) out.set(b.stripeProductId, "sandbox");
  if (b.stripeProductIds?.sandbox) out.set(b.stripeProductIds.sandbox, "sandbox");
  if (b.stripeProductIds?.live) out.set(b.stripeProductIds.live, "live");
  return [...out].map(([id, env]) => ({ env, id }));
}

/** Firestore `in` takes at most 30 values. */
function chunks<T>(items: T[], size = 30): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Why a plan must not be deleted, or null when no subscription has ever used
 * it. Looks at every subscription we recorded (`subscriptions/{id}`, ANY status:
 * a canceled one can still get a late invoice, and history must keep resolving)
 * by price AND product id — the product survives price edits, whose superseded
 * price ids the plan no longer lists. Then asks Stripe directly for each price
 * id, in case a webhook never reached us.
 *
 * Fails CLOSED: if a lookup errors we can't prove the plan is unused, so the
 * caller refuses the delete.
 */
async function planUsage(plan: PlanDefinition): Promise<string | null> {
  const prices = planPriceIds(plan);
  const products = planProductIds(plan);
  if (prices.length === 0 && products.length === 0) return null; // never reached Stripe

  ensureAdmin();
  const subs = getFirestore().collection("subscriptions");
  const lookups: { field: "priceId" | "productId"; ids: string[] }[] = [
    ...chunks(prices.map((p) => p.id)).map((ids) => ({ field: "priceId" as const, ids })),
    ...chunks(products.map((p) => p.id)).map((ids) => ({ field: "productId" as const, ids })),
  ];
  let recorded = 0;
  try {
    for (const { field, ids } of lookups) {
      const snap = await subs.where(field, "in", ids).limit(1).get();
      recorded += snap.size;
      if (recorded > 0) break;
    }
  } catch (err) {
    throw new Error(`Couldn't check the plan's subscriptions, so it was not deleted: ${(err as Error).message}`);
  }
  if (recorded > 0) return "it has (or had) subscribers";

  for (const { env, id } of prices) {
    if (!stripeConfiguredFor(env)) continue;
    try {
      const list = await getStripeFor(env).subscriptions.list({ price: id, status: "all", limit: 1 });
      if (list.data.length > 0) return `Stripe has ${env} subscriptions on its price ${id}`;
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === "resource_missing") continue; // the price doesn't exist there
      throw new Error(`Couldn't check Stripe for the plan's subscriptions, so it was not deleted: ${(err as Error).message}`);
    }
  }
  return null;
}

/** Throw {@link PlanInUseError} if any plan in `plans` has ever had a subscriber. */
async function assertPlansUnused(plans: PlanDefinition[]): Promise<void> {
  for (const plan of plans) {
    if (plan.isFree) continue;
    const reason = await planUsage(plan);
    if (reason) throw new PlanInUseError(plan, reason);
  }
}

/**
 * Archive a deleted plan's Stripe products and prices in EVERY environment, so
 * nothing can start a checkout on them. Only ever called for a plan nobody has
 * subscribed to. Best-effort: the plan is gone from our config either way.
 */
async function archivePlanInStripe(plan: PlanDefinition): Promise<void> {
  for (const { env, id } of planPriceIds(plan)) {
    if (!stripeConfiguredFor(env)) continue;
    try {
      await getStripeFor(env).prices.update(id, { active: false });
    } catch {
      // missing / other env — fine
    }
  }
  for (const { env, id } of planProductIds(plan)) {
    if (!stripeConfiguredFor(env)) continue;
    try {
      await getStripeFor(env).products.update(id, { active: false });
    } catch {
      // missing / other env — fine
    }
  }
}

/**
 * Delete a plan. Refused (with {@link PlanInUseError}) once any subscription has
 * ever been on it: renewals resolve the plan by price id, so a deleted plan
 * means no Spark grant and a critical alert on every renewal. Such a plan is
 * retired instead (status "retired"). A never-used plan is removed and its
 * Stripe products/prices archived in both environments.
 */
export async function deletePlan(id: string): Promise<PlansConfig> {
  const current = await readConfig();
  const target = current.plans.find((p) => p.id === id);
  if (!target) return current;
  if (target.isFree) return current; // never delete the baseline free plan
  await assertPlansUnused([target]);
  await archivePlanInStripe(target);
  const plans = current.plans.filter((p) => p.id !== id);
  return writeConfig({ version: 1, plans });
}

// ---- Per-user resolution ---------------------------------------------------

const ACTIVE_STATUSES = new Set(["active", "trialing", "past_due"]);

/** The price id of the user's current active subscription, if any. */
async function activePriceId(uid: string): Promise<string | null> {
  try {
    ensureAdmin();
    const snap = await getFirestore().collection(`users/${uid}/subscriptions`).get();
    for (const doc of snap.docs) {
      const d = doc.data() as Record<string, unknown>;
      const status = typeof d.status === "string" ? d.status : "";
      if (ACTIVE_STATUSES.has(status) && typeof d.priceId === "string") return d.priceId;
    }
  } catch {
    // ignore — treat as no subscription
  }
  return null;
}

/** The user's effective plan (their active subscription's plan, else free). */
export async function resolveActivePlan(uid: string): Promise<PlanDefinition | null> {
  const config = await readConfig();
  const priceId = await activePriceId(uid);
  return resolvePlanByPriceId(config, priceId) ?? freePlan(config);
}

/**
 * Whether the user currently has a live (active/trialing/past_due) Stripe
 * subscription. Used to block a second concurrent subscription checkout —
 * plan changes must go through the Customer Portal instead.
 */
export async function hasActiveSubscription(uid: string): Promise<boolean> {
  return (await activePriceId(uid)) != null;
}

/**
 * Whether a user may use a gateable feature (see `core/config/features`): free
 * for everyone until an admin lists the id on an active plan, then only plans
 * carrying it qualify. Fails OPEN on lookup errors — a config hiccup must never
 * hard-block generation.
 */
export async function featureAllowedForUser(uid: string, featureId: string): Promise<boolean> {
  try {
    const config = await readConfig();
    const plan = await resolveActivePlan(uid);
    return featureAllowed(config.plans, plan?.entitlements ?? EMPTY_ENTITLEMENTS, featureId);
  } catch {
    return true;
  }
}

/** The per-action Spark price multiplier for a user's plan (1 when none/unset). */
export async function actionMultiplier(uid: string, action: string): Promise<number> {
  try {
    const plan = await resolveActivePlan(uid);
    const m = plan?.actionMultipliers?.[action];
    return typeof m === "number" && m > 0 ? m : 1;
  } catch {
    return 1;
  }
}
