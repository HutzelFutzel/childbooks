/**
 * Live compatibility probes: prove a model accepts the calls an action will make
 * BEFORE the action is switched to it.
 *
 * The offline invariants (`scripts/text-model-invariants.ts`) prove that we
 * shape requests the way the capability tables say. They cannot prove the
 * tables are right — only the provider can. A probe sends a tiny version of
 * each call shape an action uses, with that action's own parameters, through
 * the production request path:
 *
 *   text  — structured JSON (every action), plain text, and an image input for
 *           the vision actions;
 *   image — generation at the configured quality and format, a reference edit,
 *           and a masked edit at the repair quality where the model takes masks.
 *
 * It does not judge quality — that is what a person looking at a book is for.
 * It answers one question: "will this configuration throw?"
 *
 * Planning is pure and deduplicated: actions that would send identical requests
 * share one probe, and a probe is identified by a signature of everything that
 * changes the request, so a passing result can be reused until that changes.
 * Running is transport-agnostic: the backend and the CLI each supply credentials
 * and the scope that applies text parameters exactly as production does.
 */
import { z } from "zod";
import { getImageProvider, getTextProvider } from "../providers";
import type { ProviderCredentials } from "../providers/types";
import type { ProviderId } from "../config/options";
import {
  CUSTOMER_IMAGE_TIER,
  resolveBoundImageModel,
  resolveTextModel,
  type ModelConfig,
  type TextCallParams,
} from "../config/modelConfig";
import {
  capabilitiesFor,
  type CapabilityOverrides,
  type ImageFormat,
  type ImageQuality,
} from "../config/modelCapabilities";
import { resolveImageGenerationOptions } from "../config/imageGeneration";
import {
  generationIntentFor,
  generationTuningFor,
  configuredQuality,
  type GenerationTuningConfig,
} from "../config/generationTuning";
import {
  ALL_IMAGE_ACTION_IDS,
  ALL_TEXT_ACTION_IDS,
  type ImageActionId,
  type TextActionId,
} from "./actions";

/** Text actions that send an image with the prompt. */
export const VISION_TEXT_ACTIONS: ReadonlySet<TextActionId> = new Set<TextActionId>([
  "localize",
  "bindingPass",
  "extractArtStyle",
  "extractArtLook",
]);

/** How long a passing probe is trusted for an unchanged signature. */
export const PROBE_RECEIPT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Probe image size: accepted by every sizing mode (fixed trio, arbitrary, 1:1 bucket). */
const PROBE_SIZE = "1024x1024";

export interface TextProbePlan {
  kind: "text";
  signature: string;
  provider: ProviderId;
  modelId: string;
  params: TextCallParams;
  vision: boolean;
  actions: TextActionId[];
}

export interface ImageProbePlan {
  kind: "image";
  signature: string;
  provider: ProviderId;
  modelId: string;
  quality?: ImageQuality;
  format?: ImageFormat;
  /** Quality of in-place repairs (masked edits). */
  repairQuality?: ImageQuality;
  referenceEditing: boolean;
  maskEditing: boolean;
  actions: ImageActionId[];
}

export type ProbePlan = TextProbePlan | ImageProbePlan;

export type ProbeStatus = "pass" | "corrected" | "fail";

export interface ProbeCheck {
  name: string;
  status: ProbeStatus;
  durationMs: number;
  /** Provider error, the correction that was learned, or a short note. */
  detail?: string;
}

export interface ProbeResult {
  signature: string;
  kind: ProbePlan["kind"];
  provider: ProviderId;
  modelId: string;
  actions: string[];
  /** Worst status among the checks. */
  status: ProbeStatus;
  checks: ProbeCheck[];
  at: number;
}

/** What the admin's "Test" and the publish gate report. */
export interface ProbeReport {
  /** True when nothing failed (a correction is a warning, not a failure). */
  ok: boolean;
  /** Probes run now. */
  results: ProbeResult[];
  /** Earlier passing results reused for an unchanged call shape. */
  reused: ProbeResult[];
  /** Call shapes the published configuration already makes, not probed. */
  unchanged: number;
  /** One line per failing or corrected probe. */
  problems: string[];
}

