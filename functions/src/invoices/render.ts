/**
 * Render an invoice or credit note to PDF.
 *
 * One renderer for everything: the PDFs customers download, the batch exports
 * and the live preview in the admin all go through `renderInvoicePdf`, so the
 * preview is exactly the document a customer gets.
 *
 * Typography follows the site: Fraunces for the title and headings (or Inter,
 * if the admin picks the sans design), Inter for everything else. Both are
 * embedded and subset, so the PDF looks the same everywhere and stays small.
 * Layout is in PDF points (1/72 in), origin bottom-left, as pdf-lib expects.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { degrees, PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import sharp from "sharp";
import {
  fillTemplate,
  type InvoiceDesign,
  type InvoiceSettings,
  type InvoiceTexts,
} from "../../../books-frontend/src/core/invoices/settings";
import {
  formatInvoiceDate,
  formatMinor,
  formatRate,
  type InvoiceDocument,
} from "../../../books-frontend/src/core/invoices/document";

// ---- Assets ----------------------------------------------------------------

const FONT_FILES = {
  regular: "Inter_400Regular.ttf",
  medium: "Inter_500Medium.ttf",
  semibold: "Inter_600SemiBold.ttf",
  bold: "Inter_700Bold.ttf",
  display: "Fraunces_600SemiBold.ttf",
  displayItalic: "Fraunces_400Regular_Italic.ttf",
} as const;
type FontKey = keyof typeof FONT_FILES;

let fontDir: string | null = null;
const fontBytes = new Map<FontKey, Uint8Array>();

/** `functions/assets/fonts`, wherever this code runs from (bundle, emulator or a tsx script). */
function resolveFontDir(): string {
  if (fontDir) return fontDir;
  const candidates = [
    path.join(__dirname, "..", "assets", "fonts"), // lib/index.js
    path.join(__dirname, "..", "..", "assets", "fonts"), // src/invoices/*.ts
    path.join(process.cwd(), "assets", "fonts"),
    path.join(process.cwd(), "functions", "assets", "fonts"),
  ];
  const found = candidates.find((dir) => existsSync(path.join(dir, FONT_FILES.regular)));
  if (!found) throw new Error("Invoice fonts not found (functions/assets/fonts).");
  fontDir = found;
  return found;
}

function loadFont(key: FontKey): Uint8Array {
  let bytes = fontBytes.get(key);
  if (!bytes) {
    bytes = new Uint8Array(readFileSync(path.join(resolveFontDir(), FONT_FILES[key])));
    fontBytes.set(key, bytes);
  }
  return bytes;
}

const logoCache = new Map<string, { png: Uint8Array; at: number }>();
const LOGO_TTL_MS = 10 * 60_000;

/**
 * The brand logo as PNG bytes. Fetched from its public URL and converted with
 * sharp, so SVG and WebP logos work too (pdf-lib embeds only PNG/JPEG).
 * Null when there's no logo or it can't be loaded: the brand name is set in
 * type instead, which never fails an invoice.
 */
export async function loadLogoPng(url: string | null | undefined): Promise<Uint8Array | null> {
  if (!url) return null;
  const cached = logoCache.get(url);
  if (cached && Date.now() - cached.at < LOGO_TTL_MS) return cached.png;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const input = Buffer.from(await res.arrayBuffer());
    const png = new Uint8Array(
      await sharp(input, { density: 300 }).resize({ height: 240, withoutEnlargement: true }).png().toBuffer(),
    );
    logoCache.set(url, { png, at: Date.now() });
    return png;
  } catch (err) {
    console.warn("[invoices] could not load the logo", err);
    return null;
  }
}

// ---- Colours ---------------------------------------------------------------

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1], 16) : 0x1f2430;
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}
function color(hex: string): RGB {
  const { r, g, b } = hexToRgb(hex);
  return rgb(r, g, b);
}
/** `hex` blended towards white: 0 = the colour, 1 = white. */
function tint(hex: string, amount: number): RGB {
  const { r, g, b } = hexToRgb(hex);
  return rgb(r + (1 - r) * amount, g + (1 - g) * amount, b + (1 - b) * amount);
}

