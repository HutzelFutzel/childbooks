/**
 * What each text model accepts — the text-side twin of `modelCapabilities.ts`.
 *
 * Every model generation changes which reasoning levels exist and whether
 * sampling parameters (`temperature`, `top_p`) may be sent. Writing that as
 * `if (model.startsWith(...))` checks inside the request builder is how a
 * provider adapter turns into spaghetti, so it lives here as data instead:
 *
 *   provider baseline → model-family profiles (by priority) → this process's
 *   learned corrections (see `providers/textParams.ts`)
 *
 * Adding a model family is one entry in {@link TEXT_MODEL_PROFILES}; nothing
 * that builds a request changes. A model nobody wrote down still runs: it gets
 * its provider's baseline, and a refusal from the API is learned once and
 * never repeated.
 *
 * When the documentation is unclear, an entry must err in the direction that
 * cannot fail: claim fewer reasoning levels and less sampling freedom than the
 * model may have. A model asked for `low` instead of `none` is slightly slower;
 * a model sent `none` when it refuses it is a failed turn.
 */
import type { ProviderId } from "./options";

/**
 * How hard a text model thinks before answering, in one vocabulary for every
 * provider. Ordered from least to most. `providers/textParams.ts` maps a level
 * onto each API and snaps it to the nearest level the model accepts.
 */
export const REASONING_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

export function reasoningRank(level: ReasoningEffort): number {
  return REASONING_EFFORTS.indexOf(level);
}

/** How the reasoning level reaches the provider. A transport, so admin data cannot invent one. */
export type ReasoningWire =
  /** No reasoning control: the field is never sent. */
  | "none"
  /** OpenAI `reasoning_effort` (Chat Completions) / `reasoning.effort` (Responses). */
  | "openai-effort"
  /** Gemini 3+ `thinkingConfig.thinkingLevel`. */
  | "gemini-level"
  /** Gemini 2.5 `thinkingConfig.thinkingBudget` in tokens. */
  | "gemini-budget";

/**
 * When `temperature` / `top_p` may be sent.
 *
 * - `always` — classic sampling models.
 * - `reasoningOff` — only when the request's reasoning level is `none`
 *   (OpenAI GPT-5.1 and later: "when reasoning effort is not none, remove
 *   temperature, top_p and logprobs").
 * - `never` — the model only takes its own defaults (o-series, GPT-5).
 */
export type SamplingSupport = "always" | "reasoningOff" | "never";

export interface TextModelCapabilities {
  /** Stable profile name, for logs and the admin. */
  profile: string;
  reasoningWire: ReasoningWire;
  /** Levels the model accepts, in {@link REASONING_EFFORTS} order. Empty with wire `none`. */
  reasoningLevels: readonly ReasoningEffort[];
  sampling: SamplingSupport;
}

const ALL_LEVELS = REASONING_EFFORTS;
/** GPT-6 family: `minimal` was removed; `xhigh` and `max` were added. */
const GPT6_LEVELS: readonly ReasoningEffort[] = ["none", "low", "medium", "high", "xhigh", "max"];
const GPT6_LEVELS_NO_NONE: readonly ReasoningEffort[] = ["low", "medium", "high", "xhigh", "max"];

const PROVIDER_DEFAULTS: Record<ProviderId, TextModelCapabilities> = {
  // An OpenAI id nothing below recognises (gpt-4o, gpt-4.1, a fine-tune…):
  // a classic chat model. Sending it a reasoning field would be the error.
  openai: { profile: "openai-chat", reasoningWire: "none", reasoningLevels: [], sampling: "always" },
  google: { profile: "gemini-default", reasoningWire: "none", reasoningLevels: [], sampling: "always" },
};

type TextCapabilityPatch = Partial<TextModelCapabilities>;

/**
 * Model-family profiles. Every matching entry applies, lowest priority first,
 * so a specific line (one model) only states what differs from its family.
 * Matches are anchored and tolerate dated snapshots (`…-2026-09-22`).
 */
