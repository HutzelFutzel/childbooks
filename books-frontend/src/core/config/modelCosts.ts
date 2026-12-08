/**
 * Admin-editable **model costs** (the `appConfig/modelCosts` document) and the
 * cost calculator.
 *
 * Providers report usage in TOKENS / image counts, never dollars, so cost is
 * computed locally as usage × the configured rate. The shapes here mirror the
 * provider pricing tables 1:1 so they're easy to fill in from the docs:
 *
 *   TEXT models (OpenAI & Gemini text tables):
 *     - input / output / cached-input, each "per 1M tokens".
 *     - an OPTIONAL `largePrompt` override for the "prompts > N tokens" tier
 *       some Gemini models have (e.g. 2.5 Pro: $1.25 ≤200k, $2.50 >200k).
 *
 *   IMAGE models (image tables):
 *     - input "per 1M tokens" (text/image input tokens), and
 *     - output billed one of three ways: per 1M image tokens (Gemini, e.g.
 *       $30/1M), a flat per-image price, or a per-image price that varies by
 *       output size (OpenAI by size/quality).
 *
 * The calculator is two small, explicit functions — no generic tier engine.
 *
 * @see https://ai.google.dev/gemini-api/docs/pricing
 * @see https://developers.openai.com/api/docs/pricing
 */
import { z } from "zod";

/** Token/usage sample captured from a provider response. */
export interface UsageSample {
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
  imageInputTokens?: number;
  imageOutputTokens?: number;
  /** Number of images produced (for per-image pricing). */
  images?: number;
  /** Output size (e.g. "1024x1024") for size-specific image pricing. */
  size?: string;
}

/** A row of "per 1M tokens" text rates (mirrors a provider text table column). */
export interface TextRates {
  /** $ per 1M input tokens. */
  input: number;
  /** $ per 1M output tokens (Gemini includes thinking tokens here). */
  output: number;
  /** $ per 1M cached input tokens (optional; omit if the model has no cache rate). */
  cachedInput?: number;
}

/** Higher rates that apply once a prompt exceeds `overTokens` input tokens. */
export interface LargePromptRates extends TextRates {
  overTokens: number;
}

export type ImageOutputCost =
  | { mode: "perMillionTokens"; rate: number } // e.g. Gemini image output $30/1M tokens
  | { mode: "perImage"; rate: number } // flat $ per image (e.g. $0.039)
  | { mode: "perImageBySize"; bySize: Record<string, number>; fallback: number };

export type ModelCost =
  | ({ kind: "text"; largePrompt?: LargePromptRates } & TextRates)
  | {
      kind: "image";
      input: number;
      output: ImageOutputCost;
      /**
       * $ per 1M THINKING tokens, for image models that reason before drawing.
       * Providers bill these as ordinary text output, not at the (much higher)
       * image-output rate, so they carry their own rate here. Omit/0 when the
       * model doesn't think or the rate is folded into the per-image price.
       */
      thinking?: number;
    };

export interface ModelCostTable {
  version: 1;
  currency: "usd";
  /** Keyed by `${provider}:${modelId}`. */
  models: Record<string, ModelCost>;
}

export function costKey(provider: string, modelId: string): string {
  return `${provider}:${modelId}`;
}

/**
 * The kind of cost row a model of this modality is priced with. A decision
 * model bills its input tokens like a text model and never produces output
 * tokens, so it is priced with an ordinary text row (output rate 0).
 */
export function costKindFor(modality: "text" | "image" | "decision"): ModelCost["kind"] {
  return modality === "image" ? "image" : "text";
}

export function createTextCost(): Extract<ModelCost, { kind: "text" }> {
  return { kind: "text", input: 0, output: 0 };
}
export function createImageCost(): Extract<ModelCost, { kind: "image" }> {
  return { kind: "image", input: 0, output: { mode: "perImage", rate: 0 } };
}

/** True when a rate row can produce a non-zero provider cost. */
export function hasUsableModelCost(cost: ModelCost | undefined): cost is ModelCost {
  if (!cost) return false;
  if (cost.kind === "text") {
    return (
      cost.input > 0 ||
      cost.output > 0 ||
      (cost.cachedInput ?? 0) > 0 ||
      Boolean(
        cost.largePrompt &&
          (cost.largePrompt.input > 0 ||
            cost.largePrompt.output > 0 ||
            (cost.largePrompt.cachedInput ?? 0) > 0),
      )
    );
  }
  const outputPriced =
    cost.output.mode === "perImageBySize"
      ? cost.output.fallback > 0 || Object.values(cost.output.bySize).some((rate) => rate > 0)
      : cost.output.rate > 0;
  return cost.input > 0 || (cost.thinking ?? 0) > 0 || outputPriced;
}

export function createDefaultModelCostTable(): ModelCostTable {
  // Empty by default — an admin fills in real rates. Until a model has a cost,
  // `costForUsage` returns null (usage is still recorded, cost is "unknown").
  return { version: 1, currency: "usd", models: {} };
}

export function normalizeModelCostTable(input: unknown): ModelCostTable {
  const stored = (input ?? {}) as Partial<ModelCostTable>;
  return { version: 1, currency: "usd", models: stored.models ?? {} };
}

