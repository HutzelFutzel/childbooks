"use client";

/**
 * The live model checks that stand between a model edit and its publication.
 *
 * - PLAN (free, automatic): while a draft is unsaved, the server says which
 *   checks it needs and which passed in the last 30 days.
 * - RUN (costs a little, on request): a durable run on the server — one task per
 *   provider call, text three at a time, image one at a time. The tab only
 *   watches `modelCheckRuns/{uid}_{target}`, so closing it, sleeping the laptop
 *   or losing the network does not stop the run, and "Check & save" publishes
 *   on the server when every check passes.
 * - REOPEN: a run this tab did not start (an earlier tab, another device) shows
 *   as a "previous run" with its progress, its outcome, and a way to restore
 *   the draft it checked.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import {
  MODEL_CHECK_STALL_MS,
  receiptKey,
  receiptUsable,
  runActive,
  type ModelCheckRun,
  type ModelCheckTarget,
  type PlannedProbe,
  type ProbeCheck,
  type ProbeCheckName,
  type ProbeReport,
} from "../../../../core/ai/modelProbe";
import { getFirebaseDb } from "../../../../lib/firebase";
import { useAppConfigStore, type ModelCheckDraft } from "../../../../state/appConfigStore";
import { useAuthStore } from "../../../../state/authStore";

const PLAN_DEBOUNCE_MS = 500;

/** What one check shows: the run's live state, else a stored result, else "needed". */
export type CheckView =
  | { state: "needed" }
  | { state: "queued" }
  | { state: "running"; since: number; stalled: boolean }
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
  /** All checks passed; the server is publishing the draft. */
  | "publishing"
  | "passed"
  | "failed"
  /** Checks passed, but the server did not publish (conflict or refusal; see `message`). */
  | "publish-failed";

export interface ModelChecks {
  phase: ChecksPhase;
  probes: PlannedProbe[];
  view: (signature: string, check: ProbeCheckName) => CheckView;
  /** Checks still without a passing result, split by kind (what a run will cost). */
  pending: { text: number; image: number; decision: number };
  /** Calls finished of calls in the run (or settled of all checks, without a run). */
  progress: { done: number; total: number };
  reusedCount: number;
  failedCount: number;
  unchanged: number;
  planError: string | null;
  /** The server's message for a failed, conflicting or refused run. */
  message: string | null;
  /** The run this tab started for the current draft, if any. */
  run: ModelCheckRun | null;
  /** A run for this screen this tab did not start (an earlier tab or device). */
  previousRun: ModelCheckRun | null;
  /** A check has been running far longer than any provider call can take. */
  stalled: boolean;
  /** Start a server run for the draft. With `publish`, the server saves it when every check passes. */
  start: (opts: { publish: boolean; force?: boolean }) => Promise<void>;
  stop: () => Promise<void>;
  resume: () => Promise<void>;
  dismiss: () => Promise<void>;
  /** Take over a previous run after its draft was restored into the editor. */
  adopt: (run: ModelCheckRun) => void;
  replan: () => void;
}

