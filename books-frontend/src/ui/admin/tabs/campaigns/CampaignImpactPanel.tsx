"use client";

/**
 * The two answers an admin needs before shipping a campaign, side by side.
 *
 * **Impact** is arithmetic: what does one account cost me at worst, what's the
 * total exposure, how many accounts fit in a day's budget. It's instant, pure and
 * offline, so it updates as the rules are edited.
 *
 * **Projection** is measurement: run the draft against a sample of real accounts
 * and see who would qualify, what it would pay, and which accounts cost the most.
 * It costs a round trip and writes nothing, so it's on a button rather than
 * automatic.
 *
 * They answer different questions and disagreeing is informative. Impact says
 * what the config permits; projection says what your actual customers would take.
 * A campaign that looks affordable per account and terrifying in projection has a
 * targeting problem, not a pricing one.
 */
import { useState } from "react";
import { Play } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../../components/Button";
import { Field } from "../../../components/Input";
import { Select } from "../../../components/Select";
import { useAppConfigStore } from "../../../../state/appConfigStore";
import {
  TRIGGERS,
  TRIGGER_META,
  type Campaign,
  type CampaignTrigger,
  type SimulationResult,
} from "../../../../core/config/campaigns";
import { DISCOUNT_ITEM_LABELS, type DiscountItemType } from "../../../../core/config/discountImpact";
import type { CampaignImpact } from "../../../../core/config/campaignImpact";
import { Grid, NumberField, fmtMoney } from "../products/parts";
import { FormSection, Metric, Notice } from "../marketing/editorKit";

