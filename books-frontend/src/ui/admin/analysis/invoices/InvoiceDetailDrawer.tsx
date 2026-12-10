"use client";

/**
 * One invoice or credit note: its PDF, its data, and what an admin can do with
 * it. Issued documents are never edited; corrections go through credit notes.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Download, Loader2, Lock } from "lucide-react";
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
import { Badge } from "../../../components/Badge";
import { Field, Input, Textarea } from "../../../components/Input";
import { useReadOnly } from "../../../components/ReadOnlyContext";
import { CopyValue, DetailSheet, PropertyList, SheetCallout, SheetMenu, SheetSection, type SheetMenuItem } from "../../DetailSheet";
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

  const isInvoice = doc?.type === "invoice";
  const menu: SheetMenuItem[] = doc
    ? [
        {
          label: "Re-render PDF with current design",
          disabled: readOnly || Boolean(doc.deliveredAt),
          onSelect: () =>
            void act("rerender", async () => {
              await rerenderInvoice(doc.number);
              toast.success("PDF re-rendered with the current design.");
              setVersion((v) => v + 1);
            }),
        },
        ...(canCredit ? [{ label: "Issue credit note…", onSelect: () => setMode("credit" as const) }] : []),
        ...(canCorrect ? [{ label: "Correct customer details…", onSelect: () => setMode("correct" as const) }] : []),
      ]
    : [];

  return (
    <DetailSheet
      open={Boolean(number)}
      onClose={onClose}
      size="3xl"
      padded={false}
      loading={!doc}
      eyebrow={doc ? `${isInvoice ? "Invoice" : "Credit note"} · issued ${doc.issueDate}` : "Invoice"}
      title={number ?? undefined}
      subtitle={doc ? [doc.buyer.company || doc.buyer.name, doc.buyer.email].filter(Boolean).join(" · ") || "No customer details" : undefined}
      badges={
        doc && (
          <>
            {doc.deliveredAt ? (
              <Badge tone="success">
                <Lock aria-hidden className="size-3" /> Delivered
              </Badge>
            ) : (
              <Badge>Not delivered yet</Badge>
            )}
            {isInvoice && doc.creditedMinor > 0 && (
              <Badge tone="accent">{doc.creditedMinor >= doc.totals.grossMinor ? "Fully credited" : "Partly credited"}</Badge>
            )}
            {doc.correctedBy && <Badge tone="accent">Replaced by {doc.correctedBy}</Badge>}
          </>
        )
      }
      footer={
        doc && (
          <>
            <SheetMenu items={menu} busy={busy === "rerender"} />
            <span className="flex-1" />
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
          </>
        )
      }
    >
      {doc && (
        <div className="grid min-h-full lg:h-full lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 bg-ink-50 p-4 sm:p-6">
            {pdfUrl ? (
              <iframe
                title={doc.number}
                src={`${pdfUrl}#toolbar=0&view=FitH`}
                className="h-[70vh] w-full rounded-xl bg-white shadow-soft ring-1 ring-ink-100 lg:h-full"
              />
            ) : (
              <div className="flex h-[60vh] items-center justify-center rounded-xl bg-white text-sm text-ink-500 ring-1 ring-ink-100 lg:h-full">
                <Loader2 aria-hidden className="mr-2 size-4 animate-spin" /> Rendering the PDF…
              </div>
            )}
          </div>

          <div className="space-y-8 border-t border-ink-100 px-5 py-6 sm:px-6 lg:overflow-y-auto lg:border-l lg:border-t-0">
            <div>
              <p className="text-xs text-ink-500">Total incl. VAT</p>
              <p className="text-2xl font-semibold tabular-nums text-ink-900">{fmt(doc.totals.grossMinor)}</p>
              <p className="mt-0.5 text-sm text-ink-500">
                Net {fmt(doc.totals.netMinor)} · VAT {fmt(doc.totals.taxMinor)}
              </p>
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

            {doc.deliveredAt && (
              <SheetCallout tone="neutral" icon={<Lock />} title="Locked">
                {deliveredLabel(doc.deliveredAt, doc.deliveredVia)} The PDF is kept exactly as it was sent, so design changes
                no longer apply to it.
              </SheetCallout>
            )}

            <SheetSection title="Customer">
              <PropertyList
                compact
                items={[
                  { label: "Name", value: doc.buyer.name || "—" },
                  { label: "Company", value: doc.buyer.company, hidden: !doc.buyer.company },
                  { label: "Email", value: doc.buyer.email || "—" },
                  { label: "VAT ID", value: doc.buyer.vatId, hidden: !doc.buyer.vatId },
                  {
                    label: "Address",
                    value: <span className="whitespace-pre-line">{doc.buyer.addressLines.join("\n")}</span>,
                    hidden: doc.buyer.addressLines.length === 0,
                  },
                ]}
              />
            </SheetSection>

            <SheetSection title="Document">
              <PropertyList
                compact
                items={[
                  { label: "Purchase", value: doc.refs.kind },
                  { label: "Payment", value: <CopyValue text={doc.refs.paymentId} /> },
                  { label: "Order", value: doc.refs.orderId ? <CopyValue text={doc.refs.orderId} /> : null, hidden: !doc.refs.orderId },
                  { label: "Corrects", value: doc.refs.correctsNumber, hidden: !doc.refs.correctsNumber },
                  { label: "Reason", value: doc.refs.reason, hidden: !doc.refs.reason },
                  { label: "Credited", value: fmt(doc.creditedMinor), hidden: !isInvoice },
                  { label: "Credit notes", value: doc.creditNotes.join(", "), hidden: doc.creditNotes.length === 0 },
                  { label: "Language", value: doc.language.toUpperCase() },
                  { label: "Issued by", value: doc.issuedBy || "—" },
                  {
                    label: "Delivered",
                    value: doc.deliveredAt ? new Date(doc.deliveredAt).toLocaleString("en-GB") : "Not yet",
                  },
                ]}
              />
            </SheetSection>
          </div>
        </div>
      )}
    </DetailSheet>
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
    <div className="space-y-3 rounded-2xl bg-ink-50 p-4 ring-1 ring-inset ring-ink-100">
      <p className="text-sm font-semibold text-ink-900">Issue a credit note</p>
      <label className="flex items-center gap-2 text-sm text-ink-700">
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
      <p className="text-xs text-ink-500">This doesn&apos;t move money: refund in Payments (that also credits automatically, if switched on).</p>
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
    <div className="space-y-3 rounded-2xl bg-ink-50 p-4 ring-1 ring-inset ring-ink-100">
      <p className="text-sm font-semibold text-ink-900">Correct customer details</p>
      <p className="text-xs leading-relaxed text-ink-500">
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
