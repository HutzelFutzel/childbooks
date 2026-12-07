"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, Sparkles, Settings, Loader2 } from "lucide-react";
import { Modal } from "../components/Modal";
import { Button } from "../components/Button";
import { useAppConfigStore } from "../../state/appConfigStore";
import { useBillingUiStore } from "../../state/billingUiStore";
import { useSubscriptionStore } from "../../state/subscriptionStore";
import { startSubscriptionCheckout, openBillingPortal } from "../../platform/payments";
import { featuredPlanId, findPublicPlanByPriceId, type BillingInterval, type PublicPlan } from "../../core/config/plans";
import { ebookPlanPrice, type EbookSettings } from "../../core/config/products";
import { fmtMoney } from "../admin/tabs/products/parts";
import { CouponField } from "../checkout/CouponField";
import { useLegalT } from "../i18n/legalT";

/** Selling-point bullets derived from a plan's entitlements + grant. */
export function planPerks(
  plan: PublicPlan,
  interval: BillingInterval,
  ebook: EbookSettings,
  currency: string,
): string[] {
  const out: string[] = [];
  const g = plan.grant;
  if (g.monthlySparks > 0) out.push(`${g.monthlySparks.toLocaleString()} Sparks every month`);
  if (interval === "year" && g.annualBonusSparks > 0)
    out.push(`+${g.annualBonusSparks.toLocaleString()} bonus Sparks up front`);
  const e = plan.entitlements;
  if (e.printDiscountPct > 0) out.push(`${e.printDiscountPct}% off printed books`);
  // Member ebook pricing (data-driven, mirrors the checkout quote): included
  // when the plan price is 0, otherwise the member price vs the sticker price.
  if (ebook.enabled && !plan.isFree) {
    const listPrice = ebook.prices[currency] ?? 0;
    const planPrice = ebookPlanPrice(ebook, plan.id, currency);
    if (listPrice > 0 && planPrice != null && planPrice < listPrice) {
      out.push(
        planPrice <= 0
          ? "Digital editions of your books — included"
          : `Digital editions for ${fmtMoney(planPrice, currency)} (instead of ${fmtMoney(listPrice, currency)})`,
      );
    }
  }
  if (e.formats.length > 0) out.push(`${e.formats.length} premium format${e.formats.length === 1 ? "" : "s"}`);
  if (e.layouts.length > 0) out.push(`${e.layouts.length} premium layout${e.layouts.length === 1 ? "" : "s"}`);
  if (e.fonts.length > 0) out.push(`${e.fonts.length} extra font${e.fonts.length === 1 ? "" : "s"}`);
  // NOTE: the removeWatermark entitlement is not advertised while the public
  // sharing feature is shelved — it has no visible effect right now.
  for (const f of e.features) out.push(f);
  return out;
}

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

