/**
 * The admin safety gate for model changes: a model configuration is published
 * only when every call it introduces has passed a live check
 * (`core/ai/modelProbe.ts`).
 *
 * The flow the admin dashboard drives:
 *   1. PLAN  — which checks the draft needs, and which already passed (free).
 *   2. RUN   — one check per request, so the dashboard shows progress per call
 *              and no request can outlast the API's time limit.
 *   3. SAVE  — the publish routes call {@link assertModelChangesPass}, which only
 *              reads results: a save never spends money and never waits on a provider.
 *
 * - Only what CHANGES is checked: a call shape the published configuration
 *   already makes is trusted, so switching away from a provider that is down
 *   is never blocked by that provider.
 * - Results are kept per check (`appConfig/modelProbes`, admin-only) for
 *   {@link PROBE_RECEIPT_TTL_MS}, so a check is paid for once.
 * - Check spend is recorded against the admin like any other admin AI call.
 */
import "./providerHttp";
import sharp from "sharp";
import { FieldPath, FieldValue, getFirestore } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
import { serverConfig } from "./config";
import { recordUsage, withUsage, type UsageEvent } from "./usage";
import { withExactModels } from "./modelFallback";
import { buildHoleMask } from "./imaging";
import { getGenerationTuningConfig, getModelConfig } from "./appConfig";
import type { ModelConfig } from "../../books-frontend/src/core/config/modelConfig";
import type { GenerationTuningConfig } from "../../books-frontend/src/core/config/generationTuning";
import {
  PROBE_CHECKS,
  PROBE_RECEIPT_TTL_MS,
  changedProbePlans,
  planModelProbes,
  plannedProbe,
  probeProblems,
  receiptKey,
  runProbeCheck,
  type ProbeCheck,
  type ProbeCheckName,
  type ProbeDeps,
  type ProbePlan,
  type ProbeReport,
} from "../../books-frontend/src/core/ai/modelProbe";

export type { ProbeReport };

const RECEIPTS_DOC = "appConfig/modelProbes";

type Receipts = Record<string, ProbeCheck>;

async function readReceipts(): Promise<Receipts> {
  ensureAdmin();
  const snap = await getFirestore().doc(RECEIPTS_DOC).get();
  const data = snap.exists ? (snap.data() as { receipts?: Receipts }) : undefined;
  return data?.receipts ?? {};
}

/** One result, merged in place: parallel checks must not overwrite each other. */
async function writeReceipt(key: string, check: ProbeCheck): Promise<void> {
  ensureAdmin();
  // `set` with merge takes map keys literally (no dot-path parsing), which the
  // signatures need: they contain ".", ":" and "|".
  await getFirestore()
    .doc(RECEIPTS_DOC)
    .set({ receipts: { [key]: check }, updatedAt: Date.now() }, { merge: true });
}

/** Drop expired results so the document stays small. Best-effort. */
async function pruneReceipts(receipts: Receipts): Promise<void> {
  const now = Date.now();
  const expired = Object.entries(receipts).filter(([, r]) => now - r.at >= PROBE_RECEIPT_TTL_MS);
  if (!expired.length) return;
  const args: unknown[] = [];
  for (const [key] of expired) args.push(new FieldPath("receipts", key), FieldValue.delete());
  try {
    const [first, second, ...rest] = args;
    await getFirestore().doc(RECEIPTS_DOC).update(first as FieldPath, second, ...rest);
  } catch (err) {
    console.warn("[modelProbe] could not prune old results", err);
  }
}

let sample: Promise<string> | null = null;
/** A 1024×1024 test picture: a red square on white. */
function sampleImage(): Promise<string> {
  sample ??= (async () => {
    const size = 1024;
    const data = Buffer.alloc(size * size * 3, 255);
    for (let y = 352; y < 672; y++) {
      for (let x = 352; x < 672; x++) {
        const i = (y * size + x) * 3;
        data[i + 1] = 40;
        data[i + 2] = 40;
      }
    }
    const png = await sharp(data, { raw: { width: size, height: size, channels: 3 } }).png().toBuffer();
    return png.toString("base64");
  })();
  return sample;
}

