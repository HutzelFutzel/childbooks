/**
 * Admin-configurable model configuration (the `appConfig/models` document).
 *
 * Two stages:
 *   1. SLOTS — for each provider and modality, named speed tiers map to a
 *      concrete model id (text: ultrafast/fast/slow, image: fast/slow).
 *   2. BINDINGS — each LLM action (see `core/ai/actions`) points at one slot.
 *
 * The action→model resolver reads a binding, then the slot, then returns the
 * concrete `{provider, id}`. Changing a slot's model updates every action bound
 * to it. Resolution degrades gracefully when the bound provider is unavailable
 * or a slot is unset, so a half-configured app still runs.
 */
import { z } from "zod";
import { ALL_PROVIDERS, providerHasDecisions } from "../providers";
import type { Modality, ProviderId } from "./options";
import type { ModelSelection } from "../types";
import { FALLBACK_MODELS } from "../models/catalog";
import { decisionActionInfo, OPTIONAL_TEXT_ACTIONS, type DecisionActionId, type ImageActionId, type TextActionId } from "../ai/actions";
import { costKey, type ModelCostTable } from "./modelCosts";
import { REASONING_EFFORTS, type ReasoningEffort } from "./textModelCapabilities";
import {
  capabilityOverridesSchema,
  type CapabilityOverrides,
} from "./modelCapabilities";

export type TextSpeed = "ultrafast" | "fast" | "slow";
export type ImageSpeed = "fast" | "slow";

export const TEXT_SPEEDS: TextSpeed[] = ["ultrafast", "fast", "slow"];
export const IMAGE_SPEEDS: ImageSpeed[] = ["fast", "slow"];

/**
 * Decision models come in one slot per provider for now; the type is a union so
 * a faster or stronger decision tier can be added without a migration.
 */
export type DecisionSpeed = "standard";
export const DECISION_SPEEDS: DecisionSpeed[] = ["standard"];
export const DECISION_SPEED_LABELS: Record<DecisionSpeed, string> = {
  standard: "Standard",
};

export const TEXT_SPEED_LABELS: Record<TextSpeed, string> = {
  ultrafast: "Ultra-fast",
  fast: "Fast",
  slow: "Slow / quality",
};
export const IMAGE_SPEED_LABELS: Record<ImageSpeed, string> = {
  fast: "Fast",
  slow: "Slow / quality",
};

/**
 * Internal image model tiers. Customer generation always uses
 * {@link CUSTOMER_IMAGE_TIER}; both values remain in the config so historical
 * jobs keep their provenance and admins can retain an economy binding for
 * internal tooling or a future, explicitly separate preview product.
 */
export type ImageTier = "quick" | "premium";
export const IMAGE_TIERS: ImageTier[] = ["quick", "premium"];

/**
 * The quality bar for every customer-facing image. Provider/model selection is
 * still configurable behind this binding, but guests and full accounts receive
 * the same finished-art experience.
 */
export const CUSTOMER_IMAGE_TIER = "premium" as const satisfies ImageTier;

/** Legacy/internal display names retained for admin and historical records. */
export const DEFAULT_IMAGE_TIER_LABELS: Record<ImageTier, string> = {
  quick: "Economy (internal)",
  premium: "Production",
};

export interface ImageTierUiCopy {
  /** Legacy one-line tier explanation retained for stored admin config. */
  description: string;
  /** Legacy generated-image notice retained for stored admin config. */
  generatedImageNotice: string;
}

/** Fallback copy until an admin saves custom tier presentation. */
export const DEFAULT_IMAGE_TIER_UI: Record<ImageTier, ImageTierUiCopy> = {
  quick: {
    description:
      "Internal economy binding retained for historical jobs and future tooling.",
    generatedImageNotice:
      "Created with the legacy economy binding.",
  },
  premium: {
    description:
      "Production artwork binding used for every customer generation.",
    generatedImageNotice:
      "Created with the production artwork binding.",
  },
};

/** An untrusted value as a tier, or null when it isn't an explicit choice. */
export function parseImageTier(value: unknown): ImageTier | null {
  return value === "premium" || value === "quick" ? value : null;
}

/**
 * Coerce an untrusted value to a valid tier for historical display paths.
 * Missing new values resolve to the customer production tier.
 */
export function normalizeImageTier(value: unknown): ImageTier {
  return parseImageTier(value) ?? CUSTOMER_IMAGE_TIER;
}

/**
 * Is any image model configured for an available provider (regardless of tier)?
 * Internal/admin compatibility helper; customer gates use the strict production
 * binding through `resolveBoundImageModel`.
 */
export function resolveAnyImageModel(
  cfg: ModelConfig,
  action: ImageActionId,
  isAvailable?: (p: ProviderId) => boolean,
): ModelSelection | null {
  for (const tier of IMAGE_TIERS) {
    const sel = resolveImageModel(cfg, action, tier, isAvailable);
    if (sel) return sel;
  }
  return null;
}

/** Stage 1: per-provider speed slots, each holding a concrete model id ("" = unset). */
export interface ModelSlots {
  text: Record<ProviderId, Record<TextSpeed, string>>;
  image: Record<ProviderId, Record<ImageSpeed, string>>;
  /** Decision models (`core/ai/decision.ts`). Only providers with a decision API fill theirs. */
  decision: Record<ProviderId, Record<DecisionSpeed, string>>;
}

