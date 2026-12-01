"use client";

/**
 * The live model checks, as the admin sees them while a model change is unsaved:
 * which calls need checking, each call queueing, running and finishing, and the
 * provider's own words when one fails. The save bar's button runs the same
 * checks as the first step of saving (see {@link checkedSaveButton}).
 */
import { forwardRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Square,
  XCircle,
} from "lucide-react";
import { PROBE_CHECK_LABELS, type PlannedProbe } from "../../../../core/ai/modelProbe";
import { IMAGE_ACTIONS, TEXT_ACTIONS } from "../../../../core/ai/actions";
import { Button } from "../../../components/Button";
import type { CheckView, ModelChecks } from "./useModelChecks";

const ACTION_LABEL = new Map<string, string>([...TEXT_ACTIONS, ...IMAGE_ACTIONS].map((a) => [a.id, a.label]));

function seconds(ms: number): string {
  return `${Math.round(ms / 100) / 10}s`;
}

function calls(n: { text: number; image: number }): string {
  const parts = [
    n.text ? `${n.text} text call${n.text === 1 ? "" : "s"}` : null,
    n.image ? `${n.image} image call${n.image === 1 ? "" : "s"}` : null,
  ].filter(Boolean);
  return parts.join(" and ") || "no calls";
}

function CheckChip({ name, view }: { name: string; view: CheckView }) {
  const base = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ring-1 ring-inset";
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
      <span className={`${base} bg-sky-50 text-sky-800 ring-sky-200`}>
        <Loader2 className="size-3 animate-spin" /> {name}
      </span>
    );
  }
  const { result, reused } = view;
  const tone =
    result.status === "pass"
      ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
      : result.status === "corrected"
        ? "bg-amber-50 text-amber-800 ring-amber-200"
        : "bg-red-50 text-red-800 ring-red-200";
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
        <span className="text-[11px] text-ink-500">{probe.summary}</span>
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
          className={`mt-2 break-words text-xs ${n.view.result.status === "fail" ? "text-red-800" : "text-amber-800"}`}
        >
          <span className="font-medium">{PROBE_CHECK_LABELS[n.name]}:</span> {n.view.result.detail}
        </p>
      ))}
    </li>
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
  const { phase, probes, progress, pending } = checks;
  if (phase === "clean") return null;

  const header = (() => {
    switch (phase) {
      case "planning":
        return { icon: <Loader2 className="size-4 animate-spin text-ink-500" />, text: "Working out which model calls need a check…", tone: "bg-ink-50/70 ring-ink-100" };
      case "plan-error":
        return { icon: <XCircle className="size-4 text-red-700" />, text: `Could not prepare the checks: ${checks.planError}`, tone: "bg-red-50/60 ring-red-200" };
      case "none-needed":
        return {
          icon: <ShieldCheck className="size-4 text-emerald-700" />,
          text: "Nothing to check: this change makes no model call that isn't already in use. Saving publishes it right away.",
          tone: "bg-emerald-50/60 ring-emerald-200",
        };
      case "needed":
        return {
          icon: <ShieldAlert className="size-4 text-amber-700" />,
          text: `Before this can be saved, ${calls(pending)} must pass a live check. They run as the first step of saving, or now.`,
          tone: "bg-amber-50/60 ring-amber-200",
        };
      case "running":
        return {
          icon: <Loader2 className="size-4 animate-spin text-sky-700" />,
          text: `Checking… ${progress.done} of ${progress.total} calls done`,
          tone: "bg-sky-50/60 ring-sky-200",
        };
      case "passed":
        return {
          icon: <ShieldCheck className="size-4 text-emerald-700" />,
          text: `All checks passed${checks.reusedCount ? ` (${checks.reusedCount} from earlier runs)` : ""}. Ready to save.`,
          tone: "bg-emerald-50/60 ring-emerald-200",
        };
      case "failed":
        return {
          icon: <XCircle className="size-4 text-red-700" />,
          text: `${checks.failedCount} check${checks.failedCount === 1 ? "" : "s"} failed — this change can't be saved. Change the model or its settings, or check again.`,
          tone: "bg-red-50/60 ring-red-200",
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
            <Button variant="ghost" size="sm" leftIcon={<Square className="size-3.5" />} onClick={checks.stop}>
              Stop
            </Button>
          ) : phase === "needed" || phase === "failed" ? (
            <Button variant="secondary" size="sm" leftIcon={<RefreshCw className="size-3.5" />} onClick={() => void checks.run()}>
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
          {onClose && phase !== "running" && (
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          )}
        </div>
      </div>

      {phase === "running" && progress.total > 0 && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white ring-1 ring-inset ring-sky-100">
          <div
            className="h-full rounded-full bg-sky-500 transition-[width] duration-300"
            style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
          />
        </div>
      )}

      {open && probes.length > 0 && (
        <>
          <ul className="mt-3 space-y-2">
            {probes.map((p) => (
              <ProbeRow key={p.signature} probe={p} checks={checks} />
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-ink-500">
            Each check is one tiny real request with the step's own settings: text checks run three at a time, image
            checks one at a time and cost about one image each. Passing results are kept for 30 days
            {checks.unchanged ? `; ${checks.unchanged} unchanged model call${checks.unchanged === 1 ? " is" : "s are"} already in use and not checked` : ""}.
          </p>
        </>
      )}
    </div>
  );
});

/** What a save bar shows while model checks stand before the save. */
export function checkedSaveButton(
  checks: ModelChecks,
  saveLabel: string,
): { label: string; status: string; loading: boolean; disabled: boolean; title?: string } {
  const n = checks.pending.text + checks.pending.image;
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
        title: "Runs the live model checks, and saves only if they all pass.",
      };
    case "running":
      return {
        label: `Checking ${checks.progress.done}/${checks.progress.total}…`,
        status: "Checking models before saving…",
        loading: true,
        disabled: true,
      };
    case "failed":
      return {
        label: "Check again & save",
        status: `Not saved · ${checks.failedCount} check${checks.failedCount === 1 ? "" : "s"} failed`,
        loading: false,
        disabled: false,
      };
    case "passed":
      return { label: saveLabel, status: "Unsaved changes · all checks passed", loading: false, disabled: false };
    default:
      return { label: saveLabel, status: "Unsaved changes", loading: false, disabled: false };
  }
}
