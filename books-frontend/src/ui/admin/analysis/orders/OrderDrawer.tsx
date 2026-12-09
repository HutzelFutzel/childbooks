"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, ChevronDown, Copy, Loader2, RotateCcw } from "lucide-react";
import { countryFlag, countryLabel } from "../../../../core/analytics/markets";
import {
  ATTENTION_REASON_ACTION,
  ATTENTION_REASON_LABEL,
  PRINT_ORDER_STATE_LABEL,
  PRINT_PREP_STATUS_LABEL,
  RESOLUTION_LABEL,
  providerJobIsLive,
  type AttentionReason,
} from "../../../../core/orders/lifecycle";
import {
  useAdminOrders,
  type OrderAction,
  type OrderDetail,
  type OrderRecipientView,
} from "../../../../state/adminOrdersStore";
import { Button } from "../../../components/Button";
import { buttonClass } from "../../../components/buttonStyles";
import { ConfirmModal } from "../../../components/ConfirmModal";
import { Drawer } from "../../../components/Drawer";
import { Field, Input } from "../../../components/Input";
import { Popover } from "../../../components/Popover";
import { useUnsavedChanges } from "../../unsavedChanges";
import { fmtDateTime, fmtDuration, fmtMoney, fmtRelative } from "../format";
import { Facts, SectionLabel, fmtAge } from "../kit";
import { RehearsalTag, ResolveDialog, StateBadge, TIER_LABEL, fmtSmallUsd, isRehearsal, tierLine } from "./shared";

export function OrderDrawer() {
  const selectedKey = useAdminOrders((s) => s.selectedKey);
  const detail = useAdminOrders((s) => s.detail);
  const detailLoading = useAdminOrders((s) => s.detailLoading);
  const actionError = useAdminOrders((s) => s.actionError);
  const close = useAdminOrders((s) => s.open);

  return (
    <Drawer open={Boolean(selectedKey)} onClose={() => void close(null)} side="right" title="Order" widthClass="max-w-2xl">
      {detailLoading && !detail && (
        <div className="flex items-center justify-center py-16 text-ink-400" role="status">
          <Loader2 className="size-5 animate-spin" />
        </div>
      )}
      {!detailLoading && !detail && actionError && (
        <p className="rounded-lg bg-danger-50 px-3 py-2 text-sm text-danger-700">{actionError}</p>
      )}
      {detail && detail.record.key === selectedKey && <OrderDetailView detail={detail} />}
    </Drawer>
  );
}

type Confirm = "cancel" | "replace" | "cancel-and-refund" | null;

/** Every action this order allows right now, and which one fixes its problem. */
function useOrderActions(detail: OrderDetail) {
  const { record: r, payment } = detail;
  // A test order's job was never sent, so there is nothing at the printer to sync, stop or replace.
  const atPrinter = Boolean(r.currentJobId) && !r.testOrder;
  const live = atPrinter && providerJobIsLive(r.luluStatus);
  const notRefunded = payment?.status !== "refunded";
  const unplaced = !r.currentJobId && payment?.status === "paid";
  const run = detail.printPrep?.run ?? null;
  const can = {
    retry: !r.currentJobId && notRefunded && ["paid", "retrying", "failed", "placing"].includes(r.state),
    replace: atPrinter && !live && notRefunded,
    sync: atPrinter,
    cancel: live,
    refund: !r.testOrder && (payment?.status === "paid" || payment?.status === "partially_refunded") && r.state !== "shipped",
    correct: !r.testOrder && !live && notRefunded && Boolean(payment?.recipient) && r.state !== "shipped",
    standardFiles: unplaced && Boolean(run?.active),
    rerunPrep: unplaced && Boolean(payment?.printPrepEligible) && !run?.active && run?.status !== "ready",
  };
  /** The one action that addresses the open problem, when it's available. */
  const FIX: Record<AttentionReason, keyof typeof can> = {
    files_not_ready: "standardFiles",
    not_placed: "retry",
    placement_failed: "retry",
    rejected: "replace",
    cancelled_unrefunded: "refund",
    refunded_active: "cancel",
    provider_unpaid: "sync",
    on_hold: "sync",
    stuck_in_production: "sync",
    sync_stale: "sync",
  };
  const fix = r.attention && can[FIX[r.attention.reason]] ? FIX[r.attention.reason] : null;
  return { can, fix, live };
}

