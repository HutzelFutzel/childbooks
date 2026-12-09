/**
 * Client calls for invoices: the buyer's own downloads, and the admin's
 * register (Admin → Commerce & Orders → Invoices).
 *
 * PDFs and ZIPs come back as the response body of an authenticated call; no
 * public link to an invoice ever exists. `saveBlob` turns them into a download.
 */
import { collection, onSnapshot, type Unsubscribe } from "firebase/firestore";
import { getFirebaseAuth, getFirebaseDb } from "../lib/firebase";
import { backendFetch } from "./backend";
import type { InvoiceSettings } from "../core/invoices/settings";
import type { InvoiceBuyer, InvoiceDocType, InvoiceDocument } from "../core/invoices/document";

async function errorText(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { message?: string } | string };
    if (typeof body.error === "string") return body.error;
    return body.error?.message ?? fallback;
  } catch {
    return fallback;
  }
}

async function blobOf(res: Response, fallback: string): Promise<Blob> {
  if (!res.ok) throw new Error(await errorText(res, fallback));
  return res.blob();
}

async function jsonOf<T>(res: Response, fallback: string): Promise<T> {
  if (!res.ok) throw new Error(await errorText(res, fallback));
  return (await res.json()) as T;
}

/** Save a blob under a file name (a normal browser download). */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// ---- Buyer -----------------------------------------------------------------

/** The invoice of one of the user's purchases (issued on first request). */
export async function downloadPaymentInvoice(paymentId: string, fileName: string): Promise<void> {
  const res = await backendFetch(`/account/payments/${encodeURIComponent(paymentId)}/invoice`, { method: "POST" });
  const blob = await blobOf(res, "We couldn't prepare your invoice.");
  saveBlob(blob, fileName);
}

/** One of the member's membership payments (the first or a renewal), as Stripe Billing charged it. */
export interface MembershipPaymentRecord {
  /** The Stripe invoice id (in_…). */
  id: string;
  description: string;
  currency: string;
  /** Charged, tax included, in minor units. */
  totalMinor: number;
  refundedMinor: number;
  status: "paid" | "partially_refunded" | "refunded";
  paidAt: number;
  invoiceNumber: string | null;
  creditNoteNumbers: string[];
}

/** Subscribe to the signed-in member's membership payments, newest first. */
export function subscribeMembershipPayments(cb: (payments: MembershipPaymentRecord[]) => void): Unsubscribe {
  const uid = getFirebaseAuth().currentUser?.uid;
  if (!uid) {
    cb([]);
    return () => {};
  }
  return onSnapshot(
    collection(getFirebaseDb(), `users/${uid}/membershipInvoices`),
    (snap) => {
      const list = snap.docs.map((doc): MembershipPaymentRecord => {
        const d = doc.data() as Record<string, unknown>;
        const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
        return {
          id: doc.id,
          description: typeof d.description === "string" ? d.description : "Membership",
          currency: typeof d.currency === "string" ? d.currency : "USD",
          totalMinor: num(d.totalMinor),
          refundedMinor: num(d.refundedMinor),
          status: d.status === "refunded" || d.status === "partially_refunded" ? d.status : "paid",
          paidAt: num(d.paidAt),
          invoiceNumber: typeof d.invoiceNumber === "string" ? d.invoiceNumber : null,
          creditNoteNumbers: Array.isArray(d.creditNoteNumbers)
            ? d.creditNoteNumbers.filter((n): n is string => typeof n === "string")
            : [],
        };
      });
      list.sort((a, b) => b.paidAt - a.paidAt);
      cb(list);
    },
    () => cb([]),
  );
}

/** The invoice of one membership payment (issued on first request). */
export async function downloadMembershipInvoice(id: string, fileName: string): Promise<void> {
  const res = await backendFetch(`/account/membership-invoices/${encodeURIComponent(id)}/invoice`, { method: "POST" });
  saveBlob(await blobOf(res, "We couldn't prepare your invoice."), fileName);
}

/** One of the user's own invoices or credit notes, by number. */
export async function downloadOwnInvoiceDocument(number: string): Promise<void> {
  const res = await backendFetch(`/account/invoices/${encodeURIComponent(number)}/pdf`, { method: "POST" });
  saveBlob(await blobOf(res, "We couldn't prepare that document."), `${number}.pdf`);
}

// ---- Admin -------------------------------------------------------------------

export interface InvoiceSummary {
  number: string;
  type: InvoiceDocType;
  issueDate: string;
  issuedAt: number;
  buyerName: string;
  buyerEmail: string;
  buyerCountry: string;
  buyerVatId: string;
  currency: string;
  netMinor: number;
  taxMinor: number;
  grossMinor: number;
  creditedMinor: number;
  creditNotes: string[];
  correctedBy: string | null;
  correctsNumber: string | null;
  paymentId: string;
  kind: string;
  orderId: string | null;
  language: string;
  taxNote: string | null;
  issuedBy: string;
  hasPdf: boolean;
  /** When the PDF first left us (buyer/admin download, export); locked from then on. */
  deliveredAt: number | null;
  deliveredVia: DeliveryChannel | null;
  test: boolean;
}

export type DeliveryChannel = "customer" | "admin" | "export" | "email";

/** A full invoice as the admin API returns it. */
export type AdminInvoice = InvoiceDocument & {
  creditedMinor: number;
  creditNotes: string[];
  correctedBy: string | null;
  issuedBy: string;
  deliveredAt: number | null;
  deliveredVia: DeliveryChannel | null;
};

