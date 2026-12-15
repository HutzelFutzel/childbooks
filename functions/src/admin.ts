/**
 * Admin configuration endpoints. Mounted under `/admin`, which `app.ts` guards
 * with `requireVerified` + `requireAdmin`, so every handler here can assume an
 * authenticated admin caller. All global config writes go through these routes
 * (clients never write the config docs directly — the rules deny it).
 */
import express, { type Express, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { ZodError } from "zod";
import type { AuthedRequest } from "./auth";
import {
  getArtStylesConfig,
  getBrandingConfig,
  getModelConfig,
  getModelCostTable,
  getPricingSettings,
  getSeoConfig,
  getSparksConfig,
  getReferralConfig,
  saveReferralConfig,
  getAffiliateConfig,
  saveAffiliateConfig,
  getEmailConfig,
  saveEmailConfig,
  getSlackConfig,
  saveSlackConfig,
  getLegalConfig,
  saveLegalConfig,
  getCookieConfig,
  saveCookieConfig,
  getAnnouncementsConfig,
  saveAnnouncementsConfig,
  getCampaignsConfig,
  saveCampaignsConfig,
  getSurveysConfig,
  saveSurveysConfig,
  deleteBrandingAssetVersion,
  deleteWatermarkVersion,
  restoreBrandingAsset,
  restoreWatermark,
  saveArtStylesConfig,
  addArtStyleExample,
  clearArtStyleGenerationReference,
  removeArtStyleExample,
  setArtStyleGenerationReference,
  getGenerationTuningConfig,
  saveLayoutsConfig,
  saveGenerationTuningConfig,
  addLayoutExample,
  removeLayoutExample,
  addImageMask,
  patchImageMask,
  saveAgeWritingConfig,
  saveAudienceConfig,
  saveStoryCraftConfig,
  saveTypographyConfig,
  saveBookLanguagesConfig,
  saveGuideConfig,
  listGuideVersions,
  restoreGuideVersion,
  saveBrandingInfo,
  saveModelConfig,
  saveModelSetup,
  saveModelCostTable,
  savePricingSettings,
  saveSeoConfig,
  saveSparksConfig,
  savePromptsConfig,
  setBrandingAsset,
  setBrandingWatermark,
  getQrCodesConfig,
  saveQrCode,
  deleteQrCode,
  restoreQrCodeVersion,
  deleteQrCodeVersion,
  previewQrCode,
  type QrCodeSaveInput,
  type QrLogoInput,
  getSiteImagesConfig,
  getSiteContentConfig,
  setSiteImage,
  updateSiteImageAlt,
  restoreSiteImage,
  deleteSiteImageVersion,
  setSiteText,
  isKnownTextSlot,
  getCatalogMediaConfig,
  addCatalogPhoto,
  patchCatalogPhoto,
  removeCatalogPhoto,
  pruneImageCostStats,
} from "./appConfig";
import { listPriceChecks } from "./fairPrice";
import {
  deletePlan,
  getPlansConfig,
  PlanInUseError,
  PlanSyncError,
  resyncPlansWithTaxDrift,
  savePlansConfig,
  syncAllPlansToStripe,
  upsertPlan,
} from "./plans";
import { getCustomerStoriesConfig, saveCustomerStoriesConfig } from "./customerStories";
import {
  blockInvitation,
  referralStatsSummary,
  releaseReward,
  voidHeldReward,
  voidUnacceptedInvitations,
} from "./referrals";
import {
  campaignReport,
  listRedemptionsByStatus,
  releaseRedemption,
  simulateCampaign,
  voidRedemption,
} from "./campaigns";
import { surveyCsv, surveyReport, surveyReports, type ReportFilter } from "./surveys/report";
import {
  normalizeCampaignsConfig,
  type CampaignTrigger,
  type HeldRedemptionView,
} from "../../books-frontend/src/core/config/campaigns";
import type { DiscountItemType } from "../../books-frontend/src/core/config/discountImpact";
import type { BillingEnv } from "../../books-frontend/src/core/config/plans";
import {
  deletePublicObject,
  uploadArtStyleImage,
  uploadArtStyleReference,
  uploadLayoutImage,
  uploadImageMask,
  uploadBrandingAsset,
  uploadBrandingWatermark,
  uploadCatalogPhoto,
  uploadSiteImage,
} from "./storage";
import { compileImageMaskSvg, ImageMaskValidationError } from "./imageMasks";
import {
  isCatalogMediaKey,
  parseCatalogMediaKey,
} from "../../books-frontend/src/core/config/catalogMedia";
import {
  BRAND_ASSET_SLOTS,
  type BrandAsset,
  type BrandAssetSlot,
} from "../../books-frontend/src/core/config/branding";
import {
  isSiteImageSlot,
  type SiteImageSlot,
} from "../../books-frontend/src/core/config/siteImages";
import {
  QR_CORNER_STYLES,
  QR_DOT_STYLES,
  type QrCornerStyle,
  type QrDotStyle,
} from "../../books-frontend/src/core/config/qrCodes";
import { qrScanStats } from "./acquisition";
import { qrAnalysisReport } from "./qrAnalysis";
import { getMarketsConfig, getMarketCapability, getMarketRegistry, saveMarketsConfig } from "./markets";
import { capabilityForFormat } from "../../books-frontend/src/core/config/productCapability";
import { getProductCapability } from "./productCapability";
import { describeMarkets, findMarketsNeedingOnboarding, onboardMarket } from "./marketOnboarding";
import { enabledMarkets } from "../../books-frontend/src/core/config/markets";
import { getShippingSettings, saveShippingSettings } from "./shipping";
import { normalizeShippingSettings } from "../../books-frontend/src/core/config/shipping";
import { previewShippingChange } from "../../books-frontend/src/core/config/shippingPreview";
import { runMarketSweep } from "./marketDiscovery";
import { runProductSweep } from "./productDiscovery";
import {
  deleteProduct,
  getProductsConfig,
  reprojectPublicProducts,
  saveProductsConfig,
  seedProducts,
  upsertProduct,
} from "./products";
import { fetchLiveCost, productionCostSource } from "./printCost";
import { verifyCatalog } from "./printVerify";
import { calibrateAndSave, calibrateCatalog } from "./printCalibrate";
import { checkSku, readSkuMatrix } from "./printSkuMatrix";
import { serverConfig } from "./config";
import type { FulfillmentEnv } from "../../books-frontend/src/core/settings";
import { computeMargin } from "../../books-frontend/src/core/config/productMath";
import { coerceVariantSelection } from "../../books-frontend/src/core/config/variants";
import { skuForVariant } from "../../books-frontend/src/core/fulfillment/lulu/skuAxes";
import type { ProductDefinition, ProviderEnv } from "../../books-frontend/src/core/config/products";
import { verificationFor } from "../../books-frontend/src/core/config/products";
import { apiKeyFor, resolveSuggestionModels } from "./modelResolve";
import { ProviderError } from "../../books-frontend/src/core/errors";
import { recordUsage, withUsage } from "./usage";
import { getTextProvider } from "../../books-frontend/src/core/providers";
import type { ProviderId } from "../../books-frontend/src/core/config/options";
import { capabilitiesFor } from "../../books-frontend/src/core/config/modelCapabilities";
import {
  activeModels,
  modelConfigSchema,
  normalizeModelConfig,
} from "../../books-frontend/src/core/config/modelConfig";
import { classifyModel, isDecisionModelId } from "../../books-frontend/src/core/models/catalog";
import {
  batchCostSuggestionSchema,
  suggestionToModelCost,
  type CostSuggestionResult,
  type ModelResolutionResult,
  type RawBatchCostItem,
} from "../../books-frontend/src/core/config/costSuggestion";
import { activeModelsNotLive, listProviderModels } from "./providers";
import { ProbeGateError, assertModelChangesPass, planModelChecks, runModelCheck } from "./modelProbes";
import { dismissCheckRun, resumeCheckRun, startCheckRun, stopCheckRun } from "./modelCheckRuns";
import { MODEL_CHECK_TARGETS, type ModelCheckTarget } from "../../books-frontend/src/core/ai/modelProbe";
import { costKindFor, modelCostTableSchema } from "../../books-frontend/src/core/config/modelCosts";

function checkTarget(value: unknown): ModelCheckTarget {
  if ((MODEL_CHECK_TARGETS as readonly unknown[]).includes(value)) return value as ModelCheckTarget;
  throw new Error(`target must be one of ${MODEL_CHECK_TARGETS.join(", ")}.`);
}
import {
  generationTuningConfigSchema,
  normalizeGenerationTuningConfig,
} from "../../books-frontend/src/core/config/generationTuning";
import { getAuth } from "firebase-admin/auth";
import { recipientForUid, sendTemplatedEmail } from "./email/service";
import { emailConfigured } from "./email/sender";
import {
  isLegalLinkPublished,
  legalAbsoluteUrl,
  legalLinkByRole,
  legalPagePath,
  type LegalRole,
} from "../../books-frontend/src/core/config/legal";
import { triggerRevalidate } from "./blog";
import { isKnownLayoutId } from "../../books-frontend/src/core/book/layouts";
import {
  EMAIL_TEMPLATE_REGISTRY,
} from "../../books-frontend/src/core/email/registry";
import { isEmailTemplateId } from "../../books-frontend/src/core/email/types";
import { CHANNEL_WEBHOOK_SECRET, notifySlack } from "./notify";
import {
  isSlackChannel,
  SLACK_MESSAGE_REGISTRY,
  type SlackChannel,
} from "../../books-frontend/src/core/notify/registry";

/** Official pricing pages. Overridable via env so a page move needs no code change. */
const PRICING_URLS: Record<ProviderId, string> = {
  google: process.env.GOOGLE_PRICING_URL || "https://ai.google.dev/gemini-api/docs/pricing",
  openai: process.env.OPENAI_PRICING_URL || "https://developers.openai.com/api/docs/pricing",
};

// Pricing pages change rarely. Cache per warm instance so repeated suggestions
// (per-row and bulk) don't re-download the same multi-hundred-KB page.
const PAGE_TTL_MS = 10 * 60 * 1000;
const pageCache = new Map<string, { text: string; expires: number }>();

async function fetchPricingPage(url: string): Promise<string> {
  const hit = pageCache.get(url);
  if (hit && hit.expires > Date.now()) return hit.text;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "user-agent": "childbooks-admin cost-suggester" },
    });
    if (!res.ok) throw new Error(`Pricing page returned ${res.status}.`);
    const text = await res.text();
    pageCache.set(url, { text, expires: Date.now() + PAGE_TTL_MS });
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Collect windows around every occurrence of every requested id, merge
 * overlapping ranges (so shared table context isn't duplicated), and cap the
 * total — keeps one batch prompt small even for many models.
 */
function focusExcerptMany(text: string, needles: string[], radius = 1200, maxTotal = 60000): string {
  const lc = text.toLowerCase();
  const ranges: Array<[number, number]> = [];
  for (const needle of needles) {
    const n = needle.toLowerCase().trim();
    if (!n) continue;
    let idx = lc.indexOf(n);
    while (idx !== -1) {
      ranges.push([Math.max(0, idx - radius), Math.min(text.length, idx + needle.length + radius)]);
      idx = lc.indexOf(n, idx + 1);
    }
  }
  if (ranges.length === 0) return text.slice(0, maxTotal);

  ranges.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }

  const parts: string[] = [];
  let total = 0;
  for (const [start, end] of merged) {
    if (total >= maxTotal) break;
    const clipped = Math.min(end, start + (maxTotal - total));
    parts.push(text.slice(start, clipped));
    total += clipped - start;
  }
  return parts.join("\n…\n");
}