// ---- Planning --------------------------------------------------------------------------------

function textSignature(provider: ProviderId, modelId: string, params: TextCallParams, vision: boolean): string {
  const p = params;
  return [
    "text",
    provider,
    modelId.trim().toLowerCase(),
    p.reasoning ?? "-",
    p.temperature ?? "-",
    p.maxOutputTokens ?? "-",
    p.timeoutMs ?? "-",
    vision ? "vision" : "plain",
  ].join("|");
}

function imageSignature(plan: Omit<ImageProbePlan, "signature" | "actions">): string {
  return [
    "image",
    plan.provider,
    plan.modelId.trim().toLowerCase(),
    plan.quality ?? "-",
    plan.format ?? "-",
    plan.repairQuality ?? "-",
    plan.referenceEditing ? "ref" : "noref",
    plan.maskEditing ? "mask" : "nomask",
  ].join("|");
}

/**
 * Every distinct call shape the configuration's customer-facing bindings make.
 * Unbound or empty slots plan nothing; the publish checks report those.
 */
export function planModelProbes(
  config: ModelConfig,
  tuning?: GenerationTuningConfig,
  overrides?: CapabilityOverrides,
): ProbePlan[] {
  const plans = new Map<string, ProbePlan>();

  for (const action of ALL_TEXT_ACTION_IDS) {
    const sel = resolveTextModel(config, action);
    if (!sel) continue;
    const params = sel.params ?? {};
    const vision = VISION_TEXT_ACTIONS.has(action);
    const signature = textSignature(sel.provider, sel.id, params, vision);
    const existing = plans.get(signature);
    if (existing) (existing.actions as TextActionId[]).push(action);
    else plans.set(signature, { kind: "text", signature, provider: sel.provider, modelId: sel.id, params, vision, actions: [action] });
  }

  for (const action of ALL_IMAGE_ACTION_IDS) {
    const sel = resolveBoundImageModel(config, action, CUSTOMER_IMAGE_TIER);
    if (!sel) continue;
    const caps = capabilitiesFor(sel, overrides);
    const actionTuning = generationTuningFor(tuning, action);
    const applied = resolveImageGenerationOptions(caps, generationIntentFor(actionTuning)).applied;
    const repair = configuredQuality(actionTuning.qualityControl.repairQuality);
    const base = {
      kind: "image" as const,
      provider: sel.provider,
      modelId: sel.id,
      quality: applied.quality,
      format: applied.format,
      repairQuality: repair && caps.outputs.qualityLevels.includes(repair) ? repair : undefined,
      referenceEditing: caps.operations.referenceEditing,
      maskEditing: caps.operations.maskEditing,
    };
    const signature = imageSignature(base);
    const existing = plans.get(signature);
    if (existing) (existing.actions as ImageActionId[]).push(action);
    else plans.set(signature, { ...base, signature, actions: [action] });
  }

  return [...plans.values()];
}

/** Plans in `next` whose call shape the published configuration does not already make. */
export function changedProbePlans(next: ProbePlan[], published: ProbePlan[]): ProbePlan[] {
  const known = new Set(published.map((p) => p.signature));
  return next.filter((p) => !known.has(p.signature));
}

/** Rough number of provider calls a set of plans makes (for the cost warning). */
export function probeCallCount(plans: ProbePlan[]): { text: number; image: number } {
  let text = 0;
  let image = 0;
  for (const p of plans) {
    if (p.kind === "text") text += p.vision ? 3 : 2;
    else image += 1 + (p.referenceEditing ? 1 : 0) + (p.maskEditing ? 1 : 0);
  }
  return { text, image };
}

// ---- Running ---------------------------------------------------------------------------------

export interface ProbeDeps {
  credentials: (provider: ProviderId) => ProviderCredentials | null;
  /**
   * Run `fn` the way production runs a call for an action with `params` (the
   * request preparation and its one learned retry), and report the attempts that
   * failed along the way. A call that succeeded only after a failed attempt
   * passed through a learned correction.
   */
  scoped: <T>(params: TextCallParams, fn: () => Promise<T>) => Promise<{ value: T; failedAttempts: string[] }>;
  /** An opaque PNG the size of `imageBase64` with a transparent hole in the middle. */
  holeMask?: (imageBase64: string) => Promise<string>;
}

