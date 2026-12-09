/**
 * Invoice settings: everything an admin controls about the invoices we issue
 * ourselves (Admin → Commerce & Orders → Invoices).
 *
 * Pure data + pure functions, shared by the backend (which issues and renders
 * invoices) and the admin dashboard (which edits these settings next to a live
 * preview). Stored admin-only at `adminSettings/invoices`, since it holds the
 * company's tax ids.
 *
 * Nothing here is tied to a product. The invoice lines come from what Stripe
 * Checkout charged, so a new product sold through Checkout is invoiced with no
 * change here. The only per-product knob is {@link InvoiceAutomation.excludedKinds},
 * which lists the purchase kinds that should NOT get our invoice.
 */

export const INVOICE_LANGUAGES = ["en", "de"] as const;
export type InvoiceLanguage = (typeof INVOICE_LANGUAGES)[number];

export const INVOICE_LANGUAGE_LABELS: Record<InvoiceLanguage, string> = {
  en: "English",
  de: "Deutsch",
};

/** The business that issues the invoice, exactly as it must appear on it. */
export interface InvoiceSeller {
  /** Legal name, e.g. "Childbook Studio GmbH". */
  legalName: string;
  /** Trading/brand name shown large in the header; falls back to the legal name. */
  tradingName: string;
  street: string;
  addressLine2: string;
  postalCode: string;
  city: string;
  region: string;
  /** ISO-3166 alpha-2. */
  country: string;
  /** VAT identification number (e.g. DE123456789). */
  vatId: string;
  /** National tax number (e.g. German Steuernummer), shown when set. */
  taxNumber: string;
  email: string;
  phone: string;
  website: string;
  /** Commercial register court, e.g. "Amtsgericht München". */
  registerCourt: string;
  /** Register number, e.g. "HRB 123456". */
  registerNumber: string;
  /** Managing directors / owners, comma separated. */
  managingDirectors: string;
}

export interface InvoiceNumbering {
  /** Prefix of invoice numbers, e.g. "INV-". */
  invoicePrefix: string;
  /** Prefix of credit-note numbers, e.g. "CN-". */
  creditNotePrefix: string;
  /** Put the year into the number ("INV-2026-00001"). */
  includeYear: boolean;
  /** Start counting from 1 again every calendar year (needs `includeYear` to stay unique). */
  resetYearly: boolean;
  /** Zero-padding of the running number. */
  digits: number;
}

export interface InvoiceTaxSettings {
  /**
   * Small-business exemption (e.g. Germany §19 UStG): no VAT is shown and the
   * exemption note is printed. Only correct when no VAT is charged at checkout.
   */
  smallBusiness: boolean;
  /** Let buyers enter a VAT id at checkout ("I'm buying as a business"). */
  collectTaxIds: boolean;
}

export interface InvoiceAutomation {
  /** Issue our own invoices at all (off: the buyer only gets Stripe's receipt). */
  enabled: boolean;
  /** Issue the invoice as soon as a payment succeeds, instead of on first download. */
  issueAtPayment: boolean;
  /**
   * Always issue at payment when the buyer gave a VAT id. Business buyers are
   * owed an invoice (Germany: within 6 months), whether or not they ask.
   */
  issueAtPaymentForBusiness: boolean;
  /** Issue a credit note automatically when an invoiced payment is refunded. */
  autoCreditNotes: boolean;
  /**
   * Purchase kinds that get NO invoice from us. Anything not listed is
   * invoiced, so a new product kind is covered by default. Memberships
   * ("subscription") are invoiced from Stripe's paid membership invoices.
   */
  excludedKinds: string[];
}

export type InvoiceHeadingFont = "serif" | "sans";
export type InvoicePaper = "A4" | "Letter";

export interface InvoiceDesign {
  /** Accent colour for the header band, headings and totals (hex). */
  accentColor: string;
  /** Main text colour (hex). */
  inkColor: string;
  /** Show the brand logo from Marketing → Branding in the header. */
  showLogo: boolean;
  /** Typeface of the title and headings. Body text is always Inter. */
  headingFont: InvoiceHeadingFont;
  paper: InvoicePaper;
  /** The round "Paid" stamp next to the totals. */
  showPaidStamp: boolean;
  /** Soft decorative shapes in the header corner. */
  showDecorations: boolean;
  /** Light zebra striping on the line items. */
  stripedRows: boolean;
}

