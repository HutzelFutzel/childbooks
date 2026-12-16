/**
 * Invariants for the chat's wait clock: the usual time it states and the line
 * that fills towards it.
 *
 * The clock exists so a long wait never reads as stuck, so the properties that
 * matter are the ones that would make it lie: a line that reaches its end (or
 * goes backwards) while the work is still running, a usual time moved by one
 * run that hit a time limit, a time said in a way no person would say it, and
 * an estimate given before there are enough recent waits to give one.
 *
 * Offline and deterministic: pure functions and arithmetic.
 */
import {
  appendLatencySample,
  createDefaultLatencyStats,
  LATENCY_MIN_SAMPLES,
  WAIT_WINDOW_SIZE,
  waitEstimate,
  waitKey,
  type LatencyStats,
} from "../books-frontend/src/core/config/latencyStats";
import { clockText, roundedWait, WAIT_PROGRESS_CEILING, waitIsLong, waitProgress } from "../books-frontend/src/core/guide/waitClock";
import type { CheckResult } from "./guide-flow-invariants";

export function checkGuideWait(): CheckResult {
  const failures: string[] = [];
  const notes: string[] = [];
  let cases = 0;
  const expect = (ok: boolean, message: string) => {
    cases += 1;
    if (!ok) failures.push(`wait clock: ${message}`);
  };

  // The line only moves forward and never reaches its end while the work runs.
  for (const typical of [5_000, 30_000, 90_000, 150_000, 600_000]) {
    let before = 0;
    for (let elapsed = 0; elapsed <= typical * 20; elapsed += typical / 50) {
      const now = waitProgress(elapsed, typical);
      expect(now >= before, `the line went back at ${elapsed}ms of a ${typical}ms wait`);
      expect(now < WAIT_PROGRESS_CEILING + 1e-9 && now < 1, `the line reached its end at ${elapsed}ms of a ${typical}ms wait`);
      before = now;
    }
    const atTypical = waitProgress(typical, typical);
    expect(atTypical > 0.75 && atTypical < 0.9, `at the usual time the line stands at ${atTypical.toFixed(2)}, not about 85%`);
  }
  expect(waitProgress(10_000, 0) === 0, "a wait with no usual time fills the line");

  // A usual time is said as a person says it.
  const said = (ms: number) => roundedWait(ms);
  for (let ms = 0; ms <= 15 * 60_000; ms += 1_234) {
    const { min, sec } = said(ms);
    const total = min * 60 + sec;
    expect(sec >= 0 && sec < 60 && min >= 0, `${ms}ms was said as ${min} min ${sec} s`);
    expect(total > 0, `${ms}ms was said as no time at all`);
    if (total < 60) expect(total % 5 === 0, `${ms}ms was said as ${total} s, not to the 5 seconds`);
    else if (total < 120) expect(total % 10 === 0, `${ms}ms was said as ${total} s, not to the 10 seconds`);
    else expect(total % 30 === 0, `${ms}ms was said as ${total} s, not to the half minute`);
    expect(Math.abs(total - Math.max(5, ms / 1000)) <= 15, `${ms}ms was said as ${total} s`);
  }
  expect(JSON.stringify(said(150_000)) === JSON.stringify({ min: 2, sec: 30 }), "two and a half minutes is not said as 2 min 30 s");
  expect(clockText(0) === "0:00" && clockText(72_400) === "1:12" && clockText(723_000) === "12:03", "the clock does not read m:ss");
  expect(clockText(-5_000) === "0:00", "a start a little in the future shows a negative time");

  // No estimate before there are enough recent waits.
  let stats: LatencyStats = createDefaultLatencyStats();
  for (let i = 0; i < LATENCY_MIN_SAMPLES - 1; i += 1) {
    stats = appendLatencySample(stats, waitKey("screenplay"), 120_000, WAIT_WINDOW_SIZE);
    expect(waitEstimate(stats, ["screenplay"]) === null, `an estimate from ${i + 1} wait(s)`);
  }
  stats = appendLatencySample(stats, waitKey("screenplay"), 120_000, WAIT_WINDOW_SIZE);
  expect(waitEstimate(stats, ["screenplay"])?.typicalMs === 120_000, "no estimate once there are enough waits");

  // One run that hit the time limit does not move what the reader is told.
  const steady = waitEstimate(stats, ["screenplay"])!;
  const withOutlier = waitEstimate(appendLatencySample(stats, waitKey("screenplay"), 240_000, WAIT_WINDOW_SIZE), ["screenplay"])!;
  expect(withOutlier.typicalMs === steady.typicalMs, "one slow run moved the usual time");

  // Only the recent waits count.
  let window: LatencyStats = createDefaultLatencyStats();
  for (let i = 0; i < 30; i += 1) {
    window = appendLatencySample(window, waitKey("storyDraft"), i < 20 ? 300_000 : 60_000, WAIT_WINDOW_SIZE);
  }
  expect((window.stats[waitKey("storyDraft")]?.samples.length ?? 0) === WAIT_WINDOW_SIZE, "the window keeps more than the recent waits");
  expect(waitEstimate(window, ["storyDraft"])?.typicalMs === 60_000, "old waits still count after a change");

  // Story-draft waits measured before the polish existed do not count.
  let before: LatencyStats = createDefaultLatencyStats();
  for (let i = 0; i < WAIT_WINDOW_SIZE; i += 1) before = appendLatencySample(before, "wait:v1:storyDraft", 60_000, WAIT_WINDOW_SIZE);
  expect(waitEstimate(before, ["storyDraft"]) === null, "a story draft is promised the time it took before its polish");

  // Waits one after another add up, and a part with no samples means no estimate.
  let both: LatencyStats = createDefaultLatencyStats();
  for (let i = 0; i < LATENCY_MIN_SAMPLES; i += 1) {
    both = appendLatencySample(both, waitKey("guideExtractCast"), 10_000, WAIT_WINDOW_SIZE);
    both = appendLatencySample(both, waitKey("storyAnalysis"), 30_000, WAIT_WINDOW_SIZE);
  }
  expect(waitEstimate(both, ["guideExtractCast", "storyAnalysis"])?.typicalMs === 40_000, "a reading of names and story is not the sum of both");
  expect(waitEstimate(both, ["guideExtractCast", "storyEdit"]) === null, "an estimate with one part unknown");
  expect(waitEstimate(both, []) === null, "an estimate for no wait at all");

  // Longer than usual only past nine in ten recent waits.
  const estimate = { typicalMs: 120_000, upperMs: 180_000 };
  expect(!waitIsLong(150_000, estimate) && waitIsLong(181_000, estimate), "taking longer is said at the wrong time");
  expect(steady.upperMs >= steady.typicalMs, "the upper time is below the usual time");

  notes.push("Wait clock: line, usual time, window, outliers and longer-than-usual checked");
  return { failures, notes, report: [], cases };
}