export interface TextSlotRef {
  provider: ProviderId;
  speed: TextSpeed;
  /**
   * An exact model id on `provider` that this step uses instead of the slot's.
   * Lets each step of a multi-step pipeline (the story's premise, draft, line
   * edit…) run on its own model without a speed slot per model. The slot stays
   * the fallback: when `provider` is unavailable and the step is not strict,
   * the other provider's model at `speed` answers, as for any binding.
   */
  model?: string;
}

/** The concrete model a text binding names on its own provider ("" when its slot is empty). */
export function textBindingModel(cfg: Pick<ModelConfig, "slots">, ref: TextSlotRef): string {
  const exact = ref.model?.trim();
  if (exact) return exact;
  return cfg.slots.text[ref.provider]?.[ref.speed] ?? "";
}
export interface ImageSlotRef {
  provider: ProviderId;
  speed: ImageSpeed;
}

/**
 * Which decision slot a decision action uses, and whether it uses one at all.
 * Off (`enabled: false`) sends every call straight to the action's fallback LLM.
 */
export interface DecisionBinding {
  provider: ProviderId;
  speed: DecisionSpeed;
  enabled: boolean;
}

/**
 * Per-action decision parameters.
 * - `minConfidence`: below this, the decision counts as undecided and the
 *   fallback LLM answers instead (calibrated probability of the top answer).
 * - `timeoutMs`: abort the decision call after this long and fall back.
 */
export interface DecisionCallParams {
  minConfidence?: number;
  timeoutMs?: number;
}

export const DECISION_PARAM_LIMITS = {
  minConfidence: { min: 0.5, max: 0.99 },
  timeoutMs: { min: 500, max: 60_000 },
} as const;

/** Used for any decision action that ships without its own parameters. */
export const DECISION_PARAM_FALLBACK: Required<DecisionCallParams> = { minConfidence: 0.8, timeoutMs: 5_000 };

/** Shipped decision parameters. The parent waits on "story or idea", so its budget is short. */
export const DEFAULT_DECISION_PARAMS: Partial<Record<DecisionActionId, DecisionCallParams>> = {
  // With the LLM's 4 s behind it, the reader waits at most ~6.5 s before being asked.
  guideReadOpening: { minConfidence: 0.8, timeoutMs: 2_500 },
};

/** Per-tier image slot references for one image action. */
export type ImageTierBindings = Record<ImageTier, ImageSlotRef>;

/**
 * How hard a text model thinks before answering. Providers name the levels
 * differently; `core/providers/textParams.ts` maps these onto each API and
 * `textModelCapabilities.ts` says which levels each model takes.
 */
export { REASONING_EFFORTS, type ReasoningEffort } from "./textModelCapabilities";

/** Per-action call parameters. Absent fields keep the call site's own value. */
export interface TextCallParams {
  reasoning?: ReasoningEffort;
  temperature?: number;
  maxOutputTokens?: number;
  /** Abort the provider call after this long. */
  timeoutMs?: number;
}

/**
 * What happens when the bound provider has no key or its slot is empty.
 * `crossProvider` quietly uses the other provider; `strict` fails the call so a
 * task whose quality was measured on one model never runs on another.
 */
export type TextFallback = "crossProvider" | "strict";

export const TEXT_PARAM_LIMITS = {
  temperature: { min: 0, max: 2 },
  maxOutputTokens: { min: 64, max: 65_536 },
  timeoutMs: { min: 1_000, max: 600_000 },
} as const;

/** Shipped parameters: quick for the chat, medium for a story edit. */
export const DEFAULT_TEXT_PARAMS: Partial<Record<TextActionId, TextCallParams>> = {
  storyDraft: { reasoning: "high" },
  storyDraftVerse: { reasoning: "high" },
  // One short line, faithful and fast; a late line is not shown.
  storyThought: { reasoning: "none", temperature: 0, maxOutputTokens: 80, timeoutMs: 5_000 },
  storyEdit: { reasoning: "medium" },
  storyReview: { reasoning: "low" },
  storyLineEdit: { reasoning: "medium" },
  storyPremise: { reasoning: "low" },
  storyCritique: { reasoning: "medium" },
  storyVerse: { reasoning: "medium" },
  screenplay: { reasoning: "medium" },
  storyAnalysis: { reasoning: "medium" },
  storyCheck: { reasoning: "medium" },
  anchorDescription: { reasoning: "medium" },
  guideExtractCast: { reasoning: "medium" },
  pageScene: { reasoning: "low" },
  releaseNotes: { reasoning: "medium" },
  logAnalysis: { reasoning: "medium" },
  // Faithful, deterministic and short: no reasoning, temperature 0, a hard ceiling.
  marketingTranslate: { reasoning: "none", temperature: 0, maxOutputTokens: 600, timeoutMs: 30_000 },
  bookTranslate: { reasoning: "medium" },
  bookStyle: { reasoning: "none", temperature: 0, maxOutputTokens: 120, timeoutMs: 15_000 },
  bookBackTranslate: { reasoning: "none", temperature: 0 },
  bookScope: { reasoning: "none", temperature: 0, maxOutputTokens: 64, timeoutMs: 8_000 },
  guideInterpret: { reasoning: "low" },
  editIntent: { reasoning: "low" },
  localize: { reasoning: "low" },
  bindingPass: { reasoning: "low" },
  guideSpeak: { reasoning: "none", timeoutMs: 6_000 },
  guideCompose: { reasoning: "none", temperature: 0.7, maxOutputTokens: 400, timeoutMs: 4_000 },
  guideAnswer: { reasoning: "none", temperature: 0.3, maxOutputTokens: 700, timeoutMs: 8_000 },
  // One word and a number; the reader is waiting, and a late answer is asked about instead.
  guideReadOpening: { reasoning: "none", temperature: 0, maxOutputTokens: 80, timeoutMs: 4_000 },
};

