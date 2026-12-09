/**
 * Fulfillment invariants — the order pipeline's rules that don't throw when they
 * are broken, they just quietly cost money.
 *
 * What would hurt a customer or the bill:
 *
 * - A rejected print job is never mistaken for a placed one, and its replacement
 *   can never be answered with the job that already died.
 * - A paid order is never silently parked: every state that waits on a person
 *   says so, and says why, once — while an order that is being re-placed by
 *   itself is not paged about.
 * - What a person already looked at stays quiet until something changes.
 * - The printer job can always be created (it needs a contact email) and the
 *   recovery lookup only ever returns a live job.
 *
 * Offline and deterministic: the lifecycle is pure, the provider runs against a
 * fake HTTP layer. Firestore-backed writers are covered by the emulator flows.
 */
import assert from "node:assert/strict";
import {
  ATTENTION_THRESHOLDS,
  applyPatch,
  deriveState,
  emptyPrintOrder,
  evaluateAttention,
  paymentIdFromExternalId,
  placementKeyFor,
  providerJobIsLive,
  type PrintOrderPatch,
  type PrintOrderPrintPrep,
  type PrintOrderRecord,
  type PrintPrepStatus,
} from "../books-frontend/src/core/orders/lifecycle";
import {
  createDefaultPrintPrepSettings,
  normalizePrintPrepSettings,
  printPrepSettingsSchema,
  upscaleTargetFor,
} from "../books-frontend/src/core/print/printPrep";
import {
  FULFILLMENT_STATUS,
  PREPARING_FILES_STATUS,
  PREP_STAGE_LABEL,
  fulfillmentStatusOf,
  orderStatusDetail,
} from "../books-frontend/src/ui/checkout/orderStatus";
import type { UserPaymentRecord } from "../books-frontend/src/platform/payments";
import { capabilityForFormat, normalizeProductCapability } from "../books-frontend/src/core/config/productCapability";
import { normalizeMarketCapability } from "../books-frontend/src/core/config/marketCapability";
import { createLuluProvider } from "../books-frontend/src/core/fulfillment/lulu/provider";
import { documentsForVersions, renderPasses, sharedInteriorPages } from "../functions/src/checkoutFiles";
import { mergeVersions, withActive } from "../books-frontend/src/ui/checkout/versionCart";
import { computeOrderAnalytics } from "../books-frontend/src/core/orders/analytics";
import { FulfillmentError, customerFixableDetail } from "../books-frontend/src/core/fulfillment/errors";
import type { OrderDraft } from "../books-frontend/src/core/fulfillment/types";
import { FOIL_STAMP_MAX_CHARS, foilStampReport, foilStampText } from "../books-frontend/src/core/fulfillment/lulu/foilStamp";
import { mapOrder, type LuluPrintJobResponse } from "../books-frontend/src/core/fulfillment/lulu/wire";
import { staleStatusReason } from "../books-frontend/src/core/fulfillment/statusOrder";
import { phoneProblem, taxIdProblem } from "../books-frontend/src/core/fulfillment/recipientFormat";
import { applyPatch, emptyPrintOrder } from "../books-frontend/src/core/orders/lifecycle";
import { skuForVariant, variantFromSku } from "../books-frontend/src/core/fulfillment/lulu/skuAxes";
import { coerceVariantSelection, NO_OPTION, variantKey } from "../books-frontend/src/core/config/variants";

const H = 3_600_000;
const T0 = Date.UTC(2026, 0, 10, 12, 0, 0);

/** An order built the way the writer builds it: from patches, through `applyPatch`. */
function order(patches: { at: number; patch: PrintOrderPatch }[]): PrintOrderRecord {
  let rec = emptyPrintOrder("pay_1", patches[0]?.at ?? T0);
  for (const { at, patch } of patches) rec = applyPatch(rec, patch, at);
  return rec;
}

const paid = (at = T0): { at: number; patch: PrintOrderPatch } => ({
  at,
  patch: { paymentId: "pay_1", paymentStatus: "paid", amountPaid: 30, currency: "USD", paidAt: at, env: "live" },
});

// --- Placement keys ------------------------------------------------------------

assert.equal(placementKeyFor("pay_1", 0), "pay_1", "The first job uses the payment id.");
assert.equal(placementKeyFor("pay_1", 1), "pay_1:r1", "A replacement never reuses the dead job's key.");
assert.notEqual(placementKeyFor("pay_1", 2), placementKeyFor("pay_1", 1), "Each replacement is its own key.");
for (const n of [0, 1, 2, 7]) {
  assert.equal(paymentIdFromExternalId(placementKeyFor("pay_1", n)), "pay_1", "A job maps back to its payment.");
}
assert.equal(paymentIdFromExternalId(null), null);
assert.equal(paymentIdFromExternalId(""), null);

// --- State ----------------------------------------------------------------------

assert.equal(deriveState({ luluStatus: null, currentJobId: null, fulfillmentState: null, paymentStatus: "paid", autoReplacing: false }), "paid");
assert.equal(deriveState({ luluStatus: "REJECTED", currentJobId: "j1", fulfillmentState: "retrying", paymentStatus: "paid", autoReplacing: true }), "retrying", "A rejected job with a replacement coming is retrying.");
assert.equal(deriveState({ luluStatus: "REJECTED", currentJobId: "j1", fulfillmentState: "failed", paymentStatus: "paid", autoReplacing: false }), "rejected", "A rejected job nobody re-places is rejected.");
assert.equal(deriveState({ luluStatus: "CANCELED", currentJobId: "j1", fulfillmentState: "placed", paymentStatus: "refunded", autoReplacing: false }), "refunded", "Cancelled and refunded is simply refunded.");
assert.equal(deriveState({ luluStatus: "SHIPPED", currentJobId: "j1", fulfillmentState: "placed", paymentStatus: "paid", autoReplacing: false }), "shipped");
assert.equal(deriveState({ luluStatus: "UNPAID", currentJobId: "j1", fulfillmentState: "placed", paymentStatus: "paid", autoReplacing: false }), "on_hold");
assert.ok(providerJobIsLive("IN_PRODUCTION") && !providerJobIsLive("REJECTED") && !providerJobIsLive("CANCELED"), "Only a live job can still be printed.");

