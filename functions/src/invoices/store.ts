/**
 * Our own invoices: settings, numbering, issuing, credit notes and the PDFs.
 *
 * Records:
 *   - `adminSettings/invoices`: the settings (admin-only, holds tax ids).
 *   - `invoiceCounters/{series}`: the running number of each series.
 *   - `invoices/{number}`: one issued invoice or credit note, immutable apart
 *     from bookkeeping fields (`pdfPath`, `creditedMinor`, `creditNotes`,
 *     `correctedBy`, `deliveredAt`). The document id is the number itself, so a number can
 *     never be used twice.
 *   - `payments/{id}` and `users/{uid}/payments/{id}`: `invoiceNumber` and
 *     `creditNoteNumbers`, so the buyer's order history can offer them.
 *   - `membershipInvoices/{stripeInvoiceId}` and its mirror under
 *     `users/{uid}/membershipInvoices/`: the same links for a membership
 *     payment. Stripe Billing raises those (every renewal), so they have no
 *     payment record; the paid Stripe invoice is what we invoice.
 *   - Storage `invoices/{year}/{number}.pdf`: the rendered PDF, rendered from
 *     the record. Until the PDF first leaves us (the buyer downloads it, an
 *     admin downloads it, or it goes out in an export) it can be re-rendered
 *     with a new design. From then on it is LOCKED: the file the recipient got
 *     is the one we keep (GoBD: the document as sent). Only if the file is lost
 *     is it rendered again from the record, and that is recorded.
 *
 * Numbers are assigned inside one Firestore transaction together with the
 * invoice record and the link on the payment, so two clicks can't issue two
 * invoices for one sale, and a number is only consumed by an invoice that
 * exists: no gaps, no duplicates.
 */
import { FieldValue, getFirestore, type Transaction } from "firebase-admin/firestore";
import { ensureAdmin, blobBucket } from "../storage";
import { getAdminPayment, type AdminPaymentRecord } from "../payments";
import { getBrandingConfig } from "../appConfig";
import {
  createDefaultInvoiceSettings,
  kindIsInvoiced,
  normalizeInvoiceSettings,
  type InvoiceSettings,
} from "../../../books-frontend/src/core/invoices/settings";
import {
  formatInvoiceNumber,
  invoiceSeries,
  isoDateIn,
  summarizeTaxes,
  sumTotals,
  type InvoiceBuyer,
  type InvoiceDocType,
  type InvoiceDocument,
} from "../../../books-frontend/src/core/invoices/document";
import {
  buildInvoiceDraft,
  buildMembershipInvoiceDraft,
  creditLines,
  type InvoiceDraft,
  type MembershipInvoiceRecord,
} from "./build";
import { loadLogoPng, renderInvoicePdf } from "./render";
import { InvoiceError } from "./errors";
import { sendTemplatedEmail, templateSendable } from "../email/service";

const SETTINGS_DOC = "adminSettings/invoices";
const COUNTERS = "invoiceCounters";
const INVOICES = "invoices";
const MEMBERSHIP_INVOICES = "membershipInvoices";

function db() {
  ensureAdmin();
  return getFirestore();
}

export { InvoiceError };

// ---- Settings ----------------------------------------------------------------

let settingsCache: { value: InvoiceSettings; at: number } | null = null;
const SETTINGS_TTL_MS = 30_000;

export async function getInvoiceSettings(): Promise<InvoiceSettings> {
  if (settingsCache && Date.now() - settingsCache.at < SETTINGS_TTL_MS) return settingsCache.value;
  const snap = await db().doc(SETTINGS_DOC).get();
  const value = snap.exists ? normalizeInvoiceSettings(snap.data()) : createDefaultInvoiceSettings();
  settingsCache = { value, at: Date.now() };
  return value;
}

export async function saveInvoiceSettings(input: unknown): Promise<InvoiceSettings> {
  const value = normalizeInvoiceSettings({ ...(input as object), updatedAt: Date.now() });
  await db().doc(SETTINGS_DOC).set(value);
  settingsCache = { value, at: Date.now() };
  return value;
}

// ---- Counters ------------------------------------------------------------------

export interface CounterState {
  series: string;
  /** The number the next document in this series gets. */
  next: number;
  /** What that number will look like. */
  preview: string;
}

/** The next invoice and credit-note numbers for the current year. */
export async function counterStates(settings: InvoiceSettings): Promise<CounterState[]> {
  const year = Number(isoDateIn(settings.timeZone).slice(0, 4));
  const types: InvoiceDocType[] = ["invoice", "creditNote"];
  return Promise.all(
    types.map(async (type) => {
      const series = invoiceSeries(type, settings.numbering, year);
      const snap = await db().doc(`${COUNTERS}/${series}`).get();
      const next = (snap.get("next") as number | undefined) ?? 1;
      return { series, next, preview: formatInvoiceNumber(type, settings.numbering, year, next) };
    }),
  );
}