export const DEFAULT_TEXT_FALLBACK: Partial<Record<TextActionId, TextFallback>> = {
  guideInterpret: "strict",
};

/** The full configuration document. `version` allows future migrations. */
export interface ModelConfig {
  version: 1;
  slots: ModelSlots;
  textBindings: Record<TextActionId, TextSlotRef>;
  /** Each decision action's decision slot (or off). Its fallback LLM is its text action's binding. */
  decisionBindings: Record<DecisionActionId, DecisionBinding>;
  /** Per-decision-action confidence threshold and timeout. */
  decisionParams?: Partial<Record<DecisionActionId, DecisionCallParams>>;
  /** Per-action reasoning, temperature, output cap and timeout. */
  textParams?: Partial<Record<TextActionId, TextCallParams>>;
  /** Per-action fallback policy; absent means `crossProvider`. */
  textFallback?: Partial<Record<TextActionId, TextFallback>>;
  /**
   * Optional steps switched off (`OPTIONAL_TEXT_ACTIONS`). Absent or true: on.
   * An off step is not called, priced or probed.
   */
  textEnabled?: Partial<Record<TextActionId, boolean>>;
  /** Each image action binds one slot per internal model tier. */
  imageBindings: Record<ImageActionId, ImageTierBindings>;
  /** Legacy/admin display labels for internal tiers. */
  imageTierLabels: Record<ImageTier, string>;
  /** Legacy/admin presentation metadata retained for config compatibility. */
  imageTierUi: Record<ImageTier, ImageTierUiCopy>;
  /** Validated corrections layered over the shipped image-model profiles. */
  capabilities?: CapabilityOverrides;
}

/** Look up a model id in a provider's catalog fallback for a given modality+economy. */
function fallbackId(provider: ProviderId, modality: "text" | "image", economy: boolean): string {
  const tier = economy ? "economy" : "premium";
  const m =
    FALLBACK_MODELS[provider].find((x) => x.modality === modality && x.tier === tier) ??
    FALLBACK_MODELS[provider].find((x) => x.modality === modality);
  return m?.id ?? "";
}

/**
 * Shipped text slots. One strong model per provider, with thinking set per
 * action, and a lite model for short validated lines.
 */
const DEFAULT_TEXT_SLOTS: Record<ProviderId, Record<TextSpeed, string>> = {
  google: { ultrafast: "gemini-3.5-flash-lite", fast: "gemini-3.8-flash", slow: "gemini-3.8-flash" },
  openai: { ultrafast: "gpt-6-luna", fast: "gpt-6-sol", slow: "gpt-6-sol" },
};

/** Shipped decision slots: Google's Decisions API; OpenAI has none. */
const DEFAULT_DECISION_SLOTS: Record<ProviderId, Record<DecisionSpeed, string>> = {
  google: { standard: "gemini-decision-1" },
  openai: { standard: "" },
};

/** Default slots seeded from the catalog fallbacks (admin overrides via the UI). */
export function createDefaultSlots(): ModelSlots {
  const text = {} as ModelSlots["text"];
  const image = {} as ModelSlots["image"];
  const decision = {} as ModelSlots["decision"];
  for (const p of ALL_PROVIDERS) {
    const premiumText = fallbackId(p, "text", false);
    const economyText = fallbackId(p, "text", true);
    text[p] = DEFAULT_TEXT_SLOTS[p]
      ? { ...DEFAULT_TEXT_SLOTS[p] }
      : { ultrafast: economyText, fast: economyText, slow: premiumText };
    image[p] = { fast: fallbackId(p, "image", true), slow: fallbackId(p, "image", false) };
    decision[p] = { ...(DEFAULT_DECISION_SLOTS[p] ?? { standard: "" }) };
  }
  return { text, image, decision };
}

function clampNumber(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.min(max, Math.max(min, value));
}

/** A stored parameter block, repaired: unknown levels and out-of-range numbers drop. */
export function normalizeTextCallParams(input: unknown): TextCallParams | undefined {
  if (!input || typeof input !== "object") return undefined;
  const raw = input as Record<string, unknown>;
  const out: TextCallParams = {};
  if ((REASONING_EFFORTS as readonly string[]).includes(raw.reasoning as string)) out.reasoning = raw.reasoning as ReasoningEffort;
  const t = clampNumber(raw.temperature, TEXT_PARAM_LIMITS.temperature.min, TEXT_PARAM_LIMITS.temperature.max);
  if (t !== undefined) out.temperature = Math.round(t * 100) / 100;
  const m = clampNumber(raw.maxOutputTokens, TEXT_PARAM_LIMITS.maxOutputTokens.min, TEXT_PARAM_LIMITS.maxOutputTokens.max);
  if (m !== undefined) out.maxOutputTokens = Math.round(m);
  const ms = clampNumber(raw.timeoutMs, TEXT_PARAM_LIMITS.timeoutMs.min, TEXT_PARAM_LIMITS.timeoutMs.max);
  if (ms !== undefined) out.timeoutMs = Math.round(ms);
  return out;
}