// --- A healthy order never asks for a person -------------------------------------

const healthy = order([
  paid(),
  { at: T0 + 60_000, patch: { currentJobId: "j1", jobIds: ["j1"], luluStatus: "CREATED", fulfillmentState: "placed", lastSyncAt: T0 + 60_000 } },
  { at: T0 + 2 * H, patch: { luluStatus: "IN_PRODUCTION", lastWebhookAt: T0 + 2 * H } },
  { at: T0 + 5 * H, patch: { luluStatus: "SHIPPED", lastWebhookAt: T0 + 5 * H } },
]);
assert.equal(healthy.state, "shipped");
assert.equal(healthy.open, false, "A shipped order is done: the sweeps stop asking about it.");
assert.equal(healthy.needsAttention, false);
assert.ok(healthy.shippedAt && healthy.inProductionAt && healthy.placedAt, "Every milestone it passed is stamped.");

// --- Paid but never placed -------------------------------------------------------

const stalled = order([paid()]);
assert.equal(applyPatch(stalled, {}, T0 + ATTENTION_THRESHOLDS.notPlacedMs - 60_000).needsAttention, false, "Not paged inside the retry window.");
const late = applyPatch(stalled, {}, T0 + ATTENTION_THRESHOLDS.notPlacedMs + 60_000);
assert.equal(late.attention?.reason, "not_placed", "Paid and waiting too long is the headline problem.");
assert.ok(late.attention?.detail.length, "…and it says how long, not just that.");
const later = applyPatch(late, {}, T0 + ATTENTION_THRESHOLDS.notPlacedMs + 3 * H);
assert.equal(later.attention?.since, late.attention?.since, "The wait is measured from when it first went wrong, not from the last sweep.");

const failing = order([paid(), { at: T0 + H, patch: { fulfillmentState: "failed", attempts: 5, lastError: "boom" } }]);
assert.equal(failing.attention?.reason, "placement_failed", "Exhausted retries need a person.");
assert.ok(failing.attention?.detail.includes("boom"), "The error travels with the alert.");

// --- A rejection that is being re-placed is not an emergency -----------------------

const rejectedAt = T0 + 3 * 24 * H;
const replaced = order([
  paid(),
  { at: T0 + 60_000, patch: { currentJobId: "j1", jobIds: ["j1"], luluStatus: "CREATED", fulfillmentState: "placed" } },
  { at: rejectedAt, patch: { luluStatus: "REJECTED", autoReplacing: true, fulfillmentState: "retrying", lastError: "bad file" } },
]);
assert.equal(replaced.state, "retrying");
assert.equal(applyPatch(replaced, {}, rejectedAt + 20 * 60_000).needsAttention, false, "A job rejected three days after payment is a fresh problem, not one three days old.");
assert.equal(applyPatch(replaced, {}, rejectedAt + ATTENTION_THRESHOLDS.notPlacedMs + 60_000).attention?.reason, "not_placed", "…but it does escalate if the replacement never lands.");

const gaveUp = applyPatch(replaced, { autoReplacing: false, fulfillmentState: "failed" }, rejectedAt + H);
assert.equal(gaveUp.attention?.reason, "rejected", "Once nothing more will be tried, a person is told.");

// --- Acknowledging ---------------------------------------------------------------

const acked = applyPatch(
  late,
  { ack: { reason: "not_placed", at: T0 + 4 * H, by: "admin", note: "customer contacted" } },
  T0 + 4 * H,
);
assert.equal(acked.needsAttention, false, "Looked at, handled: it stops asking.");
assert.equal(applyPatch(acked, {}, T0 + 30 * H).needsAttention, false, "…and stays quiet over time.");
const moved = applyPatch(acked, { currentJobId: "j2", luluStatus: "CREATED", fulfillmentState: "placed" }, T0 + 5 * H);
assert.equal(moved.ack, null, "A new state invalidates 'someone already handled this'.");

// --- Resolving by hand -------------------------------------------------------------

const resolution = { kind: "fixed_elsewhere" as const, reason: "rejected" as const, at: rejectedAt + 2 * H, by: "admin", note: "re-placed at the printer" };
const resolvedByHand = applyPatch(gaveUp, { resolution }, rejectedAt + 2 * H);
assert.equal(resolvedByHand.needsAttention, false, "Resolved by hand: the rejected order stops asking.");
assert.equal(resolvedByHand.state, "rejected", "…without pretending the printer said anything new.");
assert.equal(applyPatch(resolvedByHand, { fulfillmentState: "placed" }, rejectedAt + 40 * 24 * H).needsAttention, false, "…and stays quiet through our own changes and time.");
const news = applyPatch(resolvedByHand, { luluStatus: "CANCELED" }, rejectedAt + 3 * H);
assert.equal(news.resolution, null, "News from the printer reopens a manual resolution.");
assert.equal(news.attention?.reason, "cancelled_unrefunded", "…so a new problem is seen again.");
const reopened = applyPatch(resolvedByHand, { resolution: null }, rejectedAt + 3 * H);
assert.equal(reopened.attention?.reason, "rejected", "Reopening brings the problem back.");

// --- Money out, job still running --------------------------------------------------

const refundedLive = order([
  paid(),
  { at: T0 + 60_000, patch: { currentJobId: "j1", jobIds: ["j1"], luluStatus: "IN_PRODUCTION", fulfillmentState: "placed", lastSyncAt: T0 + 60_000 } },
  { at: T0 + H, patch: { paymentStatus: "refunded", refundedAmount: 30 } },
]);
assert.equal(refundedLive.attention?.reason, "refunded_active", "Refunded while the printer is still making it: we pay for a book nobody gets.");

// --- Printer silence ---------------------------------------------------------------

