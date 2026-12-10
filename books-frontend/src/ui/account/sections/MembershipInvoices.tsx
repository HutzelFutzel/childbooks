"use client";

/**
 * The member's membership payments (the first one and every renewal), each
 * with its invoice and any credit notes. Invoices are issued the first time
 * they're asked for and come back as the PDF itself, like a purchase's.
 */
import { useEffect, useState } from "react";
import { FileText, Receipt } from "lucide-react";
import {
  downloadMembershipInvoice,
  downloadOwnInvoiceDocument,
  subscribeMembershipPayments,
  type MembershipPaymentRecord,
} from "../../../platform/invoices";
import { Button } from "../../components/Button";
import { notify } from "../../lib/notify";
import { formatMoney } from "../../pricing/format";
import { SheetSection } from "../parts";

function minorToMajor(minor: number, currency: string): number {
  let digits = 2;
  try {
    digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    // Unknown code: assume cents.
  }
  return minor / 10 ** digits;
}

export function MembershipInvoices() {
  const [payments, setPayments] = useState<MembershipPaymentRecord[]>([]);
  const [loading, setLoading] = useState<string | null>(null);

  useEffect(() => subscribeMembershipPayments(setPayments), []);

  if (payments.length === 0) return null;

  async function run(key: string, fn: () => Promise<void>) {
    setLoading(key);
    try {
      await fn();
    } catch (err) {
      notify.error(err);
    } finally {
      setLoading(null);
    }
  }

  return (
    <SheetSection title="Membership invoices">
      <ul className="divide-y divide-paper-400">
        {payments.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-ink-900">{p.description}</p>
              <p className="text-xs text-ink-500">
                {p.paidAt ? new Date(p.paidAt).toLocaleDateString() : ""}
                {" · "}
                {formatMoney(minorToMajor(p.totalMinor, p.currency), p.currency)}
                {p.status === "refunded" && " · Refunded"}
                {p.status === "partially_refunded" &&
                  ` · ${formatMoney(minorToMajor(p.refundedMinor, p.currency), p.currency)} refunded`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="xs"
                loading={loading === p.id}
                disabled={loading !== null}
                leftIcon={<FileText className="size-3.5" />}
                onClick={() =>
                  void run(p.id, () => downloadMembershipInvoice(p.id, `${p.invoiceNumber ?? `invoice-${p.id}`}.pdf`))
                }
              >
                Invoice{p.invoiceNumber ? ` · ${p.invoiceNumber}` : ""}
              </Button>
              {p.creditNoteNumbers.map((number) => (
                <Button
                  key={number}
                  variant="ghost"
                  size="xs"
                  loading={loading === number}
                  disabled={loading !== null}
                  leftIcon={<Receipt className="size-3.5" />}
                  onClick={() => void run(number, () => downloadOwnInvoiceDocument(number))}
                >
                  Credit note · {number}
                </Button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </SheetSection>
  );
}
