"use client";

import { useState, type ReactNode } from "react";
import type { OrderAnalytics } from "../../../../core/orders/analytics";
import { PRINT_PREP_STATUS_LABEL } from "../../../../core/orders/lifecycle";
import type { PrintPrepSettings } from "../../../../core/print/printPrep";
import { useAdminOrders, type PrinterConnection, type PrintPrepOverview } from "../../../../state/adminOrdersStore";
import { Button } from "../../../components/Button";
import { Collapse } from "../../adminMotion";
import { fmtDuration, fmtNumber, fmtPct, fmtRelative } from "../format";
import { Panel, SectionLabel, StatTile, StatusRows, ToneIcon, worstTone, type Tone } from "../kit";
import { fmtSmallUsd, tierLine } from "./shared";

// ---- Health, as rows ------------------------------------------------------------

export function connectionRows(c: PrinterConnection): { label: string; detail: string; tone: Tone }[] {
  const h = c.health;
  const rows: { label: string; detail: string; tone: Tone }[] = [];
  rows.push(
    !c.credentialsPresent
      ? { label: "Credentials", detail: "Not configured", tone: "bad" }
      : h.authFailures >= 3
        ? { label: "Credentials", detail: `Failing (${h.authFailures}×): ${h.lastAuthError ?? "unknown"}`, tone: "bad" }
        : h.lastAuthOkAt
          ? { label: "Credentials", detail: `OK · checked ${fmtRelative(h.lastAuthOkAt)}`, tone: h.authFailures > 0 ? "warn" : "ok" }
          : { label: "Credentials", detail: "Not checked yet", tone: "warn" },
  );
  rows.push(
    h.webhookStatus === "active"
      ? { label: "Status webhook", detail: "Active", tone: "ok" }
      : h.webhookStatus
        ? { label: "Status webhook", detail: `${h.webhookStatus[0].toUpperCase()}${h.webhookStatus.slice(1)}`, tone: "bad" }
        : { label: "Status webhook", detail: "Not checked yet", tone: "warn" },
  );
  rows.push({
    label: "Last webhook received",
    detail: h.lastWebhookAt ? fmtRelative(h.lastWebhookAt) : "Never",
    tone: h.lastWebhookAt ? "ok" : "warn",
  });
  if (h.signatureFailures > 0) {
    rows.push({
      label: "Rejected deliveries",
      detail: `${h.signatureFailures} bad signature${h.signatureFailures === 1 ? "" : "s"} in a row`,
      tone: h.signatureFailures >= 5 ? "bad" : "warn",
    });
  }
  for (const j of c.jobs) {
    rows.push({
      label: j.label,
      detail: j.lastRunAt
        ? `${fmtRelative(j.lastRunAt)}${j.ok === false ? " · last run failed" : ""}${j.summary ? ` · ${j.summary}` : ""}`
        : "Hasn't run yet",
      tone: j.stale || j.ok === false ? "bad" : j.lastRunAt ? "ok" : "warn",
    });
  }
  return rows;
}

function upscalerRow(p: PrintPrepOverview): { detail: string; tone: Tone } {
  const u = p.upscaler;
  if (!u.configured) return { detail: "No AI service set — pictures are enlarged with Lanczos only", tone: "warn" };
  const fails = u.consecutiveFailures ?? 0;
  if (fails >= 5) {
    return {
      detail: `Failing (${fails}× in a row${u.firstFailureAt ? ` since ${fmtRelative(u.firstFailureAt)}` : ""}): ${u.lastError ?? "unknown"}`,
      tone: "bad",
    };
  }
  if (fails > 0) return { detail: `${fails} recent failure(s): ${u.lastError ?? "unknown"}`, tone: "warn" };
  return { detail: u.lastSuccessAt ? `Answering · last success ${fmtRelative(u.lastSuccessAt)}` : "Not used yet", tone: u.lastSuccessAt ? "ok" : "warn" };
}

export function printFileRows(p: PrintPrepOverview): { label: string; detail: string; tone: Tone }[] {
  return [
    {
      label: "Preparation",
      detail: p.settings.enabled
        ? `On · falls back to standard files after ${p.settings.deadlineMinutes} min`
        : "Off — every order is placed with the standard files",
      tone: p.settings.enabled ? "ok" : "warn",
    },
    { label: "AI upscaler", ...upscalerRow(p) },
    {
      label: "Sweep",
      detail: p.sweep.lastRunAt
        ? `${fmtRelative(p.sweep.lastRunAt)}${p.sweep.ok === false ? " · last run failed" : ""}${p.sweep.summary ? ` · ${p.sweep.summary}` : ""}`
        : "Hasn't run yet",
      tone: p.sweep.stale || p.sweep.ok === false ? (p.settings.enabled ? "bad" : "warn") : "ok",
    },
  ];
}