/**
 * Set where a series continues, e.g. when moving over from another invoicing
 * system. Only forwards: going back would hand out numbers already used.
 */
export async function setCounterNext(series: string, next: number): Promise<void> {
  if (!/^(invoice|creditNote)(-\d{4})?$/.test(series)) throw new InvoiceError("Unknown number series.");
  if (!Number.isInteger(next) || next < 1 || next > 1e9) throw new InvoiceError("Enter a whole number of 1 or more.");
  await db().runTransaction(async (tx) => {
    const ref = db().doc(`${COUNTERS}/${series}`);
    const current = ((await tx.get(ref)).get("next") as number | undefined) ?? 1;
    if (next < current) {
      throw new InvoiceError(`Numbers can only move forward: ${current - 1} is already used in this series.`);
    }
    tx.set(ref, { next, updatedAt: Date.now() }, { merge: true });
  });
}

/** Draw the next number of a series inside a transaction. Reads must come before writes. */
async function drawNumber(
  tx: Transaction,
  type: InvoiceDocType,
  settings: InvoiceSettings,
  at: number,
): Promise<{ number: string; series: string; sequence: number; issueDate: string; write: () => void }> {
  const issueDate = isoDateIn(settings.timeZone, at);
  const year = Number(issueDate.slice(0, 4));
  const series = invoiceSeries(type, settings.numbering, year);
  const ref = db().doc(`${COUNTERS}/${series}`);
  const sequence = ((await tx.get(ref)).get("next") as number | undefined) ?? 1;
  const number = formatInvoiceNumber(type, settings.numbering, year, sequence);
  // A changed prefix or digit count could in theory recreate an older number.
  if ((await tx.get(db().doc(`${INVOICES}/${number}`))).exists) {
    throw new InvoiceError(`Invoice number ${number} already exists. Move the counter forward in the settings.`, 409);
  }
  return {
    number,
    series,
    sequence,
    issueDate,
    write: () => tx.set(ref, { next: sequence + 1, updatedAt: at }, { merge: true }),
  };
}

// ---- Stored records --------------------------------------------------------------

export interface StoredInvoice extends InvoiceDocument {
  pdfPath: string | null;
  /** Invoices: gross amount credited so far, in minor units (positive). */
  creditedMinor: number;
  /** Invoices: numbers of the credit notes issued against it. */
  creditNotes: string[];
  /** Invoices: the corrected invoice that replaced this one. */
  correctedBy: string | null;
  /** Who issued it: "customer", "webhook", "admin:{uid}". */
  issuedBy: string;
  /**
   * When the PDF first left us, and how. From then on the stored PDF is the
   * document as sent and is never replaced.
   */
  deliveredAt: number | null;
  deliveredVia: DeliveryChannel | null;
}

/** How a PDF left us: the buyer's download, an admin's download, an export. */
export type DeliveryChannel = "customer" | "admin" | "export" | "email";

function toStored(data: Record<string, unknown>): StoredInvoice {
  return {
    ...(data as unknown as InvoiceDocument),
    pdfPath: typeof data.pdfPath === "string" ? data.pdfPath : null,
    creditedMinor: typeof data.creditedMinor === "number" ? data.creditedMinor : 0,
    creditNotes: Array.isArray(data.creditNotes) ? (data.creditNotes as string[]) : [],
    correctedBy: typeof data.correctedBy === "string" ? data.correctedBy : null,
    issuedBy: typeof data.issuedBy === "string" ? data.issuedBy : "",
    deliveredAt: typeof data.deliveredAt === "number" ? data.deliveredAt : null,
    deliveredVia: typeof data.deliveredVia === "string" ? (data.deliveredVia as DeliveryChannel) : null,
  };
}

export async function getInvoice(number: string): Promise<StoredInvoice | null> {
  if (!number || number.includes("/")) return null;
  const snap = await db().doc(`${INVOICES}/${number}`).get();
  return snap.exists ? toStored(snap.data() as Record<string, unknown>) : null;
}

