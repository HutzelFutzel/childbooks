/**
 * The currency to show and charge a digital item in, for the buyer at hand.
 *
 * Uses the buyer's country — the one they picked, else the geo guess — and NOT
 * `useShipCountry().country`, which blanks countries we don't print to: an
 * ebook or a Spark pack has nothing to ship, so a buyer in a market without
 * print still deserves their own currency.
 *
 * `isPriced` should be stable or cheap; it decides whether the local currency
 * can actually be sold in (see {@link currencyForBuyer}).
 */
"use client";

import { currencyForBuyer } from "../../core/config/countries";
import type { CurrencyCode } from "../../core/config/products";
import { useAppConfigStore } from "../../state/appConfigStore";
import { storefrontPlans } from "../billing/plans/perks";
import { useShipCountry } from "./useShipCountry";

export function useBuyerCurrency(isPriced: (currency: string) => boolean): CurrencyCode {
  const { chosen, detected } = useShipCountry();
  const supported = useAppConfigStore((s) => s.pricingSettings.currencies);
  const base = useAppConfigStore((s) => s.pricingSettings.baseCurrency);
  return currencyForBuyer(chosen || detected, supported, base, isPriced) as CurrencyCode;
}

/** For Spark packs: local only when every pack on sale has a price in it. */
export function useSparkPackCurrency(): CurrencyCode {
  const packs = useAppConfigStore((s) => s.sparks.packs);
  return useBuyerCurrency((c) => {
    const active = packs.filter((p) => p.active);
    return active.length > 0 && active.every((p) => (p.prices[c] ?? 0) > 0);
  });
}

/** For the ebook: local only when the ebook has a price in it. */
export function useEbookCurrency(): CurrencyCode {
  const prices = useAppConfigStore((s) => s.pricingSettings.ebook.prices);
  return useBuyerCurrency((c) => (prices[c] ?? 0) > 0);
}

/**
 * For memberships: local only when every paid plan on the storefront has an
 * active monthly price in it — a half-priced grid would leave some cards
 * reading "not available". The server charges the Stripe price for this
 * currency, so it must exist there too.
 */
export function usePlanCurrency(): CurrencyCode {
  const plans = useAppConfigStore((s) => s.plans.plans);
  return useBuyerCurrency((c) => {
    const paid = storefrontPlans(plans).filter((p) => !p.isFree);
    return paid.length > 0 && paid.every((p) => Boolean(p.prices[c]?.month));
  });
}
