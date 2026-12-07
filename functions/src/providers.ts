/**
 * Reports which AI providers the server has keys for — and their model lists —
 * so the frontend can drive its model selection without ever holding a key or
 * talking to a provider directly.
 */
import "./providerHttp";
import type { Express, Request, Response } from "express";
import { serverConfig } from "./config";
import { getTextProvider } from "../../books-frontend/src/core/providers";
import type { ProviderId } from "../../books-frontend/src/core/config/options";
import type { RawModel } from "../../books-frontend/src/core/providers/types";
import { activeModels, type ModelConfig } from "../../books-frontend/src/core/config/modelConfig";
import { classifyModel, isDecisionModelId } from "../../books-frontend/src/core/models/catalog";

const MODELS_TTL_MS = 10 * 60_000;
const modelsCache = new Map<ProviderId, { at: number; models: RawModel[] }>();

function keyFor(provider: ProviderId): string {
  const cfg = serverConfig();
  return (provider === "openai" ? cfg.openaiApiKey : cfg.googleApiKey) ?? "";
}

/**
 * List a provider's live models using the server-held key. Shared by the
 * public discovery route and admin model validation so both paths use the same
 * short-lived cache and cannot disagree about whether a model exists.
 */
export async function listProviderModels(provider: ProviderId): Promise<RawModel[]> {
  const key = keyFor(provider);
  if (!key) throw new Error(`${provider} is not configured on the server.`);
  const cached = modelsCache.get(provider);
  if (cached && Date.now() - cached.at < MODELS_TTL_MS) return cached.models;
  const models = await getTextProvider(provider).listModels({ apiKey: key });
  modelsCache.set(provider, { at: Date.now(), models });
  return models;
}

/**
 * Why a setup cannot be published because of the provider catalogs: a bound
 * model the provider no longer lists, or one of the wrong kind. Null when all
 * are live. Shared by the save route and the server-side check run's publish.
 */
export async function activeModelsNotLive(config: ModelConfig): Promise<string | null> {
  const refs = activeModels(config);
  const catalogs = new Map<ProviderId, RawModel[]>();
  for (const provider of [...new Set(refs.map((model) => model.provider))]) {
    catalogs.set(provider, await listProviderModels(provider));
  }
  for (const ref of refs) {
    const live = catalogs.get(ref.provider)?.find((model) => model.id.toLowerCase() === ref.modelId.toLowerCase());
    // Decision models are served by a separate API that the model list may not
    // include; their live "Decision" check is what proves them.
    if (!live && ref.modality === "decision" && isDecisionModelId(ref.modelId)) continue;
    if (!live) return `${ref.provider}:${ref.modelId} is not in the provider's live model catalog.`;
    const classified = classifyModel(ref.provider, live);
    if (!classified || classified.modality !== ref.modality) {
      return `${ref.provider}:${ref.modelId} cannot be used as a ${ref.modality} model.`;
    }
  }
  return null;
}

export function registerProviderRoutes(app: Express): void {
  app.get("/providers", (_req, res) => {
    res.json({
      openai: Boolean(keyFor("openai")),
      google: Boolean(keyFor("google")),
    });
  });

  // Model discovery, server-side: lists the provider's models with the
  // server-held key (cached ~10 min). This replaces the old transparent
  // `/proxy/*` relay — the client never talks to a provider anymore.
  app.get("/providers/models", async (req: Request, res: Response) => {
    const provider = String(req.query.provider ?? "") as ProviderId;
    if (provider !== "openai" && provider !== "google") {
      res.status(400).json({ error: { message: "Unknown provider." } });
      return;
    }
    try {
      const models = await listProviderModels(provider);
      res.json({ models });
    } catch (err) {
      console.error(`[providers] model discovery failed (${provider})`, err);
      res.status(502).json({
        error: { message: `Couldn't list ${provider} models: ${(err as Error)?.message ?? "error"}` },
      });
    }
  });
}