// ---- Layout helpers ----------------------------------------------------------

const PAPER = { A4: [595.28, 841.89], Letter: [612, 792] } as const;
const MARGIN_X = 48;
const FOOTER_HEIGHT = 92;

interface Fonts {
  regular: PDFFont;
  medium: PDFFont;
  semibold: PDFFont;
  bold: PDFFont;
  heading: PDFFont;
  headingItalic: PDFFont;
}

interface Ctx {
  doc: PDFDocument;
  fonts: Fonts;
  design: InvoiceDesign;
  texts: InvoiceTexts;
  inv: InvoiceDocument;
  width: number;
  height: number;
  pages: PDFPage[];
  page: PDFPage;
  y: number;
  ink: RGB;
  muted: RGB;
  faint: RGB;
  accent: RGB;
}

/** Greedy word wrap to a width; long words are kept whole on their own line. */
function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split("\n")) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (line && font.widthOfTextAtSize(next, size) > maxWidth) {
        out.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    out.push(line);
  }
  return out;
}

/** Characters the embedded fonts can't draw would throw; swap them for "?". */
function safe(font: PDFFont, text: string): string {
  try {
    font.encodeText(text);
    return text;
  } catch {
    return [...text]
      .map((ch) => {
        try {
          font.encodeText(ch);
          return ch;
        } catch {
          return "?";
        }
      })
      .join("");
  }
}

function text(
  c: Ctx,
  value: string,
  x: number,
  y: number,
  font: PDFFont,
  size: number,
  col: RGB = c.ink,
  align: "left" | "right" | "center" = "left",
): void {
  const v = safe(font, value);
  const w = font.widthOfTextAtSize(v, size);
  const dx = align === "right" ? -w : align === "center" ? -w / 2 : 0;
  c.page.drawText(v, { x: x + dx, y, font, size, color: col });
}

/** A rounded rectangle; (x, y) is its BOTTOM-left corner like every other pdf-lib shape. */
function roundedRect(page: PDFPage, x: number, y: number, w: number, h: number, r: number, fill: RGB, opacity = 1): void {
  const rr = Math.min(r, w / 2, h / 2);
  const p = `M ${rr} 0 H ${w - rr} Q ${w} 0 ${w} ${rr} V ${h - rr} Q ${w} ${h} ${w - rr} ${h} H ${rr} Q 0 ${h} 0 ${h - rr} V ${rr} Q 0 0 ${rr} 0 Z`;
  // SVG paths grow downwards from their origin, so anchor at the top-left.
  page.drawSvgPath(p, { x, y: y + h, color: fill, opacity });
}

function newPage(c: Ctx): void {
  c.page = c.doc.addPage([c.width, c.height]);
  c.pages.push(c.page);
  // Thin accent rule at the very top of every page.
  c.page.drawRectangle({ x: 0, y: c.height - 5, width: c.width, height: 5, color: c.accent });
  c.y = c.height - 48;
}

function ensureSpace(c: Ctx, needed: number, onNewPage?: () => void): void {
  if (c.y - needed < FOOTER_HEIGHT + 16) {
    newPage(c);
    onNewPage?.();
  }
}

// ---- Sections --------------------------------------------------------------

async function drawHeader(c: Ctx, logo: PDFImage | null, brandName: string): Promise<void> {
  const { page, width, height, design, inv, texts, fonts } = c;
  const isCredit = inv.type === "creditNote";

  if (design.showDecorations) {
    // Soft overlapping circles bleeding off the top-right corner.
    page.drawCircle({ x: width - 30, y: height - 20, size: 120, color: c.accent, opacity: 0.08 });
    page.drawCircle({ x: width - 120, y: height + 10, size: 70, color: c.accent, opacity: 0.06 });
    page.drawCircle({ x: width - 10, y: height - 150, size: 46, color: color(design.accentColor), opacity: 0.05 });
  }

  // Brand: logo, else the trading name set in the heading face.
  let top = height - 50;
  if (logo) {
    const h = 34;
    const w = Math.min(170, (logo.width / logo.height) * h);
    page.drawImage(logo, { x: MARGIN_X, y: top - h + 8, width: w, height: (w / logo.width) * logo.height });
  } else {
    text(c, brandName, MARGIN_X, top - 12, fonts.heading, 20, c.accent);
  }

  // Title + number, right-aligned.
  const title = isCredit ? texts.creditNoteTitle : texts.invoiceTitle;
  text(c, title, width - MARGIN_X, top - 22, fonts.heading, 30, c.ink, "right");
  const numberLabel = isCredit ? texts.labels.creditNoteNumber : texts.labels.invoiceNumber;
  const numberText = `${numberLabel} ${inv.number}`;
  text(c, numberText, width - MARGIN_X, top - 40, fonts.semibold, 10, c.accent, "right");
  if (inv.test) text(c, "PREVIEW · NOT A VALID INVOICE", width - MARGIN_X, top - 54, fonts.semibold, 7, c.muted, "right");

  c.y = top - 78;
}

