/**
 * Whether this customer's plan may order a catalog entry: one rule for the
 * chat's format choice and the checkout, so a members-only format is marked
 * where it is chosen, not first refused after the whole book is drawn. The
 * backend is the authoritative check at checkout; this mirrors it.
 */
import { useEffect, useMemo } from "react";
import { findPublicPlanByPriceId } from "../../core/config/plans";
import { planMeetsAccess, productAccessOf, type PublicProduct } from "../../core/config/products";
import { activeSubscription } from "../../platform/subscriptions";
import { useAppConfigStore } from "../../state/appConfigStore";
import { useAuthStore } from "../../state/authStore";
import { useSubscriptionStore } from "../../state/subscriptionStore";

export type ProductAccess = { ok: boolean; mode: ReturnType<typeof productAccessOf>["mode"] };

export function useProductAccess(): (entry: PublicProduct | null | undefined) => ProductAccess {
  const publicPlans = useAppConfigStore((s) => s.plans.plans);
  const subscriptions = useSubscriptionStore((s) => s.subscriptions);
  const watchSubscriptions = useSubscriptionStore((s) => s.watch);
  // A guest has no subscriptions to read: every plan-only format is closed to them.
  const signedIn = useAuthStore((s) => s.accessLevel === "full" || s.accessLevel === "unverified");
  useEffect(() => {
    if (signedIn) watchSubscriptions();
  }, [signedIn, watchSubscriptions]);
  return useMemo(() => {
    const sub = activeSubscription(subscriptions);
    const plan = sub ? findPublicPlanByPriceId(publicPlans, sub.priceId) : null;
    const planId = plan?.id ?? publicPlans.find((p) => p.isFree)?.id ?? "free";
    const isSubscribed = Boolean(plan && !plan.isFree);
    return (entry) => {
      if (!entry) return { ok: true, mode: "public" };
      const access = productAccessOf(entry.conditions);
      if (access.mode === "public") return { ok: true, mode: access.mode };
      return { ok: planMeetsAccess(access, { planId, isSubscribed }), mode: access.mode };
    };
  }, [publicPlans, subscriptions]);
}