const quiet = order([
  paid(),
  { at: T0 + 60_000, patch: { currentJobId: "j1", jobIds: ["j1"], luluStatus: "IN_PRODUCTION", fulfillmentState: "placed", lastSyncAt: T0 + 60_000 } },
]);
assert.equal(applyPatch(quiet, {}, T0 + 3 * H).needsAttention, false);
assert.equal(applyPatch(quiet, {}, T0 + ATTENTION_THRESHOLDS.syncStaleMs + 2 * H).attention?.reason, "sync_stale", "An open order nobody has heard about for hours is flagged.");

// --- Print-resolution files: waiting is bounded, never silent -----------------------

const deadline = T0 + 3 * H;
const prep = (status: PrintPrepStatus, finishedAt: number | null = null): PrintOrderPrintPrep => ({
  status,
  startedAt: T0,
  deadlineAt: deadline,
  finishedAt,
  reason: null,
  images: { total: 4, done: 1, failed: 0 },
  tiers: {},
  costUsd: 0,
});
const preparing = order([paid(), { at: T0 + 60_000, patch: { printPrep: prep("upscaling") } }]);
assert.equal(preparing.state, "preparing_files", "A paid order waiting for its print files says so.");
assert.equal(
  applyPatch(preparing, {}, deadline - 60_000).needsAttention,
  false,
  "Inside its own deadline it is not 'not placed', even past the usual two hours.",
);
const filesStuck = applyPatch(preparing, {}, deadline + ATTENTION_THRESHOLDS.filesNotReadyGraceMs + 60_000);
assert.equal(filesStuck.attention?.reason, "files_not_ready", "Past the deadline, the fallback didn't run: a person places it.");
const fellBack = applyPatch(preparing, { printPrep: prep("fallback", T0 + H) }, T0 + H);
assert.equal(fellBack.state, "paid", "A settled preparation hands the order back to placement.");

// Paid before its files existed: rendering them is part of preparing, and a
// failure has no standard files to fall back to — placement then flags it.
const rendering = order([paid(), { at: T0 + 60_000, patch: { printPrep: prep("pages") } }]);
assert.equal(rendering.state, "preparing_files", "Rendering an order's files after payment is preparing them.");
assert.equal(applyPatch(rendering, {}, deadline - 60_000).needsAttention, false, "…and inside its deadline nobody is paged.");
const noFiles = order([
  paid(),
  { at: T0 + 60_000, patch: { printPrep: prep("pages") } },
  { at: T0 + H, patch: { printPrep: prep("failed", T0 + H) } },
  { at: T0 + H, patch: { fulfillmentState: "failed", attempts: 1, lastError: "The print files for this order couldn't be made" } },
]);
assert.equal(noFiles.state === "preparing_files", false, "A failed render is settled, not still preparing.");
assert.equal(noFiles.attention?.reason, "placement_failed", "No files to print is a person's job, at once.");

const settings = { minUpscaleRatio: 1.15, maxUpscaleRatio: 6, maxOutputMegapixels: 24 };
assert.equal(upscaleTargetFor({ scale: 1.1, naturalWidth: 1536, naturalHeight: 1024 }, settings), null, "Nearly sharp enough is left alone.");
const t2 = upscaleTargetFor({ scale: 1.9, naturalWidth: 1536, naturalHeight: 1024 }, settings)!;
assert.equal(t2.modelScale, 2);
assert.equal(t2.width, Math.round(1536 * 1.9), "The target is exactly what the page needs.");
const big = upscaleTargetFor({ scale: 5, naturalWidth: 2048, naturalHeight: 2048 }, settings)!;
assert.ok(big.width * big.height <= 24_000_000 + 2 * big.width, "The megapixel budget caps a huge spread.");
assert.equal(big.modelScale, 4);
assert.equal(upscaleTargetFor({ scale: 9, naturalWidth: 100, naturalHeight: 100 }, settings)!.ratio, 6, "Enlargement is capped.");

assert.equal(normalizePrintPrepSettings({}).upscaler.maxConcurrent, 2, "Settings saved before the slot limit get the documented deploy's capacity.");
assert.equal(normalizePrintPrepSettings({ upscaler: { maxConcurrent: 0 } }).upscaler.maxConcurrent, 1, "At least one picture at a time.");
assert.ok(printPrepSettingsSchema.safeParse({ ...createDefaultPrintPrepSettings(), upscaler: { url: "", auth: "iam", timeoutSeconds: 120, costPerSecondUsd: 0 } }).success, "An admin screen from before the slot limit can still save.");

// --- What the customer reads while the files are prepared ---------------------------

const customerPayment = (fulfillmentState: UserPaymentRecord["fulfillmentState"], printPrepState: UserPaymentRecord["printPrepState"]) =>
  ({ fulfillmentState, printPrepState, fulfillmentIssue: null, status: "paid" }) as UserPaymentRecord;
assert.equal(fulfillmentStatusOf(customerPayment("pending", "preparing")), PREPARING_FILES_STATUS, "Preparing files is its own step.");
assert.equal(fulfillmentStatusOf(customerPayment("pending", "done")), FULFILLMENT_STATUS.pending, "Prepared files are then sent to print.");
assert.equal(fulfillmentStatusOf(customerPayment("placed", "preparing")), FULFILLMENT_STATUS.placed, "A placed order never reads as still preparing.");
assert.equal(orderStatusDetail(customerPayment("pending", "preparing"), null), PREPARING_FILES_STATUS.detail);
for (const s of [PREPARING_FILES_STATUS, ...Object.values(FULFILLMENT_STATUS)]) {
  assert.ok(!/lulu/i.test(`${s.label} ${s.detail}`), "Customer wording never names the print provider.");
}
for (const label of Object.values(PREP_STAGE_LABEL)) {
  assert.ok(label && !/lulu|upscal|render/i.test(label), "Preparation stages are named in the customer's words.");
}

// --- The provider: recovery never returns a dead job; creation needs an email --------

const SKU = "0600X0900BWSTDPB060UW444MXX";
const calls: string[] = [];