/** Every fixed label printed on the invoice; editable per language. */
export const INVOICE_LABEL_KEYS = [
  "invoiceNumber",
  "creditNoteNumber",
  "issueDate",
  "supplyDate",
  "billedTo",
  "from",
  "description",
  "quantity",
  "unitPrice",
  "taxRate",
  "amount",
  "subtotal",
  "taxLine",
  "total",
  "totalCredit",
  "paid",
  "credited",
  "page",
  "vatId",
  "taxNumber",
  "paymentReference",
  "orderReference",
  "correctsInvoice",
  "shipping",
  "discount",
  "register",
  "managingDirectors",
  "taxSummary",
  "net",
  "refund",
] as const;
export type InvoiceLabelKey = (typeof INVOICE_LABEL_KEYS)[number];

/** What each label is for, shown next to its field in the admin. */
export const INVOICE_LABEL_HINTS: Record<InvoiceLabelKey, string> = {
  invoiceNumber: "Next to the invoice number",
  creditNoteNumber: "Next to the credit-note number",
  issueDate: "Date the invoice was issued",
  supplyDate: "Date of supply / delivery",
  billedTo: "Heading over the buyer's address",
  from: "Heading over your address",
  description: "Line items: description column",
  quantity: "Line items: quantity column",
  unitPrice: "Line items: unit price column",
  taxRate: "Line items: VAT rate column",
  amount: "Line items: amount column",
  subtotal: "Totals: net subtotal",
  taxLine: "Totals: VAT row. {rate} is replaced by the rate",
  total: "Totals: grand total",
  totalCredit: "Credit notes: grand total",
  paid: "Text of the round stamp on invoices",
  credited: "Text of the round stamp on credit notes",
  page: "Page footer. {page} and {pages} are replaced",
  vatId: "Before VAT ids",
  taxNumber: "Before the tax number",
  paymentReference: "Before the payment reference",
  orderReference: "Before the order number",
  correctsInvoice: "Credit notes: before the original invoice number",
  shipping: "Name of the shipping line",
  discount: "Before a discount under a line",
  register: "Footer: commercial register",
  managingDirectors: "Footer: managing directors",
  taxSummary: "Heading of the VAT breakdown",
  net: "VAT breakdown: net column",
  refund: "Credit notes: line for a partial refund",
};

/** All free text of one language. Placeholders: {customerName}, {number}, {date}, {brand}, {originalNumber}, {reason}. */
export interface InvoiceTexts {
  invoiceTitle: string;
  creditNoteTitle: string;
  /** Short paragraph under the title on invoices. */
  intro: string;
  /** Short paragraph under the title on credit notes. */
  creditNoteIntro: string;
  /** Closing line under the totals. */
  closing: string;
  /** "Paid on {date} via {method}." */
  paymentNote: string;
  /** Printed when a print book's delivery date isn't known yet. */
  printSupplyNote: string;
  smallBusinessNote: string;
  reverseChargeNote: string;
  /** Tax not charged for another reason (outside the scope of EU VAT, etc.). */
  notTaxedNote: string;
  /** Optional extra line in the footer (bank details, a motto, anything). */
  footerNote: string;
  labels: Record<InvoiceLabelKey, string>;
}

export interface InvoiceSettings {
  /**
   * 2: memberships are invoiced by us. Settings saved before (version 1) had
   * them excluded by default because Stripe invoiced them; reading such a
   * document drops that exclusion once.
   */
  version: 2;
  seller: InvoiceSeller;
  numbering: InvoiceNumbering;
  tax: InvoiceTaxSettings;
  automation: InvoiceAutomation;
  design: InvoiceDesign;
  /** IANA time zone the issue date is counted in (your business's calendar). */
  timeZone: string;
  /** Language used when the buyer's country isn't in {@link countryLanguages}. */
  defaultLanguage: InvoiceLanguage;
  /** Buyer country (ISO-2) → invoice language. */
  countryLanguages: Record<string, InvoiceLanguage>;
  texts: Record<InvoiceLanguage, InvoiceTexts>;
  updatedAt: number | null;
}