/** Route-friendly memberships body shared with the legacy modal. */
export function PlansContent() {
  const { t: legalT } = useLegalT();
  const plans = useAppConfigStore((s) => s.plans.plans);
  const configLoaded = useAppConfigStore((s) => s.loaded);
  const baseCurrency = useAppConfigStore((s) => s.pricingSettings.baseCurrency);
  const ebookSettings = useAppConfigStore((s) => s.pricingSettings.ebook);
  const subscriptions = useSubscriptionStore((s) => s.subscriptions);
  const subscriptionsLoading = useSubscriptionStore((s) => s.loading);

  const [interval, setInterval] = useState<BillingInterval>("month");
  const [busy, setBusy] = useState<string | null>(null);
  const [portalBusy, setPortalBusy] = useState(false);
  // Per plan, because a code is checked against the price it will be applied
  // to: one accepted on the annual tier can fall below the minimum on monthly,
  // and a single shared box would quote whichever plan happened to be typed in.
  const [codes, setCodes] = useState<Record<string, string | null>>({});

  const active = subscriptions.find((s) => ["active", "trialing", "past_due"].includes(s.status)) ?? null;
  const currentPlan = useMemo(
    () => findPublicPlanByPriceId(plans, active?.priceId ?? null),
    [plans, active?.priceId],
  );

  // Storefront plans, sorted; free first.
  const visible = plans
    .filter((p) => p.status === "active")
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const featuredId = featuredPlanId(visible);
  const hasAnnual = visible.some((p) => p.prices[baseCurrency]?.year);

  const subscribe = async (plan: PublicPlan) => {
    setBusy(plan.id);
    try {
      const { url } = await startSubscriptionCheckout({
        planId: plan.id,
        interval,
        currency: baseCurrency,
        couponCode: codes[plan.id] ?? undefined,
      });
      window.location.href = url;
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

  return (
    <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-md text-xs leading-relaxed text-ink-500">
            Membership is for creating stories, not recurring book deliveries. Paid memberships
            include monthly Sparks for writing and illustrating, plus creative tools and member
            pricing. Printed books are always ordered separately. Cancel anytime.
          </p>
          {hasAnnual && (
            <div className="inline-flex items-center rounded-full bg-ink-100 p-0.5 text-xs font-medium">
              {(["month", "year"] as BillingInterval[]).map((iv) => (
                <button
                  key={iv}
                  onClick={() => setInterval(iv)}
                  className={`rounded-full px-3 py-1 transition ${
                    interval === iv ? "bg-white text-ink-800 shadow-soft" : "text-ink-500 hover:text-ink-700"
                  }`}
                >
                  {iv === "month" ? "Monthly" : "Yearly"}
                  {iv === "year" && <span className="ml-1 text-success-600">save</span>}
                </button>
              ))}
            </div>
          )}
        </div>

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
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((plan) => {
              const price = plan.prices[baseCurrency]?.[interval];
              // Don't mark the free plan as "current" until we know whether the
              // user already has a paid subscription.
              const isCurrent =
                currentPlan?.id === plan.id ||
                (plan.isFree && !currentPlan && !subscriptionsLoading);
              const perks = planPerks(plan, interval, ebookSettings, baseCurrency);
              const featured = plan.id === featuredId;
              return (
                <div
                  key={plan.id}
                  className={`flex flex-col rounded-3xl p-4 shadow-soft ring-1 transition ${
                    featured
                      ? "bg-linear-to-b from-brand-50/80 to-white ring-2 ring-brand-300"
                      : isCurrent
                        ? "bg-white ring-2 ring-brand-200"
                        : "bg-white ring-ink-100"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-display text-base font-bold text-ink-900">{plan.name}</h3>
                      {plan.tagline && <p className="text-xs text-ink-400">{plan.tagline}</p>}
                    </div>
                    {plan.badges[0] && (
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${featured ? "bg-brand-600 text-(--color-brand-foreground)" : "bg-ink-100 text-ink-600"}`}
                      >
                        {plan.badges[0]}
                      </span>
                    )}
                  </div>

                  <div className="mt-3">
                    {plan.isFree ? (
                      <span className="text-2xl font-bold text-ink-900">Free</span>
                    ) : price ? (
                      <span className="text-2xl font-bold text-ink-900">
                        {fmtMoney(price.amount, baseCurrency)}
                        <span className="text-xs font-normal text-ink-400">/{interval === "month" ? "mo" : "yr"}</span>
                      </span>
                    ) : (
                      <span className="text-sm text-ink-400">Not available in {baseCurrency}</span>
                    )}
                  </div>

                  {plan.description && <p className="mt-2 text-xs leading-relaxed text-ink-500">{plan.description}</p>}

                  <ul className="mt-3 flex-1 space-y-1.5">
                    {perks.map((perk, i) => {
                      const isSparksPerk = perk.toLowerCase().includes("spark");
                      return (
                        <li key={i} className="flex items-start gap-1.5 text-xs text-ink-600">
                          {isSparksPerk ? (
                            <Sparkles className="mt-0.5 size-3.5 shrink-0 text-magic-500" />
                          ) : (
                            <Check className="mt-0.5 size-3.5 shrink-0 text-success-500" />
                          )}
                          {isSparksPerk ? <span className="font-medium text-ink-700">{perk}</span> : perk}
                        </li>
                      );
                    })}
                  </ul>

                  <div className="mt-4">
                    {isCurrent ? (
                      <Button variant="secondary" size="sm" className="w-full" disabled>
                        Current plan
                      </Button>
                    ) : plan.isFree ? (
                      <Button variant="ghost" size="sm" className="w-full" disabled>
                        Included
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant={featured ? "primary" : "secondary"}
                        className="w-full"
                        loading={busy === plan.id || (portalBusy && Boolean(currentPlan && !currentPlan.isFree))}
                        disabled={!price?.priceId}
                        // Existing subscribers change plans in the Customer Portal
                        // (one subscription per account, prorated by Stripe). The
                        // server enforces this too — a second Checkout is refused.
                        onClick={() => (currentPlan && !currentPlan.isFree ? void manage() : void subscribe(plan))}
                      >
                        {currentPlan && !currentPlan.isFree
                          ? "Switch in billing portal"
                          : `${legalT("checkout.legal.subscribeNow")} · ${plan.name}`}
                      </Button>
                    )}
                  </div>

                  {/* Under the button, not above it: the code is for the person
                      who already decided on this plan. Not offered when the
                      action is the billing portal — Stripe owns that screen, and
                      a code typed here would go nowhere. */}
                  {!isCurrent && !plan.isFree && price && !(currentPlan && !currentPlan.isFree) && (
                    <CouponField
                      className="mt-2"
                      itemType="plan"
                      subtotal={price.amount}
                      currency={baseCurrency}
                      productId={plan.id}
                      onChange={(code) => setCodes((prev) => ({ ...prev, [plan.id]: code }))}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {active && currentPlan && !currentPlan.isFree && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-ink-50 px-4 py-3">
            <p className="text-xs text-ink-600">
              You&apos;re on <span className="font-semibold text-ink-800">{currentPlan.name}</span>
              {active.cancelAtPeriodEnd && <span className="text-accent-600"> · cancels at period end</span>}.
            </p>
            <Button variant="secondary" size="sm" leftIcon={portalBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Settings className="size-3.5" />} onClick={manage} disabled={portalBusy}>
              Manage subscription
            </Button>
          </div>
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
