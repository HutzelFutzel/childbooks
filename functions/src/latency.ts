/**
 * Task-level latency telemetry helpers, shared by the job worker and the sync
 * `/ai/*` endpoints. Each finished render appends its measured duration to a
 * exact generation-profile bucket in `appConfig/latencyStats`, which powers
 * the client's "usually 20–45s" estimates without cross-quality mixing.
 */
import { recordLatencySamples } from "./appConfig";
import {
  isWaitAction,
  latencyKey,
  WAIT_WINDOW_SIZE,
  waitKey,
} from "../../books-frontend/src/core/config/latencyStats";
import {
  generationRenderKindOf,
  type GenerationEstimateProfile,
  type GenerationRenderKind,
} from "../../books-frontend/src/core/config/generationEstimateProfile";
import type { ImageActionId } from "../../books-frontend/src/core/ai/actions";
import type { ImageTier } from "../../books-frontend/src/core/config/modelConfig";

/** How a render came about, for latency bucketing. */
export function latencyKindOf(options?: {
  restyle?: boolean;
  useReference?: boolean;
  edit?: string;
  mask?: unknown;
}): GenerationRenderKind {
  return generationRenderKindOf(options);
}

/** Best-effort: append one task's duration to its exact profile bucket. */
export async function recordTaskLatency(
  action: ImageActionId,
  tier: ImageTier,
  profile: GenerationEstimateProfile,
  refCount: number,
  ms: number,
): Promise<void> {
  try {
    await recordLatencySamples([{ key: latencyKey(action, tier, profile, refCount), ms }]);
  } catch {
    // Telemetry never breaks generation.
  }
}

/**
 * Best-effort: append how long a reader waited for a text action to its rolling
 * window. Actions the chat does not wait on are ignored.
 */
export async function recordWaitLatency(action: string, ms: number): Promise<void> {
  if (!isWaitAction(action)) return;
  try {
    await recordLatencySamples([{ key: waitKey(action), ms, windowSize: WAIT_WINDOW_SIZE }]);
  } catch {
    // Telemetry never breaks generation.
  }
}