/** The parameters a call for this action runs with. An empty block keeps the call site's own values. */
export function textParamsFor(cfg: ModelConfig, action: TextActionId): TextCallParams {
  return { ...(cfg.textParams?.[action] ?? DEFAULT_TEXT_PARAMS[action] ?? {}) };
}

function normalizeTextParamsMap(input: unknown): Partial<Record<TextActionId, TextCallParams>> {
  const out: Partial<Record<TextActionId, TextCallParams>> = { ...DEFAULT_TEXT_PARAMS };
  if (!input || typeof input !== "object") return out;
  for (const [action, raw] of Object.entries(input as Record<string, unknown>)) {
    const params = normalizeTextCallParams(raw);
    if (params) out[action as TextActionId] = params;
  }
  return out;
}

function normalizeTextFallbackMap(input: unknown): Partial<Record<TextActionId, TextFallback>> {
  const out: Partial<Record<TextActionId, TextFallback>> = { ...DEFAULT_TEXT_FALLBACK };
  if (!input || typeof input !== "object") return out;
  for (const [action, raw] of Object.entries(input as Record<string, unknown>)) {
    if (raw === "strict" || raw === "crossProvider") out[action as TextActionId] = raw;
  }
  return out;
}

/** Whether a text step runs: every step does, except an optional one an admin switched off. */
export function textActionEnabled(cfg: Pick<ModelConfig, "textEnabled">, action: TextActionId): boolean {
  return !OPTIONAL_TEXT_ACTIONS.includes(action) || cfg.textEnabled?.[action] !== false;
}

export function textFallbackFor(cfg: ModelConfig, action: TextActionId): TextFallback {
  return cfg.textFallback?.[action] ?? DEFAULT_TEXT_FALLBACK[action] ?? "crossProvider";
}

/** A stored decision parameter block, repaired: out-of-range numbers are clamped, junk drops. */
export function normalizeDecisionCallParams(input: unknown): DecisionCallParams | undefined {
  if (!input || typeof input !== "object") return undefined;
  const raw = input as Record<string, unknown>;
  const out: DecisionCallParams = {};
  const c = clampNumber(raw.minConfidence, DECISION_PARAM_LIMITS.minConfidence.min, DECISION_PARAM_LIMITS.minConfidence.max);
  if (c !== undefined) out.minConfidence = Math.round(c * 100) / 100;
  const ms = clampNumber(raw.timeoutMs, DECISION_PARAM_LIMITS.timeoutMs.min, DECISION_PARAM_LIMITS.timeoutMs.max);
  if (ms !== undefined) out.timeoutMs = Math.round(ms);
  return out;
}

/** The threshold and timeout a decision for this action runs with: stored, else shipped, else the general default. */
export function decisionParamsFor(cfg: ModelConfig, action: DecisionActionId): Required<DecisionCallParams> {
  return { ...DECISION_PARAM_FALLBACK, ...DEFAULT_DECISION_PARAMS[action], ...cfg.decisionParams?.[action] };
}

function normalizeDecisionParamsMap(input: unknown): Partial<Record<DecisionActionId, DecisionCallParams>> {
  const out: Partial<Record<DecisionActionId, DecisionCallParams>> = { ...DEFAULT_DECISION_PARAMS };
  if (!input || typeof input !== "object") return out;
  for (const [action, raw] of Object.entries(input as Record<string, unknown>)) {
    const params = normalizeDecisionCallParams(raw);
    if (params) out[action as DecisionActionId] = params;
  }
  return out;
}

/** A raw stored decision binding (tolerant of missing fields). */
function coerceDecisionBinding(raw: unknown, fallback: DecisionBinding): DecisionBinding {
  const r = (raw ?? {}) as Partial<DecisionBinding>;
  const provider: ProviderId = r.provider === "openai" || r.provider === "google" ? r.provider : fallback.provider;
  const speed: DecisionSpeed = (DECISION_SPEEDS as string[]).includes(r.speed as string) ? (r.speed as DecisionSpeed) : fallback.speed;
  return { provider, speed, enabled: typeof r.enabled === "boolean" ? r.enabled : fallback.enabled };
}

/** Why a decision action has no decision model to call. */
export type DecisionUnavailableReason = "disabled" | "unset" | "noProvider";

export type DecisionResolution =
  | { kind: "model"; selection: ModelSelection; params: Required<DecisionCallParams>; fallback: TextActionId }
  | { kind: "none"; reason: DecisionUnavailableReason; params: Required<DecisionCallParams>; fallback: TextActionId };

/**
 * The decision model an action calls, or why it calls none (and goes straight
 * to its fallback LLM). Prefers the bound provider, then any other provider
 * with a decision API at the same speed. `isAvailable` skips providers the
 * server has no key for.
 */
export function resolveDecisionModel(
  cfg: ModelConfig,
  action: DecisionActionId,
  isAvailable?: (p: ProviderId) => boolean,
): DecisionResolution {
  const params = decisionParamsFor(cfg, action);
  const fallback = decisionActionInfo(action).fallback;
  const binding = cfg.decisionBindings?.[action];
  if (!binding || !binding.enabled) return { kind: "none", reason: "disabled", params, fallback };
  const ok = (p: ProviderId) => providerHasDecisions(p) && (isAvailable ? isAvailable(p) : true);
  const ordered: ProviderId[] = [binding.provider, ...ALL_PROVIDERS.filter((p) => p !== binding.provider)];
  let anySlot = false;
  for (const p of ordered) {
    const id = cfg.slots.decision?.[p]?.[binding.speed] ?? "";
    if (!slotFilled(id)) continue;
    anySlot = true;
    if (ok(p)) return { kind: "model", selection: { provider: p, id: id.trim() }, params, fallback };
  }
  return { kind: "none", reason: anySlot ? "noProvider" : "unset", params, fallback };
}

