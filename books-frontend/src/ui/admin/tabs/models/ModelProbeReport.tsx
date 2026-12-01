"use client";

/**
 * Results of the live model checks (Configuration → Models). Shown after
 * "Test models" and after a save the checks refused, so the admin sees which
 * model, which steps and which call failed — and the provider's own words.
 */
import { AlertTriangle, CheckCircle2, RefreshCw, XCircle } from "lucide-react";
import type { ProbeReport, ProbeResult, ProbeStatus } from "../../../../core/ai/modelProbe";
import { IMAGE_ACTIONS, TEXT_ACTIONS } from "../../../../core/ai/actions";
import { Button } from "../../../components/Button";

const LABEL = new Map<string, string>([...TEXT_ACTIONS, ...IMAGE_ACTIONS].map((a) => [a.id, a.label]));

const STATUS: Record<ProbeStatus, { icon: typeof CheckCircle2; tone: string; text: string }> = {
  pass: { icon: CheckCircle2, tone: "text-emerald-700", text: "Works" },
  corrected: { icon: AlertTriangle, tone: "text-amber-700", text: "Works after a correction" },
  fail: { icon: XCircle, tone: "text-red-700", text: "Fails" },
};

function seconds(ms: number): string {
  return `${Math.round(ms / 100) / 10}s`;
}

function Row({ result, reused }: { result: ProbeResult; reused?: boolean }) {
  const status = STATUS[result.status];
  const Icon = status.icon;
  return (
    <li className="rounded-lg bg-white p-3 ring-1 ring-inset ring-ink-100">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-mono text-xs text-ink-800">
            {result.provider}:{result.modelId}
          </div>
          <div className="mt-0.5 text-xs text-ink-500">
            {result.actions.map((a) => LABEL.get(a) ?? a).join(" · ")}
          </div>
        </div>
        <div className={`flex items-center gap-1 text-xs font-medium ${status.tone}`}>
          <Icon className="size-3.5 shrink-0" />
          {status.text}
          {reused && <span className="font-normal text-ink-400">· earlier result</span>}
        </div>
      </div>
      <ul className="mt-2 space-y-1">
        {result.checks.map((c) => (
          <li key={c.name} className="text-xs">
            <span className={STATUS[c.status].tone}>{c.status === "pass" ? "✓" : c.status === "fail" ? "✗" : "!"}</span>{" "}
            <span className="text-ink-700">{c.name}</span>{" "}
            <span className="text-ink-400">{seconds(c.durationMs)}</span>
            {c.detail && <div className="ml-4 break-words text-ink-500">{c.detail}</div>}
          </li>
        ))}
      </ul>
    </li>
  );
}

export function ModelProbeReport({
  report,
  onRerun,
  running,
}: {
  report: ProbeReport;
  /** Run every check again, ignoring earlier results. */
  onRerun?: () => void;
  running?: boolean;
}) {
  const ran = report.results.length;
  const reused = report.reused.length;
  return (
    <div
      className={`rounded-xl p-3 ring-1 ring-inset ${
        report.ok ? "bg-emerald-50/60 ring-emerald-200" : "bg-red-50/60 ring-red-200"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold text-ink-800">
          {report.ok ? "Model checks passed" : "Model checks failed — nothing was published"}
        </div>
        {onRerun && (
          <Button variant="ghost" size="sm" leftIcon={<RefreshCw className="size-3.5" />} onClick={onRerun} loading={running}>
            Run again
          </Button>
        )}
      </div>
      <p className="mt-1 text-xs text-ink-500">
        {ran} checked live{reused ? `, ${reused} passed recently and were reused` : ""}
        {report.unchanged ? `, ${report.unchanged} unchanged from what is published` : ""}. Each check sends a tiny real request,
        so it costs a little; image checks cost about one to three images per model.
      </p>
      {ran + reused === 0 ? (
        <p className="mt-2 text-xs text-ink-600">Nothing new to check: every model call in this setup is already in use.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {report.results.map((r) => (
            <Row key={r.signature} result={r} />
          ))}
          {report.reused.map((r) => (
            <Row key={r.signature} result={r} reused />
          ))}
        </ul>
      )}
    </div>
  );
}