function drawMetaBar(c: Ctx): void {
  const { inv, texts, fonts, design } = c;
  const lang = inv.language;
  const items: { label: string; value: string }[] = [
    { label: texts.labels.issueDate, value: formatInvoiceDate(inv.issueDate, lang) },
  ];
  if (inv.type === "invoice") {
    items.push({
      label: texts.labels.supplyDate,
      value: inv.supplyDate ? formatInvoiceDate(inv.supplyDate, lang) : lang === "de" ? "siehe unten" : "see below",
    });
  } else if (inv.refs.correctsNumber) {
    items.push({ label: texts.labels.correctsInvoice, value: inv.refs.correctsNumber });
  }
  if (inv.refs.orderId) items.push({ label: texts.labels.orderReference, value: inv.refs.orderId });
  if (inv.payment.reference) items.push({ label: texts.labels.paymentReference, value: inv.payment.reference });

  const h = 46;
  const w = c.width - MARGIN_X * 2;
  roundedRect(c.page, MARGIN_X, c.y - h, w, h, 10, tint(design.accentColor, 0.92));
  const colW = w / items.length;
  items.forEach((item, i) => {
    const x = MARGIN_X + 16 + i * colW;
    text(c, item.label.toUpperCase(), x, c.y - 18, fonts.semibold, 6.8, c.muted);
    let value = item.value;
    while (value.length > 4 && fonts.medium.widthOfTextAtSize(value, 9.5) > colW - 24) value = value.slice(0, -2);
    if (value !== item.value) value = `${value}…`;
    text(c, value, x, c.y - 33, fonts.medium, 9.5, c.ink);
  });
  c.y -= h + 26;
}

function addressBlock(c: Ctx, x: number, top: number, width: number, heading: string, lines: { text: string; strong?: boolean; small?: boolean }[]): number {
  const { fonts } = c;
  text(c, heading.toUpperCase(), x, top, fonts.semibold, 6.8, c.accent);
  let y = top - 16;
  for (const line of lines) {
    if (!line.text) continue;
    const font = line.strong ? fonts.semibold : fonts.regular;
    const size = line.small ? 8 : line.strong ? 10.5 : 9.2;
    for (const part of wrap(line.text, font, size, width)) {
      text(c, part, x, y, font, size, line.small ? c.muted : c.ink);
      y -= size + 4;
    }
  }
  return y;
}

function drawParties(c: Ctx): void {
  const { inv, texts } = c;
  const colW = (c.width - MARGIN_X * 2 - 30) / 2;
  const s = inv.seller;
  const buyerName = inv.buyer.company || inv.buyer.name;
  const buyerLines = [
    { text: buyerName, strong: true },
    { text: inv.buyer.company ? inv.buyer.name : "" },
    ...inv.buyer.addressLines.map((l) => ({ text: l })),
    { text: inv.buyer.vatId ? `${texts.labels.vatId} ${inv.buyer.vatId}` : "", small: true },
    { text: inv.buyer.email, small: true },
  ];
  const sellerLines = [
    { text: s.legalName || s.tradingName || "—", strong: true },
    { text: s.street },
    { text: s.addressLine2 },
    { text: [s.postalCode, s.city].filter(Boolean).join(" ") },
    { text: [s.region, countryName(s.country, inv.language)].filter(Boolean).join(", ") },
    { text: s.vatId ? `${texts.labels.vatId} ${s.vatId}` : "", small: true },
    { text: s.taxNumber ? `${texts.labels.taxNumber} ${s.taxNumber}` : "", small: true },
  ];
  const top = c.y;
  const yBuyer = addressBlock(c, MARGIN_X, top, colW, texts.labels.billedTo, buyerLines);
  const ySeller = addressBlock(c, MARGIN_X + colW + 30, top, colW, texts.labels.from, sellerLines);
  c.y = Math.min(yBuyer, ySeller) - 14;
}