/**
 * Default action bindings, mirroring the previous auto-selection heuristics:
 * text leans on Google's fast model; page/cover images on OpenAI's quality
 * model; anchor sheets on Google's fast image model.
 */
export function createDefaultModelConfig(): ModelConfig {
  // Every image action shares the same default tier mapping: the cheaper/faster
  // Google model for "quick", the higher-fidelity OpenAI model for "premium".
  const defaultImageTiers = (): ImageTierBindings => ({
    quick: { provider: "google", speed: "fast" },
    premium: { provider: "openai", speed: "slow" },
  });
  return {
    version: 1,
    slots: createDefaultSlots(),
    decisionBindings: {
      // Story or idea: Google's decision model, the OpenAI lite LLM when it can't decide.
      guideReadOpening: { provider: "google", speed: "standard", enabled: true },
    },
    decisionParams: { ...DEFAULT_DECISION_PARAMS },
    textBindings: {
      storyDraft: { provider: "google", speed: "slow" },
      storyDraftVerse: { provider: "google", speed: "slow" },
      storyThought: { provider: "google", speed: "ultrafast" },
      storyEdit: { provider: "google", speed: "slow" },
      storyCheck: { provider: "google", speed: "fast" },
      storyReview: { provider: "google", speed: "fast" },
      storyLineEdit: { provider: "google", speed: "slow" },
      storyPremise: { provider: "google", speed: "fast" },
      storyCritique: { provider: "google", speed: "slow" },
      storyVerse: { provider: "google", speed: "slow" },
      storyAnalysis: { provider: "google", speed: "fast" },
      anchorDescription: { provider: "google", speed: "fast" },
      screenplay: { provider: "google", speed: "slow" },
      localize: { provider: "google", speed: "fast" },
      bindingPass: { provider: "google", speed: "fast" },
      editIntent: { provider: "google", speed: "fast" },
      // The reader is waiting mid-conversation, and the job is extraction rather
      // than writing, so this defaults to the fast slot.
      guideInterpret: { provider: "google", speed: "fast" },
      // Short lines and help answers that code validates: the lite slot.
      guideSpeak: { provider: "google", speed: "ultrafast" },
      guideCompose: { provider: "google", speed: "ultrafast" },
      guideAnswer: { provider: "google", speed: "ultrafast" },
      guideExtractCast: { provider: "google", speed: "fast" },
      // Story or idea: a one-word reading the reader waits on, on OpenAI's lite slot.
      guideReadOpening: { provider: "openai", speed: "ultrafast" },
      pageScene: { provider: "google", speed: "fast" },
      extractArtStyle: { provider: "google", speed: "fast" },
      extractArtLook: { provider: "google", speed: "fast" },
      // Release notes read a whole diff in one call and are written for humans
      // to read verbatim, so they default to the quality slot rather than fast.
      releaseNotes: { provider: "google", speed: "slow" },
      // Admin diagnostic log analysis benefits from deeper reasoning over stack traces and timelines.
      logAnalysis: { provider: "google", speed: "slow" },
      // A few sentences, translated once and cached: the fast slot is plenty.
      marketingTranslate: { provider: "google", speed: "fast" },
      // A book's other languages: writing quality, so the quality slot.
      bookTranslate: { provider: "google", speed: "slow" },
      // Two facts about the parent's own story: the lite slot.
      bookStyle: { provider: "google", speed: "ultrafast" },
      // Plain, faithful lines on request: the fast slot.
      bookBackTranslate: { provider: "google", speed: "fast" },
      // One yes or no about an edit, while the parent works: the lite slot.
      bookScope: { provider: "google", speed: "ultrafast" },
    },
    imageBindings: {
      anchorImage: defaultImageTiers(),
      pageIllustration: defaultImageTiers(),
      coverIllustration: defaultImageTiers(),
      portrait: defaultImageTiers(),
    },
    imageTierLabels: { ...DEFAULT_IMAGE_TIER_LABELS },
    imageTierUi: {
      quick: { ...DEFAULT_IMAGE_TIER_UI.quick },
      premium: { ...DEFAULT_IMAGE_TIER_UI.premium },
    },
    capabilities: {},
    textParams: { ...DEFAULT_TEXT_PARAMS },
    textFallback: { ...DEFAULT_TEXT_FALLBACK },
  };
}

/** True when a slot holds a usable model id. */
function slotFilled(id: string | undefined): id is string {
  return typeof id === "string" && id.trim().length > 0;
}

/**
 * Resolve a text action to a concrete model. Prefers the bound provider/speed,
 * then the other provider at the same speed, then any filled text slot.
 * `isAvailable` (optional) skips providers the server has no key for.
 */
