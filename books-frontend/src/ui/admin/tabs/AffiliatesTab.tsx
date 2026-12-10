"use client";

/**
 * Admin editor for the **affiliate program** (Rewardful).
 *
 * Deliberately small, because almost nothing about an affiliate program belongs
 * here. Rates, caps, refund windows, payouts and the affiliate accounts
 * themselves live in Rewardful, and a second set of controls for them would just
 * be a second source of truth. This tab owns exactly two things:
 *
 *   1. **The master switch.** Off means we never stamp attribution onto a Stripe
 *      customer, so no commission can be created at all.
 *   2. **The scope map** — which purchase kinds each campaign (or a named
 *      affiliate) may earn on. Rewardful has one rate per campaign and no notion
 *      of our catalog, so this is the one rule it can't express: a printed book
 *      carries production and shipping cost, a digital edition is nearly pure
 *      margin, and Sparks are metered AI spend.
 *
 * Everything else on the page is read-only: the campaign terms as Rewardful
 * reports them, and a setup checklist. Live commission numbers are in
 * Analysis → Affiliates.
 *
 * Layout: ProgramBar (master switch + Sync) → setup checklist (prominent only
 * while something is failing; a folded "All set" line otherwise) → the scope
 * map as a campaigns × kinds matrix → per-affiliate exceptions, folded, with
 * the same columns so the two tables read alike.
 */
import { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, Loader2, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../components/Button";
import { useAppConfigStore } from "../../../state/appConfigStore";
import {
  COMMISSIONABLE_KINDS,
  KIND_LABELS,
  rewardfulCampaignUrl,
  scopeFor,
  type AffiliateCampaign,
  type AffiliateConfig,
  type AffiliateOverview,
  type CommissionableKind,
} from "../../../core/config/affiliates";
import { fmtMoney, fmtRelative } from "../analysis/format";
import { cn } from "../../lib/cn";
import { useReadOnly } from "../../components/ReadOnlyContext";
import { AdminSaveBar } from "../AdminPageHeader";
import { FormSection, FormStack, MoreOptions, Notice, ProgramBar, StatusBadge } from "./marketing/editorKit";

/** One checkbox per commissionable kind — a row of the scope matrix. */
function KindCells({
  selected,
  onChange,
  disabled,
  rowLabel,
}: {
  selected: CommissionableKind[];
  onChange: (kinds: CommissionableKind[]) => void;
  disabled?: boolean;
  /** For the accessible name: "Spark packs for Summer campaign". */
  rowLabel: string;
}) {
  return (
    <>
      {COMMISSIONABLE_KINDS.map((kind) => {
        const on = selected.includes(kind);
        return (
          <td key={kind} className="px-2 py-2.5 text-center align-top">
            <label className="inline-flex items-center justify-center pointer-coarse:size-11">
              <input
                type="checkbox"
                checked={on}
                disabled={disabled}
                onChange={() => onChange(on ? selected.filter((k) => k !== kind) : [...selected, kind])}
                aria-label={`${KIND_LABELS[kind]} for ${rowLabel}`}
                className="size-4 rounded border-ink-300 text-brand-600 focus:ring-brand-400 disabled:cursor-not-allowed disabled:opacity-50"
              />
            </label>
          </td>
        );
      })}
    </>
  );
}

/** Column headers shared by both matrices. */
function KindHeaders() {
  return (
    <>
      {COMMISSIONABLE_KINDS.map((kind) => (
        <th key={kind} scope="col" className="px-2 py-2 text-center text-xs font-medium text-ink-500">
          {KIND_LABELS[kind]}
        </th>
      ))}
    </>
  );
}

/** One line of the setup checklist. */
function CheckLine({ ok, label, hint }: { ok: boolean; label: string; hint?: string }) {
  return (
    <li className="flex items-start gap-2">
      {ok ? (
        <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success-600" />
      ) : (
        <X aria-hidden className="mt-0.5 size-4 shrink-0 text-danger-500" />
      )}
      <div className="min-w-0">
        <p className={cn("text-sm font-medium", ok ? "text-ink-700" : "text-ink-900")}>
          {label}
          <span className="sr-only">{ok ? " (passing)" : " (failing)"}</span>
        </p>
        {hint && <p className="break-words text-xs leading-relaxed text-ink-500">{hint}</p>}
      </div>
    </li>
  );
}
/** The campaign's own terms, as Rewardful reports them — read-only on purpose. */
function campaignTerms(c: AffiliateOverview["campaigns"][number]): string {
  const rate =
    c.rewardType === "amount"
      ? fmtMoney((c.commissionAmountCents ?? 0) / 100, c.commissionAmountCurrency)
      : `${c.commissionPercent ?? 0}%`;
  const parts = [`${rate} per sale`];
  if (c.maxCommissions) parts.push(`first ${c.maxCommissions} payment(s)`);
  else if (c.maxCommissionPeriodMonths) parts.push(`${c.maxCommissionPeriodMonths} months`);
  else parts.push("recurring, uncapped");
  if (c.daysUntilCommissionsAreDue != null) parts.push(`${c.daysUntilCommissionsAreDue}d hold`);
  if (c.minimumPayoutCents) {
    parts.push(`min payout ${fmtMoney(c.minimumPayoutCents / 100, c.minimumPayoutCurrency)}`);
  }
  return parts.join(" · ");
}

export function AffiliatesTab() {
  const readOnly = useReadOnly();
  const loadOverview = useAppConfigStore((s) => s.loadAffiliateOverview);
  const saveConfig = useAppConfigStore((s) => s.saveAffiliateConfig);
  const sync = useAppConfigStore((s) => s.syncAffiliates);

  const [overview, setOverview] = useState<AffiliateOverview | null>(null);
  const [draft, setDraft] = useState<AffiliateConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const refresh = useCallback(
    async (ping = false) => {
      setLoading(true);
      try {
        const next = await loadOverview(ping);
        setOverview(next);
        setDraft(next.config);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not load the affiliate program.");
      } finally {
        setLoading(false);
      }
    },
    [loadOverview],
  );

  useEffect(() => {
    void refresh(true);
  }, [refresh]);

  if (loading && !draft) {
    return (
      <div className="flex items-center gap-2 py-10 text-sm text-ink-400">
        <Loader2 className="size-4 animate-spin" /> Loading affiliate program…
      </div>
    );
  }
  if (!draft || !overview) return null;

  const readiness = overview.readiness;
  const dirty = JSON.stringify(draft) !== JSON.stringify(overview.config);
  // Campaigns we've scoped that Rewardful no longer reports — usually a campaign
  // renamed/recreated upstream, which would silently earn nothing.
  const orphanScopes = draft.campaigns.filter((c) => !overview.campaigns.some((m) => m.id === c.id));
  const checks = [
    {
      ok: readiness.apiConfigured,
      label: "API secret configured",
      hint: "REWARDFUL_API_SECRET in Secret Manager (yarn setSecrets).",
    },
    {
      ok: readiness.apiReachable !== false && readiness.apiConfigured,
      label: "Rewardful reachable",
      hint: readiness.apiError ?? "Verified against the campaigns endpoint on load.",
    },
    {
      ok: readiness.webhookConfigured,
      label: "Webhook token set",
      hint: overview.webhook.configured
        ? `Register: ${overview.webhook.url}`
        : "REWARDFUL_WEBHOOK_TOKEN is unset — the webhook endpoint refuses every delivery.",
    },
    {
      ok: readiness.liveEnv,
      label: "Stripe in live mode",
      hint: "Rewardful ignores Stripe test-mode events, so attribution is inert in sandbox.",
    },
  ];
  const failing = checks.filter((c) => !c.ok).length;
  const overrideCount = Object.keys(draft.affiliateOverrides).length;
  const checklist = (
    <ul className="grid gap-3 sm:grid-cols-2">
      {checks.map((c) => (
        <CheckLine key={c.label} ok={c.ok} label={c.label} hint={c.hint} />
      ))}
    </ul>
  );

  function setCampaignKinds(id: string, label: string, kinds: CommissionableKind[]) {
    setDraft((prev) => {
      if (!prev) return prev;
      const existing = prev.campaigns.find((c) => c.id === id);
      const campaigns: AffiliateCampaign[] = existing
        ? prev.campaigns.map((c) => (c.id === id ? { ...c, label, kinds } : c))
        : [...prev.campaigns, { id, label, kinds }];
      return { ...prev, campaigns };
    });
  }

  function setOverrideKinds(affiliateId: string, kinds: CommissionableKind[] | null) {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = { ...prev.affiliateOverrides };
      if (kinds === null) delete next[affiliateId];
      else next[affiliateId] = kinds;
      return { ...prev, affiliateOverrides: next };
    });
  }

  async function onSave() {
    setBusy(true);
    try {
      await saveConfig(draft!);
      await refresh();
      toast.success("Affiliate program saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  async function onSync() {
    setSyncing(true);
    try {
      const status = await sync();
      toast.success(
        `Synced ${status.commissions} commission(s) across ${status.partners} affiliate(s).`,
      );
      await refresh(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sync failed.");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="space-y-6">
      <ProgramBar
        name="Affiliate commissions"
        enabled={draft.enabled}
        onChange={readOnly ? undefined : (enabled) => setDraft({ ...draft, enabled })}
        onText="Referrals are written onto Stripe customers, so in-scope purchases earn commission in Rewardful."
        offText="No referral is written onto a Stripe customer, so nothing can earn — the safest way to pause without touching Rewardful."
        actions={
          <>
            <span className="text-xs text-ink-500">
              Last sync {fmtRelative(overview.sync.lastOkAt)}
            </span>
            {!readOnly && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => void onSync()}
                loading={syncing}
                disabled={syncing || !readiness.apiConfigured}
                leftIcon={<RefreshCw aria-hidden className="size-3.5" />}
              >
                Sync now
              </Button>
            )}
          </>
        }
      />
      {overview.sync.lastError && (
        <Notice tone="warning" title="Last sync failed">
          {overview.sync.lastError}
        </Notice>
      )}

      <FormStack>
        {failing > 0 ? (
          <FormSection
            title="Finish setup"
            description="Every line has to pass before a single commission can be created."
          >
            <Notice tone="warning">
              {failing} of {checks.length} checks failing — no commission can be created yet.
            </Notice>
            {checklist}
          </FormSection>
        ) : (
          <MoreOptions label="Setup: all set" description="API secret, Rewardful connection, webhook and live mode all pass.">
            {checklist}
          </MoreOptions>
        )}

        <FormSection
          title="What each campaign earns on"
          description="Tick the purchases a Rewardful campaign may earn commission on. Nothing ticked earns nothing."
          help="Rewardful applies one rate per campaign and knows nothing about our catalog. Anything out of scope is stamped as non-commissionable before the charge, so a print campaign never earns on Spark packs. Rates, refund windows, payout thresholds and the affiliates themselves are managed in Rewardful; live numbers are under Analysis → Affiliates."
        >
          {overview.campaigns.length === 0 && orphanScopes.length === 0 ? (
            <p className="text-sm text-ink-500">
              No campaigns mirrored yet. Create them in Rewardful, then press “Sync now”.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-ink-100 bg-white">
              <table className="w-full min-w-[40rem] text-sm">
                <thead className="border-b border-ink-100 bg-ink-50/50">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-left text-xs font-medium text-ink-500">
                      Campaign
                    </th>
                    <KindHeaders />
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {overview.campaigns.map((c) => {
                    const kinds = draft.campaigns.find((x) => x.id === c.id)?.kinds ?? [];
                    const name = c.name || c.id;
                    return (
                      <tr key={c.id}>
                        <th scope="row" className="px-3 py-2.5 text-left align-top font-normal">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-ink-900">{name}</span>
                            {c.isDefault && <StatusBadge tone="draft" label="Default" />}
                            <a
                              href={rewardfulCampaignUrl(c.id)}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`Open ${name} in Rewardful`}
                              className="inline-flex items-center gap-1 rounded-xl text-xs text-brand-600 hover:underline focus-visible:outline-2 focus-visible:outline-brand-400 pointer-coarse:min-h-11"
                            >
                              Rewardful <ExternalLink aria-hidden className="size-3" />
                            </a>
                          </div>
                          <p className="mt-0.5 text-xs text-ink-400">{campaignTerms(c)}</p>
                          {kinds.length === 0 && (
                            <p className="mt-0.5 text-xs text-accent-700">
                              Nothing selected — affiliates in this campaign earn nothing.
                            </p>
                          )}
                        </th>
                        <KindCells
                          selected={kinds}
                          onChange={(next) => setCampaignKinds(c.id, c.name, next)}
                          disabled={readOnly}
                          rowLabel={name}
                        />
                      </tr>
                    );
                  })}
                  {/* Scoped campaigns Rewardful no longer reports, listed so they can be cleared. */}
                  {orphanScopes.map((c) => (
                    <tr key={c.id} className="bg-accent-50/40">
                      <th scope="row" className="px-3 py-2.5 text-left align-top font-normal">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-ink-700">{c.label || c.id}</span>
                          <StatusBadge tone="warning" label="Not in Rewardful" />
                        </div>
                      </th>
                      <KindCells
                        selected={c.kinds}
                        onChange={(next) => setCampaignKinds(c.id, c.label, next)}
                        disabled={readOnly}
                        rowLabel={c.label || c.id}
                      />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {orphanScopes.length > 0 && (
            <Notice tone="warning">
              {orphanScopes.length} scoped campaign(s) no longer exist in Rewardful (
              {orphanScopes.map((c) => c.label || c.id).join(", ")}). They can never match a referral —
              remove them by clearing their kinds, or re-sync if this looks wrong.
            </Notice>
          )}
        </FormSection>

        <MoreOptions
          label="Per-affiliate exceptions"
          description="Give one affiliate a different scope from their campaign — for a one-off deal."
          activeCount={overrideCount}
          defaultOpen={overrideCount > 0}
        >
          {overview.partners.length === 0 ? (
            <p className="text-sm text-ink-500">No affiliates yet.</p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-ink-100 bg-white">
              <table className="w-full min-w-[44rem] text-sm">
                <thead className="border-b border-ink-100 bg-ink-50/50">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-left text-xs font-medium text-ink-500">
                      Affiliate
                    </th>
                    <KindHeaders />
                    <th scope="col" className="px-3 py-2 text-right text-xs font-medium text-ink-500">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {overview.partners.map((p) => {
                    const override = draft.affiliateOverrides[p.id];
                    const effective = scopeFor(draft, { affiliateId: p.id, campaignId: p.campaignId });
                    const name = p.name || p.email || p.id;
                    return (
                      <tr key={p.id}>
                        <th scope="row" className="px-3 py-2.5 text-left align-top font-normal">
                          <span className="block font-medium text-ink-900">{name}</span>
                          <span className="block text-xs text-ink-400">
                            {p.campaignName ?? "no campaign"} · {override ? "custom scope" : "campaign scope"}
                          </span>
                        </th>
                        {/* Without an override the row shows the inherited scope, locked. */}
                        <KindCells
                          selected={override ?? effective}
                          onChange={(k) => setOverrideKinds(p.id, k)}
                          disabled={readOnly || !override}
                          rowLabel={name}
                        />
                        <td className="px-3 py-2.5 text-right align-top">
                          {!readOnly && (
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={() => setOverrideKinds(p.id, override ? null : effective)}
                            >
                              {override ? "Use campaign" : "Override"}
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </MoreOptions>
      </FormStack>

      {!readOnly && (
        <AdminSaveBar
          dirty={dirty}
          saving={busy}
          onSave={() => void onSave()}
          onDiscard={() => setDraft(overview.config)}
          saveLabel="Save affiliate program"
        />
      )}
    </div>
  );
}