function drawIntro(c: Ctx, brandName: string): void {
  const { inv, texts, fonts } = c;
  const template = inv.type === "creditNote" ? texts.creditNoteIntro : texts.intro;
  const firstName = (inv.buyer.name || inv.buyer.company).split(/\s+/)[0] || "";
  const intro = fillTemplate(template, {
    customerName: firstName,
    number: inv.number,
    brand: brandName,
    originalNumber: inv.refs.correctsNumber ?? "",
    reason: inv.refs.reason,
    date: formatInvoiceDate(inv.issueDate, inv.language),
  })
    .replace(/\s+/g, " ")
    .trim();
  if (!intro) return;
  for (const line of wrap(intro, fonts.regular, 9.5, c.width - MARGIN_X * 2 - 60)) {
    text(c, line, MARGIN_X, c.y, fonts.regular, 9.5, c.muted);
    c.y -= 14;
  }
  c.y -= 10;
}

/** x positions (right edges for numbers) of the line-item columns. */
function columns(c: Ctx) {
  const right = c.width - MARGIN_X;
  return {
    desc: MARGIN_X + 12,
    descWidth: right - 12 - 262 - MARGIN_X - 12,
    qty: right - 228,
    unit: right - 150,
    rate: right - 92,
    amount: right - 12,
  };
}

function drawTableHeader(c: Ctx): void {
  const { texts, fonts, design } = c;
  const col = columns(c);
  const h = 24;
  roundedRect(c.page, MARGIN_X, c.y - h, c.width - MARGIN_X * 2, h, 7, c.accent, 0.12);
  const y = c.y - 15;
  const label = (v: string) => v.toUpperCase();
  const headCol = color(design.inkColor);
  text(c, label(texts.labels.description), col.desc, y, fonts.semibold, 6.8, headCol);
  text(c, label(texts.labels.quantity), col.qty, y, fonts.semibold, 6.8, headCol, "right");
  text(c, label(texts.labels.unitPrice), col.unit, y, fonts.semibold, 6.8, headCol, "right");
  if (!c.inv.smallBusiness) text(c, label(texts.labels.taxRate), col.rate, y, fonts.semibold, 6.8, headCol, "right");
  text(c, label(texts.labels.amount), col.amount, y, fonts.semibold, 6.8, headCol, "right");
  c.y -= h + 6;
}

function drawLines(c: Ctx): void {
  const { inv, fonts, design } = c;
  const col = columns(c);
  drawTableHeader(c);
  inv.lines.forEach((line, i) => {
    const descLines = wrap(line.description, fonts.medium, 9.5, col.descWidth);
    const detailLines = line.detail ? wrap(line.detail, fonts.regular, 7.8, col.descWidth) : [];
    const h = 12 + descLines.length * 13 + detailLines.length * 10.5 + 4;
    ensureSpace(c, h, () => drawTableHeader(c));
    if (design.stripedRows && i % 2 === 1) {
      roundedRect(c.page, MARGIN_X, c.y - h + 4, c.width - MARGIN_X * 2, h, 6, tint(design.inkColor, 0.965));
    }
    let y = c.y - 12;
    for (const d of descLines) {
      text(c, d, col.desc, y, fonts.medium, 9.5, c.ink);
      y -= 13;
    }
    for (const d of detailLines) {
      text(c, d, col.desc, y + 1, fonts.regular, 7.8, c.muted);
      y -= 10.5;
    }
    const numY = c.y - 12;
    const fmt = (m: number) => formatMinor(m, inv.currency, inv.language);
    text(c, String(line.quantity), col.qty, numY, fonts.regular, 9.5, c.ink, "right");
    text(c, fmt(line.unitNetMinor), col.unit, numY, fonts.regular, 9.5, c.ink, "right");
    if (!inv.smallBusiness) text(c, formatRate(line.taxRate, inv.language), col.rate, numY, fonts.regular, 9.5, c.muted, "right");
    text(c, fmt(inv.smallBusiness ? line.grossMinor : line.netMinor), col.amount, numY, fonts.semibold, 9.5, c.ink, "right");
    c.y -= h;
  });
  // Closing hairline under the table.
  c.page.drawLine({
    start: { x: MARGIN_X, y: c.y - 2 },
    end: { x: c.width - MARGIN_X, y: c.y - 2 },
    thickness: 0.6,
    color: c.faint,
  });
  c.y -= 18;
}