/** The worst of the printer link and the print-file pipeline — for the tab's dot and the Orders banner. */
export function useSystemTone(): Tone | null {
  const connection = useAdminOrders((s) => s.connection);
  const p = useAdminOrders((s) => s.printPrep);
  if (!connection && !p) return null;
  const tones: Tone[] = [];
  if (connection) tones.push(...connectionRows(connection).map((r) => r.tone));
  // A broken pipeline that is switched off isn't a problem — the orders go out anyway.
  if (p && p.settings.enabled) tones.push(...printFileRows(p).map((r) => r.tone));
  // Only "bad" is worth flagging outside this view; warnings are for when you look.
  return worstTone(tones);
}

// ---- The view ---------------------------------------------------------------------

export function OrdersSystem({ analytics }: { analytics: OrderAnalytics | null }) {
  return (
    <div className="space-y-5">
      <ConnectionPanel />
      <PrintFilesPanel analytics={analytics} />
    </div>
  );
}

function ConnectionPanel() {
  const connection = useAdminOrders((s) => s.connection);
  const busy = useAdminOrders((s) => s.busyAction === "connection");
  const check = useAdminOrders((s) => s.checkConnection);
  const actionError = useAdminOrders((s) => s.actionError);
  if (!connection) return null;
  const rows = connectionRows(connection);
  const tone = worstTone(rows.map((r) => r.tone));

  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <ToneIcon tone={tone} />
          Printer connection <span className="font-normal text-ink-400">· {connection.env}</span>
        </span>
      }
      description={
        tone === "bad"
          ? "Something is broken — orders may not be moving."
          : tone === "warn"
            ? "Working, but something needs a look."
            : "Healthy: orders reach the printer and status updates come back."
      }
      actions={
        <Button variant="secondary" size="sm" loading={busy} onClick={() => void check()}>
          Check now
        </Button>
      }
      bodyClassName="p-4"
    >
      {actionError && <p className="mb-3 text-xs text-danger-600">{actionError}</p>}
      <StatusRows rows={rows} />
    </Panel>
  );
}

