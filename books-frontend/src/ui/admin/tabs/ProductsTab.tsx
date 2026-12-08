"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Check, Circle, Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "../../components/Button";
import { Field, Input, Textarea } from "../../components/Input";
import { Select } from "../../components/Select";
import { cn } from "../../lib/cn";
import {
  FULFILLMENT_PROVIDERS,
  PROVIDER_ENVS,
  PROVIDER_LABELS,
  createDefaultProduct,
  productAccessOf,
  verificationCoversPages,
  verificationFor,
  type GeoPolicy,
  type ProductAccess,
  type ProductDefinition,
  type ProductsConfig,
  type ProviderEnv,
  type ShippingFallbackRow,
} from "../../../core/config/products";
import {
  chargedShippingTerms,
  destinationPolicyFor,
  isDestinationAllowed,
} from "../../../core/config/productMath";
import { methodLabel, offeredMethods } from "../../../core/config/shipping";
import { capabilityForFormat } from "../../../core/config/productCapability";
import { enabledMarkets } from "../../../core/config/markets";
import type { ShippingMethod } from "../../../core/fulfillment/types";
import { countryFlag, countryLabel } from "../../../core/analytics/markets";
import { activePhotosFor, bookMediaKey } from "../../../core/config/catalogMedia";
import { BINDINGS, FINISHES } from "../../../core/fulfillment/types";
import {
  isOfferable,
  productErrors,
  saveBlockingIssues,
  validateProduct,
  type ProductIssue,
} from "../../../core/config/productValidation";
import {
  BINDING_BY_CODE,
  BINDING_CODES,
  SKU_AXES,
  composeSku,
  defaultSkuParts,
  isChoiceAxis,
  parseSku,
  parseTrimCode,
  trimCode,
  type SkuAxis,
  type SkuAxisId,
  type SkuParts,
} from "../../../core/fulfillment/lulu/skuAxes";
import {
  useAppConfigStore,
  type CatalogCalibrationRun,
  type SkuMatrixEntry,
} from "../../../state/appConfigStore";
import { useAdminHealth } from "../../../state/adminHealthStore";
import { useAdminTab } from "../adminTabStore";
import {
  Disclosure,
  Grid,
  NumberField,
  OverflowItem,
  OverflowMenu,
  Section,
  TabIntro,
  TextField,
  EditorTabs,
} from "./products/parts";
import { CostSection, PricingSection } from "./products/ProductPricing";
import { RepricePanel } from "./products/RepricePanel";
import {
  applyRepricePlan,
  planChangesPrices,
  repricePlan,
  type RepricePlan,
} from "../../../core/config/targetMargin";
import { PictureRow, PictureThumb } from "./products/Pictures";
import { specSummary } from "./products/PicturesSection";
import { VariantsSection } from "./products/VariantsSection";
import { AdminSaveBar } from "../AdminPageHeader";
import { adminConfirm } from "../ConfirmDialog";

type Update = (fn: (p: ProductDefinition) => ProductDefinition) => void;

const ORIENTATIONS = ["square", "landscape", "portrait"] as const;

/**
 * Four tabs, in the order the work happens: how the book reads and whether it's
 * ready, what it costs and sells for, which options it offers, and — last, and
 * rarely — the technical settings. Pictures are not here at all: they're shared
 * and live under Print options.
 */
const EDITOR_TABS = [
  { id: "overview", label: "Overview" },
  { id: "pricing", label: "Pricing" },
  { id: "options", label: "Options" },
  { id: "advanced", label: "Advanced" },
];