function job(id: number, externalId: string, status: string): Record<string, unknown> {
  return { id, external_id: externalId, status: { name: status }, line_items: [] };
}

function fakeProvider(results: Record<string, unknown>[]) {
  return createLuluProvider({
    httpFetch: async (url, init) => {
      const u = String(url);
      calls.push(`${(init as { method?: string } | undefined)?.method ?? "GET"} ${u}`);
      const ok = (body: unknown) =>
        ({ ok: true, status: 200, headers: new Headers(), json: async () => body, text: async () => JSON.stringify(body) }) as unknown as Response;
      if (u.includes("/token")) return ok({ access_token: "t", expires_in: 3600 });
      if (u.includes("/print-jobs/?search=")) return ok({ results });
      throw new Error(`unexpected request ${u}`);
    },
    assetHost: { id: "fake", upload: async () => ({ url: "https://files.example/x.pdf" }) },
    clientKey: () => "key",
    clientSecret: () => "secret",
    env: "sandbox",
  });
}

{
  const provider = fakeProvider([job(1, "pay_1", "REJECTED"), job(2, "pay_1", "CANCELED")]);
  const found = await provider.findOrderByIdempotencyKey!("pay_1");
  assert.equal(found, null, "A job the printer rejected or that was cancelled is not 'already placed'.");
}
{
  const provider = fakeProvider([job(1, "pay_1", "REJECTED"), job(3, "pay_1", "IN_PRODUCTION"), job(4, "pay_10", "CREATED")]);
  const found = await provider.findOrderByIdempotencyKey!("pay_1");
  assert.equal(found?.id, "3", "The live job is the one that is returned — not the dead one, not a neighbour with a similar id.");
}
{
  const provider = fakeProvider([job(9, "pay_1:r1", "CREATED")]);
  assert.equal(await provider.findOrderByIdempotencyKey!("pay_1"), null, "A replacement's key is not the original's.");
  assert.equal((await provider.findOrderByIdempotencyKey!("pay_1:r1"))?.id, "9");
}
{
  const provider = fakeProvider([]);
  const draft: OrderDraft = {
    productSku: SKU,
    copies: 1,
    recipient: {
      name: "Ada",
      phoneNumber: "+1555000111",
      address: { line1: "1 Main St", townOrCity: "Springfield", postalOrZipCode: "12345", countryCode: "US", stateOrCounty: "IL" },
    },
    shippingMethod: "Budget",
    assets: [],
    sourceFileUrls: { interior: "https://files.example/i.pdf", cover: "https://files.example/c.pdf" },
    destinationCountry: "US",
    currency: "USD",
    merchantReference: "book_1",
    idempotencyKey: "pay_1",
  };
  const before = calls.length;
  await assert.rejects(
    () => provider.createOrder(draft),
    (err: unknown) => err instanceof FulfillmentError && err.kind === "validation" && /email/i.test(err.message),
    "A job without a contact email is refused with a clear reason before anything is sent.",
  );
  assert.ok(
    !calls.slice(before).some((c) => c.startsWith("POST") && c.includes("/print-jobs/")),
    "…and nothing was posted to the printer.",
  );
}

// The status endpoint answers a cancel with the bare status, not the job.
{
  const provider = createLuluProvider({
    httpFetch: async (url, init) => {
      const u = String(url);
      const method = (init as { method?: string } | undefined)?.method ?? "GET";
      const ok = (body: unknown) =>
        ({ ok: true, status: 200, headers: new Headers(), json: async () => body, text: async () => JSON.stringify(body) }) as unknown as Response;
      if (u.includes("/token")) return ok({ access_token: "t", expires_in: 3600 });
      if (u.endsWith("/print-jobs/5/status/") && method === "PUT") return ok({ name: "CANCELED", messages: {} });
      if (u.endsWith("/print-jobs/5/") && method === "GET") return ok(job(5, "pay_5", "CANCELED"));
      throw new Error(`unexpected request ${method} ${u}`);
    },
    assetHost: { id: "fake", upload: async () => ({ url: "https://files.example/x.pdf" }) },
    clientKey: () => "key",
    clientSecret: () => "secret",
    env: "sandbox",
  });
  const cancelled = await provider.cancelOrder("5");
  assert.equal(cancelled.id, "5", "A cancel reports the job it cancelled, so the order record can find it.");
  assert.equal(cancelled.stage, "cancelled", "…in its cancelled stage, not as a provider error.");
}