const COST_EXTRACT_ATTEMPT_MS = 30_000;
const COST_EXTRACT_TOTAL_MS = 90_000;
/** How long a reader that was busy or timed out is tried last. */
const READER_COOLDOWN_MS = 5 * 60 * 1000;
const readerBusyUntil = new Map<string, number>();
const readerKey = (m: { provider: string; id: string }) => `${m.provider}/${m.id}`;

/**
 * Extract costs for a set of model ids from one provider in a SINGLE LLM call.
 * Returns one result per requested id (found=false when absent) plus the metered
 * usage events for the caller to record.
 */
async function extractCostsForProvider(
  provider: ProviderId,
  ids: string[],
): Promise<{ results: CostSuggestionResult[]; events: Awaited<ReturnType<typeof withUsage>>["events"] }> {
  const page = await fetchPricingPage(PRICING_URLS[provider]);
  const excerpt = focusExcerptMany(page, ids);
  // Read with the same provider's models first: its API just answered the
  // catalog lookup, and another provider's outage should not block it.
  const all = await resolveSuggestionModels();
  const ordered = [...all.filter((m) => m.provider === provider), ...all.filter((m) => m.provider !== provider)];
  // A reader that just failed goes last, so the next validation doesn't wait on it again.
  const cooling = (m: (typeof all)[number]) => (readerBusyUntil.get(readerKey(m)) ?? 0) > Date.now();
  const models = [...ordered.filter((m) => !cooling(m)), ...ordered.filter(cooling)];

  const columnHint =
    provider === "openai"
      ? "OpenAI pricing tables appear in the page source as arrays with column order [modelId, inputPer1M, cachedInputPer1M, outputPer1M]; a missing/empty cached value means 0."
      : "Gemini pricing is shown as labeled tables (Input price, Output price, Context caching), sometimes split by modality and by prompt size (≤200k vs >200k tokens).";
  const sys =
    "You extract official API pricing into a strict schema. Use ONLY the provided excerpt — never prior knowledge. " +
    "Return exactly one entry in `models` for EACH requested id, in the same order, echoing it in `requestedModelId`. " +
    "Rates are USD; token rates are per 1,000,000 tokens. Use the STANDARD service tier (ignore Batch/Flex/Priority). " +
    "Use 0 for any field that does not apply. For text models set kind=text. For image-generation models set kind=image and pick the output billing: " +
    "perMillionTokens when output is billed per 1M image tokens (e.g. Gemini image output), perImage for a flat per-image price, or perImageBySize when it depends on output resolution. " +
    "If a model charges higher rates above an input-token threshold (e.g. > 200k tokens), set text.largePrompt.enabled=true with that threshold and the higher rates. " +
    "Matching rules: prefer an EXACT id match (found=true, approximate=false). " +
    "If the exact id is absent but the SAME model appears under a close variant — differing only by a `-preview`/`-latest`/`-exp` suffix, a trailing date or version number (e.g. `-001`, `-2024-xx`), or being the base family of a size/tier suffix — use that variant's rates and set found=true, approximate=true, canonicalModelId=the variant id you used, and explain the substitution in notes. " +
    "Do NOT substitute across clearly different models or size tiers (e.g. do not price a `-mini` from the full model, or vice versa). " +
    "Only set found=false (approximate=false) when no exact id and no close same-model variant exists in the excerpt. " +
    "Always put the verbatim line(s) you used in sourceQuote.";
  const user = `Provider: ${provider}\n${columnHint}\n\nRequested model ids:\n${ids
    .map((id) => `- ${id}`)
    .join("\n")}\n\nPricing excerpt:\n${excerpt}`;

  const extractWith = (model: (typeof models)[number], timeoutMs: number) =>
    withUsage(() =>
      getTextProvider(model.provider).generateStructured(
        { apiKey: apiKeyFor(model.provider) },
        {
          model: model.id,
          temperature: 0,
          schema: batchCostSuggestionSchema,
          schemaName: "ModelCostSuggestions",
          messages: [
            { role: "system", content: sys },
            { role: "user", content: user },
          ],
        },
      ),
      // Reading one excerpt is light work: no long thinking, and a bounded wait.
      { reasoning: "low", timeoutMs },
    );

  // The reader is a utility model, not the one being validated. When it is
  // overloaded or rate-limited, fall through to the next configured text model
  // instead of failing every "Validate & fetch".
  // Each attempt and the whole walk are capped, so the admin's request always
  // ends well inside the function's own 300s limit.
  const deadline = Date.now() + COST_EXTRACT_TOTAL_MS;
  let extracted: Awaited<ReturnType<typeof extractWith>> | null = null;
  let lastError: unknown = null;
  const queue = [...models];
  while (queue.length > 0) {
    const model = queue.shift()!;
    const remaining = deadline - Date.now();
    if (remaining < 10_000) break;
    try {
      extracted = await extractWith(model, Math.min(COST_EXTRACT_ATTEMPT_MS, remaining));
      break;
    } catch (err) {
      lastError = err;
      // Matched by name as well as class, so a second copy of the errors module
      // in the bundle cannot turn a busy provider back into a hard failure.
      const pe = err as Partial<ProviderError> | null;
      const isProviderError = err instanceof ProviderError || pe?.name === "ProviderError";
      const busy =
        isProviderError &&
        (pe?.retryable === true || pe?.kind === "timeout" || (pe?.status ?? 0) >= 500);
      if (!busy) throw err;
      console.warn(`[cost-suggest] ${model.provider}/${model.id} unavailable, trying next model: ${pe?.message}`);
      readerBusyUntil.set(readerKey(model), Date.now() + READER_COOLDOWN_MS);
      // A timeout usually means the whole provider is struggling: try the
      // other provider's models before this one's remaining ones.
      if (pe?.kind === "timeout") {
        const others = queue.filter((m) => m.provider !== model.provider);
        const same = queue.filter((m) => m.provider === model.provider);
        queue.splice(0, queue.length, ...others, ...same);
      }
    }
  }
  if (!extracted) {
    const why = lastError instanceof Error ? ` Last error: ${lastError.message}` : "";
    throw new Error(`No configured text model could read the pricing page right now. Please try again shortly.${why}`);
  }
  const { value, events } = extracted;

  // Index extracted rows by requested id (fall back to canonical id) so we can
  // return results in the caller's requested order, regardless of LLM ordering.
  const byId = new Map<string, RawBatchCostItem>();
  for (const m of value.models) {
    if (m.requestedModelId) byId.set(m.requestedModelId.trim(), m);
    if (m.canonicalModelId) byId.set(m.canonicalModelId.trim(), m);
  }

  const results: CostSuggestionResult[] = ids.map((id) => {
    const raw = byId.get(id);
    if (!raw || !raw.found) {
      return {
        provider,
        requestedModelId: id,
        found: false,
        approximate: false,
        modelCost: null,
        canonicalModelId: raw?.canonicalModelId ?? "",
        sourceQuote: raw?.sourceQuote ?? "",
        notes: raw?.notes ?? "",
      };
    }
    return {
      provider,
      requestedModelId: id,
      found: true,
      approximate: raw.approximate === true,
      modelCost: suggestionToModelCost(raw),
      canonicalModelId: raw.canonicalModelId,
      sourceQuote: raw.sourceQuote,
      notes: raw.notes,
    };
  });

  return { results, events };
}

function inferredProvider(modelId: string): ProviderId | null {
  const id = modelId.toLowerCase();
  if (id.startsWith("gemini")) return "google";
  if (id.startsWith("gpt-") || /^o\d/.test(id)) return "openai";
  return null;
}

/** Resolve one id against a provider's live catalog, then fetch official rates. */
async function resolveLiveModel(
  requestedId: string,
  providerHint?: ProviderId,
): Promise<{ result: ModelResolutionResult; events: Awaited<ReturnType<typeof withUsage>>["events"] }> {
  const id = requestedId.trim();
  const inferred = inferredProvider(id);
  const candidates: ProviderId[] = providerHint
    ? [providerHint]
    : inferred
      ? [inferred]
      : ["openai", "google"];
  let match: { provider: ProviderId; model: Awaited<ReturnType<typeof listProviderModels>>[number] } | null =
    null;
  const failures: string[] = [];

  for (const provider of candidates) {
    try {
      const models = await listProviderModels(provider);
      const model = models.find((candidate) => candidate.id.toLowerCase() === id.toLowerCase());
      if (model) {
        match = { provider, model };
        break;
      }
    } catch (err) {
      failures.push((err as Error)?.message ?? String(err));
    }
  }

  // Google's decision models are served by the Decisions API, which the model
  // list may not include. Take the id as given; the live "Decision" check
  // before saving proves it answers.
  if (!match && isDecisionModelId(id) && candidates.includes("google") && failures.length < candidates.length) {
    match = { provider: "google", model: { id } };
  }
  if (!match) {
    const detail = failures.length === candidates.length ? ` ${failures.join(" ")}` : "";
    throw new Error(`"${id}" was not found in the live OpenAI or Google model catalog.${detail}`);
  }
  const classified = classifyModel(match.provider, match.model);
  if (!classified) {
    throw new Error(`"${match.model.id}" exists, but it is not a supported text, image or decision model.`);
  }

  const { results, events } = await extractCostsForProvider(match.provider, [match.model.id]);
  const pricing = results[0];
  if (!pricing) throw new Error(`Could not inspect pricing for "${match.model.id}".`);
  // A decision model is priced on a text row (input tokens only), so that is the kind to expect.
  const wrongKind = pricing.modelCost && pricing.modelCost.kind !== costKindFor(classified.modality);
  return {
    events,
    result: {
      ...pricing,
      found: pricing.found && !wrongKind,
      modelCost: wrongKind ? null : pricing.modelCost,
      notes: wrongKind
        ? `The pricing page classified this as ${pricing.modelCost?.kind}, but the live model is ${classified.modality} (priced as ${costKindFor(classified.modality)}).`
        : pricing.notes,
      modelId: match.model.id,
      modality: classified.modality,
      tier: classified.tier,
      ...(classified.modality === "image"
        ? {
            imageCapabilities: capabilitiesFor({
              provider: match.provider,
              id: match.model.id,
            }),
            ...(match.model.capabilities
              ? { reportedCapabilities: match.model.capabilities }
              : {}),
          }
        : {}),
    },
  };
}

/** The provider environment currently being served (runtime override aware). */
function activeEnv(): FulfillmentEnv {
  return serverConfig().fulfillment.lulu.env;
}

function handleError(res: Response, err: unknown): void {
  if (err instanceof ProbeGateError) {
    // Nothing was published. The report says which model, which action and which call failed.
    res.status(422).json({ error: { message: err.message }, probe: err.report });
    return;
  }
  if (err instanceof PlanInUseError) {
    // A plan with subscribers can only be retired; the message says so.
    res.status(409).json({ error: { message: err.message, code: "plan_in_use", planId: err.planId } });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ error: { message: "Invalid configuration.", issues: err.issues } });
    return;
  }
  res.status(500).json({ error: { message: (err as Error)?.message ?? "Request failed." } });
}

