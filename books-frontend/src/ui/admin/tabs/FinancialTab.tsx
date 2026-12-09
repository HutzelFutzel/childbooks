"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "../../components/Button";
import { Field, Input } from "../../components/Input";
import { Select } from "../../components/Select";
import type { CurrencyCode, PricingSettings } from "../../../core/config/products";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useAdminTab } from "../adminTabStore";
import { Grid, NumberField, Section, TabIntro } from "./products/parts";
import { AdminSaveBar } from "../AdminPageHeader";
import { maxTargetMargin } from "../../../core/config/targetMargin";
import { BINDINGS, type Binding } from "../../../core/fulfillment/types";
import { bindingNoun } from "../../../core/fulfillment/lulu/products";
import { useUnsavedChanges } from "../unsavedChanges";
import { MissingCurrencyNote } from "../CurrencyCoverage";
import { REQUIRED_CURRENCIES } from "../../../core/config/currencyCoverage";

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Financial settings — the money plumbing shared by EVERY product and plan:
 * which currencies you charge in, the exchange rates and processor fees behind
 * the margin math, price rounding/floors, and how tax is handled. These are
 * set-once-and-rarely-touch settings; changing them never alters a product's
 * entered prices, only how margins are computed and how tax is applied.
 */
export function FinancialTab() {
  const stored = useAppConfigStore((s) => s.pricingSettings);
  const save = useAppConfigStore((s) => s.savePricingSettings);
  const setConfigTab = useAdminTab((s) => s.setConfigTab);

  const [draft, setDraft] = useState<PricingSettings>(stored);
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty);
  const [saving, setSaving] = useState(false);
  const [newCurrency, setNewCurrency] = useState("");

  // Resync from the live doc when there are no local edits.
  useEffect(() => {
    if (!dirty) setDraft(stored);
  }, [stored, dirty]);

  const set = (patch: Partial<PricingSettings>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
  };

  /** The settings with `codes` added, each with defaults for anything it doesn't have yet. */
  const withCurrencies = (codes: readonly string[]): Partial<PricingSettings> => {
    const next = { ...draft, fx: { ...draft.fx, rates: { ...draft.fx.rates } }, fees: { ...draft.fees }, rounding: { ...draft.rounding }, floorPrice: { ...draft.floorPrice }, tax: { ...draft.tax, perCurrency: { ...draft.tax.perCurrency } } };
    for (const c of codes) {
      next.fx.rates[c] = draft.fx.rates[c] ?? 1;
      next.fees[c] = draft.fees[c] ?? { percentPct: 2.9, fixed: 0.3 };
      next.rounding[c] = draft.rounding[c] ?? { mode: "charm", to: 0.99 };
      next.floorPrice[c] = draft.floorPrice[c] ?? 0;
      next.tax.perCurrency[c] = draft.tax.perCurrency[c] ?? { behavior: "exclusive", assumedRatePct: 0 };
    }
    return {
      currencies: [...draft.currencies, ...codes],
      fx: next.fx,
      fees: next.fees,
      rounding: next.rounding,
      floorPrice: next.floorPrice,
      tax: next.tax,
    };
  };

  const addCurrency = () => {
    const c = newCurrency.trim().toUpperCase();
    if (!c) return;
    if (draft.currencies.includes(c)) {
      toast.error(`${c} is already configured.`);
      return;
    }
    set(withCurrencies([c]));
    setNewCurrency("");
  };

  const missingRequired = REQUIRED_CURRENCIES.filter((c) => !draft.currencies.includes(c));

  const removeCurrency = (c: CurrencyCode) => {
    if (c === draft.baseCurrency) {
      toast.error("Can't remove the base currency.");
      return;
    }
    if (REQUIRED_CURRENCIES.includes(c)) {
      toast.error(`${c} is required: every price is set in ${REQUIRED_CURRENCIES.join(", ")}.`);
      return;
    }
    set({ currencies: draft.currencies.filter((x) => x !== c) });
  };

  const setBindingMargin = (binding: Binding, raw: string) => {
    const byBinding = { ...draft.targetMargins.byBinding };
    if (raw.trim() === "") delete byBinding[binding];
    else byBinding[binding] = Number(raw);
    set({ targetMargins: { ...draft.targetMargins, byBinding } });
  };

  const marginCap = maxTargetMargin(draft);
  const overCap = [
    ...(draft.targetMargins.defaultPct > marginCap ? ["Default"] : []),
    ...BINDINGS.filter((b) => (draft.targetMargins.byBinding[b] ?? 0) > marginCap).map((b) =>
      capitalize(bindingNoun(b)),
    ),
  ];

  const onSave = async () => {
    setSaving(true);
    try {
      const { planSync } = await save(draft);
      setDirty(false);
      if (planSync.failed.length) {
        toast.error(
          `Saved, but the membership prices couldn't be updated in Stripe (${planSync.failed.map((f) => `${f.env}: ${f.error}`).join("; ")}). Use "Sync" on the Plans tab to retry.`,
        );
      } else if (planSync.synced.length) {
        toast.success(`Financial settings saved. Membership prices re-synced to Stripe (${planSync.synced.join(", ")}) with the new tax behavior.`);
      } else {
        toast.success("Financial settings saved.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <TabIntro
        links={[
          { label: "Catalog", onClick: () => setConfigTab("catalog") },
          { label: "Memberships", onClick: () => setConfigTab("memberships") },
          { label: "Sale planner", onClick: () => setConfigTab("discounts") },
        ]}
      />

      <Section
        title="Currencies"
        hint="The price columns shown on every product and plan. The base currency is the one all margin math runs in; other currencies convert to it using the rates below. The exchange-rate buffer pads conversions so FX drift doesn't quietly erode your margin."
      >
        <Grid cols={2}>
          <Field label="Base currency">
            <Select
              value={draft.baseCurrency}
              options={draft.currencies.map((c) => ({ value: c, label: c }))}
              onChange={(e) => set({ baseCurrency: e.target.value })}
            />
          </Field>
          <NumberField label="Exchange-rate buffer" value={draft.fx.bufferPct} step="0.5" suffix="%" onChange={(n) => set({ fx: { ...draft.fx, bufferPct: n } })} />
        </Grid>
        {missingRequired.length > 0 && (
          <div className="space-y-2">
            <MissingCurrencyNote missing={missingRequired} what="currency in the accepted list" />
            <Button variant="secondary" size="sm" leftIcon={<Plus className="size-3.5" />} onClick={() => set(withCurrencies(missingRequired))}>
              Add {missingRequired.join(", ")}
            </Button>
          </div>
        )}
        <div className="flex items-end gap-1.5">
          <Field label="Add a currency" className="w-40">
            <Input value={newCurrency} placeholder="ISO e.g. CAD" onChange={(e) => setNewCurrency(e.target.value)} />
          </Field>
          <Button variant="secondary" size="sm" leftIcon={<Plus className="size-3.5" />} onClick={addCurrency}>
            Add
          </Button>
        </div>
      </Section>

      <Section
        title="Print margins"
        hint="The margin every print book's prices are set to, after the printer's cost, processor fees and the assumed tax. One default for the catalog; give a binding its own figure only where it should differ. Changing these doesn't touch any price by itself — products that are now off target are flagged in Catalog, and “Reprice to target margins” there previews and applies the new prices."
      >
        <Grid cols={3}>
          <NumberField
            label="Default target margin"
            value={draft.targetMargins.defaultPct}
            step="1"
            suffix="%"
            hint={`At most ${marginCap}% with these fees and tax rates.`}
            onChange={(n) => set({ targetMargins: { ...draft.targetMargins, defaultPct: n } })}
          />
        </Grid>
        <Grid cols={3}>
          {BINDINGS.map((b) => {
            const override = draft.targetMargins.byBinding[b];
            return (
              <Field key={b} label={capitalize(bindingNoun(b))} hint="Empty uses the default.">
                <div className="relative">
                  <Input
                    type="number"
                    min={0}
                    step="1"
                    value={override == null ? "" : String(override)}
                    placeholder={String(draft.targetMargins.defaultPct)}
                    onChange={(e) => setBindingMargin(b, e.target.value)}
                    className="pr-10"
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-ink-400">
                    %
                  </span>
                </div>
              </Field>
            );
          })}
        </Grid>
        {overCap.length > 0 && (
          <p className="text-2xs text-danger-600">
            {overCap.join(", ")} above {marginCap}% can&apos;t be reached in every currency; repricing will leave those
            products as they are.
          </p>
        )}
        <p className="text-2xs text-ink-400">
          Related: the sale floor and planned max discount are below, the exchange-rate buffer is under Currencies, the
          shipping markup is in{" "}
          <button type="button" onClick={() => setConfigTab("markets")} className="font-semibold text-brand-700 underline">
            Markets
          </button>
          , and plan print discounts are in{" "}
          <button type="button" onClick={() => setConfigTab("memberships")} className="font-semibold text-brand-700 underline">
            Memberships
          </button>
          . Checkout applies a coupon or plan discount exactly as saved, so the guardrails live where you create them.
        </p>
      </Section>

      <Section
        title="Discount planning"
        hint="Guardrails for sales and promos. The catalog ceiling is the largest discount a coupon may carry: a coupon above it can't go live unless it is marked as allowed above the ceiling, and referral and campaign rewards are held to it at checkout. Margin read-outs stress-test every price against it. The margin floor defines each item's “safe max discount”: the deepest sale that still keeps at least this margin after cost, fees and tax. The Spark spend rate is how much of granted/sold Sparks you assume customers actually use when costing packs and plan grants (100% = worst case)."
      >
        <Grid cols={3}>
          <NumberField label="Catalog ceiling (max discount)" value={draft.maxDiscountPct} step="1" suffix="%" onChange={(n) => set({ maxDiscountPct: n })} />
          <NumberField label="Margin floor for sales" value={draft.minMarginPct} step="1" suffix="%" onChange={(n) => set({ minMarginPct: n })} />
          <NumberField label="Assumed Spark spend rate" value={draft.sparkUtilizationPct} step="5" suffix="%" onChange={(n) => set({ sparkUtilizationPct: n })} />
        </Grid>
        <p className="text-2xs text-ink-400">
          See the effect on every product with the slider in the{" "}
          <button
            type="button"
            onClick={() => setConfigTab("discounts")}
            className="font-semibold text-brand-700 underline"
          >
            Discount planner
          </button>
          .
        </p>
      </Section>

      <Section
        title="Tax"
        hint="Stripe Tax computes and collects the real amount per destination at checkout (physical books are often zero- or reduced-rated). The product tax code tells Stripe which rules to apply; the assumed rate below is used only for the margin estimate, not what customers are charged."
      >
        <Field label="Stripe product tax code (physical books)" className="w-full sm:w-80">
          <Input
            value={draft.tax.bookTaxCode ?? ""}
            placeholder="txcd_35010000"
            onChange={(e) => set({ tax: { ...draft.tax, bookTaxCode: e.target.value || undefined } })}
          />
        </Field>
        <Field label="Stripe product tax code (Spark packs and gifts)" className="w-full sm:w-80">
          <Input
            value={draft.tax.sparkTaxCode ?? ""}
            placeholder="Not set — packs are sold without Stripe Tax"
            onChange={(e) => set({ tax: { ...draft.tax, sparkTaxCode: e.target.value || undefined } })}
          />
        </Field>
      </Section>

      <Section
        title="Per-currency settings"
        hint="Fine-tune each currency: the payment-processor fee (subtracted from every sale before profit), price rounding, a hard floor you'll never sell below, and whether displayed prices include or add tax at checkout. The tax behavior applies to memberships too: changing it mints new Stripe prices for the plans (new subscribers get them; existing ones keep the price they signed up on)."
      >
        <div className="space-y-2">
          {draft.currencies.map((c) => {
            const isBase = c === draft.baseCurrency;
            const fee = draft.fees[c] ?? { percentPct: 0, fixed: 0 };
            const rounding = draft.rounding[c] ?? { mode: "charm" as const, to: 0.99 };
            const tax = draft.tax.perCurrency[c] ?? { behavior: "exclusive" as const, assumedRatePct: 0 };
            return (
              <div key={c} className="space-y-2 border-t border-ink-100 py-3 first:border-t-0 first:pt-0">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-ink-800">
                    {c} {isBase && <span className="ml-1 text-xs font-medium text-ink-400">base</span>}
                  </span>
                  {!isBase && <Button variant="ghost" size="sm" leftIcon={<Trash2 className="size-3.5" />} onClick={() => removeCurrency(c)} />}
                </div>
                <Grid cols={4}>
                  {!isBase && (
                    <NumberField label="Exchange rate (per base)" value={draft.fx.rates[c] ?? 1} step="0.0001" invalid={!((draft.fx.rates[c] ?? 0) > 0)} onChange={(n) => set({ fx: { ...draft.fx, rates: { ...draft.fx.rates, [c]: n } } })} />
                  )}
                  <NumberField label="Processor fee" value={fee.percentPct} step="0.1" suffix="%" onChange={(n) => set({ fees: { ...draft.fees, [c]: { ...fee, percentPct: n } } })} />
                  <NumberField label="Fixed fee" value={fee.fixed} step="0.01" suffix={c} onChange={(n) => set({ fees: { ...draft.fees, [c]: { ...fee, fixed: n } } })} />
                  <NumberField label="Never sell below" value={draft.floorPrice[c] ?? 0} step="0.01" suffix={c} onChange={(n) => set({ floorPrice: { ...draft.floorPrice, [c]: n } })} />
                  <Field label="Rounding">
                    <Select value={rounding.mode} options={[{ value: "charm", label: "End in .99" }, { value: "none", label: "None" }]} onChange={(e) => set({ rounding: { ...draft.rounding, [c]: { ...rounding, mode: e.target.value as "charm" | "none" } } })} />
                  </Field>
                  <Field label="Tax behavior" hint="Books, Sparks and memberships.">
                    <Select
                      value={tax.behavior}
                      options={[
                        { value: "exclusive", label: "Added at checkout" },
                        { value: "inclusive", label: "Included in price" },
                      ]}
                      onChange={(e) => set({ tax: { ...draft.tax, perCurrency: { ...draft.tax.perCurrency, [c]: { ...tax, behavior: e.target.value as "inclusive" | "exclusive" } } } })}
                    />
                  </Field>
                  <NumberField label="Assumed tax rate" value={tax.assumedRatePct} step="0.5" suffix="%" onChange={(n) => set({ tax: { ...draft.tax, perCurrency: { ...draft.tax.perCurrency, [c]: { ...tax, assumedRatePct: n } } } })} />
                </Grid>
              </div>
            );
          })}
        </div>
      </Section>
      <AdminSaveBar
        dirty={dirty}
        saving={saving}
        onSave={() => void onSave()}
        onDiscard={() => {
          setDraft(stored);
          setDirty(false);
        }}
        saveLabel="Save settings"
      />
    </div>
  );
}
