/**
 * The arithmetic of a timed wait in the chat: how far the line has filled, how
 * a usual time is said, and when a wait has become longer than usual.
 *
 * The line never reaches its end while the work is still going: at the usual
 * time it stands at about 85%, and after that it only creeps towards
 * {@link WAIT_PROGRESS_CEILING}. A line that sits full while nothing happens
 * reads as stuck, which is the one thing the clock is there to prevent.
 */
import type { WaitEstimate } from "../config/latencyStats";

/** The furthest the line goes before the work is done. */
export const WAIT_PROGRESS_CEILING = 0.96;

/** How fast the line fills: at the usual time it stands at about 85%. */
const FILL_RATE = 2.2;

/** How far the line has filled, 0..{@link WAIT_PROGRESS_CEILING}. */
export function waitProgress(elapsedMs: number, typicalMs: number): number {
  if (!(typicalMs > 0) || !(elapsedMs > 0)) return 0;
  return WAIT_PROGRESS_CEILING * (1 - Math.exp((-FILL_RATE * elapsedMs) / typicalMs));
}

/** Past nine in ten recent waits: the reader is told it is taking longer, not left guessing. */
export function waitIsLong(elapsedMs: number, estimate: WaitEstimate): boolean {
  return elapsedMs > estimate.upperMs;
}

/**
 * A usual time as a person would say it: to the 5 seconds under a minute, to
 * the 10 seconds under two, to the half minute after that.
 */
export function roundedWait(ms: number): { min: number; sec: number } {
  const seconds = Math.max(5, ms / 1000);
  const step = seconds < 60 ? 5 : seconds < 120 ? 10 : 30;
  const total = Math.max(step, Math.round(seconds / step) * step);
  return { min: Math.floor(total / 60), sec: total % 60 };
}

/** Time passed as a clock shows it: 0:07, 1:12, 12:03. */
export function clockText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