// ---- Linen wrap: spine foil text --------------------------------------------
{
  assert.deepEqual(foilStampText({ title: "The Moon_Rabbit", author: "Mia" }), { title: "The Moon Rabbit", author: "Mia" }, "An underscore Lulu can't strike becomes a space.");
  assert.deepEqual(foilStampText({ title: "Léa’s Garden 🌻", author: "" }), { title: "Léa's Garden" }, "Accented Latin stays; an emoji and a curly quote don't reach the die.");
  const long = foilStampText({ title: "The Very Long Adventure of the Little Lighthouse Keeper", author: "Grandma" })!;
  assert.ok(long.title.length <= FOIL_STAMP_MAX_CHARS && !long.author, "A title too long for the spine is cut at a word, and the author gives way first.");
  const both = foilStampText({ title: "A".repeat(30), author: "B".repeat(12) })!;
  assert.equal(both.title.length + (both.author?.length ?? 0), FOIL_STAMP_MAX_CHARS, "Title and author share the 42 characters exactly.");
  assert.equal(foilStampText({ title: "  ", author: "" }), null, "Nothing stampable means no stamp at all.");

  const LINEN_SKU = "0850X1100FCPRELW080CW444GNG";
  const bodies: Record<string, unknown>[] = [];
  const provider = createLuluProvider({
    httpFetch: async (url, init) => {
      const u = String(url);
      const ok = (body: unknown) =>
        ({ ok: true, status: 200, headers: new Headers(), json: async () => body, text: async () => JSON.stringify(body) }) as unknown as Response;
      if (u.includes("/token")) return ok({ access_token: "t", expires_in: 3600 });
      if (u.includes("/print-jobs/?search=")) return ok({ results: [] });
      if (u.endsWith("/print-jobs/") && (init as { method?: string } | undefined)?.method === "POST") {
        bodies.push(JSON.parse(String((init as { body?: string }).body)));
        return ok(job(7, "pay_7", "CREATED"));
      }
      throw new Error(`unexpected request ${u}`);
    },
    assetHost: { id: "fake", upload: async () => ({ url: "https://files.example/x.pdf" }) },
    clientKey: () => "key",
    clientSecret: () => "secret",
    env: "sandbox",
  });
  const draft = (productSku: string): OrderDraft => ({
    productSku,
    copies: 1,
    recipient: {
      name: "Ada",
      email: "ada@example.com",
      phoneNumber: "+1555000111",
      address: { line1: "1 Main St", townOrCity: "Springfield", postalOrZipCode: "12345", countryCode: "US", stateOrCounty: "IL" },
    },
    shippingMethod: "Budget",
    assets: [],
    sourceFileUrls: { interior: "https://files.example/i.pdf", cover: "https://files.example/c.pdf" },
    destinationCountry: "US",
    currency: "USD",
    merchantReference: "book_7",
    idempotencyKey: "pay_7",
    foilStamp: { title: "Moon_Rabbit", author: "Mia" },
  });
  await provider.createOrder(draft(LINEN_SKU));
  await provider.createOrder(draft(SKU));
  const normalization = (i: number) =>
    ((bodies[i]?.line_items as Record<string, unknown>[])[0]?.printable_normalization ?? {}) as Record<string, unknown>;
  assert.equal(normalization(0).foil_stamp_title_text, "Moon Rabbit", "A linen book's job carries its spine title, re-fit to Lulu's rules.");
  assert.equal(normalization(0).foil_stamp_author_text, "Mia");
  assert.ok(!("foil_stamp_title_text" in normalization(1)), "A book without foil sends no foil fields.");
}

// ---- Variants written before linen and foil existed --------------------------
{
  const legacy = { print: "premium-colour", paper: "80-coated-white", finish: "gloss" };
  const coerced = coerceVariantSelection(legacy);
  assert.equal(coerced?.linen, NO_OPTION, "A stored three-axis variant is read as unclothed, not refused.");
  assert.equal(variantKey(coerced!), "premium-colour/80-coated-white/gloss", "…and keeps the key it was stored under.");
  assert.equal(coerceVariantSelection({ ...legacy, linen: "purple" }), null, "An unknown cloth is refused, not guessed.");
  const linen = coerceVariantSelection({ ...legacy, linen: "navy", foil: "gold" })!;
  assert.equal(skuForVariant("0850X1100FCPRELW080CW444GNG", { ...linen, linen: "forest", foil: "white" }), "0850X1100FCPRELW080CW444GFW", "Cloth and foil compose into the last two SKU letters.");
  assert.equal(variantFromSku("0850X1100FCPRELW080CW444MTB")?.linen, "tan", "…and read back out of them.");
}

// ---- Which coverage governs a format -----------------------------------------
{
  const cell = (country: string, status: "available" | "refused") => ({
    country,
    status,
    levels: status === "available" ? [{ level: "MAIL", method: "StandardPlus", traceable: false, postboxOk: true, businessOnly: false }] : [],
    probedAt: 1,
  });
  const countryLevel = normalizeMarketCapability({
    version: 1,
    probe: { sku: "S", pageCount: 32, copies: 1, currency: "USD", env: "sandbox" },
    countries: [cell("DE", "available"), cell("AU", "available")],
    sweptAt: 1,
  });
  const perFormat = normalizeProductCapability({
    version: 1,
    probe: { copies: 1, currency: "USD", env: "sandbox" },
    products: [{ sku: "HARD", pageCount: 24, countries: [cell("AU", "refused")] }],
    sweptAt: 1,
  });
  assert.equal(
    capabilityForFormat(countryLevel, perFormat, "sandbox", "hard").get("AU")?.status,
    "refused",
    "A format's own measurement beats the country-level answer (case-insensitive SKU).",
  );
  assert.equal(
    capabilityForFormat(countryLevel, perFormat, "sandbox", "SOFT").get("AU")?.status,
    "available",
    "A format nobody measured falls back to the country-level answer instead of vanishing.",
  );
  assert.equal(
    capabilityForFormat(countryLevel, perFormat, "live", "HARD").size,
    0,
    "Evidence recorded against the other environment governs nothing.",
  );
}

// ---- Printer status: reasons, ordering, stale updates ----------------------------
{
  const rejected = mapOrder({
    id: 7,
    status: { name: "REJECTED", messages: { error: "Interior file has 3 pages, expected 32." }, changed: "2026-10-20T10:00:00Z" },
    line_items: [{ status: { name: "REJECTED", messages: { error: "Cover too small." } } }],
  } as unknown as LuluPrintJobResponse);
  assert.equal(rejected.stage, "error");
  assert.ok(
    rejected.issues.some((i) => i.includes("Interior file has 3 pages")) && rejected.issues.some((i) => i.includes("Cover too small")),
    "A rejection's reason is read from status.messages and the line items — Lulu sends no singular message.",
  );
  assert.equal(rejected.statusChangedAt, Date.parse("2026-10-20T10:00:00Z"), "The printer's own change time is kept for ordering.");

  assert.ok(staleStatusReason({ stage: "complete" }, { stage: "inProgress" }), "Shipped is final: a late IN_PRODUCTION can't drag it back.");
  assert.ok(staleStatusReason({ stage: "cancelled" }, { stage: "error" }), "Canceled is final too — no replacement after it.");
  assert.equal(staleStatusReason({ stage: "complete" }, { stage: "complete" }), null, "A repeat of the final status still applies (tracking may arrive with it).");
  assert.ok(staleStatusReason({ stage: "inProgress", changedAt: 200 }, { stage: "onHold", changedAt: 100 }), "An update older than the one on record is ignored.");
  assert.equal(staleStatusReason({ stage: "inProgress", changedAt: 100 }, { stage: "complete" }), null, "No timestamp on the update: apply it.");
}

