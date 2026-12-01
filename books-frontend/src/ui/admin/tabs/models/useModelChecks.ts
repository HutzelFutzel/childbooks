"use client";

/**
 * The live model checks that stand between a model edit and its publication.
 *
 * While a draft is open, the checks it needs are worked out automatically
 * (free: the server only compares the draft with what is published and with
 * results from the last 30 days). Running them costs a little, so that happens
 * when the admin saves — the save's first step — or presses "Run checks now".
 *
 * Each check is one provider call and one request, so the admin sees each call
 * queue, run and finish. Text checks run three at a time; image checks one at a
 * time (slow, costly, and rate-limited by the providers).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  receiptKey,
  receiptUsable,
  type PlannedProbe,
  type ProbeCheck,
  type ProbeCheckName,
  type ProbeReport,
} from "../../../../core/ai/modelProbe";
import { useAppConfigStore, type ModelCheckDraft } from "../../../../state/appConfigStore";

const TEXT_LANES = 3;
const IMAGE_LANES = 1;
const PLAN_DEBOUNCE_MS = 500;

export type LiveCheck = { state: "queued" } | { state: "running"; since: number } | { state: "done"; result: ProbeCheck };

/** What one check shows: its live state, else the stored result, else "needed". */
export type CheckView =
  | { state: "needed" }
  | { state: "queued" }
  | { state: "running"; since: number }
  | { state: "done"; result: ProbeCheck; reused: boolean };

export type ChecksPhase =
  /** No unsaved change. */
  | "clean"
  | "planning"
  | "plan-error"
  /** The draft makes no call the published setup doesn't already make. */
  | "none-needed"
  /** Some checks have no passing result yet. */
  | "needed"
  | "running"
  | "passed"
  | "failed";

export interface ModelChecks {
  phase: ChecksPhase;
  probes: PlannedProbe[];
  view: (signature: string, check: ProbeCheckName) => CheckView;
  /** Checks still without a passing result, split by kind (what a run will cost). */
  pending: { text: number; image: number };
  /** During a run: calls finished of calls started. Otherwise: checks settled of all checks. */
  progress: { done: number; total: number };
  /** Of the passing checks, how many came from earlier runs. */
  reusedCount: number;
  failedCount: number;
  unchanged: number;
  planError: string | null;
  /** Run every check without a passing result (or every check, with `force`). Resolves true when all pass. */
  run: (opts?: { force?: boolean }) => Promise<boolean>;
  /** Stop starting new checks; the ones in flight finish. */
  stop: () => void;
  /** Ask the server again (after a save was refused, for instance). */
  replan: () => void;
}