const EN_LABELS: Record<InvoiceLabelKey, string> = {
  invoiceNumber: "Invoice no.",
  creditNoteNumber: "Credit note no.",
  issueDate: "Date of issue",
  supplyDate: "Date of supply",
  billedTo: "Billed to",
  from: "From",
  description: "Description",
  quantity: "Qty",
  unitPrice: "Unit price",
  taxRate: "VAT",
  amount: "Amount",
  subtotal: "Subtotal (net)",
  taxLine: "VAT {rate}",
  total: "Total",
  totalCredit: "Total credited",
  paid: "Paid",
  credited: "Credited",
  page: "Page {page} of {pages}",
  vatId: "VAT ID",
  taxNumber: "Tax no.",
  paymentReference: "Payment ref.",
  orderReference: "Order",
  correctsInvoice: "Corrects invoice",
  shipping: "Shipping & handling",
  discount: "Discount",
  register: "Register",
  managingDirectors: "Managing directors",
  taxSummary: "VAT summary",
  net: "Net",
  refund: "Refund",
};

const DE_LABELS: Record<InvoiceLabelKey, string> = {
  invoiceNumber: "Rechnungsnr.",
  creditNoteNumber: "Gutschriftnr.",
  issueDate: "Rechnungsdatum",
  supplyDate: "Leistungsdatum",
  billedTo: "Rechnung an",
  from: "Von",
  description: "Beschreibung",
  quantity: "Menge",
  unitPrice: "Einzelpreis",
  taxRate: "USt.",
  amount: "Betrag",
  subtotal: "Zwischensumme (netto)",
  taxLine: "USt. {rate}",
  total: "Gesamtbetrag",
  totalCredit: "Gutgeschrieben",
  paid: "Bezahlt",
  credited: "Erstattet",
  page: "Seite {page} von {pages}",
  vatId: "USt-IdNr.",
  taxNumber: "Steuernr.",
  paymentReference: "Zahlungsreferenz",
  orderReference: "Bestellung",
  correctsInvoice: "Korrektur zu Rechnung",
  shipping: "Versand",
  discount: "Rabatt",
  register: "Handelsregister",
  managingDirectors: "Geschäftsführung",
  taxSummary: "Umsatzsteuer",
  net: "Netto",
  refund: "Erstattung",
};

export function defaultInvoiceTexts(language: InvoiceLanguage): InvoiceTexts {
  if (language === "de") {
    return {
      invoiceTitle: "Rechnung",
      creditNoteTitle: "Gutschrift",
      intro: "Hallo {customerName}, vielen Dank für deinen Einkauf bei {brand}. Hier ist deine Rechnung.",
      creditNoteIntro: "Diese Gutschrift korrigiert Rechnung {originalNumber}. {reason}",
      closing: "Danke, dass du deine Geschichten mit uns zum Leben erweckst.",
      paymentNote: "Bezahlt am {date} per {method}.",
      printSupplyNote: "Das Leistungsdatum entspricht dem Versanddatum aus deiner Versandbestätigung.",
      smallBusinessNote: "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.",
      reverseChargeNote: "Steuerschuldnerschaft des Leistungsempfängers (Reverse Charge).",
      notTaxedNote: "Nicht im Inland steuerbare Leistung.",
      footerNote: "",
      labels: { ...DE_LABELS },
    };
  }
  return {
    invoiceTitle: "Invoice",
    creditNoteTitle: "Credit note",
    intro: "Hi {customerName}, thank you for your purchase at {brand}. Here is your invoice.",
    creditNoteIntro: "This credit note corrects invoice {originalNumber}. {reason}",
    closing: "Thank you for bringing your stories to life with us.",
    paymentNote: "Paid on {date} via {method}.",
    printSupplyNote: "The date of supply is the shipping date stated in your shipping confirmation.",
    smallBusinessNote: "No VAT is charged under the small-business exemption.",
    reverseChargeNote: "Reverse charge: VAT is payable by the recipient.",
    notTaxedNote: "Not subject to VAT in the seller's country.",
    footerNote: "",
    labels: { ...EN_LABELS },
  };
}