/** Firestore can't store `undefined`; the document is plain JSON anyway. */
function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * What a document is issued for: a payment, or a paid membership invoice. Its
 * number is linked on `paths` (the first is read to keep issuing idempotent;
 * the others are the buyer's mirror).
 */
interface InvoiceSubject {
  /** `refs.paymentId` of its documents. */
  id: string;
  paths: string[];
}

function paymentSubject(payment: AdminPaymentRecord): InvoiceSubject {
  return {
    id: payment.id,
    paths: [`payments/${payment.id}`, ...(payment.ownerUid ? [`users/${payment.ownerUid}/payments/${payment.id}`] : [])],
  };
}

function membershipSubject(record: Pick<MembershipInvoiceRecord, "id" | "ownerUid">): InvoiceSubject {
  return {
    id: record.id,
    paths: [`${MEMBERSHIP_INVOICES}/${record.id}`, `users/${record.ownerUid}/${MEMBERSHIP_INVOICES}/${record.id}`],
  };
}

/** Whether a document invoices a membership (a Stripe Billing invoice) rather than a payment. */
function isMembershipDoc(doc: InvoiceDocument): boolean {
  return Boolean(doc.refs.stripeInvoiceId) && doc.refs.paymentId === doc.refs.stripeInvoiceId;
}

/** The subject an issued document belongs to. */
async function subjectOf(doc: InvoiceDocument): Promise<InvoiceSubject> {
  if (isMembershipDoc(doc)) {
    const record = await getMembershipInvoice(doc.refs.paymentId);
    if (!record) throw new InvoiceError("The invoice's membership payment no longer exists.", 404);
    return membershipSubject(record);
  }
  const payment = await getAdminPayment(doc.refs.paymentId);
  if (!payment) throw new InvoiceError("The invoice's payment no longer exists.", 404);
  return paymentSubject(payment);
}

function linkOnSubject(tx: Transaction, subject: InvoiceSubject, patch: Record<string, unknown>): void {
  for (const path of subject.paths) tx.set(db().doc(path), patch, { merge: true });
}

// ---- Membership payments -------------------------------------------------------

export async function getMembershipInvoice(id: string): Promise<MembershipInvoiceRecord | null> {
  if (!id || id.includes("/")) return null;
  const snap = await db().doc(`${MEMBERSHIP_INVOICES}/${id}`).get();
  return snap.exists ? (snap.data() as MembershipInvoiceRecord) : null;
}

/**
 * Record a paid membership invoice (from the `invoice.paid` webhook) so it can
 * be invoiced. Safe to repeat: the invoice links and refunds already recorded
 * are kept.
 */
export async function recordMembershipInvoice(
  record: Omit<MembershipInvoiceRecord, "status" | "invoiceNumber" | "creditNoteNumbers" | "emailedNumbers">,
): Promise<void> {
  const ref = db().doc(`${MEMBERSHIP_INVOICES}/${record.id}`);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    // Refunds only grow: keep the larger of what's recorded and what Stripe says now.
    const refundedMinor = Math.max(record.refundedMinor, (snap.get("refundedMinor") as number | undefined) ?? 0);
    const base = {
      ...record,
      refundedMinor,
      status: refundedMinor <= 0 ? "paid" : refundedMinor >= record.totalMinor ? "refunded" : "partially_refunded",
      createdAt: new Date(record.paidAt),
    };
    for (const path of membershipSubject(record).paths) tx.set(db().doc(path), base, { merge: true });
  });
}

// ---- Issuing ----------------------------------------------------------------------

export interface IssueOptions {
  /** Who is asking, for the audit field. */
  by: string;
  /** Issue even when the kind is excluded or invoicing is off (an admin's explicit request). */
  force?: boolean;
}

function paidLike(payment: AdminPaymentRecord): boolean {
  return payment.status === "paid" || payment.status === "refunded" || payment.status === "partially_refunded";
}

/**
 * The invoice for a payment: the existing one, or a new one issued now.
 * Idempotent and safe to call concurrently.
 */
export async function issueInvoiceForPayment(paymentId: string, opts: IssueOptions): Promise<StoredInvoice> {
  const settings = await getInvoiceSettings();
  const payment = await getAdminPayment(paymentId);
  if (!payment) throw new InvoiceError("Payment not found.", 404);
  if (payment.invoiceNumber) {
    const existing = await getInvoice(payment.invoiceNumber);
    if (existing) return existing;
  }
  if (!paidLike(payment)) throw new InvoiceError("Only paid purchases get an invoice.", 409);
  if (payment.testOrder && !opts.force) throw new InvoiceError("Test orders get no invoice.", 409);
  if (!opts.force && !kindIsInvoiced(settings, payment.kind)) {
    throw new InvoiceError("This kind of purchase isn't invoiced.", 404);
  }

  const draft = await buildInvoiceDraft(payment, settings);
  const stored = await commitDocument(draft, "invoice", settings, paymentSubject(payment), opts.by, null);

  // A purchase refunded before anyone asked for its invoice: the invoice and
  // its credit note go together, so the books show both the sale and the refund.
  if (payment.refundedAmount > 0 && settings.automation.autoCreditNotes) {
    await reconcileRefundCredit(payment.id, opts.by).catch((err) =>
      console.warn("[invoices] credit for an earlier refund failed", payment.id, err),
    );
  }
  await ensurePdf(stored).catch((err) => console.warn("[invoices] PDF render failed; will retry on download", err));
  return (await getInvoice(stored.number)) ?? stored;
}

/**
 * The invoice for a paid membership invoice: the existing one, or a new one
 * issued now. Idempotent and safe to call concurrently, like
 * {@link issueInvoiceForPayment}.
 */
