"use client";

/**
 * Loud warnings for prices missing in a required currency (USD, EUR, GBP).
 *
 * - {@link CurrencyCoverageBanner}: one red panel at the top of EVERY admin
 *   page, listing each gap with a way to the editor that fixes it.
 * - {@link MissingCurrencyNote}: the same warning inline, next to the price
 *   fields it is about.
 * - {@link missingPriceInputClass}: marks an empty price field red.
 *
 * The gaps themselves come from `core/config/currencyCoverage`.
 */
import { useMemo, useState } from "react";
import { AlertOctagon, ChevronDown } from "lucide-react";
import {
  currencyGaps,
  requiredCurrencies,
  type CoverageArea,
  type CurrencyGap,
} from "../../core/config/currencyCoverage";
import { useAppConfigStore } from "../../state/appConfigStore";
import { Button } from "../components/Button";
import { cn } from "../lib/cn";
import { useAdminTab } from "./adminTabStore";
import { useConfigDocsStatus } from "./ConfigReady";

const COVERAGE_DOCS = ["pricingSettings", "sparks", "plans", "products"] as const;

/** The currencies every price field must be filled in, for editors to loop over. */
export function useRequiredCurrencies(): string[] {
  const settings = useAppConfigStore((s) => s.pricingSettings);
  return useMemo(() => requiredCurrencies(settings), [settings]);
}

/** Every gap in the live config; `ready` is false until the docs have loaded (no false alarms from defaults). */
export function useCurrencyGaps(): { gaps: CurrencyGap[]; ready: boolean } {
  const { ready } = useConfigDocsStatus(COVERAGE_DOCS);
  const settings = useAppConfigStore((s) => s.pricingSettings);
  const packs = useAppConfigStore((s) => s.sparks.packs);
  const plans = useAppConfigStore((s) => s.plans.plans);
  const products = useAppConfigStore((s) => s.products.products);
  const gaps = useMemo(
    () =>
      currencyGaps({
        settings,
        packs,
        plans,
        // The public projection carries the full tiers and variant surcharges.
        products: products.map((p) => ({
          id: p.id,
          status: p.status,
          presentation: { name: p.name },
          pricing: { tiers: p.priceTiers ?? [] },
          variants: p.variants,
        })),
      }),
    [settings, packs, plans, products],
  );
  return { gaps: ready ? gaps : [], ready };
}

const AREA_LABEL: Record<CoverageArea, string> = {
  settings: "Financial settings",
  print: "Print books",
  ebook: "Ebook",
  pack: "Spark packs",
  plan: "Memberships",
};

const AREA_ORDER: CoverageArea[] = ["settings", "print", "ebook", "pack", "plan"];

/** Shown at the top of every admin page while any price is missing a currency. */
export function CurrencyCoverageBanner() {
  const { gaps } = useCurrencyGaps();
  const setConfigTab = useAdminTab((s) => s.setConfigTab);
  const openCatalog = useAdminTab((s) => s.openCatalog);
  const [open, setOpen] = useState(true);
  if (gaps.length === 0) return null;

  const currencies = [...new Set(gaps.flatMap((g) => g.missing))].sort();
  const goto = (area: CoverageArea) => {
    if (area === "settings") setConfigTab("financial");
    else if (area === "plan") setConfigTab("memberships");
    else openCatalog(area === "pack" ? "packs" : area);
  };

  return (
    <section
      role="alert"
      className="mb-5 rounded-2xl border-2 border-danger-300 bg-danger-50 px-4 py-3 text-danger-900"
    >
      <div className="flex flex-wrap items-center gap-3">
        <AlertOctagon className="size-5 shrink-0 text-danger-600" aria-hidden />
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-semibold">
            {gaps.length} {gaps.length === 1 ? "price is" : "prices are"} missing in {currencies.join(", ")}.
          </span>{" "}
          Every price must be set in USD, EUR and GBP. Until it is, buyers paying in that currency are
          charged in another one or can&apos;t buy.
        </p>
        <Button
          variant="ghost"
          size="xs"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          rightIcon={<ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />}
        >
          {open ? "Hide" : "Show"}
        </Button>
      </div>
      {open && (
        <div className="mt-3 space-y-3">
          {AREA_ORDER.map((area) => {
            const list = gaps.filter((g) => g.area === area);
            if (list.length === 0) return null;
            return (
              <div key={area} className="rounded-xl bg-white/70 px-3 py-2 ring-1 ring-danger-200">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{AREA_LABEL[area]}</span>
                  <Button variant="secondary" size="xs" onClick={() => goto(area)}>
                    Fix in {AREA_LABEL[area]}
                  </Button>
                </div>
                <ul className="mt-1.5 space-y-1 text-xs text-danger-800">
                  {list.map((g, i) => (
                    <li key={`${g.itemId}-${i}`}>
                      <span className="font-medium">{g.label}</span>: no {g.missing.join(", ")} price — {g.consequence}.
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** Inline warning next to the price fields it concerns; renders nothing when nothing is missing. */
export function MissingCurrencyNote({
  missing,
  what = "price",
  className,
}: {
  missing: readonly string[];
  /** What is missing, e.g. "price" or "monthly price". */
  what?: string;
  className?: string;
}) {
  if (missing.length === 0) return null;
  return (
    <p
      role="alert"
      className={cn(
        "flex items-start gap-1.5 rounded-xl border border-danger-300 bg-danger-50 px-2.5 py-1.5 text-xs font-medium text-danger-800",
        className,
      )}
    >
      <AlertOctagon className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>
        No {missing.join(", ")} {what}. Set it in all of USD, EUR and GBP, or buyers in that currency can&apos;t be
        charged correctly.
      </span>
    </p>
  );
}

/** Classes that mark an empty, required price input. */
export function missingPriceInputClass(missing: boolean): string {
  return missing ? "border-danger-400 bg-danger-50 ring-1 ring-danger-300" : "";
}
