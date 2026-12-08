/**
 * **Currency coverage** — every price the admin configures must exist in each
 * currency we sell in: USD, EUR and GBP.
 *
 * A missing price is not cosmetic. Checkout bills a buyer in their own currency
 * only when the item is priced in it, so an item without a EUR price quietly
 * charges a German buyer in dollars; a print tier without one can't be quoted
 * at all. This module finds every such gap so the admin can show it loudly —
 * per field in each editor, and as one list on every admin page.
 *
 * Pure and synchronous, like `configHealth`: it runs live against the config
 * the admin is looking at.
 */
import type { BillingInterval } from "./plans";
import type { PageTier, PricingSettings } from "./products";
import type { SparkPack } from "./sparks";
import type { VariantChoice } from "./variants";

/** The currencies every price must be configured in. */
export const REQUIRED_CURRENCIES: readonly string[] = ["USD", "EUR", "GBP"];

/** Required currencies plus any other the catalog accepts, upper-cased, base first. */
export function requiredCurrencies(settings?: Pick<PricingSettings, "currencies" | "baseCurrency"> | null): string[] {
  const all = [settings?.baseCurrency ?? "", ...REQUIRED_CURRENCIES, ...(settings?.currencies ?? [])]
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
  return [...new Set(all)];
}

/** The currencies of `required` that `prices` has no positive amount for. */
export function missingPriceCurrencies(
  prices: Readonly<Record<string, number | null | undefined>> | null | undefined,
  required: readonly string[],
): string[] {
  return required.filter((c) => !(typeof prices?.[c] === "number" && (prices[c] as number) > 0));
}

export type CoverageArea = "settings" | "print" | "ebook" | "pack" | "plan";

export interface CurrencyGap {
  area: CoverageArea;
  /** Stable id of the thing to fix (product, pack, plan id; or a settings key). */
  itemId: string;
  /** What to fix, as the admin reads it: "Medium pack", "Storyteller · yearly". */
  label: string;
  /** Currencies with no price. */
  missing: string[];
  /** One line on what happens to buyers until it's fixed. */
  consequence: string;
}

const CONSEQUENCE = {
  print: "can't be quoted for buyers in that currency",
  digital: "is charged in the base currency instead, at whatever that converts to",
  variant: "adds nothing to the price in that currency, so the upgrade is given away",
  memberEbook: "members fall back to the regular ebook price in that currency",
  settings: "prices in that currency can't be converted or checked for margin",
};

/** Gaps in one product's page tiers. */
export function tierGaps(tiers: readonly PageTier[], required: readonly string[]): string[] {
  const missing = new Set<string>();
  for (const tier of tiers) for (const c of missingPriceCurrencies(tier.prices, required)) missing.add(c);
  return required.filter((c) => missing.has(c));
}

/**
 * Gaps in a variant option's surcharge (which may be negative, for a cheaper
 * option). A surcharge of 0 everywhere is a deliberate same-price option; one
 * set in some currencies and not others is a gap.
 */
export function variantDeltaGaps(choice: VariantChoice, required: readonly string[]): string[] {
  const delta = choice.priceDelta ?? {};
  const priced = (c: string) => Boolean(delta[c] && (delta[c].perCopy !== 0 || delta[c].perPage !== 0));
  if (!required.some(priced)) return [];
  return required.filter((c) => !priced(c));
}

/**
 * Gaps in a plan's prices, per interval it is sold on. An interval counts as
 * sold when any currency prices it, so a monthly-only plan isn't asked for a
 * yearly price.
 */
export function planPriceGaps(
  prices: Readonly<Record<string, Partial<Record<BillingInterval, unknown>> | undefined>>,
  required: readonly string[],
): Partial<Record<BillingInterval, string[]>> {
  const out: Partial<Record<BillingInterval, string[]>> = {};
  for (const interval of ["month", "year"] as const) {
    const sold = Object.values(prices).some((byInterval) => Boolean(byInterval?.[interval]));
    if (!sold) continue;
    const missing = required.filter((c) => !prices[c]?.[interval]);
    if (missing.length > 0) out[interval] = missing;
  }
  return out;
}