export async function issueInvoiceForMembership(stripeInvoiceId: string, opts: IssueOptions): Promise<StoredInvoice> {
  const settings = await getInvoiceSettings();
  const record = await getMembershipInvoice(stripeInvoiceId);
  if (!record) throw new InvoiceError("Membership payment not found.", 404);
  if (record.invoiceNumber) {
    const existing = await getInvoice(record.invoiceNumber);
    if (existing) return existing;
  }
  if (record.totalMinor <= 0) throw new InvoiceError("Nothing was charged, so there is nothing to invoice.", 409);
  if (!opts.force && !kindIsInvoiced(settings, "subscription")) {
    throw new InvoiceError("Memberships aren't invoiced.", 404);
  }
  const draft = await buildMembershipInvoiceDraft(record, settings);
  const stored = await commitDocument(draft, "invoice", settings, membershipSubject(record), opts.by, null);
  await ensurePdf(stored).catch((err) => console.warn("[invoices] PDF render failed; will retry on download", err));
  // Emailed first, so a member refunded before invoicing gets the invoice
  // before its credit note.
  if (opts.by !== "customer") await emailMembershipDocument(stored);
  if (record.refundedMinor > 0 && settings.automation.autoCreditNotes) {
    await reconcileMembershipRefundCredit(record.id, record.refundedMinor, opts.by).catch((err) =>
      console.warn("[invoices] credit for an earlier membership refund failed", record.id, err),
    );
  }
  return (await getInvoice(stored.number)) ?? stored;
}

/** Issue the invoice of anything that can have one: a payment id, or a Stripe invoice id (in_…) of a membership. */
export function issueInvoiceFor(id: string, opts: IssueOptions): Promise<StoredInvoice> {
  return id.startsWith("in_") ? issueInvoiceForMembership(id, opts) : issueInvoiceForPayment(id, opts);
}

/**
 * Assign a number and write the record + the payment link in one transaction.
 *
 * `related` is the invoice a credit note credits, or the invoice a corrected
 * invoice replaces. A plain new invoice (no `related`) for a payment that got
 * one meanwhile returns that one instead: two clicks, one invoice.
 */
async function commitDocument(
  draft: InvoiceDraft,
  type: InvoiceDocType,
  settings: InvoiceSettings,
  subject: InvoiceSubject,
  by: string,
  related: StoredInvoice | null,
  /** Credit notes: what the invoice may be credited in total once this one is issued. */
  creditCapMinor?: number,
): Promise<StoredInvoice> {
  const original = related;
  const at = Date.now();
  return db().runTransaction(async (tx) => {
    const paymentRef = db().doc(subject.paths[0]);
    const paymentSnap = await tx.get(paymentRef);
    const already = paymentSnap.get("invoiceNumber") as string | undefined;
    if (type === "invoice" && already && !original) {
      const snap = await tx.get(db().doc(`${INVOICES}/${already}`));
      if (snap.exists) return toStored(snap.data() as Record<string, unknown>);
    }
    if (type === "invoice" && original && already !== original.number) {
      throw new InvoiceError("The payment's invoice changed meanwhile. Reload and try again.", 409);
    }
    let originalLive: StoredInvoice | null = null;
    if (original) {
      const snap = await tx.get(db().doc(`${INVOICES}/${original.number}`));
      originalLive = snap.exists ? toStored(snap.data() as Record<string, unknown>) : null;
    }
    // Two refunds handled at once must not credit more than the invoice: checked
    // against the invoice as it is inside this transaction, not as it was read.
    const cap = Math.min(originalLive?.totals.grossMinor ?? 0, creditCapMinor ?? Number.POSITIVE_INFINITY);
    if (type === "creditNote" && originalLive && originalLive.creditedMinor - draft.totals.grossMinor > cap) {
      throw new InvoiceError(`${originalLive.number} would be credited more than ${cap === originalLive.totals.grossMinor ? "its total" : "was refunded"}.`, 409);
    }
    const drawn = await drawNumber(tx, type, settings, at);
    const doc: StoredInvoice = {
      ...draft,
      type,
      number: drawn.number,
      series: drawn.series,
      sequence: drawn.sequence,
      issueDate: drawn.issueDate,
      issuedAt: at,
      pdfPath: null,
      creditedMinor: 0,
      creditNotes: [],
      correctedBy: null,
      issuedBy: by,
      deliveredAt: null,
      deliveredVia: null,
    };
    drawn.write();
    tx.set(db().doc(`${INVOICES}/${doc.number}`), plain(doc));
    if (type === "invoice") {
      linkOnSubject(tx, subject, { invoiceNumber: doc.number, invoiceIssuedAt: at });
      if (originalLive) tx.set(db().doc(`${INVOICES}/${originalLive.number}`), { correctedBy: doc.number }, { merge: true });
    } else if (originalLive) {
      tx.set(
        db().doc(`${INVOICES}/${originalLive.number}`),
        { creditedMinor: originalLive.creditedMinor - doc.totals.grossMinor, creditNotes: FieldValue.arrayUnion(doc.number) },
        { merge: true },
      );
      linkOnSubject(tx, subject, { creditNoteNumbers: FieldValue.arrayUnion(doc.number) });
    }
    return doc;
  });
}