function drawTotals(c: Ctx): void {
  const { inv, texts, fonts, design } = c;
  const fmt = (m: number) => formatMinor(m, inv.currency, inv.language);
  const boxW = 236;
  const x = c.width - MARGIN_X - boxW;
  const rows: { label: string; value: string }[] = [];
  if (!inv.smallBusiness) {
    rows.push({ label: texts.labels.subtotal, value: fmt(inv.totals.netMinor) });
    for (const t of inv.taxes) {
      if (t.taxMinor === 0 && t.rate === 0) continue;
      rows.push({ label: fillTemplate(texts.labels.taxLine, { rate: formatRate(t.rate, inv.language) }), value: fmt(t.taxMinor) });
    }
  }
  const needed = rows.length * 17 + 64 + (inv.taxes.length > 1 ? 70 : 0);
  ensureSpace(c, needed);

  const top = c.y;
  let y = top;
  for (const row of rows) {
    text(c, row.label, x + 14, y, fonts.regular, 9.2, c.muted);
    text(c, row.value, x + boxW - 14, y, fonts.medium, 9.2, c.ink, "right");
    y -= 17;
  }
  // The grand total, on a tinted card.
  const cardH = 44;
  const cardTop = y + 4;
  roundedRect(c.page, x, cardTop - cardH, boxW, cardH, 10, c.accent);
  const totalLabel = inv.type === "creditNote" ? texts.labels.totalCredit : texts.labels.total;
  text(c, totalLabel, x + 16, cardTop - 27, fonts.semibold, 10, rgb(1, 1, 1));
  text(c, fmt(inv.totals.grossMinor), x + boxW - 16, cardTop - 29, fonts.heading, 17, rgb(1, 1, 1), "right");
  const totalsBottom = cardTop - cardH;

  // Stamp to the left of the totals, centred on the block.
  let stampBottom = totalsBottom;
  if (design.showPaidStamp) {
    const label = (inv.type === "creditNote" ? texts.labels.credited : texts.labels.paid).toUpperCase();
    const date = inv.payment.paidAt ? formatInvoiceDate(isoDate(inv.payment.paidAt), inv.language) : "";
    const cy = Math.min(top - 30, (top + 10 + totalsBottom) / 2);
    drawStamp(c, x - 70, cy, label, date);
    stampBottom = cy - 40;
  }

  // VAT breakdown per rate, bottom-left, when there's more than one rate.
  let leftBottom = top;
  if (!inv.smallBusiness && inv.taxes.length > 1) {
    let ly = top;
    text(c, texts.labels.taxSummary.toUpperCase(), MARGIN_X, ly, fonts.semibold, 6.8, c.accent);
    ly -= 14;
    for (const t of inv.taxes) {
      const label = `${formatRate(t.rate, inv.language)}  ·  ${texts.labels.net} ${fmt(t.netMinor)}`;
      text(c, label, MARGIN_X, ly, fonts.regular, 8.2, c.muted);
      text(c, fmt(t.taxMinor), MARGIN_X + 190, ly, fonts.medium, 8.2, c.ink, "right");
      ly -= 12;
    }
    leftBottom = ly;
  }
  c.y = Math.min(totalsBottom, leftBottom, stampBottom) - 26;
}

