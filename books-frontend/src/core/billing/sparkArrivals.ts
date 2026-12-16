/**
 * Sparks arriving: which wallet lines the navbar announces, and how.
 *
 * The ledger is the source of truth, not the balance. A balance that went up
 * while a page was being charged shows a smaller number, or none at all; the
 * ledger line of a grant, purchase, gift, refund or adjustment is always there.
 * Every line with a positive amount counts, whatever its source.
 *
 * "New" is measured against the newest line this device has already announced
 * (`lastSeenAt`), so Sparks that came in while the reader was away are still
 * shown once on their next visit (up to {@link ARRIVAL_REPLAY_MS} back), and a
 * first visit on a new device replays nothing.
 */
import { ledgerLabel, type SparksLedgerEntry } from "../config/sparks";

/** How far back an arrival the reader missed is still announced. */
export const ARRIVAL_REPLAY_MS = 7 * 86_400_000;

/** Lines arriving this close together are announced as one. */
export const ARRIVAL_MERGE_MS = 800;

export interface SparkArrival {
  /** The newest line's id. */
  id: string;
  /** Every line folded into this arrival. */
  ids: string[];
  amount: number;
  /** What it was, in words ("Top-up purchase", "Returned: …"). */
  label: string;
  /** The balance just before the first of these lines, so the count can start there. */
  balanceBefore: number;
  at: number;
}

/** Lines to announce: positive, newer than `lastSeenAt` and the replay window, not yet announced. */
export function newArrivalLines(
  entries: readonly SparksLedgerEntry[],
  lastSeenAt: number,
  now: number,
  announced: ReadonlySet<string>,
): SparksLedgerEntry[] {
  const floor = Math.max(lastSeenAt, now - ARRIVAL_REPLAY_MS);
  return entries
    .filter((e) => e.amount > 0 && e.at > floor && !announced.has(e.id))
    .sort((a, b) => a.at - b.at);
}

/** Fold lines into one arrival (oldest first in, newest names it). */
export function mergeArrival(lines: readonly SparksLedgerEntry[]): SparkArrival | null {
  if (lines.length === 0) return null;
  const sorted = [...lines].sort((a, b) => a.at - b.at);
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const labels = new Set(sorted.map((e) => ledgerLabel(e)));
  const biggest = sorted.reduce((a, b) => (b.amount > a.amount ? b : a));
  return {
    id: last.id,
    ids: sorted.map((e) => e.id),
    amount: sorted.reduce((sum, e) => sum + e.amount, 0),
    label: labels.size === 1 ? ledgerLabel(biggest) : "Sparks added",
    balanceBefore: first.balanceAfter - first.amount,
    at: last.at,
  };
}

/** Add a later arrival into an earlier one that hasn't played yet. */
export function combineArrivals(a: SparkArrival, b: SparkArrival): SparkArrival {
  const [first, second] = a.at <= b.at ? [a, b] : [b, a];
  return {
    id: second.id,
    ids: [...first.ids, ...second.ids],
    amount: first.amount + second.amount,
    label: first.label === second.label ? first.label : "Sparks added",
    balanceBefore: first.balanceBefore,
    at: second.at,
  };
}

/** The sentence a screen reader hears. */
export function arrivalAnnouncement(arrival: Pick<SparkArrival, "amount" | "label">): string {
  const n = arrival.amount.toLocaleString();
  const what = arrival.amount === 1 ? "Spark" : "Sparks";
  return arrival.label === "Sparks added" ? `${n} ${what} added.` : `${n} ${what} added: ${arrival.label}.`;
}

/** Where the live ledger window starts: the first day of last month (local time). */
export function ledgerWindowStart(now: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime();
}
