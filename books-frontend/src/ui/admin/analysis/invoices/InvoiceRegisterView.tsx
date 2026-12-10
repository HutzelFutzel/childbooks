"use client";

/**
 * Invoices → Register: every invoice and credit note, with totals, batch
 * download and a detail panel for crediting, correcting and re-rendering.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Download, FileArchive, FileText, Loader2, Lock, RefreshCw, Search } from "lucide-react";
import { formatMinor, currencyDigits } from "../../../../core/invoices/document";
import { exportInvoices, fetchInvoicePdf, listInvoices, saveBlob, type InvoiceSummary } from "../../../../platform/invoices";
import { Badge } from "../../../components/Badge";
import { Button } from "../../../components/Button";
import { Field, Input } from "../../../components/Input";
import { Select } from "../../../components/Select";
import { cn } from "../../../lib/cn";
import { InvoiceDetailDrawer } from "./InvoiceDetailDrawer";

const fmt = (minor: number, currency: string) => formatMinor(minor, currency, "en");

export function startOfMonth(offsetMonths = 0): string {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offsetMonths, 1)).toISOString().slice(0, 10);
}
export function endOfMonth(offsetMonths = 0): string {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offsetMonths + 1, 0)).toISOString().slice(0, 10);
}

export const PERIODS: { id: string; label: string; range: () => [string, string] }[] = [
  { id: "month", label: "This month", range: () => [startOfMonth(0), endOfMonth(0)] },
  { id: "lastMonth", label: "Last month", range: () => [startOfMonth(-1), endOfMonth(-1)] },
  {
    id: "quarter",
    label: "This quarter",
    range: () => {
      const m = new Date().getUTCMonth();
      const back = m % 3;
      return [startOfMonth(-back), endOfMonth(2 - back)];
    },
  },
  {
    id: "year",
    label: "This year",
    range: () => [`${new Date().getUTCFullYear()}-01-01`, `${new Date().getUTCFullYear()}-12-31`],
  },
  {
    id: "lastYear",
    label: "Last year",
    range: () => [`${new Date().getUTCFullYear() - 1}-01-01`, `${new Date().getUTCFullYear() - 1}-12-31`],
  },
];

export function InvoiceRegisterView() {
  const [[from, to], setRange] = useState<[string, string]>(PERIODS[0].range());
  const [type, setType] = useState("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<InvoiceSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await listInvoices({ from, to, type: type || undefined }));
      setSelected(new Set());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't load the invoices.");
    } finally {
      setLoading(false);
    }
  }, [from, to, type]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      [r.number, r.buyerName, r.buyerEmail, r.paymentId, r.orderId ?? "", r.buyerVatId].some((v) => v.toLowerCase().includes(q)),
    );
  }, [rows, query]);

  // Totals per currency: invoices minus credit notes (credit notes are negative).
  const totals = useMemo(() => {
    const map = new Map<string, { net: number; tax: number; gross: number; invoices: number; credits: number }>();
    for (const r of visible) {
      if (r.test) continue;
      const t = map.get(r.currency) ?? { net: 0, tax: 0, gross: 0, invoices: 0, credits: 0 };
      t.net += r.netMinor;
      t.tax += r.taxMinor;
      t.gross += r.grossMinor;
      if (r.type === "invoice") t.invoices += 1;
      else t.credits += 1;
      map.set(r.currency, t);
    }
    return [...map.entries()];
  }, [visible]);

  const allSelected = visible.length > 0 && visible.every((r) => selected.has(r.number));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(visible.map((r) => r.number)));
  const toggle = (n: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });

  const runExport = async (mode: "selection" | "period" | "csv") => {
    setExporting(mode);
    try {
      if (mode === "selection") await exportInvoices({ numbers: [...selected] });
      else await exportInvoices({ from, to, type: type || undefined, pdfs: mode !== "csv" });
      toast.success("Export downloaded.");
      if (mode !== "csv") void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export failed.");
    } finally {
      setExporting(null);
    }
  };

  const downloadOne = async (r: InvoiceSummary) => {
    try {
      saveBlob(await fetchInvoicePdf(r.number, { download: true }), `${r.number}.pdf`);
      if (!r.deliveredAt) void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Download failed.");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-ink-100 bg-white p-4">
        <Field label="Period">
          <Select
            value={PERIODS.find((p) => p.range()[0] === from && p.range()[1] === to)?.id ?? ""}
            options={[{ value: "", label: "Custom", disabled: true }, ...PERIODS.map((p) => ({ value: p.id, label: p.label }))]}
            onChange={(e) => {
              const p = PERIODS.find((x) => x.id === e.target.value);
              if (p) setRange(p.range());
            }}
          />
        </Field>
        <Field label="From">
          <Input type="date" value={from} onChange={(e) => setRange([e.target.value, to])} />
        </Field>
        <Field label="To">
          <Input type="date" value={to} onChange={(e) => setRange([from, e.target.value])} />
        </Field>
        <Field label="Type">
          <Select
            value={type}
            options={[
              { value: "", label: "All documents" },
              { value: "invoice", label: "Invoices" },
              { value: "creditNote", label: "Credit notes" },
            ]}
            onChange={(e) => setType(e.target.value)}
          />
        </Field>
        <Field label="Search" className="min-w-56 flex-1">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-400" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Number, name, email, payment…" className="pl-9" />
          </div>
        </Field>
        <Button variant="ghost" size="sm" leftIcon={<RefreshCw className={cn("size-4", loading && "animate-spin")} />} onClick={() => void load()}>
          Refresh
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {totals.length === 0 ? (
          <div className="rounded-2xl border border-ink-100 bg-white p-4 text-sm text-ink-500">No documents in this period.</div>
        ) : (
          totals.map(([currency, t]) => (
            <div key={currency} className="rounded-2xl border border-ink-100 bg-white p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-400">{currency}</p>
              <p className="mt-1 text-xl font-semibold text-ink-900">{fmt(t.gross, currency)}</p>
              <p className="mt-1 text-xs text-ink-500">
                Net {fmt(t.net, currency)} · VAT {fmt(t.tax, currency)}
              </p>
              <p className="text-xs text-ink-500">
                {t.invoices} invoices · {t.credits} credit notes
              </p>
            </div>
          ))
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          leftIcon={<FileArchive className="size-4" />}
          loading={exporting === "period"}
          onClick={() => void runExport("period")}
        >
          Download period (ZIP)
        </Button>
        <Button
          size="sm"
          variant="secondary"
          leftIcon={<Download className="size-4" />}
          disabled={selected.size === 0}
          loading={exporting === "selection"}
          onClick={() => void runExport("selection")}
        >
          Download selected ({selected.size})
        </Button>
        <Button size="sm" variant="ghost" loading={exporting === "csv"} onClick={() => void runExport("csv")}>
          Journal + VAT summary only (CSV)
        </Button>
        <span className="text-xs text-ink-400">The ZIP holds the PDFs, journal.csv and vat-summary.csv for your bookkeeping.</span>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-ink-100 bg-white">
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr className="border-b border-ink-100 text-left text-xs font-medium uppercase tracking-wide text-ink-400">
              <th className="w-10 px-4 py-3">
                <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Select all" />
              </th>
              <th className="px-2 py-3">Number</th>
              <th className="px-2 py-3">Date</th>
              <th className="px-2 py-3">Customer</th>
              <th className="px-2 py-3">Purchase</th>
              <th className="px-2 py-3 text-right">Net</th>
              <th className="px-2 py-3 text-right">VAT</th>
              <th className="px-2 py-3 text-right">Total</th>
              <th className="px-2 py-3">Status</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-4 py-10 text-center text-ink-400">
                  <Loader2 className="mx-auto size-5 animate-spin" />
                </td>
              </tr>
            ) : visible.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-4 py-10 text-center text-sm text-ink-400">
                  No invoices yet in this period.
                </td>
              </tr>
            ) : (
              visible.map((r) => (
                <tr
                  key={r.number}
                  className={cn("cursor-pointer border-b border-ink-50 hover:bg-ink-50/60", selected.has(r.number) && "bg-brand-50/40")}
                  onClick={() => setOpen(r.number)}
                >
                  <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={selected.has(r.number)} onChange={() => toggle(r.number)} aria-label={`Select ${r.number}`} />
                  </td>
                  <td className="px-2 py-2.5 font-mono text-xs text-ink-800">{r.number}</td>
                  <td className="px-2 py-2.5 text-ink-600">{r.issueDate}</td>
                  <td className="px-2 py-2.5">
                    <p className="max-w-52 truncate font-medium text-ink-800">{r.buyerName || "—"}</p>
                    <p className="max-w-52 truncate text-xs text-ink-400">
                      {[r.buyerCountry, r.buyerVatId].filter(Boolean).join(" · ") || r.buyerEmail}
                    </p>
                  </td>
                  <td className="px-2 py-2.5 text-xs text-ink-500">{r.kind}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-ink-600">{fmt(r.netMinor, r.currency)}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-ink-600">{fmt(r.taxMinor, r.currency)}</td>
                  <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-ink-900">{fmt(r.grossMinor, r.currency)}</td>
                  <td className="px-2 py-2.5">
                    <span className="inline-flex items-center gap-1.5">
                      <StatusBadge r={r} />
                      {r.deliveredAt && (
                        <span title={deliveredLabel(r.deliveredAt, r.deliveredVia)} className="text-ink-400">
                          <Lock className="size-3.5" aria-label="PDF delivered and locked" />
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => void downloadOne(r)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-ink-600 hover:bg-ink-100"
                      title="Download PDF"
                    >
                      <FileText className="size-3.5" /> PDF
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <InvoiceDetailDrawer number={open} onClose={() => setOpen(null)} onChanged={() => void load()} />
    </div>
  );
}

export function StatusBadge({ r }: { r: InvoiceSummary }) {
  if (r.test) return <Badge>Test</Badge>;
  if (r.type === "creditNote") return <Badge tone="accent">Credit note</Badge>;
  if (r.correctedBy) return <Badge>Corrected</Badge>;
  if (r.creditedMinor >= r.grossMinor && r.grossMinor > 0) return <Badge tone="danger">Credited</Badge>;
  if (r.creditedMinor > 0) return <Badge tone="accent">Part credited</Badge>;
  return <Badge tone="success">Issued</Badge>;
}

const DELIVERY_LABEL: Record<string, string> = {
  customer: "downloaded by the customer",
  admin: "downloaded by an admin",
  export: "exported",
  email: "emailed to the customer",
};

/** "Delivered 4 Dec 2026, downloaded by the customer. PDF locked." */
export function deliveredLabel(at: number, via: string | null): string {
  const when = new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return `Delivered ${when}${via ? `, ${DELIVERY_LABEL[via] ?? via}` : ""}. PDF locked.`;
}

/** Major-unit string → minor units for the currency ("12.50" → 1250). */
export function toMinor(value: string, currency: string): number {
  const n = Number(value.replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 10 ** currencyDigits(currency)) : NaN;
}
