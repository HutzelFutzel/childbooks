/**
 * Where the buyer pays: on our own page (Stripe Elements inside the checkout
 * the app already has) or on Stripe's hosted page.
 *
 * Every checkout route still builds the same Checkout Session: line items,
 * tax, discounts, metadata, the quote check, the webhook. This module only
 * decides how that session is presented, so pricing, fulfillment and invoices
 * never depend on it.
 *
 * In-app payment is used only when ALL of these hold, otherwise the route
 * answers with a hosted `url` exactly as before:
 *  - the admin switch is on (`appConfig/checkout.inApp`, public so the
 *    storefront can word its buttons before the click: the button that charges
 *    must carry the § 312j "buy now" wording);
 *  - a publishable key for the ACTIVE Stripe environment is configured (Admin →
 *    System → Secrets → Integration settings, or STRIPE_<ENV>_PUBLISHABLE_KEY),
 *    and it is the same mode (test/live) as the secret key;
 *  - the client asked for it (`inApp: true` in the request body). Older clients
 *    and flows that can't show the payment step keep getting the hosted page.
 */
import { getFirestore } from "firebase-admin/firestore";
import express, { type Express, type Request, type Response } from "express";
import type { AuthedRequest } from "./auth";
import type Stripe from "stripe";
import { serverConfig } from "./config";
import { integrations } from "./integrationSettings";
import { ensureAdmin } from "./storage";
import { keyMode } from "./stripeClient";

const DOC = "appConfig/checkout";
const json = express.json({ limit: "4kb" });
const CACHE_TTL_MS = 30_000;

let cache: { inApp: boolean; at: number } | null = null;
/** Last resolved publishable key (integration settings are cached for a minute). */
let publishableKey = "";
let warnedNoKey = false;
let warnedSwitchOff = false;

/** Re-resolve the active publishable key; call before {@link activePublishableKey}. */
async function refreshPublishableKey(): Promise<void> {
  try {
    const resolved = await integrations();
    const live = serverConfig().stripe.env === "live";
    publishableKey = live ? resolved.stripeLivePublishableKey : resolved.stripeSandboxPublishableKey;
  } catch {
    // Keep the last good value.
  }
}

/** The admin switch (cached; other instances converge within 30 s). */
export async function inAppPaymentSwitch(): Promise<boolean> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.inApp;
  ensureAdmin();
  let inApp = false;
  try {
    const snap = await getFirestore().doc(DOC).get();
    inApp = snap.exists && snap.get("inApp") === true;
  } catch {
    inApp = false;
  }
  cache = { inApp, at: Date.now() };
  return inApp;
}

/**
 * The publishable key for the active environment, or "" when it is missing or
 * belongs to the other mode (a pk_live key with an sk_test secret would load a
 * session Stripe.js can't open).
 */
export function activePublishableKey(): string {
  const { secretKey } = serverConfig().stripe;
  if (!publishableKey.startsWith("pk_")) return "";
  const mode = keyMode(publishableKey);
  return mode !== "unknown" && mode === keyMode(secretKey) ? publishableKey : "";
}

/** Why in-app payment is or isn't active, for the admin screen. */
export async function inAppPaymentStatus(): Promise<{
  inApp: boolean;
  publishableKeyConfigured: boolean;
  active: boolean;
  env: "sandbox" | "live";
}> {
  const inApp = await inAppPaymentSwitch();
  await refreshPublishableKey();
  const publishableKeyConfigured = Boolean(activePublishableKey());
  return { inApp, publishableKeyConfigured, active: inApp && publishableKeyConfigured, env: serverConfig().stripe.env };
}

/** Whether THIS request should get an in-app session. */
export async function wantsInAppPayment(body: unknown): Promise<boolean> {
  const asked = typeof body === "object" && body !== null && (body as { inApp?: unknown }).inApp === true;
  if (!asked) return false;
  if (!(await inAppPaymentSwitch())) {
    if (process.env.FUNCTIONS_EMULATOR === "true" && !warnedSwitchOff) {
      warnedSwitchOff = true;
      console.warn(
        "[checkout] In-app payment is switched OFF (appConfig/checkout.inApp), so buyers are sent to Stripe's page. " +
          "Turn it on in Admin → Analysis → Payments → \"Where buyers pay\".",
      );
    }
    return false;
  }
  await refreshPublishableKey();
  const key = activePublishableKey();
  if (!key && !warnedNoKey) {
    warnedNoKey = true;
    console.warn(
      `[checkout] In-app payment is switched on but there is no Stripe ${serverConfig().stripe.env} publishable key ` +
        "of the secret key's mode: buyers are sent to Stripe's page. Set it in Admin → System → Secrets → Integration settings.",
    );
  }
  return Boolean(key);
}

