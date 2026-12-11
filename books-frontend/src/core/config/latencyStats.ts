/**
 * A rolling window of recent per-task generation DURATIONS, kept in the
 * world-readable `appConfig/latencyStats` document so the studio can show a
 * live time estimate ("usually 20–45s") before and during a generation.
 *
 * Mirrors `imageCostStats`: the worker (and the sync `/ai/*` endpoints) append
 * a measured duration per finished render, bucketed by an exact generation
 * profile plus the number of submitted references. Sparse profiles use a seed
 * rather than borrowing another quality, model, or render policy.
 *
 * Only aggregate durations are stored (never per-user data).
 */
import type { ImageActionId } from "../ai/actions";
import {
  latencyProfileKey,
  type GenerationEstimateProfile,
} from "./generationEstimateProfile";
import type { ImageTier } from "./modelConfig";

/** How many recent durations to keep per bucket. */
export const LATENCY_WINDOW_SIZE = 20;

/** Minimum samples before a bucket is trusted for an estimate. */
export const LATENCY_MIN_SAMPLES = 4;

/** Queue-dispatch delay bucket (job created → worker picks it up). */
export const DISPATCH_KEY = "dispatch";

export interface LatencySamples {
  samples: number[];
}

export interface LatencyStats {
  version: 2;
  /** Exact generation-profile keys only; legacy mixed buckets are discarded. */
  stats: Record<string, LatencySamples>;
  updatedAt: number;
}

/** Coarse reference-count bucket — the payload size driver. */
export function refBucket(refCount: number): string {
  if (refCount <= 0) return "0";
  if (refCount <= 2) return "1-2";
  if (refCount <= 4) return "3-4";
  return "5+";
}

export function latencyKey(
  action: ImageActionId,
  tier: ImageTier,
  profile: GenerationEstimateProfile,
  refCount: number,
): string {
  return `v3:${action}:${tier}:${latencyProfileKey(profile)}:r${refBucket(refCount)}`;
}

export function createDefaultLatencyStats(): LatencyStats {
  return { version: 2, stats: {}, updatedAt: 0 };
}

/** Coerce an arbitrary Firestore payload into a valid stats doc. */
export function normalizeLatencyStats(input: unknown): LatencyStats {
  const raw = (input ?? {}) as Partial<LatencyStats>;
  const out: Record<string, LatencySamples> = {};
  if (raw.version !== 2) return createDefaultLatencyStats();
  const stats = (raw.stats ?? {}) as Record<string, unknown>;
  for (const [key, value] of Object.entries(stats)) {
    const arr = (value as LatencySamples | undefined)?.samples;
    if (Array.isArray(arr)) {
      const nums = arr.filter(
        (n): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0,
      );
      if (nums.length) out[key] = { samples: nums.slice(-LATENCY_WINDOW_SIZE) };
    }
  }
  return {
    version: 2,
    stats: out,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : 0,
  };
}

/** Append one measured duration to a bucket, capped to the window. Pure. */
export function appendLatencySample(
  stats: LatencyStats,
  key: string,
  ms: number,
  windowSize: number = LATENCY_WINDOW_SIZE,
): LatencyStats {
  const prev = stats.stats[key]?.samples ?? [];
  const next = [...prev, Math.round(ms)].slice(-Math.min(windowSize, LATENCY_WINDOW_SIZE));
  return {
    version: 2,
    stats: { ...stats.stats, [key]: { samples: next } },
    updatedAt: Date.now(),
  };
}

export interface DurationRange {
  minMs: number;
  maxMs: number;
}

/** Interpolated quantile of a sorted array (0..1). */
function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * p25–p90 range of a bucket's samples, or null when the bucket is too sparse
 * to be trusted. The p90 upper bound keeps a single outlier from inflating
 * every estimate while still being honest about typical worst cases.
 */
export function latencyRange(
  stats: LatencyStats,
  key: string,
): DurationRange | null {
  const samples = stats.stats[key]?.samples;
  if (!samples || samples.length < LATENCY_MIN_SAMPLES) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  return { minMs: quantile(sorted, 0.25), maxMs: quantile(sorted, 0.9) };
}

/** Hardcoded seed ranges per tier until real samples accumulate. */
const SEED_TASK_RANGE: Record<ImageTier, DurationRange> = {
  quick: { minMs: 10_000, maxMs: 40_000 },
  premium: { minMs: 60_000, maxMs: 180_000 },
};
const SEED_DISPATCH: DurationRange = { minMs: 2_000, maxMs: 15_000 };

