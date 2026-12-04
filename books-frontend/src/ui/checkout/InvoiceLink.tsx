"use client";
/**
 * The one document a purchase leaves the buyer with: its invoice.
 *
 * The PDF link Stripe hands out is short-lived, so it is fetched from the
 * backend on click (which also checks the payment is the caller's own) rather
 * than stored. Payments made before invoices were issued only have Stripe's
 * card receipt, which is offered instead so the back catalogue keeps a document.
 */
import { useState } from "react";
import { FileText, Loader2, Receipt } from "lucide-react";
import { fetchInvoiceLink, type UserPaymentRecord } from "../../platform/payments";
import { notify } from "../lib/notify";
import { cn } from "../lib/cn";

/** Whether {@link InvoiceLink} has anything to show for this payment. */
export function hasInvoiceDocument(payment: UserPaymentRecord): boolean {
  if (payment.testOrder || payment.status === "pending" || payment.status === "failed") return false;
  return Boolean(payment.invoiceNumber || payment.receiptUrl);
}

export function InvoiceLink({
  payment,
  variant = "chip",
  className,
}: {
  payment: UserPaymentRecord;
  /** `chip`: a small button for lists. `link`: an inline text link. */
  variant?: "chip" | "link";
  className?: string;
}) {
  const [loading, setLoading] = useState(false);
  if (!hasInvoiceDocument(payment)) return null;

  const styles =
    variant === "chip"
      ? "inline-flex items-center gap-1.5 rounded-lg bg-ink-50 px-2.5 py-1.5 text-xs font-medium text-ink-700 transition hover:bg-ink-100"
      : "inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 hover:underline";

  // Legacy payment: no invoice was raised, only Stripe's receipt exists.
  if (!payment.invoiceNumber && payment.receiptUrl) {
    return (
      <a href={payment.receiptUrl} target="_blank" rel="noopener noreferrer" className={cn(styles, className)}>
        <Receipt className="size-3.5" />
        View receipt
      </a>
    );
  }

  async function open() {
    // Opened up front so the click still counts as a user gesture by the time
    // the (async) link comes back.
    const win = window.open("", "_blank");
    setLoading(true);
    try {
      const url = await fetchInvoiceLink(payment.id);
      if (win) win.location.href = url;
      else window.location.href = url;
    } catch (err) {
      win?.close();
      notify.error(err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <button type="button" onClick={() => void open()} disabled={loading} className={cn(styles, className)}>
      {loading ? <Loader2 className="size-3.5 animate-spin" /> : <FileText className="size-3.5" />}
      Download invoice
      {payment.invoiceNumber && <span className="font-normal text-ink-500">· {payment.invoiceNumber}</span>}
    </button>
  );
}
