/**
 * When a configured text model is gone at its provider (retired, renamed), the
 * call is asked once more on another text slot the admin configured for the
 * same provider, and the admin is told which slot to fix.
 *
 * `meteredFetch` (usage.ts) is the one place every backend provider call goes
 * through, so every text action gets this, not just one route. The rules of
 * what counts as gone and which slot stands in are pure and shared
 * (`books-frontend/src/core/providers/modelGone.ts`); this module adds the
 * admin's model setup, a short memory of gone models (so the rest of a run goes
 * straight to the stand-in instead of collecting a 404 per call), and the alert.
 *
 * Model checks (`modelProbes.ts`) run inside {@link withExactModels}: a check of
 * a gone model must fail, not pass on its stand-in.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { getModelConfig } from "./appConfig";
import { raiseAlert } from "./alerts";
import { fallbackTextSlot, textSlotsNaming, type TextSlotFallback } from "../../books-frontend/src/core/providers/modelGone";
import type { ProviderId } from "../../books-frontend/src/core/config/options";
import type { TextSpeed } from "../../books-frontend/src/core/config/modelConfig";

/** What the admin's setup says about a gone model: where it is set, and what stands in. */
export interface GoneModelPlan {
  fallback: TextSlotFallback | null;
  goneIn: TextSpeed[];
}

const exactStorage = new AsyncLocalStorage<true>();

/** Run `fn` so that a gone model fails as it is, with no stand-in (model checks). */
export function withExactModels<T>(fn: () => Promise<T>): Promise<T> {
  return exactStorage.run(true, fn);
}

/** Whether calls made here may move to a stand-in model. */
export function modelFallbackAllowed(): boolean {
  return !exactStorage.getStore();
}

/** How long a model that answered "gone" is taken as gone before it is asked again. */
const GONE_TTL_MS = 10 * 60_000;
const gone = new Map<string, number>();
const goneKey = (provider: ProviderId, model: string) => `${provider}:${model.trim().toLowerCase()}`;

export function isKnownGone(provider: ProviderId, model: string): boolean {
  const until = gone.get(goneKey(provider, model));
  if (until === undefined) return false;
  if (until > Date.now()) return true;
  gone.delete(goneKey(provider, model));
  return false;
}

/** Remember that `model` is gone, and tell the admin (once per model). */
export function noteModelGone(provider: ProviderId, model: string, detail: string, plan: GoneModelPlan): void {
  const { fallback, goneIn } = plan;
  const first = !isKnownGone(provider, model);
  gone.set(goneKey(provider, model), Date.now() + GONE_TTL_MS);
  if (!first) return;
  const providerName = provider === "google" ? "Google" : "OpenAI";
  const slots = goneIn.length ? `the ${goneIn.join(" and ")} text slot${goneIn.length > 1 ? "s" : ""}` : "a text step's own model";
  const where = "Choose a current model in Admin → Settings → Models & rates.";
  const message = fallback
    ? `${providerName} no longer serves the text model "${model}" set in ${slots}. Text steps that use it now run on "${fallback.id}" (the ${fallback.speed} slot) instead, so they keep working but may write differently and cost a different amount. ${where}`
    : `${providerName} no longer serves the text model "${model}" set in ${slots}, and no other ${providerName} text slot is set to stand in. Every text step bound to it fails (book translation, stories, the guide). ${where}`;
  console.error(`[models] ${provider}:${model} is gone (${detail}); ${fallback ? `standing in with ${fallback.id}` : "no stand-in configured"}`);
  void raiseAlert({
    severity: fallback ? "warning" : "critical",
    kind: fallback ? "aiModelGone" : "aiModelGoneNoFallback",
    ref: `${provider}_${model.replace(/[^A-Za-z0-9._-]/g, "_")}`.slice(0, 200),
    message,
    meta: { provider, model, detail: detail.slice(0, 300), ...(fallback ? { fallback: fallback.id, fallbackSlot: fallback.speed } : {}), goneIn },
  });
}

/** The admin's stand-in for a gone model on this provider (null when none), and the slots that name it. */
export async function planForGoneModel(provider: ProviderId, model: string): Promise<GoneModelPlan> {
  try {
    const cfg = await getModelConfig();
    return {
      fallback: fallbackTextSlot(cfg, provider, model, (id) => isKnownGone(provider, id)),
      goneIn: textSlotsNaming(cfg, provider, model),
    };
  } catch {
    return { fallback: null, goneIn: [] };
  }
}
