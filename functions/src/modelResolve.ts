/**
 * Server-authoritative model resolution. Both the synchronous AI endpoints and
 * the background worker resolve `action → model` from the admin
 * `appConfig/models` document here, so the client can never choose (or escalate
 * to) a more expensive model.
 */
import { serverConfig } from "./config";
import { getModelConfig } from "./appConfig";
import { ALL_PROVIDERS } from "../../books-frontend/src/core/providers";
import {
  CUSTOMER_IMAGE_TIER,
  resolveBoundImageModel,
  resolveDecisionModel,
  resolveTextModel,
  TEXT_SPEEDS,
  type DecisionResolution,
  type ImageTier,
} from "../../books-frontend/src/core/config/modelConfig";
import type { DecisionActionId, ImageActionId, TextActionId } from "../../books-frontend/src/core/ai/actions";
import type { ResolvedModels } from "../../books-frontend/src/core/models/registry";
import type { ProviderId } from "../../books-frontend/src/core/config/options";
import type { ModelSelection } from "../../books-frontend/src/core/types";

export class ServiceUnavailable extends Error {}

const UNAVAILABLE = "AI generation isn't available right now. It's being set up on the server.";

/**
 * The tier a customer request renders at. The request fields remain accepted so
 * stale clients and historical job documents keep working, but they cannot
 * lower the finished-art quality bar. Guests are limited through Sparks rather
 * than receiving visibly worse illustrations.
 */
export function requireTier(_rawTier: unknown, _guest: boolean): ImageTier {
  return CUSTOMER_IMAGE_TIER;
}

export function availability(): Record<ProviderId, boolean> {
  const cfg = serverConfig();
  return { openai: Boolean(cfg.openaiApiKey), google: Boolean(cfg.googleApiKey) };
}

export function apiKeyFor(provider: ProviderId): string {
  const cfg = serverConfig();
  const key = provider === "openai" ? cfg.openaiApiKey : cfg.googleApiKey;
  if (!key) throw new ServiceUnavailable(`The ${provider} provider is not configured on the server.`);
  return key;
}

export async function resolveTextAction(action: TextActionId): Promise<ModelSelection> {
  const cfg = await getModelConfig();
  const a = availability();
  const m = resolveTextModel(cfg, action, (p) => a[p]);
  if (!m) throw new ServiceUnavailable(UNAVAILABLE);
  return m;
}

/**
 * A decision action's decision model, or why it has none. Never throws for a
 * missing model: the action then answers with its fallback LLM.
 */
export async function resolveDecisionAction(action: DecisionActionId): Promise<DecisionResolution> {
  const cfg = await getModelConfig();
  const a = availability();
  return resolveDecisionModel(cfg, action, (p) => a[p]);
}

/**
 * A cheap text model for utility tasks like cost extraction. Prefers Google's
 * "fast" slot, then any filled text slot on an available provider. Independent
 * of action bindings so it works even before bindings are fully configured.
 * Returns every candidate in that order, so a utility task can move on when one
 * model is overloaded (a provider 503 "high demand").
 */
export async function resolveSuggestionModels(): Promise<ModelSelection[]> {
  const cfg = await getModelConfig();
  const a = availability();
  const out: ModelSelection[] = [];
  const add = (provider: ProviderId, id: string | undefined) => {
    const trimmed = id?.trim();
    if (!trimmed || !a[provider]) return;
    if (out.some((m) => m.provider === provider && m.id === trimmed)) return;
    out.push({ provider, id: trimmed });
  };
  add("google", cfg.slots.text.google?.fast);
  // Speed first, across providers: a fallback should be another quick model,
  // not a slow reasoning one.
  for (const s of TEXT_SPEEDS) {
    for (const p of ALL_PROVIDERS) add(p, cfg.slots.text[p]?.[s]);
  }
  if (out.length === 0) throw new ServiceUnavailable(UNAVAILABLE);
  return out;
}

/**
 * Build the `ResolvedModels` used by the image pipelines. `imageAction` selects
 * the primary image model (page vs cover); anchor sheets always use
 * `anchorImage`; `localize` provides the vision text model for in-place edits.
 */
export async function resolveImageModels(
  imageAction: ImageActionId,
  tier: ImageTier,
): Promise<ResolvedModels> {
  const cfg = await getModelConfig();
  const a = availability();
  const avail = (p: ProviderId) => a[p];
  const image = resolveBoundImageModel(cfg, imageAction, tier, avail);
  const anchor = resolveBoundImageModel(cfg, "anchorImage", tier, avail);
  if (!image || !anchor) throw new ServiceUnavailable(UNAVAILABLE);
  const text = resolveTextModel(cfg, "localize", avail) ?? { provider: image.provider, id: image.id };
  const binding = resolveTextModel(cfg, "bindingPass", avail) ?? text;
  const intent = resolveTextModel(cfg, "editIntent", avail) ?? text;
  return { textModel: text, imageModel: image, anchorImageModel: anchor, bindingModel: binding, intentModel: intent };
}
