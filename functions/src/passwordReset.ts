/**
 * "Forgot password?" — the branded reset email.
 *
 * Public and tokenless (someone who forgot their password has no session), so
 * it is registered before the auth guards and defended like `/contact`: App
 * Check, then Firestore-backed rate limits per IP and per address.
 *
 * It never reveals whether an account exists: every address gets the same
 * answer in about the same time. The one thing the client does learn is
 * `delivered: false` when we can't send branded email at all (email or the
 * template disabled in admin, no provider token, daily cap reached, App Check
 * failed), so it can fall back to Firebase's own reset email. That is decided
 * before the address is looked at, so it is the same for every address too.
 *
 * The link points at our own `/reset-password` page rather than Firebase's
 * hosted action handler: we generate the Firebase action link, take its one-time
 * `oobCode`, and hand that to the page, which confirms the new password with the
 * client SDK and signs the user straight in.
 */
import express, { type Express, type Response } from "express";
import { getAuth } from "firebase-admin/auth";
import { z } from "zod";
import { ensureAdmin } from "./storage";
import type { AuthedRequest } from "./auth";
import { appCheckRejects } from "./appCheck";
import { consumeRateLimit } from "./contact/abuse";
import { getEmailConfig, getEmailStats, getSeoConfig } from "./appConfig";
import { emailConfigured } from "./email/sender";
import { sentOnDay } from "../../books-frontend/src/core/config/emailStats";
import { sendTemplatedEmail } from "./email/service";

const bodySchema = z.object({ email: z.string().trim().toLowerCase().email().max(320) });

const HOUR_MS = 60 * 60 * 1000;

async function siteBase(): Promise<string> {
  try {
    const seo = await getSeoConfig();
    return (seo.siteUrl || "https://childbook.studio").replace(/\/+$/, "");
  } catch {
    return "https://childbook.studio";
  }
}

/** The same reply whether or not an account exists. */
function accepted(res: Response, delivered = true): void {
  res.json({ ok: true, delivered });
}

/**
 * Every answer takes at least this long, so a known address (account lookup,
 * link, send) can't be told from an unknown one (none of that) by timing.
 */
const MIN_RESPONSE_MS = 1200;

/**
 * Can we send our branded email at all? Decided from config alone, BEFORE the
 * address is looked at, so the answer is the same for every address and says
 * nothing about which ones have accounts.
 */
async function canSendBranded(): Promise<boolean> {
  if (!emailConfigured()) return false;
  const config = await getEmailConfig();
  if (!config.global.enabled || !config.templates.password_reset?.enabled) return false;
  if (config.global.maxDailySends > 0 && sentOnDay(await getEmailStats()) >= config.global.maxDailySends) return false;
  return true;
}

export function registerPasswordResetRoutes(app: Express): void {
  const json = express.json({ limit: "8kb" });

  app.post("/password-reset", json, async (req: AuthedRequest, res: Response) => {
    const started = Date.now();
    const reply = async (delivered: boolean) => {
      const wait = MIN_RESPONSE_MS - (Date.now() - started);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      accepted(res, delivered);
    };

    const parsed = bodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { message: "That email address looks invalid.", code: "invalid_email" } });
      return;
    }
    const { email } = parsed.data;
    // Until the address has been looked at, any answer is the same for every
    // address, so a failure may still say "not delivered" (client falls back).
    let lookedUp = false;
    try {
      ensureAdmin();
      // No App Check pass: we won't send, and the client falls back to
      // Firebase's own reset email (which has its own abuse protection).
      // Independent of the address, so it reveals nothing.
      if (await appCheckRejects(req, "password-reset")) {
        await reply(false);
        return;
      }
      const ip = (req.ip || "unknown").toString();
      if (await consumeRateLimit(`pwreset_ip_${ip}`, 10, HOUR_MS)) {
        res.status(429).json({
          error: { message: "Too many reset requests. Please wait a little and try again.", code: "rate_limited" },
        });
        return;
      }
      if (!(await canSendBranded())) {
        await reply(false);
        return;
      }
      // Per-address cap against mail-bombing someone's inbox. Answered like a
      // success: a visible 429 here would say "this address was asked about".
      if (await consumeRateLimit(`pwreset_email_${email}`, 3, HOUR_MS)) {
        await reply(true);
        return;
      }

      lookedUp = true;
      const user = await getAuth()
        .getUserByEmail(email)
        .catch(() => null);
      // Unknown address, or a disabled account: the same answer as a real send.
      if (!user || user.disabled) {
        await reply(true);
        return;
      }

      const base = await siteBase();
      const firebaseLink = await getAuth().generatePasswordResetLink(email, { url: `${base}/studio` });
      const oobCode = new URL(firebaseLink).searchParams.get("oobCode");
      if (oobCode) {
        const resetUrl = `${base}/reset-password?oobCode=${encodeURIComponent(oobCode)}`;
        const result = await sendTemplatedEmail({
          templateId: "password_reset",
          uid: user.uid,
          to: email,
          vars: { name: user.displayName ?? undefined, resetUrl },
        });
        if (!result.ok) console.error("[auth] password reset email not sent", result.skipped ?? result.error);
      } else {
        console.error("[auth] password reset link had no oobCode");
      }
      // Whatever happened past the existence check is answered as sent: a
      // different answer here would only ever be given for real accounts.
      await reply(true);
    } catch (err) {
      console.error("[auth] /password-reset failed", err);
      await reply(lookedUp);
    }
  });
}
