/**
 * Non-secret integration settings, editable from Admin → System → Secrets.
 *
 * Stored in `adminSettings/integrations` (server-only, like the rest of
 * `adminSettings`). Each value falls back to its old env var and then to a
 * built-in default, so an empty document behaves exactly like before.
 *
 * Settings read once at module load (Cloud Tasks concurrency, step timeouts,
 * App Check enforcement, …) are deploy-time by nature and stay in
 * `functions/.env.<projectId>`.
 *
 *   GET /admin/integrations   current values + their defaults, and `missing`:
 *                             settings the active environment needs but lacks
 *   PUT /admin/integrations   save (T1, same gate as secrets)
 */
import express, { type Express, type Response } from "express";
import { getFirestore } from "firebase-admin/firestore";
import { z } from "zod";
import { serverConfig } from "./config";
import { ensureAdmin } from "./storage";

const DOC = "adminSettings/integrations";
const CACHE_TTL_MS = 60_000;

export const DEFAULT_ZEPTOMAIL_API_URL = "https://api.zeptomail.com/v1.1/email";
export const DEFAULT_ANON_CLEANUP_DAYS = 30;

const schema = z.object({
  /** ZeptoMail region endpoint, e.g. https://api.zeptomail.eu/v1.1/email. */
  zeptomailApiUrl: z.string().url().startsWith("https://").max(300).nullable().optional(),
  /** The web app's revalidate route. Default: PUBLIC_APP_URL + /api/revalidate. */
  revalidateUrl: z.string().url().startsWith("https://").max(300).nullable().optional(),
  /** Anonymous accounts idle longer than this are deleted. */
  anonCleanupMaxAgeDays: z.number().int().min(1).max(3650).nullable().optional(),
  /**
   * Stripe publishable keys for the in-app payment step. Public by design (the
   * browser needs them to load Stripe's fields), so not secrets. Must be the
   * same mode as the secret key of their environment.
   */
  stripeSandboxPublishableKey: z.string().regex(/^pk_test_[A-Za-z0-9]{10,}$/, "starts with pk_test_").nullable().optional(),
  stripeLivePublishableKey: z.string().regex(/^pk_live_[A-Za-z0-9]{10,}$/, "starts with pk_live_").nullable().optional(),
});

export type IntegrationSettings = z.infer<typeof schema>;

let cache: { value: IntegrationSettings; at: number } | null = null;

export async function getIntegrationSettings(): Promise<IntegrationSettings> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.value;
  let value: IntegrationSettings = {};
  try {
    ensureAdmin();
    const snap = await getFirestore().doc(DOC).get();
    const parsed = schema.safeParse(snap.exists ? snap.data() : {});
    value = parsed.success ? parsed.data : {};
  } catch {
    value = cache?.value ?? {};
  }
  cache = { value, at: Date.now() };
  return value;
}

/** Serve `value` without reading Firestore (offline checks only). */
export function primeIntegrationSettings(value: IntegrationSettings): void {
  cache = { value, at: Date.now() };
}

/** Resolved values (setting → env → default). Pure, for tests. */
export function resolveIntegrations(s: IntegrationSettings, env: Record<string, string | undefined>) {
  const appUrl = (env.PUBLIC_APP_URL ?? "").replace(/\/+$/, "");
  const days = Number(env.ANON_CLEANUP_MAX_AGE_DAYS);
  return {
    zeptomailApiUrl: s.zeptomailApiUrl || env.ZEPTOMAIL_API_URL || DEFAULT_ZEPTOMAIL_API_URL,
    revalidateUrl:
      s.revalidateUrl || env.FRONTEND_REVALIDATE_URL || (appUrl.startsWith("https://") ? `${appUrl}/api/revalidate` : ""),
    anonCleanupMaxAgeDays:
      s.anonCleanupMaxAgeDays || (Number.isFinite(days) && days > 0 ? days : DEFAULT_ANON_CLEANUP_DAYS),
    stripeSandboxPublishableKey: s.stripeSandboxPublishableKey || (env.STRIPE_SANDBOX_PUBLISHABLE_KEY ?? "").trim(),
    stripeLivePublishableKey: s.stripeLivePublishableKey || (env.STRIPE_LIVE_PUBLISHABLE_KEY ?? "").trim(),
  };
}

export async function integrations() {
  return resolveIntegrations(await getIntegrationSettings(), process.env);
}

/**
 * Settings a feature needs in the ACTIVE environment that are empty. The admin
 * page shows each as a warning, so a new setting is never silently unset.
 */
export function missingIntegrations(
  resolved: ReturnType<typeof resolveIntegrations>,
  stripeEnv: "sandbox" | "live",
): { field: keyof IntegrationSettings; message: string }[] {
  const out: { field: keyof IntegrationSettings; message: string }[] = [];
  const pk = stripeEnv === "live" ? "stripeLivePublishableKey" : "stripeSandboxPublishableKey";
  if (!resolved[pk]) {
    out.push({
      field: pk,
      message: `No Stripe ${stripeEnv} publishable key: in-app payment can't be switched on, buyers pay on Stripe's page.`,
    });
  }
  return out;
}

function integrationsReply(settings: IntegrationSettings) {
  const resolved = resolveIntegrations(settings, process.env);
  const stripeEnv = serverConfig().stripe.env;
  return { settings, resolved, stripeEnv, missing: missingIntegrations(resolved, stripeEnv) };
}

function sendError(res: Response, status: number, message: string): void {
  res.status(status).json({ error: { message } });
}

export function registerIntegrationSettingsRoutes(app: Express): void {
  const json = express.json({ limit: "8kb" });

  app.get("/admin/integrations", async (_req, res) => {
    try {
      cache = null;
      const settings = await getIntegrationSettings();
      res.json(integrationsReply(settings));
    } catch (err) {
      sendError(res, 500, (err as Error)?.message ?? "Could not load settings.");
    }
  });

  app.put("/admin/integrations", json, async (req, res) => {
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendError(res, 400, parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
      return;
    }
    try {
      ensureAdmin();
      // `null` clears a field back to its default.
      await getFirestore().doc(DOC).set({ ...parsed.data, updatedAt: Date.now() }, { merge: true });
      cache = null;
      const settings = await getIntegrationSettings();
      res.json(integrationsReply(settings));
    } catch (err) {
      sendError(res, 500, (err as Error)?.message ?? "Could not save settings.");
    }
  });
}
