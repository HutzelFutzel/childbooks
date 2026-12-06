"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronRight, Download, Loader2, RefreshCw } from "lucide-react";
import { Modal } from "../../components/Modal";
import { Button } from "../../components/Button";
import { useAdminAssetDownload } from "../../../state/adminAssetDownloadStore";
import { ASSET_GROUPS, type AssetGroupId, type AssetItem } from "../../../core/analytics/projectAssets";

function fmtBytes(n: number | null | undefined): string {
  if (!n) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** A checkbox that can show "some". */
function TriCheckbox({ state, onChange, disabled }: { state: "all" | "some" | "none"; onChange: (on: boolean) => void; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === "some";
  }, [state]);
  return (
    <input
      ref={ref}
      type="checkbox"
      className="size-4 accent-brand-500"
      checked={state === "all"}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      onClick={(e) => e.stopPropagation()}
    />
  );
}

/**
 * Tick which of a book's files to download, then get one ZIP with a manifest
 * mapping each file to its page/person and storage path. The pictures can show a
 * child, so the dialog sits behind the same grant as reading the book and every
 * download is audit-logged.
 */
export function AssetDownloadModal() {
  const s = useAdminAssetDownload();
  const [openGroups, setOpenGroups] = useState<Set<AssetGroupId>>(new Set());

  const byGroup = useMemo(() => {
    const m = new Map<AssetGroupId, AssetItem[]>();
    for (const item of s.catalog?.items ?? []) m.set(item.group, [...(m.get(item.group) ?? []), item]);
    return m;
  }, [s.catalog]);

  const chosen = (s.catalog?.items ?? []).filter((i) => s.selected.has(i.id));
  const chosenBytes = chosen.reduce((sum, i) => sum + (i.bytes ?? 0), 0);
  const busy = Boolean(s.progress);

  return (
    <Modal open={Boolean(s.target)} onClose={s.close} size="max-w-3xl" title={`Download assets · ${s.target?.title ?? "Untitled"}`}>
      <div className="space-y-4 text-sm">
        <p className="text-xs text-ink-500">
          Every file that belongs to this book. Tick what you need; you get one ZIP with a folder per group, readable
          file names, and a <code>manifest.json</code> linking each file to its page or person and its storage path (the
          same paths as the debug export). Downloads are recorded in the audit log.
        </p>

        {s.loading && !s.catalog ? (
          <div className="flex items-center justify-center py-12 text-ink-400">
            <Loader2 className="size-6 animate-spin" />
          </div>
        ) : s.catalog ? (
          <>
            {s.catalog.notes.map((n) => (
              <p key={n} className="text-xs text-accent-700">
                {n}
              </p>
            ))}
            <div className="divide-y divide-ink-50 rounded-xl ring-1 ring-ink-100">
              {ASSET_GROUPS.map((g) => {
                const items = byGroup.get(g.id) ?? [];
                const available = items.filter((i) => i.exists !== false);
                const picked = available.filter((i) => s.selected.has(i.id)).length;
                const state = picked === 0 ? "none" : picked === available.length ? "all" : "some";
                const bytes = items.reduce((sum, i) => sum + (i.bytes ?? 0), 0);
                const missing = items.length - available.length;
                const expanded = openGroups.has(g.id);
                return (
                  <div key={g.id} className={items.length ? "" : "opacity-50"}>
                    <div
                      className="flex cursor-pointer items-start gap-3 p-3 hover:bg-ink-50/50"
                      onClick={() =>
                        items.length &&
                        setOpenGroups((cur) => {
                          const next = new Set(cur);
                          if (next.has(g.id)) next.delete(g.id);
                          else next.add(g.id);
                          return next;
                        })
                      }
                    >
                      <span className="pt-0.5">
                        <TriCheckbox state={state} disabled={!available.length || busy} onChange={(on) => s.setGroup(g.id, on)} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2 font-medium text-ink-800">
                          {g.title}
                          {g.sensitive && items.length > 0 && (
                            <span className="rounded-full bg-accent-50 px-1.5 py-px text-[10px] font-semibold text-accent-700 ring-1 ring-inset ring-accent-100">
                              real photos of people
                            </span>
                          )}
                        </span>
                        <span className="block text-xs text-ink-500">{g.description}</span>
                        {missing > 0 && (
                          <span className="mt-0.5 block text-xs text-danger-600">
                            <AlertTriangle className="mr-1 inline size-3" />
                            {missing} referenced file(s) missing from storage
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-right text-xs text-ink-500 tabular-nums">
                        {items.length ? (
                          <>
                            {picked}/{available.length} · {fmtBytes(bytes)}
                          </>
                        ) : (
                          "none"
                        )}
                      </span>
                      {items.length > 0 && (
                        <ChevronRight className={`mt-0.5 size-4 shrink-0 text-ink-300 transition-transform ${expanded ? "rotate-90" : ""}`} />
                      )}
                    </div>
                    {expanded && (
                      <ul className="max-h-72 space-y-0.5 overflow-y-auto bg-ink-50/30 px-3 py-2">
                        {items.map((item) => (
                          <li key={item.id}>
                            <label
                              className={`flex items-center gap-2 rounded px-1.5 py-1 text-xs ${item.exists === false ? "text-ink-400" : "cursor-pointer text-ink-700 hover:bg-white"}`}
                              title={`${item.path}${item.refs.length ? `\nreferenced at ${item.refs.join(", ")}` : ""}`}
                            >
                              <input
                                type="checkbox"
                                className="size-3.5 accent-brand-500"
                                checked={s.selected.has(item.id)}
                                disabled={item.exists === false || busy}
                                onChange={() => s.toggle(item.id)}
                              />
                              <span className="min-w-0 flex-1 truncate">{item.label}</span>
                              {item.exists === false ? (
                                <span className="text-danger-600">missing</span>
                              ) : (
                                <span className="tabular-nums text-ink-400">{fmtBytes(item.bytes)}</span>
                              )}
                            </label>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-ink-600">
              <span className="font-semibold text-ink-700">Picture size:</span>
              {(["original", "web"] as const).map((size) => (
                <label key={size} className="flex cursor-pointer items-center gap-1.5">
                  <input type="radio" className="accent-brand-500" checked={s.size === size} disabled={busy} onChange={() => s.setSize(size)} />
                  {size === "original" ? "Original (as generated)" : "Web copy (smaller, where one exists)"}
                </label>
              ))}
            </div>
          </>
        ) : null}

        <div className="flex flex-wrap items-center gap-2 border-t border-ink-50 pt-4">
          <Button
            variant="primary"
            size="sm"
            loading={busy}
            disabled={!chosen.length || busy}
            leftIcon={<Download className="size-3.5" />}
            onClick={() => void s.download()}
          >
            {busy
              ? `Fetching ${s.progress!.done}/${s.progress!.total} (${fmtBytes(s.progress!.bytes)})`
              : `Download ZIP · ${chosen.length} file${chosen.length === 1 ? "" : "s"}${chosenBytes ? ` · ${fmtBytes(chosenBytes)}` : ""}`}
          </Button>
          <Button variant="ghost" size="sm" disabled={busy || s.loading} leftIcon={<RefreshCw className="size-3.5" />} onClick={() => void s.load()}>
            Refresh list
          </Button>
          {chosenBytes > 500 * 1024 * 1024 && <span className="text-xs text-accent-700">Large download: the ZIP is built in this browser tab.</span>}
          {s.error && <span className="w-full text-xs text-danger-600">{s.error}</span>}
        </div>
      </div>
    </Modal>
  );
}
