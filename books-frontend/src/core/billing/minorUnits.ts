/**
 * Currency minor units, shared by every piece of money arithmetic.
 *
 * Its own module so the discount stack and the quote can both use it without
 * importing each other.
 */

const ZERO_DECIMAL = new Set([
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "JPY",
  "KMF",
  "KRW",
  "MGA",
  "PYG",
  "RWF",
  "VND",
  "VUV",
  "XAF",
  "XOF",
  "XPF",
]);
// Stripe keeps two-decimal API amounts for these even though they have no
// fractional unit in practice: the amount must end in 00.
const COMPAT_TWO_DECIMAL = new Set(["ISK", "UGX"]);

/** The granularity every charged amount in `currency` must be a multiple of. */
export function minorStep(currency: string): number {
  return COMPAT_TWO_DECIMAL.has(currency.toUpperCase()) ? 100 : 1;
}

/** Major units (as priced) → the currency's minor units, as Stripe wants them. */
export function toMinorUnits(amount: number, currency: string): number {
  const code = currency.toUpperCase();
  if (COMPAT_TWO_DECIMAL.has(code)) return Math.round(amount) * 100;
  const factor = ZERO_DECIMAL.has(code) ? 1 : 100;
  return Math.round(amount * factor);
}

/** Minor units → major units, for display. Never feed the result back into money math. */
export function fromMinorUnits(minor: number, currency: string): number {
  const factor = ZERO_DECIMAL.has(currency.toUpperCase()) ? 1 : 100;
  return Math.round((minor / factor) * 100) / 100;
}
