"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, Crown, Loader2, Settings, Sparkles } from "lucide-react";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useSubscriptionStore } from "../../../state/subscriptionStore";
import { openBillingPortal, startSubscriptionCheckout } from "../../../platform/payments";
import { findPublicPlanByPriceId, type BillingInterval, type PublicPlan } from "../../../core/config/plans";
import { fmtMoney } from "../../admin/tabs/products/parts";
import { planPerks } from "../../billing/PlansDialog";
import { CouponField } from "../../checkout/CouponField";
import { Button } from "../../components/Button";
import { cn } from "../../lib/cn";
import { EmptyPage, InkTabs, LoadingLine, SheetSection } from "../parts";

/**
 * Memberships: the current plan up top (with the billing portal), then the
 * catalogue as a row of book covers, the badged plan bound in deep indigo.
 * Checkout and plan-switch rules are the same as the studio's plans dialog.
 */
export function MembershipSection() {
  const plans = useAppConfigStore((s) => s.plans.plans);
  const configLoaded = useAppConfigStore((s) => s.loaded);
  const baseCurrency = useAppConfigStore((s) => s.pricingSettings.baseCurrency);
  const ebookSettings = useAppConfigStore((s) => s.pricingSettings.ebook);
  const subscriptions = useSubscriptionStore((s) => s.subscriptions);
  const subscriptionsLoading = useSubscriptionStore((s) => s.loading);

  const [interval, setInterval] = useState<BillingInterval>("month");
  const [busy, setBusy] = useState<string | null>(null);
  const [portalBusy, setPortalBusy] = useState(false);
  // Per plan: a code is checked against the price it will be applied to.
  const [codes, setCodes] = useState<Record<string, string | null>>({});

  const active = subscriptions.find((s) => ["active", "trialing", "past_due"].includes(s.status)) ?? null;
  const currentPlan = useMemo(
    () => findPublicPlanByPriceId(plans, active?.priceId ?? null),
    [plans, active?.priceId],
  );
  const subscribed = Boolean(currentPlan && !currentPlan.isFree);

  const visible = plans
    .filter((p) => p.status === "active")
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder);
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
    <div className="space-y-10">
      {active && currentPlan && subscribed && (
        <section className="flex flex-wrap items-center gap-5 rounded-[6px_24px_24px_6px] border border-[#ece4d6] bg-[#fbf8f2] p-5 sm:p-6">
          <span className="flex size-12 shrink-0 -rotate-3 items-center justify-center rounded-2xl bg-white text-accent-600 shadow-soft ring-1 ring-[#ece4d6]">
            <Crown className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold tracking-[0.14em] text-ink-500 uppercase">Your membership</p>
            <p className="mt-1 font-editorial text-2xl font-semibold text-ink-900">{currentPlan.name}</p>
            {active.cancelAtPeriodEnd ? (
              <p className="mt-0.5 text-sm font-medium text-amber-700">Cancels at the end of this period.</p>
            ) : active.status === "past_due" ? (
              <p className="mt-0.5 text-sm font-medium text-rose-700">Your last payment didn&apos;t go through.</p>
            ) : (
              <p className="mt-0.5 text-sm text-ink-500">Thank you for being a member.</p>
            )}
          </div>
          <Button
            variant="secondary"
            leftIcon={portalBusy ? <Loader2 className="size-4 animate-spin" /> : <Settings className="size-4" />}
            onClick={() => void manage()}
            disabled={portalBusy}
          >
            Manage subscription
          </Button>
        </section>
      )}

      <SheetSection
        title={subscribed ? "All memberships" : "Choose a membership"}
        aside={
          hasAnnual ? (
            <InkTabs<BillingInterval>
              label="Billing period"
              className="border-b-0"
              items={[
                { id: "month", label: "Monthly" },
                {
                  id: "year",
                  label: (
                    <>
                      Yearly <span className="ml-1 text-xs font-semibold text-emerald-700">save</span>
                    </>
                  ),
                },
              ]}
              value={interval}
              onChange={setInterval}
            />
          ) : undefined
        }
      >
        <p className="max-w-2xl text-sm leading-relaxed text-ink-500">
          Membership is for creating stories, not recurring book deliveries. Paid memberships include monthly
          Sparks for writing and illustrating, plus creative tools and member pricing. Printed books are always
          ordered separately. Cancel anytime.
        </p>

        {!configLoaded ? (
          <LoadingLine>Loading plans…</LoadingLine>
        ) : visible.length === 0 ? (
          <div className="mt-6">
            <EmptyPage
              icon={<Sparkles className="size-6" />}
              title="No plans available yet"
              note="Memberships haven't been published yet."
            />
          </div>
        ) : (
          <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visible.map((plan) => {
              const price = plan.prices[baseCurrency]?.[interval];
              // Don't mark the free plan as current until we know there is no paid one.
              const isCurrent =
                currentPlan?.id === plan.id || (plan.isFree && !currentPlan && !subscriptionsLoading);
              const perks = planPerks(plan, interval, ebookSettings, baseCurrency);
              const featured = Boolean(plan.badges[0]) && !plan.isFree;
              return (
                <article
                  key={plan.id}
                  className={cn(
                    "relative flex flex-col overflow-hidden rounded-[6px_22px_22px_6px] border-l-[6px] p-6 transition-[transform,box-shadow] duration-300 hover:-translate-y-1",
                    featured
                      ? "isolate border-l-brand-500 bg-ink-900 text-white shadow-lifted"
                      : cn(
                          "border border-ink-200/80 bg-white hover:shadow-soft",
                          isCurrent ? "border-l-brand-400" : "border-l-accent-200",
                        ),
                  )}
                >
                  {featured && (
                    <div
                      aria-hidden
                      className="absolute -top-28 -right-24 -z-10 size-72 rounded-full bg-[radial-gradient(circle,color-mix(in_srgb,var(--color-brand-500)_55%,transparent),transparent_68%)]"
                    />
                  )}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className={cn("font-editorial text-2xl font-semibold", featured ? "text-white" : "text-ink-900")}>
                        {plan.name}
                      </h3>
                      {plan.tagline && (
                        <p className={cn("mt-0.5 text-sm", featured ? "text-ink-200" : "text-ink-500")}>{plan.tagline}</p>
                      )}
                    </div>
                    {isCurrent ? (
                      <span className="shrink-0 rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">
                        Your plan
                      </span>
                    ) : plan.badges[0] ? (
                      <span className="shrink-0 rounded-full bg-brand-500 px-2.5 py-0.5 text-xs font-semibold text-white">
                        {plan.badges[0]}
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-5">
                    {plan.isFree ? (
                      <span className="font-editorial text-4xl font-bold">Free</span>
                    ) : price ? (
                      <span className="font-editorial text-4xl font-bold tracking-[-0.02em]">
                        {fmtMoney(price.amount, baseCurrency)}
                        <span className={cn("ml-1 font-sans text-sm font-medium tracking-normal", featured ? "text-ink-200" : "text-ink-500")}>
                          / {interval === "month" ? "month" : "year"}
                        </span>
                      </span>
                    ) : (
                      <span className={cn("text-sm", featured ? "text-ink-200" : "text-ink-500")}>
                        Not available in {baseCurrency}
                      </span>
                    )}
                  </div>

                  {plan.description && (
                    <p className={cn("mt-3 text-sm leading-relaxed", featured ? "text-ink-200" : "text-ink-500")}>
                      {plan.description}
                    </p>
                  )}

                  {perks.length === 0 && <div className="flex-1" />}
                  {perks.length > 0 && (
                  <ul
                    className={cn(
                      "mt-5 flex-1 space-y-2.5 border-t pt-5",
                      featured ? "border-white/15" : "border-dashed border-ink-200",
                    )}
                  >
                    {perks.map((perk, i) => {
                      const isSparksPerk = perk.toLowerCase().includes("spark");
                      return (
                        <li key={i} className="flex items-start gap-2.5 text-sm">
                          <span
                            className={cn(
                              "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full",
                              isSparksPerk
                                ? featured
                                  ? "bg-magic-500/30 text-magic-200"
                                  : "bg-magic-50 text-magic-600"
                                : featured
                                  ? "bg-white/10 text-emerald-300"
                                  : "bg-emerald-50 text-emerald-600",
                            )}
                          >
                            {isSparksPerk ? <Sparkles className="size-3" /> : <Check className="size-3" />}
                          </span>
                          <span className={featured ? "text-ink-100" : "text-ink-700"}>{perk}</span>
                        </li>
                      );
                    })}
                  </ul>
                  )}

                  <div className="mt-6">
                    {isCurrent ? (
                      <p
                        className={cn(
                          "flex h-11 items-center justify-center gap-2 rounded-2xl text-sm font-semibold",
                          featured ? "bg-white/10 text-white ring-1 ring-white/20 ring-inset" : "bg-brand-50 text-brand-700",
                        )}
                      >
                        <Check className="size-4" />
                        Your current plan
                      </p>
                    ) : plan.isFree ? (
                      <Button variant="ghost" className={cn("w-full", featured && "text-white")} disabled>
                        Included
                      </Button>
                    ) : (
                      <Button
                        variant={featured ? "primary" : "secondary"}
                        className="w-full"
                        loading={busy === plan.id || (portalBusy && subscribed)}
                        disabled={!price?.priceId}
                        // Existing subscribers change plans in the Customer Portal (one
                        // subscription per account); the server refuses a second Checkout.
                        onClick={() => (subscribed ? void manage() : void subscribe(plan))}
                      >
                        {subscribed ? "Switch in billing portal" : `Choose ${plan.name}`}
                      </Button>
                    )}
                  </div>

                  {/* Not offered when the action is the billing portal: Stripe owns that screen. */}
                  {!isCurrent && !plan.isFree && price && !subscribed && (
                    <div className={cn("mt-2", featured && "[&_button]:text-ink-100 [&_input]:bg-white")}>
                      <CouponField
                        itemType="plan"
                        subtotal={price.amount}
                        currency={baseCurrency}
                        productId={plan.id}
                        onChange={(code) => setCodes((prev) => ({ ...prev, [plan.id]: code }))}
                      />
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </SheetSection>
    </div>
  );
}