export interface CoverageArgs {
  settings: PricingSettings;
  packs: readonly SparkPack[];
  /** Print products; only active ones are checked. */
  products: readonly {
    id: string;
    status: string;
    presentation: { name: string };
    pricing: { tiers: readonly PageTier[] };
    variants?: { options: Readonly<Record<string, readonly VariantChoice[]>> };
  }[];
  /** Paid plans with their ACTIVE prices (`PublicPlan` already has only those). */
  plans: readonly {
    id: string;
    name: string;
    isFree: boolean;
    status?: string;
    prices: Readonly<Record<string, Partial<Record<BillingInterval, unknown>> | undefined>>;
  }[];
}

const INTERVAL_LABEL: Record<BillingInterval, string> = { month: "monthly", year: "yearly" };

/** Every price, anywhere in the catalog, missing in a required currency. */
export function currencyGaps(args: CoverageArgs): CurrencyGap[] {
  const { settings } = args;
  const required = requiredCurrencies(settings);
  const gaps: CurrencyGap[] = [];
  const push = (gap: Omit<CurrencyGap, "missing">, missing: string[]) => {
    if (missing.length > 0) gaps.push({ ...gap, missing });
  };

  // ---- Financial settings: the currencies themselves --------------------------
  const accepted = new Set(settings.currencies.map((c) => c.toUpperCase()));
  push(
    {
      area: "settings",
      itemId: "currencies",
      label: "Accepted currencies",
      consequence: "buyers in that currency are charged in the base currency for everything",
    },
    REQUIRED_CURRENCIES.filter((c) => !accepted.has(c)),
  );
  const base = settings.baseCurrency.toUpperCase();
  push(
    { area: "settings", itemId: "fx", label: "Exchange rates", consequence: CONSEQUENCE.settings },
    required.filter((c) => c !== base && !((settings.fx.rates[c] ?? 0) > 0)),
  );

  // ---- Print ------------------------------------------------------------------
  for (const p of args.products) {
    if (p.status !== "active") continue;
    push(
      { area: "print", itemId: p.id, label: `${p.presentation.name} · page prices`, consequence: CONSEQUENCE.print },
      tierGaps(p.pricing.tiers, required),
    );
    for (const [axis, choices] of Object.entries(p.variants?.options ?? {})) {
      for (const choice of choices) {
        push(
          {
            area: "print",
            itemId: p.id,
            label: `${p.presentation.name} · ${axis} “${choice.value}” surcharge`,
            consequence: CONSEQUENCE.variant,
          },
          variantDeltaGaps(choice, required),
        );
      }
    }
  }

  // ---- Ebook ------------------------------------------------------------------
  if (settings.ebook.enabled) {
    push(
      { area: "ebook", itemId: "ebook", label: "Ebook price", consequence: CONSEQUENCE.digital },
      missingPriceCurrencies(settings.ebook.prices, required),
    );
    for (const plan of args.plans) {
      const overrides = settings.ebook.planPrices[plan.id];
      if (!overrides) continue;
      // 0 is a real member price here (included free), so only absence is a gap.
      push(
        {
          area: "ebook",
          itemId: `member:${plan.id}`,
          label: `Ebook price for ${plan.name} members`,
          consequence: CONSEQUENCE.memberEbook,
        },
        required.filter((c) => typeof overrides[c] !== "number"),
      );
    }
  }

  // ---- Spark packs --------------------------------------------------------------
  for (const pack of args.packs) {
    if (!pack.active) continue;
    push(
      { area: "pack", itemId: pack.id, label: `${pack.label} Spark pack`, consequence: CONSEQUENCE.digital },
      missingPriceCurrencies(pack.prices, required),
    );
  }

  // ---- Membership plans ---------------------------------------------------------
  for (const plan of args.plans) {
    if (plan.isFree || (plan.status && plan.status !== "active")) continue;
    for (const [interval, missing] of Object.entries(planPriceGaps(plan.prices, required))) {
      push(
        {
          area: "plan",
          itemId: plan.id,
          label: `${plan.name} · ${INTERVAL_LABEL[interval as BillingInterval]}`,
          consequence: CONSEQUENCE.digital,
        },
        missing ?? [],
      );
    }
  }

  return gaps;
}