export interface CounterState {
  series: string;
  next: number;
  preview: string;
}

export interface InvoiceSettingsResponse {
  settings: InvoiceSettings;
  counters: CounterState[];
  missing: string[];
  kinds?: { id: string; label: string }[];
}

export interface UninvoicedPayment {
  id: string;
  kind: string;
  status: string;
  amount: number;
  currency: string;
  description: string;
  paidAt: number | null;
  refundedAmount: number;
}

export async function fetchInvoiceSettings(): Promise<InvoiceSettingsResponse> {
  return jsonOf(await backendFetch("/admin/invoices/settings"), "Couldn't load the invoice settings.");
}

export async function saveInvoiceSettings(settings: InvoiceSettings): Promise<InvoiceSettingsResponse> {
  return jsonOf(
    await backendFetch("/admin/invoices/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings }),
    }),
    "Couldn't save the invoice settings.",
  );
}

export async function setInvoiceCounter(series: string, next: number): Promise<CounterState[]> {
  const out = await jsonOf<{ counters: CounterState[] }>(
    await backendFetch("/admin/invoices/counters", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ series, next }),
    }),
    "Couldn't change the number.",
  );
  return out.counters;
}

/** A preview PDF rendered with (unsaved) settings; nothing is issued. */
export async function previewInvoice(args: {
  settings: InvoiceSettings;
  type: InvoiceDocType;
  language: string;
  paymentId?: string;
  signal?: AbortSignal;
}): Promise<Blob> {
  const { signal, ...body } = args;
  return blobOf(
    await backendFetch("/admin/invoices/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    }),
    "Couldn't render the preview.",
  );
}

export async function listInvoices(q: { from?: string; to?: string; type?: string }): Promise<InvoiceSummary[]> {
  const params = new URLSearchParams();
  if (q.from) params.set("from", q.from);
  if (q.to) params.set("to", q.to);
  if (q.type) params.set("type", q.type);
  const out = await jsonOf<{ invoices: InvoiceSummary[] }>(
    await backendFetch(`/admin/invoices?${params.toString()}`),
    "Couldn't load the invoices.",
  );
  return out.invoices;
}

export async function fetchInvoice(number: string): Promise<AdminInvoice> {
  const out = await jsonOf<{ invoice: AdminInvoice }>(
    await backendFetch(`/admin/invoices/${encodeURIComponent(number)}`),
    "Couldn't load the invoice.",
  );
  return out.invoice;
}

/**
 * The stored PDF. `download: true` is for sending it on: it records the PDF as
 * delivered, which locks it. Viewing in the admin doesn't.
 */
export async function fetchInvoicePdf(number: string, opts: { download?: boolean } = {}): Promise<Blob> {
  const q = opts.download ? "?download=1" : "";
  return blobOf(await backendFetch(`/admin/invoices/${encodeURIComponent(number)}/pdf${q}`), "Couldn't load the PDF.");
}

export async function rerenderInvoice(number: string): Promise<void> {
  await jsonOf(
    await backendFetch(`/admin/invoices/${encodeURIComponent(number)}/rerender`, { method: "POST" }),
    "Couldn't re-render the PDF.",
  );
}

export async function issueCreditNote(number: string, args: { amountMinor?: number; reason: string }): Promise<InvoiceSummary> {
  const out = await jsonOf<{ invoice: InvoiceSummary }>(
    await backendFetch(`/admin/invoices/${encodeURIComponent(number)}/credit-note`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    }),
    "Couldn't issue the credit note.",
  );
  return out.invoice;
}

export async function correctInvoice(
  number: string,
  args: { buyer: Partial<InvoiceBuyer>; reason: string },
): Promise<{ creditNote: InvoiceSummary; invoice: InvoiceSummary }> {
  return jsonOf(
    await backendFetch(`/admin/invoices/${encodeURIComponent(number)}/correct`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    }),
    "Couldn't correct the invoice.",
  );
}

export async function listUninvoiced(from: string, to: string): Promise<UninvoicedPayment[]> {
  const out = await jsonOf<{ payments: UninvoicedPayment[] }>(
    await backendFetch(`/admin/invoices/uninvoiced?from=${from}&to=${to}`),
    "Couldn't load the payments.",
  );
  return out.payments;
}

export async function issueInvoices(paymentIds: string[]): Promise<{ paymentId: string; number?: string; error?: string }[]> {
  const out = await jsonOf<{ results: { paymentId: string; number?: string; error?: string }[] }>(
    await backendFetch("/admin/invoices/issue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paymentIds }),
    }),
    "Couldn't issue the invoices.",
  );
  return out.results;
}

/** ZIP of PDFs + journal.csv + vat-summary.csv, for a selection or a period. */
export async function exportInvoices(args: {
  numbers?: string[];
  from?: string;
  to?: string;
  type?: string;
  pdfs?: boolean;
}): Promise<void> {
  const res = await backendFetch("/admin/invoices/export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const blob = await blobOf(res, "Couldn't build the export.");
  const name = args.numbers?.length
    ? `invoices-selection-${new Date().toISOString().slice(0, 10)}.zip`
    : `invoices-${args.from ?? "all"}-${args.to ?? new Date().toISOString().slice(0, 10)}.zip`;
  saveBlob(blob, name);
}