// ---- Calculator ------------------------------------------------------------

function perMillion(tokens: number | undefined, rate: number): number {
  return ((tokens ?? 0) / 1_000_000) * rate;
}

function costForText(c: Extract<ModelCost, { kind: "text" }>, u: UsageSample): number {
  const big = c.largePrompt && (u.inputTokens ?? 0) > c.largePrompt.overTokens;
  const r: TextRates = big ? c.largePrompt! : c;
  // Providers report cached tokens as a SUBSET of the input count, so the cached
  // portion has to come out of the full-rate bucket before it's charged at the
  // cache rate — otherwise every cache hit is billed twice, at a higher total
  // than a cache miss.
  const cached = Math.min(u.cachedInputTokens ?? 0, u.inputTokens ?? 0);
  const fullRateInput = (u.inputTokens ?? 0) - cached;
  return (
    perMillion(fullRateInput, r.input) +
    perMillion(u.outputTokens, r.output) +
    perMillion(cached, r.cachedInput ?? 0)
  );
}

function costForImage(c: Extract<ModelCost, { kind: "image" }>, u: UsageSample): number {
  let total =
    perMillion(u.inputTokens, c.input) +
    perMillion(u.imageInputTokens, c.input) +
    perMillion(u.outputTokens, c.thinking ?? 0);
  const images = u.images ?? 0;
  switch (c.output.mode) {
    case "perMillionTokens":
      total += perMillion(u.imageOutputTokens, c.output.rate);
      break;
    case "perImage":
      total += images * c.output.rate;
      break;
    case "perImageBySize": {
      const sized = u.size != null ? c.output.bySize[u.size] : undefined;
      total += images * (sized ?? c.output.fallback);
      break;
    }
  }
  return total;
}

/**
 * Total dollar cost for one call, or null when the model has no configured cost
 * (so the usage event is still recorded with an unknown cost).
 */
export function costForUsage(cost: ModelCost | undefined, usage: UsageSample): number | null {
  if (!cost) return null;
  const value = cost.kind === "text" ? costForText(cost, usage) : costForImage(cost, usage);
  return Math.round(value * 1e6) / 1e6;
}

// ---- Public projection -------------------------------------------------------

/**
 * Output tokens one standard 1024x1024 image costs on a token-billed image model
 * (Gemini bills a square image at a flat 1290 tokens). Without it the reference
 * usage below prices every `perMillionTokens` model at $0.00 — which silently
 * disabled the rate-table rung of the Spark estimate ladder for the whole Google
 * tier, and with it the outlier clamp on the cost window.
 */
export const NOMINAL_IMAGE_OUTPUT_TOKENS = 1290;

/**
 * The reference usage the storefront Spark estimates assume (one standard
 * image). Shared between the projection below, `useTierEstimate` and the
 * server's pre-flight reserve, so the public per-image rate and every lookup
 * that falls back to it always agree.
 */
export const PUBLIC_IMAGE_ESTIMATE_USAGE: UsageSample = {
  images: 1,
  size: "1024x1024",
  imageOutputTokens: NOMINAL_IMAGE_OUTPUT_TOKENS,
};

/**
 * World-readable projection of the cost table (`appConfig/modelCostsPublic`),
 * derived server-side whenever the private table is saved. The full rate table
 * (text rates, cached-input, per-size tiers) stays admin-only; the storefront
 * only needs one number per image model — the estimated cost of one standard
 * image — to render Spark estimates. Shaped as a regular `ModelCostTable`
 * (flat per-image rates) so `costForUsage` works on it unchanged.
 */
export function publicModelCostProjection(table: ModelCostTable): ModelCostTable {
  const models: Record<string, ModelCost> = {};
  for (const [key, cost] of Object.entries(table.models)) {
    if (cost.kind !== "image") continue; // text rates are never needed client-side
    const perImage = costForUsage(cost, PUBLIC_IMAGE_ESTIMATE_USAGE) ?? 0;
    models[key] = { kind: "image", input: 0, output: { mode: "perImage", rate: perImage } };
  }
  return { version: 1, currency: "usd", models };
}

// ---- Validation ------------------------------------------------------------

const textRatesShape = {
  input: z.number().nonnegative(),
  output: z.number().nonnegative(),
  cachedInput: z.number().nonnegative().optional(),
};

const imageOutputSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("perMillionTokens"), rate: z.number().nonnegative() }),
  z.object({ mode: z.literal("perImage"), rate: z.number().nonnegative() }),
  z.object({
    mode: z.literal("perImageBySize"),
    bySize: z.record(z.string(), z.number().nonnegative()),
    fallback: z.number().nonnegative(),
  }),
]);

const modelCostSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("text"),
    ...textRatesShape,
    largePrompt: z.object({ overTokens: z.number().nonnegative(), ...textRatesShape }).optional(),
  }),
  z.object({
    kind: z.literal("image"),
    input: z.number().nonnegative(),
    output: imageOutputSchema,
    thinking: z.number().nonnegative().optional(),
  }),
]);

export const modelCostTableSchema = z.object({
  version: z.literal(1),
  currency: z.literal("usd"),
  models: z.record(z.string(), modelCostSchema),
});
