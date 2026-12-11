/**
 * Express app mounted by the single `api` HTTPS function.
 *
 * Routes (auth):
 *   GET  /health                  liveness probe                  (open)
 *   GET  /providers               which AI providers have keys     (open)
 *   GET  /providers/models        server-side model discovery      (open, cached)
 *   *    /print/*                  print fulfillment endpoints      (verified)
 *   POST /print-webhook           provider status callback         (HMAC-signed)
 *   POST /internal/print/sync     pull order status                (emulator only)
 *   POST /internal/release-notes  CI: summarize a deploy to Slack  (bearer token)
 *   GET  /internal/release-notes/state  where the next summary starts (bearer token)
 *   GET  /invite/preview          what an invitation promises      (open)
 *   POST /invite/decline          opt an address out for good      (open)
 *   GET  /geo/country             coarse visitor country hint      (open)
 *   *    /referrals/*             invite, accept, overview         (any identity)
 *   POST /session/ping            device + session beacon          (any identity)
 *   *    /admin/print/webhooks    status-webhook management        (admin)
 *   POST /admin/print/sync        pull order status now            (admin)
 *
 * Every request runs through `attachUser` (verifies the Firebase ID token if
 * present). `/print` additionally `requireVerified` (a verified, non-anonymous
 * account). The print provider (Lulu) is an internal detail; no provider
 * identity is exposed in the route namespace or error responses.
 */
import { registerInvoiceAdminRoutes } from "./invoices/routes";
import express, { type Express } from "express";
import { attachUser, requireAdmin, requireAuth, requireVerified } from "./auth";
import { permissionGate } from "./permissions";
import { registerPermissionsRoutes } from "./permissionsRoutes";
import { registerProviderRoutes } from "./providers";
import { registerLuluRoutes, registerPrintWebhookRoute } from "./lulu";
import { registerPrintSyncAdminRoutes, registerPrintSyncDevRoute } from "./printSync";
import { registerPrintOrderAdminRoutes } from "./printOrderAdmin";
import { registerOrderRecordsInvalidation } from "./printOrderRecordsCache";
import { registerPrintPrepAdminRoutes } from "./printPrep";
import { registerAiRoutes } from "./ai";
import { registerGenerationQuoteRoutes } from "./generationQuotes";
import { registerGuideAnalysisRoutes } from "./guideAnalysis";
import { registerMigrationRoutes } from "./migration";
import { registerDevSyncRoutes } from "./devSync/routes";
import { registerAuthRoutes } from "./authRoutes";
import { registerPasswordResetRoutes } from "./passwordReset";
import { registerAdminRoutes } from "./admin";
import { registerGdprRoutes } from "./gdpr";
import { registerGeoRoutes } from "./geo";
import { registerHealthRoutes } from "./health";
import { registerCheckoutUiRoutes } from "./checkoutUi";
import { registerCheckoutTrackingRoutes } from "./checkoutTracking";
import { registerSecretsAdminRoutes } from "./secretsAdmin";
import { registerIntegrationSettingsRoutes } from "./integrationSettings";
import { registerRenderRoutes } from "./renders";
import { registerRenderJobRoutes } from "./renderJobs";
import { registerReleaseNotesRoute } from "./releaseNotes";
import { registerRuntimeRoutes } from "./readiness";
import { registerAnalyticsRoutes } from "./analytics";
import { registerChannelRoutes } from "./channels";
import { registerAdSpendRoutes } from "./adSpend";
import { registerLibraryRoutes } from "./library";
import { registerProjectDebugExportRoutes } from "./projectDebugExport";
import { registerProjectAssetRoutes } from "./projectAssets";
import {
  registerStripeAdminRoutes,
  registerStripeUserRoutes,
  registerStripeWebhookRoute,
} from "./stripe";
import { registerEmailWebhookRoute } from "./email/webhook";
import { registerContactAdminRoutes, registerContactRoutes } from "./contact/routes";
import { registerConsumerRightsPublicRoutes, registerConsumerRightsUserRoutes } from "./consumerRights";
import { registerBlogRoutes } from "./blog";
import { registerLegalTextRoutes } from "./legalTexts";
import { registerBlogStatsAdminRoutes, registerBlogTrackingRoute } from "./blogStats";
import { registerLandingPageRoutes } from "./landingPages";
import { registerLinkRedirectRoute, registerTrackedLinkAdminRoutes } from "./trackedLinks";
import { registerSessionRoutes } from "./deviceStats";
import { registerReferralPublicRoutes, registerReferralUserRoutes } from "./referrals/routes";
import { registerCampaignUserRoutes } from "./campaigns/routes";
import {
  registerCouponAdminRoutes,
  registerCouponUserRoutes,
  registerQrRedirectRoute,
} from "./coupons/routes";
import { registerSurveyRoutes } from "./surveys/routes";
import { registerWritingRulesRoutes } from "./writingRules";
import { registerAffiliateRoutes } from "./affiliates";
import { registerAffiliateWebhookRoute } from "./affiliates/webhook";
import { registerAffiliateAdminRoutes } from "./affiliates/admin";
import { registerAffiliateApplicationRoutes } from "./affiliates/applications";
import { registerStoryRevisionRoutes } from "./storyRevisionJobs";
import {
  registerStoryTranslationAdminRoutes,
  registerStoryTranslationPublicRoutes,
} from "./storyTranslations";
import { registerLikenessRoutes } from "./likeness";
import { registerBlobRoutes } from "./blobRoutes";
import {
  registerAdminLogRoutes,
  registerClientLogRoute,
  requestLogMiddleware,
} from "./logs";

