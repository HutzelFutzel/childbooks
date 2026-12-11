/**
 * Per-action text parameters, mapped onto each provider's request body.
 *
 * The admin sets one vocabulary (Configuration → Models → parameters); each API
 * names it differently. This runs on the serialized body just before the HTTP
 * call, so pipeline functions never thread reasoning levels through their
 * signatures, and a body this does not recognize passes through untouched.
 *
 * Nothing here tests a model id. What a model accepts comes from
 * `config/textModelCapabilities.ts` (written-down knowledge) and from the
 * corrections below (knowledge learned from the API's own refusals), so the
 * same request builder serves GPT-4o, GPT-5, GPT-6 and whatever ships next.
 */
import type { ProviderId } from "../config/options";
import type { TextCallParams } from "../config/modelConfig";
import {
  REASONING_EFFORTS,
  reasoningRank,
  textCapabilitiesFor,
  type ReasoningEffort,
  type TextModelCapabilities,
} from "../config/textModelCapabilities";

// ---- Learned corrections -------------------------------------------------------------------

interface Learned {
  /** Lowest level the model took after refusing a lower one. */
  floor?: ReasoningEffort;
  /** The model refused the reasoning field itself. */
  noReasoning?: boolean;
  /** The model refused `temperature` / `top_p`. */
  noSampling?: boolean;
}

/** Corrections per model, for the life of this process. */
const learned = new Map<string, Learned>();

const key = (provider: ProviderId, model: string) => `${provider}:${model.trim().toLowerCase()}`;

/** Shipped capabilities with this process's learned corrections applied. */
export function effectiveTextCapabilities(provider: ProviderId, model: string): TextModelCapabilities {
  const caps = textCapabilitiesFor(provider, model);
  const fix = learned.get(key(provider, model));
  if (!fix) return caps;
  let levels = caps.reasoningLevels;
  if (fix.noReasoning) levels = [];
  else if (fix.floor) levels = levels.filter((l) => reasoningRank(l) >= reasoningRank(fix.floor!));
  return {
    ...caps,
    reasoningWire: levels.length ? caps.reasoningWire : "none",
    reasoningLevels: levels,
    sampling: fix.noSampling ? "never" : caps.sampling,
  };
}

/**
 * The level a request for `level` is sent at: the nearest level the model takes,
 * rounding up (a model that cannot think less is asked to think a little more),
 * or its highest when it cannot think as hard as asked. `undefined` when the
 * model has no reasoning control, so the field is left out.
 */
export function clampReasoning(provider: ProviderId, model: string, level: ReasoningEffort): ReasoningEffort | undefined {
  const levels = effectiveTextCapabilities(provider, model).reasoningLevels;
  if (!levels.length) return undefined;
  return levels.find((l) => reasoningRank(l) >= reasoningRank(level)) ?? levels[levels.length - 1];
}

/** The lowest level this model takes, or `undefined` when it has no reasoning control. */
export function reasoningFloor(provider: ProviderId, model: string): ReasoningEffort | undefined {
  return effectiveTextCapabilities(provider, model).reasoningLevels[0];
}

/** Whether `temperature` / `top_p` may go out with a request sent at this reasoning level. */
export function samplingAllowed(provider: ProviderId, model: string, sentReasoning: ReasoningEffort | undefined): boolean {
  const { sampling } = effectiveTextCapabilities(provider, model);
  if (sampling === "always") return true;
  // Unsent means the model's own default, which is not `none` for any model that has this rule.
  return sampling === "reasoningOff" && sentReasoning === "none";
}

const REFUSAL = /not supported|unsupported|does not support|invalid|not allowed|only the default/i;

/** Whether a provider error says the thinking setting, not the request, was the problem. */
export function isReasoningRejection(status: number, message: string): boolean {
  return status === 400 && /thinking|reasoning/i.test(message) && REFUSAL.test(message);
}

/** Whether a provider error refused a sampling parameter. */
export function isSamplingRejection(status: number, message: string): boolean {
  return status === 400 && /temperature|top_p|top_logprobs|logprobs/i.test(message) && REFUSAL.test(message);
}

/** The parameter itself is unknown to the model, as opposed to one of its values. */
const UNKNOWN_PARAMETER = /unsupported parameter|unknown (?:parameter|name|field)|unrecognized/i;

/**
 * Remember that a model refused a level, so the next request starts at the next level it takes.
 * Returns false when there is no higher level to try (the retry would change nothing).
 */
