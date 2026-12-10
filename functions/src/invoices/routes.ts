/**
 * Admin routes of the invoice register (Admin → Commerce & Orders → Invoices).
 * Every route is gated on `analysis.invoices` by `permissions.ts`: reading
 * (list, PDFs, preview, export) needs read, anything that issues or changes
 * something needs write.
 */
import express, { type Express, type Response } from "express";
import { zipSync, strToU8 } from "fflate";
import type { AuthedRequest } from "../auth";
import { getAdminPayment } from "../payments";
import {
  INVOICE_LANGUAGES,
  normalizeInvoiceSettings,
  missingSellerFields,
  type InvoiceLanguage,
} from "../../../books-frontend/src/core/invoices/settings";
import {
  currencyDigits,
  sampleInvoiceDocument,
  type InvoiceDocType,
  type InvoiceDocument,
} from "../../../books-frontend/src/core/invoices/document";
import { buildInvoiceDraft, buildMembershipInvoiceDraft } from "./build";
import {
  correctInvoice,
  counterStates,
  deliverPdf,
  ensurePdf,
  getInvoice,
  getInvoiceSettings,
  InvoiceError,
  issueCreditNote,
  issueMany,
  listInvoices,
  getMembershipInvoice,
  listUninvoiced,
  pdfFileName,
  renderDocument,
  saveInvoiceSettings,
  setCounterNext,
  type StoredInvoice,
} from "./store";

const json = express.json({ limit: "1mb" });

/** Purchase kinds the app sells today. Any other kind is invoiced the same way. */
const KNOWN_KINDS = [
  { id: "order", label: "Print books" },
  { id: "ebook", label: "Digital editions" },
  { id: "sparkPack", label: "Spark packs" },
  { id: "sparkGift", label: "Spark gifts" },
  { id: "subscription", label: "Memberships (first payment and every renewal)" },
];

function fail(res: Response, err: unknown): void {
  if (err instanceof InvoiceError) {
    res.status(err.status).json({ error: { message: err.message } });
    return;
  }
  console.error("[invoices] admin route failed", err);
  res.status(500).json({ error: { message: (err as Error)?.message ?? "Request failed." } });
}

function sendPdf(res: Response, bytes: Uint8Array, fileName: string, inline = false): void {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="${fileName.replace(/[^\w.-]+/g, "_")}"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(Buffer.from(bytes));
}

function isoDay(v: unknown): string | undefined {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;
}

/** What the register table needs; the full document is one click away. */
function summary(d: StoredInvoice) {
  return {
    number: d.number,
    type: d.type,
    issueDate: d.issueDate,
    issuedAt: d.issuedAt,
    buyerName: d.buyer.company || d.buyer.name,
    buyerEmail: d.buyer.email,
    buyerCountry: d.buyer.country,
    buyerVatId: d.buyer.vatId,
    currency: d.currency,
    netMinor: d.totals.netMinor,
    taxMinor: d.totals.taxMinor,
    grossMinor: d.totals.grossMinor,
    creditedMinor: d.creditedMinor,
    creditNotes: d.creditNotes,
    correctedBy: d.correctedBy,
    correctsNumber: d.refs.correctsNumber,
    paymentId: d.refs.paymentId,
    kind: d.refs.kind,
    orderId: d.refs.orderId,
    language: d.language,
    taxNote: d.taxNote,
    issuedBy: d.issuedBy,
    hasPdf: Boolean(d.pdfPath),
    deliveredAt: d.deliveredAt,
    deliveredVia: d.deliveredVia,
    test: d.test,
  };
}

// ---- Export ----------------------------------------------------------------

function major(minor: number, currency: string): string {
  return (minor / 10 ** currencyDigits(currency)).toFixed(currencyDigits(currency));
}