/**
 * Turn hosted-page session params into an in-app (Elements) session.
 *
 * - `return_url` is the old success URL: after a redirect-based payment, 3-D
 *   Secure or a wallet, Stripe brings the buyer back there, and the existing
 *   return handling opens the confirmation exactly as after the hosted page.
 *   There is no cancel URL: cancelling is just closing our own step.
 * - `custom_text` is not allowed with Elements; the app shows those notices
 *   itself (the ebook waiver is ticked in the app before the session exists).
 * - Saved cards: shown to the signed-in customer, and offered to be saved.
 */
export function toInAppSessionParams(params: Stripe.Checkout.SessionCreateParams): Stripe.Checkout.SessionCreateParams {
  const { success_url, cancel_url: _cancel, custom_text: _text, ...rest } = params;
  if (!success_url) throw new Error("An in-app checkout needs the success URL to return to.");
  return {
    ...rest,
    ui_mode: "elements",
    // Stripe also returns here after a redirect method (PayPal, Klarna, a bank) was
    // cancelled or failed, so the app asks for the session's status on arrival.
    return_url: success_url.includes("{CHECKOUT_SESSION_ID}")
      ? success_url
      : `${success_url}${success_url.includes("?") ? "&" : "?"}session_id={CHECKOUT_SESSION_ID}`,
    // Offering to save is for one-off payments; a subscription keeps its method anyway.
    ...(params.customer && params.mode === "payment"
      ? { saved_payment_method_options: { payment_method_save: "enabled", allow_redisplay_filters: ["always"] } }
      : {}),
    ...(params.customer && params.mode === "subscription"
      ? { saved_payment_method_options: { allow_redisplay_filters: ["always"] } }
      : {}),
  };
}

/** What a checkout route answers: a hosted URL, or what the in-app step needs. */
export interface CheckoutStartReply {
  url?: string;
  clientSecret?: string;
  publishableKey?: string;
  /** The session requires a full billing address (tax is worked out from it). */
  billingAddressRequired?: boolean;
  /** Business buyers may add a VAT id (`tax_id_collection`). */
  taxIdCollection?: boolean;
  /** "subscription" sessions get "subscribe now" wording on the button. */
  mode?: Stripe.Checkout.Session.Mode;
  /**
   * Where Stripe returns after a redirect payment method. The app reads what was
   * bought from it, so a card payment that needs no redirect can confirm in place.
   */
  returnUrl?: string;
}

export function checkoutStartReply(
  session: Pick<
    Stripe.Checkout.Session,
    "url" | "client_secret" | "ui_mode" | "billing_address_collection" | "tax_id_collection" | "mode"
  > &
    Partial<Pick<Stripe.Checkout.Session, "return_url">>,
): CheckoutStartReply {
  if (session.ui_mode === "elements" && session.client_secret) {
    return {
      clientSecret: session.client_secret,
      publishableKey: activePublishableKey(),
      billingAddressRequired: session.billing_address_collection === "required",
      taxIdCollection: session.tax_id_collection?.enabled === true,
      mode: session.mode,
      ...(session.return_url ? { returnUrl: session.return_url } : {}),
    };
  }
  return { url: session.url ?? undefined };
}

/** Admin: read and flip the switch. Gated by `analysis.payments` (permissions.ts). */
export function registerCheckoutUiRoutes(app: Express): void {
  app.get("/admin/stripe/checkout-ui", async (_req: Request, res: Response) => {
    try {
      cache = null;
      res.json(await inAppPaymentStatus());
    } catch (err) {
      res.status(500).json({ error: { message: err instanceof Error ? err.message : String(err) } });
    }
  });
  app.put("/admin/stripe/checkout-ui", json, async (req: AuthedRequest, res: Response) => {
    try {
      const inApp = (req.body as { inApp?: unknown } | undefined)?.inApp;
      if (typeof inApp !== "boolean") {
        res.status(400).json({ error: { message: "Send { inApp: true | false }." } });
        return;
      }
      // The storefront words its first button "Continue to payment" while the
      // switch is on, trusting the pay step to carry the binding "buy now"
      // button. Without a key every session falls back to Stripe's page, whose
      // button we don't word, so the switch can't go on without one.
      await refreshPublishableKey();
      if (inApp && !activePublishableKey()) {
        res.status(409).json({
          error: {
            code: "publishable_key_missing",
            message: `Add the Stripe ${serverConfig().stripe.env} publishable key (same mode as the secret key) in Admin → System → Secrets → Integration settings before switching in-app payment on.`,
          },
        });
        return;
      }
      ensureAdmin();
      const uid = req.uid ?? null;
      await getFirestore().doc(DOC).set({ inApp, updatedAt: Date.now(), updatedBy: uid }, { merge: true });
      cache = { inApp, at: Date.now() };
      res.json(await inAppPaymentStatus());
    } catch (err) {
      res.status(500).json({ error: { message: err instanceof Error ? err.message : String(err) } });
    }
  });
}
