/**
 * A text model the admin configured that the provider no longer serves.
 *
 * Providers retire model ids. Until an admin picks a current one in Models &
 * rates, every call bound to the old id fails with a 404, and the reader sees
 * a step that did nothing. The backend's provider fetch (`functions/src/usage.ts`)
 * reads such a refusal with {@link isModelGoneResponse}, asks the same call
 * once more on another of the admin's own text slots for that provider
 * ({@link fallbackTextSlot}), and raises an admin alert naming the slot to fix.
 *
 * The fallback is never a model id written in code: it is always one the admin
 * configured. It stays on the same provider because the request is already
 * shaped for that provider's API (and keyed with its credentials).
 *
 * Pure, so the invariants (`scripts/text-model-invariants.ts`) can hold it.
 */
import type { ProviderId } from "../config/options";
import { TEXT_SPEEDS, type ModelConfig, type TextSpeed } from "../config/modelConfig";

function errorOf(body: string): { message: string; code: string; status: string } {
  try {
    const json = JSON.parse(body) as { error?: unknown };
    const raw = Array.isArray(json.error) ? json.error[0] : json.error;
    const error = (raw && typeof raw === "object" ? raw : {}) as { message?: unknown; code?: unknown; status?: unknown; type?: unknown };
    return {
      message: typeof error.message === "string" ? error.message : "",
      code: typeof error.code === "string" ? error.code : "",
      status: typeof error.status === "string" ? error.status : "",
    };
  } catch {
    return { message: body, code: "", status: "" };
  }
}

const GONE_WORDING =
  /\bmodels?\b[^.]*\b(not found|does not exist|no longer (available|supported|served)|has been (deprecated|retired|discontinued|shut down)|is not supported for (generate|streamGenerate)Content)/i;

/**
 * Whether a failed provider response says the requested model is gone (or was
 * never there): OpenAI's `model_not_found`, Gemini's 404 `NOT_FOUND` ("models/…
 * is not found for API version …, or is not supported for generateContent"),
 * a 410, or a 400 that says so in words. A refused SETTING ("… is not supported
 * with this model") is not a gone model: `textParams.ts` handles that.
 */
export function isModelGoneResponse(status: number, body: string): boolean {
  const error = errorOf(body);
  if (error.code === "model_not_found") return true;
  const mentionsModel = !error.message || /\bmodels?\b/i.test(error.message);
  if ((status === 404 || status === 410 || error.status === "NOT_FOUND") && mentionsModel) return true;
  return status === 400 && GONE_WORDING.test(error.message);
}

/** The model a text request names: Gemini in its URL, OpenAI in its body. */
export function requestModelOf(provider: ProviderId, url: string, body: string | undefined): string | undefined {
  if (provider === "google") {
    const m = url.match(/\/models\/([^:/?]+)/);
    if (m?.[1]) return decodeURIComponent(m[1]);
  }
  if (typeof body !== "string") return undefined;
  try {
    const model = (JSON.parse(body) as { model?: unknown }).model;
    return typeof model === "string" && model ? model : undefined;
  } catch {
    return undefined;
  }
}

/** The same request, naming another model. Null when the request does not name one we can find. */
export function withRequestModel(
  provider: ProviderId,
  url: string,
  body: string,
  model: string,
): { url: string; body: string } | null {
  if (provider === "google") {
    if (!/\/models\/[^:/?]+/.test(url)) return null;
    return { url: url.replace(/\/models\/[^:/?]+/, `/models/${encodeURIComponent(model)}`), body };
  }
  try {
    const json = JSON.parse(body) as Record<string, unknown>;
    if (typeof json.model !== "string") return null;
    return { url, body: JSON.stringify({ ...json, model }) };
  } catch {
    return null;
  }
}

const same = (a: string | undefined, b: string) => (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();

/** The text slots of a provider that name `model` (empty: no slot does, e.g. an action's own exact model). */
export function textSlotsNaming(cfg: ModelConfig, provider: ProviderId, model: string): TextSpeed[] {
  const slots = (cfg.slots.text[provider] ?? {}) as Partial<Record<TextSpeed, string>>;
  return TEXT_SPEEDS.filter((speed) => same(slots[speed], model));
}

export interface TextSlotFallback {
  /** The configured model to ask instead. */
  id: string;
  /** The slot it is configured in. */
  speed: TextSpeed;
}

/**
 * Another configured text slot of the same provider to run a call on whose
 * model is gone: the nearest speed first (slow → fast → ultrafast), and among
 * equally near ones the stronger. Never the gone model itself, nor one `skip`
 * already knows to be gone. Null when the admin configured no other model.
 */
export function fallbackTextSlot(
  cfg: ModelConfig,
  provider: ProviderId,
  gone: string,
  skip: (id: string) => boolean = () => false,
): TextSlotFallback | null {
  const slots = (cfg.slots.text[provider] ?? {}) as Partial<Record<TextSpeed, string>>;
  const goneIn = textSlotsNaming(cfg, provider, gone);
  const index = (speed: TextSpeed) => TEXT_SPEEDS.indexOf(speed);
  // Not in a slot (an action's own exact model): start from the strongest.
  const anchor = goneIn.length > 0 ? Math.max(...goneIn.map(index)) : TEXT_SPEEDS.length - 1;
  const order = [...TEXT_SPEEDS].sort((a, b) => Math.abs(index(a) - anchor) - Math.abs(index(b) - anchor) || index(b) - index(a));
  for (const speed of order) {
    const id = slots[speed]?.trim();
    if (id && !same(id, gone) && !skip(id)) return { id, speed };
  }
  return null;
}