/**
 * Estimate one render from its exact profile. Sparse or unknown profiles use a
 * seed, never samples collected under another quality/model/render policy.
 */
export function estimateTaskRange(
  stats: LatencyStats,
  action: ImageActionId,
  tier: ImageTier,
  profile?: GenerationEstimateProfile,
  refCount?: number,
): DurationRange {
  const fine =
    profile !== undefined && refCount !== undefined
      ? latencyRange(stats, latencyKey(action, tier, profile, refCount))
      : null;
  return fine ?? SEED_TASK_RANGE[tier];
}

/**
 * Estimate a whole job: dispatch delay + tasks executed in waves of
 * `concurrency` (mirrors the worker's task pool).
 */
export function estimateJobRange(
  stats: LatencyStats,
  action: ImageActionId,
  tier: ImageTier,
  taskCount: number,
  concurrency: number,
  profile?: GenerationEstimateProfile,
  refCount?: number,
): DurationRange {
  const task = estimateTaskRange(stats, action, tier, profile, refCount);
  const dispatch = latencyRange(stats, DISPATCH_KEY) ?? SEED_DISPATCH;
  const waves = Math.max(1, Math.ceil(taskCount / Math.max(1, concurrency)));
  return {
    minMs: dispatch.minMs + task.minMs * waves,
    maxMs: dispatch.maxMs + task.maxMs * waves,
  };
}

/** Format a range compactly: "~15–40s", "~1–3 min", "~45s–2 min". */
export function formatDurationRange(range: DurationRange): string {
  const fmt = (ms: number): string => {
    const s = Math.max(1, Math.round(ms / 1000));
    if (s < 90) return `${s}s`;
    const m = Math.round(s / 60);
    return `${m} min`;
  };
  const lo = fmt(range.minMs);
  const hi = fmt(range.maxMs);
  return lo === hi ? `~${hi}` : `~${lo}–${hi}`;
}

// ── Waits on text ───────────────────────────────────────────────────────────

/**
 * Text work the reader sits and waits for in the chat. Each finished one adds
 * how long the reader waited (from asking to the answer, queue and retries
 * included) to its own bucket, across every project, so the studio can say
 * "usually about 2 min" without anyone keeping the numbers up to date.
 */
export type WaitAction = "screenplay" | "storyDraft" | "storyDraftVerse" | "storyEdit" | "storyAnalysis" | "guideExtractCast";

const WAIT_ACTIONS: ReadonlySet<string> = new Set<WaitAction>([
  "screenplay",
  "storyDraft",
  // A rhyming story takes minutes longer than prose (the verse check, a slower
  // first draft): one shared clock would be wrong for both.
  "storyDraftVerse",
  "storyEdit",
  "storyAnalysis",
  "guideExtractCast",
]);

/** Only the most recent waits count: a change of model or prompt shows within a few books. */
export const WAIT_WINDOW_SIZE = 10;

export function isWaitAction(action: string): action is WaitAction {
  return WAIT_ACTIONS.has(action);
}

/**
 * A wait's clock starts again when its work changes shape. v2 for story drafts:
 * the draft is now polished (critique, review, line edit, sometimes a rewrite)
 * before it is done, so waits measured without the polish would promise too little.
 * Until a few new waits are in, the studio shows no usual time rather than a wrong one.
 */
const WAIT_KEY_VERSION: Partial<Record<WaitAction, number>> = { storyDraft: 2, storyDraftVerse: 2 };

export function waitKey(action: WaitAction): string {
  return `wait:v${WAIT_KEY_VERSION[action] ?? 1}:${action}`;
}

export interface WaitEstimate {
  /** The middle of the recent waits: what "usually" means. */
  typicalMs: number;
  /** Nine in ten recent waits were done by then. */
  upperMs: number;
}

/**
 * How long these waits, one after another, usually take, or null while any of
 * them has too few recent samples to say. A median, not an average, so one run
 * that hit a time limit does not move what the reader is told.
 */
export function waitEstimate(stats: LatencyStats, actions: readonly WaitAction[]): WaitEstimate | null {
  if (actions.length === 0) return null;
  let typicalMs = 0;
  let upperMs = 0;
  for (const action of actions) {
    const samples = stats.stats[waitKey(action)]?.samples;
    if (!samples || samples.length < LATENCY_MIN_SAMPLES) return null;
    const sorted = [...samples].slice(-WAIT_WINDOW_SIZE).sort((a, b) => a - b);
    typicalMs += quantile(sorted, 0.5);
    upperMs += quantile(sorted, 0.9);
  }
  return { typicalMs, upperMs: Math.max(typicalMs, upperMs) };
}
