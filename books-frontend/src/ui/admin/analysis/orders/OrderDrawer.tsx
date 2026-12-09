"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, RotateCcw } from "lucide-react";
import { countryFlag, countryLabel } from "../../../../core/analytics/markets";
import {
  ATTENTION_REASON_ACTION,
  ATTENTION_REASON_LABEL,
  PRINT_ORDER_STATE_LABEL,
  PRINT_PREP_STATUS_LABEL,
  RESOLUTION_LABEL,
  providerJobIsLive,
  type AttentionReason,
  type PrintOrderRecord,
} from "../../../../core/orders/lifecycle";
import {
  useAdminOrders,
  type OrderAction,
  type OrderDetail,
  type OrderRecipientView,
} from "../../../../state/adminOrdersStore";
import { Badge } from "../../../components/Badge";
import { Button } from "../../../components/Button";
import { ConfirmModal } from "../../../components/ConfirmModal";
import { Field, Input } from "../../../components/Input";
import { useUnsavedChanges } from "../../unsavedChanges";
import {
  CopyValue,
  DetailSheet,
  KeyFigures,
  PropertyList,
  SheetCallout,
  SheetMenu,
  SheetSection,
  SheetTimeline,
  type SheetMenuItem,
} from "../../DetailSheet";
import { fmtDateTime, fmtDuration, fmtMoney, fmtRelative } from "../format";
import { fmtAge } from "../kit";
import { RehearsalTag, ResolveDialog, StateBadge, TIER_LABEL, fmtSmallUsd, isRehearsal, tierLine } from "./shared";

type Confirm = "cancel" | "replace" | "cancel-and-refund" | null;

/** The print order panel: who and what up top, the problem and its fix first, the main action in the footer. */
export function OrderDrawer() {
  const selectedKey = useAdminOrders((s) => s.selectedKey);
  const detail = useAdminOrders((s) => s.detail);
  const detailLoading = useAdminOrders((s) => s.detailLoading);
  const actionError = useAdminOrders((s) => s.actionError);
  const orders = useAdminOrders((s) => s.orders);
  const open = useAdminOrders((s) => s.open);

  const current = detail && detail.record.key === selectedKey ? detail : null;
  // While the detail loads, the header already shows what the list knows.
  const listed = orders.find((o) => o.key === selectedKey) ?? null;
  const head: PrintOrderRecord | null = current?.record ?? listed;

  const index = selectedKey ? orders.findIndex((o) => o.key === selectedKey) : -1;
  const nav =
    index >= 0
      ? {
          onPrev: index > 0 ? () => void open(orders[index - 1].key) : null,
          onNext: index < orders.length - 1 ? () => void open(orders[index + 1].key) : null,
          position: `${index + 1} of ${orders.length}`,
        }
      : undefined;

  return (
    <OrderSheet
      open={Boolean(selectedKey)}
      onClose={() => void open(null)}
      head={head}
      detail={current}
      loading={!current && detailLoading}
      loadError={!current && !detailLoading ? actionError : null}
      nav={nav}
    />
  );
}

