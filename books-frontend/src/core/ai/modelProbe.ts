/**
 * Live compatibility checks: prove a model accepts the calls an action will make
 * BEFORE the action is switched to it.
 *
 * The offline invariants (`scripts/text-model-invariants.ts`) prove that we
 * shape requests the way the capability tables say. They cannot prove the
 * tables are right — only the provider can. A check sends a tiny version of one
 * call an action makes, with that action's own parameters, through the
 * production request path:
 *
 *   text  — structured JSON (every action), plain text, and an image input for
 *           the vision actions;
 *   image — generation at the configured quality and format, a reference edit,
 *           and a masked edit at the repair quality where the model takes masks;
 *   decision — one small choice question, whose answer must parse.
 *
 * It does not judge quality — that is what a person looking at a book is for.
 * It answers one question: "will this configuration throw?"
 *
 * Vocabulary:
 * - a PROBE is one distinct call shape (model + everything that changes the
 *   request), shared by every action that would send it;
 * - a CHECK is one provider call within a probe. Checks are independent (edits
 *   start from a fixed test image, not from the generation), so each one runs
 *   as its own request: progress is visible per call, and no single request
 *   can outlast the API's own time limit.
 *
 * Planning is pure. Running is transport-agnostic: the backend and the CLI each
 * supply credentials and the scope that applies text parameters exactly as
 * production does.
 */
