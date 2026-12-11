"use client";
/**
 * The documents a purchase leaves the buyer with: its invoice, and any credit
 * notes against it.
 *
 * The invoice is issued the first time it's asked for and comes back as the
 * PDF itself from an authenticated call, so there's no public link to it.
 * Payments made before we issued invoices only have Stripe's card receipt,
 * which is offered instead so older purchases still have a document.
 */
import { useState } from "react";
import { FileText, Loader2, Receipt } from "lucide-react";
import type { UserPaymentRecord } from "../../platform/payments";
import { downloadOwnInvoiceDocument, downloadPaymentInvoice } from "../../platform/invoices";
import { notify } from "../lib/notify";
import { cn } from "../lib/cn";
import { useCheckoutT } from "../i18n/checkoutT";

/** Whether {@link InvoiceLink} has anything to show for this payment. */
export function hasInvoiceDocument(payment: UserPaymentRecord): boolean {
  if (payment.testOrder || payment.status === "pending" || payment.status === "failed") return false;
  return true;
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
  const t = useCheckoutT("invoice");
  const [loading, setLoading] = useState<string | null>(null);
  if (!hasInvoiceDocument(payment)) return null;

  const styles =
    variant === "chip"
      ? "inline-flex items-center gap-1.5 rounded-lg bg-ink-50 px-2.5 py-1.5 text-xs font-medium text-ink-700 transition hover:bg-ink-100 disabled:opacity-60"
      : "inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 hover:underline disabled:opacity-60";

  async function run(key: string, fn: () => Promise<void>) {
    setLoading(key);
    try {
      await fn();
    } catch (err) {
      // A purchase from before we issued invoices: fall back to Stripe's receipt.
      if (key === "invoice" && payment.receiptUrl && !payment.invoiceNumber) {
        window.open(payment.receiptUrl, "_blank", "noopener,noreferrer");
      } else {
        notify.error(err);
      }
    } finally {
      setLoading(null);
    }
  }

  const icon = (key: string, Icon: typeof FileText) =>
    loading === key ? <Loader2 className="size-3.5 animate-spin" /> : <Icon className="size-3.5" />;

  return (
    <span className={cn("inline-flex flex-wrap items-center gap-2", className)}>
      <button
        type="button"
        disabled={loading !== null}
        className={styles}
        onClick={() =>
          void run("invoice", () =>
            downloadPaymentInvoice(payment.id, `${payment.invoiceNumber ?? `invoice-${payment.id}`}.pdf`),
          )
        }
      >
        {icon("invoice", FileText)}
        {t("download")}
        {payment.invoiceNumber && <span className="font-normal text-ink-500">· {payment.invoiceNumber}</span>}
      </button>
      {payment.creditNoteNumbers.map((number) => (
        <button
          key={number}
          type="button"
          disabled={loading !== null}
          className={styles}
          onClick={() => void run(number, () => downloadOwnInvoiceDocument(number))}
        >
          {icon(number, Receipt)}
          {t("creditNote")} <span className="font-normal text-ink-500">· {number}</span>
        </button>
      ))}
    </span>
  );
}
