"use client";

import { useMemo } from "react";
import { AlertTriangle, Check, ClipboardCopy, Download, FileJson, Lock, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Modal } from "../../components/Modal";
import { Button } from "../../components/Button";
import { useAdminAccess } from "../../../state/adminAccessStore";
import { useAdminDebugExport } from "../../../state/adminDebugExportStore";
import {
  DEBUG_PRESETS,
  DEBUG_SECTIONS,
  MAX_LOG_LIMIT,
  debugExportFileName,
  renderDebugMarkdown,
  type DebugExportOptions,
  type DebugSectionGroup,
  type DebugSectionStatus,
} from "../../../core/analytics/projectDebugExport";

const GROUP_LABELS: Record<DebugSectionGroup, string> = {
  book: "The book",
  conversation: "Conversation",
  activity: "Activity & errors",
  commerce: "Orders & money",
  raw: "Raw",
};

const OPTION_LABELS: { key: Exclude<keyof DebugExportOptions, "logLimit">; label: string; hint: string }[] = [
  { key: "userLogs", label: "Include the user's untagged logs", hint: "Crashes and auth errors often carry no book id." },
  { key: "checkFiles", label: "Check pictures exist in Storage", hint: "Finds a book pointing at a missing file." },
  { key: "runCalls", label: "Provider calls behind each action", hint: "Model, step, tokens and error of every call. Slower." },
  { key: "full", label: "Full mode", hint: "Every version of every page and the undo snapshots on chat messages. Large." },
];

const STATUS_TONE: Record<DebugSectionStatus, string> = {
  ok: "text-success-700 bg-success-50 ring-success-100",
  empty: "text-ink-500 bg-ink-50 ring-ink-100",
  denied: "text-accent-700 bg-accent-50 ring-accent-100",
  error: "text-danger-700 bg-danger-50 ring-danger-100",
};

