"use client";

/**
 * Invoices → To invoice: paid purchases that don't have their invoice yet
 * (invoices are issued on first download by default). Issue them in one go,
 * for example before a VAT return.
 */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { FilePlus2, Loader2, RefreshCw } from "lucide-react";
import { issueInvoices, listUninvoiced, type UninvoicedPayment } from "../../../../platform/invoices";
import { Button } from "../../../components/Button";
import { Field, Input } from "../../../components/Input";
import { useReadOnly } from "../../../components/ReadOnlyContext";
import { cn } from "../../../lib/cn";
import { PERIODS } from "./InvoiceRegisterView";
import { adminConfirm } from "../../ConfirmDialog";

function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

export function UninvoicedView({ onIssued }: { onIssued: () => void }) {
  const readOnly = useReadOnly();
  const [[from, to], setRange] = useState<[string, string]>(PERIODS[0].range());
  const [rows, setRows] = useState<UninvoicedPayment[]>([]);
  const [loading, setLoading] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listUninvoiced(from, to);
      setRows(list);
      setSelected(new Set(list.map((p) => p.id)));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't load the payments.");
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const issue = async () => {
    if (!(await adminConfirm({ message: `Issue ${selected.size} invoice(s) now? Each one uses the next invoice number.`, confirmLabel: "Issue invoices" }))) return;
    setIssuing(true);
    try {
      const results = await issueInvoices([...selected]);
      const ok = results.filter((r) => r.number).length;
      const failed = results.filter((r) => r.error);
      if (ok) toast.success(`${ok} invoice(s) issued.`);
      if (failed.length) toast.error(`${failed.length} failed: ${failed[0].error}`);
      onIssued();
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Issuing failed.");
    } finally {
      setIssuing(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-ink-100 bg-white p-4">
        <div className="flex flex-wrap gap-1">
          {PERIODS.map((p) => (
            <Button key={p.id} size="sm" variant="ghost" onClick={() => setRange(p.range())}>
              {p.label}
            </Button>
          ))}
        </div>
        <Field label="From">
          <Input type="date" value={from} onChange={(e) => setRange([e.target.value, to])} />
        </Field>
        <Field label="To">
          <Input type="date" value={to} onChange={(e) => setRange([from, e.target.value])} />
        </Field>
        <Button variant="ghost" size="sm" leftIcon={<RefreshCw className={cn("size-4", loading && "animate-spin")} />} onClick={() => void load()}>
          Refresh
        </Button>
        <div className="flex-1" />
        <Button
          size="sm"
          leftIcon={<FilePlus2 className="size-4" />}
          disabled={readOnly || selected.size === 0}
          loading={issuing}
          onClick={() => void issue()}
        >
          Issue {selected.size} invoice(s)
        </Button>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-ink-100 bg-white">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-ink-100 text-left text-xs font-medium uppercase tracking-wide text-ink-400">
              <th className="w-10 px-4 py-3">
                <input
                  type="checkbox"
                  aria-label="Select all"
                  checked={rows.length > 0 && selected.size === rows.length}
                  onChange={() => setSelected(selected.size === rows.length ? new Set() : new Set(rows.map((r) => r.id)))}
                />
              </th>
              <th className="px-2 py-3">Paid</th>
              <th className="px-2 py-3">Purchase</th>
              <th className="px-2 py-3">Payment</th>
              <th className="px-2 py-3 text-right">Amount</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center">
                  <Loader2 className="mx-auto size-5 animate-spin text-ink-400" />
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-sm text-ink-400">
                  Every paid purchase in this period has its invoice.
                </td>
              </tr>
            ) : (
              rows.map((p) => (
                <tr key={p.id} className="border-b border-ink-50">
                  <td className="px-4 py-2.5">
                    <input
                      type="checkbox"
                      aria-label={`Select ${p.id}`}
                      checked={selected.has(p.id)}
                      onChange={() =>
                        setSelected((s) => {
                          const next = new Set(s);
                          if (next.has(p.id)) next.delete(p.id);
                          else next.add(p.id);
                          return next;
                        })
                      }
                    />
                  </td>
                  <td className="px-2 py-2.5 text-ink-600">{p.paidAt ? new Date(p.paidAt).toLocaleDateString() : "—"}</td>
                  <td className="px-2 py-2.5">
                    <p className="max-w-72 truncate text-ink-800">{p.description || p.kind}</p>
                    <p className="text-xs text-ink-400">{p.kind}</p>
                  </td>
                  <td className="px-2 py-2.5 font-mono text-xs text-ink-500">{p.id}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-ink-800">{money(p.amount, p.currency)}</td>
                  <td className="px-4 py-2.5 text-xs text-ink-500">
                    {p.status === "paid" ? "Paid" : p.status === "refunded" ? "Refunded (gets a credit note too)" : "Part refunded"}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
