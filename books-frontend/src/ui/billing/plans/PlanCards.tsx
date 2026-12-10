"use client";

import { useRef, type ReactNode } from "react";
import { Check, Sparkles } from "lucide-react";
import {
  featuredPlanId,
  type BillingInterval,
  type PublicPlan,
  type PublicPlanPrice,
} from "../../../core/config/plans";
import type { EbookSettings } from "../../../core/config/products";
import { cn } from "../../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { formatMoney } from "../../pricing/format";
import { annualSavingPct, planPerks } from "./perks";
import { RollingPrice } from "../../components/RollingPrice";

export type PlanLayout = "columns" | "rows";

export interface PlanActionContext {
  /** The price for the chosen interval, in `currency`; undefined when the plan has none there. */
  price: PublicPlanPrice | undefined;
  currency: string;
  featured: boolean;
  isCurrent: boolean;
}

/**
 * Every plan screen's cards: the public pricing page (`columns`, side by side
 * for comparing), the account and the studio's dialog (`rows`, one wide row per
 * plan). Same look in both: one featured plan bound in deep ink, the same perks,
 * the same price block. Switching Monthly/Yearly rolls each price to its new
 * figure, lifts the changing notes back in and gives the cards a small bounce.
 *
 * What a card's button does (a link, Checkout, the billing portal) is the
 * caller's: `renderAction`.
 */