function download(name: string, body: string, type: string): void {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function fmtSize(chars: number): string {
  const kb = chars / 1024;
  const size = kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(kb))} KB`;
  // ~4 characters per token is close enough to say whether it fits a context window.
  return `${size} · ~${Math.round(chars / 4).toLocaleString()} tokens`;
}

/**
 * Pick what goes into a book's debug export, build it, then copy it as
 * Markdown for an AI or download it (.md / .json). See
 * `core/analytics/projectDebugExport.ts` for what each section contains.
 */
export function DebugExportModal() {
  const s = useAdminDebugExport();
  const canRead = useAdminAccess((a) => a.canRead);

  const markdown = useMemo(
    () => (s.bundle ? renderDebugMarkdown(s.bundle, { problem: s.problem, summariesOnly: s.summariesOnly }) : ""),
    [s.bundle, s.problem, s.summariesOnly],
  );
  const sectionSizes = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [id, r] of Object.entries(s.bundle?.sections ?? {})) {
      out[id] = (r?.summary?.join("\n").length ?? 0) + (s.summariesOnly ? 0 : JSON.stringify(r?.data ?? null).length);
    }
    return out;
  }, [s.bundle, s.summariesOnly]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(markdown);
      toast.success("Debug export copied — paste it into your AI chat");
    } catch {
      toast.error("Couldn't copy (the browser refused). Download the .md file instead.");
    }
  };

  const groups = [...new Set(DEBUG_SECTIONS.map((d) => d.group))];

  return (
    <Modal
      open={Boolean(s.target)}
      onClose={s.close}
      size="max-w-4xl"
      title={`Debug export · ${s.target?.title ?? "Untitled"}`}
    >
      <div className="space-y-5 text-sm">
        <p className="text-xs text-ink-500">
          Everything stored about this book — the book itself, the chat, logs, actions, jobs, assets and orders — in
          one file to paste into an AI or attach to a bug. It contains the story, names and the user&apos;s own words,
          so treat it as personal data. Every export is recorded in the audit log.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-ink-700">Presets:</span>
          {DEBUG_PRESETS.map((p) => {
            const active = p.sections.length === s.sections.length && p.sections.every((id) => s.sections.includes(id));
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => s.setSections(p.sections)}
                className={`rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition ${
                  active ? "bg-brand-50 text-brand-700 ring-brand-200" : "bg-white text-ink-600 ring-ink-100 hover:bg-ink-50"
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {groups.map((g) => (
            <fieldset key={g} className="space-y-1.5">
              <legend className="mb-1 text-xs font-semibold text-ink-700">{GROUP_LABELS[g]}</legend>
              {DEBUG_SECTIONS.filter((d) => d.group === g).map((d) => {
                const needs = "needs" in d ? d.needs : undefined;
                const allowed = !needs || canRead(needs);
                const result = s.bundle?.sections[d.id];
                return (
                  <label
                    key={d.id}
                    className={`flex cursor-pointer items-start gap-2 rounded-lg p-1.5 hover:bg-ink-50/60 ${allowed ? "" : "opacity-60"}`}
                    title={allowed ? undefined : `Needs the ${needs} permission`}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 accent-brand-500"
                      checked={s.sections.includes(d.id)}
                      disabled={!allowed}
                      onChange={() => s.toggleSection(d.id)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5 font-medium text-ink-800">
                        {d.title}
                        {!allowed && <Lock className="size-3 text-ink-400" />}
                        {result && (
                          <span className={`rounded-full px-1.5 py-px text-[10px] font-semibold ring-1 ring-inset ${STATUS_TONE[result.status]}`}>
                            {result.status === "ok" ? fmtSize(sectionSizes[d.id] ?? 0) : result.status}
                          </span>
                        )}
                      </span>
                      <span className="block text-xs text-ink-500">{d.description}</span>
                      {result?.error && <span className="block text-xs text-danger-600">{result.error}</span>}
                    </span>
                  </label>
                );
              })}
            </fieldset>
          ))}
        </div>

        <div className="space-y-1.5 rounded-xl bg-ink-50/50 p-3">
          <div className="text-xs font-semibold text-ink-700">Options</div>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {OPTION_LABELS.map((o) => (
              <label key={o.key} className="flex cursor-pointer items-start gap-2" title={o.hint}>
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-brand-500"
                  checked={s.options[o.key]}
                  onChange={(e) => s.setOption(o.key, e.target.checked)}
                />
                <span>
                  <span className="text-ink-800">{o.label}</span>
                  <span className="block text-[11px] text-ink-500">{o.hint}</span>
                </span>
              </label>
            ))}
            <label className="flex items-center gap-2">
              <span className="text-ink-800">Max log entries</span>
              <input
                type="number"
                min={1}
                max={MAX_LOG_LIMIT}
                value={s.options.logLimit}
                onChange={(e) => s.setOption("logLimit", Math.min(MAX_LOG_LIMIT, Math.max(1, Number(e.target.value) || 1)))}
                className="w-24 rounded-lg border border-ink-100 px-2 py-1 text-sm"
              />
            </label>
          </div>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-semibold text-ink-700">What&apos;s the problem? (optional — goes at the top for the AI)</span>
          <textarea
            value={s.problem}
            onChange={(e) => s.setProblem(e.target.value)}
            rows={3}
            placeholder="e.g. The user says page 7 keeps showing the old picture after redrawing it, since yesterday."
            className="w-full rounded-lg border border-ink-100 px-3 py-2 text-sm"
          />
        </label>

        <div className="flex flex-wrap items-center gap-2 border-t border-ink-50 pt-4">
          <Button
            variant={s.bundle && !s.stale ? "secondary" : "primary"}
            size="sm"
            loading={s.loading}
            disabled={s.sections.length === 0}
            leftIcon={<RefreshCw className="size-3.5" />}
            onClick={() => void s.build()}
          >
            {s.bundle ? "Rebuild" : "Build export"}
          </Button>
          {s.bundle && (
            <>
              <Button variant="primary" size="sm" leftIcon={<ClipboardCopy className="size-3.5" />} onClick={() => void copy()}>
                Copy for AI
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Download className="size-3.5" />}
                onClick={() => download(debugExportFileName(s.bundle!, "md"), markdown, "text/markdown;charset=utf-8")}
              >
                .md
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<FileJson className="size-3.5" />}
                onClick={() =>
                  download(
                    debugExportFileName(s.bundle!, "json"),
                    JSON.stringify({ problem: s.problem || undefined, ...s.bundle }, null, 2),
                    "application/json",
                  )
                }
              >
                .json
              </Button>
              <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-xs text-ink-600">
                <input
                  type="checkbox"
                  className="size-3.5 accent-brand-500"
                  checked={s.summariesOnly}
                  onChange={(e) => s.setSummariesOnly(e.target.checked)}
                />
                Summaries only (no JSON)
              </label>
              <span className="w-full text-xs text-ink-500">
                <Check className="mr-1 inline size-3 text-success-600" />
                Markdown: {fmtSize(markdown.length)}
                {s.stale && (
                  <span className="ml-2 text-accent-700">
                    <AlertTriangle className="mr-0.5 inline size-3" />
                    Selection changed — rebuild to include it.
                  </span>
                )}
              </span>
            </>
          )}
          {s.error && <span className="w-full text-xs text-danger-600">{s.error}</span>}
        </div>
      </div>
    </Modal>
  );
}