export function noteReasoningRejected(provider: ProviderId, model: string, tried: ReasoningEffort): boolean {
  const levels = effectiveTextCapabilities(provider, model).reasoningLevels;
  const next = levels.find((l) => reasoningRank(l) > reasoningRank(tried));
  if (!next) return false;
  learned.set(key(provider, model), { ...learned.get(key(provider, model)), floor: next });
  return true;
}

/** What a prepared request carried, so a refusal can be traced back to the setting that caused it. */
export interface PreparedTextRequest {
  body: string;
  /** The model the request names, when it is a text request this module understood. */
  model?: string;
  /** The reasoning level sent, if any. */
  reasoning?: ReasoningEffort;
  /** Whether `temperature` / `top_p` went out. */
  sampling: boolean;
}

/**
 * Learn from a refused request. Returns true when the same request, prepared again,
 * would differ — i.e. one retry is worth making. Each correction is made once per
 * model and process, so a model nobody wrote down costs one failed call, not one
 * failure per call.
 */
export function learnFromRejection(
  provider: ProviderId,
  sent: PreparedTextRequest,
  status: number,
  message: string,
): boolean {
  if (!sent.model || status !== 400) return false;
  const k = key(provider, sent.model);
  if (sent.sampling && isSamplingRejection(status, message)) {
    learned.set(k, { ...learned.get(k), noSampling: true });
    return true;
  }
  if (sent.reasoning && isReasoningRejection(status, message)) {
    if (UNKNOWN_PARAMETER.test(message)) {
      learned.set(k, { ...learned.get(k), noReasoning: true });
      return true;
    }
    return noteReasoningRejected(provider, sent.model, sent.reasoning);
  }
  return false;
}

/** Forget learned corrections (tests). */
export function resetLearnedTextCapabilities(): void {
  learned.clear();
}

// ---- Wire mapping --------------------------------------------------------------------------

/**
 * Gemini 3+ thinking levels. `xhigh` exists on Gemini 4 Neon and Hydrogen; a
 * model without it never gets it, because the level is clamped to the model's
 * own list first. Nothing above `xhigh` exists.
 */
const GEMINI_LEVEL: Record<ReasoningEffort, string> = {
  none: "minimal",
  minimal: "minimal",
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: "xhigh",
};

/** Gemini 2.5 thinking budgets in tokens (24 576 is the Flash ceiling). */
const GEMINI_BUDGET: Record<ReasoningEffort, number> = {
  none: 0,
  minimal: 512,
  low: 1_024,
  medium: 4_096,
  high: 16_384,
  xhigh: 24_576,
  max: 24_576,
};

/**
 * Room for thinking per Gemini 3+ level, in tokens. A level is not a budget, so
 * these are measured ceilings with margin, not limits the model keeps to:
 * gemini-3.8-flash at `medium` has spent 15 724 thinking tokens on one page plan.
 */
const GEMINI_LEVEL_THINKING: Record<ReasoningEffort, number> = {
  none: 4_096,
  minimal: 4_096,
  low: 12_288,
  medium: 24_576,
  high: 32_768,
  xhigh: 49_152,
  max: 49_152,
};

/** Gemini's own output ceiling, which thinking and answer share (`TEXT_PARAM_LIMITS.maxOutputTokens.max`). */
const GEMINI_OUTPUT_MAX = 65_536;

/**
 * The thinking a Gemini request may spend before it answers: on Gemini,
 * thinking tokens count against `maxOutputTokens`. `undefined` level means
 * the model's own default, which thinks at its highest level.
 */
function geminiThinkingTokens(caps: TextModelCapabilities, reasoning: ReasoningEffort | undefined): number {
  if (caps.reasoningWire === "gemini-budget") {
    return reasoning ? GEMINI_BUDGET[reasoning] : GEMINI_BUDGET[caps.reasoningLevels[caps.reasoningLevels.length - 1] ?? "high"];
  }
  if (caps.reasoningWire === "gemini-level") {
    return GEMINI_LEVEL_THINKING[reasoning ?? caps.reasoningLevels[caps.reasoningLevels.length - 1] ?? "high"];
  }
  return 0;
}

export function geminiModelFromUrl(url: string): string {
  return /models\/([^:/?]+)/.exec(url)?.[1] ?? "";
}

/**
 * The request with the parameters applied and everything the model would refuse
 * left out. Never throws: a body that is not JSON, or not a text request, comes
 * back unchanged.
 */