export function useModelChecks({
  draft,
  active,
  target,
  onPublished,
}: {
  draft: ModelCheckDraft;
  /** Plan only while there is something to check (usually: unsaved changes). */
  active: boolean;
  target: ModelCheckTarget;
  /** The server published this tab's draft after its checks passed. */
  onPublished?: () => void;
}): ModelChecks {
  const planChecks = useAppConfigStore((state) => state.planModelChecks);
  const startRun = useAppConfigStore((state) => state.startModelCheckRun);
  const runOp = useAppConfigStore((state) => state.modelCheckRunOp);
  const uid = useAuthStore((state) => state.user?.uid ?? null);

  const [report, setReport] = useState<ProbeReport | null>(null);
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [planTick, setPlanTick] = useState(0);
  const [serverRun, setServerRun] = useState<ModelCheckRun | null>(null);
  const [mineId, setMineId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const scope = target === "all-models" ? "all" : "changed";
  // Costs don't change which checks are needed; leave them out of the plan's key.
  const planDraft = useMemo(() => ({ config: draft.config, tuning: draft.tuning }), [draft.config, draft.tuning]);
  const draftKey = useMemo(() => JSON.stringify(planDraft), [planDraft]);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const generation = useRef(0);
  const adopting = useRef<string | null>(null);
  const mineRef = useRef<string | null>(null);
  mineRef.current = mineId;
  const serverRunRef = useRef<ModelCheckRun | null>(null);
  serverRunRef.current = serverRun;

  // Watch this admin's run for the screen. The document id is fixed, so a
  // reopened tab finds a run an earlier tab started.
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      doc(getFirebaseDb(), "modelCheckRuns", `${uid}_${target}`),
      (snap) => setServerRun(snap.exists() ? (snap.data() as ModelCheckRun) : null),
      () => setServerRun(null),
    );
  }, [uid, target]);

  // A full model test has no draft to diverge from: its last run is always this screen's.
  const run = serverRun && (target === "all-models" || serverRun.runId === mineId) ? serverRun : null;
  // Runs this tab started already showed their results here; after an edit they
  // are history, not news. Only a run from elsewhere (a closed tab, another
  // device), or one of ours still going, is offered as an "earlier check".
  const startedHere = useRef(new Set<string>());
  const previousRun =
    serverRun && !run && (!startedHere.current.has(serverRun.runId) || runActive(serverRun)) ? serverRun : null;

  // Re-plan whenever the draft changes. An edit made while this tab's run is
  // about to publish stops that run: it would publish the draft before the edit.
  useEffect(() => {
    generation.current += 1;
    const mine = generation.current;
    if (adopting.current) {
      setMineId(adopting.current);
      adopting.current = null;
    } else if (mineRef.current && target !== "all-models") {
      const current = serverRunRef.current;
      if (current?.runId === mineRef.current && current.publish && runActive(current)) void runOp(target, "stop");
      setMineId(null);
    }
    if (!active) {
      setReport(null);
      setPlanError(null);
      setPlanning(false);
      return;
    }
    setPlanning(true);
    const timer = setTimeout(() => {
      planChecks(planDraft, { scope })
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `planDraft` is keyed by `draftKey`
  }, [draftKey, active, scope, planTick, planChecks, target, runOp]);

  // When this tab's run settles, refresh the plan (its results are now stored),
  // and tell the editor when the server published the draft.
  const settled = useRef<string | null>(null);
  useEffect(() => {
    if (!run || runActive(run)) return;
    const key = `${run.runId}:${run.status}`;
    if (settled.current === key) return;
    settled.current = key;
    if (run.status === "published") {
      onPublished?.();
      // Seen and done: nothing to come back to.
      void runOp(target, "dismiss").catch(() => {});
    }
    setPlanTick((t) => t + 1);
  }, [run, onPublished, runOp, target]);

  // A clock for "stalled" while a run is going.
  useEffect(() => {
    if (!runActive(serverRun)) return;
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [serverRun]);

  // Warn before leaving with unsaved changes — unless the server is already
  // checking them and will save them.
  const safeOnServer = Boolean(run && run.publish && runActive(run));
  useEffect(() => {
    if (!active || safeOnServer) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active, safeOnServer]);

  const probes = useMemo(() => {
    if (run && (runActive(run) || !report)) return run.probes;
    return report?.probes ?? run?.probes ?? [];
  }, [run, report]);

  const view = useCallback(
    (signature: string, check: ProbeCheckName): CheckView => {
      const live = run?.checks[receiptKey(signature, check)];
      if (live) {
        if (live.state === "done" && live.result) return { state: "done", result: live.result, reused: false };
        if (live.state === "running") {
          const since = live.startedAt ?? run!.updatedAt;
          return { state: "running", since, stalled: now - since > MODEL_CHECK_STALL_MS };
        }
        if (live.state === "queued" && runActive(run)) return { state: "queued" };
      }
      const receipt = probes.find((p) => p.signature === signature)?.checks.find((c) => c.name === check)?.receipt;
      if (receipt && (receipt.status === "fail" || receiptUsable(receipt))) return { state: "done", result: receipt, reused: true };
      return { state: "needed" };
    },
    [run, probes, now],
  );

  const tally = useMemo(() => {
    let done = 0;
    let total = 0;
    let reused = 0;
    let failed = 0;
    let stalled = false;
    const pending = { text: 0, image: 0, decision: 0 };
    for (const p of probes) {
      for (const c of p.checks) {
        total += 1;
        const v = view(p.signature, c.name);
        if (v.state === "running" && v.stalled) stalled = true;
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
    return { done, total, reused, failed, pending, stalled };
  }, [probes, view]);

  const progress = useMemo(() => {
    if (!run || !runActive(run)) return { done: tally.done, total: tally.total };
    const checks = Object.values(run.checks);
    return { done: checks.filter((c) => c.state === "done").length, total: checks.length };
  }, [run, tally.done, tally.total]);

  const start = useCallback(
    async (opts: { publish: boolean; force?: boolean }) => {
      const started = await startRun(target, draftRef.current, opts);
      startedHere.current.add(started.runId);
      setMineId(started.runId);
      setServerRun(started);
    },
    [startRun, target],
  );
  const stop = useCallback(() => runOp(target, "stop"), [runOp, target]);
  const resume = useCallback(() => runOp(target, "resume"), [runOp, target]);
  const dismiss = useCallback(async () => {
    await runOp(target, "dismiss");
    setMineId(null);
  }, [runOp, target]);
  const adopt = useCallback((r: ModelCheckRun) => {
    adopting.current = r.runId;
    setMineId(r.runId);
  }, []);
  const replan = useCallback(() => setPlanTick((t) => t + 1), []);

  let phase: ChecksPhase;
  if (target !== "all-models" && !active) phase = "clean";
  else if (run?.status === "running") phase = "running";
  else if (run?.status === "publishing") phase = "publishing";
  else if (run && (run.status === "conflict" || run.status === "publish-failed")) phase = "publish-failed";
  else if (target === "all-models" && !run && !active) phase = "clean";
  else if (planning && !report && !run) phase = "planning";
  else if (planError && !report && !run) phase = "plan-error";
  else if (planning && !run) phase = "planning";
  else if (!probes.length) phase = "none-needed";
  else if (tally.failed) phase = "failed";
  else if (tally.pending.text + tally.pending.image + tally.pending.decision === 0) phase = "passed";
  else phase = "needed";

  return {
    phase,
    probes,
    view,
    pending: tally.pending,
    progress,
    reusedCount: tally.reused,
    failedCount: tally.failed,
    unchanged: report?.unchanged ?? 0,
    planError,
    message: run?.message ?? null,
    run,
    previousRun,
    stalled: tally.stalled,
    start,
    stop,
    resume,
    dismiss,
    adopt,
    replan,
  };
}