export function PlanCards({
  plans,
  interval,
  currencyFor,
  ebook,
  layout,
  currentPlanId = null,
  renderAction,
  className,
}: {
  /** Storefront plans, already filtered and sorted (see `storefrontPlans`). */
  plans: PublicPlan[];
  interval: BillingInterval;
  currencyFor: (plan: PublicPlan) => string;
  ebook?: EbookSettings | null;
  layout: PlanLayout;
  currentPlanId?: string | null;
  renderAction: (plan: PublicPlan, ctx: PlanActionContext) => ReactNode;
  className?: string;
}) {
  const featuredId = featuredPlanId(plans);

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
        { scale: 1, duration: 0.6, ease: "elastic.out(1, 0.6)", stagger: 0.05, clearProps: "transform" },
      );
    },
    { dependencies: [interval], scope: listRef },
  );

  const rows = layout === "rows";

  return (
    <div
      ref={listRef}
      className={cn(
        rows
          ? "@container space-y-4"
          : cn(
              "grid items-stretch gap-6 lg:gap-8",
              plans.length >= 3
                ? "lg:grid-cols-3"
                : plans.length === 2
                  ? "mx-auto max-w-4xl md:grid-cols-2"
                  : "mx-auto max-w-md",
            ),
        className,
      )}
    >
      {plans.map((plan) => {
        const currency = currencyFor(plan);
        const price = plan.prices[currency]?.[interval];
        const featured = plan.id === featuredId;
        const isCurrent = plan.id === currentPlanId;
        const perks = planPerks(plan, interval, ebook, currency);
        const badge = plan.isFree ? undefined : plan.badges[0];
        const perMonth = interval === "year" && price ? price.amount / 12 : null;
        const savePct = interval === "year" ? annualSavingPct(plan, currency) : 0;
        const soft = featured ? "text-ink-200" : "text-ink-500";
        const rule = featured ? "border-white/15" : "border-dashed border-ink-200";

        const head = (
          <div>
            {(isCurrent || badge) && (
              <p className="mb-2.5 flex flex-wrap gap-1.5">
                {isCurrent && (
                  <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">
                    Your plan
                  </span>
                )}
                {badge && (
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                      featured
                        ? "bg-brand-600 text-(--color-brand-foreground)"
                        : "bg-ink-100 text-ink-600",
                    )}
                  >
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
              <p className={cn("mt-1 text-sm font-medium", featured ? "text-brand-200" : "text-brand-700")}>
                {plan.tagline}
              </p>
            )}
            {plan.description && (
              <p className={cn("mt-3 text-sm leading-relaxed", soft)}>{plan.description}</p>
            )}
          </div>
        );

        const perkList =
          perks.length > 0 ? (
            <ul
              data-plan-swap
              className={cn("grid gap-x-6 gap-y-2.5", rows && "@lg:grid-cols-2")}
            >
              {perks.map((perk) => {
                const isSparksPerk = perk.toLowerCase().includes("spark");
                return (
                  <li key={perk} className="flex items-start gap-2.5 text-sm">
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
                      {isSparksPerk ? <Sparkles className="size-3" /> : <Check className="size-3" />}
                    </span>
                    <span className={featured ? "text-ink-100" : "text-ink-700"}>{perk}</span>
                  </li>
                );
              })}
            </ul>
          ) : !plan.description ? (
            <p className={cn("text-sm", soft)}>Everything you need to make your first book.</p>
          ) : null;

        const priceBlock = plan.isFree ? (
          <>
            <p className="font-editorial text-4xl font-bold">Free</p>
            {/* Keeps the price block as tall as a paid plan's, so the columns line up. */}
            <p aria-hidden className="mt-1 min-h-5" />
          </>
        ) : price ? (
          <>
            <p className="flex flex-wrap items-baseline gap-x-1.5">
              <RollingPrice
                value={price.amount}
                currency={currency}
                className="font-editorial text-4xl font-bold tracking-[-0.02em]"
              />
              <span className={cn("text-sm font-medium", soft)}>
                / {interval === "month" ? "month" : "year"}
                {price.taxBehavior === "exclusive" && " + tax"}
              </span>
            </p>
            <p data-plan-swap className={cn("mt-1 min-h-5 text-xs", soft)}>
              {perMonth !== null && <>{formatMoney(perMonth, currency)} a month</>}
              {savePct > 0 && (
                <span className={cn("ml-1.5 font-semibold", featured ? "text-success-300" : "text-success-700")}>
                  save {savePct}%
                </span>
              )}
            </p>
          </>
        ) : (
          <p className={cn("text-sm", soft)}>Not available in {currency}</p>
        );

        const action = (
          <div className="mt-auto pt-5">
            {renderAction(plan, { price, currency, featured, isCurrent })}
          </div>
        );

        return (
          <article
            key={plan.id}
            data-plan-card
            className={cn(
              "relative isolate overflow-hidden",
              rows
                ? "grid gap-6 rounded-[6px_24px_24px_6px] p-6 sm:p-7 @2xl:grid-cols-[minmax(0,1fr)_14rem] @2xl:gap-10"
                : "flex h-full flex-col rounded-3xl p-7 sm:p-8",
              featured
                ? cn(
                    "bg-ink-900 text-white shadow-lifted",
                    rows ? "border-l-brand-500" : "border-t-brand-500",
                  )
                : cn(
                    "border border-ink-200/80 bg-white shadow-soft transition-colors hover:border-ink-300",
                    isCurrent
                      ? rows
                        ? "border-l-brand-400"
                        : "border-t-brand-400"
                      : rows
                        ? "border-l-accent-200"
                        : "border-t-accent-200",
                  ),
              // Last, so the all-round `border` above can't reset the spine's width.
              rows ? "border-l-[6px]" : "border-t-[6px]",
            )}
          >
            {featured && (
              <div
                aria-hidden
                className="absolute -top-32 left-1/3 -z-10 size-80 rounded-full bg-[radial-gradient(circle,color-mix(in_srgb,var(--color-brand-500)_45%,transparent),transparent_68%)]"
              />
            )}

            {rows ? (
              <>
                <div className="min-w-0">
                  {head}
                  {perkList && <div className={cn("mt-5 border-t pt-5", rule)}>{perkList}</div>}
                </div>
                <div
                  className={cn(
                    "flex min-w-0 flex-col border-t pt-5 @2xl:border-t-0 @2xl:border-l @2xl:pt-0 @2xl:pl-8",
                    rule,
                  )}
                >
                  {priceBlock}
                  {action}
                </div>
              </>
            ) : (
              <>
                {head}
                <div className={cn("mt-6 border-b pb-6", rule)}>{priceBlock}</div>
                {perkList && <div className="mt-6">{perkList}</div>}
                {action}
              </>
            )}
          </article>
        );
      })}
    </div>
  );
}

/** The quiet note where a plan has no button: the current plan, or the free one. */
export function PlanStatusNote({
  kind,
  featured,
}: {
  kind: "current" | "included";
  featured: boolean;
}) {
  if (kind === "current") {
    return (
      <p
        className={cn(
          "flex h-11 items-center justify-center gap-2 rounded-full text-sm font-semibold",
          featured ? "bg-white/10 text-white ring-1 ring-white/20 ring-inset" : "bg-brand-50 text-brand-700",
        )}
      >
        <Check className="size-4" />
        Your current plan
      </p>
    );
  }
  return (
    <p
      className={cn(
        "flex h-11 items-center justify-center text-sm font-medium",
        featured ? "text-ink-200" : "text-ink-500",
      )}
    >
      Included with every account
    </p>
  );
}