/** Issue a credit note against an invoice: the whole remaining amount, or `amountMinor` of it. */
export async function issueCreditNote(
  invoiceNumber: string,
  opts: {
    amountMinor?: number;
    reason: string;
    by: string;
    /** Refused (409) if the invoice would then be credited more than this in total: what was refunded. */
    creditCapMinor?: number;
  },
): Promise<StoredInvoice> {
  const settings = await getInvoiceSettings();
  const original = await getInvoice(invoiceNumber);
  if (!original || original.type !== "invoice") throw new InvoiceError("Invoice not found.", 404);
  const remaining = original.totals.grossMinor - original.creditedMinor;
  if (remaining <= 0) throw new InvoiceError("This invoice is already fully credited.", 409);
  const amount = opts.amountMinor === undefined ? remaining : Math.round(opts.amountMinor);
  if (amount <= 0 || amount > remaining) {
    throw new InvoiceError("The amount must be more than 0 and at most what's left to credit.");
  }
  const subject = await subjectOf(original);

  // Crediting everything that's left of an untouched invoice reverses it line by line.
  const full = original.creditedMinor === 0 && amount === original.totals.grossMinor;
  const labels = settings.texts[original.language]?.labels ?? settings.texts[settings.defaultLanguage].labels;
  const lines = creditLines(original, full ? undefined : amount, labels.refund);
  const draft: InvoiceDraft = {
    ...stripStored(original),
    type: "creditNote",
    seller: { ...settings.seller },
    lines,
    taxes: summarizeTaxes(lines),
    totals: sumTotals(lines),
    supplyDate: original.supplyDate,
    refs: { ...original.refs, correctsNumber: original.number, reason: opts.reason.slice(0, 300) },
  };
  const stored = await commitDocument(draft, "creditNote", settings, subject, opts.by, original, opts.creditCapMinor);
  await ensurePdf(stored).catch((err) => console.warn("[invoices] credit note PDF failed; will retry", err));
  if (opts.by !== "customer") await emailMembershipDocument(stored);
  return stored;
}

function stripStored(s: StoredInvoice): InvoiceDraft {
  const {
    number: _n,
    series: _s,
    sequence: _q,
    issueDate: _d,
    issuedAt: _a,
    pdfPath: _p,
    creditedMinor: _c,
    creditNotes: _cn,
    correctedBy: _cb,
    issuedBy: _ib,
    deliveredAt: _da,
    deliveredVia: _dv,
    ...rest
  } = s;
  return rest;
}

/**
 * Bring the credit notes of a payment's invoice level with what Stripe has
 * refunded. Called from the refund webhook; safe to repeat.
 */
export async function reconcileRefundCredit(paymentId: string, by: string): Promise<StoredInvoice | null> {
  const payment = await getAdminPayment(paymentId);
  if (!payment?.invoiceNumber) return null;
  const invoiceNumber = payment.invoiceNumber;
  return creditUpTo(invoiceNumber, (invoice) => Math.round(payment.refundedAmount * 10 ** minorDigits(invoice.currency)), by);
}

/**
 * Credit an invoice until its credit notes add up to `refundedMinor` (capped at
 * its total). Two refunds handled at once can collide: the loser's credit note
 * is refused inside the transaction (it would over-credit) and is worked out
 * again from the invoice as it now stands, so nothing is credited twice and
 * nothing is left out.
 */
async function creditUpTo(
  invoiceNumber: string,
  refundedMinor: (invoice: StoredInvoice) => number,
  by: string,
): Promise<StoredInvoice | null> {
  for (let attempt = 0; ; attempt++) {
    const invoice = await getInvoice(invoiceNumber);
    if (!invoice) return null;
    const target = Math.min(refundedMinor(invoice), invoice.totals.grossMinor);
    const owed = target - invoice.creditedMinor;
    if (owed <= 0) return null;
    const settings = await getInvoiceSettings();
    const reason = settings.texts[invoice.language]?.labels.refund ?? "Refund";
    try {
      return await issueCreditNote(invoice.number, { amountMinor: owed, reason, by, creditCapMinor: target });
    } catch (err) {
      if (attempt < 3 && err instanceof InvoiceError && err.status === 409) continue;
      throw err;
    }
  }
}

/**
 * The membership counterpart of {@link reconcileRefundCredit}: record how much
 * of a membership payment Stripe has refunded (cumulative, minor units), then
 * bring its invoice's credit notes level with it. Called from the refund
 * webhook; safe to repeat.
 */
