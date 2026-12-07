"use client";

import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, Crown, Loader2, Settings, Sparkles } from "lucide-react";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useSubscriptionStore } from "../../../state/subscriptionStore";
import {
  openBillingPortal,
  startSubscriptionCheckout,
} from "../../../platform/payments";
import {
  findPublicPlanByPriceId,
  type BillingInterval,
  type PublicPlan,
} from "../../../core/config/plans";
import { fmtMoney } from "../../admin/tabs/products/parts";
import { planPerks } from "../../billing/PlansDialog";
import { CouponField } from "../../checkout/CouponField";
import { Button } from "../../components/Button";
import { cn } from "../../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { EmptyPage, InkTabs, LoadingLine, SheetSection } from "../parts";

/**
 * Memberships: the current plan up top (with the billing portal), then each
 * plan as one wide row (who it's for · what's in it · price and action), so
 * nothing is squeezed into a narrow column. The first badged paid plan is bound
 * in deep indigo. Switching Monthly/Yearly rolls every price to its new figure.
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

  const active =
    subscriptions.find((s) =>
      ["active", "trialing", "past_due"].includes(s.status),
    ) ?? null;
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
  // One plan leads; binding several in indigo would make every card shout.
  const featuredId = visible.find((p) => !p.isFree && p.badges[0])?.id ?? null;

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
      toast.error(
        err instanceof Error ? err.message : "Could not start checkout.",
      );
      setBusy(null);
    }
  };

  const manage = async () => {
    setPortalBusy(true);
    try {
      const { url } = await openBillingPortal();
      window.location.href = url;
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not open billing.",
      );
      setPortalBusy(false);
    }
  };

  // The interval switch: per-month notes and benefit lists lift out and settle
  // back in, the cards give a small bounce; prices roll in <RollingPrice>.
  const listRef = useRef<HTMLDivElement>(null);
  const firstRun = useRef(true);
  useGSAP(
    () => {
      if (firstRun.current) {
        firstRun.current = false;
        return;
      }
      if (prefersReducedMotion()) return;
      gsap.fromTo(
        "[data-plan-swap]",
        { y: 8, autoAlpha: 0 },
        {
          y: 0,
          autoAlpha: 1,
          duration: 0.45,
          ease: "power2.out",
          stagger: 0.04,
          clearProps: "transform,opacity,visibility",
        },
      );
      gsap.fromTo(
        "[data-plan-card]",
        { scale: 0.985 },
        {
          scale: 1,
          duration: 0.6,
          ease: "elastic.out(1, 0.6)",
          stagger: 0.05,
          clearProps: "transform",
        },
      );
    },
    { dependencies: [interval], scope: listRef },
  );

  return (
    <div className="space-y-10">
      {active && currentPlan && subscribed && (
        <section className="flex flex-wrap items-center gap-5 rounded-[6px_24px_24px_6px] border border-paper-400 bg-paper-100 p-5 sm:p-6">
          <span className="flex size-12 shrink-0 -rotate-3 items-center justify-center rounded-2xl bg-white text-accent-600 shadow-soft ring-1 ring-paper-400">
            <Crown className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold tracking-[0.14em] text-ink-500 uppercase">
              Your membership
            </p>
            <p className="mt-1 font-editorial text-2xl font-semibold text-ink-900">
              {currentPlan.name}
            </p>
            {active.cancelAtPeriodEnd ? (
              <p className="mt-0.5 text-sm font-medium text-accent-700">
                Cancels at the end of this period.
              </p>
            ) : active.status === "past_due" ? (
              <p className="mt-0.5 text-sm font-medium text-danger-700">
                Your last payment didn&apos;t go through.
              </p>
            ) : (
              <p className="mt-0.5 text-sm text-ink-500">
                Thank you for being a member.
              </p>
            )}
          </div>
          <Button
            variant="secondary"
            leftIcon={
              portalBusy ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Settings className="size-4" />
              )
            }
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
                      Yearly{" "}
                      <span className="ml-1 text-xs font-semibold text-success-700">
                        save
                      </span>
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
          Membership is for creating stories, not recurring book deliveries.
          Paid memberships include monthly Sparks for writing and illustrating,
          plus creative tools and member pricing. Printed books are always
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
          <div ref={listRef} className="mt-6 space-y-4">
            {visible.map((plan) => {
              const price = plan.prices[baseCurrency]?.[interval];
              const monthly = plan.prices[baseCurrency]?.month;
              // Don't mark the free plan as current until we know there is no paid one.
              const isCurrent =
                currentPlan?.id === plan.id ||
                (plan.isFree && !currentPlan && !subscriptionsLoading);
              const perks = planPerks(
                plan,
                interval,
                ebookSettings,
                baseCurrency,
              );
              const featured = plan.id === featuredId;
              const badge = plan.isFree ? undefined : plan.badges[0];
              // Yearly: what it comes to per month, and the saving against twelve months.
              const perMonth =
                interval === "year" && price ? price.amount / 12 : null;
              const savePct =
                interval === "year" && price && monthly && monthly.amount > 0
                  ? Math.round((1 - price.amount / (monthly.amount * 12)) * 100)
                  : 0;
              const soft = featured ? "text-ink-200" : "text-ink-500";
              return (
                <article
                  key={plan.id}
                  data-plan-card
                  className={cn(
                    "relative isolate grid gap-6 overflow-hidden rounded-[6px_24px_24px_6px] border-l-[6px] p-6 sm:p-7 lg:grid-cols-[minmax(0,1fr)_14rem] lg:gap-10",
                    featured
                      ? "border-l-brand-500 bg-ink-900 text-white shadow-lifted"
                      : cn(
                          "border border-ink-200/80 bg-white",
                          isCurrent
                            ? "border-l-brand-400"
                            : "border-l-accent-200",
                        ),
                  )}
                >
                  {featured && (
                    <div
                      aria-hidden
                      className="absolute -top-32 left-1/3 -z-10 size-80 rounded-full bg-[radial-gradient(circle,color-mix(in_srgb,var(--color-brand-500)_45%,transparent),transparent_68%)]"
                    />
                  )}

                  <div className="min-w-0">
                    {/* Who it's for */}
                    <div>
                      {(isCurrent || badge) && (
                        <p className="mb-2.5 flex flex-wrap gap-1.5">
                          {isCurrent && (
                            <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">
                              Your plan
                            </span>
                          )}
                          {badge && (
                            <span className="rounded-full bg-brand-500 px-2.5 py-0.5 text-xs font-semibold text-white">
                              {badge}
                            </span>
                          )}
                        </p>
                      )}
                      <h3
                        className={cn(
                          "font-editorial text-[1.7rem] leading-tight font-semibold",
                          featured ? "text-white" : "text-ink-900",
                        )}
                      >
                        {plan.name}
                      </h3>
                      {plan.tagline && (
                        <p
                          className={cn(
                            "mt-1 text-sm font-medium",
                            featured ? "text-brand-200" : "text-brand-700",
                          )}
                        >
                          {plan.tagline}
                        </p>
                      )}
                      {plan.description && (
                        <p className={cn("mt-3 text-sm leading-relaxed", soft)}>
                          {plan.description}
                        </p>
                      )}
                    </div>

                    {/* What's in it (a plan with only a description says it all there) */}
                    {(perks.length > 0 || !plan.description) && (
                      <div
                        className={cn(
                          "mt-5 border-t pt-5",
                          featured
                            ? "border-white/15"
                            : "border-dashed border-ink-200",
                        )}
                      >
                        {perks.length > 0 ? (
                          <ul
                            data-plan-swap
                            className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2"
                          >
                            {perks.map((perk, i) => {
                              const isSparksPerk = perk
                                .toLowerCase()
                                .includes("spark");
                              return (
                                <li
                                  key={i}
                                  className="flex items-start gap-2.5 text-sm"
                                >
                                  <span
                                    className={cn(
                                      "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full",
                                      isSparksPerk
                                        ? featured
                                          ? "bg-magic-500/30 text-magic-200"
                                          : "bg-magic-50 text-magic-600"
                                        : featured
                                          ? "bg-white/10 text-success-300"
                                          : "bg-success-50 text-success-600",
                                    )}
                                  >
                                    {isSparksPerk ? (
                                      <Sparkles className="size-3" />
                                    ) : (
                                      <Check className="size-3" />
                                    )}
                                  </span>
                                  <span
                                    className={
                                      featured ? "text-ink-100" : "text-ink-700"
                                    }
                                  >
                                    {perk}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        ) : (
                          <p className={cn("text-sm", soft)}>
                            Everything you need to make your first book.
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Price and action */}
                  <div
                    className={cn(
                      "flex min-w-0 flex-col border-t pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8",
                      featured
                        ? "border-white/15"
                        : "border-dashed border-ink-200",
                    )}
                  >
                    {plan.isFree ? (
                      <p className="font-editorial text-4xl font-bold">Free</p>
                    ) : price ? (
                      <>
                        <p className="flex flex-wrap items-baseline gap-x-1.5">
                          <RollingPrice
                            amount={price.amount}
                            currency={baseCurrency}
                            className="font-editorial text-4xl font-bold tracking-[-0.02em]"
                          />
                          <span className={cn("text-sm font-medium", soft)}>
                            / {interval === "month" ? "month" : "year"}
                          </span>
                        </p>
                        <p
                          data-plan-swap
                          className={cn("mt-1 min-h-5 text-xs", soft)}
                        >
                          {perMonth !== null && (
                            <>{fmtMoney(perMonth, baseCurrency)} a month</>
                          )}
                          {savePct > 0 && (
                            <span
                              className={cn(
                                "ml-1.5 font-semibold",
                                featured
                                  ? "text-success-300"
                                  : "text-success-700",
                              )}
                            >
                              save {savePct}%
                            </span>
                          )}
                        </p>
                      </>
                    ) : (
                      <p className={cn("text-sm", soft)}>
                        Not available in {baseCurrency}
                      </p>
                    )}

                    <div className="mt-auto pt-5">
                      {isCurrent ? (
                        <p
                          className={cn(
                            "flex h-11 items-center justify-center gap-2 rounded-2xl text-sm font-semibold",
                            featured
                              ? "bg-white/10 text-white ring-1 ring-white/20 ring-inset"
                              : "bg-brand-50 text-brand-700",
                          )}
                        >
                          <Check className="size-4" />
                          Your current plan
                        </p>
                      ) : plan.isFree ? (
                        <p
                          className={cn(
                            "flex h-11 items-center justify-center text-sm font-medium",
                            soft,
                          )}
                        >
                          Included with every account
                        </p>
                      ) : (
                        <Button
                          variant={featured ? "primary" : "secondary"}
                          className="w-full"
                          loading={
                            busy === plan.id || (portalBusy && subscribed)
                          }
                          disabled={!price?.priceId}
                          // Existing subscribers change plans in the Customer Portal (one
                          // subscription per account); the server refuses a second Checkout.
                          onClick={() =>
                            subscribed ? void manage() : void subscribe(plan)
                          }
                        >
                          {subscribed
                            ? "Switch in billing portal"
                            : `Choose ${plan.name}`}
                        </Button>
                      )}
                      {/* Not offered when the action is the billing portal: Stripe owns that screen. */}
                      {!isCurrent && !plan.isFree && price && !subscribed && (
                        <div
                          className={cn(
                            "mt-2",
                            featured &&
                              "[&_button]:text-ink-100 [&_input]:bg-white",
                          )}
                        >
                          <CouponField
                            itemType="plan"
                            subtotal={price.amount}
                            currency={baseCurrency}
                            productId={plan.id}
                            onChange={(code) =>
                              setCodes((prev) => ({ ...prev, [plan.id]: code }))
                            }
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </SheetSection>
    </div>
  );
}

/**
 * A price that rolls to its new figure: the old one slips up and out, the new
 * one rises into place while counting over from the old amount. React renders
 * the first value; later ones are written by the tween so the two never fight.
 */
function RollingPrice({
  amount,
  currency,
  className,
}: {
  amount: number;
  currency: string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(amount);
  const [initial] = useState(() => fmtMoney(amount, currency));

  useGSAP(
    () => {
      const el = ref.current;
      if (!el) return;
      const from = shown.current;
      shown.current = amount;
      if (from === amount || prefersReducedMotion()) {
        el.textContent = fmtMoney(amount, currency);
        return;
      }
      const counter = { n: from };
      gsap
        .timeline()
        .to(el, {
          yPercent: -60,
          autoAlpha: 0,
          duration: 0.16,
          ease: "power2.in",
        })
        .set(el, { yPercent: 60 })
        .to(el, {
          yPercent: 0,
          autoAlpha: 1,
          duration: 0.5,
          ease: "back.out(1.8)",
        })
        .to(
          counter,
          {
            n: amount,
            duration: 0.55,
            ease: "power2.out",
            onUpdate: () => {
              el.textContent = fmtMoney(counter.n, currency);
            },
            onComplete: () => {
              el.textContent = fmtMoney(amount, currency);
            },
          },
          "<",
        );
    },
    { dependencies: [amount, currency] },
  );

  return (
    <span className="inline-block overflow-hidden pb-1 align-bottom">
      <span
        ref={ref}
        className={cn("inline-block tabular-nums", className)}
        suppressHydrationWarning
      >
        {initial}
      </span>
    </span>
  );
}