export function prepareTextRequest(
  provider: ProviderId,
  url: string,
  body: string,
  params: TextCallParams,
): PreparedTextRequest {
  const untouched: PreparedTextRequest = { body, sampling: false };
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(body) as Record<string, unknown>;
  } catch {
    return untouched;
  }
  if (!json || typeof json !== "object") return untouched;

  if (provider === "google") {
    if (!url.includes(":generateContent") && !url.includes(":streamGenerateContent")) return untouched;
    const model = geminiModelFromUrl(url);
    if (model.includes("image")) return untouched;
    const caps = effectiveTextCapabilities(provider, model);
    const config = { ...((json.generationConfig as Record<string, unknown> | undefined) ?? {}) };
    if (params.maxOutputTokens !== undefined) config.maxOutputTokens = params.maxOutputTokens;
    const reasoning = params.reasoning ? clampReasoning(provider, model, params.reasoning) : undefined;
    // Kept from the call site: whether to send thought summaries back.
    const includeThoughts = (config.thinkingConfig as { includeThoughts?: unknown } | undefined)?.includeThoughts === true;
    if (reasoning && caps.reasoningWire === "gemini-level") {
      config.thinkingConfig = { thinkingLevel: GEMINI_LEVEL[reasoning] };
    } else if (reasoning && caps.reasoningWire === "gemini-budget") {
      config.thinkingConfig = { thinkingBudget: GEMINI_BUDGET[reasoning] };
    }
    if (includeThoughts) {
      if (caps.reasoningWire === "none" || reasoning === "none") {
        // A model that does not think has nothing to summarize, and may refuse the field.
        const { includeThoughts: _drop, ...rest } = (config.thinkingConfig as Record<string, unknown> | undefined) ?? {};
        if (Object.keys(rest).length > 0) config.thinkingConfig = rest;
        else delete config.thinkingConfig;
      } else {
        config.thinkingConfig = { ...((config.thinkingConfig as Record<string, unknown> | undefined) ?? {}), includeThoughts: true };
      }
    }
    // `maxOutputTokens`, from the call site or the admin, is the answer's budget on every
    // provider. Gemini counts its thinking against it too, so the room the level may
    // think in is added on top; otherwise a thinking model can spend it all and stop mid-answer.
    if (typeof config.maxOutputTokens === "number") {
      const thinking = geminiThinkingTokens(caps, reasoning);
      if (thinking > 0) config.maxOutputTokens = Math.min(config.maxOutputTokens + thinking, GEMINI_OUTPUT_MAX);
    }
    const sampling = samplingAllowed(provider, model, reasoning);
    if (sampling) {
      if (params.temperature !== undefined) config.temperature = params.temperature;
    } else {
      delete config.temperature;
      delete config.topP;
      delete config.topK;
    }
    json.generationConfig = config;
    return {
      body: JSON.stringify(json),
      model,
      ...(reasoning && caps.reasoningWire !== "none" ? { reasoning } : {}),
      sampling: sampling && config.temperature !== undefined,
    };
  }

  if (provider === "openai") {
    const responses = url.includes("/responses");
    if (!url.includes("/chat/completions") && !responses) return untouched;
    const model = typeof json.model === "string" ? json.model : "";
    if (!model || model.includes("image")) return untouched;
    const caps = effectiveTextCapabilities(provider, model);
    if (params.maxOutputTokens !== undefined) {
      if (responses) json.max_output_tokens = params.maxOutputTokens;
      else json.max_completion_tokens = params.maxOutputTokens;
    }
    const reasoning =
      params.reasoning && caps.reasoningWire === "openai-effort"
        ? clampReasoning(provider, model, params.reasoning)
        : undefined;
    // Re-derived whenever we own the field, so a learned refusal also strips a level the caller wrote itself.
    if (params.reasoning !== undefined || caps.reasoningWire === "none") {
      delete json.reasoning_effort;
      if (responses) delete json.reasoning;
    }
    if (reasoning) {
      if (responses) json.reasoning = { effort: reasoning };
      else json.reasoning_effort = reasoning;
    }
    const sampling = samplingAllowed(provider, model, reasoning);
    if (sampling) {
      if (params.temperature !== undefined) json.temperature = params.temperature;
    } else {
      delete json.temperature;
      delete json.top_p;
      delete json.logprobs;
      delete json.top_logprobs;
    }
    return {
      body: JSON.stringify(json),
      model,
      ...(reasoning ? { reasoning } : {}),
      sampling: sampling && (json.temperature !== undefined || json.top_p !== undefined),
    };
  }

  return untouched;
}

/** {@link prepareTextRequest}, body only. */
export function applyTextParams(provider: ProviderId, url: string, body: string, params: TextCallParams): string {
  return prepareTextRequest(provider, url, body, params).body;
}

export { REASONING_EFFORTS, type ReasoningEffort };