export async function reconcileMembershipRefundCredit(
  stripeInvoiceId: string,
  refundedMinor: number,
  by: string,
  /** False: only record the refund (credit notes aren't automatic). */
  credit = true,
): Promise<StoredInvoice | null> {
  const record = await getMembershipInvoice(stripeInvoiceId);
  if (!record) return null;
  // Refunds only grow; two events handled at once must not set it back.
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(db().doc(`${MEMBERSHIP_INVOICES}/${stripeInvoiceId}`));
    const current = (snap.get("refundedMinor") as number | undefined) ?? 0;
    if (refundedMinor <= current) return;
    const patch = {
      refundedMinor,
      status: refundedMinor >= record.totalMinor ? "refunded" : "partially_refunded",
    };
    for (const path of membershipSubject(record).paths) tx.set(db().doc(path), patch, { merge: true });
  });
  if (!credit || !record.invoiceNumber) return null;
  const total = Math.max(refundedMinor, record.refundedMinor);
  return creditUpTo(record.invoiceNumber, () => total, by);
}

function minorDigits(currency: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/**
 * Correct an invoice: credit it in full and issue a new one with the changed
 * buyer details (a company name or VAT id added after the fact, a typo).
 * The original stays on record; the payment now points to the new invoice.
 */
export async function correctInvoice(
  invoiceNumber: string,
  opts: { buyer: Partial<InvoiceBuyer>; reason: string; by: string },
): Promise<{ creditNote: StoredInvoice; invoice: StoredInvoice }> {
  const original = await getInvoice(invoiceNumber);
  if (!original || original.type !== "invoice") throw new InvoiceError("Invoice not found.", 404);
  if (original.correctedBy) throw new InvoiceError(`Already corrected by ${original.correctedBy}.`, 409);
  if (original.creditedMinor > 0) {
    throw new InvoiceError("This invoice already has a credit note; issue a new invoice from the payment instead.", 409);
  }
  const settings = await getInvoiceSettings();
  const subject = await subjectOf(original);

  const creditNote = await issueCreditNote(invoiceNumber, { reason: opts.reason, by: opts.by });
  const clean = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
  const buyer: InvoiceBuyer = {
    ...original.buyer,
    ...(clean(opts.buyer.name) !== undefined ? { name: clean(opts.buyer.name)! } : {}),
    ...(clean(opts.buyer.company) !== undefined ? { company: clean(opts.buyer.company)! } : {}),
    ...(clean(opts.buyer.email) !== undefined ? { email: clean(opts.buyer.email)! } : {}),
    ...(clean(opts.buyer.vatId, 40) !== undefined ? { vatId: clean(opts.buyer.vatId, 40)! } : {}),
    ...(clean(opts.buyer.country, 2) !== undefined ? { country: clean(opts.buyer.country, 2)!.toUpperCase() } : {}),
    ...(Array.isArray(opts.buyer.addressLines)
      ? { addressLines: opts.buyer.addressLines.map((l) => String(l).trim().slice(0, 200)).filter(Boolean).slice(0, 6) }
      : {}),
  };
  const draft: InvoiceDraft = {
    ...stripStored(original),
    type: "invoice",
    seller: { ...settings.seller },
    buyer,
    refs: { ...original.refs, correctsNumber: original.number, reason: opts.reason.slice(0, 300) },
  };
  const invoice = await commitDocument(draft, "invoice", settings, subject, opts.by, original);
  await ensurePdf(invoice).catch(() => {});
  await emailMembershipDocument(invoice);
  return { creditNote, invoice };
}

// ---- Emailing membership documents ---------------------------------------------

function formatMoney(minor: number, currency: string): string {
  const major = minor / 10 ** minorDigits(currency);
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(major);
  } catch {
    return `${major.toFixed(2)} ${currency}`;
  }
}

function formatPeriod(start?: number | null, end?: number | null): string | undefined {
  if (!start || !end) return undefined;
  const fmt = (sec: number) =>
    new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(sec * 1000);
  return `${fmt(start)} – ${fmt(end)}`;
}

/**
 * Email a membership invoice or credit note to the member, with the PDF
 * attached. Stripe no longer sends its own invoice for memberships, so this is
 * how members get theirs. Sent once per document (deduped on its number), only
 * when the "Membership invoice" email is enabled. The PDF the member got is
 * then the locked document as sent. Never throws: a document that couldn't be
 * emailed is retried by the hourly reconciler ({@link membershipDocumentsToEmail}).
 */