// ---- Permanent refusals and what the customer can fix ----------------------------
{
  const refusal = (details: string) => new FulfillmentError("Lulu request failed with status 400.", { kind: "validation", status: 400, details });
  assert.equal(customerFixableDetail(refusal('{"shipping_address":{"phone_number":["Invalid phone number."]}}')), "phone", "A phone refusal names the phone, not the address it sits under.");
  assert.equal(customerFixableDetail(refusal('{"shipping_address":{"recipient_tax_id":["Invalid CPF"]}}')), "taxId");
  assert.equal(customerFixableDetail(refusal('{"contact_email":["Enter a valid email address."]}')), "email");
  assert.equal(customerFixableDetail(refusal('{"shipping_address":{"postcode":["Invalid."]}}')), "address");
  assert.equal(customerFixableDetail(refusal('{"line_items":[{"pod_package_id":["Unknown."]}]}')), null, "Our own mistakes aren't put to the customer.");
  assert.equal(
    customerFixableDetail(new FulfillmentError("Lulu request failed with status 503.", { kind: "network", details: "phone" })),
    null,
    "Only a refusal (validation) is ever the customer's to fix.",
  );
}

// ---- Recipient formats checked before payment ------------------------------------
{
  assert.equal(phoneProblem("+1 (669) 677-0452"), null);
  assert.equal(phoneProblem("030 1234567 ext. 12"), null, "An extension is fine.");
  assert.ok(phoneProblem("12345"), "Too short to dial.");
  assert.ok(phoneProblem("call me"), "Not a number.");
  assert.equal(taxIdProblem("BR", "529.982.247-25"), null, "A valid CPF, punctuated.");
  assert.ok(taxIdProblem("BR", "529.982.247-26"), "A CPF with a wrong check digit.");
  assert.ok(taxIdProblem("BR", "111.111.111-11"), "A repeated-digit CPF passes the checksum but isn't real.");
  assert.equal(taxIdProblem("BR", "11.222.333/0001-81"), null, "A valid numeric CNPJ.");
  assert.equal(taxIdProblem("BR", "12.ABC.345/01DE-35"), null, "A valid alphanumeric CNPJ (issued since July 2026).");
  assert.equal(taxIdProblem("CL", "12.345.678-5"), null, "A valid RUT.");
  assert.equal(taxIdProblem("CL", "12345678-K"), "That RUT's check digit doesn't match — please check it.");
  assert.equal(taxIdProblem("MX", "GODE561231GR8"), null, "A person's RFC.");
  assert.equal(taxIdProblem("MX", "ABC680524P76"), null, "A company's RFC.");
  assert.ok(taxIdProblem("MX", "12345"), "Not an RFC.");
  assert.equal(taxIdProblem("US", "anything"), null, "Unchecked where nobody asks for one.");
}

// ---- Editable spine text: what the customer is told ------------------------------
{
  const edited = foilStampReport({ title: "Léa’s Garden 🌻", author: "Grandma" });
  assert.ok(edited.removedCharacters && !edited.titleShortened && !edited.authorDropped, "An emoji is reported as removed, the rest stamps whole.");
  const crowded = foilStampReport({ title: "The Very Long Adventure of the Little Lighthouse Keeper", author: "Grandma" });
  assert.ok(crowded.titleShortened && crowded.authorDropped, "A crowded spine reports both the cut title and the dropped author.");
  assert.equal(foilStampReport({ title: "", author: "" }).stamp, null);
}

// ---- A canceled order nobody refunded needs a person -----------------------------
{
  const base = { ...emptyPrintOrder("k", 0), currentJobId: "1", luluStatus: "CANCELED" };
  assert.equal(applyPatch(base, { paymentStatus: "paid" }, 1).attention?.reason, "cancelled_unrefunded", "Canceled + still paid pages someone.");
  assert.equal(applyPatch(base, { paymentStatus: "refunded" }, 1).attention, null, "Canceled + refunded is closed.");
}