export function useModelChecks({
  draft,
  active,
  scope = "changed",
}: {
  draft: ModelCheckDraft;
  /** Plan only while there is something to check (usually: unsaved changes). */
  active: boolean;
  scope?: "changed" | "all";
}): ModelChecks {
  const planChecks = useAppConfigStore((state) => state.planModelChecks);
  const runCheck = useAppConfigStore((state) => state.runModelCheck);

  const [report, setReport] = useState<ProbeReport | null>(null);
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [live, setLive] = useState<Record<string, LiveCheck>>({});
  const [running, setRunning] = useState(false);
  const [planTick, setPlanTick] = useState(0);
  const [runStats, setRunStats] = useState({ done: 0, total: 0 });

  const draftKey = useMemo(() => JSON.stringify(draft), [draft]);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const generation = useRef(0);
  const stopped = useRef(false);

  // Re-plan whenever the draft changes. Results of an older draft are dropped,
  // and a run for an older draft stops starting new checks.
  useEffect(() => {
    generation.current += 1;
    const mine = generation.current;
    stopped.current = true;
    setLive({});
    if (!active) {
      setReport(null);
      setPlanError(null);
      setPlanning(false);
      return;
    }
    setPlanning(true);
    const timer = setTimeout(() => {
      planChecks(draftRef.current, { scope })
        .then((next) => {
          if (generation.current !== mine) return;
          setReport(next);
          setPlanError(null);
        })
        .catch((err: unknown) => {
          if (generation.current !== mine) return;
          setPlanError(err instanceof Error ? err.message : "Could not work out which checks are needed.");
        })
        .finally(() => {
          if (generation.current === mine) setPlanning(false);
        });
    }, PLAN_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [draftKey, active, scope, planTick, planChecks]);

  const probes = useMemo(() => report?.probes ?? [], [report]);

  const view = useCallback(
    (signature: string, check: ProbeCheckName): CheckView => {
      const l = live[receiptKey(signature, check)];
      if (l?.state === "done") return { state: "done", result: l.result, reused: false };
      if (l) return l;
      const receipt = probes.find((p) => p.signature === signature)?.checks.find((c) => c.name === check)?.receipt;
      if (receipt && (receipt.status === "fail" || receiptUsable(receipt))) return { state: "done", result: receipt, reused: true };
      return { state: "needed" };
    },
    [live, probes],
  );

  const tally = useMemo(() => {
    let done = 0;
    let total = 0;
    let reused = 0;
    let failed = 0;
    const pending = { text: 0, image: 0 };
    for (const p of probes) {
      for (const c of p.checks) {
        total += 1;
        const v = view(p.signature, c.name);
        if (v.state === "done" && v.result.status !== "fail") {
          done += 1;
          if (v.reused) reused += 1;
        } else {
          if (v.state === "done") {
            failed += 1;
            done += 1;
          }
          pending[p.kind] += 1;
        }
      }
    }
    return { done, total, reused, failed, pending };
  }, [probes, view]);

  const run = useCallback(
    async (opts: { force?: boolean } = {}): Promise<boolean> => {
      if (!report) return false;
      const mine = generation.current;
      stopped.current = false;
      const jobs: { signature: string; check: ProbeCheckName; kind: PlannedProbe["kind"] }[] = [];
      for (const p of report.probes) {
        for (const c of p.checks) {
          const v = view(p.signature, c.name);
          const passed = v.state === "done" && v.result.status !== "fail";
          if (opts.force || !passed) jobs.push({ signature: p.signature, check: c.name, kind: p.kind });
        }
      }
      if (!jobs.length) return tally.failed === 0;

      setRunning(true);
      setRunStats({ done: 0, total: jobs.length });
      setLive((prev) => {
        const next = { ...prev };
        for (const j of jobs) next[receiptKey(j.signature, j.check)] = { state: "queued" };
        return next;
      });

      const results = new Map<string, ProbeCheck>();
      const lane = async (queue: typeof jobs) => {
        while (queue.length && !stopped.current && generation.current === mine) {
          const job = queue.shift()!;
          const key = receiptKey(job.signature, job.check);
          setLive((prev) => ({ ...prev, [key]: { state: "running", since: Date.now() } }));
          let result: ProbeCheck;
          try {
            result = await runCheck(draftRef.current, job.signature, job.check);
          } catch (err) {
            result = {
              name: job.check,
              status: "fail",
              durationMs: 0,
              detail: err instanceof Error ? err.message : "The check could not be run.",
              at: Date.now(),
            };
          }
          if (generation.current !== mine) return;
          results.set(key, result);
          setRunStats((s) => ({ ...s, done: s.done + 1 }));
          setLive((prev) => ({ ...prev, [key]: { state: "done", result } }));
        }
      };
      const text = jobs.filter((j) => j.kind === "text");
      const image = jobs.filter((j) => j.kind === "image");
      await Promise.all([
        ...Array.from({ length: Math.min(TEXT_LANES, text.length) }, () => lane(text)),
        ...Array.from({ length: Math.min(IMAGE_LANES, image.length) }, () => lane(image)),
      ]);

      if (generation.current !== mine) return false;
      // Anything left queued after a stop goes back to "needed".
      setLive((prev) => {
        const next = { ...prev };
        for (const [k, v] of Object.entries(next)) if (v.state !== "done") delete next[k];
        return next;
      });
      setRunning(false);
      return jobs.every((j) => {
        const r = results.get(receiptKey(j.signature, j.check));
        return r && r.status !== "fail";
      });
    },
    [report, view, tally.failed, runCheck],
  );

  const stop = useCallback(() => {
    stopped.current = true;
  }, []);

  const replan = useCallback(() => setPlanTick((t) => t + 1), []);

  let phase: ChecksPhase;
  if (!active) phase = "clean";
  else if (running) phase = "running";
  else if (planning && !report) phase = "planning";
  else if (planError && !report) phase = "plan-error";
  else if (planning) phase = "planning";
  else if (!probes.length) phase = "none-needed";
  else if (tally.failed) phase = "failed";
  else if (tally.pending.text + tally.pending.image === 0) phase = "passed";
  else phase = "needed";

  return {
    phase,
    probes,
    view,
    pending: tally.pending,
    progress: running ? runStats : { done: tally.done, total: tally.total },
    reusedCount: tally.reused,
    failedCount: tally.failed,
    unchanged: report?.unchanged ?? 0,
    planError,
    run,
    stop,
    replan,
  };
}
