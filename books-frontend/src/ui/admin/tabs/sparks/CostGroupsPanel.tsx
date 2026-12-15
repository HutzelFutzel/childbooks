"use client";

/**
 * The cost window, one row per group the estimator prices from, with the tools
 * to clean it: a group polluted by a runaway render or by costs from before a
 * price change would otherwise lift its price until those samples age out.
 * Every prune shows how many renders it removes before it runs.
 */
import { useState } from "react";
import { IMAGE_ACTIONS } from "../../../../core/ai/actions";
import { OUTLIER_FACTOR, type CostGroupHealth } from "../../../../core/billing/priceBacktest";
import { pruneCostSamples, type CostPrune, type ImageCostStats } from "../../../../core/config/imageCostStats";
import { pruneCostWindow } from "../../../../platform/priceChecks";
import { Button } from "../../../components/Button";
import { Input } from "../../../components/Input";
import { adminConfirm } from "../../ConfirmDialog";
import { fmtMoney } from "../products/parts";

export function CostGroupsPanel({
  health,
  stats,
  baseCurrency,
}: {
  health: CostGroupHealth[];
  stats: ImageCostStats;
  baseCurrency: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [before, setBefore] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const flagged = health.reduce((n, g) => n + g.outliers, 0);

  const run = async (g: CostGroupHealth, prune: Omit<CostPrune, "keys">, what: string) => {
    const preview = pruneCostSamples(stats, { ...prune, keys: g.keys }).removed;
    if (preview === 0) {
      setNote({ text: "Nothing to remove there." });
      return;
    }
    const ok = await adminConfirm({
      title: "Prune the cost window?",
      message: `${what} removes ${preview} of ${g.stored} stored renders from “${g.label}”. Prices of this group are estimated again from what is left; the renders can't be restored.`,
      confirmLabel: `Remove ${preview}`,
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    setNote(null);
    try {
      const { removed } = await pruneCostWindow({ ...prune, keys: g.keys });
      setNote({ text: `Removed ${removed} render${removed === 1 ? "" : "s"}.` });
      setOpen(null);
    } catch (err) {
      setNote({ text: (err as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="rounded-lg ring-1 ring-inset ring-ink-100">
      <summary className="cursor-pointer px-3 py-2 text-2xs font-semibold uppercase tracking-wide text-ink-500">
        Cost groups ({health.length}){flagged > 0 ? ` · ${flagged} outlier${flagged === 1 ? "" : "s"}` : ""}
      </summary>
      <div className="space-y-2 overflow-x-auto px-3 pb-3">
        <p className="text-xs text-ink-400">
          An outlier costs more than {OUTLIER_FACTOR}× its group’s median. One can lift a price for weeks under the
          plain mean; drop it here, or cap it with “Mean, outliers capped”.
        </p>
        {note && <p className={`text-xs ${note.error ? "text-danger-700" : "text-success-700"}`}>{note.text}</p>}
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-ink-400">
              <th className="py-1 font-medium">Action</th>
              <th className="py-1 font-medium">Setup</th>
              <th className="py-1 font-medium">Usable / stored</th>
              <th className="py-1 font-medium">Median · max</th>
              <th className="py-1 font-medium">Latest</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody>
            {health.map((g) => {
              const id = `${g.action}|${g.tier}|${g.label}`;
              return [
                <tr key={id} className="border-t border-ink-100">
                  <td className="py-1 pr-3 text-ink-700">{IMAGE_ACTIONS.find((a) => a.id === g.action)?.label ?? g.action}</td>
                  <td className="py-1 pr-3 font-mono text-xs text-ink-600">{g.label}</td>
                  <td className="py-1 pr-3 tabular-nums">
                    <span className={g.enough ? "text-success-700" : "text-accent-700"}>{g.usable}</span>
                    <span className="text-ink-400"> / {g.stored}</span>
                    {!g.enough && <span className="text-ink-400"> · borrows</span>}
                  </td>
                  <td className="py-1 pr-3 tabular-nums text-ink-600">
                    {g.usable > 0 ? (
                      <>
                        {fmtMoney(g.medianUsd, baseCurrency)} · {fmtMoney(g.maxUsd, baseCurrency)}
                        {g.outliers > 0 && (
                          <span className="ml-1.5 rounded-full bg-accent-50 px-1.5 py-0.5 text-accent-700">
                            {g.outliers} outlier{g.outliers === 1 ? "" : "s"}
                          </span>
                        )}
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="py-1 pr-3 text-ink-500">{g.latestAt ? new Date(g.latestAt).toLocaleDateString() : "—"}</td>
                  <td className="py-1 text-right">
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-expanded={open === id}
                      onClick={() => setOpen(open === id ? null : id)}
                    >
                      Prune…
                    </Button>
                  </td>
                </tr>,
                open === id ? (
                  <tr key={`${id}:prune`} className="bg-ink-50/60">
                    <td colSpan={6} className="px-2 py-2">
                      <div className="flex flex-wrap items-end gap-2">
                        {g.outliers > 0 && (
                          <Button
                            variant="secondary"
                            size="xs"
                            disabled={busy}
                            onClick={() =>
                              void run(
                                g,
                                { aboveUsd: g.medianUsd * OUTLIER_FACTOR },
                                `Dropping renders above ${fmtMoney(g.medianUsd * OUTLIER_FACTOR, baseCurrency)}`,
                              )
                            }
                          >
                            Drop outliers
                          </Button>
                        )}
                        <label className="flex items-center gap-1.5 text-xs text-ink-600">
                          Measured before
                          <Input type="date" value={before} onChange={(e) => setBefore(e.target.value)} />
                        </label>
                        <Button
                          variant="secondary"
                          size="xs"
                          disabled={busy || !before}
                          onClick={() =>
                            void run(g, { before: new Date(`${before}T00:00:00`).getTime() }, `Dropping renders before ${before}`)
                          }
                        >
                          Drop older
                        </Button>
                        <Button variant="ghost" size="xs" disabled={busy} onClick={() => void run(g, {}, "Clearing the group")}>
                          Clear group
                        </Button>
                      </div>
                    </td>
                  </tr>
                ) : null,
              ];
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}
