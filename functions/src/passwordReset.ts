/**
 * "Forgot password?" — the branded reset email.
 *
 * Public and tokenless (someone who forgot their password has no session), so
 * it is registered before the auth guards and defended like `/contact`: App
 * Check, then Firestore-backed rate limits per IP and per address.
 *
 * It never reveals whether an account exists: unknown addresses get the same
 * answer as known ones. The one thing the client does learn is `delivered:
 * false` when WE could not send (email disabled in admin, provider down), so it
 * can fall back to Firebase's own reset email rather than leave the user
 * waiting for nothing. That answer is the same for every address, so it leaks
 * nothing either.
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
import { getSeoConfig } from "./appConfig";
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

export function registerPasswordResetRoutes(app: Express): void {
  const json = express.json({ limit: "8kb" });

  app.post("/password-reset", json, async (req: AuthedRequest, res: Response) => {
    const parsed = bodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { message: "That email address looks invalid.", code: "invalid_email" } });
      return;
    }
    const { email } = parsed.data;
    try {
      ensureAdmin();
      if (await appCheckRejects(req, "password-reset")) {
        accepted(res);
        return;
      }
      const ip = (req.ip || "unknown").toString();
      if (
        (await consumeRateLimit(`pwreset_ip_${ip}`, 10, HOUR_MS)) ||
        (await consumeRateLimit(`pwreset_email_${email}`, 3, HOUR_MS))
      ) {
        res.status(429).json({
          error: { message: "Too many reset requests. Please wait a little and try again.", code: "rate_limited" },
        });
        return;
      }

      const user = await getAuth()
        .getUserByEmail(email)
        .catch(() => null);
      // Unknown address, or a guest/disabled account: say nothing different.
      if (!user || user.disabled) {
        accepted(res);
        return;
      }

      const base = await siteBase();
      const firebaseLink = await getAuth().generatePasswordResetLink(email, { url: `${base}/studio` });
      const oobCode = new URL(firebaseLink).searchParams.get("oobCode");
      if (!oobCode) {
        accepted(res, false);
        return;
      }
      const resetUrl = `${base}/reset-password?oobCode=${encodeURIComponent(oobCode)}`;

      const result = await sendTemplatedEmail({
        templateId: "password_reset",
        uid: user.uid,
        to: email,
        vars: { name: user.displayName ?? undefined, resetUrl },
      });
      accepted(res, result.ok);
    } catch (err) {
      console.error("[auth] /password-reset failed", err);
      accepted(res, false);
    }
  });
}
