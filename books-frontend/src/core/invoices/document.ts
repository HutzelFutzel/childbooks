/**
 * An issued invoice or credit note, exactly as it was issued.
 *
 * This record IS the invoice in the legal sense: it is written once, when the
 * number is assigned, and never changed afterwards (a mistake is corrected with
 * a credit note and a new invoice, never by editing). The PDF is a rendering of
 * it and can be regenerated at any time, for example after a design change.
 *
 * Amounts are integers in the currency's minor unit (cents), the same unit
 * Stripe reports, so nothing is rounded twice.
 */
import type { InvoiceLanguage, InvoiceNumbering, InvoiceSeller, InvoiceSettings } from "./settings";

export type InvoiceDocType = "invoice" | "creditNote";

/** Why a line carries no or reverse-charged VAT. */
export type InvoiceTaxNote = "reverseCharge" | "smallBusiness" | "notTaxed" | null;

export interface InvoiceBuyer {
  name: string;
  /** Company name, for business buyers. */
  company: string;
  email: string;
  /** Postal address, one line per entry, country last. */
  addressLines: string[];
  /** ISO-3166 alpha-2, or "" when unknown. */
  country: string;
  /** The buyer's VAT id, for business buyers. */
  vatId: string;
}

export interface InvoiceLine {
  description: string;
  /** Smaller text under the description (format, edition, discount note). */
  detail: string;
  quantity: number;
  /** Net price of one unit, after discounts. */
  unitNetMinor: number;
  netMinor: number;
  /** Percent (19 = 19 %), or null when no VAT applies to the line. */
  taxRate: number | null;
  taxMinor: number;
  grossMinor: number;
}

export interface InvoiceTaxRow {
  rate: number;
  netMinor: number;
  taxMinor: number;
}

export interface InvoiceDocument {
  version: 1;
  type: InvoiceDocType;
  /** The full number, e.g. "INV-2026-00042". Also the Firestore doc id. */
  number: string;
  /** The counter this number was drawn from, e.g. "invoice-2026". */
  series: string;
  sequence: number;
  /** Date of issue, YYYY-MM-DD (seller's calendar). */
  issueDate: string;
  issuedAt: number;
  language: InvoiceLanguage;
  currency: string;
  seller: InvoiceSeller;
  /** The small-business exemption applied when this was issued. */
  smallBusiness: boolean;
  buyer: InvoiceBuyer;
  lines: InvoiceLine[];
  taxes: InvoiceTaxRow[];
  totals: { netMinor: number; taxMinor: number; grossMinor: number };
  taxNote: InvoiceTaxNote;
  /** Date of supply (YYYY-MM-DD) when known, else null and `printSupplyNote` is printed. */
  supplyDate: string | null;
  payment: {
    paidAt: number | null;
    /** "Visa •••• 4242", "PayPal", … */
    method: string;
    reference: string;
  };
  refs: {
    paymentId: string;
    /** Purchase kind: order, ebook, sparkPack, … (anything, future kinds included). */
    kind: string;
    ownerUid: string;
    orderId: string | null;
    stripeSessionId: string | null;
    stripePaymentIntentId: string | null;
    /**
     * Memberships: the Stripe Billing invoice this invoices (also `paymentId`,
     * since a membership renewal has no payment record of its own).
     */
    stripeInvoiceId?: string | null;
    /** Credit notes: the invoice they correct. */
    correctsNumber: string | null;
    /** Credit notes: why. */
    reason: string;
  };
  /** An admin's test order or a preview: not a real sale, never counted. */
  test: boolean;
}

// ---- Numbers ---------------------------------------------------------------

/** The counter a new document draws its number from. */
export function invoiceSeries(type: InvoiceDocType, numbering: InvoiceNumbering, year: number): string {
  return numbering.resetYearly ? `${type}-${year}` : type;
}

/** "INV-2026-00042" from the settings, the year and the running number. */
export function formatInvoiceNumber(
  type: InvoiceDocType,
  numbering: InvoiceNumbering,
  year: number,
  sequence: number,
): string {
  const prefix = type === "invoice" ? numbering.invoicePrefix : numbering.creditNotePrefix;
  const running = String(sequence).padStart(numbering.digits, "0");
  return `${prefix}${numbering.includeYear ? `${year}-` : ""}${running}`;
}

// ---- Money -----------------------------------------------------------------

