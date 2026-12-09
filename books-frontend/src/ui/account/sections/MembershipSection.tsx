"use client";

import { useState } from "react";
import { Crown, Loader2, Settings, Sparkles } from "lucide-react";
import type { BillingInterval } from "../../../core/config/plans";
import { PlanCards } from "../../billing/plans/PlanCards";
import { annualSavingLabel } from "../../billing/plans/perks";
import { useMembershipCheckout } from "../../billing/plans/useMembershipCheckout";
import { Button } from "../../components/Button";
import { EmptyPage, InkTabs, LoadingLine, SheetSection } from "../parts";
import { MembershipInvoices } from "./MembershipInvoices";

/**
 * Memberships: the current plan up top (with the billing portal), then each
 * plan as one wide row (who it's for · what's in it · price and action), so
 * nothing is squeezed into a narrow column. The cards, perks and motion are
 * the shared ones of the pricing page and the studio (`billing/plans`).
 */
export function MembershipSection() {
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
                      Yearly
                      {saving && (
                        <span className="ml-1.5 text-xs font-semibold text-success-700">
                          {saving.toLowerCase()}
                        </span>
                      )}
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
          <PlanCards
            layout="rows"
            className="mt-6"
            plans={visible}
            interval={interval}
            currencyFor={() => currency}
            ebook={ebook}
            currentPlanId={currentPlanId}
            renderAction={renderAction}
          />
        )}
      </SheetSection>

      <MembershipInvoices />
    </div>
  );
}
