"use client";

import { Sparkles } from "lucide-react";
import { useAppConfigStore } from "../../state/appConfigStore";
import {
  campaignMultiplierFor,
  usePriceOverridesStore,
} from "../../state/priceOverridesStore";
import type { SparkEstimateRange } from "../../core/config/sparks";
import type { CostSampleKind } from "../../core/config/imageCostStats";
import type { ImageActionId } from "../../core/ai/actions";
import { CUSTOMER_IMAGE_TIER, type ImageTier } from "../../core/config/modelConfig";
import { usePlanActionMultiplier, useSubscriptionStore } from "../../state/subscriptionStore";
import { activeSubscription } from "../../platform/subscriptions";
import { findPublicPlanByPriceId, planActionMultiplier } from "../../core/config/plans";
import { spanTierRanges, tierSparkRange, sumTierRanges } from "../hooks/useTierEstimate";

/**
 * Customer previews always quote the production-quality binding. Keeping this
 * as an array preserves the shared range helpers without exposing model tiers.
 */
function customerPreviewTiers(): ImageTier[] {
  return [CUSTOMER_IMAGE_TIER];
}

/**
 * Production-quality Spark estimate range for a single image action, tracking
 * the live cost window. Null when the economy is off.
 */
export function useImageActionRange(
  action: ImageActionId,
  kind: CostSampleKind = "fresh",
  /** Reference images the render plans to send (`referencePlan`), so the chip matches the charge. */
  referenceCount?: number,
  /** The slot has no artwork yet, so this render carries the print-prep surcharge. */
  printPrep = false,
): SparkEstimateRange | null {
  const tiers = customerPreviewTiers();
  const sparks = useAppConfigStore((s) => s.sparks);
  const modelCosts = useAppConfigStore((s) => s.modelCosts);
  const stats = useAppConfigStore((s) => s.imageCostStats);
  const generationTuning = useAppConfigStore((s) => s.generationTuning);
  // modelConfig read inside tierSparkRange via resolveImageModelClient.
  useAppConfigStore((s) => s.modelConfig);
  const multiplier = usePlanActionMultiplier(action);
  // Campaign overrides multiply the plan's, mirroring the server's quote.
  const overrides = usePriceOverridesStore((s) => s.actions);
  return spanTierRanges(
    tiers.map((t) =>
      tierSparkRange(
        sparks,
        modelCosts,
        stats,
        generationTuning,
        action,
        t,
        multiplier * campaignMultiplierFor(overrides, action, t),
        kind,
        referenceCount,
        printPrep,
      ),
    ),
  );
}

/** The config docs the price of a picture is worked out from. */
const PRICE_DOCS = ["models", "sparks", "generationTuning", "modelCostsPublic", "imageCostStats"];

/**
 * Sparks for one page illustration, or 0 while unknown. Until every pricing doc
 * has arrived the store holds defaults, which quote a different price, so a
 * "pages left" figure built on them would change under the reader.
 */
export function usePageSparkEstimate(): number {
  const range = useImageActionRange("pageIllustration");
  const ready = useAppConfigStore((s) => PRICE_DOCS.every((id) => s.loadedDocs[id] && !s.failedDocs[id]));
  const overridesLoading = usePriceOverridesStore((s) => s.loading);
  return ready && !overridesLoading ? (range?.maxSparks ?? 0) : 0;
}

/** One line of a batch estimate: `count` renders of one action, kind and planned reference count. */
export interface ImageBatchItem {
  action: ImageActionId;
  count: number;
  kind?: CostSampleKind;
  refs?: number;
  /** First artwork for these slots: priced with the print-prep surcharge. */
  prep?: boolean;
}

/**
 * Group planned units into batch lines, so renders sending different numbers
 * of reference images are each priced in their own group.
 */
export function batchItemsOf(
  units: { action: ImageActionId; kind?: CostSampleKind; refs?: number; prep?: boolean }[],
): ImageBatchItem[] {
  const lines = new Map<string, ImageBatchItem>();
  for (const unit of units) {
    const key = `${unit.action}:${unit.kind ?? "fresh"}:${unit.refs ?? ""}:${unit.prep ? 1 : 0}`;
    const line = lines.get(key);
    if (line) line.count += 1;
    else lines.set(key, { action: unit.action, count: 1, kind: unit.kind, refs: unit.refs, prep: unit.prep });
  }
  return [...lines.values()];
}

/** Tier-aware Spark estimate RANGE for a batch of image actions (summed). */
export function useImageBatchRange(
  items: ImageBatchItem[],
): SparkEstimateRange | null {
  const tiers = customerPreviewTiers();
  const sparks = useAppConfigStore((s) => s.sparks);
  const modelCosts = useAppConfigStore((s) => s.modelCosts);
  const stats = useAppConfigStore((s) => s.imageCostStats);
  const generationTuning = useAppConfigStore((s) => s.generationTuning);
  useAppConfigStore((s) => s.modelConfig);
  // Subscribe to the plan/subscription slices so per-action multipliers stay
  // reactive without calling a hook per item.
  const subscriptions = useSubscriptionStore((s) => s.subscriptions);
  const plans = useAppConfigStore((s) => s.plans.plans);
  const overrides = usePriceOverridesStore((s) => s.actions);
  const sub = activeSubscription(subscriptions);
  const plan = sub ? findPublicPlanByPriceId(plans, sub.priceId) : null;
  const ranges = items
    .filter((it) => it.count > 0)
    .map((it) => {
      const m = planActionMultiplier(plan, it.action);
      const r = spanTierRanges(
        tiers.map((t) =>
          tierSparkRange(
            sparks,
            modelCosts,
            stats,
            generationTuning,
            it.action,
            t,
            m * campaignMultiplierFor(overrides, it.action, t),
            it.kind,
            it.refs,
            it.prep,
          ),
        ),
      );
      if (!r) return null;
      return { minSparks: r.minSparks * it.count, maxSparks: r.maxSparks * it.count };
    });
  return sumTierRanges(ranges);
}

/**
 * The price chip for image generation: "N ✦", charged exactly as shown (a
 * range only appears when a batch mixes tiers). Renders nothing when
 * Sparks are off or the price is zero.
 *
 * When a campaign is discounting the action, the chip names it: a price that
 * dropped for no visible reason reads as a bug rather than as a gift.
 */
export function SparkEstimateCost({
  range,
  action,
  className = "",
}: {
  range: SparkEstimateRange | null;
  /** Names the campaign behind a discounted price, when one applies. */
  action?: ImageActionId;
  className?: string;
}) {
  const note = usePriceOverridesStore((s) => (action ? s.actions[action]?.note ?? null : null));
  if (!range || range.maxSparks <= 0) return null;
  const text =
    range.minSparks === range.maxSparks
      ? `${range.maxSparks.toLocaleString()}`
      : `${range.minSparks.toLocaleString()}–${range.maxSparks.toLocaleString()}`;
  const title = note
    ? `${note.label} — price with your discount applied. Images that fail to draw are free.`
    : "The price you pay. Images that fail to draw are free.";
  return (
    <span
      className={`ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-magic-100 px-1.5 py-0.5 text-xs font-semibold leading-none text-magic-700 ring-1 ring-inset ring-magic-300/50 ${className}`}
      title={title}
    >
      <Sparkles className="size-3" />{text}
    </span>
  );
}
