"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useSubscriptionStore } from "../../../state/subscriptionStore";
import { openBillingPortal, startSubscriptionCheckout } from "../../../platform/payments";
import { findPublicPlanByPriceId, type BillingInterval, type PublicPlan } from "../../../core/config/plans";
import { usePlanCurrency } from "../../hooks/useBuyerCurrency";
import { CouponField } from "../../checkout/CouponField";
import { Button } from "../../components/Button";
import { useLegalT } from "../../i18n/legalT";
import { cn } from "../../lib/cn";
import { PlanStatusNote, type PlanActionContext } from "./PlanCards";
import { storefrontPlans } from "./perks";
import { beginPayment } from "../../checkout/payment/beginPayment";

/**
 * Everything a signed-in plan screen (the account, the studio's dialog) needs:
 * the storefront plans, the member's current one, and the action under each
 * card — Checkout for a new member, the Stripe billing portal for an existing
 * one (one subscription per account; the server refuses a second Checkout).
 */
export function useMembershipCheckout(interval: BillingInterval) {
  const { t: legalT } = useLegalT();
  const plans = useAppConfigStore((s) => s.plans.plans);
  const configLoaded = useAppConfigStore((s) => s.loaded);
  const ebook = useAppConfigStore((s) => s.pricingSettings.ebook);
  // In-app payment: the button opens the pay step, which has the binding one.
  const inAppPayment = useAppConfigStore((s) => s.inAppPayment);
  const subscriptions = useSubscriptionStore((s) => s.subscriptions);
  const subscriptionsLoading = useSubscriptionStore((s) => s.loading);

  const [busy, setBusy] = useState<string | null>(null);
  const [portalBusy, setPortalBusy] = useState(false);
  // Per plan, because a code is checked against the price it will be applied
  // to: one accepted on the annual tier can fall below the minimum on monthly.
  const [codes, setCodes] = useState<Record<string, string | null>>({});

  const active = subscriptions.find((s) => ["active", "trialing", "past_due"].includes(s.status)) ?? null;
  const currentPlan = useMemo(
    () => findPublicPlanByPriceId(plans, active?.priceId ?? null),
    [plans, active?.priceId],
  );
  const subscribed = Boolean(currentPlan && !currentPlan.isFree);
  const visible = useMemo(() => storefrontPlans(plans), [plans]);
  const currency = usePlanCurrency();
  // Don't mark the free plan as current until we know there is no paid one.
  const currentPlanId =
    currentPlan?.id ?? (!subscriptionsLoading ? (visible.find((p) => p.isFree)?.id ?? null) : null);

  const subscribe = async (plan: PublicPlan) => {
    setBusy(plan.id);
    try {
      const start = await startSubscriptionCheckout({
        planId: plan.id,
        interval,
        currency,
        couponCode: codes[plan.id] ?? undefined,
      });
      const paying = beginPayment(start, {
        kind: "subscription",
        title: `${plan.name} membership`,
        detail: interval === "year" ? "Billed yearly · cancel any time" : "Billed monthly · cancel any time",
      });
      if (paying === "sheet") setBusy(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not start checkout.");
      setBusy(null);
    }
  };

  const manage = async () => {
    setPortalBusy(true);
    try {
      const { url } = await openBillingPortal();
      window.location.href = url;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not open billing.");
      setPortalBusy(false);
    }
  };

  const renderAction = (plan: PublicPlan, { price, featured, isCurrent }: PlanActionContext) => {
    if (isCurrent) return <PlanStatusNote kind="current" featured={featured} />;
    if (plan.isFree) return <PlanStatusNote kind="included" featured={featured} />;
    return (
      <>
        <Button
          variant={featured ? "primary" : "secondary"}
          className="w-full"
          loading={busy === plan.id || (portalBusy && subscribed)}
          disabled={!price?.priceId}
          onClick={() => (subscribed ? void manage() : void subscribe(plan))}
        >
          {subscribed ? "Switch in billing portal" : `${legalT(inAppPayment ? "checkout.legal.continueToPayment" : "checkout.legal.subscribeNow")} · ${plan.name}`}
        </Button>
        {/* Under the button: the code is for the person who already chose this
            plan. Not offered when the action is the billing portal — Stripe
            owns that screen, and a code typed here would go nowhere. */}
        {price && !subscribed && (
          <div className={cn("mt-2", featured && "[&_button]:text-ink-100 [&_input]:bg-white")}>
            <CouponField
              itemType="plan"
              subtotal={price.amount}
              currency={currency}
              productId={plan.id}
              onChange={(code) => setCodes((prev) => ({ ...prev, [plan.id]: code }))}
            />
          </div>
        )}
      </>
    );
  };

  return {
    configLoaded,
    currency,
    ebook,
    visible,
    active,
    currentPlan,
    currentPlanId,
    subscribed,
    portalBusy,
    manage,
    renderAction,
  };
}