// ---- Test orders: the package is the real request, and nothing is sent ------------
{
  const requests: { method: string; url: string; body?: unknown }[] = [];
  const provider = createLuluProvider({
    httpFetch: async (url, init) => {
      const u = String(url);
      const method = (init as { method?: string } | undefined)?.method ?? "GET";
      const body = (init as { body?: string } | undefined)?.body;
      requests.push({ method, url: u, body: body && !u.includes("/token") ? JSON.parse(body) : undefined });
      const ok = (b: unknown) =>
        ({ ok: true, status: 200, headers: new Headers(), json: async () => b, text: async () => JSON.stringify(b) }) as unknown as Response;
      if (u.includes("/token")) return ok({ access_token: "t", expires_in: 3600 });
      if (u.includes("/print-jobs/?search=")) return ok({ results: [] });
      if (u.endsWith("/print-jobs/") && method === "POST") return ok(job(8, "pay_8", "CREATED"));
      throw new Error(`unexpected request ${method} ${u}`);
    },
    assetHost: { id: "fake", upload: async () => ({ url: "https://files.example/x.pdf" }) },
    clientKey: () => "key",
    clientSecret: () => "secret",
    env: "sandbox",
  });
  const draft: OrderDraft = {
    productSku: "0850X1100FCPRELW080CW444GNG",
    copies: 2,
    recipient: {
      name: "Ada",
      email: "ada@example.com",
      phoneNumber: "+1555000111",
      address: { line1: "1 Main St", townOrCity: "Springfield", postalOrZipCode: "12345", countryCode: "US", stateOrCounty: "IL" },
    },
    shippingMethod: "Budget",
    assets: [],
    sourceFileUrls: { interior: "https://files.example/i-300dpi.pdf", cover: "https://files.example/c-300dpi.pdf" },
    destinationCountry: "US",
    currency: "USD",
    merchantReference: "book_8",
    idempotencyKey: "pay_8",
    foilStamp: { title: "Moon_Rabbit", author: "Mia" },
  };
  const preview = provider.previewOrder!(draft);
  assert.equal(requests.length, 0, "Building a test order's package calls nobody.");
  assert.deepEqual(preview.files, { interior: draft.sourceFileUrls!.interior, cover: draft.sourceFileUrls!.cover });
  await provider.createOrder(draft);
  const posted = requests.find((r) => r.method === "POST" && r.url.endsWith("/print-jobs/"));
  assert.deepEqual(preview.body, posted?.body, "The package is byte for byte the body a real order posts.");
  assert.equal(preview.endpoint, "POST /print-jobs/");
  assert.throws(
    () => provider.previewOrder!({ ...draft, recipient: { ...draft.recipient, email: undefined } }),
    (err: unknown) => err instanceof FulfillmentError && err.kind === "validation",
    "A test order is refused for the same reasons a real one is.",
  );
}
{
  const placed = applyPatch(
    { ...emptyPrintOrder("t", 0), testOrder: true, paymentStatus: "paid", paidAt: 0 },
    { currentJobId: "TEST-1", luluStatus: "TEST_ORDER", fulfillmentState: "placed" },
    1,
  );
  assert.equal(placed.state, "simulated", "A test order ends as a test order, not as a job at the printer.");
  assert.equal(placed.open, false, "…which no sweep polls and nothing waits on.");
  assert.equal(evaluateAttention(placed, 400 * 86_400_000), null, "…and which never needs anyone, however old.");
  const real = applyPatch({ ...emptyPrintOrder("r", 0), paymentStatus: "paid", paidAt: 0 }, { currentJobId: "9", luluStatus: "CREATED" }, 1);
  assert.equal(real.state, "placed", "Without the flag the same job is a real one.");
  const report = computeOrderAnalytics([placed, real], { now: 2, windowDays: 30, country: null, usdRate: () => 1 });
  assert.equal(Object.values(report.pipeline).reduce((a, b) => a + b, 0), 1, "Order analytics count the real order only.");
}

// ---- Several versions on one job: one print job, one line each, one shipment ------
{
  const LINEN_SKU = "0850X1100FCPRELW080CW444GNG";
  const PAPER_SKU = "0850X1100FCPREPB080CW444GXX";
  const requests: { method: string; url: string; body?: Record<string, unknown> }[] = [];
  const provider = createLuluProvider({
    httpFetch: async (url, init) => {
      const u = String(url);
      const method = (init as { method?: string } | undefined)?.method ?? "GET";
      const body = (init as { body?: string } | undefined)?.body;
      requests.push({ method, url: u, body: body && !u.includes("/token") ? JSON.parse(body) : undefined });
      const ok = (b: unknown) =>
        ({ ok: true, status: 200, headers: new Headers(), json: async () => b, text: async () => JSON.stringify(b) }) as unknown as Response;
      if (u.includes("/token")) return ok({ access_token: "t", expires_in: 3600 });
      if (u.includes("/print-jobs/?search=")) return ok({ results: [] });
      if (u.endsWith("/print-jobs/") && method === "POST") return ok(job(9, "pay_9", "CREATED"));
      if (u.includes("/print-job-cost-calculations/")) {
        return ok({
          currency: "USD",
          line_item_costs: [
            { total_cost_excl_tax: "30.00", currency: "USD" },
            { total_cost_excl_tax: "8.50", currency: "USD" },
          ],
          shipping_cost: { total_cost_excl_tax: "6.99", currency: "USD" },
        });
      }
      if (u.includes("/shipping-options/")) return ok([]);
      throw new Error(`unexpected request ${method} ${u}`);
    },
    assetHost: { id: "fake", upload: async () => ({ url: "https://files.example/x.pdf" }) },
    clientKey: () => "key",
    clientSecret: () => "secret",
    env: "sandbox",
  });
  const draft: OrderDraft = {
    productSku: LINEN_SKU,
    copies: 2,
    recipient: {
      name: "Ada",
      email: "ada@example.com",
      phoneNumber: "+1555000111",
      address: { line1: "1 Main St", townOrCity: "Springfield", postalOrZipCode: "12345", countryCode: "US", stateOrCounty: "IL" },
    },
    shippingMethod: "Budget",
    assets: [],
    sourceFileUrls: { interior: "https://files.example/i.pdf", cover: "https://files.example/c-linen.pdf" },
    destinationCountry: "US",
    currency: "USD",
    merchantReference: "book_9",
    idempotencyKey: "pay_9",
    foilStamp: { title: "Moon", author: "Mia" },
    items: [
      {
        productSku: LINEN_SKU,
        copies: 2,
        sourceFileUrls: { interior: "https://files.example/i.pdf", cover: "https://files.example/c-linen.pdf" },
        foilStamp: { title: "Moon", author: "Mia" },
      },
      {
        productSku: PAPER_SKU,
        copies: 1,
        sourceFileUrls: { interior: "https://files.example/i.pdf", cover: "https://files.example/c-paper.pdf" },
      },
    ],
  };
  await provider.createOrder(draft);
  const posted = requests.find((r) => r.method === "POST" && r.url.endsWith("/print-jobs/"))!.body!;
  const items = posted.line_items as { external_id: string; quantity: number; printable_normalization: Record<string, unknown> }[];
  assert.equal(items.length, 2, "Two versions are two lines of ONE print job.");
  assert.deepEqual(items.map((i) => i.quantity), [2, 1], "Each line carries its own copies.");
  assert.deepEqual(items.map((i) => i.printable_normalization.pod_package_id), [LINEN_SKU, PAPER_SKU], "…and its own package.");
  assert.deepEqual(
    items.map((i) => (i.printable_normalization.cover as { source_url: string }).source_url),
    ["https://files.example/c-linen.pdf", "https://files.example/c-paper.pdf"],
    "…and its own cover.",
  );
  assert.deepEqual(items.map((i) => i.external_id), ["pay_9:item", "pay_9:item:2"], "The first line keeps the id a single-version job has.");
  assert.equal(items[0].printable_normalization.foil_stamp_title_text, "Moon", "Foil goes on the linen line…");
  assert.ok(!("foil_stamp_title_text" in items[1].printable_normalization), "…and nowhere else.");
  assert.equal(posted.shipping_level, "MAIL", "One shipment for the whole order.");

  assert.throws(
    () =>
      provider.previewOrder!({
        ...draft,
        items: [draft.items![0], { ...draft.items![1], sourceFileUrls: { interior: "https://files.example/i.pdf" } }],
      }),
    (err: unknown) => err instanceof FulfillmentError && err.kind === "validation",
    "A version without its cover is refused before anything is sent.",
  );

  const [quote] = await provider.quote({
    productSku: LINEN_SKU,
    copies: 2,
    pageCount: 32,
    items: [
      { productSku: LINEN_SKU, copies: 2, pageCount: 32 },
      { productSku: PAPER_SKU, copies: 1, pageCount: 32 },
    ],
    destinationCountry: "US",
    destinationPostalCode: "12345",
    shippingMethod: "Budget",
  });
  const costBody = requests.find((r) => r.url.includes("/print-job-cost-calculations/"))!.body!;
  assert.deepEqual(
    (costBody.line_items as { pod_package_id: string; quantity: number }[]).map((l) => [l.pod_package_id, l.quantity]),
    [[LINEN_SKU, 2], [PAPER_SKU, 1]],
    "Pricing asks for every version in one calculation.",
  );
  assert.deepEqual(quote.lineItems?.map((m) => m.amount), ["30.00", "8.50"], "…and reads each version's print cost back.");
  assert.equal(quote.items.amount, "38.50", "The items total is still their sum.");

  await provider.shippingOptions!({
    productSku: LINEN_SKU,
    pageCount: 32,
    copies: 2,
    items: [
      { productSku: LINEN_SKU, copies: 2, pageCount: 32 },
      { productSku: PAPER_SKU, copies: 1, pageCount: 32 },
    ],
    destinationCountry: "US",
    destinationPostalCode: "12345",
  });
  const optionsBody = requests.find((r) => r.url.includes("/shipping-options/"))!.body!;
  assert.equal((optionsBody.line_items as unknown[]).length, 2, "Delivery speeds are asked about the whole parcel.");
}

