/**
 * The one definition of how several discounts combine.
 *
 * Every percentage is taken from the SAME base — the sticker price of the line,
 * before any perk — and they ADD UP: a 20% member perk and a 50% code are 70% off
 * the sticker, not 60% off a price that was already reduced. That is what the
 * words on a code promise ("50% off"), it is the same for a member and a
 * non-member, and each line on the receipt is a percentage of the same number a
 * buyer can check.
 *
 * Only ONE thing can shrink a discount here: the books can't go below nothing.
 * Once the running total reaches the sticker, later entries are cut to what is
 * left and marked `capped`. There is no ceiling, no break-even and no headroom
 * at this level. Those are save-time questions (`discountPolicy.ts`) answered
 * when an admin configures a perk or a code; by the time a customer holds one it
 * simply applies.
 *
 * Pure integer arithmetic in minor units, shared by the server that quotes, the
 * admin screens that preview, and the invariant checks. Each entry is rounded
 * once, half up, on the LINE total — never per copy — so a preview and a charge
 * cannot disagree by a cent.
 */
import { minorStep } from "./minorUnits";

/** Where a discount came from. Order here is the order they are taken off. */
export type DiscountSource = "plan" | "member" | "bundle" | "coupon" | "referral" | "campaign";

/** Perks every buyer in a group gets automatically, as opposed to offers they hold or type. */
export const PERK_SOURCES: readonly DiscountSource[] = ["plan", "member", "bundle"];

export function isPerkSource(source: DiscountSource): boolean {
  return PERK_SOURCES.includes(source);
}

/** One discount, before it is turned into money. Give a percentage OR an exact amount. */
export interface StackEntry {
  source: DiscountSource;
  /** What the buyer reads on the receipt. */
  label: string;
  /** Percentage of the sticker line, at most one decimal. */
  percentOff?: number;
  /** An exact amount off the sticker line, in minor units (a member price, say). */
  amountMinor?: number;
  /** This entry's own "up to" ceiling, in minor units. It limits this entry, not the stack. */
  capMinor?: number | null;
}

/** One discount, as money. `percentOff` is what it works out to against the sticker. */
export interface StackedLine {
  source: DiscountSource;
  label: string;
  percentOff: number;
  amountMinor: number;
  /** True when it was cut short because the line was already free. */
  capped: boolean;
}

export interface StackResult {
  lines: StackedLine[];
  /** Everything taken off the sticker line. */
  discountMinor: number;
  /** What the line is charged. Never negative. */
  itemsMinor: number;
}

function roundHalfUpTenths(stickerMinor: number, percentOff: number): number {
  const tenths = Math.round(Math.min(100, Math.max(0, percentOff)) * 10);
  return Math.floor((stickerMinor * tenths + 500) / 1000);
}

/** What `entry` asks for against `stickerMinor`, before the line runs out. */
export function entryWantsMinor(entry: StackEntry, stickerMinor: number, currency: string): number {
  let want =
    typeof entry.amountMinor === "number" && Number.isFinite(entry.amountMinor)
      ? Math.max(0, Math.round(entry.amountMinor))
      : roundHalfUpTenths(stickerMinor, entry.percentOff ?? 0);
  if (entry.capMinor != null && entry.capMinor >= 0) want = Math.min(want, entry.capMinor);
  const step = minorStep(currency);
  if (step > 1) want = Math.round(want / step) * step;
  return want;
}

/**
 * Take every entry off one sticker line, in order.
 *
 * Totals are the sum of the lines by construction, so a receipt that lists them
 * cannot disagree with the amount charged.
 */
export function stackDiscounts(input: {
  stickerMinor: number;
  currency: string;
  entries: StackEntry[];
}): StackResult {
  const { currency } = input;
  const sticker = Math.max(0, Math.round(input.stickerMinor));
  let remaining = sticker;
  const lines: StackedLine[] = [];
  for (const entry of input.entries) {
    const want = entryWantsMinor(entry, sticker, currency);
    const take = Math.min(want, remaining);
    remaining -= take;
    lines.push({
      source: entry.source,
      label: entry.label,
      percentOff: sticker > 0 ? Math.round((take / sticker) * 1000) / 10 : 0,
      amountMinor: take,
      capped: take < want,
    });
  }
  return { lines, discountMinor: sticker - remaining, itemsMinor: remaining };
}

/** The combined percentage of the sticker that a set of entries takes off. */
export function stackedPercent(stickerMinor: number, currency: string, entries: StackEntry[]): number {
  const result = stackDiscounts({ stickerMinor, currency, entries });
  return stickerMinor > 0 ? Math.round((result.discountMinor / stickerMinor) * 1000) / 10 : 0;
}
