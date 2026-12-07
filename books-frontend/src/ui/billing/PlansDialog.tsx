"use client";

import { useState } from "react";
import { Loader2, Settings, Sparkles } from "lucide-react";
import { Modal } from "../components/Modal";
import { Button } from "../components/Button";
import { useAppConfigStore } from "../../state/appConfigStore";
import { useBillingUiStore } from "../../state/billingUiStore";
import { useSubscriptionStore } from "../../state/subscriptionStore";
import { findPublicPlanByPriceId, type BillingInterval } from "../../core/config/plans";
import { PlanCards } from "./plans/PlanCards";
import { PlanIntervalToggle } from "./plans/PlanIntervalToggle";
import { annualSavingLabel } from "./plans/perks";
import { useMembershipCheckout } from "./plans/useMembershipCheckout";

/**
 * The plans / upgrade screen. Renders the public plan catalog with a monthly /
 * annual toggle, marks the user's current plan, and starts Stripe Checkout for a
 * chosen plan (or opens the Customer Portal to manage an existing subscription).
 */
export function PlansDialog() {
  const open = useBillingUiStore((s) => s.plansOpen);
  const close = useBillingUiStore((s) => s.closePlans);

  return (
    <Modal open={open} onClose={close} title="Memberships" size="max-w-3xl">
      <PlansContent />
    </Modal>
  );
}

/** The dialog's body: the account's plan rows, with the same Checkout rules. */
export function PlansContent() {
  const [interval, setInterval] = useState<BillingInterval>("month");
  const {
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
  } = useMembershipCheckout(interval);
  const hasAnnual = visible.some((p) => p.prices[currency]?.year);
  const saving = annualSavingLabel(visible, () => currency);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-md text-sm leading-relaxed text-ink-500">
          Membership is for creating stories, not recurring book deliveries. Paid memberships
          include monthly Sparks for writing and illustrating, plus creative tools and member
          pricing. Printed books are always ordered separately. Cancel anytime.
        </p>
        {hasAnnual && <PlanIntervalToggle value={interval} onChange={setInterval} savingLabel={saving} />}
      </div>

      {active && currentPlan && subscribed && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-ink-50 px-4 py-3">
          <p className="text-sm text-ink-600">
            You&apos;re on <span className="font-semibold text-ink-800">{currentPlan.name}</span>
            {active.cancelAtPeriodEnd && <span className="text-accent-600"> · cancels at period end</span>}.
          </p>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={portalBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Settings className="size-3.5" />}
            onClick={() => void manage()}
            disabled={portalBusy}
          >
            Manage subscription
          </Button>
        </div>
      )}

      {!configLoaded ? (
        <div className="flex items-center justify-center gap-2 py-12 text-ink-500">
          <Loader2 className="size-5 animate-spin" /> Loading plans…
        </div>
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
            <Sparkles className="size-6" />
          </span>
          <p className="text-sm font-medium text-ink-700">No plans available yet</p>
          <p className="max-w-sm text-sm text-ink-500">Memberships haven&apos;t been published yet.</p>
        </div>
      ) : (
        <PlanCards
          layout="rows"
          plans={visible}
          interval={interval}
          currencyFor={() => currency}
          ebook={ebook}
          currentPlanId={currentPlanId}
          renderAction={renderAction}
        />
      )}
    </div>
  );
}

/**
 * Top-bar trigger for the memberships dialog. Shows the current membership name
 * when subscribed, otherwise a clear "Membership" affordance. Hidden when no purchasable plan
 * is configured.
 */
export function PlansButton() {
  const open = useBillingUiStore((s) => s.openPlans);
  const plans = useAppConfigStore((s) => s.plans.plans);
  const subscriptions = useSubscriptionStore((s) => s.subscriptions);

  const hasPaidPlans = plans.some(
    (p) => p.status === "active" && !p.isFree && Object.keys(p.prices).length > 0,
  );
  if (!hasPaidPlans) return null;

  const active = subscriptions.find((s) => ["active", "trialing", "past_due"].includes(s.status)) ?? null;
  const currentPlan = findPublicPlanByPriceId(plans, active?.priceId ?? null);
  const label = currentPlan && !currentPlan.isFree ? currentPlan.name : "Membership";

  return (
    <Button variant="ghost" size="sm" leftIcon={<Sparkles className="size-4" />} onClick={open}>
      {label}
    </Button>
  );
}