export function resolveTextModel(
  cfg: ModelConfig,
  action: TextActionId,
  isAvailable?: (p: ProviderId) => boolean,
): ModelSelection | null {
  const ref = cfg.textBindings[action];
  if (!ref) return null;
  const ok = (p: ProviderId) => (isAvailable ? isAvailable(p) : true);
  const params = textParamsFor(cfg, action);
  const strict = textFallbackFor(cfg, action) === "strict";
  const ordered: ProviderId[] = strict
    ? [ref.provider]
    : [ref.provider, ...ALL_PROVIDERS.filter((p) => p !== ref.provider)];
  // An exact model on the bound provider comes first.
  const exact = ref.model?.trim();
  if (exact && ok(ref.provider)) return { provider: ref.provider, id: exact, params };
  // First pass: honor the bound speed across providers.
  for (const p of ordered) {
    if (ok(p) && slotFilled(cfg.slots.text[p]?.[ref.speed])) {
      return { provider: p, id: cfg.slots.text[p][ref.speed], params };
    }
  }
  if (strict) return null;
  // Second pass: any filled text slot on an available provider.
  for (const p of ordered) {
    if (!ok(p)) continue;
    for (const s of TEXT_SPEEDS) {
      if (slotFilled(cfg.slots.text[p]?.[s])) return { provider: p, id: cfg.slots.text[p][s], params };
    }
  }
  return null;
}

/** Resolve only the requested tier's bound quality class across providers. */
export function resolveBoundImageModel(
  cfg: ModelConfig,
  action: ImageActionId,
  tier: ImageTier,
  isAvailable?: (p: ProviderId) => boolean,
): ModelSelection | null {
  const ok = (p: ProviderId) => (isAvailable ? isAvailable(p) : true);
  const ref = cfg.imageBindings[action]?.[tier];
  if (!ref) return null;
  const ordered: ProviderId[] = [
    ref.provider,
    ...ALL_PROVIDERS.filter((p) => p !== ref.provider),
  ];
  for (const p of ordered) {
    if (ok(p) && slotFilled(cfg.slots.image[p]?.[ref.speed])) {
      return { provider: p, id: cfg.slots.image[p][ref.speed] };
    }
  }
  return null;
}

/**
 * Tolerant internal resolver. Prefers the requested tier's binding, then the
 * other tier and finally any configured image model. Customer generation uses
 * {@link resolveBoundImageModel} so an outage cannot silently lower quality.
 */
export function resolveImageModel(
  cfg: ModelConfig,
  action: ImageActionId,
  tier: ImageTier,
  isAvailable?: (p: ProviderId) => boolean,
): ModelSelection | null {
  const ok = (p: ProviderId) => (isAvailable ? isAvailable(p) : true);
  const bound = resolveBoundImageModel(cfg, action, tier, isAvailable);
  if (bound) return bound;
  const tierOrder: ImageTier[] = [tier, ...IMAGE_TIERS.filter((t) => t !== tier)];
  // The requested tier was checked strictly above; try internal fallbacks.
  for (const t of tierOrder.slice(1)) {
    const ref = cfg.imageBindings[action]?.[t];
    if (!ref) continue;
    const ordered: ProviderId[] = [ref.provider, ...ALL_PROVIDERS.filter((p) => p !== ref.provider)];
    for (const p of ordered) {
      if (ok(p) && slotFilled(cfg.slots.image[p]?.[ref.speed])) {
        return { provider: p, id: cfg.slots.image[p][ref.speed] };
      }
    }
  }
  // Last resort: any filled image slot on an available provider.
  const first = cfg.imageBindings[action]?.[tier];
  const ordered: ProviderId[] = first
    ? [first.provider, ...ALL_PROVIDERS.filter((p) => p !== first.provider)]
    : [...ALL_PROVIDERS];
  for (const p of ordered) {
    if (!ok(p)) continue;
    for (const s of IMAGE_SPEEDS) {
      if (slotFilled(cfg.slots.image[p]?.[s])) return { provider: p, id: cfg.slots.image[p][s] };
    }
  }
  return null;
}

/** A concrete model id referenced by the slots, with the modality it's used for. */
export interface ConfiguredModelRef {
  provider: ProviderId;
  modelId: string;
  modality: Modality;
}