// ---- Which documents an order of several versions prints from --------------------
{
  const cover = (sku: string, pages: number) => ({
    kind: "cover" as const,
    sku,
    padToPages: pages,
    cover: { widthIn: 17, heightIn: 11, panelWidthIn: 8.5 },
  });
  const one = [{ printSku: "HC", pages: 32 }];
  const single = documentsForVersions(one, [{ kind: "interior", padToPages: 32 }, cover("HC", 32)]);
  assert.deepEqual(single?.map((d) => d.kind), ["interior", "cover"], "One version is the interior and cover it always was.");
  assert.equal(documentsForVersions(one, [{ kind: "interior", padToPages: 30 }, cover("HC", 32)]), null, "An interior for another length is refused.");
  assert.equal(documentsForVersions(one, [{ kind: "interior", padToPages: 32 }, cover("HC", 30)]), null, "A cover for another length is refused.");

  const two = [
    { printSku: "HC", pages: 32 },
    { printSku: "SS", pages: 28 },
  ];
  assert.equal(sharedInteriorPages(two), 28, "The shared interior is made at the shortest version's length…");
  const docs = documentsForVersions(two, [
    { kind: "interior", padToPages: 32 },
    { kind: "interior", padToPages: 28 },
    cover("HC", 32),
    cover("SS", 28),
  ]);
  assert.deepEqual(
    docs?.map((d) => (d.kind === "cover" ? `cover:${d.sku}` : `interior:${(d as { padToPages: number }).padToPages}`)),
    ["interior:28", "cover:HC", "cover:SS"],
    "…and every version gets its own cover, in order.",
  );
  assert.equal(
    documentsForVersions(two, [{ kind: "interior", padToPages: 28 }, cover("HC", 32)]),
    null,
    "A version without its cover means the book is prepared again, not printed half-made.",
  );
  assert.equal(documentsForVersions([], []), null, "No versions, nothing to print.");

  // Covers are drawn from the same page ids at their own sizes, so several are
  // drawn one pass each and never share a pass.
  const kinds = (passes: { kind: string; sku?: string }[][]) => passes.map((p) => p.map((d) => d.sku ?? d.kind));
  assert.deepEqual(kinds(renderPasses([{ kind: "interior" }, { kind: "cover", sku: "HC" }])), [["interior", "HC"]], "One cover: one pass, as always.");
  assert.deepEqual(kinds(renderPasses([{ kind: "ebook" }])), [["ebook"]], "No cover: one pass.");
  assert.deepEqual(
    kinds(renderPasses([{ kind: "interior" }, { kind: "cover", sku: "HC" }, { kind: "cover", sku: "SS" }, { kind: "cover", sku: "PB" }])),
    [["interior", "HC"], ["SS"], ["PB"]],
    "Several covers: a pass each, the first drawing everything else too.",
  );
}

// ---- The order dialog's versions: the shape checkout resolves -------------------
{
  const v = (id: string, printSku: string, copies: number) => ({
    id,
    productSku: printSku.slice(0, 2),
    variant: {} as never,
    copies,
    printSku,
  });
  const merged = mergeVersions([v("a", "HC-matte", 1), v("b", "PB-gloss", 2), v("c", "HC-matte", 3)]);
  assert.deepEqual(
    merged.map((m) => [m.printSku, m.copies]),
    [
      ["HC-matte", 4],
      ["PB-gloss", 2],
    ],
    "The same print SKU twice is one version with the copies added, first-seen order (as resolveOrderLines).",
  );
  assert.deepEqual(withActive(["a", "c"], "b", 1), ["a", "b", "c"], "The edited version keeps its place.");
  assert.deepEqual(withActive(["a"], "b", 9), ["a", "b"], "A slot past the end is the end.");
}

console.log("fulfillment invariants: ok");
