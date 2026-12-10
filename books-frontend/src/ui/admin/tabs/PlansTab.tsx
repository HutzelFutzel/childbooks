"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2, RefreshCw, Check, AlertCircle } from "lucide-react";
import { Button } from "../../components/Button";
import { Field, Input, Textarea } from "../../components/Input";
import { Select } from "../../components/Select";
import { Toggle } from "../../components/Toggle";
import { cn } from "../../lib/cn";
import { PlanInUseError, useAppConfigStore } from "../../../state/appConfigStore";
import { adminConfirm } from "../ConfirmDialog";
import { useAdminHealth } from "../../../state/adminHealthStore";
import {
  BILLING_ENVS,
  BILLING_INTERVALS,
  createDefaultPlan,
  planTaxBehavior,
  planTaxDrift,
  type BillingEnv,
  type PlanDefinition,
  type PlanStatus,
} from "../../../core/config/plans";
import type { SparksConfig } from "../../../core/config/sparks";
import {
  effectiveMarkup,
  grantLiabilityUsd,
  planSparkEconomics,
  worstActionMultiplier,
} from "../../../core/config/economics";
import { planDiscountImpact } from "../../../core/config/discountImpact";
import { computeMargin } from "../../../core/config/productMath";
import type {
  CurrencyCode,
  PricingSettings,
  ProductDefinition,
} from "../../../core/config/products";
import { IMAGE_ACTIONS } from "../../../core/ai/actions";
import { FEATURES, featureGated } from "../../../core/config/features";
import { QUOTAS } from "../../../core/config/quotas";
import { useAdminTab } from "../adminTabStore";
import { Grid, ImpactNote, NumberField, Section, TabIntro, TextField, EditorTabs, fmtMoney } from "./products/parts";
import { useUrlState } from "../useUrlState";
import { MissingCurrencyNote, useRequiredCurrencies } from "../CurrencyCoverage";
import { planPriceGaps } from "../../../core/config/currencyCoverage";

const STATUSES: { value: PlanStatus; label: string }[] = [
  { value: "draft", label: "Draft (hidden)" },
  { value: "active", label: "Active (live)" },
  { value: "retired", label: "Retired (hidden, subs kept)" },
];

const toList = (v: string): string[] => v.split(",").map((s) => s.trim()).filter(Boolean);
const fromList = (v: string[]): string => v.join(", ");

/**
 * Editor for **subscription plans**, synced to Stripe. The admin owns the
 * presentation, entitlements and the monthly Spark grant; saving a plan creates
 * or updates its Stripe Product + Prices. Editing an amount mints a new Stripe
 * Price and archives the old one (existing subscribers keep theirs).
 */