function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** A round, slightly tilted rubber stamp. */
function drawStamp(c: Ctx, cx: number, cy: number, label: string, date: string): void {
  const { page, fonts } = c;
  const r = 34;
  page.drawCircle({ x: cx, y: cy, size: r, borderColor: c.accent, borderWidth: 1.6, borderOpacity: 0.85 });
  page.drawCircle({ x: cx, y: cy, size: r - 4, borderColor: c.accent, borderWidth: 0.6, borderOpacity: 0.6 });
  const angle = 14;
  const rad = (angle * Math.PI) / 180;
  const put = (value: string, font: PDFFont, size: number, dy: number) => {
    const v = safe(font, value);
    const w = font.widthOfTextAtSize(v, size);
    // Rotate the text's own centre point around the stamp centre.
    const ox = -w / 2;
    const oy = dy - size * 0.35;
    const x = cx + ox * Math.cos(rad) - oy * Math.sin(rad);
    const y = cy + ox * Math.sin(rad) + oy * Math.cos(rad);
    page.drawText(v, { x, y, size, font, color: c.accent, rotate: degrees(angle), opacity: 0.9 });
  };
  let size = 13;
  while (size > 7 && fonts.bold.widthOfTextAtSize(label, size) > r * 1.6) size -= 0.5;
  put(label, fonts.bold, size, date ? 4 : 0);
  if (date) put(date, fonts.medium, 6, -9);
}

function drawNotes(c: Ctx): void {
  const { inv, texts, fonts } = c;
  const notes: string[] = [];
  if (inv.taxNote === "smallBusiness" || inv.smallBusiness) notes.push(texts.smallBusinessNote);
  else if (inv.taxNote === "reverseCharge") notes.push(texts.reverseChargeNote);
  else if (inv.taxNote === "notTaxed") notes.push(texts.notTaxedNote);
  if (inv.type === "invoice" && !inv.supplyDate) notes.push(texts.printSupplyNote);
  if (inv.payment.paidAt && inv.type === "invoice") {
    notes.push(
      fillTemplate(texts.paymentNote, {
        date: formatInvoiceDate(isoDate(inv.payment.paidAt), inv.language),
        method: inv.payment.method || "Stripe",
      }),
    );
  }
  const maxW = c.width - MARGIN_X * 2;
  for (const note of notes.filter(Boolean)) {
    const lines = wrap(note, fonts.regular, 8.6, maxW);
    ensureSpace(c, lines.length * 12 + 4);
    for (const line of lines) {
      text(c, line, MARGIN_X, c.y, fonts.regular, 8.6, c.muted);
      c.y -= 12;
    }
    c.y -= 3;
  }
  // The thank-you belongs to a sale, not to a credit note.
  if (texts.closing && inv.type === "invoice") {
    c.y -= 12;
    const lines = wrap(texts.closing, fonts.headingItalic, 13, maxW);
    ensureSpace(c, lines.length * 17);
    for (const line of lines) {
      text(c, line, MARGIN_X, c.y, fonts.headingItalic, 13, c.accent);
      c.y -= 17;
    }
  }
}

function drawFooter(c: Ctx, page: PDFPage, index: number, total: number): void {
  const { inv, texts, fonts, width } = c;
  const s = inv.seller;
  const prev = c.page;
  c.page = page;
  const top = 74;
  page.drawLine({ start: { x: MARGIN_X, y: top + 10 }, end: { x: width - MARGIN_X, y: top + 10 }, thickness: 0.6, color: c.faint });
  const colW = (width - MARGIN_X * 2) / 3;
  const cols: string[][] = [
    [s.legalName || s.tradingName, s.street, [s.postalCode, s.city].filter(Boolean).join(" "), countryName(s.country, inv.language)],
    [s.email, s.phone, s.website],
    [
      s.vatId ? `${texts.labels.vatId} ${s.vatId}` : "",
      s.taxNumber ? `${texts.labels.taxNumber} ${s.taxNumber}` : "",
      [s.registerCourt, s.registerNumber].filter(Boolean).join(", ")
        ? `${texts.labels.register}: ${[s.registerCourt, s.registerNumber].filter(Boolean).join(", ")}`
        : "",
      s.managingDirectors ? `${texts.labels.managingDirectors}: ${s.managingDirectors}` : "",
    ],
  ];
  cols.forEach((lines, i) => {
    let y = top - 2;
    for (const line of lines.filter(Boolean)) {
      for (const part of wrap(line, fonts.regular, 7, colW - 10)) {
        text(c, part, MARGIN_X + i * colW, y, fonts.regular, 7, c.muted);
        y -= 9.5;
      }
    }
  });
  if (texts.footerNote) {
    text(c, texts.footerNote, MARGIN_X, 24, fonts.regular, 7, c.muted);
  }
  const pageLabel = fillTemplate(texts.labels.page, { page: String(index + 1), pages: String(total) });
  text(c, `${inv.number} · ${pageLabel}`, width - MARGIN_X, 24, fonts.medium, 7, c.muted, "right");
  c.page = prev;
}

