/**
 * Childbooks backend — a single 2nd-gen HTTPS function (`api`) that holds all
 * secrets and exposes the AI proxy + Lulu fulfillment endpoints.
 *
 * Why one function: it keeps the surface small and lets the browser hit one
 * base URL (NEXT_PUBLIC_BACKEND_URL). Long-running generation orchestration
 * (the Phase 2 job queue) will live in ADDITIONAL functions in this codebase.
 */
import { onRequest } from "firebase-functions/v2/https";
import { setGlobalOptions } from "firebase-functions/v2";
import { createApp } from "./app";
import { ensureAdmin } from "./storage";
import { ALL_SECRETS } from "./secrets";

// Initialize the Admin SDK at module load (cold start), BEFORE any function
// runs. Firestore triggers (onGenerationJob) need an initialized default app to
// build their event snapshot — which the framework does before our handler body
// can call ensureAdmin() — so a purely-lazy init throws "default app does not
// exist" on the trigger path (while the HTTP path is fine because attachUser
// inits first). This top-level call guarantees the app exists for both.
ensureAdmin();

setGlobalOptions({ region: "us-central1", maxInstances: 40 });

// Generation fan-out: the Firestore-triggered enqueuer that expands a job
// (users/{uid}/jobs/{jobId}) into a Cloud Tasks graph, the per-task worker that
// renders one unit, and the scheduled reaper that re-drives stalled jobs.
// `runTextTask` is a SEPARATE queue on purpose: screenplay drafting must not
// wait behind a batch of multi-minute image renders on the fan-out queue.
export { onGenerationJob, runFanTask, runQuickTask, runTextTask, reapStuckJobs } from "./jobs";

// Saved custom art styles: the neutral sample portrait drawn for a style once a
// book uses it (its own queue, never billed), and the daily removal of candidate
// styles no book ever drew with.
export { runStyleReference } from "./styleReference";
// Live model checks before a model change is published: one task per provider call.
export { runModelCheckText, runModelCheckImage } from "./modelCheckRuns";
export { cleanupStyleCandidates } from "./styleJobs";

// Scheduled cleanup of stale anonymous (guest) accounts + their data.
export { cleanupAnonymousUsers } from "./cleanup";
// One-use character photos: hard-delete abandoned sources after 24 hours.
export { cleanupExpiredLikenessPhotos } from "./likeness";
// Daily replay of the reviewed guide-extraction corpus.
export { evaluateGuideExtractionDaily } from "./guideEvaluation";

// Scheduled retry of paid orders whose print placement failed.
export { retryFulfillments } from "./fulfillmentRetry";

// Scheduled reconciliation of print-order status against the provider — the
// safety net for status webhooks that were missed or deactivated.
export { syncPrintOrders } from "./printSyncJob";

// Notices what no event announces: an order waiting too long for a person, a
// scheduled job that stopped, a dead printer webhook, a payment we never heard of.
export { orderWatchdog } from "./printOrderWatchdog";

// Weekly re-ask of which countries the print provider actually ships to, so an
// open market that quietly lost coverage shows up in the admin rather than at a
// customer's checkout.
export { sweepMarketCoverage, onboardOpenMarkets } from "./marketSweepJob";

// Scheduled eviction of cached book renders nobody has come back to.
export { cleanupStaleRenders } from "./renders";
export { cleanupPrintAssetsJob } from "./printAssetRetention";

// Server-side book rendering: the Cloud Tasks worker that drives headless
// Chrome over a book's pages. Its own function because it needs a browser's
// worth of memory and minutes of runtime, neither of which `api` should carry.
export { runRenderJob } from "./renderJobs";
export { runStoryRevisionJob } from "./storyRevisionJobs";

// Customer-story translations for the landing page: the Cloud Tasks worker that
// translates one story into one language, and the 6-hourly sweep behind it.
export { runStoryTranslation, sweepStoryTranslations } from "./storyTranslations";

// Print-resolution files for paid orders: upscale the pictures, re-render, verify,
// then place — or place with the standard files at the deadline. Never makes the
// customer wait.
export { runPrintPrepStep, runUpscaleImage, sweepPrintPrep } from "./printPrep";

// Daily import of Firebase/GCP spend into the finance stream (BigQuery billing
// export when configured, else a prorated monthly budget).
export { importInfraCostsDaily } from "./infraCosts";

// Auth blocking functions that log signup/login events for the admin dashboard.
export { onBeforeCreate, onBeforeSignIn } from "./analyticsEvents";

// Once-a-day Slack digest of headline KPIs (signups, logins, revenue, orders,
// funnel leakage, open alerts) for the day that just ended.
export { sendDailySummary } from "./dailySummary";

// Hourly referral-invitation sweep: the one reminder an untouched invitation
// gets, and the expiry flip for invitations that timed out.
export { sweepReferralInvitations } from "./referrals/job";

/**
 * Nightly Rewardful reconcile — keeps the affiliate mirror and the commission
 * costs in the ledger true even when a webhook was missed (they're unsigned and
 * only retried for three days).
 */
export { syncAffiliates } from "./affiliates/job";

// Daily campaign sweep: the time-based triggers ("7 days after signup"), which
// have no event to hang off, and the expiry of promotional Sparks — without
// which a campaign's `expiresInDays` is a liability that never actually lapses.
export { sweepCampaigns } from "./campaigns/job";

export const api = onRequest(
  {
    // Image generation can take a while; allow generous time + memory.
    // `cpu: 1` + `concurrency: 40` lets one warm instance serve parallel
    // requests (e.g. admin analytics fan-out) and share in-memory scan caches
    // instead of cold-starting a fresh container per concurrent request.
    timeoutSeconds: 300,
    memory: "1GiB",
    cpu: 1,
    concurrency: 40,
    // Bind every secret unconditionally (same as the job/scheduled functions
    // below) rather than gating on a LIVE_ENABLED flag. Firebase's deploy
    // "discovery" step loads this file and evaluates the `secrets: [...]`
    // array BEFORE any parameter/secret values are resolved — so any
    // conditional logic here that depends on a param's `.value()` (booleans
    // included, not just secrets) silently sees only its compile-time
    // default, never the real `.env.<projectId>` value. See git history /
    // secrets.ts for the two approaches that were tried and didn't work.
    secrets: ALL_SECRETS,
    cors: true,
  },
  createApp(),
);
