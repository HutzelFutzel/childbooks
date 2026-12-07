"use client";

/**
 * The live model checks, as the admin sees them while a model change is unsaved:
 * which calls need checking, each call queueing, running and finishing on the
 * server, and the provider's own words when one fails. The save bar's button
 * starts the same checks as the first step of saving (see {@link checkedSaveButton}).
 *
 * Runs live on the server, so the panel also says when it is safe to close the
 * tab, and {@link PreviousCheckRunNotice} shows a run an earlier tab started.
 */
import { forwardRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  History,
  Loader2,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Square,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  PROBE_CHECK_LABELS,
  runActive,
  type ModelCheckRun,
  type PlannedProbe,
} from "../../../../core/ai/modelProbe";
import { IMAGE_ACTIONS, TEXT_ACTIONS } from "../../../../core/ai/actions";
import { Button } from "../../../components/Button";
import type { CheckView, ModelChecks } from "./useModelChecks";

const ACTION_LABEL = new Map<string, string>([...TEXT_ACTIONS, ...IMAGE_ACTIONS].map((a) => [a.id, a.label]));

function seconds(ms: number): string {
  return `${Math.round(ms / 100) / 10}s`;
}

function clock(at: number): string {
  return new Date(at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
}

function calls(n: { text: number; image: number; decision: number }): string {
  const parts = [
    n.text ? `${n.text} text call${n.text === 1 ? "" : "s"}` : null,
    n.image ? `${n.image} image call${n.image === 1 ? "" : "s"}` : null,
    n.decision ? `${n.decision} decision call${n.decision === 1 ? "" : "s"}` : null,
  ].filter(Boolean);
  if (parts.length < 2) return parts[0] ?? "no calls";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** Run an action from a button, reporting a failure instead of throwing into React. */
function act(fn: () => Promise<unknown>, failure: string) {
  return () => {
    fn().catch((err: unknown) => toast.error(err instanceof Error ? err.message : failure));
  };
}

function CheckChip({ name, view }: { name: string; view: CheckView }) {
  const base = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs ring-1 ring-inset";
  if (view.state === "needed") {
    return <span className={`${base} bg-white text-ink-500 ring-ink-200`}>{name}</span>;
  }
  if (view.state === "queued") {
    return (
      <span className={`${base} bg-white text-ink-500 ring-ink-200`}>
        <Clock className="size-3" /> {name}
      </span>
    );
  }
  if (view.state === "running") {
    return (
      <span
        className={`${base} ${view.stalled ? "bg-accent-50 text-accent-800 ring-accent-200" : "bg-info-50 text-info-800 ring-info-200"}`}
        title={view.stalled ? "Running far longer than any model call can take: its worker may have stopped." : undefined}
      >
        <Loader2 className="size-3 animate-spin" /> {name}
        {view.stalled && <span className="opacity-70">stalled?</span>}
      </span>
    );
  }
  const { result, reused } = view;
  const tone =
    result.status === "pass"
      ? "bg-success-50 text-success-800 ring-success-200"
      : result.status === "corrected"
        ? "bg-accent-50 text-accent-800 ring-accent-200"
        : "bg-danger-50 text-danger-800 ring-danger-200";
  const Icon = result.status === "pass" ? CheckCircle2 : result.status === "corrected" ? AlertTriangle : XCircle;
  return (
    <span className={`${base} ${tone}`} title={reused ? "Result from an earlier check (kept for 30 days)" : undefined}>
      <Icon className="size-3" /> {name}
      <span className="opacity-70">{reused ? "earlier" : seconds(result.durationMs)}</span>
    </span>
  );
}

function ProbeRow({ probe, checks }: { probe: PlannedProbe; checks: ModelChecks }) {
  const views = probe.checks.map((c) => ({ name: c.name, view: checks.view(probe.signature, c.name) }));
  const notes = views.filter(
    (v): v is { name: typeof v.name; view: Extract<CheckView, { state: "done" }> } =>
      v.view.state === "done" && Boolean(v.view.result.detail) && v.view.result.status !== "pass",
  );
  return (
    <li className="rounded-lg bg-white p-3 ring-1 ring-inset ring-ink-100">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="font-mono text-xs text-ink-800">
          {probe.provider}:{probe.modelId}
        </span>
        <span className="text-2xs text-ink-500">{probe.summary}</span>
      </div>
      <div className="mt-0.5 text-xs text-ink-500">{probe.actions.map((a) => ACTION_LABEL.get(a) ?? a).join(" · ")}</div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {views.map((v) => (
          <CheckChip key={v.name} name={PROBE_CHECK_LABELS[v.name]} view={v.view} />
        ))}
      </div>
      {notes.map((n) => (
        <p
          key={n.name}
          className={`mt-2 break-words text-xs ${n.view.result.status === "fail" ? "text-danger-800" : "text-accent-800"}`}
        >
          <span className="font-medium">{PROBE_CHECK_LABELS[n.name]}:</span> {n.view.result.detail}
        </p>
      ))}
    </li>
  );
}

function ProgressBar({ done, total }: { done: number; total: number }) {
  if (!total) return null;
  return (
    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white ring-1 ring-inset ring-info-100">
      <div
        className="h-full rounded-full bg-info-500 transition-[width] duration-300"
        style={{ width: `${Math.round((done / total) * 100)}%` }}
      />
    </div>
  );
}

/** The panel. Renders nothing while there is no unsaved model change. */
export const ModelChecksPanel = forwardRef<
  HTMLDivElement,
  {
    checks: ModelChecks;
    title?: string;
    /** Offer a close button (when the panel was opened by hand). */
    onClose?: () => void;
  }
>(function ModelChecksPanel({ checks, title = "Live model checks", onClose }, ref) {
  const [open, setOpen] = useState(true);
  const { phase, probes, progress, pending, run } = checks;
  if (phase === "clean") return null;

  const header = (() => {
    switch (phase) {
      case "planning":
        return { icon: <Loader2 className="size-4 animate-spin text-ink-500" />, text: "Working out which model calls need a check…", tone: "bg-ink-50/70 ring-ink-100" };
      case "plan-error":
        return { icon: <XCircle className="size-4 text-danger-700" />, text: `Could not prepare the checks: ${checks.planError}`, tone: "bg-danger-50/60 ring-danger-200" };
      case "none-needed":
        return {
          icon: <ShieldCheck className="size-4 text-success-700" />,
          text: "Nothing to check: this change makes no model call that isn't already in use. Saving publishes it right away.",
          tone: "bg-success-50/60 ring-success-200",
        };
      case "needed":
        return {
          icon: <ShieldAlert className="size-4 text-accent-700" />,
          text: `Before this can be saved, ${calls(pending)} must pass a live check. They run on the server as the first step of saving, or now.`,
          tone: "bg-accent-50/60 ring-accent-200",
        };
      case "running":
        return {
          icon: <Loader2 className="size-4 animate-spin text-info-700" />,
          text: checks.stalled
            ? `Checking on the server… ${progress.done} of ${progress.total} done. One check has been running far longer than any model call can take — its worker may have stopped. Resume re-queues it.`
            : run?.publish
              ? `Checking on the server… ${progress.done} of ${progress.total} done. The change is saved automatically when all pass — you can close this tab.`
              : `Checking on the server… ${progress.done} of ${progress.total} done. You can close this tab; the results are kept.`,
          tone: checks.stalled ? "bg-accent-50/60 ring-accent-200" : "bg-info-50/60 ring-info-200",
        };
      case "publishing":
        return { icon: <Loader2 className="size-4 animate-spin text-success-700" />, text: "All checks passed — publishing…", tone: "bg-success-50/60 ring-success-200" };
      case "passed":
        return {
          icon: <ShieldCheck className="size-4 text-success-700" />,
          text: `All checks passed${checks.reusedCount ? ` (${checks.reusedCount} from earlier runs)` : ""}.${title === "Checks before saving" ? " Ready to save." : ""}`,
          tone: "bg-success-50/60 ring-success-200",
        };
      case "failed":
        return {
          icon: <XCircle className="size-4 text-danger-700" />,
          text: `${checks.failedCount} check${checks.failedCount === 1 ? "" : "s"} failed${
            title === "Checks before saving" ? " — this change can't be saved. Change the model or its settings, or check again." : "."
          }`,
          tone: "bg-danger-50/60 ring-danger-200",
        };
      case "publish-failed":
        return {
          icon: <AlertTriangle className="size-4 text-accent-700" />,
          text: `The checks passed, but the change was not published: ${checks.message ?? "the save was refused."}`,
          tone: "bg-accent-50/60 ring-accent-200",
        };
    }
  })();

  return (
    <div ref={ref} className={`mt-6 rounded-xl p-3 ring-1 ring-inset ${header.tone}`} aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <span className="mt-0.5 shrink-0">{header.icon}</span>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-ink-800">{title}</div>
            <p className="text-xs text-ink-600">{header.text}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {phase === "running" ? (
            <>
              {checks.stalled && (
                <Button variant="secondary" size="sm" leftIcon={<Play className="size-3.5" />} onClick={act(checks.resume, "Could not resume the checks.")}>
                  Resume
                </Button>
              )}
              <Button variant="ghost" size="sm" leftIcon={<Square className="size-3.5" />} onClick={act(checks.stop, "Could not stop the checks.")}>
                Stop
              </Button>
            </>
          ) : phase === "needed" || phase === "failed" ? (
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw className="size-3.5" />}
              onClick={act(() => checks.start({ publish: false }), "Could not start the checks.")}
            >
              {phase === "failed" ? "Check again" : "Run checks now"}
            </Button>
          ) : phase === "plan-error" ? (
            <Button variant="secondary" size="sm" onClick={checks.replan}>
              Try again
            </Button>
          ) : null}
          {probes.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={open}
              rightIcon={<ChevronDown className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`} />}
              onClick={() => setOpen((o) => !o)}
            >
              {open ? "Hide" : `${probes.length} model call${probes.length === 1 ? "" : "s"}`}
            </Button>
          )}
          {onClose && !runActive(run) && (
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          )}
        </div>
      </div>

      {phase === "running" && <ProgressBar {...progress} />}

      {open && probes.length > 0 && (
        <>
          <ul className="mt-3 space-y-2">
            {probes.map((p) => (
              <ProbeRow key={p.signature} probe={p} checks={checks} />
            ))}
          </ul>
          <p className="mt-2 text-2xs text-ink-500">
            Each check is one tiny real request with the step's own settings, run by the server: text checks three at a
            time, image checks one at a time at about one image each. Passing results are kept for 30 days
            {checks.unchanged ? `; ${checks.unchanged} unchanged model call${checks.unchanged === 1 ? " is" : "s are"} already in use and not checked` : ""}.
          </p>
        </>
      )}
    </div>
  );
});

const PREVIOUS_STATUS: Record<ModelCheckRun["status"], string> = {
  running: "is still checking on the server",
  publishing: "passed and is being published",
  passed: "passed (nothing was saved)",
  failed: "failed — nothing was saved",
  stopped: "was stopped — nothing was saved",
  published: "passed and was published",
  conflict: "passed, but was not published because the setup changed meanwhile",
  "publish-failed": "passed, but publishing was refused",
};

/**
 * A run this tab did not start — from a tab that was closed, or another device.
 * Shows where it got to, and offers its draft back when it was not published.
 */
export function PreviousCheckRunNotice({
  checks,
  onRestore,
  canRestore = true,
}: {
  checks: ModelChecks;
  /** Put the run's draft back into the editor. Return false when it could not be read. */
  onRestore: (run: ModelCheckRun) => boolean;
  canRestore?: boolean;
}) {
  const prev = checks.previousRun;
  if (!prev) return null;
  const items = Object.values(prev.checks);
  const done = items.filter((c) => c.state === "done").length;
  const failed = items.filter((c) => c.result?.status === "fail");
  const going = runActive(prev);
  const restorable = canRestore && !going && prev.status !== "published";
  return (
    <div className="mt-4 rounded-xl bg-ink-50/70 p-3 ring-1 ring-inset ring-ink-100" aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          {going ? (
            <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-info-700" />
          ) : (
            <History className="mt-0.5 size-4 shrink-0 text-ink-500" />
          )}
          <div className="min-w-0 text-xs text-ink-700">
            <div className="text-sm font-semibold text-ink-800">Earlier model check</div>
            The {prev.publish ? "save" : "check"} you started {clock(prev.createdAt)} {PREVIOUS_STATUS[prev.status]}
            {going ? ` (${done} of ${items.length} calls done)` : ""}.
            {prev.publish && going ? " It will be saved when every check passes." : ""}
            {prev.message && !going ? ` ${prev.message}` : ""}
            {failed.length > 0 && (
              <ul className="mt-1 list-disc pl-4 text-danger-800">
                {failed.slice(0, 3).map((c) => (
                  <li key={`${c.signature}#${c.name}`} className="break-words">
                    {prev.probes.find((p) => p.signature === c.signature)?.modelId ?? "model"} · {PROBE_CHECK_LABELS[c.name]}:{" "}
                    {c.result?.detail ?? "failed"}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {going ? (
            <Button variant="ghost" size="sm" leftIcon={<Square className="size-3.5" />} onClick={act(checks.stop, "Could not stop the checks.")}>
              Stop
            </Button>
          ) : (
            <>
              {restorable && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    if (onRestore(prev)) {
                      checks.adopt(prev);
                      toast.success("The checked draft is back in the editor. Review it, then save.");
                    } else {
                      toast.error("That draft could not be read back.");
                    }
                  }}
                >
                  Restore that draft
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={act(checks.dismiss, "Could not dismiss the run.")}>
                Dismiss
              </Button>
            </>
          )}
        </div>
      </div>
      {going && <ProgressBar done={done} total={items.length} />}
    </div>
  );
}

/** What a save bar shows while model checks stand before the save. */
export function checkedSaveButton(
  checks: ModelChecks,
  saveLabel: string,
): { label: string; status: string; loading: boolean; disabled: boolean; title?: string } {
  const n = checks.pending.text + checks.pending.image + checks.pending.decision;
  switch (checks.phase) {
    case "planning":
      return { label: saveLabel, status: "Unsaved changes · preparing checks…", loading: false, disabled: true };
    case "plan-error":
      return { label: saveLabel, status: "Unsaved changes · checks could not be prepared", loading: false, disabled: true };
    case "needed":
      return {
        label: `Check ${n} call${n === 1 ? "" : "s"} & save`,
        status: `Unsaved changes · ${calls(checks.pending)} to check first`,
        loading: false,
        disabled: false,
        title: "Runs the live model checks on the server, and saves only if they all pass. You can close the tab meanwhile.",
      };
    case "running":
      return {
        label: `Checking ${checks.progress.done}/${checks.progress.total}…`,
        status: checks.run?.publish
          ? "Checking on the server — saves automatically when all pass. Safe to close this tab."
          : "Checking on the server…",
        loading: true,
        disabled: true,
      };
    case "publishing":
      return { label: "Publishing…", status: "All checks passed — publishing", loading: true, disabled: true };
    case "failed":
      return {
        label: "Check again & save",
        status: `Not saved · ${checks.failedCount} check${checks.failedCount === 1 ? "" : "s"} failed`,
        loading: false,
        disabled: false,
      };
    case "publish-failed":
      return {
        label: saveLabel,
        status: "Not saved · checks passed, but the save was refused",
        loading: false,
        disabled: false,
      };
    case "passed":
      return { label: saveLabel, status: "Unsaved changes · all checks passed", loading: false, disabled: false };
    default:
      return { label: saveLabel, status: "Unsaved changes", loading: false, disabled: false };
  }
}