export function PlansTab() {
  const loadAdminPlans = useAppConfigStore((s) => s.loadAdminPlans);
  const loadAdminProducts = useAppConfigStore((s) => s.loadAdminProducts);
  const savePlan = useAppConfigStore((s) => s.savePlan);
  const deletePlanById = useAppConfigStore((s) => s.deletePlanById);
  const syncPlans = useAppConfigStore((s) => s.syncPlans);
  const currencies = useRequiredCurrencies();
  const pricingSettings = useAppConfigStore((s) => s.pricingSettings);
  const savePricingSettings = useAppConfigStore((s) => s.savePricingSettings);
  const sparksConfig = useAppConfigStore((s) => s.sparks);
  const runtime = useAdminHealth((s) => s.runtime);
  const loadRuntime = useAdminHealth((s) => s.loadRuntime);
  const openCatalog = useAdminTab((s) => s.openCatalog);

  const [plans, setPlans] = useState<PlanDefinition[]>([]);
  const [products, setProducts] = useState<ProductDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingEnv, setSyncingEnv] = useState<BillingEnv | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!runtime) void loadRuntime();
  }, [runtime, loadRuntime]);

  useEffect(() => {
    void (async () => {
      try {
        const config = await loadAdminPlans();
        setPlans(config.plans);
        setSelectedId((id) => id ?? config.plans[0]?.id ?? null);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not load plans.");
      } finally {
        setLoading(false);
      }
    })();
    // Full product definitions (incl. cost) for the break-even discount check.
    void loadAdminProducts()
      .then((config) => setProducts(config.products))
      .catch(() => {
        /* the impact panel just skips the discount check */
      });
  }, [loadAdminPlans, loadAdminProducts]);

  // After a failed save or sync: part of it may have reached Stripe and been
  // saved, so show what the server now has rather than the stale copy.
  const reloadPlans = async () => {
    try {
      setPlans((await loadAdminPlans()).plans);
    } catch {
      // Keep what's shown; the error was already reported.
    }
  };

  const update = (id: string, patch: Partial<PlanDefinition>) => {
    setPlans((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const addPlan = () => {
    const p = createDefaultPlan({ sortOrder: plans.length });
    setPlans((ps) => [...ps, p]);
    setSelectedId(p.id);
  };

  const onSave = async (
    plan: PlanDefinition,
    memberEbook: Record<string, number> | null,
    memberChanged: boolean,
  ) => {
    setSavingId(plan.id);
    try {
      const synced = await savePlan(plan);
      setPlans((ps) => ps.map((p) => (p.id === synced.id ? synced : p)));
      // The plan's member ebook price lives on the shared pricingSettings doc
      // (so the storefront + server quote read one source). Persist it here so
      // the plan editor is the single place to define everything a plan gives.
      if (memberChanged) {
        const cur = pricingSettings;
        const planPrices = { ...cur.ebook.planPrices };
        if (memberEbook) planPrices[plan.id] = memberEbook;
        else delete planPrices[plan.id];
        await savePricingSettings({ ...cur, ebook: { ...cur.ebook, planPrices } });
      }
      toast.success("Plan saved & synced to Stripe.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save plan.");
      await reloadPlans();
    } finally {
      setSavingId(null);
    }
  };

  const onDelete = async (plan: PlanDefinition) => {
    const name = plan.presentation.name || plan.id;
    const ok = await adminConfirm({
      title: `Delete "${name}"?`,
      message:
        "The plan is removed for good and its Stripe products and prices are archived in sandbox and live.\n\n" +
        "A plan anyone has ever subscribed to can't be deleted: set it to \"Retired (hidden, subs kept)\" instead, " +
        "so it leaves the storefront and existing subscribers keep it.",
      confirmLabel: "Delete plan",
      danger: true,
    });
    if (!ok) return;
    try {
      const config = await deletePlanById(plan.id);
      setPlans(config.plans);
      setSelectedId((current) => {
        if (current !== plan.id) return current;
        return config.plans[0]?.id ?? null;
      });
      toast.success("Plan removed.");
    } catch (err) {
      if (err instanceof PlanInUseError) {
        // The server's refusal says why; offer the way out it points to.
        const retire = await adminConfirm({
          title: `"${name}" can't be deleted`,
          message: err.message,
          confirmLabel: plan.status === "retired" ? "OK" : "Set to Retired",
          cancelLabel: "Close",
        });
        if (retire && plan.status !== "retired") {
          update(plan.id, { status: "retired" });
          toast.info("Status set to Retired. Save the plan to apply it.");
        }
        return;
      }
      toast.error(err instanceof Error ? err.message : "Could not remove plan.");
    }
  };

  // Sandbox and live are separate Stripe ledgers, so each needs its own prices
  // — this can (and for live, must) run before that env is the active one, the
  // same "prove it before you switch" pattern as the Products tab's per-env
  // Verify buttons. That's what lets you create live prices for the go-live
  // readiness check without ever flipping the sandbox↔live toggle.
  const onSync = async (env: BillingEnv) => {
    setSyncingEnv(env);
    try {
      const config = await syncPlans(env);
      setPlans(config.plans);
      toast.success(`All plans re-synced to ${env} Stripe.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not sync.");
      await reloadPlans();
    } finally {
      setSyncingEnv(null);
    }
  };

  if (loading) return <p className="text-sm text-ink-400">Loading plans…</p>;

  const ordered = plans.slice().sort((a, b) => a.sortOrder - b.sortOrder);
  const selected = ordered.find((p) => p.id === selectedId) ?? ordered[0] ?? null;

  return (
    <div className="space-y-4">
      <TabIntro
        links={[
          { label: "Digital edition", onClick: () => openCatalog("ebook") },
          { label: "Spark packs", onClick: () => openCatalog("packs") },
        ]}
      />

      <div className="flex flex-wrap items-center justify-end gap-2">
        {BILLING_ENVS.map((env) => (
          <Button
            key={env}
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw className="size-3.5" />}
            loading={syncingEnv === env}
            disabled={syncingEnv != null && syncingEnv !== env}
            title={`Reconcile every plan's Stripe product + prices against ${env}, regardless of which environment is currently active.`}
            onClick={() => onSync(env)}
          >
            Sync {env}
            {runtime?.env === env ? " · active" : ""}
          </Button>
        ))}
        <Button size="sm" leftIcon={<Plus className="size-3.5" />} onClick={addPlan}>
          New plan
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <ul className="space-y-0.5">
          {ordered.map((plan) => (
            <li key={plan.id}>
              <button
                type="button"
                onClick={() => setSelectedId(plan.id)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition",
                  plan.id === selected?.id ? "bg-ink-100 text-ink-900" : "text-ink-600 hover:bg-ink-50",
                )}
              >
                <span className="min-w-0 flex-1 truncate font-medium">
                  {plan.presentation.name || "Untitled"}
                </span>
                {plan.isFree ? (
                  <span className="text-2xs text-ink-400">Free</span>
                ) : Object.keys(billingGaps(plan, currencies)).length > 0 ? (
                  <AlertCircle
                    className="size-4 shrink-0 text-danger-600"
                    aria-label="Prices missing in a currency"
                  />
                ) : planTaxDrift(plan, pricingSettings).length > 0 ? (
                  <span
                    className="size-1.5 shrink-0 rounded-full bg-accent-400"
                    title="Tax behavior changed: sync to update the Stripe prices"
                  />
                ) : plan.billing.stripeProductId ? (
                  <span className="size-1.5 shrink-0 rounded-full bg-success-500" title="Synced" />
                ) : (
                  <span className="size-1.5 shrink-0 rounded-full bg-accent-400" title="Not synced" />
                )}
              </button>
            </li>
          ))}
        </ul>

        {selected ? (
          <PlanCard
            key={selected.id}
            plan={selected}
            allPlans={plans}
            currencies={currencies}
            saving={savingId === selected.id}
            sparksConfig={sparksConfig}
            pricingSettings={pricingSettings}
            products={products}
            onChange={(patch) => update(selected.id, patch)}
            onSave={(memberEbook, memberChanged) => onSave(selected, memberEbook, memberChanged)}
            onDelete={() => onDelete(selected)}
          />
        ) : (
          <p className="text-sm text-ink-400">Add a plan to get started.</p>
        )}
      </div>
    </div>
  );
}