function probeDeps(events: UsageEvent[]): ProbeDeps {
  const cfg = serverConfig();
  return {
    credentials: (provider) => {
      const apiKey = provider === "openai" ? cfg.openaiApiKey : cfg.googleApiKey;
      return apiKey ? { apiKey } : null;
    },
    // The production request path: `meteredFetch` prepares the body for the model
    // and retries once after a learned refusal; the scope's stats say whether it had to.
    // A gone model must fail its check, so no stand-in model answers for it here.
    scoped: async (params, fn) => {
      const { value, events: scoped, stats } = await withExactModels(() => withUsage(fn, params));
      events.push(...scoped);
      return { value, failedAttempts: (stats.failed ?? []).map((f) => `${f.status ?? ""} ${f.error}`.trim()) };
    },
    sampleImage,
    holeMask: async (imageBase64) => {
      const mask = await buildHoleMask({
        page: Buffer.from(imageBase64, "base64"),
        box: { x: 0.35, y: 0.35, width: 0.3, height: 0.3 },
        paddingFrac: 0,
      });
      return mask.toString("base64");
    },
  };
}

interface DraftInput {
  /** The draft model setup; the published one when absent. */
  config?: ModelConfig;
  /** The draft generation tuning; the published one when absent. */
  tuning?: GenerationTuningConfig;
}

async function candidates(input: DraftInput & { scope?: "changed" | "all" }): Promise<{ plans: ProbePlan[]; unchanged: number }> {
  const [publishedConfig, publishedTuning] = await Promise.all([getModelConfig(), getGenerationTuningConfig()]);
  const config = input.config ?? publishedConfig;
  const next = planModelProbes(config, input.tuning ?? publishedTuning, config.capabilities);
  if (input.scope === "all") return { plans: next, unchanged: 0 };
  const published = planModelProbes(publishedConfig, publishedTuning, publishedConfig.capabilities);
  const plans = changedProbePlans(next, published);
  return { plans, unchanged: next.length - plans.length };
}

/**
 * Which checks a draft needs, with the results that already cover them. Free:
 * nothing is sent to a provider. `force` hides earlier results so every check
 * shows as needed (the dashboard's "check again").
 */
export async function planModelChecks(input: DraftInput & { scope?: "changed" | "all"; force?: boolean }): Promise<ProbeReport> {
  const [{ plans, unchanged }, receipts] = await Promise.all([candidates(input), readReceipts()]);
  void pruneReceipts(receipts);
  const probes = plans.map((p) => plannedProbe(p, input.force ? {} : receipts));
  const problems = probeProblems(probes);
  return { ok: problems.length === 0, probes, unchanged, problems };
}

/** Run one check of one call shape the draft makes, and keep its result. */
export async function runModelCheck(
  input: DraftInput & { uid: string; signature: string; check: string },
): Promise<ProbeCheck> {
  const check = input.check as ProbeCheckName;
  if (!(PROBE_CHECKS as readonly string[]).includes(check)) throw new Error(`Unknown check "${input.check}".`);
  // Only call shapes the draft really makes can be run: the endpoint is not a
  // free-form proxy to the provider.
  const { plans } = await candidates({ ...input, scope: "all" });
  const plan = plans.find((p) => p.signature === input.signature);
  if (!plan) throw new Error("That model call is not part of this setup. Reload and check again.");
  const events: UsageEvent[] = [];
  const result = await runProbeCheck(plan, check, probeDeps(events));
  console.info(`[modelProbe] ${plan.provider}:${plan.modelId} ${check} → ${result.status} in ${result.durationMs}ms (${input.uid})`);
  await Promise.all([
    writeReceipt(receiptKey(plan.signature, check), result),
    events.length ? recordUsage(input.uid, "modelProbe", events) : Promise.resolve(),
  ]);
  return result;
}

/** Thrown by the publish routes when a change has not passed; carries the report for the dashboard. */
export class ProbeGateError extends Error {
  constructor(readonly report: ProbeReport) {
    const failed = report.problems.filter((p) => / failed: /.test(p)).length;
    super(
      failed
        ? `Not published: ${failed} model check${failed === 1 ? "" : "s"} failed. ${report.problems.find((p) => / failed: /.test(p))}`
        : `Not published: ${report.problems.length} model check${report.problems.length === 1 ? "" : "s"} still to run. Run the checks, then save.`,
    );
    this.name = "ProbeGateError";
  }
}

/**
 * The publish gate. Reads results only — it never calls a provider, so a save
 * is fast and free; the dashboard runs the checks first.
 */
export async function assertModelChangesPass(input: DraftInput): Promise<ProbeReport> {
  const report = await planModelChecks({ ...input, scope: "changed" });
  if (!report.ok) throw new ProbeGateError(report);
  return report;
}