/** Distinct, non-empty model ids referenced by the slots (deduped by provider+id). */
export function configuredModels(cfg: ModelConfig): ConfiguredModelRef[] {
  const seen = new Set<string>();
  const out: ConfiguredModelRef[] = [];
  const add = (provider: ProviderId, raw: string, modality: Modality) => {
    const modelId = raw.trim();
    if (!modelId) return;
    const key = `${provider}:${modelId}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ provider, modelId, modality });
  };
  for (const p of ALL_PROVIDERS) {
    for (const s of TEXT_SPEEDS) add(p, cfg.slots.text[p][s], "text");
    for (const s of IMAGE_SPEEDS) add(p, cfg.slots.image[p][s], "image");
    for (const s of DECISION_SPEEDS) add(p, cfg.slots.decision?.[p]?.[s] ?? "", "decision");
  }
  return out;
}

/**
 * Concrete models currently reachable from customer-facing action bindings.
 * Unused slots and the legacy economy image tier are deliberately excluded:
 * they are safe drafts and must not block publishing an otherwise valid setup.
 */
export function activeModels(cfg: ModelConfig): ConfiguredModelRef[] {
  const seen = new Set<string>();
  const out: ConfiguredModelRef[] = [];
  const add = (provider: ProviderId, modelId: string, modality: Modality) => {
    const id = modelId.trim();
    const key = `${provider}:${id}:${modality}`;
    if (!id || seen.has(key)) return;
    seen.add(key);
    out.push({ provider, modelId: id, modality });
  };
  for (const [action, binding] of Object.entries(cfg.textBindings) as [TextActionId, TextSlotRef][]) {
    if (!textActionEnabled(cfg, action)) continue;
    add(binding.provider, textBindingModel(cfg, binding), "text");
  }
  for (const tiers of Object.values(cfg.imageBindings)) {
    const binding = tiers[CUSTOMER_IMAGE_TIER];
    add(binding.provider, cfg.slots.image[binding.provider][binding.speed], "image");
  }
  for (const binding of Object.values(cfg.decisionBindings ?? {})) {
    if (!binding.enabled) continue;
    add(binding.provider, cfg.slots.decision?.[binding.provider]?.[binding.speed] ?? "", "decision");
  }
  return out;
}

/** Configured models that have no entry in the cost table (so cost is untracked). */
export function modelsMissingCost(cfg: ModelConfig, costs: ModelCostTable): ConfiguredModelRef[] {
  return configuredModels(cfg).filter((m) => !costs.models[costKey(m.provider, m.modelId)]);
}

/** A raw stored image slot ref (tolerant of missing fields). */
function coerceImageSlotRef(raw: unknown, fallback: ImageSlotRef): ImageSlotRef {
  const r = (raw ?? {}) as Partial<ImageSlotRef>;
  const provider: ProviderId = r.provider === "openai" || r.provider === "google" ? r.provider : fallback.provider;
  const speed: ImageSpeed = r.speed === "fast" || r.speed === "slow" ? r.speed : fallback.speed;
  return { provider, speed };
}

/**
 * Coerce one action's image binding to the per-tier shape. Handles migration
 * from the legacy single-binding shape (`{provider, speed}`), which we map to
 * BOTH tiers so existing installs keep working until an admin differentiates.
 */
function coerceImageTierBindings(raw: unknown, fallback: ImageTierBindings): ImageTierBindings {
  const r = (raw ?? {}) as Record<string, unknown>;
  const isLegacySingle = "provider" in r || "speed" in r;
  if (isLegacySingle) {
    const single = coerceImageSlotRef(r, fallback.premium);
    return { quick: single, premium: single };
  }
  return {
    quick: coerceImageSlotRef(r.quick, fallback.quick),
    premium: coerceImageSlotRef(r.premium, fallback.premium),
  };
}

/** Merge a stored (possibly partial / older) config onto current defaults. */
/** Only optional steps can be switched off, and only "off" needs storing. */
function normalizeTextEnabled(input: unknown): Pick<ModelConfig, "textEnabled"> {
  if (!input || typeof input !== "object") return {};
  const out: Partial<Record<TextActionId, boolean>> = {};
  for (const [action, on] of Object.entries(input as Record<string, unknown>)) {
    if (on === false && OPTIONAL_TEXT_ACTIONS.includes(action as TextActionId)) out[action as TextActionId] = false;
  }
  return Object.keys(out).length > 0 ? { textEnabled: out } : {};
}

/** Drop a blank exact model, so a cleared choice is stored as no override at all. */
function normalizeTextBindings(bindings: Record<TextActionId, TextSlotRef>): Record<TextActionId, TextSlotRef> {
  const out = {} as Record<TextActionId, TextSlotRef>;
  for (const [action, ref] of Object.entries(bindings) as [TextActionId, TextSlotRef][]) {
    const model = typeof ref.model === "string" ? ref.model.trim() : "";
    out[action] = model ? { provider: ref.provider, speed: ref.speed, model } : { provider: ref.provider, speed: ref.speed };
  }
  return out;
}

export function normalizeModelConfig(input: unknown): ModelConfig {
  const def = createDefaultModelConfig();
  const stored = (input ?? {}) as Partial<ModelConfig> & {
    imageBindings?: Record<string, unknown>;
    imageTierLabels?: Partial<Record<ImageTier, string>>;
    imageTierUi?: Partial<Record<ImageTier, Partial<ImageTierUiCopy>>>;
  };
  const slots = stored.slots ?? def.slots;
  const text = {} as ModelSlots["text"];
  const image = {} as ModelSlots["image"];
  const decision = {} as ModelSlots["decision"];
  for (const p of ALL_PROVIDERS) {
    text[p] = { ...def.slots.text[p], ...slots.text?.[p] };
    image[p] = { ...def.slots.image[p], ...slots.image?.[p] };
    // A document saved before decisions existed has no decision slots: the shipped ones apply.
    decision[p] = { ...def.slots.decision[p], ...(slots as Partial<ModelSlots>).decision?.[p] };
  }
  const decisionBindings = {} as Record<DecisionActionId, DecisionBinding>;
  for (const id of Object.keys(def.decisionBindings) as DecisionActionId[]) {
    decisionBindings[id] = coerceDecisionBinding(stored.decisionBindings?.[id], def.decisionBindings[id]);
  }
  const imageBindings = {} as Record<ImageActionId, ImageTierBindings>;
  for (const id of Object.keys(def.imageBindings) as ImageActionId[]) {
    imageBindings[id] = coerceImageTierBindings(stored.imageBindings?.[id], def.imageBindings[id]);
  }
  const labels: Partial<Record<ImageTier, string>> = stored.imageTierLabels ?? {};
  const ui: Partial<Record<ImageTier, Partial<ImageTierUiCopy>>> =
    stored.imageTierUi ?? {};
  return {
    version: 1,
    slots: { text, image, decision },
    textBindings: normalizeTextBindings({
      ...def.textBindings,
      // The rhyming writer follows the story writer until it is set on its own.
      ...(stored.textBindings?.storyDraft && !stored.textBindings?.storyDraftVerse
        ? { storyDraftVerse: stored.textBindings.storyDraft }
        : {}),
      ...stored.textBindings,
    }),
    decisionBindings,
    decisionParams: normalizeDecisionParamsMap(stored.decisionParams),
    imageBindings,
    imageTierLabels: {
      quick: typeof labels.quick === "string" && labels.quick.trim() ? labels.quick : def.imageTierLabels.quick,
      premium:
        typeof labels.premium === "string" && labels.premium.trim() ? labels.premium : def.imageTierLabels.premium,
    },
    imageTierUi: {
      quick: {
        description:
          typeof ui.quick?.description === "string" && ui.quick.description.trim()
            ? ui.quick.description.trim()
            : def.imageTierUi.quick.description,
        generatedImageNotice:
          typeof ui.quick?.generatedImageNotice === "string" &&
          ui.quick.generatedImageNotice.trim()
            ? ui.quick.generatedImageNotice.trim()
            : def.imageTierUi.quick.generatedImageNotice,
      },
      premium: {
        description:
          typeof ui.premium?.description === "string" && ui.premium.description.trim()
            ? ui.premium.description.trim()
            : def.imageTierUi.premium.description,
        generatedImageNotice:
          typeof ui.premium?.generatedImageNotice === "string" &&
          ui.premium.generatedImageNotice.trim()
            ? ui.premium.generatedImageNotice.trim()
            : def.imageTierUi.premium.generatedImageNotice,
      },
    },
    capabilities: stored.capabilities ?? {},
    textParams: normalizeTextParamsMap(stored.textParams),
    textFallback: normalizeTextFallbackMap(stored.textFallback),
    ...normalizeTextEnabled(stored.textEnabled),
  };
}

// ---- Validation (used by the backend before persisting) --------------------

const providerEnum = z.enum(["openai", "google"]);
const textSpeedEnum = z.enum(["ultrafast", "fast", "slow"]);
const imageSpeedEnum = z.enum(["fast", "slow"]);

const perProviderText = z.object({
  ultrafast: z.string(),
  fast: z.string(),
  slow: z.string(),
});
const perProviderImage = z.object({
  fast: z.string(),
  slow: z.string(),
});
const perProviderDecision = z.object({
  standard: z.string(),
});

const recordOf = <V extends z.ZodTypeAny>(value: V) =>
  z.object({ openai: value, google: value });

const textSlotRefSchema = z.object({
  provider: providerEnum,
  speed: textSpeedEnum,
  model: z.string().trim().max(120).optional(),
});
const imageSlotRefSchema = z.object({ provider: providerEnum, speed: imageSpeedEnum });
const imageTierBindingsSchema = z.object({
  quick: imageSlotRefSchema,
  premium: imageSlotRefSchema,
});

export const modelConfigSchema = z.object({
  version: z.literal(1),
  slots: z.object({
    text: recordOf(perProviderText),
    image: recordOf(perProviderImage),
    // Optional: documents saved before decisions existed have none.
    decision: recordOf(perProviderDecision).optional(),
  }),
  // Bindings are validated as records of valid slot refs; `normalizeModelConfig`
  // fills in any missing action so the fixed key set stays authoritative.
  textBindings: z.record(z.string(), textSlotRefSchema),
  imageBindings: z.record(z.string(), imageTierBindingsSchema),
  imageTierLabels: z.record(z.string(), z.string()).optional(),
  imageTierUi: z
    .record(
      z.string(),
      z.object({
        description: z.string().min(1),
        generatedImageNotice: z.string().min(1),
      }),
    )
    .optional(),
  capabilities: capabilityOverridesSchema.optional(),
  textParams: z
    .record(
      z.string(),
      z.object({
        reasoning: z.enum(REASONING_EFFORTS).optional(),
        temperature: z.number().min(TEXT_PARAM_LIMITS.temperature.min).max(TEXT_PARAM_LIMITS.temperature.max).optional(),
        maxOutputTokens: z
          .number()
          .int()
          .min(TEXT_PARAM_LIMITS.maxOutputTokens.min)
          .max(TEXT_PARAM_LIMITS.maxOutputTokens.max)
          .optional(),
        timeoutMs: z.number().int().min(TEXT_PARAM_LIMITS.timeoutMs.min).max(TEXT_PARAM_LIMITS.timeoutMs.max).optional(),
      }),
    )
    .optional(),
  textFallback: z.record(z.string(), z.enum(["crossProvider", "strict"])).optional(),
  textEnabled: z.record(z.string(), z.boolean()).optional(),
  decisionBindings: z
    .record(z.string(), z.object({ provider: providerEnum, speed: z.enum(["standard"]), enabled: z.boolean() }))
    .optional(),
  decisionParams: z
    .record(
      z.string(),
      z.object({
        minConfidence: z
          .number()
          .min(DECISION_PARAM_LIMITS.minConfidence.min)
          .max(DECISION_PARAM_LIMITS.minConfidence.max)
          .optional(),
        timeoutMs: z.number().int().min(DECISION_PARAM_LIMITS.timeoutMs.min).max(DECISION_PARAM_LIMITS.timeoutMs.max).optional(),
      }),
    )
    .optional(),
});
