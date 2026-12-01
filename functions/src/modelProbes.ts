/**
 * The admin safety gate for model changes: a model configuration is published
 * only when the call shapes it introduces have passed a live probe
 * (`core/ai/modelProbe.ts`).
 *
 * - Only what CHANGES is probed: a call shape the published configuration
 *   already makes is trusted, so switching away from a provider that is down
 *   is never blocked by that provider.
 * - A passing result is kept as a receipt keyed by the call shape's signature
 *   (`appConfig/modelProbes`) for {@link PROBE_RECEIPT_TTL_MS}, so "Test" and
 *   then "Save" spend the money once, not twice.
 * - Probe spend is recorded against the admin like any other admin AI call.
 */
import "./providerHttp";
import { getFirestore } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
import { serverConfig } from "./config";
import { recordUsage, withUsage, type UsageEvent } from "./usage";
import { buildHoleMask } from "./imaging";
import { getGenerationTuningConfig, getModelConfig } from "./appConfig";
import type { ModelConfig } from "../../books-frontend/src/core/config/modelConfig";
import type { GenerationTuningConfig } from "../../books-frontend/src/core/config/generationTuning";
import {
  PROBE_RECEIPT_TTL_MS,
  changedProbePlans,
  describeProbeProblems,
  planModelProbes,
  probeCallCount,
  runProbes,
  type ProbeDeps,
  type ProbePlan,
  type ProbeReport,
  type ProbeResult,
} from "../../books-frontend/src/core/ai/modelProbe";

export type { ProbeReport };

const RECEIPTS_DOC = "appConfig/modelProbes";
const MAX_RECEIPTS = 300;

type Receipts = Record<string, ProbeResult>;

async function readReceipts(): Promise<Receipts> {
  ensureAdmin();
  const snap = await getFirestore().doc(RECEIPTS_DOC).get();
  const data = snap.exists ? (snap.data() as { receipts?: Receipts }) : undefined;
  return data?.receipts ?? {};
}

async function writeReceipts(receipts: Receipts, fresh: ProbeResult[]): Promise<void> {
  const now = Date.now();
  const merged: Receipts = { ...receipts };
  for (const r of fresh) merged[r.signature] = r;
  // Keep the store small: drop expired receipts, then the oldest beyond the cap.
  const kept = Object.values(merged)
    .filter((r) => now - r.at < PROBE_RECEIPT_TTL_MS)
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_RECEIPTS);
  // Firestore keys cannot contain "/" or start with "__"; signatures use "|" and ":".
  const out: Receipts = {};
  for (const r of kept) out[r.signature] = r;
  await getFirestore().doc(RECEIPTS_DOC).set({ receipts: out, updatedAt: now });
}

function usable(receipt: ProbeResult | undefined): boolean {
  return Boolean(receipt && receipt.status !== "fail" && Date.now() - receipt.at < PROBE_RECEIPT_TTL_MS);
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
    scoped: async (params, fn) => {
      const { value, events: scoped, stats } = await withUsage(fn, params);
      events.push(...scoped);
      return { value, failedAttempts: (stats.failed ?? []).map((f) => `${f.status ?? ""} ${f.error}`.trim()) };
    },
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

/**
 * Probe the call shapes `config` (with `tuning`) introduces over what is
 * published. `scope: "all"` probes every shape (the admin's "Test all" button);
 * `force` ignores earlier receipts.
 */
export async function probeModelChanges(input: {
  uid: string;
  config: ModelConfig;
  tuning?: GenerationTuningConfig;
  scope?: "changed" | "all";
  force?: boolean;
}): Promise<ProbeReport> {
  const [publishedConfig, publishedTuning, receipts] = await Promise.all([
    getModelConfig(),
    getGenerationTuningConfig(),
    readReceipts(),
  ]);
  const tuning = input.tuning ?? publishedTuning;
  const next = planModelProbes(input.config, tuning, input.config.capabilities);
  const published = planModelProbes(publishedConfig, publishedTuning, publishedConfig.capabilities);
  const candidates = input.scope === "all" ? next : changedProbePlans(next, published);

  const reused: ProbeResult[] = [];
  const toRun: ProbePlan[] = [];
  for (const plan of candidates) {
    const receipt = receipts[plan.signature];
    if (!input.force && usable(receipt)) reused.push(receipt!);
    else toRun.push(plan);
  }

  const events: UsageEvent[] = [];
  const results = toRun.length ? await runProbes(toRun, probeDeps(events)) : [];
  if (results.length) {
    const calls = probeCallCount(toRun);
    console.info(`[modelProbe] ran ${toRun.length} probes (${calls.text} text, ${calls.image} image calls) for ${input.uid}`);
    await Promise.all([writeReceipts(receipts, results), recordUsage(input.uid, "modelProbe", events)]);
  }

  return {
    ok: results.every((r) => r.status !== "fail"),
    results,
    reused,
    unchanged: next.length - candidates.length,
    problems: describeProbeProblems(results),
  };
}

/** Thrown by the publish routes when a probe failed; carries the report for the UI. */
export class ProbeGateError extends Error {
  constructor(readonly report: ProbeReport) {
    super(
      `Not published: ${report.problems.filter((p) => / failed /.test(p)).length || report.problems.length} model check(s) failed. ` +
        (report.problems[0] ?? ""),
    );
    this.name = "ProbeGateError";
  }
}

/** Probe what changes and throw {@link ProbeGateError} unless it all passed. */
export async function assertModelChangesPass(input: {
  uid: string;
  config: ModelConfig;
  tuning?: GenerationTuningConfig;
}): Promise<ProbeReport> {
  const report = await probeModelChanges(input);
  if (!report.ok) throw new ProbeGateError(report);
  return report;
}