/** 64×64 PNG: a red square on white. */
const PROBE_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAWElEQVR42u3ZQQ0AMAgEQaTgXw2OWhUl0MxlDcz74ixfAAAAAAAAAAAAAAC0ASrzaQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA8wAeGgAAAAAAAAAAAIBvABcmUR5ZxPAzrQAAAABJRU5ErkJggg==";

const RANK: Record<ProbeStatus, number> = { pass: 0, corrected: 1, fail: 2 };

function errorText(err: unknown): string {
  if (err && typeof err === "object") {
    const e = err as { message?: string; details?: unknown; status?: number };
    const details = typeof e.details === "string" ? e.details : e.details ? JSON.stringify(e.details) : "";
    return [e.status ? `HTTP ${e.status}` : "", e.message ?? "", details].filter(Boolean).join(" — ").slice(0, 600);
  }
  return String(err).slice(0, 600);
}

async function check(
  name: string,
  deps: ProbeDeps,
  params: TextCallParams,
  fn: () => Promise<string | undefined>,
): Promise<ProbeCheck> {
  const started = Date.now();
  try {
    const { value, failedAttempts } = await deps.scoped(params, fn);
    const durationMs = Date.now() - started;
    if (failedAttempts.length) {
      return { name, status: "corrected", durationMs, detail: `Passed after a refused first attempt: ${failedAttempts[0]}` };
    }
    return { name, status: "pass", durationMs, ...(value ? { detail: value } : {}) };
  } catch (err) {
    return { name, status: "fail", durationMs: Date.now() - started, detail: errorText(err) };
  }
}

function result(plan: ProbePlan, checks: ProbeCheck[]): ProbeResult {
  const status = checks.reduce<ProbeStatus>((worst, c) => (RANK[c.status] > RANK[worst] ? c.status : worst), "pass");
  return {
    signature: plan.signature,
    kind: plan.kind,
    provider: plan.provider,
    modelId: plan.modelId,
    actions: [...plan.actions],
    status,
    checks,
    at: Date.now(),
  };
}

const probeSchema = z.object({ ok: z.boolean(), word: z.string() });
const visionSchema = z.object({ color: z.string() });

async function runTextProbe(plan: TextProbePlan, deps: ProbeDeps, creds: ProviderCredentials): Promise<ProbeResult> {
  const provider = getTextProvider(plan.provider);
  const timeout = () => AbortSignal.timeout(plan.params.timeoutMs ?? 120_000);
  const checks: ProbeCheck[] = [];

  // The shape every action uses. The adapter's own default temperature goes out,
  // as it does in production, so a model that refuses sampling is caught here.
  checks.push(
    await check("structured output", deps, plan.params, async () => {
      const out = await provider.generateStructured(creds, {
        model: plan.modelId,
        schemaName: "probe",
        schema: probeSchema,
        messages: [{ role: "user", content: 'Compatibility check. Reply with ok = true and word = "apple".' }],
        signal: timeout(),
      });
      if (!out.ok) throw new Error(`The model answered ok = false (word "${out.word}").`);
      return undefined;
    }),
  );

  checks.push(
    await check("plain text", deps, plan.params, async () => {
      const out = await provider.generateText(creds, {
        model: plan.modelId,
        messages: [{ role: "user", content: "Compatibility check. Reply with the single word: apple" }],
        temperature: 0.4,
        signal: timeout(),
      });
      if (!out.text.trim()) throw new Error("The model returned no text.");
      return undefined;
    }),
  );

  if (plan.vision) {
    checks.push(
      await check("image input", deps, plan.params, async () => {
        const out = await provider.generateStructured(creds, {
          model: plan.modelId,
          schemaName: "probe_vision",
          schema: visionSchema,
          messages: [{ role: "user", content: "What color is the square in the middle of the image? One word." }],
          images: [{ base64: PROBE_PNG, mimeType: "image/png" }],
          signal: timeout(),
        });
        // Not a pass/fail on the answer: a misread is a quality signal, not an incompatibility.
        return /red/i.test(out.color) ? undefined : `Answered "${out.color}" for a red square.`;
      }),
    );
  }
  return result(plan, checks);
}