function PrintFilesPanel({ analytics }: { analytics: OrderAnalytics | null }) {
  const p = useAdminOrders((s) => s.printPrep);
  const error = useAdminOrders((s) => s.printPrepError);
  const busy = useAdminOrders((s) => s.busyAction);
  const test = useAdminOrders((s) => s.testUpscaler);
  const result = useAdminOrders((s) => s.upscalerTest);
  const open = useAdminOrders((s) => s.open);
  const [editing, setEditing] = useState(false);

  if (!p) {
    return error ? <Panel title="Print files" description={error} /> : null;
  }
  const rows = printFileRows(p);
  const tone = p.settings.enabled ? worstTone(rows.map((r) => r.tone)) : "warn";
  const net = p.money.collected30dUsd - p.money.spend30dUsd;
  const f = analytics?.printFiles ?? null;

  return (
    <Panel
      title={
        <span className="flex items-center gap-2">
          <ToneIcon tone={tone} />
          Print files
        </span>
      }
      description={
        tone === "bad"
          ? "Something is broken — orders still go out, but with standard-resolution files."
          : "Pictures are upscaled to 300 DPI after payment. A failure never blocks an order: it goes out with the files checked at checkout."
      }
      actions={
        <>
          <Button variant="secondary" size="sm" loading={busy === "print-prep-test"} onClick={() => void test()}>
            Test upscaler
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setEditing((v) => !v)} aria-expanded={editing}>
            {editing ? "Close settings" : "Settings"}
          </Button>
        </>
      }
      bodyClassName="space-y-5 p-4"
    >
      {error && <p className="text-xs text-danger-600">{error}</p>}
      {result && (
        <p className={`rounded-lg px-3 py-2 text-xs ${result.tier === "esrgan" ? "bg-success-50 text-success-700" : "bg-accent-50 text-accent-800"}`}>
          Test: {result.tier === "esrgan" ? "AI service" : "Lanczos fallback"} produced {result.width}×{result.height} in{" "}
          {fmtDuration(result.ms)} ({fmtSmallUsd(result.costUsd)})
          {result.fallbacks.length > 0 ? ` — ${result.fallbacks.join("; ")}` : ""}
        </p>
      )}

      <Collapse open={editing}>
        <PrintPrepSettingsForm initial={p.settings} onSaved={() => setEditing(false)} />
      </Collapse>

      <StatusRows rows={rows} />

      {p.active.length > 0 && (
        <div>
          <SectionLabel>Preparing now</SectionLabel>
          <ul className="divide-y divide-ink-100 rounded-xl border border-ink-100">
            {p.active.map((a) => (
              <li key={a.paymentId}>
                <button
                  type="button"
                  onClick={() => void open(a.paymentId)}
                  className="flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 text-left text-sm hover:bg-ink-50"
                >
                  <span className="font-medium text-ink-800">{PRINT_PREP_STATUS_LABEL[a.status]}</span>
                  <span className="text-xs text-ink-500">
                    {a.images.done}/{a.images.total} pictures · started {fmtRelative(a.startedAt)} · falls back in{" "}
                    {fmtDuration(Math.max(0, a.deadlineAt - Date.now()))}
                  </span>
                  <span className="ml-auto text-xs font-medium text-brand-600">Open</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <SectionLabel>Last 30 days</SectionLabel>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {f && (
            <>
              <StatTile
                label="At print resolution"
                value={fmtPct(f.hiresRate)}
                tone={f.finished > 3 && (f.hiresRate ?? 1) < 0.8 ? "bad" : (f.hiresRate ?? 1) >= 0.95 ? "good" : "default"}
              />
              <StatTile label="Fell back" value={`${fmtNumber(f.fallback)}`} hint={fmtPct(f.fallbackRate)} tone={(f.fallbackRate ?? 0) > 0.1 ? "bad" : "default"} />
              <StatTile label="Paid → files ready" value={f.duration.n ? fmtDuration(f.duration.p50) : "—"} hint={f.duration.n ? `slowest tenth ${fmtDuration(f.duration.p90)}` : undefined} />
            </>
          )}
          <StatTile label="Upscale spend" value={fmtSmallUsd(p.money.spend30dUsd)} />
          <StatTile label="Surcharge collected" value={fmtSmallUsd(p.money.collected30dUsd)} />
          <StatTile label="Net" value={`${net < 0 ? "−" : ""}${fmtSmallUsd(Math.abs(net))}`} tone={net < 0 ? "bad" : "good"} />
          <StatTile label="Pictures" value={fmtNumber(p.money.images30d)} hint={`${fmtNumber(p.money.slots30d)} paid slots`} />
        </div>
        {f && (
          <p className="mt-2 text-xs text-ink-500">
            Upscaled with: {tierLine(f.tiers)}
            {f.images.failed > 0 ? ` · ${fmtNumber(f.images.failed)} picture(s) kept their original resolution` : ""}
          </p>
        )}
      </div>

      {f && f.fallbackReasons.length > 0 && (
        <div>
          <SectionLabel>Why orders fell back</SectionLabel>
          <ul className="space-y-1">
            {f.fallbackReasons.map((e) => (
              <li key={e.reason} className="flex items-start gap-2 text-sm text-ink-600">
                <span className="w-6 shrink-0 text-right font-semibold tabular-nums text-ink-800">{e.count}</span>
                <span className="min-w-0 break-words">{e.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

function PrintPrepSettingsForm({ initial, onSaved }: { initial: PrintPrepSettings; onSaved: () => void }) {
  const save = useAdminOrders((s) => s.savePrintPrepSettings);
  const busy = useAdminOrders((s) => s.busyAction === "print-prep-settings");
  const [s, setS] = useState<PrintPrepSettings>(initial);
  const num = (v: string) => (v.trim() === "" ? 0 : Number(v));
  const input =
    "mt-1 h-9 w-full rounded-xl bg-white px-3 text-sm ring-1 ring-inset ring-ink-200 focus:outline-none focus:ring-2 focus:ring-brand-400";
  const field = (label: string, hint: string, el: ReactNode) => (
    <label className="block">
      <span className="text-sm font-medium text-ink-700">{label}</span>
      {el}
      <span className="mt-1 block text-xs text-ink-500">{hint}</span>
    </label>
  );

  return (
    <form
      className="space-y-5 rounded-xl bg-ink-50 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save(s).then((ok) => ok && onSaved());
      }}
    >
      <label className="flex items-center gap-2 text-sm font-medium text-ink-800">
        <input
          type="checkbox"
          checked={s.enabled}
          onChange={(e) => setS({ ...s, enabled: e.target.checked })}
          className="size-4 rounded border-ink-300 accent-brand-500"
        />
        Prepare print-resolution files for paid orders
      </label>
      <div>
        <SectionLabel>Upscaling</SectionLabel>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {field("Deadline (minutes)", "After this, the order goes out with the standard files.",
            <input type="number" min={5} max={1440} value={s.deadlineMinutes} onChange={(e) => setS({ ...s, deadlineMinutes: num(e.target.value) })} className={input} />)}
          {field("Upscale from", "A picture enlarged less than this is left alone.",
            <input type="number" step={0.05} min={1} max={3} value={s.minUpscaleRatio} onChange={(e) => setS({ ...s, minUpscaleRatio: num(e.target.value) })} className={input} />)}
          {field("Upscale at most", "Past this factor upscaling invents detail.",
            <input type="number" step={0.5} min={1} max={8} value={s.maxUpscaleRatio} onChange={(e) => setS({ ...s, maxUpscaleRatio: num(e.target.value) })} className={input} />)}
          {field("Largest picture (MP)", "Memory ceiling for one upscaled picture.",
            <input type="number" min={4} max={48} value={s.maxOutputMegapixels} onChange={(e) => setS({ ...s, maxOutputMegapixels: num(e.target.value) })} className={input} />)}
        </div>
      </div>
      <div>
        <SectionLabel>AI service</SectionLabel>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            {field("Upscaler URL", "Cloud Run service with POST /upscale?scale=2|4. Empty = Lanczos only.",
              <input value={s.upscaler.url} placeholder="https://upscaler-….run.app" onChange={(e) => setS({ ...s, upscaler: { ...s.upscaler, url: e.target.value } })} className={input} />)}
          </div>
          {field("Auth", "IAM: this project's service account must be allowed to invoke it.",
            <select value={s.upscaler.auth} onChange={(e) => setS({ ...s, upscaler: { ...s.upscaler, auth: e.target.value === "none" ? "none" : "iam" } })} className={input}>
              <option value="iam">IAM identity token</option>
              <option value="none">None</option>
            </select>)}
          {field("Timeout (s)", "One call, cold start included.",
            <input type="number" min={10} max={540} value={s.upscaler.timeoutSeconds} onChange={(e) => setS({ ...s, upscaler: { ...s.upscaler, timeoutSeconds: num(e.target.value) } })} className={input} />)}
          {field("Pictures at once", "Max instances × concurrency. Extra pictures wait.",
            <input type="number" min={1} max={64} value={s.upscaler.maxConcurrent} onChange={(e) => setS({ ...s, upscaler: { ...s.upscaler, maxConcurrent: num(e.target.value) } })} className={input} />)}
          {field("Cost per second ($)", "GPU price ÷ 3600, for cost tracking.",
            <input type="number" step={0.00001} min={0} max={1} value={s.upscaler.costPerSecondUsd} onChange={(e) => setS({ ...s, upscaler: { ...s.upscaler, costPerSecondUsd: num(e.target.value) } })} className={input} />)}
          {field("Base cost per picture ($)", "Resampling, storage and re-render share.",
            <input type="number" step={0.0001} min={0} max={1} value={s.baseCostPerImageUsd} onChange={(e) => setS({ ...s, baseCostPerImageUsd: num(e.target.value) })} className={input} />)}
        </div>
      </div>
      <div>
        <SectionLabel>Slack alerts (#ops)</SectionLabel>
        <div className="grid gap-4 sm:grid-cols-3">
          {field("Upscaler down for (min)", "Every AI call failing this long pages.",
            <input type="number" min={5} max={1440} value={s.alerts.outageMinutes} onChange={(e) => setS({ ...s, alerts: { ...s.alerts, outageMinutes: num(e.target.value) } })} className={input} />)}
          {field("Fallbacks per hour", "This many orders on standard files within an hour pages.",
            <input type="number" min={1} max={1000} value={s.alerts.fallbacksPerHour} onChange={(e) => setS({ ...s, alerts: { ...s.alerts, fallbacksPerHour: num(e.target.value) } })} className={input} />)}
          {field("Daily spend above ($)", "0 turns the cost alert off.",
            <input type="number" min={0} value={s.alerts.dailyCostUsd} onChange={(e) => setS({ ...s, alerts: { ...s.alerts, dailyCostUsd: num(e.target.value) } })} className={input} />)}
        </div>
      </div>
      <div className="flex justify-end">
        <Button type="submit" size="sm" loading={busy}>
          Save settings
        </Button>
      </div>
    </form>
  );
}