const ACTION_LABEL = {
  retry: "Retry placement",
  replace: "Place a new job",
  sync: "Sync with printer",
  cancel: "Cancel at printer",
  refund: "Cancel & refund",
  correct: "Correct address",
  standardFiles: "Place with standard files",
  rerunPrep: "Prepare files again",
} as const;

function OrderDetailView({ detail }: { detail: OrderDetail }) {
  const { record: r, events, payment } = detail;
  const act = useAdminOrders((s) => s.act);
  const busy = useAdminOrders((s) => s.busyAction);
  const actionError = useAdminOrders((s) => s.actionError);
  const notice = useAdminOrders((s) => s.notice);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [refundReason, setRefundReason] = useState("");
  const [editingRecipient, setEditingRecipient] = useState(false);
  const [resolving, setResolving] = useState(false);
  const { can, fix, live } = useOrderActions(detail);
  const run = (a: OrderAction, body?: Record<string, unknown>) => void act(r.key, a, body);

  /** Start an action: some ask first, the address opens its form, the rest just run. */
  const start = (k: keyof typeof can) => {
    switch (k) {
      case "retry":
        return run("retry");
      case "replace":
        return setConfirm("replace");
      case "sync":
        return run("sync");
      case "cancel":
        return setConfirm("cancel");
      case "refund":
        return setConfirm("cancel-and-refund");
      case "correct":
        return setEditingRecipient(true);
      case "standardFiles":
        return run("use-standard-files");
      case "rerunPrep":
        return run("rerun-print-prep");
    }
  };
  const busyFor: Record<keyof typeof can, string> = {
    retry: "retry",
    replace: "replace",
    sync: "sync",
    cancel: "cancel",
    refund: "cancel-and-refund",
    correct: "recipient",
    standardFiles: "use-standard-files",
    rerunPrep: "rerun-print-prep",
  };
  const dangerous = new Set<keyof typeof can>(["cancel", "refund"]);
  const others = (Object.keys(can) as (keyof typeof can)[]).filter((k) => can[k] && k !== fix);

  return (
    <div className="space-y-6 pb-8">
      {/* Who, what, where */}
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <StateBadge state={r.state} />
          <RehearsalTag order={r} />
          {r.luluStatus && <span className="text-xs text-ink-500">Printer says {r.luluStatus}</span>}
        </div>
        <p className="mt-2 text-base font-semibold text-ink-900">{r.recipientName ?? "Unknown recipient"}</p>
        <p className="text-sm text-ink-600">{r.recipientEmail ?? r.uid ?? "no email"}</p>
        <p className="mt-1 text-xs text-ink-500">
          {[
            r.destinationCountry ? `${countryFlag(r.destinationCountry)} ${countryLabel(r.destinationCountry)}` : null,
            r.copies ? `${r.copies} ${r.copies === 1 ? "copy" : "copies"}` : null,
            r.pages ? `${r.pages} pages` : null,
            r.shippingMethod,
            r.amountPaid != null ? fmtMoney(r.amountPaid, r.currency) : null,
            r.paidAt ? `paid ${fmtRelative(r.paidAt)}` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </header>

      {/* The problem, and how to fix it */}
      {r.attention && (
        <section className="rounded-2xl bg-danger-50 p-4 ring-1 ring-danger-100" aria-label="Problem">
          <p className="text-sm font-semibold text-danger-800">
            {ATTENTION_REASON_LABEL[r.attention.reason]}
            <span className="font-normal text-danger-700"> · for {fmtAge(Date.now() - r.attention.since)}</span>
          </p>
          <p className="mt-1 text-sm text-danger-700">{r.attention.detail}</p>
          <p className="mt-2 text-sm text-danger-800">
            <strong>What to do:</strong> {ATTENTION_REASON_ACTION[r.attention.reason]}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {fix && (
              <Button size="sm" variant={dangerous.has(fix) ? "danger" : "primary"} loading={busy === busyFor[fix]} onClick={() => start(fix)}>
                {ACTION_LABEL[fix]}
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<CheckCircle2 className="size-4" />}
              onClick={() => setResolving(true)}
            >
              Mark resolved…
            </Button>
          </div>
        </section>
      )}

      {r.resolution && (
        <section className="flex flex-wrap items-start gap-3 rounded-2xl bg-success-50 p-4 ring-1 ring-success-100" aria-label="Resolved">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success-600" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-success-800">Resolved — {RESOLUTION_LABEL[r.resolution.kind]}</p>
            <p className="text-sm text-success-700">
              {r.resolution.by}, {fmtRelative(r.resolution.at)}
              {r.resolution.reason ? ` · was “${ATTENTION_REASON_LABEL[r.resolution.reason].toLowerCase()}”` : ""}
            </p>
            {r.resolution.note && <p className="mt-1 text-sm text-success-800">“{r.resolution.note}”</p>}
          </div>
          <Button size="sm" variant="ghost" leftIcon={<RotateCcw className="size-4" />} loading={busy === "reopen"} onClick={() => run("reopen")}>
            Reopen
          </Button>
        </section>
      )}

      {/* Everything else you can do */}
      <section>
        <SectionLabel>Actions</SectionLabel>
        <div className="flex flex-wrap gap-2">
          {others.map((k) => (
            <Button
              key={k}
              size="sm"
              variant={dangerous.has(k) ? "danger" : "secondary"}
              loading={busy === busyFor[k]}
              onClick={() => start(k)}
              disabled={k === "correct" && editingRecipient}
            >
              {ACTION_LABEL[k]}
            </Button>
          ))}
          <ResendEmailMenu busy={busy === "resend-email"} onPick={(kind) => run("resend-email", { kind })} />
          {!r.attention && !r.resolution && (
            <Button size="sm" variant="ghost" onClick={() => setResolving(true)}>
              Mark resolved…
            </Button>
          )}
        </div>
        {actionError && <p className="mt-3 rounded-lg bg-danger-50 px-3 py-2 text-sm text-danger-700">{actionError}</p>}
        {notice && <p className="mt-3 rounded-lg bg-success-50 px-3 py-2 text-sm text-success-700">{notice}</p>}
        {editingRecipient && payment?.recipient && (
          <RecipientCorrectionForm
            recipient={payment.recipient}
            busy={busy === "recipient"}
            onCancel={() => setEditingRecipient(false)}
            onSubmit={async (fixValues) => {
              if (await act(r.key, "recipient", fixValues)) setEditingRecipient(false);
            }}
          />
        )}
      </section>

      <TestPackagePanel detail={detail} />

      <section>
        <SectionLabel>Details</SectionLabel>
        <Facts
          items={[
            { label: "Payment", value: payment ? `${payment.status.replace("_", " ")} · ${fmtMoney(payment.amount, payment.currency)}` : "—" },
            { label: "Refunded", value: payment && payment.refundedAmount > 0 ? fmtMoney(payment.refundedAmount, payment.currency) : "—" },
            {
              label: "Printer cost",
              value: r.actualCost
                ? fmtMoney(r.actualCost.amount, r.actualCost.currency)
                : r.estimatedCost
                  ? `~${fmtMoney(r.estimatedCost.amount, r.estimatedCost.currency)} (estimate)`
                  : "—",
            },
            { label: "Placement attempts", value: String(r.attempts) },
            { label: "Paid", value: fmtDateTime(r.paidAt) },
            { label: "Sent to printer", value: fmtDateTime(r.placedAt) },
            { label: "In production", value: fmtDateTime(r.inProductionAt) },
            { label: "Shipped", value: fmtDateTime(r.shippedAt) },
            { label: "Last word from printer", value: fmtRelative(Math.max(r.lastWebhookAt ?? 0, r.lastSyncAt ?? 0) || null) },
            { label: "Address corrected", value: r.addressCorrected ? "Yes — check the job" : "No" },
            { label: "Order id", value: <CopyText text={r.paymentId ?? r.key} /> },
            { label: "Printer job", value: r.jobIds.length ? <CopyText text={r.jobIds.join(", ")} /> : "—" },
          ]}
        />
      </section>

      {r.shipments.length > 0 && (
        <section>
          <SectionLabel>Tracking</SectionLabel>
          {r.shipments.map((s, i) => (
            <p key={i} className="text-sm text-ink-700">
              {s.carrier ?? "Carrier"} ·{" "}
              {s.trackingUrl ? (
                <a href={s.trackingUrl} target="_blank" rel="noreferrer" className="text-brand-600 underline">
                  {s.trackingNumber ?? "track"}
                </a>
              ) : (
                (s.trackingNumber ?? "no number yet")
              )}
            </p>
          ))}
        </section>
      )}

      {r.lastError && (
        <section>
          <SectionLabel>Last error</SectionLabel>
          <p className="break-words rounded-xl bg-ink-50 px-3 py-2 font-mono text-xs text-ink-700">{r.lastError}</p>
        </section>
      )}

      <PrintFilesSection detail={detail} />

      <section>
        <SectionLabel>Timeline</SectionLabel>
        <ol className="space-y-3 border-l border-ink-100 pl-4">
          {events.length === 0 && <li className="text-sm text-ink-400">Nothing recorded yet.</li>}
          {[...events].reverse().map((e) => (
            <li key={e.id} className="relative">
              <span className="absolute -left-[1.3rem] top-1.5 size-2 rounded-full bg-ink-300" />
              <p className="text-sm text-ink-800">{e.message ?? e.type}</p>
              <p className="text-xs text-ink-400">
                {fmtDateTime(e.at)} · {e.source}
                {e.toState && e.fromState !== e.toState
                  ? ` · ${e.fromState ? `${PRINT_ORDER_STATE_LABEL[e.fromState]} → ` : ""}${PRINT_ORDER_STATE_LABEL[e.toState]}`
                  : ""}
              </p>
            </li>
          ))}
        </ol>
      </section>

      <ResolveDialog
        open={resolving}
        onClose={() => setResolving(false)}
        count={1}
        defaultKind={isRehearsal(r) ? "not_real" : "fixed_elsewhere"}
        busy={busy === "resolve"}
        error={resolving ? actionError : null}
        onConfirm={async (kind, note) => {
          if (await act(r.key, "resolve", { kind, note })) setResolving(false);
        }}
      />
      <ConfirmModal
        open={confirm === "cancel"}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          run("cancel");
        }}
        title="Cancel at the printer?"
        confirmLabel="Cancel the job"
        danger
      >
        The printer stops this job if production hasn&apos;t started. It can&apos;t be undone — to print the book again you&apos;ll
        place a new job. The customer is not refunded.
      </ConfirmModal>
      <ConfirmModal
        open={confirm === "replace"}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          run("replace");
        }}
        title="Place a new print job?"
        confirmLabel="Place new job"
      >
        The current job is dead ({r.luluStatus ?? "no status"}), so a fresh one is sent with the same files and address. The
        customer is not charged again.
      </ConfirmModal>
      <ConfirmModal
        open={confirm === "cancel-and-refund"}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          run("cancel-and-refund", { reason: refundReason });
          setRefundReason("");
        }}
        title="Cancel and refund this order?"
        confirmLabel="Cancel & refund"
        danger
      >
        <span className="block">
          {live
            ? "The print job is canceled at the printer first; if the printer refuses (production started), nothing is refunded."
            : "No print job is active, so nothing is canceled at the printer."}{" "}
          Then the rest of the payment
          {payment ? ` (${fmtMoney(payment.amount - payment.refundedAmount, payment.currency)})` : ""} is refunded and the
          customer gets a cancellation email. This can&apos;t be undone.
        </span>
        <Field label="Reason (optional, for the timeline)" className="mt-3">
          <Input value={refundReason} onChange={(e) => setRefundReason(e.target.value)} />
        </Field>
      </ConfirmModal>
    </div>
  );
}