export function createDefaultInvoiceSettings(): InvoiceSettings {
  return {
    version: 2,
    seller: {
      legalName: "",
      tradingName: "",
      street: "",
      addressLine2: "",
      postalCode: "",
      city: "",
      region: "",
      country: "DE",
      vatId: "",
      taxNumber: "",
      email: "",
      phone: "",
      website: "",
      registerCourt: "",
      registerNumber: "",
      managingDirectors: "",
    },
    numbering: {
      invoicePrefix: "INV-",
      creditNotePrefix: "CN-",
      includeYear: true,
      resetYearly: true,
      digits: 5,
    },
    tax: { smallBusiness: false, collectTaxIds: false },
    automation: {
      enabled: true,
      issueAtPayment: false,
      issueAtPaymentForBusiness: true,
      autoCreditNotes: true,
      excludedKinds: [],
    },
    design: {
      accentColor: "#f96a4d",
      inkColor: "#1f2430",
      showLogo: true,
      headingFont: "serif",
      paper: "A4",
      showPaidStamp: true,
      showDecorations: true,
      stripedRows: true,
    },
    timeZone: "Europe/Berlin",
    defaultLanguage: "en",
    countryLanguages: { DE: "de", AT: "de", CH: "de", LI: "de", LU: "de" },
    texts: { en: defaultInvoiceTexts("en"), de: defaultInvoiceTexts("de") },
    updatedAt: null,
  };
}

// ---- Normalization ---------------------------------------------------------

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
function str(v: unknown, fallback: string, max = 400): string {
  return typeof v === "string" ? v.slice(0, max) : fallback;
}
function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}
function hex(v: unknown, fallback: string): string {
  return typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : fallback;
}
function isLanguage(v: unknown): v is InvoiceLanguage {
  return typeof v === "string" && (INVOICE_LANGUAGES as readonly string[]).includes(v);
}

