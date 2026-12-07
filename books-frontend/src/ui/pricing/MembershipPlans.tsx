"use client";

import { useMemo, useState } from "react";
import type { BillingInterval, PublicPlan } from "../../core/config/plans";
import type { EbookSettings } from "../../core/config/products";
import { ButtonLink } from "../components/Button";
import { cn } from "../lib/cn";
import { PlanCards } from "../billing/plans/PlanCards";
import { PlanIntervalToggle } from "../billing/plans/PlanIntervalToggle";
import { annualSavingLabel, storefrontPlans } from "../billing/plans/perks";

function currencyFor(plan: PublicPlan, preferredCurrency?: string): string {
  if (preferredCurrency && plan.prices[preferredCurrency]) return preferredCurrency;
  if (plan.prices.USD) return "USD";
  return Object.keys(plan.prices)[0] ?? "USD";
}

/**
 * The public pricing page's memberships: the same cards as the account and
 * the studio, side by side for comparing. Signed out, so each card links into
 * the studio with the plan chosen instead of starting Checkout here.
 */
export function MembershipPlans({
  plans,
  currency = "USD",
  ebook,
  initialInterval = "month",
  className,
}: {
  plans: PublicPlan[];
  currency?: string;
  ebook?: EbookSettings | null;
  initialInterval?: BillingInterval;
  className?: string;
}) {
  const [interval, setInterval] = useState<BillingInterval>(initialInterval);

  const visible = useMemo(() => storefrontPlans(plans), [plans]);
  const planCurrency = (plan: PublicPlan) => currencyFor(plan, currency);
  const hasAnnual = visible.some((p) => Boolean(p.prices[planCurrency(p)]?.year));
  const saving = annualSavingLabel(visible, planCurrency);

  if (visible.length === 0) return null;

  return (
    <div className={cn("space-y-10", className)}>
      {hasAnnual && (
        <div className="flex justify-center">
          <PlanIntervalToggle value={interval} onChange={setInterval} savingLabel={saving} />
        </div>
      )}

      <PlanCards
        layout="columns"
        plans={visible}
        interval={interval}
        currencyFor={planCurrency}
        ebook={ebook}
        renderAction={(plan, { featured }) => (
          <ButtonLink
            href={
              plan.isFree
                ? "/studio"
                : `/studio?plan=${encodeURIComponent(plan.id)}&interval=${interval}`
            }
            variant={featured ? "primary" : "secondary"}
            className="w-full"
          >
            {plan.isFree ? "Start creating for free" : `Join ${plan.name}`}
          </ButtonLink>
        )}
      />

      <div className="mx-auto max-w-2xl text-center text-sm text-ink-500">
        <p>
          Memberships are flexible with no commitment — cancel or switch plans anytime in your account.
          Sparks roll over monthly. Membership never automatically orders or ships physical books.
        </p>
      </div>
    </div>
  );
}