function csvCell(v: unknown): string {
  const s = v == null ? "" : String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function csv(rows: unknown[][]): string {
  // BOM so Excel opens UTF-8 (umlauts) correctly.
  return "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** The invoice journal: one row per document, ready for bookkeeping. */
function journalCsv(docs: StoredInvoice[]): string {
  const header = [
    "number",
    "type",
    "issue_date",
    "supply_date",
    "buyer_name",
    "buyer_company",
    "buyer_email",
    "buyer_country",
    "buyer_vat_id",
    "currency",
    "net",
    "vat",
    "gross",
    "vat_breakdown",
    "tax_note",
    "corrects",
    "credited",
    "corrected_by",
    "payment_id",
    "kind",
    "order_id",
    "payment_reference",
    "payment_method",
    "issued_by",
  ];
  const rows = docs.map((d) => [
    d.number,
    d.type,
    d.issueDate,
    d.supplyDate ?? "",
    d.buyer.name,
    d.buyer.company,
    d.buyer.email,
    d.buyer.country,
    d.buyer.vatId,
    d.currency,
    major(d.totals.netMinor, d.currency),
    major(d.totals.taxMinor, d.currency),
    major(d.totals.grossMinor, d.currency),
    d.taxes.map((t) => `${t.rate}%:${major(t.netMinor, d.currency)}/${major(t.taxMinor, d.currency)}`).join(" "),
    d.taxNote ?? "",
    d.refs.correctsNumber ?? "",
    major(d.creditedMinor, d.currency),
    d.correctedBy ?? "",
    d.refs.paymentId,
    d.refs.kind,
    d.refs.orderId ?? "",
    d.payment.reference,
    d.payment.method,
    d.issuedBy,
  ]);
  return csv([header, ...rows]);
}

/** VAT per currency, buyer country and rate: what a VAT / OSS return asks for. */
function vatSummaryCsv(docs: StoredInvoice[]): string {
  const groups = new Map<string, { currency: string; country: string; rate: number; net: number; tax: number; count: number }>();
  for (const d of docs) {
    for (const t of d.taxes) {
      const key = `${d.currency}|${d.buyer.country}|${t.rate}`;
      const g = groups.get(key) ?? { currency: d.currency, country: d.buyer.country, rate: t.rate, net: 0, tax: 0, count: 0 };
      g.net += t.netMinor;
      g.tax += t.taxMinor;
      g.count += 1;
      groups.set(key, g);
    }
  }
  const rows = [...groups.values()]
    .sort((a, b) => a.currency.localeCompare(b.currency) || a.country.localeCompare(b.country) || b.rate - a.rate)
    .map((g) => [g.currency, g.country || "?", g.rate, major(g.net, g.currency), major(g.tax, g.currency), g.count]);
  return csv([["currency", "buyer_country", "vat_rate", "net", "vat", "documents"], ...rows]);
}

// ---- Routes ----------------------------------------------------------------

export function registerInvoiceAdminRoutes(app: Express): void {
  // Settings + numbering state + what's still missing for a valid invoice.
  app.get("/admin/invoices/settings", async (_req, res) => {
    try {
      const settings = await getInvoiceSettings();
      res.json({
        settings,
        counters: await counterStates(settings),
        missing: missingSellerFields(settings),
        kinds: KNOWN_KINDS,
      });
    } catch (err) {
      fail(res, err);
    }
  });

  app.put("/admin/invoices/settings", json, async (req, res) => {
    try {
      const settings = await saveInvoiceSettings(req.body?.settings ?? req.body);
      res.json({ settings, counters: await counterStates(settings), missing: missingSellerFields(settings) });
    } catch (err) {
      fail(res, err);
    }
  });

  app.post("/admin/invoices/counters", json, async (req, res) => {
    try {
      const { series, next } = (req.body ?? {}) as { series?: string; next?: number };
      await setCounterNext(String(series ?? ""), Number(next));
      res.json({ counters: await counterStates(await getInvoiceSettings()) });
    } catch (err) {
      fail(res, err);
    }
  });

  /**
   * Live preview with UNSAVED settings. Renders the sample invoice, or a real
   * paid purchase (`paymentId`) as it would be invoiced, without issuing
   * anything or using a number.
   */
  app.post("/admin/invoices/preview", json, async (req, res) => {
    try {
      const body = (req.body ?? {}) as { settings?: unknown; type?: string; language?: string; paymentId?: string };
      const settings = normalizeInvoiceSettings(body.settings ?? (await getInvoiceSettings()));
      const type: InvoiceDocType = body.type === "creditNote" ? "creditNote" : "invoice";
      const language: InvoiceLanguage = (INVOICE_LANGUAGES as readonly string[]).includes(String(body.language))
        ? (body.language as InvoiceLanguage)
        : settings.defaultLanguage;
      let doc: InvoiceDocument = sampleInvoiceDocument(settings, type, language);
      if (body.paymentId?.startsWith("in_")) {
        const record = await getMembershipInvoice(body.paymentId);
        if (!record) throw new InvoiceError("Membership payment not found.", 404);
        const draft = await buildMembershipInvoiceDraft(record, settings);
        doc = { ...doc, ...draft, type, language, number: doc.number, test: true };
      } else if (body.paymentId) {
        const payment = await getAdminPayment(body.paymentId);
        if (!payment) throw new InvoiceError("Payment not found.", 404);
        const draft = await buildInvoiceDraft(payment, settings);
        doc = { ...doc, ...draft, type, language, number: doc.number, test: true };
      }
      sendPdf(res, await renderDocument(doc, settings), "preview.pdf", true);
    } catch (err) {
      fail(res, err);
    }
  });

  // Paid purchases in a period that don't have their invoice yet.
  app.get("/admin/invoices/uninvoiced", async (req, res) => {
    try {
      const from = isoDay(req.query.from) ?? new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
      const to = isoDay(req.query.to) ?? new Date().toISOString().slice(0, 10);
      const payments = await listUninvoiced(Date.parse(`${from}T00:00:00Z`), Date.parse(`${to}T23:59:59Z`));
      res.json({ payments });
    } catch (err) {
      fail(res, err);
    }
  });

  // Issue invoices for chosen payments (batch). Body: { paymentIds: string[] }.
  app.post("/admin/invoices/issue", json, async (req: AuthedRequest, res) => {
    try {
      const ids = Array.isArray(req.body?.paymentIds)
        ? (req.body.paymentIds as unknown[]).filter((x): x is string => typeof x === "string")
        : [];
      if (!ids.length) throw new InvoiceError("Choose at least one payment.");
      res.json({ results: await issueMany(ids, `admin:${req.uid ?? ""}`) });
    } catch (err) {
      fail(res, err);
    }
  });

  /**
   * Download many documents as one ZIP: the PDFs plus the journal and a VAT
   * summary as CSV. Body: { numbers?: string[] } or { from, to, type? }.
   */
  app.post("/admin/invoices/export", json, async (req, res) => {
    try {
      const body = (req.body ?? {}) as { numbers?: unknown; from?: unknown; to?: unknown; type?: unknown; pdfs?: unknown };
      let docs: StoredInvoice[];
      if (Array.isArray(body.numbers) && body.numbers.length) {
        const numbers = body.numbers.filter((n): n is string => typeof n === "string").slice(0, 3000);
        docs = (await Promise.all(numbers.map((n) => getInvoice(n)))).filter((d): d is StoredInvoice => Boolean(d));
      } else {
        docs = await listInvoices({
          from: isoDay(body.from),
          to: isoDay(body.to),
          type: body.type === "invoice" || body.type === "creditNote" ? body.type : undefined,
          limit: 3000,
        });
      }
      docs.sort((a, b) => a.issuedAt - b.issuedAt);
      const files: Record<string, Uint8Array> = {
        "journal.csv": strToU8(journalCsv(docs)),
        "vat-summary.csv": strToU8(vatSummaryCsv(docs)),
      };
      if (body.pdfs !== false) {
        for (const d of docs) {
          const folder = d.type === "invoice" ? "invoices" : "credit-notes";
          // Handing PDFs to bookkeeping delivers them: they're locked from now on.
          files[`${folder}/${pdfFileName(d)}`] = await deliverPdf(d, "export");
        }
      }
      // PDFs are already compressed; store them as they are.
      const zip = zipSync(files, { level: 0 });
      const name = `invoices-${isoDay(body.from) ?? "all"}-${isoDay(body.to) ?? new Date().toISOString().slice(0, 10)}.zip`;
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
      res.setHeader("Cache-Control", "private, no-store");
      res.send(Buffer.from(zip));
    } catch (err) {
      fail(res, err);
    }
  });

  // The register.
  app.get("/admin/invoices", async (req, res) => {
    try {
      const docs = await listInvoices({
        from: isoDay(req.query.from),
        to: isoDay(req.query.to),
        type: req.query.type === "invoice" || req.query.type === "creditNote" ? req.query.type : undefined,
      });
      res.json({ invoices: docs.map(summary) });
    } catch (err) {
      fail(res, err);
    }
  });

  app.get("/admin/invoices/:number", async (req, res) => {
    try {
      const doc = await getInvoice(req.params.number);
      if (!doc) throw new InvoiceError("Invoice not found.", 404);
      res.json({ invoice: doc });
    } catch (err) {
      fail(res, err);
    }
  });

  app.get("/admin/invoices/:number/pdf", async (req, res) => {
    try {
      const doc = await getInvoice(req.params.number);
      if (!doc) throw new InvoiceError("Invoice not found.", 404);
      // Viewing in the admin doesn't deliver; downloading (to send it on) does.
      const bytes = req.query.download === "1" ? await deliverPdf(doc, "admin") : await ensurePdf(doc);
      sendPdf(res, bytes, pdfFileName(doc), req.query.inline === "1");
    } catch (err) {
      fail(res, err);
    }
  });

  // Render the stored PDF again with the current design. The invoice data
  // (numbers, amounts, addresses) is never changed by this, and a PDF that has
  // been delivered is locked (409).
  app.post("/admin/invoices/:number/rerender", async (req, res) => {
    try {
      const doc = await getInvoice(req.params.number);
      if (!doc) throw new InvoiceError("Invoice not found.", 404);
      await ensurePdf(doc, true);
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });

  // Body: { amountMinor?: number, reason: string }. No amount: credit what's left.
  app.post("/admin/invoices/:number/credit-note", json, async (req: AuthedRequest, res) => {
    try {
      const { amountMinor, reason } = (req.body ?? {}) as { amountMinor?: number; reason?: string };
      const doc = await issueCreditNote(String(req.params.number), {
        amountMinor: typeof amountMinor === "number" ? amountMinor : undefined,
        reason: String(reason ?? "").trim(),
        by: `admin:${req.uid ?? ""}`,
      });
      res.json({ invoice: summary(doc) });
    } catch (err) {
      fail(res, err);
    }
  });

  // Body: { buyer: Partial<InvoiceBuyer>, reason: string }.
  app.post("/admin/invoices/:number/correct", json, async (req: AuthedRequest, res) => {
    try {
      const { buyer, reason } = (req.body ?? {}) as { buyer?: Record<string, unknown>; reason?: string };
      const out = await correctInvoice(String(req.params.number), {
        buyer: (buyer ?? {}) as never,
        reason: String(reason ?? "").trim(),
        by: `admin:${req.uid ?? ""}`,
      });
      res.json({ creditNote: summary(out.creditNote), invoice: summary(out.invoice) });
    } catch (err) {
      fail(res, err);
    }
  });

  // Issue (or fetch) the invoice of one payment from the Payments screen.
  app.post("/admin/invoices/for-payment/:paymentId", async (req: AuthedRequest, res) => {
    try {
      const [result] = await issueMany([String(req.params.paymentId)], `admin:${req.uid ?? ""}`);
      if (result.error) throw new InvoiceError(result.error, 409);
      const doc = await getInvoice(result.number!);
      res.json({ invoice: doc ? summary(doc) : null });
    } catch (err) {
      fail(res, err);
    }
  });
}