/** Fill defaults and clamp every field. Accepts anything; never throws. */
export function normalizeInvoiceSettings(input: unknown): InvoiceSettings {
  const d = createDefaultInvoiceSettings();
  const raw = obj(input);

  const s = obj(raw.seller);
  const seller = Object.fromEntries(
    (Object.keys(d.seller) as (keyof InvoiceSeller)[]).map((k) => [k, str(s[k], d.seller[k]).trim()]),
  ) as unknown as InvoiceSeller;
  seller.country = (seller.country || d.seller.country).toUpperCase().slice(0, 2);

  const n = obj(raw.numbering);
  const digits = typeof n.digits === "number" && Number.isFinite(n.digits) ? Math.round(n.digits) : d.numbering.digits;
  const numbering: InvoiceNumbering = {
    // No slashes: the number is also the document id of the invoice record.
    invoicePrefix: str(n.invoicePrefix, d.numbering.invoicePrefix, 20).replace(/[/\\\s]+/g, "-"),
    creditNotePrefix: str(n.creditNotePrefix, d.numbering.creditNotePrefix, 20).replace(/[/\\\s]+/g, "-"),
    includeYear: bool(n.includeYear, d.numbering.includeYear),
    resetYearly: bool(n.resetYearly, d.numbering.resetYearly),
    digits: Math.min(10, Math.max(1, digits)),
  };
  // A yearly reset without the year in the number would hand out INV-00001 twice.
  if (!numbering.includeYear) numbering.resetYearly = false;
  // The two series must never be able to produce the same number.
  if (numbering.creditNotePrefix === numbering.invoicePrefix) {
    numbering.creditNotePrefix = numbering.invoicePrefix + "CN-";
  }

  const t = obj(raw.tax);
  const tax: InvoiceTaxSettings = {
    smallBusiness: bool(t.smallBusiness, d.tax.smallBusiness),
    collectTaxIds: bool(t.collectTaxIds, d.tax.collectTaxIds),
  };

  const a = obj(raw.automation);
  const automation: InvoiceAutomation = {
    enabled: bool(a.enabled, d.automation.enabled),
    issueAtPayment: bool(a.issueAtPayment, d.automation.issueAtPayment),
    issueAtPaymentForBusiness: bool(a.issueAtPaymentForBusiness, d.automation.issueAtPaymentForBusiness),
    autoCreditNotes: bool(a.autoCreditNotes, d.automation.autoCreditNotes),
    excludedKinds: Array.isArray(a.excludedKinds)
      ? [
          ...new Set(
            a.excludedKinds.filter(
              (k): k is string =>
                typeof k === "string" &&
                k.length < 40 &&
                // Version 1 excluded memberships by default (Stripe invoiced them).
                !(k === "subscription" && raw.version !== 2),
            ),
          ),
        ]
      : d.automation.excludedKinds,
  };

  const g = obj(raw.design);
  const design: InvoiceDesign = {
    accentColor: hex(g.accentColor, d.design.accentColor),
    inkColor: hex(g.inkColor, d.design.inkColor),
    showLogo: bool(g.showLogo, d.design.showLogo),
    headingFont: g.headingFont === "sans" ? "sans" : "serif",
    paper: g.paper === "Letter" ? "Letter" : "A4",
    showPaidStamp: bool(g.showPaidStamp, d.design.showPaidStamp),
    showDecorations: bool(g.showDecorations, d.design.showDecorations),
    stripedRows: bool(g.stripedRows, d.design.stripedRows),
  };

  const rawTexts = obj(raw.texts);
  const texts = Object.fromEntries(
    INVOICE_LANGUAGES.map((lang) => {
      const def = d.texts[lang];
      const src = obj(rawTexts[lang]);
      const labelsSrc = obj(src.labels);
      const labels = Object.fromEntries(
        INVOICE_LABEL_KEYS.map((k) => [k, str(labelsSrc[k], def.labels[k], 80)]),
      ) as Record<InvoiceLabelKey, string>;
      const out: InvoiceTexts = { ...def, labels };
      for (const key of Object.keys(def) as (keyof InvoiceTexts)[]) {
        if (key === "labels") continue;
        (out as unknown as Record<string, string>)[key] = str(src[key], def[key] as string, 600);
      }
      return [lang, out];
    }),
  ) as Record<InvoiceLanguage, InvoiceTexts>;

  const countryLanguages: Record<string, InvoiceLanguage> = {};
  const cl = raw.countryLanguages === undefined ? d.countryLanguages : obj(raw.countryLanguages);
  for (const [country, lang] of Object.entries(cl)) {
    if (/^[A-Za-z]{2}$/.test(country) && isLanguage(lang)) countryLanguages[country.toUpperCase()] = lang;
  }

  return {
    version: 2,
    seller,
    numbering,
    tax,
    automation,
    design,
    timeZone: validTimeZone(raw.timeZone) ? raw.timeZone : d.timeZone,
    defaultLanguage: isLanguage(raw.defaultLanguage) ? raw.defaultLanguage : d.defaultLanguage,
    countryLanguages,
    texts,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : null,
  };
}

function validTimeZone(v: unknown): v is string {
  if (typeof v !== "string" || !v || v.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: v });
    return true;
  } catch {
    return false;
  }
}

/** The language an invoice for a buyer in `country` is written in. */
export function invoiceLanguageFor(settings: InvoiceSettings, country: string | null | undefined): InvoiceLanguage {
  const c = (country ?? "").toUpperCase();
  return settings.countryLanguages[c] ?? settings.defaultLanguage;
}

/** Whether a purchase of this kind gets an invoice from us. */
export function kindIsInvoiced(settings: InvoiceSettings, kind: string): boolean {
  return settings.automation.enabled && !settings.automation.excludedKinds.includes(kind);
}

/**
 * The fields the law needs that are still empty. An invoice issued with any of
 * these missing is not a valid invoice, so the admin shows them prominently.
 */
export function missingSellerFields(settings: InvoiceSettings): string[] {
  const s = settings.seller;
  const missing: string[] = [];
  if (!s.legalName) missing.push("Legal name");
  if (!s.street) missing.push("Street");
  if (!s.postalCode) missing.push("Postal code");
  if (!s.city) missing.push("City");
  if (!s.country) missing.push("Country");
  if (!s.vatId && !s.taxNumber) missing.push("VAT ID or tax number");
  return missing;
}

/** Replace `{name}` placeholders; unknown ones are left as they are. */
export function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (m, key: string) => (key in values ? values[key] : m));
}