/** Digits after the decimal point for a currency (2 for EUR, 0 for JPY). */
export function currencyDigits(currency: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

export function formatMinor(minor: number, currency: string, language: InvoiceLanguage): string {
  const digits = currencyDigits(currency);
  const major = minor / 10 ** digits;
  try {
    return new Intl.NumberFormat(language === "de" ? "de-DE" : "en-GB", {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(major);
  } catch {
    return `${major.toFixed(digits)} ${currency}`;
  }
}

export function formatRate(rate: number | null, language: InvoiceLanguage): string {
  if (rate == null) return "–";
  const text = new Intl.NumberFormat(language === "de" ? "de-DE" : "en-GB", { maximumFractionDigits: 2 }).format(rate);
  return `${text} %`;
}

export function formatInvoiceDate(isoDate: string, language: InvoiceLanguage): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  return new Intl.DateTimeFormat(language === "de" ? "de-DE" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Today's date (or `at`'s) as YYYY-MM-DD in the given IANA time zone. */
export function isoDateIn(timeZone: string, at: number = Date.now()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
      new Date(at),
    );
  } catch {
    return new Date(at).toISOString().slice(0, 10);
  }
}

/** Group lines into the per-rate VAT summary the law asks for. */
export function summarizeTaxes(lines: InvoiceLine[]): InvoiceTaxRow[] {
  const byRate = new Map<number, InvoiceTaxRow>();
  for (const line of lines) {
    const rate = line.taxRate ?? 0;
    const row = byRate.get(rate) ?? { rate, netMinor: 0, taxMinor: 0 };
    row.netMinor += line.netMinor;
    row.taxMinor += line.taxMinor;
    byRate.set(rate, row);
  }
  return [...byRate.values()].sort((a, b) => b.rate - a.rate);
}

export function sumTotals(lines: InvoiceLine[]): InvoiceDocument["totals"] {
  return lines.reduce(
    (t, l) => ({ netMinor: t.netMinor + l.netMinor, taxMinor: t.taxMinor + l.taxMinor, grossMinor: t.grossMinor + l.grossMinor }),
    { netMinor: 0, taxMinor: 0, grossMinor: 0 },
  );
}

// ---- Sample (admin preview) -------------------------------------------------

/**
 * A realistic invoice for the admin preview: a print order with a discount and
 * shipping, in the chosen language. Uses the CURRENT settings for the seller,
 * so the preview shows exactly what a real invoice would.
 */
export function sampleInvoiceDocument(
  settings: InvoiceSettings,
  type: InvoiceDocType,
  language: InvoiceLanguage,
): InvoiceDocument {
  const year = new Date().getFullYear();
  const issueDate = isoDateIn("Europe/Berlin");
  const taxRate = settings.tax.smallBusiness ? null : 7;
  const line = (
    description: string,
    detail: string,
    quantity: number,
    unitGrossMinor: number,
  ): InvoiceLine => {
    const gross = unitGrossMinor * quantity;
    const net = taxRate ? Math.round(gross / (1 + taxRate / 100)) : gross;
    return {
      description,
      detail,
      quantity,
      unitNetMinor: Math.round(net / quantity),
      netMinor: net,
      taxRate,
      taxMinor: gross - net,
      grossMinor: gross,
    };
  };
  const de = language === "de";
  let lines = [
    line(
      de ? "Hardcover-Bilderbuch – „Mila und der Mondfuchs“" : "Hardcover picture book – “Mila and the Moon Fox”",
      de ? "21 × 21 cm · 32 Seiten · Rabatt −5,00 € enthalten" : "21 × 21 cm · 32 pages · includes −€5.00 discount",
      2,
      2990,
    ),
    line(de ? "Digitale Ausgabe (PDF)" : "Digital edition (PDF)", de ? "Mila und der Mondfuchs" : "Mila and the Moon Fox", 1, 799),
    line(settings.texts[language].labels.shipping, de ? "Standardversand, Deutschland" : "Standard, Germany", 1, 495),
  ];
  if (type === "creditNote") {
    lines = lines.map((l) => ({
      ...l,
      unitNetMinor: -l.unitNetMinor,
      netMinor: -l.netMinor,
      taxMinor: -l.taxMinor,
      grossMinor: -l.grossMinor,
    }));
  }
  const seq = type === "invoice" ? 42 : 7;
  return {
    version: 1,
    type,
    number: formatInvoiceNumber(type, settings.numbering, year, seq),
    series: invoiceSeries(type, settings.numbering, year),
    sequence: seq,
    issueDate,
    issuedAt: Date.now(),
    language,
    currency: "EUR",
    seller: settings.seller,
    smallBusiness: settings.tax.smallBusiness,
    buyer: {
      name: "Anna Beispiel",
      company: "",
      email: "anna@example.com",
      addressLines: ["Lindenstraße 12", "10115 Berlin", de ? "Deutschland" : "Germany"],
      country: "DE",
      vatId: "",
    },
    lines,
    taxes: summarizeTaxes(lines),
    totals: sumTotals(lines),
    taxNote: settings.tax.smallBusiness ? "smallBusiness" : null,
    supplyDate: null,
    payment: { paidAt: Date.now(), method: "Visa •••• 4242", reference: "pi_3QxSample0042" },
    refs: {
      paymentId: "sample",
      kind: "order",
      ownerUid: "",
      orderId: "1234567",
      stripeSessionId: null,
      stripePaymentIntentId: null,
      correctsNumber: type === "creditNote" ? formatInvoiceNumber("invoice", settings.numbering, year, 42) : null,
      reason: type === "creditNote" ? (de ? "Die Bestellung wurde erstattet." : "The order was refunded.") : "",
    },
    test: true,
  };
}