/**
 * Refresh the public product projection after a plan changes.
 *
 * The projection publishes each plan's print discount already clamped to
 * break-even, so a plan edit that nothing re-projected would leave the storefront
 * quoting the old perk. Done here rather than inside `savePlansConfig` so the
 * plans module doesn't have to import the products module (and vice versa).
 *
 * Best-effort: the plan itself is already saved, and failing the request would
 * report a successful edit as an error. The next product save or settings change
 * re-projects anyway.
 */
async function refreshProductsForPlans(): Promise<void> {
  try {
    await reprojectPublicProducts();
  } catch (err) {
    console.error("[admin] plan saved but the public product projection is stale:", err);
  }
}

export function registerAdminRoutes(app: Express): void {
  const json = express.json({ limit: "25mb" });

  app.get("/admin/me", (_req, res) => {
    res.json({ admin: true });
  });

  // Snapshot of all config (the client normally reads these live from Firestore,
  // but this is handy for tooling / first paint).
  app.get("/admin/config", async (_req, res) => {
    try {
      const [models, artStyles, modelCosts] = await Promise.all([
        getModelConfig(),
        getArtStylesConfig(),
        getModelCostTable(),
      ]);
      res.json({ models, artStyles, modelCosts });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/models", json, async (req: Request, res: Response) => {
    try {
      await assertModelChangesPass({ config: normalizeModelConfig(modelConfigSchema.parse(req.body)) });
      res.json(await saveModelConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/model-setup", json, async (req: Request, res: Response) => {
    try {
      const config = normalizeModelConfig(modelConfigSchema.parse(req.body?.config));
      const notLive = await activeModelsNotLive(config);
      if (notLive) {
        res.status(400).json({ error: { message: notLive } });
        return;
      }
      // Last gate: every call shape this setup introduces has to work against the live API.
      await assertModelChangesPass({ config });
      res.json(await saveModelSetup(req.body ?? {}));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Live model checks, the pre-step of every model save. Nothing is published here.
  //   { mode: "plan", config?, tuning?, scope?: "changed" | "all", force? } → ProbeReport (free)
  //   { mode: "run", config?, tuning?, signature, check }                    → ProbeCheck (one provider call)
  // Missing config/tuning = what is published.
  app.post("/admin/config/models/probe", json, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        mode?: string;
        config?: unknown;
        tuning?: unknown;
        scope?: string;
        force?: boolean;
        signature?: string;
        check?: string;
      };
      const draft = {
        config: body.config ? normalizeModelConfig(modelConfigSchema.parse(body.config)) : undefined,
        tuning: body.tuning
          ? normalizeGenerationTuningConfig(generationTuningConfigSchema.parse(body.tuning))
          : undefined,
      };
      if (body.mode === "run") {
        if (!body.signature || !body.check) {
          res.status(400).json({ error: { message: "signature and check are required." } });
          return;
        }
        res.json(
          await runModelCheck({ ...draft, uid: (req as AuthedRequest).uid!, signature: body.signature, check: body.check }),
        );
        return;
      }
      res.json(
        await planModelChecks({ ...draft, scope: body.scope === "all" ? "all" : "changed", force: body.force === true }),
      );
    } catch (err) {
      handleError(res, err);
    }
  });

  // Durable check runs: the checks run on the server, so closing the tab does not
  // stop them, and "save when passed" publishes even if nobody is watching.
  //   POST …/check-runs { target, config?, tuning?, costs?, publish, force? } → the run
  //   POST …/check-runs/{stop|resume|dismiss} { target }
  app.post("/admin/config/models/check-runs", json, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        target?: string;
        config?: unknown;
        tuning?: unknown;
        costs?: unknown;
        publish?: boolean;
        force?: boolean;
      };
      const target = checkTarget(body.target);
      res.json(
        await startCheckRun({
          uid: (req as AuthedRequest).uid!,
          target,
          config: body.config ? normalizeModelConfig(modelConfigSchema.parse(body.config)) : undefined,
          tuning: body.tuning
            ? normalizeGenerationTuningConfig(generationTuningConfigSchema.parse(body.tuning))
            : undefined,
          costs: body.costs ? modelCostTableSchema.parse(body.costs) : undefined,
          publish: body.publish === true,
          force: body.force === true,
        }),
      );
    } catch (err) {
      handleError(res, err);
    }
  });

  const checkRunOp =
    (op: (uid: string, target: ModelCheckTarget) => Promise<void>) => async (req: Request, res: Response) => {
      try {
        await op((req as AuthedRequest).uid!, checkTarget((req.body as { target?: string } | undefined)?.target));
        res.json({ ok: true });
      } catch (err) {
        handleError(res, err);
      }
    };
  app.post("/admin/config/models/check-runs/stop", json, checkRunOp(stopCheckRun));
  app.post("/admin/config/models/check-runs/resume", json, checkRunOp(resumeCheckRun));
  app.post("/admin/config/models/check-runs/dismiss", json, checkRunOp(dismissCheckRun));

  app.put("/admin/config/art-styles", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveArtStylesConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/layouts", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveLayoutsConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get("/admin/config/generation-tuning", async (_req, res) => {
    try {
      res.json(await getGenerationTuningConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/generation-tuning", json, async (req: Request, res: Response) => {
    try {
      // A new quality or format is a new call shape for the bound image models.
      const tuning = normalizeGenerationTuningConfig(generationTuningConfigSchema.parse(req.body));
      await assertModelChangesPass({ tuning });
      res.json(await saveGenerationTuningConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/age-writing", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveAgeWritingConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/audience", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveAudienceConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/story-craft", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveStoryCraftConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/typography", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveTypographyConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/book-languages", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveBookLanguagesConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/guide", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveGuideConfig(req.body, (req as AuthedRequest).authToken?.email ?? (req as AuthedRequest).uid ?? null));
    } catch (err) {
      handleError(res, err);
    }
  });

  // What the guide settings were before each save, so a bad edit can be put back.
  app.get("/admin/config/guide/versions", async (_req: Request, res: Response) => {
    try {
      res.json({ versions: await listGuideVersions() });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/admin/config/guide/versions/:id/restore", json, async (req: Request, res: Response) => {
    try {
      const who = (req as AuthedRequest).authToken?.email ?? (req as AuthedRequest).uid ?? null;
      res.json(await restoreGuideVersion(String(req.params.id), who));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/prompts", json, async (req: Request, res: Response) => {
    try {
      res.json(await savePromptsConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/model-costs", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveModelCostTable(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  // One safe add-model operation: prove the id exists in a live provider
  // catalog, classify its modality, and fetch its official pricing together.
  app.post("/admin/resolve-model", json, async (req: AuthedRequest, res: Response) => {
    try {
      const modelId = typeof req.body?.modelId === "string" ? req.body.modelId.trim() : "";
      const provider =
        req.body?.provider === "openai" || req.body?.provider === "google"
          ? (req.body.provider as ProviderId)
          : undefined;
      if (!modelId) {
        res.status(400).json({ error: { message: "Enter a model id." } });
        return;
      }
      const { result, events } = await resolveLiveModel(modelId, provider);
      await recordUsage(req.uid!, "costSuggestion", events);
      res.json(result);
    } catch (err) {
      const message = (err as Error)?.message ?? "Model validation failed.";
      if (message.includes("was not found") || message.includes("not a supported")) {
        res.status(400).json({ error: { message } });
        return;
      }
      handleError(res, err);
    }
  });

  // Suggest a single model's cost by reading the provider's official pricing page
  // with a cheap text model. Returns a suggestion to review — never saves.
  app.post("/admin/suggest-cost", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { provider, modelId } = (req.body ?? {}) as { provider?: string; modelId?: string };
      if ((provider !== "openai" && provider !== "google") || !modelId?.trim()) {
        res.status(400).json({ error: { message: "provider and modelId are required." } });
        return;
      }
      const { results, events } = await extractCostsForProvider(provider as ProviderId, [modelId.trim()]);
      await recordUsage(req.uid!, "costSuggestion", events);
      res.json(results[0]);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Batch variant: suggest costs for many models at once. Models are grouped by
  // provider so each provider needs only ONE page fetch + ONE LLM call, and the
  // providers run in parallel. Body: { items: [{ provider, modelId }] }.
  app.post("/admin/suggest-costs", json, async (req: AuthedRequest, res: Response) => {
    try {
      const raw = (req.body?.items ?? []) as Array<{ provider?: string; modelId?: string }>;
      const byProvider: Record<string, string[]> = {};
      const seen = new Set<string>();
      for (const item of raw) {
        if ((item.provider !== "openai" && item.provider !== "google") || !item.modelId?.trim()) continue;
        const id = item.modelId.trim();
        const k = `${item.provider}:${id}`;
        if (seen.has(k)) continue;
        seen.add(k);
        (byProvider[item.provider] ??= []).push(id);
      }
      const groups = Object.entries(byProvider) as Array<[ProviderId, string[]]>;
      if (groups.length === 0) {
        res.status(400).json({ error: { message: "items must include at least one {provider, modelId}." } });
        return;
      }

      // One provider failing (e.g. a docs 503) shouldn't sink the rest — degrade
      // those ids to found=false with the error as a note.
      const perProvider = await Promise.all(
        groups.map(async ([provider, ids]) => {
          try {
            const { results, events } = await extractCostsForProvider(provider, ids);
            await recordUsage(req.uid!, "costSuggestion", events);
            return results;
          } catch (err) {
            const message = err instanceof Error ? err.message : "Suggestion failed.";
            return ids.map<CostSuggestionResult>((id) => ({
              provider,
              requestedModelId: id,
              found: false,
              approximate: false,
              modelCost: null,
              canonicalModelId: "",
              sourceQuote: "",
              notes: message,
            }));
          }
        }),
      );

      res.json({ results: perProvider.flat() });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Add a customer-facing art-style preview. It is never sent to image models.
  app.post("/admin/art-styles/:styleId/image", json, async (req: Request, res: Response) => {
    let uploadedPath: string | undefined;
    try {
      const styleId = String(req.params.styleId);
      const { base64, mimeType } = (req.body ?? {}) as { base64?: string; mimeType?: string };
      if (!base64 || !mimeType) {
        res.status(400).json({ error: { message: "base64 and mimeType are required." } });
        return;
      }
      const current = await getArtStylesConfig();
      const style = current.styles.find((item) => item.id === styleId);
      if (!style) {
        res.status(404).json({ error: { message: `Unknown art style "${styleId}".` } });
        return;
      }
      if (style.examples.length >= 12) {
        res.status(400).json({ error: { message: "A style can have up to 12 preview images." } });
        return;
      }

      const buf = await sharp(Buffer.from(base64, "base64"))
        .rotate()
        .resize(1200, 900, { fit: "cover", position: "centre", withoutEnlargement: false })
        .webp({ quality: 86, alphaQuality: 90 })
        .toBuffer();
      const { storagePath, publicUrl } = await uploadArtStyleImage(styleId, buf, "image/webp");
      uploadedPath = storagePath;
      const config = await addArtStyleExample(styleId, {
        imageUrl: publicUrl,
        storagePath,
        updatedAt: Date.now(),
      });
      const example = config.styles
        .find((item) => item.id === styleId)
        ?.examples.find((item) => item.storagePath === storagePath);
      res.json({ config, example });
    } catch (err) {
      if (uploadedPath) await deletePublicObject(uploadedPath).catch(() => undefined);
      handleError(res, err);
    }
  });

  app.delete("/admin/art-styles/:styleId/image", json, async (req: Request, res: Response) => {
    try {
      const styleId = String(req.params.styleId);
      const storagePath = String((req.body ?? {}).storagePath ?? "");
      if (!storagePath) {
        res.status(400).json({ error: { message: "storagePath is required." } });
        return;
      }
      const current = await getArtStylesConfig();
      const exists = current.styles
        .find((style) => style.id === styleId)
        ?.examples.some((example) => example.storagePath === storagePath);
      if (!exists) {
        res.status(404).json({ error: { message: "Preview image not found." } });
        return;
      }
      await deletePublicObject(storagePath);
      res.json(await removeArtStyleExample(styleId, storagePath));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Set the immutable generation-only exemplar used by books that choose this preset.
  app.post("/admin/art-styles/:styleId/reference", json, async (req: Request, res: Response) => {
    let uploadedPath: string | undefined;
    try {
      const styleId = String(req.params.styleId);
      const { base64, mimeType } = (req.body ?? {}) as { base64?: string; mimeType?: string };
      if (!base64 || !mimeType) {
        res.status(400).json({ error: { message: "base64 and mimeType are required." } });
        return;
      }
      const current = await getArtStylesConfig();
      if (!current.styles.some((style) => style.id === styleId)) {
        res.status(404).json({ error: { message: `Unknown art style "${styleId}".` } });
        return;
      }
      const buf = await sharp(Buffer.from(base64, "base64"))
        .rotate()
        .resize(1024, 1024, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 90, alphaQuality: 92 })
        .toBuffer();
      const { storagePath, publicUrl } = await uploadArtStyleReference(styleId, buf, "image/webp");
      uploadedPath = storagePath;
      const updatedAt = Date.now();
      const config = await setArtStyleGenerationReference(styleId, {
        imageUrl: publicUrl,
        storagePath,
        mimeType: "image/webp",
        updatedAt,
      });
      res.json({
        config,
        reference: config.styles.find((style) => style.id === styleId)?.generationReference,
      });
    } catch (err) {
      if (uploadedPath) await deletePublicObject(uploadedPath).catch(() => undefined);
      handleError(res, err);
    }
  });

  app.delete("/admin/art-styles/:styleId/reference", json, async (req: Request, res: Response) => {
    try {
      const styleId = String(req.params.styleId);
      // Do not delete the immutable object: existing books may still reference it.
      res.json(await clearArtStyleGenerationReference(styleId));
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Page layouts --------------------------------------------------------

  // Add a showcase image for a layout. Body: { base64, mimeType, shape?, side?, alt? }.
  app.post("/admin/layouts/:layoutId/image", json, async (req: Request, res: Response) => {
    try {
      const layoutId = String(req.params.layoutId);
      if (!isKnownLayoutId(layoutId)) {
        res.status(400).json({ error: { message: `Unknown layout "${layoutId}".` } });
        return;
      }
      const { base64, mimeType, shape, side, alt } = (req.body ?? {}) as {
        base64?: string;
        mimeType?: string;
        shape?: string;
        side?: string;
        alt?: string;
      };
      if (!base64 || !mimeType) {
        res.status(400).json({ error: { message: "base64 and mimeType are required." } });
        return;
      }
      const buf = Buffer.from(base64, "base64");
      const { storagePath, publicUrl } = await uploadLayoutImage(layoutId, buf, mimeType);
      const config = await addLayoutExample(layoutId, {
        imageUrl: publicUrl,
        storagePath,
        updatedAt: Date.now(),
        ...(shape === "square" || shape === "landscape" || shape === "portrait" ? { shape } : {}),
        ...(side === "left" || side === "right" || side === "spread" ? { side } : {}),
        ...(alt ? { alt: alt.slice(0, 300) } : {}),
      });
      res.json(config);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete("/admin/layouts/:layoutId/image", json, async (req: Request, res: Response) => {
    try {
      const layoutId = String(req.params.layoutId);
      const storagePath = String((req.body ?? {}).storagePath ?? "");
      if (!storagePath) {
        res.status(400).json({ error: { message: "storagePath is required." } });
        return;
      }
      await deletePublicObject(storagePath);
      res.json(await removeLayoutExample(layoutId, storagePath));
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Reusable image shapes ----------------------------------------------

  // Upload one immutable black/white square SVG. It is sanitized and compiled
  // to one alpha mask; user images are only masked at render time.
  app.post("/admin/image-masks", json, async (req: Request, res: Response) => {
    let uploadedPath: string | undefined;
    try {
      const { base64, mimeType, name } = (req.body ?? {}) as {
        base64?: string;
        mimeType?: string;
        name?: string;
      };
      if (!base64 || mimeType !== "image/svg+xml") {
        res.status(400).json({ error: { message: "Choose an SVG file." } });
        return;
      }
      const cleanName = String(name ?? "").trim().slice(0, 80);
      if (!cleanName) {
        res.status(400).json({ error: { message: "Image shapes need a name." } });
        return;
      }
      const { png, safeInset } = await compileImageMaskSvg(Buffer.from(base64, "base64"));
      const id = randomUUID();
      const uploaded = await uploadImageMask(id, png);
      uploadedPath = uploaded.storagePath;
      const now = Date.now();
      res.json(
        await addImageMask({
          id,
          name: cleanName,
          imageUrl: uploaded.publicUrl,
          storagePath: uploaded.storagePath,
          safeInset,
          createdAt: now,
          updatedAt: now,
        }),
      );
    } catch (err) {
      if (uploadedPath) await deletePublicObject(uploadedPath).catch(() => undefined);
      if (err instanceof ImageMaskValidationError) {
        res.status(400).json({ error: { message: err.message } });
        return;
      }
      handleError(res, err);
    }
  });

  app.patch("/admin/image-masks/:maskId", json, async (req: Request, res: Response) => {
    try {
      const id = String(req.params.maskId);
      const body = (req.body ?? {}) as { name?: unknown; archived?: unknown; starter?: unknown };
      const patch: { name?: string; archived?: boolean; starter?: boolean } = {};
      if (body.name !== undefined) {
        if (typeof body.name !== "string" || !body.name.trim()) {
          res.status(400).json({ error: { message: "Image shapes need a name." } });
          return;
        }
        patch.name = body.name;
      }
      if (body.archived !== undefined) {
        if (typeof body.archived !== "boolean") {
          res.status(400).json({ error: { message: "archived must be true or false." } });
          return;
        }
        patch.archived = body.archived;
      }
      if (body.starter !== undefined) {
        if (typeof body.starter !== "boolean") {
          res.status(400).json({ error: { message: "starter must be true or false." } });
          return;
        }
        patch.starter = body.starter;
      }
      if (patch.name === undefined && patch.archived === undefined && patch.starter === undefined) {
        res.status(400).json({ error: { message: "Nothing to update." } });
        return;
      }
      res.json(await patchImageMask(id, patch));
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Branding (share watermark) ------------------------------------------

  app.get("/admin/branding", async (_req: Request, res: Response) => {
    try {
      res.json(await getBrandingConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  // Save brand identity (name / tagline / colors). Assets are preserved.
  app.put("/admin/branding", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveBrandingInfo(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Upload (replace) a single brand image asset.
  // Body: { slot, base64, mimeType, alt? } where slot is any of BRAND_ASSET_SLOTS
  // (logo/icon/favicon/social image, the default covers, and the permanent
  // backcover logo — see `core/config/branding.ts`).
  app.post("/admin/branding/asset", json, async (req: Request, res: Response) => {
    try {
      const { slot, base64, mimeType, alt } = (req.body ?? {}) as {
        slot?: string;
        base64?: string;
        mimeType?: string;
        alt?: string;
      };
      if (!slot || !BRAND_ASSET_SLOTS.includes(slot as BrandAssetSlot)) {
        res.status(400).json({ error: { message: "A valid asset slot is required." } });
        return;
      }
      if (!base64 || !mimeType) {
        res.status(400).json({ error: { message: "base64 and mimeType are required." } });
        return;
      }
      // The previous asset is NOT deleted — it moves into the slot's version
      // history (see setBrandingAsset) so it can be restored later.
      const current = await getBrandingConfig();
      const existing = current[slot as BrandAssetSlot];
      const buf = Buffer.from(base64, "base64");
      const { storagePath, publicUrl } = await uploadBrandingAsset(slot, buf, mimeType);
      const asset: BrandAsset = { imageUrl: publicUrl, storagePath, updatedAt: Date.now() };
      const nextAlt = typeof alt === "string" ? alt : existing?.alt;
      if (typeof nextAlt === "string") asset.alt = nextAlt;
      // Persist the file's own height÷width so the studio's backcover-logo print
      // guide (and anything else that needs the true shape) doesn't have to
      // re-download the image just to measure it.
      try {
        const meta = await sharp(buf).metadata();
        if (meta.width && meta.height && meta.width > 0) {
          asset.aspect = meta.height / meta.width;
        }
      } catch {
        // SVGs and odd formats sometimes can't be measured — the guide falls
        // back to a default wide shape in that case.
      }
      res.json(await setBrandingAsset(slot as BrandAssetSlot, asset));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Restore a previous version of a slot (makes it current; old current is kept).
  app.post("/admin/branding/asset/restore", json, async (req: Request, res: Response) => {
    try {
      const { slot, storagePath } = (req.body ?? {}) as { slot?: string; storagePath?: string };
      if (!slot || !BRAND_ASSET_SLOTS.includes(slot as BrandAssetSlot) || !storagePath) {
        res.status(400).json({ error: { message: "A valid slot and storagePath are required." } });
        return;
      }
      res.json(await restoreBrandingAsset(slot as BrandAssetSlot, storagePath));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Permanently delete one historical version of a slot (removes the file too).
  app.post("/admin/branding/asset/version/delete", json, async (req: Request, res: Response) => {
    try {
      const { slot, storagePath } = (req.body ?? {}) as { slot?: string; storagePath?: string };
      if (!slot || !BRAND_ASSET_SLOTS.includes(slot as BrandAssetSlot) || !storagePath) {
        res.status(400).json({ error: { message: "A valid slot and storagePath are required." } });
        return;
      }
      await deletePublicObject(storagePath);
      res.json(await deleteBrandingAssetVersion(slot as BrandAssetSlot, storagePath));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Remove the current brand image asset (kept in history, file NOT deleted).
  app.delete("/admin/branding/asset/:slot", async (req: Request, res: Response) => {
    try {
      const slot = String(req.params.slot);
      if (!BRAND_ASSET_SLOTS.includes(slot as BrandAssetSlot)) {
        res.status(400).json({ error: { message: "Unknown asset slot." } });
        return;
      }
      res.json(await setBrandingAsset(slot as BrandAssetSlot, null));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Upload (replace) the share watermark. Body: { base64, mimeType, opacity?, scale? }.
  app.post("/admin/branding/watermark", json, async (req: Request, res: Response) => {
    try {
      const { base64, mimeType, opacity, scale } = (req.body ?? {}) as {
        base64?: string;
        mimeType?: string;
        opacity?: number;
        scale?: number;
      };
      if (!base64 || !mimeType) {
        res.status(400).json({ error: { message: "base64 and mimeType are required." } });
        return;
      }
      // The previous watermark is retained in history (not deleted from storage).
      const current = await getBrandingConfig();
      const buf = Buffer.from(base64, "base64");
      const { storagePath, publicUrl } = await uploadBrandingWatermark(buf, mimeType);
      const config = await setBrandingWatermark({
        imageUrl: publicUrl,
        storagePath,
        opacity: typeof opacity === "number" ? opacity : (current.watermark?.opacity ?? 0.5),
        scale: typeof scale === "number" ? scale : (current.watermark?.scale ?? 0.25),
        updatedAt: Date.now(),
      });
      res.json(config);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Update only the watermark appearance (opacity/scale) without re-uploading.
  app.put("/admin/branding/watermark", json, async (req: Request, res: Response) => {
    try {
      const current = await getBrandingConfig();
      if (!current.watermark) {
        res.status(404).json({ error: { message: "No watermark to update." } });
        return;
      }
      const { opacity, scale } = (req.body ?? {}) as { opacity?: number; scale?: number };
      const config = await setBrandingWatermark({
        ...current.watermark,
        opacity: typeof opacity === "number" ? opacity : current.watermark.opacity,
        scale: typeof scale === "number" ? scale : current.watermark.scale,
        updatedAt: Date.now(),
      });
      res.json(config);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Remove the current watermark (kept in history, file NOT deleted).
  app.delete("/admin/branding/watermark", async (_req: Request, res: Response) => {
    try {
      res.json(await setBrandingWatermark(null));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Restore a previous watermark version by its storage path.
  app.post("/admin/branding/watermark/restore", json, async (req: Request, res: Response) => {
    try {
      const { storagePath } = (req.body ?? {}) as { storagePath?: string };
      if (!storagePath) {
        res.status(400).json({ error: { message: "storagePath is required." } });
        return;
      }
      res.json(await restoreWatermark(storagePath));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Permanently delete one historical watermark version (removes the file too).
  app.post("/admin/branding/watermark/version/delete", json, async (req: Request, res: Response) => {
    try {
      const { storagePath } = (req.body ?? {}) as { storagePath?: string };
      if (!storagePath) {
        res.status(400).json({ error: { message: "storagePath is required." } });
        return;
      }
      await deletePublicObject(storagePath);
      res.json(await deleteWatermarkVersion(storagePath));
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- QR code library (Marketing → QR codes) -------------------------------

  app.get("/admin/qrcodes", async (_req: Request, res: Response) => {
    try {
      res.json(await getQrCodesConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  // Scan counts for the tracked codes, so "is that poster working?" is
  // answerable without exporting anything. Only tracked codes have a number:
  // an untracked code is encoded straight into the image and its scans never
  // touch a server at all, which is the whole reason tracking exists.
  app.get("/admin/qrcodes/scans", async (_req: Request, res: Response) => {
    try {
      const config = await getQrCodesConfig();
      const ids = config.codes.filter((c) => c.tracked).map((c) => c.id);
      res.json({ scans: await qrScanStats(ids) });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Full tracked-QR funnel for Analysis → QR codes. This is intentionally one
  // report endpoint rather than one request per code: identified accounts and
  // coupon redemptions are cross-code scans, and repeating those joins for 200
  // codes would turn one dashboard load into 600 Firestore queries.
  app.get("/admin/qrcodes/analysis", async (req: Request, res: Response) => {
    try {
      const to = Number(req.query.to) || Date.now();
      const from = Number(req.query.from) || to - 30 * 86_400_000;
      res.json(await qrAnalysisReport(from, to));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Everything but `data` falls back to a sane default, so a partial body from
  // an older client still renders something rather than 500ing outright.
  function parseQrCodeSaveInput(body: unknown): QrCodeSaveInput {
    const b = (body ?? {}) as Record<string, unknown>;
    const data = typeof b.data === "string" ? b.data.trim() : "";
    if (!data) throw new Error("Enter a URL or text to encode.");
    const rawLogo = b.logo;
    let logo: QrLogoInput | null = null;
    if (rawLogo && typeof rawLogo === "object") {
      const l = rawLogo as Record<string, unknown>;
      const sizePct = typeof l.sizePct === "number" ? l.sizePct : 0.2;
      const quietPct = typeof l.quietPct === "number" ? l.quietPct : 0.22;
      const quietColor = typeof l.quietColor === "string" && l.quietColor ? l.quietColor : "#ffffff";
      if (l.source === "keep") {
        logo = { source: "keep", sizePct, quietPct, quietColor };
      } else if (l.source === "brandingAsset") {
        if (typeof l.brandingSlot !== "string" || !l.brandingSlot) {
          throw new Error("A branding-asset logo needs a slot to copy from.");
        }
        logo = {
          source: "brandingAsset",
          brandingSlot: l.brandingSlot as BrandAssetSlot,
          sizePct,
          quietPct,
          quietColor,
        };
      } else if (l.source === "upload") {
        if (typeof l.base64 !== "string" || !l.base64 || typeof l.mimeType !== "string" || !l.mimeType) {
          throw new Error("A logo upload needs base64 and mimeType.");
        }
        logo = {
          source: "upload",
          base64: l.base64,
          mimeType: l.mimeType,
          sizePct,
          quietPct,
          quietColor,
        };
      } else {
        throw new Error('A logo needs a valid source ("upload", "brandingAsset", or "keep").');
      }
    }
    return {
      id: typeof b.id === "string" && b.id ? b.id : undefined,
      name: typeof b.name === "string" && b.name.trim() ? b.name.trim() : "Untitled QR code",
      data,
      tracked: b.tracked === true,
      errorCorrectionLevel: (["L", "M", "Q", "H"] as const).includes(
        b.errorCorrectionLevel as "L" | "M" | "Q" | "H",
      )
        ? (b.errorCorrectionLevel as QrCodeSaveInput["errorCorrectionLevel"])
        : "M",
      margin: typeof b.margin === "number" ? b.margin : 4,
      scalePx: typeof b.scalePx === "number" ? b.scalePx : 512,
      colorDark: typeof b.colorDark === "string" ? b.colorDark : "#000000",
      colorLight: typeof b.colorLight === "string" ? b.colorLight : "#ffffff",
      format: b.format === "svg" ? "svg" : "png",
      version: typeof b.version === "number" ? b.version : null,
      maskPattern: typeof b.maskPattern === "number" ? b.maskPattern : null,
      dotsStyle: (QR_DOT_STYLES as readonly string[]).includes(b.dotsStyle as string)
        ? (b.dotsStyle as QrDotStyle)
        : "square",
      cornerSquareStyle: (QR_CORNER_STYLES as readonly string[]).includes(b.cornerSquareStyle as string)
        ? (b.cornerSquareStyle as QrCornerStyle)
        : null,
      cornerDotStyle: (QR_CORNER_STYLES as readonly string[]).includes(b.cornerDotStyle as string)
        ? (b.cornerDotStyle as QrCornerStyle)
        : null,
      logo,
    };
  }

  // Create a new QR code (renders + uploads immediately).
  app.post("/admin/qrcodes", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveQrCode(parseQrCodeSaveInput(req.body)));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Update an existing QR code's options/data and re-render it.
  app.put("/admin/qrcodes/:id", json, async (req: Request, res: Response) => {
    try {
      const input = parseQrCodeSaveInput(req.body);
      res.json(await saveQrCode({ ...input, id: String(req.params.id) }));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Render without saving — powers the live preview as controls change, with
  // no Storage write and no history entry created per keystroke.
  app.post("/admin/qrcodes/preview", json, async (req: Request, res: Response) => {
    try {
      res.json(await previewQrCode(parseQrCodeSaveInput(req.body)));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Delete a QR code entirely — unlike a branding slot, there is nothing left
  // to restore it onto, so its rendered files are cleaned up too.
  app.delete("/admin/qrcodes/:id", async (req: Request, res: Response) => {
    try {
      res.json(await deleteQrCode(String(req.params.id)));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Restore a previous render by its storage path (no re-render — the file
  // already exists).
  app.post("/admin/qrcodes/:id/restore", json, async (req: Request, res: Response) => {
    try {
      const { storagePath } = (req.body ?? {}) as { storagePath?: string };
      if (!storagePath) {
        res.status(400).json({ error: { message: "storagePath is required." } });
        return;
      }
      res.json(await restoreQrCodeVersion(String(req.params.id), storagePath));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Permanently delete one historical render (removes the file too).
  app.post("/admin/qrcodes/:id/version/delete", json, async (req: Request, res: Response) => {
    try {
      const { storagePath } = (req.body ?? {}) as { storagePath?: string };
      if (!storagePath) {
        res.status(400).json({ error: { message: "storagePath is required." } });
        return;
      }
      await deletePublicObject(storagePath);
      res.json(await deleteQrCodeVersion(String(req.params.id), storagePath));
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Landing-page illustrations (inline drag-&-drop editor) --------------

  app.get("/admin/site-images", async (_req: Request, res: Response) => {
    try {
      res.json(await getSiteImagesConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  // Upload (replace) a single landing illustration. Body: { slot, base64, mimeType, alt? }.
  app.post("/admin/site-image", json, async (req: Request, res: Response) => {
    try {
      const { slot, base64, mimeType, alt } = (req.body ?? {}) as {
        slot?: string;
        base64?: string;
        mimeType?: string;
        alt?: string;
      };
      if (!isSiteImageSlot(slot)) {
        res.status(400).json({ error: { message: "A valid image slot is required." } });
        return;
      }
      if (!base64 || !mimeType) {
        res.status(400).json({ error: { message: "base64 and mimeType are required." } });
        return;
      }
      // The previous image is NOT deleted — it moves into the slot's version
      // history (see setSiteImage) so it can be restored later.
      const buf = Buffer.from(base64, "base64");
      const { storagePath, publicUrl } = await uploadSiteImage(slot, buf, mimeType);
      const asset: BrandAsset = { imageUrl: publicUrl, storagePath, updatedAt: Date.now() };
      if (typeof alt === "string") asset.alt = alt;
      res.json(await setSiteImage(slot as SiteImageSlot, asset));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Restore a previous version of a slot (makes it current; old current is kept).
  app.post("/admin/site-image/restore", json, async (req: Request, res: Response) => {
    try {
      const { slot, storagePath } = (req.body ?? {}) as { slot?: string; storagePath?: string };
      if (!isSiteImageSlot(slot) || !storagePath) {
        res.status(400).json({ error: { message: "A valid slot and storagePath are required." } });
        return;
      }
      res.json(await restoreSiteImage(slot as SiteImageSlot, storagePath));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Update the SEO alt text on a slot's active image without re-uploading.
  app.put("/admin/site-image/alt", json, async (req: Request, res: Response) => {
    try {
      const { slot, alt } = (req.body ?? {}) as { slot?: string; alt?: string };
      if (!isSiteImageSlot(slot)) {
        res.status(400).json({ error: { message: "A valid image slot is required." } });
        return;
      }
      res.json(await updateSiteImageAlt(slot as SiteImageSlot, typeof alt === "string" ? alt : ""));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Permanently delete one historical version of a slot (removes the file too).
  app.post("/admin/site-image/version/delete", json, async (req: Request, res: Response) => {
    try {
      const { slot, storagePath } = (req.body ?? {}) as { slot?: string; storagePath?: string };
      if (!isSiteImageSlot(slot) || !storagePath) {
        res.status(400).json({ error: { message: "A valid slot and storagePath are required." } });
        return;
      }
      await deletePublicObject(storagePath);
      res.json(await deleteSiteImageVersion(slot as SiteImageSlot, storagePath));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Remove the current illustration for a slot (kept in history, file NOT deleted).
  app.delete("/admin/site-image/:slot", async (req: Request, res: Response) => {
    try {
      const slot = String(req.params.slot);
      if (!isSiteImageSlot(slot)) {
        res.status(400).json({ error: { message: "Unknown image slot." } });
        return;
      }
      res.json(await setSiteImage(slot as SiteImageSlot, null));
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Catalog pictures ----------------------------------------------------
  //
  // Pictures of what a binding looks like, what a book looks like on a shelf,
  // what a Spark pack looks like — filed under a `scope/id` key rather than on a
  // product record, because one photo of a coil binding serves every coil-bound
  // book and a `book/default` set stands in for any book without its own.
  // Retiring a picture keeps both the record and the file; only the delete route
  // removes anything.

  app.get("/admin/catalog/media", async (_req: Request, res: Response) => {
    try {
      res.json(await getCatalogMediaConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  // Body: { key, base64, mimeType, alt, caption? }.
  app.post("/admin/catalog/media", json, async (req: Request, res: Response) => {
    try {
      const { key, base64, mimeType, alt, caption } = (req.body ?? {}) as {
        key?: string;
        base64?: string;
        mimeType?: string;
        alt?: string;
        caption?: string;
      };
      const parsed = typeof key === "string" ? parseCatalogMediaKey(key) : null;
      if (!parsed) {
        res.status(400).json({ error: { message: "A valid catalog media key is required." } });
        return;
      }
      if (!base64 || !mimeType) {
        res.status(400).json({ error: { message: "base64 and mimeType are required." } });
        return;
      }
      // Customers see these, so a description isn't optional.
      if (!alt?.trim()) {
        res.status(400).json({ error: { message: "Describe the picture (alt text) so it's accessible." } });
        return;
      }
      const buf = Buffer.from(base64, "base64");
      const { storagePath, publicUrl } = await uploadCatalogPhoto(
        parsed.scope,
        parsed.segments,
        buf,
        mimeType,
      );
      res.json(
        await addCatalogPhoto(key as string, {
          imageUrl: publicUrl,
          storagePath,
          alt: alt.trim(),
          ...(typeof caption === "string" ? { caption } : {}),
        }),
      );
    } catch (err) {
      handleError(res, err);
    }
  });

  // Retire / reinstate / retitle / promote. Body: { key, storagePath, ...patch }.
  app.post("/admin/catalog/media/update", json, async (req: Request, res: Response) => {
    try {
      const { key, storagePath, active, alt, caption, makePrimary } = (req.body ?? {}) as {
        key?: string;
        storagePath?: string;
        active?: boolean;
        alt?: string;
        caption?: string;
        makePrimary?: boolean;
      };
      if (!isCatalogMediaKey(key) || !storagePath) {
        res.status(400).json({ error: { message: "A valid key and storagePath are required." } });
        return;
      }
      res.json(await patchCatalogPhoto(key, storagePath, { active, alt, caption, makePrimary }));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Permanently forget a picture AND delete the file. Body: { key, storagePath }.
  app.post("/admin/catalog/media/delete", json, async (req: Request, res: Response) => {
    try {
      const { key, storagePath } = (req.body ?? {}) as { key?: string; storagePath?: string };
      if (!isCatalogMediaKey(key) || !storagePath) {
        res.status(400).json({ error: { message: "A valid key and storagePath are required." } });
        return;
      }
      await deletePublicObject(storagePath);
      res.json(await removeCatalogPhoto(key, storagePath));
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Landing-page copy (inline text editor) ------------------------------

  app.get("/admin/site-content", async (_req: Request, res: Response) => {
    try {
      res.json(await getSiteContentConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  // Set (or clear, with an empty value) a single copy override. Body: { slot, value }.
  app.put("/admin/site-content", json, async (req: Request, res: Response) => {
    try {
      const { slot, value } = (req.body ?? {}) as { slot?: string; value?: string };
      if (!isKnownTextSlot(slot)) {
        res.status(400).json({ error: { message: "Unknown text slot." } });
        return;
      }
      res.json(await setSiteText(slot, typeof value === "string" ? value : null));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Reset a copy override back to the code default.
  app.delete("/admin/site-content/:slot", async (req: Request, res: Response) => {
    try {
      const slot = String(req.params.slot);
      if (!isKnownTextSlot(slot)) {
        res.status(400).json({ error: { message: "Unknown text slot." } });
        return;
      }
      res.json(await setSiteText(slot, null));
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Customer stories (landing-page quotes) ------------------------------

  // Full admin record incl. drafts + consent/source notes (never public).
  app.get("/admin/customer-stories", async (_req: Request, res: Response) => {
    try {
      res.json(await getCustomerStoriesConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  // Replace the list. The backend re-derives the public (published-only) doc and
  // refuses to publish a story without recorded consent, a quote and an author.
  app.put("/admin/customer-stories", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveCustomerStoriesConfig(req.body, (req as AuthedRequest).uid));
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Pricing settings (catalog-wide economics) ---------------------------

  app.get("/admin/config/pricing-settings", async (_req, res) => {
    try {
      res.json(await getPricingSettings());
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/pricing-settings", json, async (req: Request, res: Response) => {
    try {
      const saved = await savePricingSettings(req.body);
      // Currencies / tax / rounding change resolved storefront prices.
      await reprojectPublicProducts();
      // Memberships follow the same per-currency tax behavior: a change mints
      // new Stripe prices. A failure here doesn't undo the save; the Plans tab
      // shows the drift and its Sync button retries.
      const planSync = await resyncPlansWithTaxDrift(saved);
      if (planSync.synced.length || planSync.failed.length) await refreshProductsForPlans();
      res.json({ ...saved, planSync });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Product catalog ------------------------------------------------------

  app.get("/admin/config/products", async (_req, res) => {
    try {
      res.json(await getProductsConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  // Replace the whole catalog (used for reordering / bulk edits).
  app.put("/admin/config/products", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveProductsConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Create or update a single product.
  app.post("/admin/config/products", json, async (req: AuthedRequest, res: Response) => {
    try {
      res.json(await upsertProduct(req.body, req.uid));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Seed the catalog from the curated provider catalog (idempotent by SKU).
  app.post("/admin/config/products/seed", json, async (_req: Request, res: Response) => {
    try {
      res.json(await seedProducts());
    } catch (err) {
      handleError(res, err);
    }
  });

  // Verify SKUs against a provider environment (defaults to the active one) and
  // persist the per-env verdicts. `?id=` limits it to one product.
  // Verifying LIVE while still serving sandbox is the point: it's how you prove
  // the catalog is ready before flipping.
  app.post("/admin/config/products/verify", json, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as { env?: string; id?: string };
      const env: FulfillmentEnv = body.env === "live" ? "live" : body.env === "sandbox" ? "sandbox" : activeEnv();
      res.json(await verifyCatalog(env, body.id?.trim() || undefined));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Ask the provider whether an assembled SKU exists (and what page counts it
  // takes). Backs the SKU builder; answers accumulate in the learned matrix.
  app.post("/admin/print/sku/check", json, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as { sku?: string; pages?: number; env?: string; refresh?: boolean };
      if (!body.sku?.trim()) {
        res.status(400).json({ error: { message: "sku is required." } });
        return;
      }
      const env: FulfillmentEnv = body.env === "live" ? "live" : body.env === "sandbox" ? "sandbox" : activeEnv();
      res.json(await checkSku({ env, sku: body.sku, pages: body.pages, refresh: body.refresh }));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get("/admin/print/sku/matrix", async (_req: Request, res: Response) => {
    try {
      res.json({ entries: Object.values(await readSkuMatrix()) });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Derive the cost table + shipping fallback from real provider quotes instead
  // of hand-entry. Persists only when the fit is trustworthy.
  app.post("/admin/config/products/:id/calibrate", json, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as { env?: string };
      const env: FulfillmentEnv = body.env === "live" ? "live" : body.env === "sandbox" ? "sandbox" : activeEnv();
      res.json(await calibrateAndSave(String(req.params.id), env));
    } catch (err) {
      handleError(res, err);
    }
  });

  // The same measurement across the whole catalog. Overwrites cost tables, so
  // the UI confirms first; failures are reported per product and write nothing.
  app.post("/admin/config/products/calibrate", json, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as { env?: string; id?: string };
      const env: FulfillmentEnv = body.env === "live" ? "live" : body.env === "sandbox" ? "sandbox" : activeEnv();
      res.json(await calibrateCatalog(env, body.id?.trim() || undefined));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete("/admin/config/products/:id", async (req: Request, res: Response) => {
    try {
      res.json(await deleteProduct(String(req.params.id)));
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Sparks economy -------------------------------------------------------

  app.get("/admin/config/sparks", async (_req, res) => {
    try {
      res.json(await getSparksConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/sparks", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveSparksConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  // The fair-price guarantee's record: every finished job's charge against its
  // real cost, for the Sparks tab's guarantee card.
  app.get("/admin/sparks/price-checks", async (req: Request, res: Response) => {
    try {
      const days = Number(req.query.days);
      res.json({ checks: await listPriceChecks({ days: Number.isFinite(days) ? days : 30 }) });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Drop samples from the cost window: a group's outliers, everything before
  // a date, or the whole group. The estimate re-prices from what is left.
  app.post("/admin/sparks/cost-window/prune", json, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const keys = Array.isArray(body.keys) ? body.keys.filter((k): k is string => typeof k === "string") : [];
      if (keys.length === 0 || keys.length > 200) {
        res.status(400).json({ error: { message: "Name the cost groups to prune." } });
        return;
      }
      const before = typeof body.before === "number" && Number.isFinite(body.before) ? body.before : undefined;
      const aboveUsd = typeof body.aboveUsd === "number" && Number.isFinite(body.aboveUsd) ? body.aboveUsd : undefined;
      const result = await pruneImageCostStats({ keys, before, aboveUsd });
      console.info("[admin] cost window pruned", { groups: keys.length, before, aboveUsd, removed: result.removed });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Referral program -----------------------------------------------------

  app.get("/admin/config/referral", async (_req, res) => {
    try {
      res.json(await getReferralConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/referral", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveReferralConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Selling markets ------------------------------------------------------

  // Which countries we ship to. Seeded on first read so the table opens showing
  // the markets the storefront is already serving rather than an empty list
  // that reads as "we sell nowhere".
  app.get("/admin/config/markets", async (_req, res) => {
    try {
      // Reads must not publish seed markets. Missing configuration is returned
      // as an empty, fail-closed registry; seeding belongs in an explicit
      // migration/write path.
      res.json(await getMarketsConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/markets", json, async (req: Request, res: Response) => {
    try {
      const config = await saveMarketsConfig(req.body, (req as AuthedRequest).uid);
      // Opening or closing a market changes which destinations every product
      // can reach, and so the shipping rates the storefront publishes. Without
      // this the public projection keeps advertising the old country list.
      await reprojectPublicProducts();
      res.json(config);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Ask the print provider what it ships where. One request per country, so
  // this runs for minutes; it resumes rather than restarting, since only the
  // countries left `unknown` by a throttled run are re-probed.
  app.post("/admin/markets/sweep", async (req: Request, res: Response) => {
    try {
      // Coverage is a fact about the provider, so any verified SKU will do —
      // the shared runner defaults to the first the catalog has rather than
      // making the admin choose one to answer a question that doesn't depend
      // on it.
      const result = await runMarketSweep({
        force: req.query.force === "1",
        sku: typeof req.query.sku === "string" ? req.query.sku : undefined,
      });
      await reprojectPublicProducts();
      res.json({
        capability: result.config,
        probed: result.probed,
        available: result.available,
        refused: result.refused,
        unknown: result.unknown,
        throttled: result.throttled,
        ...(result.message ? { message: result.message } : {}),
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Ask the printer what it will make for each FORMAT in each open market.
  // Bounded to active formats × enabled markets, so it's tens of requests
  // rather than the country sweep's hundreds; like that one it resumes instead
  // of restarting, re-probing only the cells left `unknown`.
  app.post("/admin/markets/formats/sweep", async (req: Request, res: Response) => {
    try {
      const result = await runProductSweep({ force: req.query.force === "1" });
      // Coverage feeds the published rate table, and the storefront reads only
      // the projection — skip this and it keeps offering speeds the printer
      // was just observed not to run for that book.
      await reprojectPublicProducts();
      res.json({
        capability: result.config,
        formats: result.formats,
        probed: result.probed,
        available: result.available,
        refused: result.refused,
        unknown: result.unknown,
        throttled: result.throttled,
        ...(result.message ? { message: result.message } : {}),
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Where each open market stands: sellable products, what the provider refused,
  // and which markets still have gaps the scheduled onboarding job will fill.
  // Pure reads of stored evidence, so it's cheap enough to poll after a save.
  app.get("/admin/markets/onboarding", async (_req, res) => {
    try {
      const registry = await getMarketRegistry();
      const [markets, pending] = await Promise.all([
        describeMarkets(enabledMarkets(registry)),
        findMarketsNeedingOnboarding(),
      ]);
      res.json({ markets, pending });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Make one open market actually sellable: probe the provider, measure
  // per-format shipping, republish the catalog, report per product. One country
  // per call so the work stays inside the request timeout however many markets
  // were opened at once; the client calls it for each country it just opened.
  app.post("/admin/markets/:country/onboard", async (req: Request, res: Response) => {
    try {
      res.json(await onboardMarket(String(req.params.country)));
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Shipping policy ------------------------------------------------------

  // How shipping is sold catalog-wide. Missing data normalizes to the default,
  // but a read never writes: read-only admins must not mutate configuration and
  // a GET must not fail because a seed write is unavailable.
  app.get("/admin/config/shipping", async (_req, res) => {
    try {
      res.json(await getShippingSettings());
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/shipping", json, async (req: AuthedRequest, res: Response) => {
    try {
      const config = await saveShippingSettings(req.body, req.uid);
      // This policy has no public mirror by design — the storefront reads the
      // rates baked into the product projection. So the save is only half done
      // until the catalog is re-projected; skip it and the customer keeps being
      // offered the speeds and prices of the previous policy.
      await reprojectPublicProducts();
      res.json(config);
    } catch (err) {
      handleError(res, err);
    }
  });

  // What the save above would do, without doing it. Runs the real projection
  // against the candidate policy and diffs it, so the answer is the outcome
  // rather than a model of it.
  app.post("/admin/config/shipping/preview", json, async (req: Request, res: Response) => {
    try {
      const [products, settings, registry, current, capability, productCapability] = await Promise.all([
        getProductsConfig(),
        getPricingSettings(),
        getMarketRegistry(),
        getShippingSettings(),
        getMarketCapability(),
        getProductCapability(),
      ]);
      res.json(
        previewShippingChange({
          products: products.products,
          settings,
          registry,
          current,
          candidate: normalizeShippingSettings(req.body),
          capability: new Map(capability.countries.map((c) => [c.country, c])),
          capabilityFor: (sku) =>
            capabilityForFormat(capability, productCapability, activeEnv(), sku),
        }),
      );
    } catch (err) {
      handleError(res, err);
    }
  });

  // Rebuild the public projection from whatever the private documents currently
  // say. Every write that affects it already does this, so needing it means
  // something got out of step — a partial failure, a document edited in the
  // Firebase console, or a deploy that changed how the projection is built.
  // It's cheap and idempotent, which is what makes it a safe button rather than
  // an operation to think about.
  app.post("/admin/config/products/reproject", async (_req, res) => {
    try {
      await reprojectPublicProducts();
      res.json({ ok: true, projectedAt: Date.now() });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Affiliate program ----------------------------------------------------

  // Which purchase kinds each Rewardful campaign may pay a commission on. Rates,
  // caps and payouts are Rewardful's; this is the one part it can't express.
  app.get("/admin/config/affiliates", async (_req, res) => {
    try {
      res.json(await getAffiliateConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/affiliates", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveAffiliateConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  // The funnel report. Defaults to the last 30 days, which is what the dashboard
  // opens on.
  app.get("/admin/referrals/stats", async (req: Request, res: Response) => {
    try {
      const to = Number(req.query.to) || Date.now();
      const from = Number(req.query.from) || to - 30 * 86_400_000;
      res.json(await referralStatsSummary(from, to));
    } catch (err) {
      handleError(res, err);
    }
  });

  // The abuse lever: void an invitation and reverse whatever it paid out.
  app.post("/admin/referrals/invitations/:id/block", json, async (req: Request, res: Response) => {
    try {
      const reason = typeof req.body?.reason === "string" ? req.body.reason.slice(0, 200) : "blocked by admin";
      await blockInvitation(String(req.params.id), reason);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  // The held-payout queue's two verdicts. A reward parked by the lifetime cap or
  // the daily budget is waiting on a human decision, so both of them have to be
  // reachable — otherwise "held for review" is just a slower "lost".
  app.post("/admin/referrals/rewards/:id/release", json, async (req: Request, res: Response) => {
    try {
      const outcome = await releaseReward(String(req.params.id));
      if (outcome === "not_found") {
        res.status(404).json({ error: { message: "That reward no longer exists." } });
        return;
      }
      if (outcome === "not_held") {
        res.status(400).json({ error: { message: "That reward isn't waiting for review." } });
        return;
      }
      res.json({ ok: outcome === "granted", outcome });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/admin/referrals/rewards/:id/decline", json, async (req: Request, res: Response) => {
    try {
      const reason = typeof req.body?.reason === "string" ? req.body.reason.slice(0, 200) : "declined by admin";
      const outcome = await voidHeldReward(String(req.params.id), reason);
      if (outcome === "not_found") {
        res.status(404).json({ error: { message: "That reward no longer exists." } });
        return;
      }
      if (outcome === "not_held") {
        res.status(400).json({ error: { message: "That reward isn't waiting for review." } });
        return;
      }
      res.json({ ok: true, outcome });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Misconfiguration emergency: void every still-unaccepted invitation so the
  // frozen (wrong) terms stop being claimable. Accepted ones stay honored.
  app.post("/admin/referrals/void-unaccepted", json, async (req: Request, res: Response) => {
    try {
      const reason =
        typeof req.body?.reason === "string" ? req.body.reason.slice(0, 200) : "voided by admin";
      const voided = await voidUnacceptedInvitations(reason);
      res.json({ ok: true, voided });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Marketing SEO (landing-page metadata + structured data) -------------

  app.get("/admin/config/seo", async (_req, res) => {
    try {
      res.json(await getSeoConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/seo", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveSeoConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Email (system + marketing) ------------------------------------------

  app.get("/admin/config/email", async (_req, res) => {
    try {
      res.json({ config: await getEmailConfig(), configured: emailConfigured() });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/email", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveEmailConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Send a template (with its built-in sample vars) to a test recipient — the
  // admin's own email by default. Bypasses the enabled/cap checks.
  app.post("/admin/email/test", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { templateId, to } = (req.body ?? {}) as { templateId?: string; to?: string };
      if (!isEmailTemplateId(templateId)) {
        res.status(400).json({ error: { message: "A valid templateId is required." } });
        return;
      }
      const recipient = (typeof to === "string" && to.trim()) || req.authToken?.email || "";
      if (!recipient) {
        res.status(400).json({ error: { message: "No recipient email available." } });
        return;
      }
      const result = await sendTemplatedEmail({
        templateId,
        to: recipient,
        vars: EMAIL_TEMPLATE_REGISTRY[templateId].sample,
        isTest: true,
      });
      if (!result.ok) {
        res.status(502).json({
          error: {
            message:
              result.skipped === "not_configured"
                ? "Email isn't configured — set the ZEPTOMAIL_TOKEN secret first."
                : (result.error ?? "Test send failed."),
          },
        });
        return;
      }
      res.json({ ok: true, to: recipient });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Slack notifications --------------------------------------------------

  app.put("/admin/config/slack", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveSlackConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  // Post a real test notification to a channel to verify the webhook is wired.
  // Bypasses the emulator guard, per-message toggles, and idempotency markers.
  app.post("/admin/slack/test", json, async (req: AuthedRequest, res: Response) => {
    try {
      const channel = ((req.body ?? {}) as { channel?: string }).channel;
      const target: SlackChannel = isSlackChannel(channel) ? channel : "growth";
      const who = req.authToken?.email ?? req.uid ?? "an admin";
      const result = await notifySlack({
        channel: target,
        force: true,
        text: `🔔 Test notification — Slack is wired up correctly (sent from the admin dashboard by ${who}).`,
      });
      if (!result.sent) {
        res.status(502).json({
          error: {
            message:
              result.reason === "not_configured"
                ? `No webhook is configured for #${target}. Set the ${CHANNEL_WEBHOOK_SECRET[target]} secret and deploy.`
                : `Slack test failed (${result.reason}).`,
          },
        });
        return;
      }
      res.json({ ok: true, channel: target });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Expose the message registry so the admin UI can render toggles without
  // duplicating the catalogue (labels/descriptions/channels live in one place).
  app.get("/admin/config/slack", async (_req, res) => {
    try {
      res.json({ config: await getSlackConfig(), registry: SLACK_MESSAGE_REGISTRY });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Legal documents ------------------------------------------------------

  app.get("/admin/config/legal", async (_req, res) => {
    try {
      res.json(await getLegalConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/legal", json, async (req: Request, res: Response) => {
    try {
      const saved = await saveLegalConfig(req.body);
      // Business details are filled into every hosted text: refresh them all.
      await triggerRevalidate([
        "/legal",
        ...saved.links.filter((l) => l.source === "page").map((l) => legalPagePath(l)),
      ]);
      res.json(saved);
    } catch (err) {
      handleError(res, err);
    }
  });

  /**
   * Notify every user by email about a material change to a legal document.
   * A deliberate bulk send — sends the `policy_update` transactional template to
   * all accounts, deduped per uid + policy + version so re-triggering is safe.
   * Body: { role } (a well-known legal role, e.g. "privacy" | "terms").
   */
  app.post("/admin/legal/notify", json, async (req: Request, res: Response) => {
    try {
      const role = ((req.body ?? {}) as { role?: string }).role as LegalRole | undefined;
      const config = await getLegalConfig();
      const link = role ? legalLinkByRole(config, role) : undefined;
      if (!link) {
        res.status(400).json({ error: { message: "Unknown or unset legal document." } });
        return;
      }
      if (!isLegalLinkPublished(config, link)) {
        res.status(400).json({ error: { message: "This document has no text or URL yet — publish it before notifying users." } });
        return;
      }
      const origin = (process.env.PUBLIC_APP_URL ?? "").replace(/\/+$/, "");
      const documentUrl = legalAbsoluteUrl(config, link, origin);
      if (!/^https?:\/\//.test(documentUrl)) {
        res.status(400).json({ error: { message: "PUBLIC_APP_URL is not set, so the document link can't be built for the email." } });
        return;
      }

      let recipients = 0;
      let sent = 0;
      let pageToken: string | undefined;
      do {
        const page = await getAuth().listUsers(1000, pageToken);
        for (const user of page.users) {
          const email = user.email;
          // Real, non-anonymous accounts with an email only.
          if (!email || (user.providerData ?? []).length === 0) continue;
          recipients++;
          const result = await sendTemplatedEmail({
            templateId: "policy_update",
            to: email,
            vars: {
              name: user.displayName ?? undefined,
              policyName: link.label,
              effectiveDate: link.effectiveDate || undefined,
              documentUrl,
            },
            // Once per user per policy version.
            dedupeKey: `${link.id}_v${link.version}_${user.uid}`,
          });
          if (result.ok && result.skipped !== "duplicate") sent++;
        }
        pageToken = page.pageToken;
      } while (pageToken);

      res.json({ ok: true, recipients, sent, policy: link.label, version: link.version });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Cookie consent -------------------------------------------------------

  app.get("/admin/config/cookies", async (_req, res) => {
    try {
      res.json(await getCookieConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/cookies", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveCookieConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Marketing announcements -----------------------------------------------

  app.get("/admin/config/announcements", async (_req, res) => {
    try {
      res.json(await getAnnouncementsConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/announcements", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveAnnouncementsConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Marketing campaigns ---------------------------------------------------

  app.get("/admin/config/campaigns", async (_req, res) => {
    try {
      res.json(await getCampaignsConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/campaigns", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveCampaignsConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  /**
   * Project a campaign over real accounts before it ships. Takes the campaign in
   * the request body rather than an id, so a DRAFT the admin is still editing can
   * be costed — which is the only moment the number is any use.
   */
  app.post("/admin/campaigns/simulate", json, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const config = normalizeCampaignsConfig({ version: 1, enabled: true, campaigns: [body.campaign] });
      const campaign = config.campaigns[0];
      if (!campaign) {
        res.status(400).json({ error: { message: "A campaign is required." } });
        return;
      }
      const event = (body.event ?? {}) as Record<string, unknown>;
      res.json(
        await simulateCampaign(campaign, {
          trigger: (event.trigger as CampaignTrigger) ?? "purchase",
          itemType: event.itemType as DiscountItemType | undefined,
          amount: typeof event.amount === "number" ? event.amount : undefined,
          projectId: typeof event.projectId === "string" ? event.projectId : undefined,
        }),
      );
    } catch (err) {
      handleError(res, err);
    }
  });

  /** The daily series + derived lift for one campaign. */
  app.get("/admin/campaigns/:id/report", async (req: Request, res: Response) => {
    try {
      const to = Number(req.query.to) || Date.now();
      const from = Number(req.query.from) || to - 30 * 86_400_000;
      res.json(await campaignReport(req.params.id, from, to));
    } catch (err) {
      handleError(res, err);
    }
  });

  /** Payouts waiting on a human decision, oldest first. */
  app.get("/admin/campaigns/held", async (_req, res) => {
    try {
      const [review, stuck] = await Promise.all([
        listRedemptionsByStatus("review", 100),
        listRedemptionsByStatus("pending", 100),
      ]);
      // A `pending` redemption is normal for the second between claim and
      // delivery; only one that STAYED that way is actually stuck.
      const cutoff = Date.now() - 5 * 60_000;
      const queue = [...review, ...stuck.filter((r) => r.createdAt < cutoff)].sort(
        (a, b) => a.createdAt - b.createdAt,
      );
      // Emails are resolved for the queue only. Whoever is deciding needs to see
      // who they're paying, and the queue is bounded at 200 by the query above.
      const held: HeldRedemptionView[] = await Promise.all(
        queue.map(async (r) => ({
          id: r.id,
          campaignId: r.campaignId,
          campaignName: r.campaignName,
          ruleId: r.ruleId,
          uid: r.uid,
          email: (await recipientForUid(r.uid)).email,
          status: r.status,
          summary: r.summary,
          unlocks: r.unlocks,
          cost: r.cost,
          sparks: r.sparks,
          createdAt: r.createdAt,
          note: r.note,
        })),
      );
      res.json({ held });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/admin/campaigns/redemptions/:id/release", json, async (req: Request, res: Response) => {
    try {
      res.json({ outcome: await releaseRedemption(req.params.id) });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/admin/campaigns/redemptions/:id/void", json, async (req: Request, res: Response) => {
    try {
      const reason = String((req.body as { reason?: unknown })?.reason ?? "").slice(0, 500);
      res.json({ outcome: await voidRedemption(req.params.id, reason || "no reason given") });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Profiling surveys -----------------------------------------------------

  app.get("/admin/config/surveys", async (_req, res) => {
    try {
      res.json(await getSurveysConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put("/admin/config/surveys", json, async (req: Request, res: Response) => {
    try {
      res.json(await saveSurveysConfig(req.body));
    } catch (err) {
      handleError(res, err);
    }
  });

  /**
   * Answers cross-tabulated against lifetime revenue — one survey, or all of them.
   *
   * Every report in one response because there are at most a handful of surveys
   * and the analysis tab shows them together; a per-survey round trip would just
   * re-scan the same cached payment table each time.
   */
  // `?country=DE` (or `??` for unknown) and `?days=90` narrow every report the
  // same way, so the headline numbers and the charts describe the same people.
  const reportFilter = (req: Request): ReportFilter => {
    const country = typeof req.query.country === "string" ? req.query.country.trim() : "";
    const days = Number(req.query.days);
    return {
      country: /^([A-Za-z]{2}|\?\?)$/.test(country) ? country.toUpperCase() : null,
      days: Number.isFinite(days) && days > 0 ? Math.min(3650, Math.round(days)) : null,
    };
  };

  app.get("/admin/surveys/report", async (req: Request, res: Response) => {
    try {
      const id = typeof req.query.surveyId === "string" ? req.query.surveyId : "";
      const filter = reportFilter(req);
      if (id) {
        const report = await surveyReport(id, filter);
        res.json({ reports: report ? [report] : [] });
        return;
      }
      res.json({ reports: await surveyReports(filter) });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get("/admin/surveys/export", async (req: Request, res: Response) => {
    try {
      const id = typeof req.query.surveyId === "string" ? req.query.surveyId : "";
      const csv = id ? await surveyCsv(id, reportFilter(req)) : null;
      if (csv === null) {
        res.status(404).json({ error: { message: "No such survey." } });
        return;
      }
      const name = `survey-${id.replace(/[^A-Za-z0-9_-]/g, "_")}-${new Date().toISOString().slice(0, 10)}.csv`;
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
      res.setHeader("Cache-Control", "no-store");
      res.send(csv);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Send a sample contact-form message to the configured contact inbox — proves
  // the whole delivery chain (sender identity → ZeptoMail → inbox) end to end.
  app.post("/admin/contact/test", json, async (_req: Request, res: Response) => {
    try {
      const config = await getEmailConfig();
      const recipient = config.global.contactRecipient || config.global.supportEmail;
      if (!recipient) {
        res.status(400).json({ error: { message: "Set a contact recipient first." } });
        return;
      }
      const result = await sendTemplatedEmail({
        templateId: "contact_form",
        to: recipient,
        replyTo: config.senders.replyTo || undefined,
        isTest: true,
        vars: EMAIL_TEMPLATE_REGISTRY.contact_form.sample,
      });
      if (!result.ok) {
        res
          .status(500)
          .json({ error: { message: result.error ?? "Test send failed — check email setup." } });
        return;
      }
      res.json({ ok: true, recipient });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---- Subscription plans (admin-configured, Stripe-synced) ----------------

  app.get("/admin/config/plans", async (_req, res) => {
    try {
      res.json(await getPlansConfig());
    } catch (err) {
      handleError(res, err);
    }
  });

  // Replace the whole plans config (reorder / bulk edits; no Stripe sync).
  app.put("/admin/config/plans", json, async (req: Request, res: Response) => {
    try {
      const saved = await savePlansConfig(req.body);
      await refreshProductsForPlans();
      res.json(saved);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Create or update a single plan, reconciling it into Stripe (product+prices).
  app.post("/admin/config/plans", json, async (req: AuthedRequest, res: Response) => {
    try {
      const saved = await upsertPlan(req.body, req.uid);
      await refreshProductsForPlans();
      res.json(saved);
    } catch (err) {
      // Partly synced: what did change in Stripe was saved, so re-project too.
      if (err instanceof PlanSyncError) await refreshProductsForPlans();
      handleError(res, err);
    }
  });

  app.delete("/admin/config/plans/:id", async (req: Request, res: Response) => {
    try {
      const saved = await deletePlan(String(req.params.id));
      await refreshProductsForPlans();
      res.json(saved);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Re-sync every plan to Stripe (drift repair / "Sync now"). Returns the
  // config. `env` (optional; "sandbox" | "live") targets a SPECIFIC Stripe
  // environment regardless of which one the sandbox↔live toggle currently has
  // active — this is how you create live prices before flipping to live (the
  // same "prove it before you switch" pattern as `/admin/config/products/verify`).
  app.post("/admin/config/plans/sync", json, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as { env?: string };
      const targetEnv: BillingEnv | undefined =
        body.env === "live" ? "live" : body.env === "sandbox" ? "sandbox" : undefined;
      const saved = await syncAllPlansToStripe(targetEnv);
      await refreshProductsForPlans();
      res.json(saved);
    } catch (err) {
      if (err instanceof PlanSyncError) await refreshProductsForPlans();
      handleError(res, err);
    }
  });

  // Live margin preview for one product + scenario. Fetches a real provider
  // quote when the product is provider-live so the admin sees true economics.
  // Body: { product, scenario: { pages, copies, currency, country, region? } }.
  app.post("/admin/config/products/margin-preview", json, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        product?: ProductDefinition;
        scenario?: {
          pages: number;
          copies: number;
          currency: string;
          country?: string;
          region?: string;
          variant?: unknown;
        };
      };
      const product = body.product;
      const sc = body.scenario;
      if (!product || !sc) {
        res.status(400).json({ error: { message: "product and scenario are required." } });
        return;
      }

      const [settings, shippingSettings] = await Promise.all([
        getPricingSettings(),
        getShippingSettings(),
      ]);
      // Variants change both sides of the preview: a different SKU to quote, and
      // a different sticker. Quoting the base while pricing a variant would show
      // a margin no order can produce.
      const variant = coerceVariantSelection(sc.variant) ?? undefined;
      // Same resolver checkout uses, so the preview can never drift from what a
      // customer is actually charged against. No shippingMethod is pinned here:
      // an admin preview wants the cheapest available tier.
      const live = await fetchLiveCost({
        product,
        settings,
        sku: variant ? (skuForVariant(product.provider.sku, variant) ?? undefined) : undefined,
        pages: sc.pages,
        copies: Math.max(1, sc.copies),
        destinationCountry: sc.country || "US",
        destinationState: sc.region,
      });

      const breakdown = computeMargin(
        product,
        {
          currency: sc.currency,
          pages: sc.pages,
          copies: sc.copies,
          variant,
          liveUnitCost: live.unitCost,
          liveShippingCost: live.shippingCost,
          // Named so that, if the live quote came back empty, the preview falls
          // back to the row measured for the country the admin actually asked
          // about rather than to no row at all.
          destinationCountry: sc.country || "US",
        },
        settings,
        shippingSettings,
      );
      res.json({
        breakdown,
        live: productionCostSource(product, live) === "live",
        quoteError: live.error,
      });
    } catch (err) {
      handleError(res, err);
    }
  });
}