export async function emailMembershipDocument(doc: StoredInvoice): Promise<boolean> {
  try {
    if (!isMembershipDoc(doc) || doc.test) return false;
    if (!(await templateSendable("membership_invoice"))) return false;
    const record = await getMembershipInvoice(doc.refs.paymentId);
    if (!record) return false;
    if (record.emailedNumbers?.includes(doc.number)) return true;
    const pdf = await ensurePdf(doc);
    const result = await sendTemplatedEmail({
      templateId: "membership_invoice",
      uid: doc.refs.ownerUid,
      // Who Stripe billed; the account's address when there's none.
      to: doc.buyer.email || undefined,
      vars: {
        name: doc.buyer.name || undefined,
        documentType: doc.type,
        number: doc.number,
        planName: record.planName || "membership",
        amount: formatMoney(Math.abs(doc.totals.grossMinor), doc.currency),
        period: doc.type === "invoice" ? formatPeriod(record.periodStart, record.periodEnd) : undefined,
      },
      dedupeKey: doc.number,
      attachments: [{ name: pdfFileName(doc), mimeType: "application/pdf", contentBase64: Buffer.from(pdf).toString("base64") }],
    });
    if (!result.ok) {
      if (!result.skipped) console.warn("[invoices] membership document email failed; will retry", doc.number, result.error);
      return false;
    }
    await deliverPdf(doc, "email");
    const batch = db().batch();
    for (const path of membershipSubject(record).paths) {
      batch.set(db().doc(path), { emailedNumbers: FieldValue.arrayUnion(doc.number) }, { merge: true });
    }
    await batch.commit();
    return true;
  } catch (err) {
    console.warn("[invoices] membership document email failed; will retry", doc.number, err);
    return false;
  }
}

/**
 * A membership payment's documents that should have been emailed and weren't
 * (a failed send, email switched on later): its invoice, then its credit notes.
 */
export async function membershipDocumentsToEmail(stripeInvoiceId: string): Promise<StoredInvoice[]> {
  const record = await getMembershipInvoice(stripeInvoiceId);
  if (!record) return [];
  const numbers = [record.invoiceNumber, ...(record.creditNoteNumbers ?? [])].filter(
    (n): n is string => Boolean(n) && !record.emailedNumbers?.includes(n as string),
  );
  const docs = await Promise.all(numbers.map((n) => getInvoice(n)));
  return docs.filter((d): d is StoredInvoice => Boolean(d));
}

// ---- PDFs ----------------------------------------------------------------------------

function pdfPathFor(doc: InvoiceDocument): string {
  return `invoices/${doc.issueDate.slice(0, 4)}/${doc.number}.pdf`;
}

export async function renderDocument(doc: InvoiceDocument, settings?: InvoiceSettings): Promise<Uint8Array> {
  const s = settings ?? (await getInvoiceSettings());
  const branding = await getBrandingConfig();
  const logoPng = s.design.showLogo ? await loadLogoPng(branding.logo?.imageUrl) : null;
  return renderInvoicePdf(doc, { settings: s, brandName: branding.brandName, logoPng });
}

/**
 * The stored PDF, rendered and stored first if there is none yet.
 *
 * `force` re-renders with the current design, which is refused once the PDF
 * has been delivered: the file the recipient got is the one we keep. A
 * delivered PDF that has gone missing from Storage is rendered again from the
 * record (the content is identical; only the look can differ), and the
 * restore is recorded on the invoice.
 */
export async function ensurePdf(doc: StoredInvoice, force = false): Promise<Uint8Array> {
  if (force && doc.deliveredAt) {
    throw new InvoiceError(
      `${doc.number} was already delivered, so its PDF is locked: the document as sent is the one that is kept.`,
      409,
    );
  }
  const bucket = blobBucket();
  let restoring = false;
  if (doc.pdfPath && !force) {
    try {
      const [bytes] = await bucket.file(doc.pdfPath).download();
      return new Uint8Array(bytes);
    } catch {
      // Gone from Storage: render again below.
      restoring = Boolean(doc.deliveredAt);
    }
  }
  const bytes = await renderDocument(doc);
  const objectPath = pdfPathFor(doc);
  await bucket.file(objectPath).save(Buffer.from(bytes), {
    contentType: "application/pdf",
    resumable: false,
    metadata: { cacheControl: "private, max-age=0" },
  });
  const now = Date.now();
  if (restoring) console.warn(`[invoices] delivered PDF of ${doc.number} was missing; rendered again from the record`);
  await db()
    .doc(`${INVOICES}/${doc.number}`)
    .set(
      { pdfPath: objectPath, renderedAt: now, ...(restoring ? { pdfRestoredAt: FieldValue.arrayUnion(now) } : {}) },
      { merge: true },
    );
  doc.pdfPath = objectPath;
  return bytes;
}

/**
 * The PDF for sending out: the stored file, after recording that it has been
 * delivered (which locks it). Only the first delivery is recorded.
 */
export async function deliverPdf(doc: StoredInvoice, via: DeliveryChannel): Promise<Uint8Array> {
  const bytes = await ensurePdf(doc);
  if (!doc.deliveredAt) {
    const ref = db().doc(`${INVOICES}/${doc.number}`);
    const at = Date.now();
    await db().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (typeof snap.get("deliveredAt") === "number") return;
      tx.set(ref, { deliveredAt: at, deliveredVia: via }, { merge: true });
    });
    doc.deliveredAt = at;
    doc.deliveredVia = via;
  }
  return bytes;
}

