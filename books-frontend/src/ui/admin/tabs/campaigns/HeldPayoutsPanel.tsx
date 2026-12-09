"use client";

/**
 * The decision queue: payouts a rule's approval step, a limit, a budget or a
 * failed delivery stopped, waiting on a human.
 *
 * Releasing pays regardless of the limit that held it. That's deliberate — the
 * limits exist to make an operator look, not to decide for them — and the copy
 * says so, because a queue whose buttons an operator doesn't trust is a queue
 * that grows forever.
 *
 * Loaded on mount and refreshed after every decision rather than polled: an
 * operator working the queue is the only thing that changes it, and stale rows
 * would let two admins pay the same reward twice (the backend is idempotent, but
 * the confusion isn't worth it).
 */
import { useCallback, useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "../../../components/Button";
import { InfoHint } from "../../../components/InfoHint";
import { useAppConfigStore } from "../../../../state/appConfigStore";
import { useAdminAccess } from "../../../../state/adminAccessStore";
import type { HeldRedemptionView } from "../../../../core/config/campaigns";
import { fmtMoney } from "../products/parts";
import { adminConfirm } from "../../ConfirmDialog";

export function HeldPayoutsPanel({ currency }: { currency: string }) {
  const canDangerous = useAdminAccess((s) => s.can("dangerous"));
  const loadHeld = useAppConfigStore((s) => s.loadHeldRedemptions);
  const resolve = useAppConfigStore((s) => s.resolveHeldRedemption);
  const [held, setHeld] = useState<HeldRedemptionView[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const headingId = useId();

  const refresh = useCallback(() => {
    void loadHeld()
      .then(setHeld)
      .catch(() => setHeld([]))
      .finally(() => setLoaded(true));
  }, [loadHeld]);

  useEffect(refresh, [refresh]);

  // Nothing to decide is the normal state, and an empty panel is noise.
  if (!loaded || held.length === 0) return null;

  const act = async (row: HeldRedemptionView, verdict: "release" | "void") => {
    if (
      verdict === "void" &&
      !(await adminConfirm({ message: `Void "${row.summary}"? It will never be paid. This cannot be undone.`, confirmLabel: "Void", danger: true }))
    ) {
      return;
    }
    setBusy(row.id);
    try {
      await resolve(row.id, verdict);
      toast.success(verdict === "release" ? "Payout delivered." : "Payout voided.");
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update this payout.");
      refresh();
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-3 rounded-2xl border border-accent-200 bg-accent-50/50 p-4"
    >
      <div className="flex items-center gap-1.5">
        <h3 id={headingId} className="text-sm font-semibold text-ink-900">
          {held.length === 1 ? "1 payout is waiting for you" : `${held.length} payouts are waiting for you`}
        </h3>
        <InfoHint title="Held payouts">
          Payouts stopped by an approval step, a limit, the daily budget, or a failed delivery. Releasing pays
          regardless of the limit that held it — the limits exist to make you look, not to decide for you.
        </InfoHint>
      </div>
      <ul className="divide-y divide-accent-100 overflow-hidden rounded-xl border border-accent-100 bg-white">
        {held.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-ink-800">
                <span className="font-semibold">{row.summary}</span>{" "}
                <span className="text-ink-500">to {row.email ?? row.uid.slice(0, 10)}</span>
              </p>
              <p className="text-xs text-ink-500">
                {row.campaignName} · {row.unlocks} ·{" "}
                <span className="tabular-nums">{fmtMoney(row.cost, currency)}</span> ·{" "}
                {new Date(row.createdAt).toLocaleDateString()}
              </p>
              {row.note && <p className="mt-0.5 text-xs text-accent-900">{row.note}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {canDangerous ? (
                <>
                  <Button
                    type="button"
                    size="xs"
                    variant="dark"
                    loading={busy === row.id}
                    onClick={() => void act(row, "release")}
                  >
                    Pay out
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={busy === row.id}
                    onClick={() => void act(row, "void")}
                  >
                    Void
                  </Button>
                </>
              ) : (
                <span className="text-xs text-ink-500">Owner action</span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