import { z } from "zod";
import { getDecisionProvider, getImageProvider, getTextProvider } from "../providers";
import type { ProviderCredentials } from "../providers/types";
import type { ProviderId } from "../config/options";
import {
  CUSTOMER_IMAGE_TIER,
  resolveBoundImageModel,
  resolveDecisionModel,
  resolveTextModel,
  textActionEnabled,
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
  ALL_DECISION_ACTION_IDS,
  ALL_IMAGE_ACTION_IDS,
  ALL_TEXT_ACTION_IDS,
  type DecisionActionId,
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

/** How long a passing check is trusted for an unchanged call shape. */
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

/** A decision model behind one or more decision actions. Its timeout only bounds the wait; it does not change the request. */
export interface DecisionProbePlan {
  kind: "decision";
  signature: string;
  provider: ProviderId;
  modelId: string;
  actions: DecisionActionId[];
}

export type ProbePlan = TextProbePlan | ImageProbePlan | DecisionProbePlan;

export const PROBE_CHECKS = ["structured", "plain", "vision", "generate", "reference", "mask", "decide"] as const;
export type ProbeCheckName = (typeof PROBE_CHECKS)[number];

export const PROBE_CHECK_LABELS: Record<ProbeCheckName, string> = {
  structured: "Structured answer",
  plain: "Plain text",
  vision: "Image input",
  generate: "Generate",
  reference: "Edit with reference",
  mask: "Masked repair",
  decide: "Decision",
};

export type ProbeStatus = "pass" | "corrected" | "fail";

export interface ProbeCheck {
  name: ProbeCheckName;
  status: ProbeStatus;
  durationMs: number;
  /** Provider error, the correction that was learned, or a short note. */
  detail?: string;
  at: number;
}

/** All checks of one probe (the CLI's unit of report). */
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

/** A probe as the admin sees it before running: which checks it needs and which already passed. */
export interface PlannedProbe {
  signature: string;
  kind: ProbePlan["kind"];
  provider: ProviderId;
  modelId: string;
  actions: string[];
  /** One line: the settings this call shape is sent with. */
  summary: string;
  checks: { name: ProbeCheckName; receipt?: ProbeCheck }[];
}

/** What the planner and the publish gate report. */
export interface ProbeReport {
  /** True when every check of every changed call shape has a usable passing result. */
  ok: boolean;
  probes: PlannedProbe[];
  /** Call shapes the published configuration already makes, not checked. */
  unchanged: number;
  /** One line per check that failed or has not been run. */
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
    // A switched-off step makes no calls, so there is nothing to check.
    if (!textActionEnabled(config, action)) continue;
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

  for (const action of ALL_DECISION_ACTION_IDS) {
    const resolved = resolveDecisionModel(config, action);
    if (resolved.kind !== "model") continue;
    const { provider, id } = resolved.selection;
    const signature = ["decision", provider, id.trim().toLowerCase()].join("|");
    const existing = plans.get(signature);
    if (existing) (existing.actions as DecisionActionId[]).push(action);
    else plans.set(signature, { kind: "decision", signature, provider, modelId: id, actions: [action] });
  }

  return [...plans.values()];
}

/** Plans in `next` whose call shape the published configuration does not already make. */
export function changedProbePlans(next: ProbePlan[], published: ProbePlan[]): ProbePlan[] {
  const known = new Set(published.map((p) => p.signature));
  return next.filter((p) => !known.has(p.signature));
}

/** The provider calls a probe consists of, in the order they run. */
export function checksFor(plan: ProbePlan): ProbeCheckName[] {
  if (plan.kind === "text") return plan.vision ? ["structured", "plain", "vision"] : ["structured", "plain"];
  if (plan.kind === "decision") return ["decide"];
  return ["generate", ...(plan.referenceEditing ? (["reference"] as const) : []), ...(plan.maskEditing ? (["mask"] as const) : [])];
}

/** Where a check's result is kept: one call of one call shape. */
export function receiptKey(signature: string, check: ProbeCheckName): string {
  return `${signature}#${check}`;
}

/** A stored result that still counts: passed (or passed after a correction) and not expired. */
export function receiptUsable(receipt: ProbeCheck | undefined, now = Date.now()): boolean {
  return Boolean(receipt && receipt.status !== "fail" && now - receipt.at < PROBE_RECEIPT_TTL_MS);
}

/** One line describing what a call shape sends. */
export function describeProbePlan(plan: ProbePlan): string {
  if (plan.kind === "text") {
    const p = plan.params;
    return [
      `reasoning ${p.reasoning ?? "default"}`,
      p.temperature !== undefined ? `temperature ${p.temperature}` : null,
      p.maxOutputTokens !== undefined ? `${p.maxOutputTokens} tokens` : null,
      p.timeoutMs !== undefined ? `${Math.round(p.timeoutMs / 100) / 10}s limit` : null,
      plan.vision ? "with an image" : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (plan.kind === "decision") return "one choice question";
  return [
    `quality ${plan.quality ?? "default"}`,
    plan.format ? plan.format.toUpperCase() : null,
    plan.maskEditing ? `repairs at ${plan.repairQuality ?? "default"}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** A plan for the admin, with whatever stored results already cover its checks. */
export function plannedProbe(plan: ProbePlan, receipts: Record<string, ProbeCheck> = {}): PlannedProbe {
  return {
    signature: plan.signature,
    kind: plan.kind,
    provider: plan.provider,
    modelId: plan.modelId,
    actions: [...plan.actions],
    summary: describeProbePlan(plan),
    checks: checksFor(plan).map((name) => {
      const receipt = receipts[receiptKey(plan.signature, name)];
      return receipt ? { name, receipt } : { name };
    }),
  };
}

/** Problems that keep a set of planned probes from publishing. */
export function probeProblems(probes: PlannedProbe[], now = Date.now()): string[] {
  const out: string[] = [];
  for (const p of probes) {
    for (const c of p.checks) {
      if (receiptUsable(c.receipt, now)) continue;
      const label = `${p.provider}:${p.modelId} · ${PROBE_CHECK_LABELS[c.name]}`;
      out.push(c.receipt?.status === "fail" ? `${label} failed: ${c.receipt.detail ?? "error"}` : `${label} has not been checked.`);
    }
  }
  return out;
}

/** Rough number of provider calls a set of plans makes (for the cost warning). */
export function probeCallCount(plans: ProbePlan[]): { text: number; image: number; decision: number } {
  let text = 0;
  let image = 0;
  let decision = 0;
  for (const p of plans) {
    if (p.kind === "text") text += checksFor(p).length;
    else if (p.kind === "decision") decision += checksFor(p).length;
    else image += checksFor(p).length;
  }
  return { text, image, decision };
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
  /** A 1024×1024 PNG to edit (any simple picture). */
  sampleImage: () => Promise<string>;
  /** An opaque PNG the size of `imageBase64` with a transparent hole in the middle. */
  holeMask: (imageBase64: string) => Promise<string>;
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

const probeSchema = z.object({ ok: z.boolean(), word: z.string() });
const visionSchema = z.object({ color: z.string() });

/** The provider call behind one check. Returns a note for the report, or undefined. */
async function callFor(plan: ProbePlan, check: ProbeCheckName, deps: ProbeDeps, creds: ProviderCredentials): Promise<string | undefined> {
  if (plan.kind === "text") {
    const provider = getTextProvider(plan.provider);
    const signal = AbortSignal.timeout(plan.params.timeoutMs ?? 120_000);
    if (check === "structured") {
      // The adapter's own default temperature goes out, as in production, so a
      // model that refuses sampling is caught here.
      const out = await provider.generateStructured(creds, {
        model: plan.modelId,
        schemaName: "probe",
        schema: probeSchema,
        messages: [{ role: "user", content: 'Compatibility check. Reply with ok = true and word = "apple".' }],
        signal,
      });
      if (!out.ok) throw new Error(`The model answered ok = false (word "${out.word}").`);
      return undefined;
    }
    if (check === "plain") {
      const out = await provider.generateText(creds, {
        model: plan.modelId,
        messages: [{ role: "user", content: "Compatibility check. Reply with the single word: apple" }],
        temperature: 0.4,
        signal,
      });
      if (!out.text.trim()) throw new Error("The model returned no text.");
      return undefined;
    }
    if (check === "vision") {
      const out = await provider.generateStructured(creds, {
        model: plan.modelId,
        schemaName: "probe_vision",
        schema: visionSchema,
        messages: [{ role: "user", content: "What color is the square in the middle of the image? One word." }],
        images: [{ base64: PROBE_PNG, mimeType: "image/png" }],
        signal,
      });
      // A misread is a quality signal, not an incompatibility.
      return /red/i.test(out.color) ? undefined : `Answered "${out.color}" for a red square.`;
    }
    throw new Error(`"${check}" is not a text check.`);
  }

  if (plan.kind === "decision") {
    if (check !== "decide") throw new Error(`"${check}" is not a decision check.`);
    const provider = getDecisionProvider(plan.provider);
    if (!provider) throw new Error(`${plan.provider} has no decision API.`);
    // The adapter validates the answer (every question answered, a choice
    // that was offered), so a model that returns another shape fails here.
    const out = await provider.decide(creds, {
      model: plan.modelId,
      input: "A small red apple lies on a white kitchen table.",
      questions: {
        probe: {
          type: "choice",
          instructions: "Which fruit does the text mention?",
          options: { apple: "An apple", pear: "A pear", none: "No fruit, or another one" },
        },
      },
      signal: AbortSignal.timeout(30_000),
    });
    const answer = out.answers.probe;
    // A wrong pick is a quality signal, not an incompatibility.
    return answer?.type === "choice" && answer.choice === "apple" ? undefined : `Answered "${answer?.type === "choice" ? answer.choice : "?"}" for an apple.`;
  }

  const provider = getImageProvider(plan.provider);
  const output = plan.format ? { format: plan.format } : undefined;
  const signal = AbortSignal.timeout(280_000);
  let out;
  if (check === "generate") {
    out = await provider.generateImage(creds, {
      model: plan.modelId,
      prompt: "A single red apple on a plain white table, flat children's-book illustration.",
      size: PROBE_SIZE,
      quality: plan.quality,
      output,
      signal,
    });
  } else if (check === "reference") {
    out = await provider.generateImage(creds, {
      model: plan.modelId,
      prompt: "Redraw the reference picture as a flat children's-book illustration, keeping its composition.",
      size: PROBE_SIZE,
      quality: plan.quality,
      output,
      references: [{ base64: await deps.sampleImage(), mimeType: "image/png", label: "The picture" }],
      signal,
    });
  } else if (check === "mask") {
    const sample = await deps.sampleImage();
    out = await provider.generateImage(creds, {
      model: plan.modelId,
      prompt: "Replace only the masked area with a small yellow pear.",
      size: PROBE_SIZE,
      quality: plan.repairQuality,
      output,
      references: [{ base64: sample, mimeType: "image/png" }],
      mask: { base64: await deps.holeMask(sample), mimeType: "image/png" },
      signal,
    });
  } else {
    throw new Error(`"${check}" is not an image check.`);
  }
  if (!out.base64) throw new Error("No image returned.");
  return undefined;
}

/** Run one check against the live provider. Never throws: a failure is a result. */
export async function runProbeCheck(plan: ProbePlan, check: ProbeCheckName, deps: ProbeDeps): Promise<ProbeCheck> {
  const started = Date.now();
  const done = (status: ProbeStatus, detail?: string): ProbeCheck => ({
    name: check,
    status,
    durationMs: Date.now() - started,
    ...(detail ? { detail } : {}),
    at: Date.now(),
  });
  if (!checksFor(plan).includes(check)) return done("fail", `${PROBE_CHECK_LABELS[check]} is not part of this call shape.`);
  const creds = deps.credentials(plan.provider);
  if (!creds?.apiKey) return done("fail", `No ${plan.provider} API key is configured.`);
  try {
    const params = plan.kind === "text" ? plan.params : {};
    const { value, failedAttempts } = await deps.scoped(params, () => callFor(plan, check, deps, creds));
    if (failedAttempts.length) return done("corrected", `Passed after a refused first attempt: ${failedAttempts[0]}`);
    return done("pass", value);
  } catch (err) {
    return done("fail", errorText(err));
  }
}

export function summarizeProbe(plan: ProbePlan, checks: ProbeCheck[]): ProbeResult {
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

/** Every check of one probe, one after another. */
export async function runProbe(plan: ProbePlan, deps: ProbeDeps): Promise<ProbeResult> {
  const checks: ProbeCheck[] = [];
  for (const name of checksFor(plan)) checks.push(await runProbeCheck(plan, name, deps));
  return summarizeProbe(plan, checks);
}

/** Run plans with limited concurrency (the CLI). */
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

/** A one-line summary per failing or corrected probe, for a terminal report. */
export function describeProbeProblems(results: ProbeResult[]): string[] {
  return results
    .filter((r) => r.status !== "pass")
    .map((r) => {
      const bad = r.checks.filter((c) => c.status !== "pass");
      const what = bad.map((c) => `${PROBE_CHECK_LABELS[c.name]}: ${c.detail ?? c.status}`).join("; ");
      return `${r.provider}:${r.modelId} (${r.actions.join(", ")}) ${r.status === "fail" ? "failed" : "needed a correction"} — ${what}`;
    });
}

// ---- Durable check runs ----------------------------------------------------------------------

/**
 * Which admin screen a check run belongs to. Each admin has at most one run per
 * target (`modelCheckRuns/{uid}_{target}`), so a reopened tab finds it.
 */
export const MODEL_CHECK_TARGETS = ["model-setup", "generation-tuning", "all-models"] as const;
export type ModelCheckTarget = (typeof MODEL_CHECK_TARGETS)[number];

export type ModelCheckRunStatus =
  /** Checks are queued or running on the server. */
  | "running"
  /** Every check passed and the change is being published. */
  | "publishing"
  /** Every check passed; nothing was to be published (or "run checks now"). */
  | "passed"
  | "failed"
  | "stopped"
  /** Checked and published. */
  | "published"
  /** Checks passed, but the published setup changed since the run started: not published. */
  | "conflict"
  /** Checks passed, but publishing was refused (the reason is in `message`). */
  | "publish-failed";

export interface ModelCheckRunCheck {
  signature: string;
  name: ProbeCheckName;
  kind: ProbePlan["kind"];
  state: "queued" | "running" | "done";
  startedAt?: number;
  result?: ProbeCheck;
}

/** A check run as stored on the server and watched by the dashboard. */
export interface ModelCheckRun {
  runId: string;
  uid: string;
  target: ModelCheckTarget;
  status: ModelCheckRunStatus;
  /** Publish the draft when every check passes (the "Check & save" button). */
  publish: boolean;
  /** The draft the checks run against — kept so a closed tab can restore it. */
  draft: { config?: unknown; tuning?: unknown; costs?: unknown };
  probes: PlannedProbe[];
  /** By {@link receiptKey}. Checks with a usable earlier result are not listed. */
  checks: Record<string, ModelCheckRunCheck>;
  createdAt: number;
  updatedAt: number;
  finishedAt?: number;
  message?: string;
}

/** A check that has been "running" this long without a result is presumed lost (its worker died). */
export const MODEL_CHECK_STALL_MS = 12 * 60 * 1000;

/** Whether a run is still doing something. */
export function runActive(run: Pick<ModelCheckRun, "status"> | null | undefined): boolean {
  return run?.status === "running" || run?.status === "publishing";
}

/**
 * What a run comes to once its checks report — the rule the server applies after
 * every check. `wait` while any check is unfinished or the run is no longer
 * running (stopped, superseded, already decided); `publish` only when every
 * check passed and the run was asked to save.
 */
export function decideRunOutcome(
  run: Pick<ModelCheckRun, "status" | "publish" | "checks">,
): { kind: "wait" } | { kind: "failed"; failed: number } | { kind: "passed" } | { kind: "publish" } {
  if (run.status !== "running") return { kind: "wait" };
  const checks = Object.values(run.checks);
  if (checks.some((c) => c.state !== "done")) return { kind: "wait" };
  const failed = checks.filter((c) => !c.result || c.result.status === "fail").length;
  if (failed) return { kind: "failed", failed };
  return run.publish ? { kind: "publish" } : { kind: "passed" };
}