function countryName(code: string, language: string): string {
  if (!code) return "";
  try {
    return new Intl.DisplayNames([language === "de" ? "de" : "en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

// ---- Entry point -------------------------------------------------------------

export interface RenderOptions {
  settings: InvoiceSettings;
  /** Brand name for the header when there's no logo, and for {brand}. */
  brandName: string;
  /** PNG bytes of the logo (see {@link loadLogoPng}); ignored when the design hides it. */
  logoPng: Uint8Array | null;
}

export async function renderInvoicePdf(inv: InvoiceDocument, opts: RenderOptions): Promise<Uint8Array> {
  const { settings } = opts;
  const design = settings.design;
  const texts = settings.texts[inv.language] ?? settings.texts[settings.defaultLanguage];
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  // Subset so each PDF carries only the glyphs it uses (~30 KB per invoice).
  // pdf-lib's subsetter loses glyphs of the stock Inter files, so the Inter
  // files in assets/fonts are pre-cleaned (see the README there), and the
  // substitution features that could still swap glyphs are switched off.
  const embed = (key: FontKey) =>
    doc.embedFont(loadFont(key), { subset: true, features: { calt: false, liga: false, ccmp: false, locl: false } });
  const [regular, medium, semibold, bold, display, displayItalic] = await Promise.all([
    embed("regular"),
    embed("medium"),
    embed("semibold"),
    embed("bold"),
    embed("display"),
    embed("displayItalic"),
  ]);
  const fonts: Fonts = {
    regular,
    medium,
    semibold,
    bold,
    heading: design.headingFont === "serif" ? display : bold,
    headingItalic: design.headingFont === "serif" ? displayItalic : medium,
  };

  const title = `${inv.type === "creditNote" ? texts.creditNoteTitle : texts.invoiceTitle} ${inv.number}`;
  doc.setTitle(title);
  doc.setAuthor(inv.seller.legalName || opts.brandName);
  doc.setCreator(opts.brandName);
  doc.setProducer(opts.brandName);
  doc.setSubject(title);
  doc.setLanguage(inv.language === "de" ? "de-DE" : "en-GB");
  doc.setCreationDate(new Date(inv.issuedAt));

  const [width, height] = PAPER[design.paper];
  const c = {
    doc,
    fonts,
    design,
    texts,
    inv,
    width,
    height,
    pages: [],
    y: 0,
    ink: color(design.inkColor),
    muted: tint(design.inkColor, 0.42),
    faint: tint(design.inkColor, 0.82),
    accent: color(design.accentColor),
  } as unknown as Ctx;
  newPage(c);

  let logo: PDFImage | null = null;
  if (design.showLogo && opts.logoPng) {
    try {
      logo = await doc.embedPng(opts.logoPng);
    } catch {
      logo = null;
    }
  }
  const brandName = inv.seller.tradingName || opts.brandName || inv.seller.legalName;

  await drawHeader(c, logo, brandName);
  drawMetaBar(c);
  drawParties(c);
  drawIntro(c, brandName);
  drawLines(c);
  drawTotals(c);
  drawNotes(c);

  c.pages.forEach((p, i) => drawFooter(c, p, i, c.pages.length));
  return doc.save();
}