export const TEXT_MODEL_PROFILES: readonly {
  provider: ProviderId;
  match: RegExp;
  priority: number;
  caps: TextCapabilityPatch;
}[] = [
  // ---- OpenAI ----
  {
    provider: "openai",
    match: /^o\d+(?:$|-)/,
    priority: 10,
    caps: { profile: "openai-o-series", reasoningWire: "openai-effort", reasoningLevels: ["low", "medium", "high"], sampling: "never" },
  },
  {
    provider: "openai",
    match: /^gpt-5(?:$|-)/,
    priority: 10,
    caps: { profile: "openai-gpt-5", reasoningWire: "openai-effort", reasoningLevels: ["minimal", "low", "medium", "high"], sampling: "never" },
  },
  {
    provider: "openai",
    match: /^gpt-5\.\d+(?:$|-)/,
    priority: 10,
    caps: { profile: "openai-gpt-5.x", reasoningWire: "openai-effort", reasoningLevels: ["none", "low", "medium", "high"], sampling: "reasoningOff" },
  },
  // GPT-6 and every later generation, until written down otherwise. Without
  // `none`: Astra and GPT-6.1+ Sol refuse it, and a future model that takes it
  // costs a little speed, not a failed call.
  {
    provider: "openai",
    match: /^gpt-(?:[6-9]|\d{2,})(?:\.\d+)?(?:$|-)/,
    priority: 20,
    caps: { profile: "openai-gpt-6", reasoningWire: "openai-effort", reasoningLevels: GPT6_LEVELS_NO_NONE, sampling: "reasoningOff" },
  },
  // The original GPT-6 Sol and Luna accept `none` (the low-latency guide lines run on it).
  {
    provider: "openai",
    match: /^gpt-6-(?:sol|luna)(?:$|-)/,
    priority: 30,
    caps: { profile: "openai-gpt-6-sol-luna", reasoningLevels: GPT6_LEVELS },
  },

  // ---- Google ----
  {
    provider: "google",
    match: /^gemini-2\.5(?:$|-)/,
    priority: 10,
    caps: { profile: "gemini-2.5", reasoningWire: "gemini-budget", reasoningLevels: ["none", "minimal", "low", "medium", "high"] },
  },
  {
    // Pro models refuse a zero thinking budget.
    provider: "google",
    match: /^gemini-2\.5-pro(?:$|-)/,
    priority: 20,
    caps: { profile: "gemini-2.5-pro", reasoningLevels: ["minimal", "low", "medium", "high"] },
  },
  {
    // Gemini 3+: there is no "off"; `minimal` is the floor.
    provider: "google",
    match: /^gemini-(?:[3-9]|\d{2,})(?:\.\d+)?(?:$|-)/,
    priority: 10,
    caps: { profile: "gemini-3", reasoningWire: "gemini-level", reasoningLevels: ["minimal", "low", "medium", "high"] },
  },
  {
    // Answers a `minimal` thinking level with a 400.
    provider: "google",
    match: /^gemini-3\.[89](?:$|-)/,
    priority: 20,
    caps: { profile: "gemini-3.8", reasoningLevels: ["low", "medium", "high"] },
  },
  // Gemini 4 and later, until written down otherwise (ai.google.dev thinking
  // guide and Gemini 4 migration checklist): `low` is the floor and `minimal` is
  // rejected with an error; `temperature`, `top_p` and `top_k` are to be removed
  // (in-range values are ignored, out-of-range ones are a 400).
  {
    provider: "google",
    match: /^gemini-(?:[4-9]|\d{2,})(?:\.\d+)?(?:$|-)/,
    priority: 20,
    caps: { profile: "gemini-4", reasoningLevels: ["low", "medium", "high"], sampling: "never" },
  },
  // Neon and Hydrogen add `xhigh` (and default to `high`).
  {
    provider: "google",
    match: /^gemini-4-(?:neon|hydrogen)(?:$|-)/,
    priority: 30,
    caps: { profile: "gemini-4-neon-hydrogen", reasoningLevels: ["low", "medium", "high", "xhigh"] },
  },
];

/** The shipped capabilities of a text model: provider baseline, then every matching profile. */
export function textCapabilitiesFor(provider: ProviderId, modelId: string): TextModelCapabilities {
  const id = modelId.trim().toLowerCase();
  let caps: TextModelCapabilities = { ...(PROVIDER_DEFAULTS[provider] ?? PROVIDER_DEFAULTS.openai) };
  for (const entry of [...TEXT_MODEL_PROFILES].sort((a, b) => a.priority - b.priority)) {
    if (entry.provider === provider && entry.match.test(id)) caps = { ...caps, ...entry.caps };
  }
  if (caps.reasoningWire === "none") caps = { ...caps, reasoningLevels: [] };
  // Keep the list in vocabulary order whatever order a profile wrote it in.
  return { ...caps, reasoningLevels: ALL_LEVELS.filter((l) => caps.reasoningLevels.includes(l)) };
}