export function createApp(): Express {
  const app = express();
  app.disable("x-powered-by");
  // Cloud Functions sits behind Google's front end; trust X-Forwarded-For so
  // req.ip is the real client (used by the guest-grant per-IP throttle).
  app.set("trust proxy", true);

  // Identify the caller (if a valid token is present) for every request.
  app.use(attachUser);
  // Propagate requestId, sessionId, and uid into ambient log context, and capture 5xx responses.
  app.use(requestLogMiddleware);

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  // Open: lets the client learn which providers exist before any user action.
  registerProviderRoutes(app);

  // Open (but authenticated by HMAC signature, not a Firebase token): the print
  // provider's status-callback webhook. MUST be registered before the `/print`
  // + `requireVerified` guard below so the provider can reach it tokenless.
  registerPrintWebhookRoute(app);

  // The same status updates, PULLED, for local dev where the webhook above can
  // never be delivered (no public URL). No-ops outside the emulator.
  registerPrintSyncDevRoute(app);

  // Stripe's event webhook — tokenless (authenticated by signature), so it MUST
  // be registered before the `/checkout` + `requireVerified` guard below.
  registerStripeWebhookRoute(app);

  // ZeptoMail's delivery-event webhook — tokenless (verified by signature when
  // configured). Registered here so it's reachable without a Firebase token.
  registerEmailWebhookRoute(app);

  // CI/CD → "what's new" release notes. Called by the `rollout-watch` workflow
  // once a commit's frontend is live. Tokenless in the Firebase sense (CI has no
  // user), authenticated by the RELEASE_NOTES_TOKEN bearer secret, so it MUST be
  // registered before the auth guards below.
  registerReleaseNotesRoute(app);

  // Rewardful's event webhook. Rewardful does NOT sign its webhooks, so this one
  // is authenticated by a secret token in the URL and treats the payload as an
  // untrusted "something changed" ping — every object is re-fetched from their
  // REST API before it's stored (see affiliates/webhook.ts).
  registerAffiliateWebhookRoute(app);

  // Public contact form — tokenless (the marketing site has no Firebase
  // session), gated by App Check + a Firestore-backed rate limit. Registered
  // before the auth guards so visitors can reach it; `attachUser` still ran, so
  // a signed-in sender is identified without requiring a session.
  registerContactRoutes(app);

  // "Forgot password?" — tokenless for the same reason (someone who forgot
  // their password has no session); App Check + rate limits, and it never says
  // whether an account exists. See passwordReset.ts.
  registerPasswordResetRoutes(app);

  // "Cancel contracts here" (§ 312k BGB) / "Withdraw from contract" (§ 356a
  // BGB): must work WITHOUT a login, so registered before the auth guards.
  // Rate-limited; a signed-in caller is still identified by `attachUser`.
  registerConsumerRightsPublicRoutes(app);

  // Landing-page customer-story translations: a visitor's language asks for the
  // ones still missing. Tokenless like the contact form (rate-limited, accepts
  // only a locale — see storyTranslations.ts), so it precedes the auth guards.
  registerStoryTranslationPublicRoutes(app);

  // Public affiliate applications — same tokenless + abuse pattern as contact.
  // Path is `/affiliate-applications` (not `/affiliates/*`) so it stays clear of
  // the authenticated Rewardful attribution routes under `/affiliates`.
  registerAffiliateApplicationRoutes(app);

  // Public blog analytics beacon — tokenless + cookieless (no consent needed).
  // Registered before the auth guards so visitors on the marketing site can
  // reach it; it only writes anonymous aggregates (see blogStats.ts).
  registerBlogTrackingRoute(app);

  // Invitation preview + decline — tokenless by necessity: the invited person has
  // no account, and the decline link is the program's whole opt-out story.
  registerReferralPublicRoutes(app);

  // The QR scan hop, `/q/{qrId}`. Necessarily tokenless: it's reached from a
  // printed code by someone who has never visited the site, so it must be
  // registered before every auth guard below. It counts the scan, resolves the
  // current destination, and redirects — see `acquisition.ts` for why the
  // indirection exists at all. The URL encoded in the image is `{site}/q/{id}`
  // (Next.js `app/q/[id]/route.ts` proxies here); scanners never hit this
  // Functions origin directly.
  registerQrRedirectRoute(app);

  // The tracked marketing link hop, `/go/{slug}`. Tokenless for the same reason
  // as `/q/`: whoever clicks a link in a bio has no session. Counts the click and
  // forwards with `?lt={slug}` + UTM — see `trackedLinks.ts`.
  registerLinkRedirectRoute(app);

  // Coarse "which country is this visitor in", to preselect the destination in
  // the wizard and at checkout. Tokenless because it runs on marketing pages
  // and in the guest wizard; it reads only already-exposed signals and stores
  // nothing (see geo.ts).
  registerGeoRoutes(app);

  // Client diagnostic log ingestion (batched warnings, errors, and UI crashes).
  // Registered before auth guards so pre-auth / checkout crashes still land;
  // `attachUser` already ran, so signed-in sessions are stamped with `req.uid`.
  registerClientLogRoute(app);

  // Protected surfaces — registered before their route handlers so the guard
  // runs first. Fulfillment + payments require a verified, non-anonymous
  // account; `/ai` only requires *some* authenticated identity (guests and
  // unverified users generate with their granted Sparks — the Sparks balance,
  // a zero negative buffer, and the per-IP grant throttle bound their spend).
  // `/admin` additionally requires admin status (Firestore `admins/{uid}`) and,
  // per route, the specific permission that route's tab maps to — see
  // `permissions.ts` for the role/grant model and the full route table.
  app.use("/print", requireVerified);
  app.use("/ai", requireAuth);
  app.use("/likeness", requireAuth);
  // Display copies of stored pictures: guests draw books too, and the pictures
  // asked about are always in the caller's own space.
  app.use("/blobs", requireAuth);
  app.use("/checkout", requireVerified);
  app.use("/account", requireVerified);
  // Guest-draft import: any signed-in (even not-yet-verified) full account may
  // pull its own guest drafts across — ownership of the guest side is proven by
  // the guest ID token inside the request (see migration.ts).
  app.use("/migrate", requireAuth);
  // Post-signup welcome + email verification: signed-in but NOT-yet-verified
  // accounts must reach these (verifying is the point), so `requireAuth` only.
  app.use("/auth", requireAuth);
  // Referrals: any signed-in identity, guests included. Accepting an invitation
  // has to work at the guest stage (that's when the link is followed) and the
  // invite screen explains what's still missing rather than 403-ing, so the
  // stricter checks live in the handlers.
  app.use("/referrals", requireAuth);
  // Affiliate attribution: same reasoning as referrals — the affiliate link is
  // followed long before there's a real account, so a guest identity must be
  // able to record the referral it arrived with.
  app.use("/affiliates", requireAuth);
  // Session/device beacon: any signed-in identity, guests very much included —
  // guests are the top of the funnel, so excluding them would leave the device
  // mix describing only the people who already converted.
  app.use("/session", requireAuth);
  app.use("/admin", requireVerified, requireAdmin, permissionGate());

  // Ahead of every /admin/orders route (incl. print-prep's): a write drops the cached order scan.
  registerOrderRecordsInvalidation(app);
  registerLuluRoutes(app);
  registerPrintSyncAdminRoutes(app);
  registerPrintPrepAdminRoutes(app);
  registerPrintOrderAdminRoutes(app);
  registerAiRoutes(app);
  registerGenerationQuoteRoutes(app);
  registerLikenessRoutes(app);
  registerBlobRoutes(app);
  registerStoryRevisionRoutes(app);
  registerMigrationRoutes(app);
  registerAuthRoutes(app);
  registerAdminRoutes(app);
  registerStoryTranslationAdminRoutes(app);
  registerPermissionsRoutes(app);
  registerContactAdminRoutes(app);
  registerBlogRoutes(app);
  registerLegalTextRoutes(app);
  registerBlogStatsAdminRoutes(app);
  registerLandingPageRoutes(app);
  registerTrackedLinkAdminRoutes(app);
  registerAdSpendRoutes(app);
  registerSessionRoutes(app);
  registerGdprRoutes(app);
  registerHealthRoutes(app);
  registerCheckoutUiRoutes(app);
  registerCheckoutTrackingRoutes(app);
  registerSecretsAdminRoutes(app);
  registerIntegrationSettingsRoutes(app);
  registerRenderRoutes(app);
  // Server-side rendering: `/account/...` for the owner who asked for it, and
  // `/internal/render/...` for headless Chrome, which has no session and is
  // authenticated by the job's single-use token instead.
  registerRenderJobRoutes(app);
  registerRuntimeRoutes(app);
  registerAnalyticsRoutes(app);
  registerChannelRoutes(app);
  registerLibraryRoutes(app);
  registerProjectDebugExportRoutes(app);
  registerProjectAssetRoutes(app);
  registerGuideAnalysisRoutes(app);
  registerAdminLogRoutes(app);
  registerStripeUserRoutes(app);
  registerConsumerRightsUserRoutes(app);
  registerStripeAdminRoutes(app);
  registerInvoiceAdminRoutes(app);
  registerReferralUserRoutes(app);
  registerCampaignUserRoutes(app);
  registerCouponUserRoutes(app);
  registerCouponAdminRoutes(app);
  registerSurveyRoutes(app);
  registerWritingRulesRoutes(app);
  registerAffiliateRoutes(app);
  registerAffiliateAdminRoutes(app);
  // Develop only: pull settings and content from production into the local
  // emulator. Not registered outside the Functions emulator (see devSync/).
  registerDevSyncRoutes(app);

  return app;
}