export function pdfFileName(doc: Pick<InvoiceDocument, "number" | "type">): string {
  return `${doc.number}.pdf`;
}

// ---- Listing -------------------------------------------------------------------------

export interface InvoiceListQuery {
  /** Inclusive, YYYY-MM-DD. */
  from?: string;
  /** Inclusive, YYYY-MM-DD. */
  to?: string;
  type?: InvoiceDocType;
  limit?: number;
}

export async function listInvoices(q: InvoiceListQuery): Promise<StoredInvoice[]> {
  let query = db().collection(INVOICES).orderBy("issuedAt", "desc") as FirebaseFirestore.Query;
  if (q.from) query = query.where("issuedAt", ">=", Date.parse(`${q.from}T00:00:00Z`) - 14 * 3600_000);
  if (q.to) query = query.where("issuedAt", "<=", Date.parse(`${q.to}T23:59:59Z`) + 14 * 3600_000);
  const snap = await query.limit(Math.min(q.limit ?? 2000, 5000)).get();
  return snap.docs
    .map((d) => toStored(d.data() as Record<string, unknown>))
    .filter((d) => (!q.type || d.type === q.type) && (!q.from || d.issueDate >= q.from) && (!q.to || d.issueDate <= q.to));
}

/** A paid purchase still waiting for its invoice, as the admin's list shows it. */
export interface UninvoicedItem {
  /** A payment id, or a Stripe invoice id (in_…) for a membership. */
  id: string;
  kind: string;
  status: string;
  amount: number;
  currency: string;
  description: string;
  paidAt: number | null;
  refundedAmount: number;
}

/** Paid purchases (and membership payments) in a period that should have, but don't yet have, an invoice. */
export async function listUninvoiced(fromMs: number, toMs: number): Promise<UninvoicedItem[]> {
  const settings = await getInvoiceSettings();
  const snap = await db()
    .collection("payments")
    .where("createdAt", ">=", new Date(fromMs))
    .where("createdAt", "<=", new Date(toMs))
    .orderBy("createdAt", "desc")
    .limit(2000)
    .get();
  const out: UninvoicedItem[] = [];
  for (const doc of snap.docs) {
    const d = doc.data();
    if (d.invoiceNumber || d.testOrder === true) continue;
    if (!["paid", "refunded", "partially_refunded"].includes(String(d.status))) continue;
    if (!kindIsInvoiced(settings, String(d.kind ?? "order"))) continue;
    const payment = await getAdminPayment(doc.id);
    if (payment) {
      out.push({
        id: payment.id,
        kind: payment.kind,
        status: payment.status,
        amount: payment.amount,
        currency: payment.currency,
        description: payment.description,
        paidAt: payment.paidAt,
        refundedAmount: payment.refundedAmount,
      });
    }
  }
  if (kindIsInvoiced(settings, "subscription")) {
    const memberships = await db()
      .collection(MEMBERSHIP_INVOICES)
      .where("createdAt", ">=", new Date(fromMs))
      .where("createdAt", "<=", new Date(toMs))
      .orderBy("createdAt", "desc")
      .limit(2000)
      .get();
    for (const doc of memberships.docs) {
      const m = doc.data() as MembershipInvoiceRecord;
      if (m.invoiceNumber || m.totalMinor <= 0) continue;
      const scale = 10 ** minorDigits(m.currency);
      out.push({
        id: m.id,
        kind: "subscription",
        status: m.status,
        amount: m.totalMinor / scale,
        currency: m.currency,
        description: m.description,
        paidAt: m.paidAt,
        refundedAmount: m.refundedMinor / scale,
      });
    }
    out.sort((a, b) => (b.paidAt ?? 0) - (a.paidAt ?? 0));
  }
  return out;
}

/** Issue invoices for many payments, one after another. Never throws; reports each. */
export async function issueMany(
  paymentIds: string[],
  by: string,
): Promise<{ paymentId: string; number?: string; error?: string }[]> {
  const results: { paymentId: string; number?: string; error?: string }[] = [];
  for (const paymentId of paymentIds.slice(0, 500)) {
    try {
      const inv = await issueInvoiceFor(paymentId, { by });
      results.push({ paymentId, number: inv.number });
    } catch (err) {
      results.push({ paymentId, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return results;
}

/** Whether memberships are invoiced by the app (they then are at payment, always). */
export async function membershipsInvoiced(): Promise<boolean> {
  return kindIsInvoiced(await getInvoiceSettings(), "subscription");
}

/** Whether a newly paid purchase should be invoiced right away (see the automation settings). */
export async function shouldIssueAtPayment(kind: string, buyerHasVatId: boolean): Promise<boolean> {
  const settings = await getInvoiceSettings();
  if (!kindIsInvoiced(settings, kind)) return false;
  return settings.automation.issueAtPayment || (settings.automation.issueAtPaymentForBusiness && buyerHasVatId);
}