export function ProductsTab() {
  const loadAdminProducts = useAppConfigStore((s) => s.loadAdminProducts);
  const saveProductFn = useAppConfigStore((s) => s.saveProduct);
  const deleteProductFn = useAppConfigStore((s) => s.deleteProductById);
  const seedProductsFn = useAppConfigStore((s) => s.seedProducts);
  const verifyProductsFn = useAppConfigStore((s) => s.verifyProducts);
  const calibrateProductCost = useAppConfigStore((s) => s.calibrateProductCost);
  const settings = useAppConfigStore((s) => s.pricingSettings);
  // Product pictures live outside the product record, so validation can only
  // warn about a book having none if it's handed the catalog's pictures.
  const media = useAppConfigStore((s) => s.catalogMedia);
  // Verification is per-environment, so validation needs to know which one is
  // being served before it can say whether a product is safe to offer.
  const runtime = useAdminHealth((s) => s.runtime);
  // The open markets bound every product's geo policy, so validation can't say
  // whether a product reaches anywhere without them.
  const registry = useAppConfigStore((s) => s.markets);
  const marketCapability = useAppConfigStore((s) => s.marketCapability);
  const productCapability = useAppConfigStore((s) => s.productCapability);
  // Plans advertise a print discount that checkout applies in full. Handing them
  // to validation turns a perk this price can't afford into a warning here, instead
  // of member orders quietly selling below cost.
  const publicPlans = useAppConfigStore((s) => s.plans.plans);
  const loadRuntime = useAdminHealth((s) => s.loadRuntime);
  const setConfigTab = useAdminTab((s) => s.setConfigTab);

  const [products, setProducts] = useState<ProductDefinition[]>([]);
  const [verifyingEnv, setVerifyingEnv] = useState<ProviderEnv | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [measureProgress, setMeasureProgress] = useState<{
    done: number;
    total: number;
    name: string;
  } | null>(null);
  const [costRuns, setCostRuns] = useState<CatalogCalibrationRun[] | null>(null);
  // Validation and the off-target check must price shipping the way checkout does.
  const shippingSettings = useAppConfigStore((s) => s.shippingSettings);
  const [reprice, setReprice] = useState<RepricePlan[] | null>(null);
  const [applyingReprice, setApplyingReprice] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ProductDefinition | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [editorTab, setEditorTab] = useState<string>("overview");
  // Which Advanced group the setup checklist is sending you to; opens it on arrival.
  const [advancedFocus, setAdvancedFocus] = useState<AdvancedFocus | undefined>();
  const goTo: GoTo = (tab, focus) => {
    setAdvancedFocus(focus);
    setEditorTab(tab);
  };

  useEffect(() => {
    let live = true;
    loadAdminProducts()
      .then((cfg) => {
        if (!live) return;
        setProducts(cfg.products);
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : "Could not load products."))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [loadAdminProducts]);

  useEffect(() => {
    if (!runtime) void loadRuntime();
  }, [runtime, loadRuntime]);

  /** Adopt a catalog the server just rewrote (verification, calibration). */
  const applyCatalog = (cfg: ProductsConfig) => {
    setProducts(cfg.products);
    const next = selectedId ? cfg.products.find((p) => p.id === selectedId) : undefined;
    // Only safe because these actions require a clean draft — nothing to lose.
    if (next) setDraft(structuredClone(next));
  };

  /**
   * Re-derive every product's cost from the provider.
   *
   * Runs ONE PRODUCT AT A TIME rather than in a single catalog request. Each
   * product now costs ~35 provider round trips (a cost line per variant, plus a
   * shipping sweep), so a whole catalog in one call would not finish inside the
   * function timeout — and measuring per product persists as it goes, so a
   * failure at product nine doesn't discard the eight that worked.
   *
   * Destructive by design: it replaces hand-entered tables, so it confirms
   * first and reports each product's before/after. A silent catalog-wide cost
   * change is exactly the kind of thing that should never be silent.
   */
  const onMeasureAll = async () => {
    const env = runtime?.env ?? "the provider";
    const targets = products.filter((p) => p.provider.id === "lulu" && p.provider.sku.trim());
    if (targets.length === 0) {
      toast.warning("No print-provider products to measure.");
      return;
    }
    if (
      !(await adminConfirm({ message: `Re-measure cost for ${targets.length} product${targets.length === 1 ? "" : "s"} against ${env}?\n\n` +
          "Each product is priced at both ends of its page range, once per variant, then shipping is " +
          "measured to five destinations. Every cost table is replaced with what the provider quotes, " +
          "including any you set by hand.\n\n" +
          `That's around a minute per product, so roughly ${Math.max(1, Math.round(targets.length * 0.75))}–${targets.length * 2} minutes. ` +
          "Progress is saved as it goes, so you can stop and resume.", confirmLabel: "Re-measure" }))
    ) {
      return;
    }
    setMeasuring(true);
    setCostRuns([]);
    const runs: CatalogCalibrationRun[] = [];
    let failed = 0;
    try {
      for (const [i, product] of targets.entries()) {
        setMeasureProgress({ done: i, total: targets.length, name: product.presentation.name });
        try {
          const outcome = await calibrateProductCost(product.id, runtime?.env);
          if (outcome.run) runs.push(outcome.run);
          if (!outcome.result.ok) failed += 1;
          // Adopt each catalog as it lands, so the list reflects work already
          // banked even if a later product fails or the admin navigates away.
          applyCatalog(outcome.config);
        } catch (err) {
          failed += 1;
          runs.push({
            productId: product.id,
            name: product.presentation.name,
            sku: product.provider.sku,
            ok: false,
            message: err instanceof Error ? err.message : "Measurement failed.",
            before: {
              basePerUnit: product.cost.table.basePerUnit,
              perPage: product.cost.table.perPage,
            },
          });
        }
        setCostRuns([...runs]);
      }
      // Throttling gets its own line in the summary. It's the one outcome here
      // that isn't a problem with the catalog, and the only one whose fix is
      // simply to run this again in a minute.
      const throttled = runs.filter((r) => r.throttled).length;
      const parts = [`${runs.length - failed} measured`];
      if (failed) parts.push(`${failed} failed`);
      if (throttled) parts.push(`${throttled} rate-limited — re-run to finish`);
      const message = `${env}: ${parts.join(", ")}.`;
      if (failed || throttled) toast.warning(message);
      else toast.success(message);
    } finally {
      setMeasuring(false);
      setMeasureProgress(null);
    }
  };

  /** Every product's prices recomputed from its target margin — previewed, not saved. */
  const onPreviewReprice = () => {
    setReprice(products.map((p) => repricePlan(p, settings, shippingSettings)));
  };

  const onApplyReprice = async () => {
    if (!reprice) return;
    const ready = reprice.filter(planChangesPrices);
    setApplyingReprice(true);
    let saved = 0;
    try {
      for (const plan of ready) {
        const product = products.find((p) => p.id === plan.productId);
        if (!product) continue;
        try {
          const next = await saveProductFn(applyRepricePlan(product, plan));
          saved += 1;
          setProducts((ps) => ps.map((p) => (p.id === next.id ? next : p)));
          if (selectedId === next.id) setDraft(structuredClone(next));
        } catch (err) {
          toast.error(`${plan.productName}: ${err instanceof Error ? err.message : "could not save."}`);
        }
      }
      if (saved === ready.length) toast.success(`Repriced ${saved} product${saved === 1 ? "" : "s"}.`);
      else toast.warning(`Repriced ${saved} of ${ready.length} products.`);
      setReprice(null);
    } finally {
      setApplyingReprice(false);
    }
  };

  // Sandbox and live are separate Lulu catalogues, so each needs its own
  // pass — this can (and for live, must) run before that env is the active
  // one; see `productsReadiness()` / the go-live readiness check, which
  // needs a LIVE verdict recorded before the sandbox↔live toggle can flip.
  const onVerifyAll = async (env: ProviderEnv) => {
    setVerifyingEnv(env);
    try {
      const s = await verifyProductsFn({ env });
      applyCatalog(s.config);
      const parts = [`${s.ok} verified`];
      if (s.rejected) parts.push(`${s.rejected} rejected`);
      if (s.inconclusive) parts.push(`${s.inconclusive} unreachable`);
      const message = `${s.env}: ${parts.join(", ")}.`;
      if (s.rejected || s.inconclusive) toast.warning(message);
      else toast.success(message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setVerifyingEnv(null);
    }
  };

  const select = async (p: ProductDefinition) => {
    if (dirty && !(await adminConfirm({ message: "Discard unsaved changes?", confirmLabel: "Discard", danger: true }))) return;
    setSelectedId(p.id);
    setDraft(structuredClone(p));
    setDirty(false);
    goTo("overview");
  };

  const update: Update = (fn) => {
    setDraft((d) => (d ? fn(d) : d));
    setDirty(true);
  };

  const addProduct = async () => {
    if (dirty && !(await adminConfirm({ message: "Discard unsaved changes?", confirmLabel: "Discard", danger: true }))) return;
    const p = createDefaultProduct({ sortOrder: products.length });
    setProducts((ps) => [...ps, p]);
    setSelectedId(p.id);
    setDraft(structuredClone(p));
    setDirty(true);
    goTo("overview");
  };

  const onSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const saved = await saveProductFn(draft);
      setProducts((ps) => (ps.some((p) => p.id === saved.id) ? ps.map((p) => (p.id === saved.id ? saved : p)) : [...ps, saved]));
      setDraft(structuredClone(saved));
      setDirty(false);
      toast.success("Product saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  const onDiscard = () => {
    if (!draft) return;
    const saved = products.find((p) => p.id === draft.id);
    if (saved) {
      setDraft(structuredClone(saved));
      setDirty(false);
    }
  };

  const onDelete = async (p: ProductDefinition) => {
    if (!(await adminConfirm({ message: `Delete "${p.presentation.name}"? This can't be undone.`, confirmLabel: "Delete", danger: true }))) return;
    const existsRemotely = !dirty || selectedId !== p.id || products.some((x) => x.id === p.id);
    try {
      if (existsRemotely) {
        const cfg = await deleteProductFn(p.id);
        setProducts(cfg.products);
      } else {
        setProducts((ps) => ps.filter((x) => x.id !== p.id));
      }
      if (selectedId === p.id) {
        setSelectedId(null);
        setDraft(null);
        setDirty(false);
      }
      toast.success("Product deleted.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete.");
    }
  };

  const onSeed = async () => {
    setSeeding(true);
    try {
      const cfg = await seedProductsFn();
      setProducts(cfg.products);
      toast.success("Seeded products from the print catalog.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not seed.");
    } finally {
      setSeeding(false);
    }
  };

  const discountPlans = useMemo(
    () =>
      publicPlans
        .filter((p) => p.status === "active" && p.entitlements.printDiscountPct > 0)
        .map((p) => ({ id: p.id, name: p.name, printDiscountPct: p.entitlements.printDiscountPct })),
    [publicPlans],
  );

  // One options object for every validation call on this screen. The list dots,
  // the header dot and the issues panel all have to agree — an env or registry
  // present in one and absent from another shows a product as green in the list
  // and broken in the editor.
  const validateOpts = useMemo(
    () => ({ registry, shipping: shippingSettings, ...(runtime ? { env: runtime.env } : {}) }),
    [registry, runtime, shippingSettings],
  );

  // Coverage differs per format, so the options are per product: validating a
  // hardcover against the paperback's coverage would clear or flag the wrong one.
  const optsFor = useCallback(
    (p: ProductDefinition) => ({
      ...validateOpts,
      ...(runtime
        ? { capability: capabilityForFormat(marketCapability, productCapability, runtime.env, p.provider.sku) }
        : {}),
    }),
    [validateOpts, runtime, marketCapability, productCapability],
  );

  // Computed once per saved catalog, not per render: validation reprices every
  // product, and the editor re-renders this list on each keystroke.
  const listStatus = useMemo(
    () =>
      new Map(
        products.map((p) => {
          const opts = optsFor(p);
          return [
            p.id,
            {
              offerable: isOfferable(p, settings, opts),
              errCount: productErrors(p, settings, opts).length,
              offTarget: planChangesPrices(repricePlan(p, settings, shippingSettings)),
            },
          ];
        }),
      ),
    [products, settings, shippingSettings, optsFor],
  );

  const issues = useMemo(
    () =>
      draft
        ? validateProduct(draft, settings, { ...optsFor(draft), media, plans: discountPlans })
        : [],
    [draft, settings, optsFor, media, discountPlans],
  );
  // Actionable errors (verify / calibrate) don't block saving — you must save a
  // product before you can run those tools against it.
  const saveBlockers = saveBlockingIssues(issues);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="size-6 animate-spin text-brand-400" />
      </div>
    );
  }

  const catalogBusy = dirty
    ? "Save your changes first — this runs against the saved catalog."
    : null;
  const draftStatus = draft
    ? productStatus(draft.status, isOfferable(draft, settings, optsFor(draft)))
    : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabIntro
          links={[
            { label: `Environment: ${runtime?.env ?? "…"}`, onClick: () => setConfigTab("system") },
            { label: "Currencies & tax", onClick: () => setConfigTab("financial") },
          ]}
        />
        <div className="flex items-center gap-2">
          <Button size="sm" leftIcon={<Plus className="size-3.5" />} onClick={addProduct}>
            New
          </Button>
          <OverflowMenu>
            {(close) => (
              <>
                <OverflowItem
                  label="Seed from print catalog"
                  busy={seeding}
                  onSelect={() => {
                    close();
                    void onSeed();
                  }}
                />
                {products.length > 0 &&
                  PROVIDER_ENVS.map((env) => (
                    <OverflowItem
                      key={env}
                      label={`Verify ${env}${runtime?.env === env ? " (active)" : ""}`}
                      busy={verifyingEnv === env}
                      disabledReason={
                        catalogBusy ??
                        (verifyingEnv != null && verifyingEnv !== env
                          ? `Already verifying ${verifyingEnv}…`
                          : null)
                      }
                      onSelect={() => {
                        close();
                        void onVerifyAll(env);
                      }}
                    />
                  ))}
                {products.length > 0 && (
                  <OverflowItem
                    label="Measure all costs"
                    busy={measuring}
                    disabledReason={catalogBusy}
                    onSelect={() => {
                      close();
                      void onMeasureAll();
                    }}
                  />
                )}
                {products.length > 0 && (
                  <OverflowItem
                    label="Reprice to target margins"
                    busy={applyingReprice}
                    disabledReason={catalogBusy}
                    onSelect={() => {
                      close();
                      onPreviewReprice();
                    }}
                  />
                )}
              </>
            )}
          </OverflowMenu>
        </div>
      </div>

      {(verifyingEnv || measuring) && (
        <p className="text-sm text-ink-500">
          {verifyingEnv
            ? `Verifying ${verifyingEnv}…`
            : measureProgress
              ? `Measuring ${measureProgress.done + 1}/${measureProgress.total} · ${measureProgress.name}`
              : "Measuring…"}
        </p>
      )}
      {costRuns && costRuns.length > 0 && (
        <CalibrationRuns runs={costRuns} onDismiss={() => setCostRuns(null)} />
      )}
      {reprice && (
        <RepricePanel
          plans={reprice}
          baseCurrency={settings.baseCurrency}
          applying={applyingReprice}
          onApply={() => void onApplyReprice()}
          onDismiss={() => setReprice(null)}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
        <div>
          {products.length === 0 ? (
            <p className="px-2.5 py-8 text-sm text-ink-400">
              No products yet. Add one, or seed from catalog tools.
            </p>
          ) : (
            <ul className="space-y-0.5">
              {products.map((p) => {
                const { offerable, errCount, offTarget } = listStatus.get(p.id)!;
                const status = productStatus(p.status, offerable);
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => select(p)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition",
                        selectedId === p.id ? "bg-ink-100 text-ink-900" : "text-ink-600 hover:bg-ink-50",
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">
                          {p.presentation.name || "Untitled"}
                        </span>
                        <span className="block truncate text-xs text-ink-400">
                          {p.provider.sku ? specSummary(p) : "no SKU yet"}
                        </span>
                        {offTarget && (
                          <span className="block truncate text-2xs font-medium text-accent-700">
                            Prices off target margin
                          </span>
                        )}
                      </span>
                      {errCount > 0 ? (
                        <span className="shrink-0 text-xs font-medium text-danger-600">{errCount}</span>
                      ) : (
                        <span className={cn("shrink-0 text-xs", status.className)}>{status.label}</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="min-w-0">
          {!draft ? (
            <p className="py-16 text-center text-sm text-ink-400">
              Select a product to edit, or create a new one.
            </p>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold text-ink-900">
                      {draft.presentation.name || "Untitled"}
                    </h2>
                    {draftStatus ? (
                      <span className={cn("text-xs", draftStatus.className)}>
                        {draftStatus.label}
                      </span>
                    ) : null}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<Trash2 className="size-3.5" />}
                  onClick={() => onDelete(draft)}
                >
                  Delete
                </Button>
              </div>

              <ValidationBanner issues={issues} />

              <EditorTabs items={EDITOR_TABS} value={editorTab} onChange={(tab) => goTo(tab)} />

              <div>
                {editorTab === "overview" && (
                  <OverviewSection product={draft} update={update} onGoTo={goTo} />
                )}
                {editorTab === "pricing" && (
                  <div className="space-y-3">
                    <PricingSection product={draft} update={update} settings={settings} />
                    <Disclosure
                      label="Costs — what the printer charges you"
                      defaultOpen={!(draft.cost.table.basePerUnit > 0 || draft.cost.table.perPage > 0)}
                    >
                      <CostSection product={draft} update={update} dirty={dirty} onCalibrated={applyCatalog} />
                    </Disclosure>
                  </div>
                )}
                {editorTab === "options" && <VariantsSection product={draft} update={update} />}
                {editorTab === "advanced" && (
                  <AdvancedSection
                    product={draft}
                    update={update}
                    dirty={dirty}
                    onVerified={applyCatalog}
                    focus={advancedFocus}
                  />
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <AdminSaveBar
        dirty={dirty}
        saving={saving}
        saveLabel="Save product"
        saveDisabled={saveBlockers.length > 0}
        saveTitle={saveBlockers.length ? "Fix errors before saving" : undefined}
        onSave={() => void onSave()}
        onDiscard={onDiscard}
      />
    </div>
  );
}

function productStatus(
  status: ProductDefinition["status"],
  offerable: boolean,
): { label: string; className: string } {
  if (status === "active" && offerable) return { label: "Live", className: "text-success-700" };
  if (status === "active") return { label: "Blocked", className: "text-accent-700" };
  if (status === "retired") return { label: "Retired", className: "text-ink-400" };
  return { label: "Draft", className: "text-ink-400" };
}

/**
 * What each issue's fix is CALLED, so the message can point at the tool instead
 * of leaving you to guess which tab it lives on.
 */
const FIX_HINTS: Record<NonNullable<ProductIssue["fix"]>, string> = {
  verify: "Fixed by: Verify under Advanced → Print provider & SKU, or the ⋯ menu",
  measure: "Fixed by: Measure cost from the provider (Pricing tab → Costs)",
};

function ValidationBanner({ issues }: { issues: ProductIssue[] }) {
  if (issues.length === 0) return null;
  const errors = issues.filter((i) => i.level === "error");
  const warnings = issues.filter((i) => i.level === "warning");
  // Actionable errors are cleared by running a tool, not by typing, so they
  // don't stop a save — saying so up front stops the banner reading as a wall.
  const actionable = errors.filter((e) => e.actionable).length;
  return (
    <div className="space-y-1.5">
      {errors.length > 0 && (
        <div className="space-y-1 rounded-lg bg-danger-50 p-2.5 text-xs text-danger-700 ring-1 ring-inset ring-danger-200">
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="size-4" /> {errors.length} error{errors.length === 1 ? "" : "s"} —{" "}
            {actionable === errors.length
              ? "you can still save; run the tools below to clear these"
              : "fix before saving"}
          </div>
          <ul className="ml-5 list-disc space-y-1">
            {errors.map((e, i) => (
              <li key={i}>
                {e.message}
                {e.fix && <span className="mt-0.5 block text-2xs text-danger-500">{FIX_HINTS[e.fix]}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {warnings.length > 0 && (
        <div className="space-y-1 rounded-lg bg-accent-50 p-2.5 text-xs text-accent-700 ring-1 ring-inset ring-accent-200">
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="size-4" /> {warnings.length} warning{warnings.length === 1 ? "" : "s"}
          </div>
          <ul className="ml-5 list-disc space-y-0.5">
            {warnings.map((w, i) => (
              <li key={i}>{w.message}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// ---- Sections --------------------------------------------------------------

/** Where the setup checklist can send you inside the Advanced tab: open that group on arrival. */
type AdvancedFocus = "provider" | "shipping";

type GoTo = (tab: string, focus?: AdvancedFocus) => void;

/**
 * What stands between this book and a sale, as a short list with one button per
 * gap. Replaces a row of terse links in the header: each step says what it is,
 * what state it is in, and takes you straight to where it is fixed. Collapses to
 * one reassuring line once everything is done.
 */
function ReadinessChecklist({
  product,
  update,
  onGoTo,
}: {
  product: ProductDefinition;
  update: Update;
  onGoTo: GoTo;
}) {
  const env = useAdminHealth((s) => s.runtime)?.env;
  const record = env ? verificationFor(product.provider, env) : undefined;
  const verified = env
    ? Boolean(record?.ok) && verificationCoversPages(record, product.conditions.pages)
    : Object.values(product.provider.verifiedIn ?? {}).some((v) => v?.ok);
  const measured = product.cost.table.basePerUnit > 0 || product.cost.table.perPage > 0;
  const shippingMeasured = (product.shipping.fallback ?? []).length > 0;
  const priced = product.pricing.tiers.some((t) => Object.values(t.prices).some((v) => v > 0));

  const steps: {
    id: string;
    done: boolean;
    label: string;
    detail: string;
    action: { label: string; run: () => void };
  }[] = [
    {
      id: "verified",
      done: verified,
      label: "The printer can print it",
      detail: verified
        ? `Verified on ${env ?? "the printer"}`
        : `Not verified on ${env ?? "the printer"} yet — it can't be sold until it is`,
      action: { label: "Verify", run: () => onGoTo("advanced", "provider") },
    },
    {
      id: "cost",
      done: measured,
      label: "Printing cost known",
      detail: measured ? "Measured from the printer" : "Measure it so margins and prices are real",
      action: { label: "Measure", run: () => onGoTo("pricing") },
    },
    {
      id: "shipping",
      done: shippingMeasured,
      label: "Shipping rates known",
      detail: shippingMeasured ? "Measured for this book's weight" : "Measured together with cost",
      action: { label: "Check", run: () => onGoTo("advanced", "shipping") },
    },
    {
      id: "price",
      done: priced,
      label: "Price set",
      detail: priced ? "Prices are in place" : "Set a price for each page range",
      action: { label: "Set prices", run: () => onGoTo("pricing") },
    },
    ...(product.status === "retired"
      ? []
      : [
          {
            id: "live",
            done: product.status === "active",
            label: "Switched on",
            detail: product.status === "active" ? "Offered to customers once everything above is done" : "Hidden from customers (draft)",
            action: {
              label: "Switch on",
              run: () => update((d) => ({ ...d, status: "active" as const })),
            },
          },
        ]),
  ];
  const remaining = steps.filter((s) => !s.done);

  if (remaining.length === 0) {
    return (
      <p className="flex items-center gap-2 rounded-xl bg-success-50 px-4 py-2.5 text-sm text-success-800 ring-1 ring-inset ring-success-100">
        <Check className="size-4 shrink-0" />
        Ready to sell — verified, costed, priced and switched on.
      </p>
    );
  }

  return (
    <Section
      title="Get this book ready"
      hint={`${steps.length - remaining.length} of ${steps.length} steps done`}
    >
      <ul className="divide-y divide-ink-100/70">
        {steps.map((s) => (
          <li key={s.id} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
            <span
              className={cn(
                "flex size-5 shrink-0 items-center justify-center rounded-full",
                s.done ? "bg-success-100 text-success-700" : "bg-ink-100 text-ink-300",
              )}
            >
              {s.done ? <Check className="size-3" /> : <Circle className="size-2" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className={cn("block text-sm", s.done ? "text-ink-500" : "font-medium text-ink-900")}>
                {s.label}
              </span>
              <span className="block text-xs text-ink-400">{s.detail}</span>
            </span>
            {!s.done && (
              <Button variant="secondary" size="sm" onClick={s.action.run}>
                {s.action.label}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

/**
 * The first thing you see for a book: how it's doing, how it reads in the
 * storefront, and whether it's on. Everything rarely touched is folded away
 * (display order, badges) or lives on another tab.
 */
function OverviewSection({
  product,
  update,
  onGoTo,
}: {
  product: ProductDefinition;
  update: Update;
  onGoTo: GoTo;
}) {
  const openCatalog = useAdminTab((s) => s.openCatalog);
  const p = product.presentation;
  const setP = (patch: Partial<ProductDefinition["presentation"]>) =>
    update((d) => ({ ...d, presentation: { ...d.presentation, ...patch } }));
  return (
    <div className="space-y-4">
      <ReadinessChecklist product={product} update={update} onGoTo={onGoTo} />

      <Section title="Storefront" hint="What customers read about this book.">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1 space-y-3">
            <TextField label="Name" value={p.name} onChange={(v) => setP({ name: v })} />
            <TextField label="Tagline" value={p.tagline ?? ""} placeholder="Optional one-liner" onChange={(v) => setP({ tagline: v })} />
          </div>
          <div className="space-y-1">
            <p className="text-2xs font-medium text-ink-500">Picture</p>
            <PictureThumb mediaKey={bookMediaKey(product.id)} label={p.name || "this book"} className="size-16" />
          </div>
        </div>
        <Field label="Description">
          <Textarea rows={4} value={p.description} placeholder="Markdown supported" onChange={(e) => setP({ description: e.target.value })} />
        </Field>
        <p className="text-2xs text-ink-400">
          Pictures are shared by every print book.{" "}
          <button
            type="button"
            className="underline underline-offset-2 hover:text-ink-700"
            onClick={() => openCatalog("options")}
          >
            Manage them under Print options
          </button>
          .
        </p>
      </Section>

      <Section title="Availability" hint="Only active, verified books with prices are offered to customers.">
        <Field label="Status" className="w-full sm:w-72">
          <Select
            value={product.status}
            options={[
              { value: "draft", label: "Draft (hidden)" },
              { value: "active", label: "Active (offered)" },
              { value: "retired", label: "Retired" },
            ]}
            onChange={(e) => update((d) => ({ ...d, status: e.target.value as ProductDefinition["status"] }))}
          />
        </Field>
        <p className="text-xs text-ink-500">
          {specSummary(product)} · {product.conditions.pages.min}–{product.conditions.pages.max} pages.{" "}
          <button
            type="button"
            className="underline underline-offset-2 hover:text-ink-700"
            onClick={() => onGoTo("advanced")}
          >
            Format details
          </button>
        </p>
      </Section>

      <Disclosure label="More (display order, badges)">
        <Grid cols={2}>
          <NumberField label="Display order" value={product.sortOrder} onChange={(n) => update((d) => ({ ...d, sortOrder: n }))} />
          <TextField
            label="Badges (comma-separated)"
            value={p.badges.join(", ")}
            placeholder="Bestseller, Premium"
            onChange={(v) => setP({ badges: v.split(",").map((b) => b.trim()).filter(Boolean) })}
          />
        </Grid>
      </Disclosure>
    </div>
  );
}

/**
 * Everything technical about a book, folded away. A seeded book is already right
 * here — the SKU, trim, binding, limits and shipping all come from the printer's
 * catalog — so this tab is for corrections, not routine work.
 */
function AdvancedSection({
  product,
  update,
  dirty,
  onVerified,
  focus,
}: {
  product: ProductDefinition;
  update: Update;
  dirty: boolean;
  onVerified: (config: ProductsConfig) => void;
  focus?: AdvancedFocus;
}) {
  return (
    <div className="space-y-3">
      <p className="text-xs text-ink-500">
        Technical settings. A book seeded from the print catalog is already correct here — open a
        group only to fix something.
      </p>
      <ProviderFields
        product={product}
        update={update}
        dirty={dirty}
        onVerified={onVerified}
        defaultOpen={focus === "provider"}
      />
      <SpecFields product={product} update={update} />
      <ConditionsFields product={product} update={update} />
      <ShippingSection product={product} update={update} defaultOpen={focus === "shipping"} />
      <OwnPicturesSection product={product} />
    </div>
  );
}

/**
 * The optional exception to shared pictures: a book that needs shots of its
 * own. Folded by default because almost none do — without these, the book
 * uses the default set from Print options.
 */
function OwnPicturesSection({ product }: { product: ProductDefinition }) {
  const media = useAppConfigStore((s) => s.catalogMedia);
  const key = bookMediaKey(product.id);
  const own = activePhotosFor(media, key).length;
  return (
    <Section
      title="Pictures for this book only"
      hint="Optional. Leave empty to use the shared default pictures from Print options. Uploads take effect immediately — no Save needed."
      collapsible
      defaultOpen={false}
      summary={own > 0 ? `${own} picture${own === 1 ? "" : "s"} of its own` : "Using the shared default pictures"}
    >
      <PictureRow mediaKey={key} label={product.presentation.name || "this book"} hint={specSummary(product)} />
    </Section>
  );
}

/**
 * Choice axes in the order that reads best, which is not the order they appear
 * in the code: binding leads because it's the decision everything else hangs
 * off, and the two longest lists sit side by side so the grid doesn't leave a
 * column of dead space. Fields with only one possible value are dropped.
 */
const CHOICE_AXES = (["binding", "paper", "ink", "quality", "finish", "linen", "foil"] as const)
  .map((id) => SKU_AXES.find((a) => a.id === id)!)
  .filter(isChoiceAxis);

const LINEN_WRAP_CODE = BINDING_CODES["linen-wrap"];

/**
 * Trim in inches, with the provider's code derived rather than typed. The code
 * encodes hundredths of an inch as width-then-height ("0850X0850"), which is
 * unguessable — and getting it subtly wrong yields a package that doesn't exist.
 */
function TrimPicker({ code, onChange }: { code: string; onChange: (code: string) => void }) {
  const presets = SKU_AXES.find((a) => a.id === "trim")!.options;
  const trim = parseTrimCode(code);
  const isPreset = presets.some((p) => p.code === code);

  const preset = presets.find((p) => p.code === code);

  return (
    <div className="space-y-2 rounded-lg bg-ink-50/50 p-2.5">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Field
            label="Trim size"
            hint={trim ? `Encodes as ${code}` : "Enter a width and height to build the code."}
          >
            <Select
              value={isPreset ? code : "custom"}
              options={[
                ...presets.map((p) => ({ value: p.code, label: p.label })),
                { value: "custom", label: "Custom size…" },
              ]}
              onChange={(e) => {
                if (e.target.value !== "custom") onChange(e.target.value);
              }}
            />
          </Field>
        </div>
        {/* Size is the hardest option to picture, so a size-guide shot earns its place. */}
        {preset?.mediaKey && <PictureThumb mediaKey={preset.mediaKey} label={preset.label} className="mb-1" />}
      </div>
      <Grid cols={2}>
        <NumberField
          label="Width"
          value={trim?.widthIn ?? 0}
          step="0.25"
          suffix="in"
          onChange={(n) => onChange(trimCode(n, trim?.heightIn ?? 0))}
        />
        <NumberField
          label="Height"
          value={trim?.heightIn ?? 0}
          step="0.25"
          suffix="in"
          onChange={(n) => onChange(trimCode(trim?.widthIn ?? 0, n))}
        />
      </Grid>
    </div>
  );
}

/**
 * One axis as a list of selectable cards, each explaining what it actually is
 * and showing the shared photo of it (read-only here — pictures are managed once
 * under Print options). The card reserves the space the thumbnail sits in.
 */
function OptionCards({
  axis,
  value,
  onChange,
}: {
  axis: SkuAxis;
  value: string;
  onChange: (code: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-ink-700">{axis.label}</p>
      <div role="radiogroup" aria-label={axis.label} className="space-y-1.5">
        {axis.options.map((o) => {
          const selected = o.code === value;
          return (
            <div key={o.code} className="relative">
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onChange(o.code)}
                className={cn(
                  "block w-full rounded-lg py-2 pr-2.5 text-left ring-1 ring-inset transition",
                  o.mediaKey ? "pl-16" : "pl-2.5",
                  selected ? "bg-brand-50 ring-brand-300" : "bg-white ring-ink-100 hover:bg-ink-50",
                )}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className={cn("text-xs font-semibold", selected ? "text-brand-800" : "text-ink-700")}>
                    {o.label}
                  </span>
                  <code className="font-mono text-2xs text-ink-400">{o.code}</code>
                </span>
                {o.hint && <span className="mt-0.5 block text-2xs leading-snug text-ink-500">{o.hint}</span>}
              </button>
              {o.mediaKey && (
                <PictureThumb
                  mediaKey={o.mediaKey}
                  label={o.label}
                  className="pointer-events-none absolute left-2.5 top-2"
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Assemble a `pod_package_id` from choices instead of typing 27 characters.
 *
 * The provider publishes no list of valid packages, so the only way to know a
 * combination exists is to ask it to price one. That's what "Check" does — and
 * because the provider names the supported page range when it rejects an absurd
 * page count, a successful check also tells us the real page bounds, which get
 * applied along with the SKU.
 */
function SkuBuilder({ product, update }: { product: ProductDefinition; update: Update }) {
  const checkSku = useAppConfigStore((s) => s.checkSku);
  const runtime = useAdminHealth((s) => s.runtime);
  const [open, setOpen] = useState(false);
  const [parts, setParts] = useState<SkuParts>(() => parseSku(product.provider.sku) ?? defaultSkuParts());
  const [checking, setChecking] = useState(false);
  const [entry, setEntry] = useState<SkuMatrixEntry | null>(null);

  const sku = composeSku(parts);
  const trim = parseTrimCode(parts.trim);
  // Any edit invalidates the previous verdict — it belonged to a different SKU.
  const setPart = (id: SkuAxisId, code: string) => {
    setParts((p) => {
      const next = { ...p, [id]: code };
      // Linen wrap is the only binding with a cloth and foil, and it can't be
      // without them: switching binding moves the last two letters with it.
      if (id === "binding") {
        const linen = code === LINEN_WRAP_CODE;
        if (linen && next.linen === "X") Object.assign(next, { linen: "N", foil: "G" });
        if (!linen) Object.assign(next, { linen: "X", foil: "X" });
      }
      return next;
    });
    setEntry(null);
  };

  const run = async () => {
    setChecking(true);
    try {
      const res = await checkSku(sku, { env: runtime?.env, refresh: true });
      setEntry(res.entry);
      if (!res.entry.ok) toast.error(res.entry.message ?? "The provider doesn't offer this combination.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Check failed.");
    } finally {
      setChecking(false);
    }
  };

  const applyToProduct = () => {
    if (!entry?.ok) return;
    update((d) => ({
      ...d,
      provider: { ...d.provider, sku: entry.sku },
      spec: {
        ...d.spec,
        binding: (BINDING_BY_CODE[parts.binding] ?? d.spec.binding) as ProductDefinition["spec"]["binding"],
        finish: parts.finish === "M" ? "matte" : "gloss",
        ...(trim ? { pageTrim: { width: trim.widthIn, height: trim.heightIn, unit: "in" as const } } : {}),
      },
      // The provider's own bounds beat anything hand-entered.
      conditions: entry.pages
        ? { ...d.conditions, pages: { ...d.conditions.pages, min: entry.pages.min, max: entry.pages.max } }
        : d.conditions,
    }));
    toast.success("Applied. Save, then verify.");
  };

  return (
    <div className="rounded-lg ring-1 ring-inset ring-ink-100">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-3 py-2 text-left"
      >
        <span className="text-2xs font-semibold uppercase tracking-wide text-ink-500">Build a SKU</span>
        <span className="text-xs text-ink-400">{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-ink-100 p-3">
          <p className="text-xs text-ink-500">
            The provider has no catalog to browse, so these options are a starting point rather than a
            guarantee. Check the combination to find out whether it really exists.
          </p>
          <TrimPicker code={parts.trim} onChange={(c) => setPart("trim", c)} />
          <Grid cols={2}>
            {CHOICE_AXES.filter(
              (axis) => parts.binding === LINEN_WRAP_CODE || (axis.id !== "linen" && axis.id !== "foil"),
            ).map((axis) => (
              <OptionCards
                key={axis.id}
                axis={axis}
                value={parts[axis.id]}
                onChange={(code) => setPart(axis.id, code)}
              />
            ))}
          </Grid>
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded bg-ink-50 px-2 py-1 font-mono text-xs text-ink-700">{sku}</code>
            <Button
              variant="secondary"
              size="sm"
              loading={checking}
              onClick={run}
              title="Ask the printer to price this exact combination. A price back means it's real and sellable; a refusal means this trim, binding, paper or finish combination isn't made."
            >
              Check with provider
            </Button>
            {entry?.ok && (
              <Button
                variant="primary"
                size="sm"
                onClick={applyToProduct}
                title="Make this the product's SKU. The spec and base variant above are rewritten to match it, so re-measure costs afterwards."
              >
                Use this SKU
              </Button>
            )}
          </div>
          {entry && (
            <p className={cn("text-xs", entry.ok ? "text-success-700" : "text-danger-600")}>
              {entry.ok
                ? `Exists in ${entry.env}${entry.pages ? ` · ${entry.pages.min}–${entry.pages.max} pages` : ""}${
                    entry.unitCost ? ` · from ${entry.unitCost.toFixed(2)} ${entry.currency}/book` : ""
                  }`
                : (entry.message ?? "Not available.")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** What a catalog-wide cost measurement changed, per product. */
/**
 * What the printer was measured to charge, per country and speed.
 *
 * Read-only: these are observations, not settings. Editing them would be
 * editing the answer to a question we asked the provider, and the next
 * measurement would silently discard the edit anyway.
 */
function ShippingRatesTable({ product }: { product: ProductDefinition }) {
  const registry = useAppConfigStore((s) => s.markets);
  const pricingSettings = useAppConfigStore((s) => s.pricingSettings);
  const shippingSettings = useAppConfigStore((s) => s.shippingSettings);
  // Cost is what we pay, charged is what the customer sees. The second used to
  // be unanswerable without doing the markup and FX arithmetic by hand, which
  // is exactly the arithmetic worth checking before changing a markup.
  const [view, setView] = useState<"cost" | "charged">("cost");
  const policy = destinationPolicyFor(shippingSettings, product.shipping);
  // Only markets this product still sells to. Rows for a withdrawn market are
  // kept (re-adding it shouldn't lose the measurement) but showing them here
  // would contradict the destinations below, which is worse than showing
  // nothing.
  const rows = (product.shipping.fallback ?? []).filter((r) =>
    isDestinationAllowed(registry, policy, { country: r.country }),
  );
  if (rows.length === 0) {
    return (
      <Section title="Measured shipping rates" hint="Filled in by “Measure cost from the provider”.">
        <p className="text-2xs text-ink-500">
          Nothing measured yet. Until it is, orders whose live quote fails are refused rather than
          charged a guessed amount — and we can&apos;t tell which speeds reach which countries.
        </p>
      </Section>
    );
  }
  const countries = [...new Set(rows.map((r) => r.country))];
  // Speeds on sale are listed even with no rows at all. A speed that failed to
  // measure everywhere would otherwise vanish from the table, hiding the one
  // thing worth knowing about it — that we don't know whether it works.
  const methods = [...new Set([...rows.map((r) => r.method), ...offeredMethods(shippingSettings)])];
  const measuredAt = product.shipping.fallbackMeasuredAt;
  const displayCurrency = view === "cost" ? product.cost.currency : pricingSettings.baseCurrency;

  /** One cell's amounts, in whichever view is showing. */
  const amountsFor = (row: ShippingFallbackRow, method: ShippingMethod) => {
    if (view === "cost") return { base: row.base, perCopy: row.perCopy };
    return chargedShippingTerms(product, pricingSettings, shippingSettings, row, {
      currency: pricingSettings.baseCurrency,
      method,
    });
  };

  return (
    <Section
      title="Measured shipping rates"
      hint={`What the printer quoted per destination, as a fixed amount plus an amount per copy. Used when a live quote can't be fetched.${
        measuredAt ? ` Measured ${new Date(measuredAt).toLocaleDateString()}.` : ""
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Select
          className="h-8 w-56 text-xs"
          value={view}
          options={[
            { value: "cost", label: `Cost to us (${product.cost.currency})` },
            {
              value: "charged",
              label: `Charged to customer (${pricingSettings.baseCurrency})`,
            },
          ]}
          onChange={(e) => setView(e.target.value as "cost" | "charged")}
        />
        {view === "charged" && (
          <span className="text-2xs text-ink-400">
            Includes the catalog markup and handling fee, converted at the current rate.
          </span>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-105 text-2xs">
          <thead className="text-2xs uppercase tracking-wide text-ink-400">
            <tr>
              <th className="pb-1 pr-3 text-left font-medium">Speed</th>
              {countries.map((c) => (
                <th key={c} className="pb-1 pr-3 text-right font-medium">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {methods.map((method) => (
              <tr key={method} className="border-t border-ink-100">
                <td className="py-1 pr-3 text-ink-700">{methodLabel(shippingSettings, method)}</td>
                {countries.map((country) => {
                  const row = rows.find((r) => r.method === method && r.country === country);
                  // No row and a refused row mean different things, and only one
                  // of them is a finding: "?" is a gap in our measurement, "—"
                  // is the printer telling us it doesn't go there.
                  if (!row) {
                    return (
                      <td
                        key={country}
                        className="py-1 pr-3 text-right text-ink-300"
                        title="Not measured yet — re-run to find out"
                      >
                        ?
                      </td>
                    );
                  }
                  if (!row.available) {
                    return (
                      <td key={country} className="py-1 pr-3 text-right text-ink-300" title="Not offered here">
                        —
                      </td>
                    );
                  }
                  const amounts = amountsFor(row, method);
                  if (!amounts) {
                    return (
                      <td
                        key={country}
                        className="py-1 pr-3 text-right text-ink-300"
                        title="No flat rate set for this speed — it can't be sold"
                      >
                        —
                      </td>
                    );
                  }
                  const days = transitLabel(row);
                  return (
                    <td
                      key={country}
                      className="py-1 pr-3 text-right tabular-nums text-ink-600"
                      title={`${amounts.base.toFixed(2)} + ${amounts.perCopy.toFixed(2)} per copy${
                        days ? ` · ${days}` : ""
                      }`}
                    >
                      {(amounts.base + amounts.perCopy).toFixed(2)}
                      {amounts.perCopy > 0 && (
                        <span className="text-ink-400"> +{amounts.perCopy.toFixed(2)}/ea</span>
                      )}
                      {days && <span className="block text-2xs text-ink-400">{days}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-2xs text-ink-400">
        Shown for one copy, in {displayCurrency}. A dash means the printer doesn&apos;t run that
        speed to that country, so it isn&apos;t offered there. A question mark means we haven&apos;t
        found out yet. Day counts are the printer&apos;s own estimate and include production, not
        just time in transit.
      </p>
    </Section>
  );
}

/** "5–8 days", or nothing when the printer didn't say. */
function transitLabel(row: {
  transitDaysMin?: number;
  transitDaysMax?: number;
}): string | null {
  const { transitDaysMin: min, transitDaysMax: max } = row;
  if (min == null && max == null) return null;
  if (min != null && max != null) return min === max ? `${min} days` : `${min}–${max} days`;
  return `${min ?? max} days`;
}

function CalibrationRuns({
  runs,
  onDismiss,
}: {
  runs: CatalogCalibrationRun[];
  onDismiss: () => void;
}) {
  return (
    <div className="space-y-1 rounded-lg p-3 ring-1 ring-inset ring-ink-100">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink-500">Cost measurement</span>
        <button type="button" onClick={onDismiss} className="text-xs text-ink-400 hover:text-ink-600">
          Dismiss
        </button>
      </div>
      {runs.map((r) => (
        <div key={r.productId} className="space-y-0.5">
          <div className="flex items-baseline justify-between gap-2 text-2xs">
            <span className="min-w-0 flex-1 truncate text-ink-600">{r.name}</span>
            {r.ok && r.after ? (
              <span className="shrink-0 tabular-nums text-ink-500" title={r.message}>
                {r.before.basePerUnit.toFixed(2)} → {r.after.basePerUnit.toFixed(2)} + {r.after.perPage.toFixed(3)}/pg
              </span>
            ) : (
              <span className={`shrink-0 ${r.throttled ? "text-accent-700" : "text-danger-600"}`} title={r.message}>
                {/* Throttled isn't failed. Colouring it red sends the admin
                    looking for a misconfiguration that doesn't exist. */}
                {r.throttled ? "rate-limited" : "failed"}
              </span>
            )}
          </div>
          {r.ok && r.variants && r.variants.measured < r.variants.offered && (
            <p className="text-2xs text-accent-700">
              Only {r.variants.measured} of {r.variants.offered} variants priced
              {r.variantsThrottled
                ? ` — ${r.variantsThrottled} of the rest were rate-limited, not unavailable. Re-run to price them.`
                : " — the rest fall back to the base cost."}
            </p>
          )}
          {/* A cost fit that worked while shipping didn't still leaves a
              passthrough product unsellable, so it can't be reported as green. */}
          {r.shippingMessage && <p className="text-2xs text-accent-700">{r.shippingMessage}</p>}
          {!r.ok && r.message && (
            <p className={`text-2xs ${r.throttled ? "text-accent-700" : "text-danger-500"}`}>{r.message}</p>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * Per-environment proof that the SKU can actually be printed. Verification runs
 * against the SAVED product (the backend reads the catalog, probes, and writes
 * the verdict), so unsaved edits must be committed first — otherwise you'd be
 * verifying something other than what you're looking at.
 */
function VerificationPanel({
  product,
  dirty,
  onVerified,
}: {
  product: ProductDefinition;
  dirty: boolean;
  onVerified: (config: ProductsConfig) => void;
}) {
  const verifyProducts = useAppConfigStore((s) => s.verifyProducts);
  const [busy, setBusy] = useState<ProviderEnv | null>(null);

  const run = async (env: ProviderEnv) => {
    setBusy(env);
    try {
      const summary = await verifyProducts({ env, id: product.id });
      const result = summary.results[0];
      if (!result || result.outcome === "inconclusive") {
        toast.error(`Couldn't reach a verdict: ${result?.message ?? "no response"}`);
      } else if (result.outcome === "rejected") {
        toast.error(`${env} rejected this SKU: ${result.message}`);
      } else {
        toast.success(`Verified against ${env}.`);
      }
      onVerified(summary.config);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-lg ring-1 ring-inset ring-ink-100">
      <div className="border-b border-ink-100 px-3 py-2">
        <p className="text-2xs font-semibold uppercase tracking-wide text-ink-500">SKU verification</p>
        <p className="mt-0.5 text-xs text-ink-500">
          Asks the printer to price this book at the smallest and largest page count you allow. If it
          quotes both, the SKU exists and the whole range is printable; if it refuses, the SKU is wrong
          or the range is. Nothing is ordered and nothing is charged.
        </p>
        <p className="mt-1 text-xs text-ink-400">
          Sandbox and live are <span className="font-medium">separate catalogs</span> behind separate
          credentials, so a pass in one says nothing about the other — verify whichever you&apos;re
          serving. An unverified SKU fails at print time, which is after the customer has paid, so
          nothing is offered for sale until this passes.
        </p>
      </div>
      <div className="divide-y divide-ink-100">
        {PROVIDER_ENVS.map((env) => {
          const record = verificationFor(product.provider, env);
          const covers = verificationCoversPages(record, product.conditions.pages);
          return (
            <div key={env} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <span className="text-sm font-medium capitalize text-ink-800">{env}</span>
                <p className="text-xs text-ink-500">
                  {!record ? (
                    "Never verified."
                  ) : !record.ok ? (
                    <span className="text-danger-600">Rejected: {record.error ?? "unknown reason"}</span>
                  ) : !covers ? (
                    <span className="text-accent-700">
                      Verified for {record.pages.min}–{record.pages.max} pages, but this product allows{" "}
                      {product.conditions.pages.min}–{product.conditions.pages.max}. Re-verify.
                    </span>
                  ) : (
                    <span className="text-success-700">
                      Verified {record.pages.min}–{record.pages.max} pages on{" "}
                      {new Date(record.at).toLocaleDateString()}.
                    </span>
                  )}
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                loading={busy === env}
                disabled={busy != null || dirty || !product.provider.sku.trim()}
                title={
                  dirty
                    ? "Save your changes first — verification runs against the saved product."
                    : `Ask the ${env} print catalog to price this SKU at ${product.conditions.pages.min} and ${product.conditions.pages.max} pages, and record the verdict`
                }
                onClick={() => run(env)}
              >
                Verify {env}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ProviderFields({
  product,
  update,
  dirty,
  onVerified,
  defaultOpen = false,
}: {
  product: ProductDefinition;
  update: Update;
  dirty: boolean;
  onVerified: (config: ProductsConfig) => void;
  defaultOpen?: boolean;
}) {
  const pr = product.provider;
  const setPr = (patch: Partial<ProductDefinition["provider"]>) =>
    update((d) => ({ ...d, provider: { ...d.provider, ...patch } }));
  return (
    <Section
      title="Print provider & SKU"
      hint="Which provider prints and ships this book. Their API handles quotes and orders."
      collapsible
      defaultOpen={defaultOpen}
      summary={`${PROVIDER_LABELS[pr.id]} · ${pr.sku || "no SKU yet"}`}
    >
      <Field label="Provider" className="w-full sm:w-72">
        <Select
          value={pr.id}
          options={FULFILLMENT_PROVIDERS.map((id) => ({ value: id, label: PROVIDER_LABELS[id] }))}
          onChange={(e) => setPr({ id: e.target.value as ProductDefinition["provider"]["id"] })}
        />
      </Field>
      <TextField label="Provider SKU" value={pr.sku} placeholder="e.g. 0850X0850FCPRECW080CW444GXX" onChange={(v) => setPr({ sku: v })} />
      {pr.id === "lulu" && (
        <>
          <SkuBuilder product={product} update={update} />
          <VerificationPanel product={product} dirty={dirty} onVerified={onVerified} />
        </>
      )}
      <Disclosure label="Print areas">
        <Grid cols={3}>
          <TextField label="Interior" value={pr.printAreas.interior} onChange={(v) => setPr({ printAreas: { ...pr.printAreas, interior: v } })} />
          <TextField label="Cover" value={pr.printAreas.cover ?? ""} onChange={(v) => setPr({ printAreas: { ...pr.printAreas, cover: v } })} />
          <TextField label="Spine" value={pr.printAreas.spine ?? ""} onChange={(v) => setPr({ printAreas: { ...pr.printAreas, spine: v || undefined } })} />
        </Grid>
      </Disclosure>
    </Section>
  );
}

function SpecFields({ product, update }: { product: ProductDefinition; update: Update }) {
  const s = product.spec;
  const setS = (patch: Partial<ProductDefinition["spec"]>) => update((d) => ({ ...d, spec: { ...d.spec, ...patch } }));
  const setCover = (patch: Partial<ProductDefinition["spec"]["cover"]>) =>
    update((d) => ({ ...d, spec: { ...d.spec, cover: { ...d.spec.cover, ...patch } } }));
  return (
    <Section
      title="Size & binding"
      hint="Binding and finish drive print specs and page-count rules. Normally these follow the SKU — change them only to correct a mismatch."
      collapsible
      defaultOpen={false}
      summary={specSummary(product)}
    >
      <Grid cols={3}>
        <Field label="Binding">
          <Select value={s.binding} options={BINDINGS.map((b) => ({ value: b, label: b }))} onChange={(e) => setS({ binding: e.target.value as ProductDefinition["spec"]["binding"] })} />
        </Field>
        <Field label="Finish">
          <Select value={s.finish} options={FINISHES.map((f) => ({ value: f, label: f }))} onChange={(e) => setS({ finish: e.target.value as ProductDefinition["spec"]["finish"] })} />
        </Field>
        <Field label="Orientation">
          <Select value={s.orientation} options={ORIENTATIONS.map((o) => ({ value: o, label: o }))} onChange={(e) => setS({ orientation: e.target.value as ProductDefinition["spec"]["orientation"] })} />
        </Field>
      </Grid>
      <Grid cols={3}>
        <NumberField label="Page width" value={s.pageTrim.width} step="0.01" suffix={s.pageTrim.unit} onChange={(n) => setS({ pageTrim: { ...s.pageTrim, width: n } })} />
        <NumberField label="Page height" value={s.pageTrim.height} step="0.01" suffix={s.pageTrim.unit} onChange={(n) => setS({ pageTrim: { ...s.pageTrim, height: n } })} />
        <Field label="Unit">
          <Select value={s.pageTrim.unit} options={[{ value: "in", label: "inches" }, { value: "mm", label: "mm" }]} onChange={(e) => setS({ pageTrim: { ...s.pageTrim, unit: e.target.value as "in" | "mm" } })} />
        </Field>
      </Grid>
      <Disclosure label="Print spec (bleed, DPI, cover)">
        <Grid cols={3}>
          <TextField label="Paper" value={s.paperLabel ?? ""} placeholder="80# coated white" onChange={(v) => setS({ paperLabel: v })} />
          <NumberField label="Bleed (reference only)" value={s.bleed.value} step="0.001" suffix={s.bleed.unit} onChange={(n) => setS({ bleed: { ...s.bleed, value: n } })} />
          <NumberField label="Interior DPI (reference only)" value={s.interiorDpi} step="1" onChange={(n) => setS({ interiorDpi: n })} />
          <NumberField label="Cover DPI (reference only)" value={s.coverDpi} step="1" onChange={(n) => setS({ coverDpi: n })} />
        </Grid>
        <Grid cols={3}>
          <Field label="Cover differs from page">
            <Select value={s.cover.differsFromPage ? "yes" : "no"} options={[{ value: "no", label: "Same as page" }, { value: "yes", label: "Differs" }]} onChange={(e) => setCover({ differsFromPage: e.target.value === "yes" })} />
          </Field>
          <Field label="Cover sizing">
            <Select
              value={s.cover.sizing.mode}
              options={[{ value: "providerComputed", label: "Provider-computed" }, { value: "fixed", label: "Fixed dimensions" }]}
              onChange={(e) => {
                const mode = e.target.value as "providerComputed" | "fixed";
                setCover(
                  mode === "providerComputed"
                    ? { sizing: { mode } }
                    : {
                        sizing: {
                          mode,
                          front: { ...s.pageTrim },
                          back: { ...s.pageTrim },
                          spine: { mode: "perPage", mmPerPage: 0.06, baseMm: 3 },
                        },
                      },
                );
              }}
            />
          </Field>
          {s.cover.differsFromPage && (
            <NumberField label="Wrap margin" value={s.cover.wrapMarginIn ?? 0} step="0.05" suffix="in" onChange={(n) => setCover({ wrapMarginIn: n })} />
          )}
        </Grid>
      </Disclosure>
    </Section>
  );
}

function ConditionsFields({ product, update }: { product: ProductDefinition; update: Update }) {
  const c = product.conditions;
  const plans = useAppConfigStore((s) => s.plans.plans);
  const access = productAccessOf(c);
  const setC = (patch: Partial<ProductDefinition["conditions"]>) =>
    update((d) => ({ ...d, conditions: { ...d.conditions, ...patch } }));
  const setAccess = (patch: Partial<ProductAccess>) =>
    update((d) => ({ ...d, conditions: { ...d.conditions, access: { ...productAccessOf(d.conditions), ...patch } } }));
  return (
    <div className="space-y-3">
    <Section
      title="Page & copy limits"
      hint="Allowed interior page range (step = the multiple the count must align to, e.g. 4 for saddle-stitch) and order quantity."
      collapsible
      defaultOpen={false}
      summary={`${c.pages.min}–${c.pages.max} pages · ${c.copies.min}–${c.copies.max} copies`}
    >
      <Grid cols={3}>
        <NumberField label="Min pages" value={c.pages.min} onChange={(n) => setC({ pages: { ...c.pages, min: n } })} />
        <NumberField label="Max pages" value={c.pages.max} onChange={(n) => setC({ pages: { ...c.pages, max: n } })} />
        <NumberField label="Page step" value={c.pages.step} min={1} onChange={(n) => setC({ pages: { ...c.pages, step: n } })} />
      </Grid>
      <Grid cols={2}>
        <NumberField label="Min copies" value={c.copies.min} min={1} onChange={(n) => setC({ copies: { ...c.copies, min: n } })} />
        <NumberField label="Max copies" value={c.copies.max} min={1} onChange={(n) => setC({ copies: { ...c.copies, max: n } })} />
      </Grid>
      <Disclosure label="Custom rules">
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" leftIcon={<Plus className="size-3.5" />} onClick={() => setC({ custom: [...c.custom, { kind: "note", key: "note", message: "" }] })}>
            Add rule
          </Button>
        </div>
        {c.custom.length === 0 ? (
          <p className="text-2xs text-ink-400">No custom rules.</p>
        ) : (
          c.custom.map((rule, i) => {
            const replace = (next: ProductDefinition["conditions"]["custom"][number]) =>
              setC({ custom: c.custom.map((x, idx) => (idx === i ? next : x)) });
            return (
              <div key={i} className="flex flex-wrap items-end gap-2 rounded-md bg-white p-2 ring-1 ring-inset ring-ink-100">
                <Field label="Kind" className="w-44">
                  <Select
                    value={rule.kind}
                    options={[
                      { value: "minOrderValue", label: "Min order value" },
                      { value: "spineTextMinPages", label: "Spine text min pages" },
                      { value: "ageGate", label: "Age gate" },
                      { value: "note", label: "Note" },
                    ]}
                    onChange={(e) => {
                      const kind = e.target.value as ProductDefinition["conditions"]["custom"][number]["kind"];
                      if (kind === "minOrderValue") replace({ kind, amount: 0, currency: "USD" });
                      else if (kind === "spineTextMinPages") replace({ kind, pages: 80 });
                      else if (kind === "ageGate") replace({ kind, minAge: 0 });
                      else replace({ kind: "note", key: "note", message: "" });
                    }}
                  />
                </Field>
                {rule.kind === "minOrderValue" && (
                  <>
                    <NumberField label="Amount" value={rule.amount} step="0.01" className="w-28" onChange={(n) => replace({ ...rule, amount: n })} />
                    <TextField label="Currency" value={rule.currency} className="w-24" onChange={(v) => replace({ ...rule, currency: v.toUpperCase() })} />
                  </>
                )}
                {rule.kind === "spineTextMinPages" && <NumberField label="Min pages" value={rule.pages} className="w-28" onChange={(n) => replace({ ...rule, pages: n })} />}
                {rule.kind === "ageGate" && <NumberField label="Min age" value={rule.minAge} className="w-28" onChange={(n) => replace({ ...rule, minAge: n })} />}
                {rule.kind === "note" && <TextField label="Message" value={rule.message} className="flex-1 min-w-40" onChange={(v) => replace({ ...rule, message: v })} />}
                <Button variant="ghost" size="sm" leftIcon={<Trash2 className="size-3.5" />} onClick={() => setC({ custom: c.custom.filter((_, idx) => idx !== i) })} />
              </div>
            );
          })
        )}
      </Disclosure>
    </Section>

      <Section
        title="Subscription access"
        hint="Restrict who can order this product based on their subscription."
        collapsible
        defaultOpen={false}
        summary={
          access.mode === "public"
            ? "Anyone can order"
            : access.mode === "subscribersOnly"
              ? "Subscribers only"
              : `${access.planIds.length} plan${access.planIds.length === 1 ? "" : "s"}`
        }
      >
        <Field label="Who can order" className="w-full sm:w-72">
          <Select
            value={access.mode}
            options={[
              { value: "public", label: "Anyone" },
              { value: "subscribersOnly", label: "Subscribers only (any paid plan)" },
              { value: "plans", label: "Specific plans" },
            ]}
            onChange={(e) => setAccess({ mode: e.target.value as ProductAccess["mode"] })}
          />
        </Field>
        {access.mode === "plans" && (
          <div className="space-y-1.5">
            <p className="text-2xs text-ink-400">Only buyers on the selected plans can order this product.</p>
            {plans.length === 0 ? (
              <p className="text-2xs text-ink-400">No plans configured yet — add them under the Plans tab.</p>
            ) : (
              plans
                .slice()
                .sort((a, b) => a.sortOrder - b.sortOrder)
                .map((pl) => {
                  const checked = access.planIds.includes(pl.id);
                  return (
                    <label key={pl.id} className="flex items-center gap-2 text-sm text-ink-700">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setAccess({
                            planIds: e.target.checked
                              ? [...access.planIds, pl.id]
                              : access.planIds.filter((x) => x !== pl.id),
                          })
                        }
                        className="size-4 rounded border-ink-300 text-brand-600 focus:ring-brand-400"
                      />
                      {pl.name}
                      {pl.isFree ? " (free)" : ""}
                    </label>
                  );
                })
            )}
          </div>
        )}
      </Section>
    </div>
  );
}

/**
 * Shipping, per product — evidence and one escape hatch.
 *
 * Speeds, markup and handling used to be edited here, once per product. They
 * are catalog-wide now (Configuration → Markets), because none of them ever
 * varied by book: five copies of one decision could only drift, and a speed
 * enabled on three products and forgotten on the fourth was invisible until a
 * customer couldn't pick it.
 *
 * What's left is what genuinely belongs to this book — the rates the printer
 * quoted for its weight, and the rare "this format can't go there".
 */
function ShippingSection({
  product,
  update,
  defaultOpen = false,
}: {
  product: ProductDefinition;
  update: Update;
  defaultOpen?: boolean;
}) {
  const sh = product.shipping;
  const shippingSettings = useAppConfigStore((s) => s.shippingSettings);
  const setConfigTab = useAdminTab((s) => s.setConfigTab);
  const setSh = (patch: Partial<ProductDefinition["shipping"]>) =>
    update((d) => ({ ...d, shipping: { ...d.shipping, ...patch } }));
  const rows = sh.fallback ?? [];
  const offered = offeredMethods(shippingSettings);
  const mode = shippingSettings.pricing.mode;
  const modeLabel =
    mode === "passthrough"
      ? "the printer's cost"
      : mode === "free"
        ? "nothing (free shipping)"
        : "a flat rate per speed";

  const measuredCountries = new Set(rows.filter((r) => r.available).map((r) => r.country)).size;

  return (
    <Section
      title="Shipping"
      hint="What the printer quoted for this book. Speeds, markup and handling are catalog-wide and set once under Markets & shipping — not here."
      collapsible
      defaultOpen={defaultOpen}
      summary={
        offered.length === 0
          ? "No shipping speeds are on sale"
          : `${offered.map((m) => methodLabel(shippingSettings, m)).join(", ")} · customers pay ${modeLabel} · ${
              measuredCountries === 0
                ? "not measured yet"
                : `${measuredCountries} countr${measuredCountries === 1 ? "y" : "ies"} measured`
            }`
      }
    >
      {offered.length === 0 && (
        <p className="text-2xs text-danger-600">
          No shipping speeds are on sale — nothing in the catalog can be ordered anywhere.
        </p>
      )}
      <p className="text-2xs text-ink-500">
        Shipping is priced by weight, so a thin paperback and a thick casewrap to the same address
        are different numbers. Which countries a speed reaches is discovered, not chosen: the printer
        decides, and we sell whatever it will carry.{" "}
        <button
          type="button"
          className="underline underline-offset-2 hover:text-ink-700"
          onClick={() => setConfigTab("markets")}
        >
          Change speeds and markup in Markets &amp; shipping
        </button>
        .
      </p>

      <ShippingRatesTable product={product} />

      <DestinationOverrideSection
        product={product}
        rows={rows}
        onChange={(destinationsOverride) => setSh({ destinationsOverride })}
      />
    </Section>
  );
}

/**
 * The per-product destination escape hatch, off by default.
 *
 * Off is the important part. Where the catalog ships is one decision, made
 * under Configuration → Markets; having every product restate it meant opening
 * a country updated the market list and changed nothing, because each product
 * carried a frozen allowlist written before that country existed.
 *
 * So this stays collapsed until someone deliberately opens it, and turning it
 * on is a claim about THIS format — too heavy, too large, a carrier that won't
 * take it — rather than a copy of the catalog's answer.
 */
function DestinationOverrideSection({
  product,
  rows,
  onChange,
}: {
  product: ProductDefinition;
  rows: ShippingFallbackRow[];
  onChange: (dest: GeoPolicy | undefined) => void;
}) {
  const registry = useAppConfigStore((s) => s.markets);
  const shippingSettings = useAppConfigStore((s) => s.shippingSettings);
  const override = product.shipping.destinationsOverride;
  const open = useMemo(() => enabledMarkets(registry), [registry]);
  const policy = destinationPolicyFor(shippingSettings, product.shipping);
  const selected = open.filter((c) => isDestinationAllowed(registry, policy, { country: c }));

  const toggle = (country: string, on: boolean) => {
    const next = on ? [...selected, country] : selected.filter((c) => c !== country);
    // Always written as an allowlist. A stored blocklist is read correctly but
    // never produced here: two ways to express one intent is how a policy ends
    // up meaning the opposite of what it reads like.
    onChange({ mode: "allowlist", countries: [...new Set(next)], regions: {} });
  };

  return (
    <Section
      title="Where it ships"
      hint="Inherited from the catalog unless this format specifically can't go somewhere."
    >
      {!override ? (
        <div className="space-y-1.5">
          <p className="text-2xs text-ink-500">
            Ships everywhere the catalog does — {selected.length} market
            {selected.length === 1 ? "" : "s"}, and it picks up new ones automatically.
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onChange({ mode: "allowlist", countries: selected, regions: {} })}
          >
            Restrict this product
          </Button>
        </div>
      ) : (
        <>
          <div className="space-y-1.5">
            {open.map((country) => {
              const on = selected.includes(country);
              const measured = rows.filter((r) => r.country === country);
              const priced = measured.filter((r) => r.available).length;
              return (
                <div key={country} className="flex flex-wrap items-center gap-2">
                  <label className="flex w-56 items-center gap-2 text-sm text-ink-700">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={(e) => toggle(country, e.target.checked)}
                      className="size-4 rounded border-ink-300 text-brand-600 focus:ring-brand-400"
                    />
                    <span>
                      {countryFlag(country)} {countryLabel(country)}
                    </span>
                  </label>
                  {on && measured.length === 0 && (
                    <span className="text-2xs text-accent-700">
                      No shipping measured — orders here need a live quote and are refused if one
                      can&apos;t be fetched.
                    </span>
                  )}
                  {on && measured.length > 0 && priced === 0 && (
                    <span className="text-2xs text-danger-600">
                      The printer quotes no speed here — orders will fail.
                    </span>
                  )}
                  {on && priced > 0 && (
                    <span className="text-2xs text-ink-400">
                      {priced} speed{priced === 1 ? "" : "s"} available
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          {selected.length === 0 && (
            <p className="text-2xs text-danger-600">
              No markets selected — this product can&apos;t be ordered anywhere.
            </p>
          )}
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => onChange(undefined)}>
              Follow the catalog again
            </Button>
            <span className="text-2xs text-ink-400">
              While restricted, this product does NOT pick up newly opened markets.
            </span>
          </div>
        </>
      )}
    </Section>
  );
}

