"use client";

/**
 * One invoice or credit note: its PDF, its data, and what an admin can do with
 * it. Issued documents are never edited; corrections go through credit notes.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Download, FilePen, Loader2, Lock, ReceiptText, RefreshCw } from "lucide-react";
import { formatMinor } from "../../../../core/invoices/document";
import {
  correctInvoice,
  fetchInvoice,
  fetchInvoicePdf,
  issueCreditNote,
  rerenderInvoice,
  saveBlob,
  type AdminInvoice,
} from "../../../../platform/invoices";
import { Button } from "../../../components/Button";
import { Drawer } from "../../../components/Drawer";
import { Field, Input, Textarea } from "../../../components/Input";
import { useReadOnly } from "../../../components/ReadOnlyContext";
import { deliveredLabel, toMinor } from "./InvoiceRegisterView";

type Doc = AdminInvoice;

export function InvoiceDetailDrawer({
  number,
  onClose,
  onChanged,
}: {
  number: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const readOnly = useReadOnly();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [mode, setMode] = useState<"view" | "credit" | "correct">("view");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!number) return;
    let cancelled = false;
    let url: string | null = null;
    setDoc(null);
    setPdfUrl(null);
    setMode("view");
    void fetchInvoice(number)
      .then((d) => !cancelled && setDoc(d))
      .catch((err) => toast.error(err instanceof Error ? err.message : "Couldn't load the invoice."));
    void fetchInvoicePdf(number)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setPdfUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [number, version]);

  const fmt = (m: number) => (doc ? formatMinor(m, doc.currency, "en") : "");
  const remaining = doc ? doc.totals.grossMinor - doc.creditedMinor : 0;
  const canCredit = Boolean(doc && doc.type === "invoice" && remaining > 0 && !readOnly);
  const canCorrect = Boolean(doc && doc.type === "invoice" && doc.creditedMinor === 0 && !doc.correctedBy && !readOnly);

  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't work.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Drawer open={Boolean(number)} onClose={onClose} side="right" title={number ?? ""} widthClass="max-w-[56rem]">
      {!doc ? (
        <div className="flex items-center gap-2 p-6 text-sm text-ink-500">
          <Loader2 className="size-4 animate-spin" /> Loading…
        </div>
      ) : (
        <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0">
            {pdfUrl ? (
              <iframe title={doc.number} src={`${pdfUrl}#toolbar=0&view=FitH`} className="h-[80vh] w-full rounded-xl ring-1 ring-ink-100" />
            ) : (
              <div className="flex h-[60vh] items-center justify-center rounded-xl bg-ink-50 text-sm text-ink-400">
                <Loader2 className="mr-2 size-4 animate-spin" /> Rendering…
              </div>
            )}
          </div>

          <div className="space-y-4 text-sm">
            <div className="space-y-1">
              <p className="text-xs uppercase tracking-wide text-ink-400">{doc.type === "invoice" ? "Invoice" : "Credit note"}</p>
              <p className="text-2xl font-semibold text-ink-900">{fmt(doc.totals.grossMinor)}</p>
              <p className="text-xs text-ink-500">
                Net {fmt(doc.totals.netMinor)} · VAT {fmt(doc.totals.taxMinor)} · {doc.language.toUpperCase()}
              </p>
            </div>
            <dl className="space-y-1.5 text-xs">
              <Row label="Issued">{doc.issueDate}</Row>
              <Row label="Customer">{doc.buyer.company || doc.buyer.name || "—"}</Row>
              <Row label="Email">{doc.buyer.email || "—"}</Row>
              {doc.buyer.vatId && <Row label="VAT ID">{doc.buyer.vatId}</Row>}
              <Row label="Payment">
                <span className="font-mono">{doc.refs.paymentId}</span>
              </Row>
              <Row label="Purchase">{doc.refs.kind}</Row>
              {doc.refs.orderId && <Row label="Order">{doc.refs.orderId}</Row>}
              {doc.refs.correctsNumber && <Row label="Corrects">{doc.refs.correctsNumber}</Row>}
              {doc.refs.reason && <Row label="Reason">{doc.refs.reason}</Row>}
              {doc.type === "invoice" && <Row label="Credited">{fmt(doc.creditedMinor)}</Row>}
              {doc.creditNotes.length > 0 && <Row label="Credit notes">{doc.creditNotes.join(", ")}</Row>}
              {doc.correctedBy && <Row label="Replaced by">{doc.correctedBy}</Row>}
              <Row label="Issued by">{doc.issuedBy || "—"}</Row>
              <Row label="Delivered">
                {doc.deliveredAt ? new Date(doc.deliveredAt).toLocaleString("en-GB") : "Not yet"}
              </Row>
            </dl>

            {doc.deliveredAt && (
              <p className="flex gap-2 rounded-lg bg-ink-50 p-2.5 text-[11px] leading-relaxed text-ink-600">
                <Lock className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  {deliveredLabel(doc.deliveredAt, doc.deliveredVia)} The PDF is kept exactly as it was sent, so design
                  changes no longer apply to it.
                </span>
              </p>
            )}

            <div className="flex flex-col gap-2">
              <Button
                size="sm"
                leftIcon={<Download className="size-4" />}
                onClick={() =>
                  void act("download", async () => {
                    saveBlob(await fetchInvoicePdf(doc.number, { download: true }), `${doc.number}.pdf`);
                    if (!doc.deliveredAt) {
                      onChanged();
                      setVersion((v) => v + 1);
                    }
                  })
                }
                loading={busy === "download"}
              >
                Download PDF
              </Button>
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<RefreshCw className="size-4" />}
                disabled={readOnly || Boolean(doc.deliveredAt)}
                title={doc.deliveredAt ? "Locked: this PDF has been delivered." : undefined}
                loading={busy === "rerender"}
                onClick={() =>
                  void act("rerender", async () => {
                    await rerenderInvoice(doc.number);
                    toast.success("PDF re-rendered with the current design.");
                    setVersion((v) => v + 1);
                  })
                }
              >
                Re-render PDF (current design)
              </Button>
              {canCredit && (
                <Button size="sm" variant="secondary" leftIcon={<ReceiptText className="size-4" />} onClick={() => setMode("credit")}>
                  Issue credit note
                </Button>
              )}
              {canCorrect && (
                <Button size="sm" variant="secondary" leftIcon={<FilePen className="size-4" />} onClick={() => setMode("correct")}>
                  Correct customer details
                </Button>
              )}
            </div>

            {mode === "credit" && (
              <CreditForm
                doc={doc}
                remaining={remaining}
                busy={busy === "credit"}
                onCancel={() => setMode("view")}
                onSubmit={(amountMinor, reason) =>
                  void act("credit", async () => {
                    const cn = await issueCreditNote(doc.number, { amountMinor, reason });
                    toast.success(`Credit note ${cn.number} issued.`);
                    onChanged();
                    setVersion((v) => v + 1);
                  })
                }
              />
            )}
            {mode === "correct" && (
              <CorrectForm
                doc={doc}
                busy={busy === "correct"}
                onCancel={() => setMode("view")}
                onSubmit={(buyer, reason) =>
                  void act("correct", async () => {
                    const out = await correctInvoice(doc.number, { buyer, reason });
                    toast.success(`Credited with ${out.creditNote.number} and re-issued as ${out.invoice.number}.`);
                    onChanged();
                    setVersion((v) => v + 1);
                  })
                }
              />
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-ink-400">{label}</dt>
      <dd className="min-w-0 truncate text-right text-ink-700">{children}</dd>
    </div>
  );
}

function CreditForm({
  doc,
  remaining,
  busy,
  onCancel,
  onSubmit,
}: {
  doc: Doc;
  remaining: number;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (amountMinor: number | undefined, reason: string) => void;
}) {
  const [full, setFull] = useState(true);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const minor = full ? remaining : toMinor(amount, doc.currency);
  const valid = minor > 0 && minor <= remaining && reason.trim().length > 0;
  return (
    <div className="space-y-3 rounded-xl border border-ink-100 bg-ink-50/50 p-3">
      <p className="text-xs font-semibold text-ink-700">Credit note</p>
      <label className="flex items-center gap-2 text-xs text-ink-700">
        <input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} />
        Everything left ({formatMinor(remaining, doc.currency, "en")})
      </label>
      {!full && (
        <Field label={`Amount incl. VAT (${doc.currency})`}>
          <Input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="12.50" />
        </Field>
      )}
      <Field label="Reason (printed on the credit note)">
        <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <p className="text-[11px] text-ink-500">This doesn&apos;t move money: refund in Payments (that also credits automatically, if switched on).</p>
      <div className="flex gap-2">
        <Button size="sm" disabled={!valid} loading={busy} onClick={() => onSubmit(full ? undefined : minor, reason.trim())}>
          Issue credit note
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function CorrectForm({
  doc,
  busy,
  onCancel,
  onSubmit,
}: {
  doc: Doc;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (buyer: Partial<Doc["buyer"]>, reason: string) => void;
}) {
  const [name, setName] = useState(doc.buyer.name);
  const [company, setCompany] = useState(doc.buyer.company);
  const [vatId, setVatId] = useState(doc.buyer.vatId);
  const [email, setEmail] = useState(doc.buyer.email);
  const [address, setAddress] = useState(doc.buyer.addressLines.join("\n"));
  const [reason, setReason] = useState("");
  return (
    <div className="space-y-3 rounded-xl border border-ink-100 bg-ink-50/50 p-3">
      <p className="text-xs font-semibold text-ink-700">Correct customer details</p>
      <p className="text-[11px] leading-relaxed text-ink-500">
        The invoice is credited in full and re-issued with these details under a new number. Amounts stay the same.
      </p>
      <Field label="Name">
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Company">
        <Input value={company} onChange={(e) => setCompany(e.target.value)} />
      </Field>
      <Field label="VAT ID">
        <Input value={vatId} onChange={(e) => setVatId(e.target.value)} />
      </Field>
      <Field label="Email">
        <Input value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Address (one line each)">
        <Textarea rows={4} value={address} onChange={(e) => setAddress(e.target.value)} />
      </Field>
      <Field label="Reason (printed on the credit note)">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Company details added at the customer's request" />
      </Field>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={!reason.trim()}
          loading={busy}
          onClick={() =>
            onSubmit(
              { name, company, vatId, email, addressLines: address.split("\n").map((l) => l.trim()).filter(Boolean) },
              reason.trim(),
            )
          }
        >
          Credit and re-issue
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
