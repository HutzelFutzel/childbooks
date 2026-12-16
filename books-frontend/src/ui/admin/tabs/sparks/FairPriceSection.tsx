"use client";

/**
 * Admin card for the fair-price guarantee (`SparksConfig.overchargeRefund`).
 *
 * A reader pays the quoted price, and the quote is a statistic. When a finished
 * job turns out to have been charged more than its real cost at list prices
 * plus the tolerance, the excess goes back automatically. This card sets the
 * two numbers and shows, from the last month's checks, how far charges really
 * sit from cost, so the tolerance can be set from data rather than by feel.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "../../../components/Button";
import { Toggle } from "../../../components/Toggle";
import { IMAGE_ACTIONS } from "../../../../core/ai/actions";
import { OVERCHARGE_REFUND, overchargeRefundOf, type SparksConfig } from "../../../../core/config/sparks";
import { refundFor, summarizePriceChecks, type PriceCheckRow } from "../../../../core/billing/fairPrice";
import { loadPriceChecks } from "../../../../platform/priceChecks";
import { Grid, NumberField, Section, fmtMoney } from "../products/parts";

const ACTION_LABELS: Record<string, string> = Object.fromEntries(IMAGE_ACTIONS.map((a) => [a.id, a.label]));

/** The worked example: a job whose renders cost this much. */
const EXAMPLE_COST_USD = 3;
/** …and that was charged this many times its fair price. */
const EXAMPLE_CHARGE_FACTOR = 2;