function ResendEmailMenu({ busy, onPick }: { busy: boolean; onPick: (kind: "confirmation" | "shipped" | "failed") => void }) {
  const items = [
    { kind: "confirmation", label: "Order confirmation" },
    { kind: "shipped", label: "Shipped" },
    { kind: "failed", label: "Problem with order" },
  ] as const;
  return (
    <Popover
      align="start"
      panelClassName="w-56 rounded-2xl bg-white p-1.5 shadow-lg ring-1 ring-ink-100"
      trigger={(open) => (
        <span className={buttonClass({ variant: "ghost", size: "sm" })}>
          {busy ? "Sending…" : "Resend email"}
          <ChevronDown aria-hidden className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
        </span>
      )}
    >
      {(close) => (
        <ul role="menu">
          {items.map((i) => (
            <li key={i.kind}>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  close();
                  onPick(i.kind);
                }}
                className="w-full rounded-xl px-3 py-2 text-left text-sm text-ink-700 hover:bg-ink-50"
              >
                {i.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Popover>
  );
}

function CopyText({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="inline-flex max-w-full items-center gap-1">
      <span className="truncate font-mono text-xs">{text}</span>
      <button
        type="button"
        aria-label="Copy"
        onClick={() => {
          void navigator.clipboard?.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        }}
        className="grid size-6 shrink-0 place-items-center rounded-md text-ink-400 hover:bg-ink-100 hover:text-ink-600"
      >
        {copied ? <CheckCircle2 className="size-3.5 text-success-600" /> : <Copy className="size-3.5" />}
      </button>
    </span>
  );
}

// ---- Files ---------------------------------------------------------------------------

function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Saved under its own name when the file host allows it; otherwise opened, to save from the viewer. */
async function downloadFile(url: string, name: string): Promise<void> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    saveBlob(await res.blob(), name);
  } catch {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/** A test order's stand-in for the printer: exactly what it would have been sent. */
function TestPackagePanel({ detail }: { detail: OrderDetail }) {
  const { record: r, testPackage: pkg } = detail;
  const [fetching, setFetching] = useState<"interior" | "cover" | null>(null);
  if (!r.testOrder) return null;
  const fetchPart = async (part: "interior" | "cover") => {
    if (!pkg) return;
    setFetching(part);
    try {
      await downloadFile(pkg.files[part], `${pkg.orderId}-${part}.pdf`);
    } finally {
      setFetching(null);
    }
  };
  return (
    <section className="rounded-2xl border border-dashed border-accent-300 bg-accent-50/60 p-4">
      <SectionLabel className="text-accent-800">Test order · print package</SectionLabel>
      {!pkg ? (
        <p className="text-sm text-accent-900">
          Nothing was charged. The package appears here once the order reaches the point where it would go to the printer
          {r.state === "preparing_files" ? " — the files are being prepared now" : ""}.
        </p>
      ) : (
        <>
          <p className="text-sm text-accent-900">
            Nothing was charged or sent. This is what the {pkg.env} printer would have received {fmtRelative(pkg.createdAt)}, with{" "}
            {pkg.printResolution ? "the print-resolution (upscaled) files" : "the files checked at checkout"}.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" loading={fetching === "interior"} onClick={() => void fetchPart("interior")}>
              Interior PDF
            </Button>
            <Button size="sm" variant="secondary" loading={fetching === "cover"} onClick={() => void fetchPart("cover")}>
              Cover PDF
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                saveBlob(new Blob([JSON.stringify(pkg.request, null, 2)], { type: "application/json" }), `${pkg.orderId}-print-job.json`)
              }
            >
              Print job (JSON)
            </Button>
          </div>
          <p className="mt-2 text-xs text-accent-800">The JSON is the request body for {pkg.endpoint}.</p>
        </>
      )}
    </section>
  );
}

function FileLinks({ files, label }: { files: { interior?: string; cover?: string } | null; label: string }) {
  if (!files?.interior && !files?.cover) return <span className="text-ink-400">{label}: not ready</span>;
  return (
    <span>
      {label}:{" "}
      {files.interior ? (
        <a href={files.interior} target="_blank" rel="noreferrer" className="text-brand-600 underline">
          interior
        </a>
      ) : (
        "interior pending"
      )}
      {" · "}
      {files.cover ? (
        <a href={files.cover} target="_blank" rel="noreferrer" className="text-brand-600 underline">
          cover
        </a>
      ) : (
        "cover pending"
      )}
    </span>
  );
}

function PrintFilesSection({ detail }: { detail: OrderDetail }) {
  const { payment, printPrep } = detail;
  if (!printPrep && !payment?.printPrepEligible && !payment?.checkoutFiles && !payment?.placedFiles) return null;
  const run = printPrep?.run ?? null;
  const multi = payment?.versions && payment.versions.length > 1;

  return (
    <section>
      <SectionLabel>Print files</SectionLabel>
      <div className="space-y-2 rounded-2xl border border-ink-100 p-4 text-sm">
        {!run ? (
          <p className="text-ink-600">Not prepared — placed with the files checked at checkout.</p>
        ) : (
          <>
            <p className={`font-medium ${run.status === "fallback" ? "text-accent-700" : run.status === "ready" ? "text-success-700" : "text-ink-800"}`}>
              {PRINT_PREP_STATUS_LABEL[run.status]}
              {run.active ? ` · falls back in ${fmtDuration(Math.max(0, run.deadlineAt - Date.now()))}` : ""}
            </p>
            {run.reason && <p className="text-ink-600">{run.reason}</p>}
            <p className="text-xs text-ink-500">
              {run.images.done}/{run.images.total} pictures upscaled
              {run.images.failed ? ` · ${run.images.failed} kept original` : ""} · {tierLine(run.tiers)} · {fmtSmallUsd(run.costUsd)} ·{" "}
              {run.finishedAt ? `took ${fmtDuration(run.finishedAt - run.startedAt)}` : `started ${fmtRelative(run.startedAt)}`}
            </p>
          </>
        )}

        <div className="text-xs text-ink-600">
          {multi ? (
            <ul className="space-y-1">
              {payment!.versions!.map((v, i) => (
                <li key={i}>
                  <span className="font-mono text-ink-700">{v.productSku}</span> · {v.copies}×, {v.pageCount} pp ·{" "}
                  <FileLinks files={v.placedFiles ?? v.checkoutFiles} label={v.placedFiles ? "sent to printer" : "checkout files"} />
                </li>
              ))}
            </ul>
          ) : (
            <FileLinks
              files={payment?.placedFiles ?? payment?.checkoutFiles ?? null}
              label={payment?.placedFiles ? "Sent to printer" : "Checkout files"}
            />
          )}
        </div>

        {printPrep && printPrep.images.length > 0 && (
          <details>
            <summary className="cursor-pointer text-xs font-medium text-brand-600">Pictures ({printPrep.images.length})</summary>
            <table className="mt-2 w-full text-xs">
              <thead>
                <tr className="text-left text-ink-500">
                  <th className="py-1 font-medium">Enlarged</th>
                  <th className="py-1 font-medium">Size</th>
                  <th className="py-1 font-medium">With</th>
                  <th className="py-1 font-medium">Result</th>
                </tr>
              </thead>
              <tbody>
                {printPrep.images.map((img) => (
                  <tr key={img.blobId} className="border-t border-ink-50 align-top">
                    <td className="py-1 tabular-nums text-ink-700">{img.demand.toFixed(2)}×</td>
                    <td className="py-1 tabular-nums text-ink-600">
                      {img.naturalWidth}×{img.naturalHeight} → {img.target.width}×{img.target.height}
                    </td>
                    <td className="py-1 text-ink-600">{img.tier ? `${TIER_LABEL[img.tier] ?? img.tier}${img.cached ? " (reused)" : ""}` : "—"}</td>
                    <td className={`py-1 ${img.status === "failed" ? "text-danger-600" : "text-ink-600"}`} title={[img.error, ...img.fallbacks].filter(Boolean).join("\n")}>
                      {img.status === "done" ? fmtDuration(img.durationMs) : img.status}
                      {img.error ? ` · ${img.error}` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
        {run && run.timeline.length > 0 && (
          <details>
            <summary className="cursor-pointer text-xs font-medium text-brand-600">Steps</summary>
            <ul className="mt-1 space-y-0.5">
              {run.timeline.map((t, i) => (
                <li key={i} className="text-xs text-ink-600">
                  <span className="text-ink-400">{fmtDateTime(t.at)}</span> · {t.message}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}

// ---- Address correction ---------------------------------------------------------------

const RECIPIENT_FIELDS = [
  { key: "name", label: "Name" },
  { key: "email", label: "Email" },
  { key: "phoneNumber", label: "Phone" },
  { key: "taxId", label: "Tax id (CPF / RUT / RFC)" },
  { key: "line1", label: "Street" },
  { key: "line2", label: "Apt / unit" },
  { key: "townOrCity", label: "City" },
  { key: "stateOrCounty", label: "State / region" },
  { key: "postalOrZipCode", label: "Postal code" },
] as const;

type RecipientFix = Partial<Record<(typeof RECIPIENT_FIELDS)[number]["key"], string>>;

function recipientValues(r: OrderRecipientView): Required<RecipientFix> {
  return {
    phoneNumber: r.phoneNumber ?? "",
    email: r.email ?? "",
    taxId: r.address.taxId ?? "",
    name: r.name,
    line1: r.address.line1,
    line2: r.address.line2 ?? "",
    townOrCity: r.address.townOrCity,
    stateOrCounty: r.address.stateOrCounty ?? "",
    postalOrZipCode: r.address.postalOrZipCode,
  };
}

/** Edit what the printer refused, from the customer's reply. Only changed fields are sent. */
function RecipientCorrectionForm({
  recipient,
  busy,
  onCancel,
  onSubmit,
}: {
  recipient: OrderRecipientView;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (fix: RecipientFix) => void;
}) {
  const initial = useMemo(() => recipientValues(recipient), [recipient]);
  const [values, setValues] = useState(initial);
  const changed = Object.fromEntries(
    Object.entries(values).filter(([k, v]) => v !== initial[k as keyof RecipientFix]),
  ) as RecipientFix;
  const hasChanges = Object.keys(changed).length > 0;
  useUnsavedChanges(hasChanges);
  return (
    <div className="mt-3 rounded-2xl bg-ink-50 p-4 ring-1 ring-ink-100">
      <p className="text-sm font-semibold text-ink-800">Correct the address</p>
      <p className="mt-0.5 text-sm text-ink-500">
        Ships to {countryLabel(recipient.address.countryCode)} — the country can&apos;t change, it priced the order. Saving places
        the order again with the corrected details.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {RECIPIENT_FIELDS.map((f) => (
          <Field key={f.key} label={f.label}>
            <Input value={values[f.key]} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
          </Field>
        ))}
      </div>
      <div className="mt-4 flex gap-2">
        <Button size="sm" disabled={!hasChanges} loading={busy} onClick={() => onSubmit(changed)}>
          Save and place again
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