export function CampaignImpactPanel({
  impact,
  currency,
}: {
  impact: CampaignImpact;
  currency: string;
}) {
  // Blocking issues first: they're the ones that stop the save.
  const warnings = [...impact.warnings].sort(
    (a, b) => Number(b.severity === "block") - Number(a.severity === "block"),
  );
  return (
    <FormSection
      title="Cost & risk"
      description="Worst case if one account takes everything this campaign offers."
      help="Uses the same economics engines as plans, referrals and the discount planner. It updates as you edit the rules."
    >
      {warnings.length > 0 && (
        <div className="space-y-2">
          {warnings.map((w, i) => (
            <Notice
              key={`${w.severity}-${w.ruleId ?? "campaign"}-${i}`}
              tone={w.severity === "block" ? "danger" : "warning"}
              title={w.severity === "block" ? "Blocks saving" : undefined}
            >
              {w.message}
            </Notice>
          ))}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Per account (worst case)" value={fmtMoney(impact.perAccountCost, currency)} />
        <Metric
          label="Total exposure"
          value={impact.totalExposure === null ? "Unbounded" : fmtMoney(impact.totalExposure, currency)}
          hint={impact.totalExposure === null ? "No redemption cap, or a payout with no ceiling." : undefined}
        />
        <Metric
          label="Accounts per day"
          value={impact.accountsPerDailyBudget > 0 ? String(impact.accountsPerDailyBudget) : "—"}
          hint={impact.accountsPerDailyBudget > 0 ? "before the daily budget holds payouts" : "no daily budget set"}
        />
        <Metric
          label="Budget lasts"
          value={impact.daysOfLifetimeBudget === null ? "—" : `${impact.daysOfLifetimeBudget} days`}
          hint={impact.daysOfLifetimeBudget === null ? "no lifetime budget set" : "at the full daily budget"}
        />
      </div>

      {impact.payback && (
        <p className="text-sm text-ink-600">
          Payback: an account has to buy ~{impact.payback.salesPerAccount}× of your best sale (
          {impact.payback.itemLabel}, {fmtMoney(impact.payback.netProfit, currency)} net) before this campaign pays
          for itself.
        </p>
      )}

      {impact.rows.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-ink-100">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Cost per rule</caption>
            <thead className="bg-ink-50 text-xs text-ink-500">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">When</th>
                <th scope="col" className="px-3 py-2 font-medium">They get</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Once</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Per account</th>
                <th scope="col" className="px-3 py-2 font-medium">Note</th>
              </tr>
            </thead>
            <tbody>
              {impact.rows.map((row) => (
                <tr key={row.ruleId} className="border-t border-ink-100 align-top">
                  <td className="px-3 py-2 text-ink-700">{row.triggerLabel}</td>
                  <td className="px-3 py-2 text-ink-700">{row.description}</td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums text-ink-800">
                    {fmtMoney(row.cost, currency)}
                  </td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums text-ink-800">
                    {row.unbounded ? "Unbounded" : fmtMoney(row.lifetimeCost, currency)}
                  </td>
                  <td className="px-3 py-2 text-xs text-ink-500">{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </FormSection>
  );
}

// ---- Projection -------------------------------------------------------------

const ITEM_OPTIONS = (["print", "ebook", "pack", "plan"] as DiscountItemType[]).map((value) => ({
  value,
  label: DISCOUNT_ITEM_LABELS[value],
}));

export function CampaignSimulatorPanel({
  campaign,
  currency,
}: {
  campaign: Campaign;
  currency: string;
}) {
  const simulate = useAppConfigStore((s) => s.simulateCampaign);
  const [trigger, setTrigger] = useState<CampaignTrigger>(() => firstDeliveredTrigger(campaign));
  const [itemType, setItemType] = useState<DiscountItemType>("print");
  const [amount, setAmount] = useState(40);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SimulationResult | null>(null);

  const run = async () => {
    setRunning(true);
    try {
      setResult(await simulate(campaign, { trigger, itemType, amount }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not run the projection.");
    } finally {
      setRunning(false);
    }
  };

  const purchaseLike =
    trigger === "purchase" || trigger === "subscription_started" || trigger === "subscription_renewed";

  return (
    <FormSection
      title="Projection"
      description="Try the draft on a sample of real accounts. Writes nothing."
      help="Runs this campaign against a sample of real accounts, assuming each one performs the event below. Writes nothing — no enrollments, no payouts. The numbers are a worst case by construction: every eligible account is assumed to perform the event and trigger every rule."
      action={
        <Button
          type="button"
          size="sm"
          variant="secondary"
          loading={running}
          leftIcon={<Play aria-hidden className="size-4" />}
          onClick={() => void run()}
        >
          Run projection
        </Button>
      }
    >
      <Grid cols={3}>
        <Field label="Assume they">
          <Select
            value={trigger}
            options={TRIGGERS.filter((t) => !t.standing).map((t) => ({ value: t.id, label: t.label }))}
            onChange={(e) => setTrigger(e.target.value as CampaignTrigger)}
          />
        </Field>
        {purchaseLike && (
          <>
            <Field label="Buying">
              <Select
                value={itemType}
                options={ITEM_OPTIONS}
                onChange={(e) => setItemType(e.target.value as DiscountItemType)}
              />
            </Field>
            <NumberField
              label={`Order value (${currency})`}
              value={amount}
              step="5"
              onChange={setAmount}
            />
          </>
        )}
      </Grid>

      {!result && (
        <p className="text-sm text-ink-500">
          Nothing has been projected yet. The numbers are a worst case by construction: every eligible account is
          assumed to perform the event and trigger every rule.
        </p>
      )}

      {result && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Metric
              label="Accounts sampled"
              value={String(result.sampled)}
              hint={result.truncated ? "capped — totals are a lower bound" : undefined}
            />
            <Metric label="Would qualify" value={`${result.eligible} of ${result.sampled}`} />
            <Metric
              label="Would be paid"
              value={String(result.wouldPay)}
              hint={result.totalSparks > 0 ? `${result.totalSparks} ✦ in total` : undefined}
            />
            <Metric
              label="Worst-case cost"
              value={fmtMoney(result.totalCostUsd, currency)}
              hint={result.wouldPay > 0 ? `${fmtMoney(result.avgCostUsd, currency)} each` : undefined}
            />
          </div>

          <div className="rounded-2xl border border-ink-100 bg-white px-4 py-3">
            <p className="text-xs font-medium text-ink-500">What the customer will read</p>
            <p className="mt-0.5 text-sm text-ink-800">
              {result.summary || "— nothing, this campaign promises nothing."}
            </p>
            {result.notes.length > 0 && (
              <ul className="mt-1 list-inside list-disc text-xs text-ink-500">
                {result.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}
          </div>

          {result.worst.length > 0 && (
            <div className="overflow-x-auto rounded-2xl border border-ink-100">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Most expensive accounts in the sample</caption>
                <thead className="bg-ink-50 text-xs text-ink-500">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">Account</th>
                    <th scope="col" className="px-3 py-2 font-medium">Rules fired</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Sparks</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {result.worst.map((row) => (
                    <tr key={row.uid} className="border-t border-ink-100">
                      <td className="px-3 py-2 font-mono text-xs text-ink-600">{row.uid.slice(0, 10)}</td>
                      <td className="px-3 py-2 text-ink-700">{row.matchedRuleIds.join(", ") || "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-ink-700">{row.sparks || "—"}</td>
                      <td className="px-3 py-2 text-right font-medium tabular-nums text-ink-800">
                        {fmtMoney(row.costUsd, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-ink-500">
            The most expensive accounts are listed because that&apos;s where a misconfiguration shows up first — a
            single account far above the rest usually means a rule is matching something you didn&apos;t intend.
          </p>
        </div>
      )}
    </FormSection>
  );
}

/** Default the projection to a trigger this campaign actually uses. */
function firstDeliveredTrigger(campaign: Campaign): CampaignTrigger {
  const rule = campaign.rules.find((r) => r.enabled && !TRIGGER_META[r.trigger].standing);
  return rule?.trigger ?? "purchase";
}