function PlanCard({
  plan,
  allPlans,
  currencies,
  saving,
  sparksConfig,
  pricingSettings,
  products,
  onChange,
  onSave,
  onDelete,
}: {
  plan: PlanDefinition;
  allPlans: PlanDefinition[];
  currencies: string[];
  saving: boolean;
  sparksConfig: SparksConfig;
  pricingSettings: PricingSettings;
  products: ProductDefinition[];
  onChange: (patch: Partial<PlanDefinition>) => void;
  onSave: (memberEbook: Record<string, number> | null, memberChanged: boolean) => Promise<void>;
  onDelete: () => void;
}) {
  const ent = plan.entitlements;
  const grant = plan.grant;
  const openCatalog = useAdminTab((s) => s.openCatalog);

  // Member ebook price for THIS plan. `null` ⇒ no override (members pay the
  // regular ebook price). It lives on the shared pricingSettings doc, so it's
  // edited here as local state and persisted alongside the plan on Save.
  const ebook = pricingSettings.ebook;
  const [panel, setPanel] = useUrlState("panel", "overview", ["overview", "perks", "billing", "impact"]);
  const [memberEbook, setMemberEbook] = useState<Record<string, number> | null>(
    () => ebook.planPrices[plan.id] ?? null,
  );
  const [memberDirty, setMemberDirty] = useState(false);
  // Re-sync from the live doc when it changes and we have no local edits.
  useEffect(() => {
    if (!memberDirty) setMemberEbook(ebook.planPrices[plan.id] ?? null);
  }, [ebook, plan.id, memberDirty]);

  const editMember = (next: Record<string, number> | null) => {
    setMemberEbook(next);
    setMemberDirty(true);
  };

  const handleSave = async () => {
    await onSave(memberEbook, memberDirty);
    setMemberDirty(false);
  };

  const setPrice = (currency: string, interval: "month" | "year", amount: number) => {
    const prices = { ...plan.billing.prices };
    const byInterval = { ...(prices[currency] ?? {}) };
    byInterval[interval] = { ...byInterval[interval], amount, stripePriceId: byInterval[interval]?.stripePriceId ?? null, active: true };
    prices[currency] = byInterval;
    onChange({ billing: { ...plan.billing, prices } });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Input
            value={plan.presentation.name}
            onChange={(e) => onChange({ presentation: { ...plan.presentation, name: e.target.value } })}
            className="w-48 font-semibold"
          />
          {plan.isFree && <span className="rounded bg-ink-100 px-1.5 py-0.5 text-2xs font-medium text-ink-600">Free</span>}
          <span className="inline-flex items-center gap-1 text-xs text-ink-400">
            {plan.billing.stripeProductId ? (
              <><Check className="size-3 text-success-500" /> Synced</>
            ) : plan.isFree ? (
              "No billing"
            ) : (
              <><AlertCircle className="size-3 text-accent-500" /> Not synced</>
            )}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Select
            value={plan.status}
            options={STATUSES}
            className="w-44"
            onChange={(e) => onChange({ status: e.target.value as PlanStatus })}
          />
          {!plan.isFree && (
            <Button
              variant="ghost"
              size="sm"
              aria-label="Delete plan"
              leftIcon={<Trash2 className="size-3.5" />}
              onClick={onDelete}
            />
          )}
          <Button size="sm" loading={saving} onClick={handleSave}>Save</Button>
        </div>
      </div>

      <EditorTabs
        items={[
          { id: "overview", label: "Overview" },
          { id: "perks", label: "Perks" },
          { id: "billing", label: "Billing" },
          { id: "impact", label: "Impact" },
        ]}
        value={panel}
        onChange={(id) => setPanel(id as typeof panel)}
      />

      {panel === "overview" && (
        <div className="space-y-4">
          <Grid cols={2}>
            <TextField label="Tagline" value={plan.presentation.tagline ?? ""} onChange={(v) => onChange({ presentation: { ...plan.presentation, tagline: v } })} />
            <NumberField label="Sort order" value={plan.sortOrder} step="1" onChange={(n) => onChange({ sortOrder: n })} />
          </Grid>
          <Field label="Description">
            <Textarea
              rows={2}
              value={plan.presentation.description}
              onChange={(e) => onChange({ presentation: { ...plan.presentation, description: e.target.value } })}
            />
          </Field>
        </div>
      )}

      {panel === "perks" && (
        <div className="space-y-8">
      <Section title="Sparks granted" hint="Sparks delivered on each paid invoice (every renewal). The annual bonus is a one-time reward added on a yearly invoice. Rollover caps carried balance at this multiple of the monthly grant (0 = unlimited).">
        <Grid cols={3}>
          <NumberField label="Monthly Sparks" value={grant.monthlySparks} step="10" suffix="✦" onChange={(n) => onChange({ grant: { ...grant, monthlySparks: n } })} />
          <NumberField label="Annual bonus" value={grant.annualBonusSparks} step="10" suffix="✦" onChange={(n) => onChange({ grant: { ...grant, annualBonusSparks: n } })} />
          <NumberField label="Rollover ×" value={grant.rolloverMultiple} step="1" suffix="×" onChange={(n) => onChange({ grant: { ...grant, rolloverMultiple: n } })} />
        </Grid>
      </Section>

      <Section title="Perks" hint="What this plan unlocks. Print discount is a share of the sticker price, applied in full and adding to any coupon; the business impact below shows which books it would sell below cost. Lists are comma-separated ids.">
        <Grid cols={2}>
          <NumberField label="Print discount" value={ent.printDiscountPct} step="1" suffix="%" onChange={(n) => onChange({ entitlements: { ...ent, printDiscountPct: n } })} />
          <div className="flex items-center gap-2 pt-6">
            <Toggle checked={ent.removeWatermark} onChange={(v) => onChange({ entitlements: { ...ent, removeWatermark: v } })} label="Remove watermark" />
            <span className="text-sm text-ink-600">Remove shared-page watermark</span>
          </div>
        </Grid>
        <Grid cols={2}>
          <TextField label="Formats (product ids)" value={fromList(ent.formats)} onChange={(v) => onChange({ entitlements: { ...ent, formats: toList(v) } })} />
          <TextField label="Layouts" value={fromList(ent.layouts)} onChange={(v) => onChange({ entitlements: { ...ent, layouts: toList(v) } })} />
          <TextField label="Fonts" value={fromList(ent.fonts)} onChange={(v) => onChange({ entitlements: { ...ent, fonts: toList(v) } })} />
        </Grid>
      </Section>

      <Section
        title="Gated features"
        hint="A feature checked on ANY active plan becomes subscriber-gated: only plans that include it may use it (check it on the free plan to give it to everyone). Unchecked everywhere = free for all users."
      >
        <div className="space-y-1.5">
          {FEATURES.map((f) => {
            const on = ent.features.includes(f.id);
            const gatedSomewhere = featureGated(allPlans, f.id);
            return (
              <div key={f.id} className="flex items-start gap-2.5 rounded-lg bg-ink-50/50 p-2.5 ring-1 ring-inset ring-ink-100">
                <Toggle
                  checked={on}
                  onChange={(v) =>
                    onChange({
                      entitlements: {
                        ...ent,
                        features: v ? [...ent.features, f.id] : ent.features.filter((x) => x !== f.id),
                      },
                    })
                  }
                  label={f.label}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium text-ink-800">
                    {f.label}
                    <span
                      className={
                        gatedSomewhere
                          ? "rounded bg-accent-50 px-1.5 py-0.5 text-2xs font-medium text-accent-700"
                          : "rounded bg-success-50 px-1.5 py-0.5 text-2xs font-medium text-success-700"
                      }
                    >
                      {gatedSomewhere ? "gated — only checked plans" : "free for everyone"}
                    </span>
                  </div>
                  <p className="text-xs text-ink-500">{f.description}</p>
                </div>
              </div>
            );
          })}
          {ent.features.filter((id) => !FEATURES.some((f) => f.id === id)).length > 0 && (
            <TextField
              label="Custom feature keys"
              value={fromList(ent.features.filter((id) => !FEATURES.some((f) => f.id === id)))}
              onChange={(v) =>
                onChange({
                  entitlements: {
                    ...ent,
                    features: [...ent.features.filter((id) => FEATURES.some((f) => f.id === id)), ...toList(v)],
                  },
                })
              }
            />
          )}
        </div>
      </Section>

      <Section title="Usage limits" hint="Caps the backend enforces for this plan. Set -1 (or leave at -1) for unlimited. Example: set “AI edits per book” to 2 on the free plan.">
        <Grid cols={2}>
          {QUOTAS.map((q) => (
            <NumberField
              key={q.id}
              label={q.label}
              value={typeof ent.limits[q.id] === "number" ? ent.limits[q.id] : -1}
              step="1"
              min={-1}
              onChange={(n) =>
                onChange({ entitlements: { ...ent, limits: { ...ent.limits, [q.id]: Math.trunc(n) } } })
              }
            />
          ))}
        </Grid>
      </Section>

      {!plan.isFree && (
      <Section
        title="Digital edition for members"
        hint="What members of this plan pay for the ebook — a headline perk. Set it below the regular price, or make it free, to drive subscriptions."
      >
        {!ebook.enabled ? (
          <ImpactNote>
            The digital edition isn&apos;t on sale yet, so member pricing has no effect. Turn it on
            under Catalog → Digital edition first.{" "}
            <button
              type="button"
              onClick={() => openCatalog("ebook")}
              className="font-semibold underline"
            >
              Open the digital edition
            </button>
            .
          </ImpactNote>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <Toggle
                checked={memberEbook != null}
                onChange={(v) =>
                  editMember(v ? Object.fromEntries(currencies.map((c) => [c, 0])) : null)
                }
                label="Special ebook price for this plan"
              />
              <span className="text-sm text-ink-600">
                {memberEbook != null ? "Members get a special price" : "Members pay the regular price"}
              </span>
            </div>
            {memberEbook == null ? (
              <p className="text-2xs text-ink-400">
                Members on this plan buy the digital edition at the regular price
                {currencies.length > 0
                  ? ` (${currencies
                      .map((c) => fmtMoney(ebook.prices[c] ?? 0, c))
                      .join(" · ")})`
                  : ""}
                .
              </p>
            ) : (
              <>
                <Grid cols={4}>
                  {currencies.map((c) => (
                    <NumberField
                      key={c}
                      label={`Member price (${c})`}
                      value={memberEbook[c] ?? 0}
                      step="0.5"
                      suffix={c}
                      onChange={(n) => editMember({ ...memberEbook, [c]: n })}
                    />
                  ))}
                </Grid>
                <ImpactNote>
                  Set a currency to <span className="font-semibold">0</span> to include the digital
                  edition <span className="font-semibold">free</span> with this plan — it&apos;s
                  granted instantly with no checkout. Any amount above 0 is what members pay instead
                  of the regular price ({currencies.map((c) => fmtMoney(ebook.prices[c] ?? 0, c)).join(" · ")}).
                </ImpactNote>
              </>
            )}
          </>
        )}
      </Section>
      )}

      <Section title="Spark discounts" hint="Optional per-action Spark multiplier for subscribers on this plan (e.g. 0.5 = half-price re-rolls). Leave at 1 for no discount.">
        <Grid cols={3}>
          {IMAGE_ACTIONS.map((a) => (
            <NumberField
              key={a.id}
              label={a.label}
              value={plan.actionMultipliers[a.id] ?? 1}
              step="0.1"
              suffix="×"
              onChange={(n) => onChange({ actionMultipliers: { ...plan.actionMultipliers, [a.id]: n } })}
            />
          ))}
        </Grid>
      </Section>
        </div>
      )}

      {panel === "billing" && (
        <div className="space-y-8">
          {plan.isFree ? (
            <p className="text-sm text-ink-500">This plan has no Stripe billing.</p>
          ) : (
            <Section title="Pricing" hint="Editing an amount mints a new Stripe price on save. Price annual at about 10 months so the year is cheaper than monthly. Whether a price includes tax follows the currency's tax behavior in Financial settings.">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-ink-400">
                      <th className="pb-2 font-medium">Currency</th>
                      <th className="pb-2 font-medium">Per month</th>
                      <th className="pb-2 font-medium">Per year</th>
                      <th className="pb-2 font-medium">Tax</th>
                    </tr>
                  </thead>
                  <tbody>
                    {currencies.map((c) => {
                      const byInterval = plan.billing.prices[c] ?? {};
                      const gaps = billingGaps(plan, currencies);
                      return (
                        <tr key={c} className="border-t border-ink-100">
                          <td className="py-2 pr-3 font-medium text-ink-800">{c}</td>
                          <td className="py-2 pr-3">
                            <NumberField
                              label=""
                              value={byInterval.month?.amount ?? 0}
                              step="0.5"
                              suffix={c}
                              invalid={Boolean(gaps.month?.includes(c))}
                              onChange={(n) => setPrice(c, "month", n)}
                            />
                          </td>
                          <td className="py-2">
                            <NumberField
                              label=""
                              value={byInterval.year?.amount ?? 0}
                              step="0.5"
                              suffix={c}
                              invalid={Boolean(gaps.year?.includes(c))}
                              onChange={(n) => setPrice(c, "year", n)}
                            />
                          </td>
                          <td className="py-2 pl-3 text-xs whitespace-nowrap text-ink-500">
                            {planTaxBehavior(pricingSettings, c) === "inclusive" ? "Included" : "Added at checkout"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <MissingCurrencyNote className="mt-3" missing={billingGaps(plan, currencies).month ?? []} what="monthly price" />
              <MissingCurrencyNote className="mt-2" missing={billingGaps(plan, currencies).year ?? []} what="yearly price" />
              <TaxDriftNote plan={plan} pricingSettings={pricingSettings} />
            </Section>
          )}
        </div>
      )}

      {panel === "impact" && (
      <PlanImpact
        plan={plan}
        sparksConfig={sparksConfig}
        pricingSettings={pricingSettings}
        products={products}
      />
      )}
    </div>
  );
}

/**
 * "What this plan means for the business" — a live impact table + warnings
 * under each plan editor, recomputed as the admin types. Advisory only;
 * checkout applies a plan's perks exactly as saved, so this is where an over-generous one gets caught.
 */
function PlanImpact({
  plan,
  sparksConfig,
  pricingSettings,
  products,
}: {
  plan: PlanDefinition;
  sparksConfig: SparksConfig;
  pricingSettings: PricingSettings;
  products: ProductDefinition[];
}) {
  const shippingSettings = useAppConfigStore((s) => s.shippingSettings);
  const currency = pricingSettings.baseCurrency;
  const monthlyPrice = plan.billing.prices[currency]?.month?.amount ?? 0;
  const yearlyPrice = plan.billing.prices[currency]?.year?.amount ?? 0;
  const grant = plan.grant;

  // This plan's own Spark discounts make each granted Spark buy MORE provider
  // work, so its lowest multiplier inflates the grant's worst-case cost.
  const worstM = worstActionMultiplier(plan.actionMultipliers);
  const monthly = planSparkEconomics(sparksConfig, monthlyPrice, grant.monthlySparks, worstM);
  const annualSparks = grant.monthlySparks * 12 + grant.annualBonusSparks;
  const annualLiability = grantLiabilityUsd(sparksConfig, annualSparks, worstM);

  // Fee/tax-aware economics per invoice (the same engine as the Discount
  // planner), so the plan's real headroom and safe sale depth are visible here.
  const monthlyImpact = plan.isFree
    ? null
    : planDiscountImpact(
        {
          id: plan.id,
          name: plan.presentation.name,
          interval: "month",
          price: monthlyPrice,
          sparksGranted: grant.monthlySparks,
          worstActionMultiplier: worstM,
          taxBehavior: planTaxBehavior(pricingSettings, currency),
        },
        sparksConfig,
        pricingSettings,
        currency as CurrencyCode,
      );
  const yearlyImpact = plan.isFree
    ? null
    : planDiscountImpact(
        {
          id: plan.id,
          name: plan.presentation.name,
          interval: "year",
          price: yearlyPrice,
          sparksGranted: annualSparks,
          worstActionMultiplier: worstM,
          taxBehavior: planTaxBehavior(pricingSettings, currency),
        },
        sparksConfig,
        pricingSettings,
        currency as CurrencyCode,
      );
  const monthlyAtList = monthlyImpact?.atDiscount(0) ?? null;

  // Products whose thinnest-margin configuration can't afford this plan's
  // print discount (checkout applies it in full, so those orders sell below cost —
  // better to fix the price or the perk, or to knowingly accept it).
  const overDiscounted = plan.entitlements.printDiscountPct > 0
    ? products
        .filter((p) => p.status === "active")
        .map((p) => {
          try {
            const be = Math.min(
              ...[p.conditions.pages.min, p.conditions.pages.max].map(
                (pages) =>
                  computeMargin(
                    p,
                    { currency: currency as CurrencyCode, pages, copies: 1 },
                    pricingSettings,
                    shippingSettings,
                  ).breakEvenDiscountPct,
              ),
            );
            return { name: p.presentation.name, breakEven: Math.round(be * 10) / 10 };
          } catch {
            return null;
          }
        })
        .filter((x): x is { name: string; breakEven: number } => x !== null)
        .filter((x) => plan.entitlements.printDiscountPct > x.breakEven)
    : [];

  // Multipliers that push the effective markup below cost (or razor-thin).
  const riskyMultipliers = IMAGE_ACTIONS.map((a) => ({
    label: a.label,
    m: plan.actionMultipliers[a.id] ?? 1,
    eff: effectiveMarkup(sparksConfig, plan.actionMultipliers[a.id] ?? 1),
  })).filter((x) => x.m !== 1 && x.eff < 1.2);

  const liabilityTone =
    !plan.isFree && monthlyPrice > 0 && monthly.liabilityPctOfPrice > 50
      ? "text-danger-600"
      : "text-ink-800";

  return (
    <Section
      title="Business impact"
      hint={`Live read-out of what this configuration means for your margin, assuming the subscriber spends every granted Spark (the worst case — real usage is lower).${
        worstM < 1
          ? ` Includes this plan's ${worstM}× Spark discount: each granted Spark buys ${Math.round((1 / worstM) * 100) / 100}× the provider work.`
          : ""
      }`}
    >
      <div className="overflow-x-auto rounded-lg ring-1 ring-inset ring-ink-100">
        <table className="w-full text-xs">
          <tbody>
            {!plan.isFree && (
              <tr className="border-b border-ink-50">
                <td className="bg-ink-50/50 px-3 py-2 font-medium text-ink-700">Monthly grant liability</td>
                <td className={`px-3 py-2 font-semibold ${liabilityTone}`}>
                  {fmtMoney(monthly.monthlyLiabilityUsd, currency)}
                  {monthlyPrice > 0 && ` (${monthly.liabilityPctOfPrice}% of ${fmtMoney(monthlyPrice, currency)})`}
                </td>
                <td className="px-3 py-2 text-ink-400">
                  {monthlyPrice > 0
                    ? monthly.liabilityPctOfPrice > 50
                      ? "Over 50% — a heavy spender leaves little for fees, discounts and profit."
                      : `Leaves ${fmtMoney(monthly.monthlyHeadroomUsd, currency)}/mo headroom before Stripe fees & print-discount subsidies.`
                    : "Set a monthly price to see the ratio."}
                </td>
              </tr>
            )}
            {!plan.isFree && (
              <tr className="border-b border-ink-50">
                <td className="bg-ink-50/50 px-3 py-2 font-medium text-ink-700">Annual grant liability</td>
                <td className="px-3 py-2 font-semibold text-ink-800">
                  {fmtMoney(annualLiability, currency)}
                  {yearlyPrice > 0 &&
                    ` (${Math.round((annualLiability / yearlyPrice) * 1000) / 10}% of ${fmtMoney(yearlyPrice, currency)})`}
                </td>
                <td className="px-3 py-2 text-ink-400">
                  {annualSparks.toLocaleString()} ✦/yr — annual invoices grant 12× the monthly Sparks
                  {grant.annualBonusSparks > 0 ? " plus the bonus" : ""}.
                </td>
              </tr>
            )}
            {monthlyImpact && monthlyAtList && (
              <tr className="border-b border-ink-50">
                <td className="bg-ink-50/50 px-3 py-2 font-medium text-ink-700">Net after fees (monthly)</td>
                <td className={`px-3 py-2 font-semibold ${monthlyAtList.netProfit < 0 ? "text-danger-600" : "text-ink-800"}`}>
                  {fmtMoney(monthlyAtList.netProfit, currency)} ({monthlyAtList.marginPct}%)
                </td>
                <td className="px-3 py-2 text-ink-400">
                  Invoice minus Spark backing ({monthlyImpact.costLabel.toLowerCase()}), the Stripe
                  fee and tax. Excludes the print-discount subsidy.
                </td>
              </tr>
            )}
            {(monthlyImpact || yearlyImpact) && (
              <tr className="border-b border-ink-50">
                <td className="bg-ink-50/50 px-3 py-2 font-medium text-ink-700">Max sale discount</td>
                <td className="px-3 py-2 font-semibold text-ink-800">
                  {[
                    monthlyImpact ? `monthly ${monthlyImpact.safeMaxDiscountPct}%` : null,
                    yearlyImpact ? `annual ${yearlyImpact.safeMaxDiscountPct}%` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </td>
                <td className="px-3 py-2 text-ink-400">
                  Deepest promo on the invoice that keeps ≥{pricingSettings.minMarginPct}% margin
                  (break-even:{" "}
                  {[
                    monthlyImpact ? `${monthlyImpact.breakEvenDiscountPct}% monthly` : null,
                    yearlyImpact ? `${yearlyImpact.breakEvenDiscountPct}% annual` : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                  ). The Spark grant still costs the same after a discount.
                </td>
              </tr>
            )}
            <tr className="border-b border-ink-50 last:border-0">
              <td className="bg-ink-50/50 px-3 py-2 font-medium text-ink-700">Effective Spark price</td>
              <td className="px-3 py-2 font-semibold text-ink-800">
                {plan.isFree || grant.monthlySparks <= 0 || monthlyPrice <= 0
                  ? "—"
                  : `${fmtMoney(monthly.effectivePricePerSpark, currency)}/✦`}
              </td>
              <td className="px-3 py-2 text-ink-400">
                {plan.isFree || grant.monthlySparks <= 0 || monthlyPrice <= 0
                  ? "Free plan / no grant — nothing to compare."
                  : `vs the ${fmtMoney(sparksConfig.sparkValueUsd, currency)} peg — subscribers should get Sparks a bit cheaper than packs, but not below your provider backing of ${fmtMoney(sparksConfig.sparkValueUsd / Math.max(sparksConfig.markupMultiplier, 1), currency)}/✦.`}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {overDiscounted.length > 0 && (
        <div className="rounded-lg border border-accent-200 bg-accent-50 px-3 py-2 text-xs text-accent-800">
          <span className="font-semibold">Print discount sells below cost:</span>{" "}
          {overDiscounted.map((p) => `${p.name} (break-even ${p.breakEven}%)`).join(", ")}.
          Subscribers get the full {plan.entitlements.printDiscountPct}% at checkout, so each of
          their orders for those books loses money — raise the retail price or lower the discount
          if that isn&apos;t intended.
        </div>
      )}

      {riskyMultipliers.length > 0 && (
        <div className="rounded-lg border border-accent-200 bg-accent-50 px-3 py-2 text-xs text-accent-800">
          <span className="font-semibold">Spark discounts near/below cost:</span>{" "}
          {riskyMultipliers
            .map((x) => `${x.label} (${x.m}× ⇒ effective markup ${x.eff}×)`)
            .join(", ")}
          . Below 1× every render loses money; below ~1.2× it barely covers overhead.
        </div>
      )}
    </Section>
  );
}

/**
 * The currencies a paid plan has no live price in, per interval it is sold on.
 * A price counts when it is active and above zero; an interval is "sold" once
 * any currency prices it.
 */
function billingGaps(plan: PlanDefinition, currencies: readonly string[]) {
  if (plan.isFree) return {};
  const live: Record<string, Partial<Record<"month" | "year", true>>> = {};
  for (const [c, byInterval] of Object.entries(plan.billing.prices)) {
    for (const interval of ["month", "year"] as const) {
      const point = byInterval?.[interval];
      if (point && point.active !== false && point.amount > 0) (live[c] ??= {})[interval] = true;
    }
  }
  return planPriceGaps(live, currencies);
}

/**
 * Prices whose Stripe price was minted with a tax behavior the Financial
 * settings no longer ask for. Saving the plan (or "Sync") replaces them.
 */
function TaxDriftNote({ plan, pricingSettings }: { plan: PlanDefinition; pricingSettings: PricingSettings }) {
  const drift = planTaxDrift(plan, pricingSettings);
  if (drift.length === 0) return null;
  const label = (b: string) => (b === "inclusive" ? "tax included" : "tax added at checkout");
  const envs = [...new Set(drift.map((d) => d.env))];
  return (
    <p className="mt-3 rounded-lg bg-accent-50 px-3 py-2 text-xs text-accent-800 ring-1 ring-accent-100">
      These Stripe prices still don&apos;t match the tax behavior in Financial settings:{" "}
      {drift
        .map((d) => `${d.currency} ${d.interval === "month" ? "monthly" : "yearly"} (${d.env}: ${label(d.minted)}, wanted ${label(d.wanted)})`)
        .join(", ")}
      . Use Sync {envs.join(" / ")} above to replace them. New subscribers get the new prices; existing subscribers keep
      the price they signed up on.
    </p>
  );
}