export function FairPriceSection({
  draft,
  onChange,
  baseCurrency,
}: {
  draft: SparksConfig;
  onChange: (patch: Partial<SparksConfig>) => void;
  baseCurrency: string;
}) {
  const rule = overchargeRefundOf(draft);
  const setRule = (patch: Partial<typeof rule>) => onChange({ overchargeRefund: { ...rule, ...patch } });

  const [rows, setRows] = useState<PriceCheckRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRows(await loadPriceChecks(30));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the price checks.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const { enabled, tolerancePct, refundSharePct } = rule;
  const summary = useMemo(
    () => (rows ? summarizePriceChecks(rows, { enabled, tolerancePct, refundSharePct }) : null),
    [rows, enabled, tolerancePct, refundSharePct],
  );

  const perSpark = draft.sparkValueUsd > 0 ? draft.markupMultiplier / draft.sparkValueUsd : 0;
  const exampleFair = Math.round(EXAMPLE_COST_USD * perSpark);
  const exampleCharged = Math.round(exampleFair * EXAMPLE_CHARGE_FACTOR);
  const exampleAllowed = Math.round(exampleFair * (1 + rule.tolerancePct / 100));
  const exampleRefund = refundFor(exampleCharged, exampleFair, rule);

  return (
    <Section
      title="Fair-price guarantee"
      hint="Prices are estimated from what past renders cost, so a single job can land above its real cost. When a finished job was charged more than its fair price plus the tolerance, the difference goes back to the reader's wallet automatically."
      action={
        <Toggle
          checked={rule.enabled}
          onChange={(v) => setRule({ enabled: v })}
          label="Return overcharges automatically"
        />
      }
    >
      <Grid cols={2}>
        <NumberField
          label="Tolerance (x)"
          value={rule.tolerancePct}
          step="5"
          suffix="%"
          hint={`How far above its fair price a job may be charged before it counts as overcharged (${OVERCHARGE_REFUND.tolerancePct.min}–${OVERCHARGE_REFUND.tolerancePct.max}%).`}
          onChange={(n) => setRule({ tolerancePct: n })}
        />
        <NumberField
          label="Refund share (y)"
          value={rule.refundSharePct}
          step="5"
          suffix="%"
          hint={`How much of the charge above the tolerance goes back (${OVERCHARGE_REFUND.refundSharePct.min}–${OVERCHARGE_REFUND.refundSharePct.max}%).`}
          onChange={(n) => setRule({ refundSharePct: n })}
        />
      </Grid>

      <div className="space-y-1.5 rounded-xl bg-ink-50/60 p-3 text-xs leading-relaxed text-ink-600">
        <p>
          <span className="font-semibold text-ink-800">Fair price</span> = what the job&apos;s renders really cost
          (repairs and failed attempts included) × markup ÷ Spark value × the reader&apos;s plan discount. The
          print-prep share and flat-priced actions are left out.
        </p>
        <p>
          <span className="font-semibold text-ink-800">Overcharged</span> = charged above fair × (1 + x). Of the
          part above that line, y goes back. There is no cliff: one Spark over returns one Spark × y.
        </p>
        <p>
          Example: renders that cost {fmtMoney(EXAMPLE_COST_USD, baseCurrency)} are fair at {exampleFair} ✦. With x ={" "}
          {rule.tolerancePct}% the reader may pay up to {exampleAllowed} ✦; charged {exampleCharged} ✦,{" "}
          {rule.enabled ? `${exampleRefund} ✦ go back` : "nothing goes back while the guarantee is off"}.
        </p>
        <p>
          Why x is needed: a quote is the average cost of a render, retries included, so a job that needed no
          retries always looks a little over. Set x above how far correctly priced actions usually land (the 90th
          percentile below), so only real mispricing is returned.
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-medium text-ink-600">Last 30 days</div>
          <Button
            variant="ghost"
            size="xs"
            loading={loading}
            leftIcon={<RefreshCw aria-hidden className="size-3.5" />}
            onClick={() => void load()}
          >
            Refresh
          </Button>
        </div>
        {error ? (
          <p className="text-xs text-red-600">{error}</p>
        ) : !summary ? (
          <p className="text-xs text-ink-400">Loading the checks…</p>
        ) : summary.compared === 0 ? (
          <p className="text-xs text-ink-400">No finished jobs with cost-derived charges yet.</p>
        ) : (
          <>
            <div className="grid gap-3 rounded-xl bg-ink-50/60 p-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Jobs checked" value={String(summary.compared)} />
              <Stat label="Typical job" value={signedPct(summary.p50)} note={`90th percentile ${signedPct(summary.p90)}`} />
              <Stat
                label="Charged vs fair"
                value={`${summary.chargedSparks} ✦`}
                note={`fair ${Math.round(summary.fairSparks)} ✦`}
              />
              <Stat
                label="Returned"
                value={`${summary.refundedSparks} ✦`}
                note={`${summary.refunds} ${summary.refunds === 1 ? "job" : "jobs"}`}
              />
            </div>
            <p className="text-xs text-ink-500">
              {rule.enabled
                ? `With these values the same jobs would have returned ${summary.whatIf.sparks} ✦ in ${summary.whatIf.refunds} ${summary.whatIf.refunds === 1 ? "job" : "jobs"}.`
                : "With the guarantee off, nothing would have been returned."}
            </p>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-ink-400">
                  <th className="pb-1.5 font-medium">Action</th>
                  <th className="pb-1.5 font-medium">Jobs</th>
                  <th className="pb-1.5 font-medium">Typical</th>
                  <th className="pb-1.5 font-medium">90th pct.</th>
                </tr>
              </thead>
              <tbody>
                {summary.byAction.map((line) => (
                  <tr key={line.action} className="border-t border-ink-100">
                    <td className="py-1.5 pr-3 text-ink-800">{ACTION_LABELS[line.action] ?? line.action}</td>
                    <td className="py-1.5 pr-3 tabular-nums text-ink-600">{line.checks}</td>
                    <td className={`py-1.5 pr-3 tabular-nums ${line.p50 > rule.tolerancePct ? "font-semibold text-red-600" : "text-ink-600"}`}>
                      {signedPct(line.p50)}
                    </td>
                    <td className="py-1.5 tabular-nums text-ink-600">{signedPct(line.p90)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-ink-400">
              A typical job above the tolerance (red) means that action&apos;s price is off: check its cost window and
              model rate under Price estimation. An alert is raised when that happens.
            </p>
          </>
        )}
      </div>
    </Section>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="space-y-0.5">
      <div className="text-xs text-ink-500">{label}</div>
      <div className="text-lg font-semibold tabular-nums text-ink-900">{value}</div>
      {note ? <div className="text-xs text-ink-400">{note}</div> : null}
    </div>
  );
}

function signedPct(pct: number): string {
  const rounded = Math.round(pct);
  return `${rounded > 0 ? "+" : ""}${rounded}%`;
}