async function runImageProbe(plan: ImageProbePlan, deps: ProbeDeps, creds: ProviderCredentials): Promise<ProbeResult> {
  const provider = getImageProvider(plan.provider);
  const checks: ProbeCheck[] = [];
  const output = plan.format ? { format: plan.format } : undefined;
  let base: { base64: string; mimeType: string } | null = null;

  checks.push(
    await check("generate", deps, {}, async () => {
      const out = await provider.generateImage(creds, {
        model: plan.modelId,
        prompt: "A single red apple on a plain white table, flat children's-book illustration.",
        size: PROBE_SIZE,
        quality: plan.quality,
        output,
        signal: AbortSignal.timeout(300_000),
      });
      if (!out.base64) throw new Error("No image returned.");
      base = { base64: out.base64, mimeType: out.mimeType };
      return undefined;
    }),
  );

  if (plan.referenceEditing) {
    checks.push(
      await check("reference edit", deps, {}, async () => {
        if (!base) throw new Error("Skipped: generation failed, so there was no image to edit.");
        const out = await provider.generateImage(creds, {
          model: plan.modelId,
          prompt: "The same apple from the reference image, now green. Keep the composition.",
          size: PROBE_SIZE,
          quality: plan.quality,
          output,
          references: [{ ...base, label: "The apple" }],
          signal: AbortSignal.timeout(300_000),
        });
        if (!out.base64) throw new Error("No image returned.");
        return undefined;
      }),
    );
  }

  if (plan.maskEditing && deps.holeMask) {
    checks.push(
      await check("masked edit", deps, {}, async () => {
        if (!base) throw new Error("Skipped: generation failed, so there was no image to edit.");
        const mask = await deps.holeMask!(base.base64);
        const out = await provider.generateImage(creds, {
          model: plan.modelId,
          prompt: "Replace only the masked area with a small yellow pear.",
          size: PROBE_SIZE,
          quality: plan.repairQuality,
          output,
          references: [base],
          mask: { base64: mask, mimeType: "image/png" },
          signal: AbortSignal.timeout(300_000),
        });
        if (!out.base64) throw new Error("No image returned.");
        return undefined;
      }),
    );
  }
  return result(plan, checks);
}

/** Run one plan against the live provider. Never throws: a failure is a result. */
export async function runProbe(plan: ProbePlan, deps: ProbeDeps): Promise<ProbeResult> {
  const creds = deps.credentials(plan.provider);
  if (!creds?.apiKey) {
    return result(plan, [{ name: "credentials", status: "fail", durationMs: 0, detail: `No ${plan.provider} API key is configured.` }]);
  }
  return plan.kind === "text" ? runTextProbe(plan, deps, creds) : runImageProbe(plan, deps, creds);
}

/** Run plans with limited concurrency (text probes are fast; image probes are not). */
export async function runProbes(plans: ProbePlan[], deps: ProbeDeps, concurrency = 3): Promise<ProbeResult[]> {
  const results: ProbeResult[] = new Array(plans.length);
  let next = 0;
  const worker = async () => {
    while (next < plans.length) {
      const i = next++;
      results[i] = await runProbe(plans[i]!, deps);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, plans.length) }, worker));
  return results;
}

/** A one-line summary per failing or corrected probe, for an error message. */
export function describeProbeProblems(results: ProbeResult[]): string[] {
  return results
    .filter((r) => r.status !== "pass")
    .map((r) => {
      const bad = r.checks.filter((c) => c.status !== "pass");
      const what = bad.map((c) => `${c.name}: ${c.detail ?? c.status}`).join("; ");
      return `${r.provider}:${r.modelId} (${r.actions.join(", ")}) ${r.status === "fail" ? "failed" : "needed a correction"} — ${what}`;
    });
}