/** Every action this order allows right now, and which one fixes its problem. */
function useOrderActions(detail: OrderDetail | null) {
  const r = detail?.record;
  const payment = detail?.payment;
  // A test order's job was never sent, so there is nothing at the printer to sync, stop or replace.
  const atPrinter = Boolean(r?.currentJobId) && !r?.testOrder;
  const live = atPrinter && providerJobIsLive(r?.luluStatus ?? null);
  const notRefunded = payment?.status !== "refunded";
  const unplaced = !r?.currentJobId && payment?.status === "paid";
  const run = detail?.printPrep?.run ?? null;
  const can = {
    retry: Boolean(r) && !r!.currentJobId && notRefunded && ["paid", "retrying", "failed", "placing"].includes(r!.state),
    replace: atPrinter && !live && notRefunded,
    sync: atPrinter,
    cancel: live,
    refund:
      Boolean(r) &&
      !r!.testOrder &&
      (payment?.status === "paid" || payment?.status === "partially_refunded") &&
      r!.state !== "shipped",
    correct: Boolean(r) && !r!.testOrder && !live && notRefunded && Boolean(payment?.recipient) && r!.state !== "shipped",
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
  const fix = r?.attention && can[FIX[r.attention.reason]] ? FIX[r.attention.reason] : null;
  return { can, fix, live };
}

type ActionKey = keyof ReturnType<typeof useOrderActions>["can"];

const ACTION_LABEL: Record<ActionKey, string> = {
  retry: "Retry placement",
  replace: "Place a new job",
  sync: "Sync with printer",
  cancel: "Cancel at printer",
  refund: "Cancel & refund",
  correct: "Correct address",
  standardFiles: "Place with standard files",
  rerunPrep: "Prepare files again",
};

const BUSY_FOR: Record<ActionKey, string> = {
  retry: "retry",
  replace: "replace",
  sync: "sync",
  cancel: "cancel",
  refund: "cancel-and-refund",
  correct: "recipient",
  standardFiles: "use-standard-files",
  rerunPrep: "rerun-print-prep",
};

const DANGEROUS = new Set<ActionKey>(["cancel", "refund"]);
/** Order of the menu: the everyday ones first, the ones that stop things last. */
const MENU_ORDER: ActionKey[] = ["sync", "retry", "replace", "standardFiles", "rerunPrep", "correct", "cancel", "refund"];

const EMAILS = [
  { kind: "confirmation", label: "Order confirmation" },
  { kind: "shipped", label: "Shipped" },
  { kind: "failed", label: "Problem with order" },
] as const;

function OrderSheet({
  open,
  onClose,
  head,
  detail,
  loading,
  loadError,
  nav,
}: {
  open: boolean;
  onClose: () => void;
  head: PrintOrderRecord | null;
  detail: OrderDetail | null;
  loading: boolean;
  loadError: string | null;
  nav?: { onPrev: (() => void) | null; onNext: (() => void) | null; position: string };
}) {
  const act = useAdminOrders((s) => s.act);
  const busy = useAdminOrders((s) => s.busyAction);
  const actionError = useAdminOrders((s) => s.actionError);
  const notice = useAdminOrders((s) => s.notice);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [refundReason, setRefundReason] = useState("");
  const [editingRecipient, setEditingRecipient] = useState(false);
  const [resolving, setResolving] = useState(false);
  const { can, fix, live } = useOrderActions(detail);

  // Stepping to another order drops what was half-done on the last one.
  const shownKey = head?.key ?? null;
  useEffect(() => {
    setConfirm(null);
    setEditingRecipient(false);
    setResolving(false);
    setRefundReason("");
  }, [shownKey]);

  const r = detail?.record ?? null;
  const payment = detail?.payment ?? null;
  const run = (a: OrderAction, body?: Record<string, unknown>) => {
    if (r) void act(r.key, a, body);
  };

  /** Start an action: some ask first, the address opens its form, the rest just run. */
  const start = (k: ActionKey) => {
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

  // The footer's visible button: the fix when there's a problem, else the safe everyday one.
  const main: ActionKey | null = fix ?? (can.sync ? "sync" : null);
  const menu: SheetMenuItem[] = detail
    ? [
        ...MENU_ORDER.filter((k) => can[k] && k !== main).map((k) => ({
          label: ACTION_LABEL[k],
          onSelect: () => start(k),
          danger: DANGEROUS.has(k),
          disabled: k === "correct" && editingRecipient,
          group: DANGEROUS.has(k) ? "Stop the order" : "Order",
        })),
        ...EMAILS.map((e) => ({
          label: e.label,
          onSelect: () => run("resend-email", { kind: e.kind }),
          group: "Send the customer again",
        })),
      ]
        // Groups stay together whatever order the filter left them in.
        .sort((a, b) => GROUP_RANK[a.group ?? ""] - GROUP_RANK[b.group ?? ""])
    : [];

  const head2 = r ?? head;
  const resolvable = r && !r.resolution;

  return (
    <DetailSheet
      open={open}
      onClose={onClose}
      size="xl"
      eyebrow={head2 ? `Print order · ${head2.paymentId ?? head2.key}` : "Print order"}
      title={head2 ? (head2.recipientName ?? "Unknown recipient") : undefined}
      subtitle={head2 ? (head2.recipientEmail ?? head2.uid ?? "No email") : undefined}
      badges={
        head2 && (
          <>
            <StateBadge state={head2.state} />
            <RehearsalTag order={head2} />
            {head2.attention && <Badge tone="danger">Needs you</Badge>}
            {head2.resolution && <Badge tone="success">Resolved by hand</Badge>}
            {head2.luluStatus && <Badge>Printer: {head2.luluStatus.toLowerCase().replace(/_/g, " ")}</Badge>}
          </>
        )
      }
      shareUrl={head2 ? `/admin/orders/print-orders?order=${encodeURIComponent(head2.key)}` : undefined}
      nav={nav}
      loading={loading}
      footer={
        detail && (
          <>
            <SheetMenu items={menu} busy={busy === "resend-email"} />
            <span className="flex-1" />
            {resolvable && !r!.attention && (
              <Button size="sm" variant="ghost" onClick={() => setResolving(true)}>
                Mark resolved…
              </Button>
            )}
            {main && (
              <Button
                size="sm"
                variant={DANGEROUS.has(main) ? "danger" : fix ? "primary" : "secondary"}
                loading={busy === BUSY_FOR[main]}
                onClick={() => start(main)}
              >
                {ACTION_LABEL[main]}
              </Button>
            )}
          </>
        )
      }
    >
      {loadError && (
        <SheetCallout tone="danger" icon={<AlertTriangle />} title="Couldn't load this order">
          {loadError}
        </SheetCallout>
      )}

      {detail && r && (
        <>
          {(r.attention || r.resolution || actionError || notice) && (
            <div className="space-y-3">
              {r.attention && (
                <SheetCallout
                  tone="danger"
                  icon={<AlertTriangle />}
                  title={
                    <>
                      {ATTENTION_REASON_LABEL[r.attention.reason]}
                      <span className="font-normal text-danger-700"> · for {fmtAge(Date.now() - r.attention.since)}</span>
                    </>
                  }
                  actions={
                    // The fix itself is the footer's main button; here only the way out when it's already sorted.
                    <Button size="sm" variant="secondary" leftIcon={<CheckCircle2 className="size-4" />} onClick={() => setResolving(true)}>
                      Already sorted? Mark resolved…
                    </Button>
                  }
                >
                  <p>{r.attention.detail}</p>
                  <p>
                    <span className="font-semibold">What to do:</span> {ATTENTION_REASON_ACTION[r.attention.reason]}
                    {fix ? ` Use “${ACTION_LABEL[fix]}” below.` : ""}
                  </p>
                </SheetCallout>
              )}

              {r.resolution && (
                <SheetCallout
                  tone="success"
                  icon={<CheckCircle2 />}
                  title={`Resolved — ${RESOLUTION_LABEL[r.resolution.kind]}`}
                  actions={
                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={<RotateCcw className="size-4" />}
                      loading={busy === "reopen"}
                      onClick={() => run("reopen")}
                    >
                      Reopen
                    </Button>
                  }
                >
                  <p>
                    {r.resolution.by}, {fmtRelative(r.resolution.at)}
                    {r.resolution.reason ? ` · was “${ATTENTION_REASON_LABEL[r.resolution.reason].toLowerCase()}”` : ""}
                  </p>
                  {r.resolution.note && <p>“{r.resolution.note}”</p>}
                </SheetCallout>
              )}

              {actionError && (
                <SheetCallout tone="danger" icon={<AlertTriangle />} title="That didn't work">
                  {actionError}
                </SheetCallout>
              )}
              {notice && <SheetCallout tone="success" icon={<CheckCircle2 />} title={notice} />}
            </div>
          )}

          <KeyFigures
            items={[
              {
                label: "Paid",
                value: r.amountPaid != null ? fmtMoney(r.amountPaid, r.currency) : "—",
                hint: r.paidAt ? fmtRelative(r.paidAt) : undefined,
              },
              {
                label: "Book",
                value: r.copies ? `${r.copies} ${r.copies === 1 ? "copy" : "copies"}` : "—",
                hint: r.pages ? `${r.pages} pages` : undefined,
              },
              {
                label: "Ships to",
                value: r.destinationCountry ? `${countryFlag(r.destinationCountry)} ${countryLabel(r.destinationCountry)}` : "—",
                hint: r.shippingMethod ?? undefined,
              },
            ]}
          />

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

          <TestPackagePanel detail={detail} />

          {r.shipments.length > 0 && (
            <SheetSection title="Tracking">
              <PropertyList
                items={r.shipments.map((s, i) => ({
                  label: s.carrier ?? `Parcel ${i + 1}`,
                  value: s.trackingUrl ? (
                    <a href={s.trackingUrl} target="_blank" rel="noreferrer" className="font-medium text-brand-600 hover:underline">
                      {s.trackingNumber ?? "Track parcel"}
                    </a>
                  ) : (
                    (s.trackingNumber ?? "No number yet")
                  ),
                }))}
              />
            </SheetSection>
          )}

          <SheetSection title="Payment">
            <PropertyList
              items={[
                {
                  label: "Status",
                  value: payment ? `${capitalize(payment.status.replace(/_/g, " "))} · ${fmtMoney(payment.amount, payment.currency)}` : "—",
                },
                {
                  label: "Refunded",
                  value: payment ? fmtMoney(payment.refundedAmount, payment.currency) : "—",
                  hidden: !payment || payment.refundedAmount <= 0,
                },
                {
                  label: "Printer cost",
                  value: r.actualCost
                    ? fmtMoney(r.actualCost.amount, r.actualCost.currency)
                    : r.estimatedCost
                      ? `~${fmtMoney(r.estimatedCost.amount, r.estimatedCost.currency)} (estimate)`
                      : "—",
                },
                { label: "Order id", value: <CopyValue text={r.paymentId ?? r.key} /> },
              ]}
            />
          </SheetSection>

          <SheetSection title="Printer">
            <PropertyList
              items={[
                { label: "Print job", value: r.jobIds.length ? <CopyValue text={r.jobIds.join(", ")} /> : "Not sent yet" },
                { label: "Placement attempts", value: String(r.attempts) },
                {
                  label: "Last word",
                  value: fmtRelative(Math.max(r.lastWebhookAt ?? 0, r.lastSyncAt ?? 0) || null),
                },
                { label: "Address corrected", value: "Yes — check the job", hidden: !r.addressCorrected },
                {
                  label: "Last error",
                  value: <span className="font-mono text-xs text-ink-700">{r.lastError}</span>,
                  hidden: !r.lastError,
                },
              ]}
            />
          </SheetSection>

          <PrintFilesSection detail={detail} />

          <SheetSection title="Activity">
            <SheetTimeline
              items={[...detail.events].reverse().map((e) => ({
                id: e.id,
                title: e.message ?? e.type,
                tone: e.toState === "shipped" ? "success" : e.toState && ["failed", "rejected"].includes(e.toState) ? "danger" : "neutral",
                meta: (
                  <>
                    {fmtDateTime(e.at)} · {e.source}
                    {e.toState && e.fromState !== e.toState
                      ? ` · ${e.fromState ? `${PRINT_ORDER_STATE_LABEL[e.fromState]} → ` : ""}${PRINT_ORDER_STATE_LABEL[e.toState]}`
                      : ""}
                  </>
                ),
              }))}
            />
          </SheetSection>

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
            The printer stops this job if production hasn&apos;t started. It can&apos;t be undone — to print the book again
            you&apos;ll place a new job. The customer is not refunded.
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
            The current job is dead ({r.luluStatus ?? "no status"}), so a fresh one is sent with the same files and address.
            The customer is not charged again.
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
        </>
      )}
    </DetailSheet>
  );
}

const GROUP_RANK: Record<string, number> = { Order: 0, "Send the customer again": 1, "Stop the order": 2 };

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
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
      <h3 className="mb-1 text-sm font-semibold text-accent-900">Test order · print package</h3>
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
    <SheetSection title="Print files">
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
    </SheetSection>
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
    <div className="rounded-2xl bg-ink-50 p-4 ring-1 ring-ink-100">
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
