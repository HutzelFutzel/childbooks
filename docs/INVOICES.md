# Invoices and post-purchase documents

We issue our own invoices and credit notes. Stripe no longer creates invoices for one-time purchases (no `invoice_creation`), so there is no Stripe Invoicing fee. Stripe still takes the payment and calculates VAT (Stripe Tax). The invoice is built from that data.

## What a buyer gets after a purchase

| Purchase | What the buyer can download |
| --- | --- |
| Print book | The **invoice** only. The interior and cover PDFs sent to the printer stay on the admin side (`orders/{id}.fileUrls`, `payments/{id}.placedFileUrls`). |
| Ebook | The **ebook** (Account → Downloads) and the **invoice**. |
| Sparks pack or gift | The **invoice**. |
| Membership | Stripe's subscription invoices (email and billing portal). Memberships are excluded from our invoices by default. |

If a purchase is refunded, the buyer also sees its **credit notes**.

Where buyers are told about it:

- **Confirmation page** after checkout: an "Invoice" button for every purchase type.
- **Account → Orders → Payments & receipts**: every purchase with its invoice and credit notes.
- **Purchase emails** (order confirmation, digital edition, Sparks, gift): a line linking to that account page. The digital-edition email (`ebook_purchased`) is new and also links to Downloads.

## How it works

**On demand.** By default an invoice is issued the first time someone needs it:

- the buyer clicks "Invoice" (`POST /account/payments/:id/invoice`);
- an admin issues it (Admin → Commerce & Orders → Invoices → To invoice);
- or the automation issues it at payment.

You can switch automation on for all sales, or for business buyers only (on by default, because a business buyer with a VAT ID needs a proper invoice).

**Where the data comes from.** `functions/src/invoices/build.ts` reads the Checkout Session and its line items from Stripe. That covers products, quantities, unit prices, discounts, shipping, VAT per line and rate, the buyer's name, company, address and VAT ID, and the payment method. Amounts are copied exactly as Stripe charged them, in minor units.

**Numbering.** Invoice numbers are drawn in a Firestore transaction from `invoiceCounters/{series}`:

- The default format is `INV-2026-00001`. Credit notes have their own series (`CN-…`).
- Each number is used once. The invoice document `invoices/{number}` and the link on the payment are written in the same transaction. There are no gaps and no duplicates, and a retry returns the same invoice.
- The counter can be moved forward in the admin, for example to continue an earlier series, but never back.

**Issued documents never change.** The invoice is stored as structured data in `invoices/{number}`, frozen at issue. It is the master copy: the PDF and the CSV exports are produced from it, and other formats (for example XRechnung/ZUGFeRD) can be added later.

**The PDF is kept as sent.** The PDF is stored in Storage (`invoices/{year}/{number}.pdf`). Until it first leaves us, "Re-render PDF" can apply a new design to it. A PDF leaves us when the buyer downloads it, an admin downloads it, or it goes out in an export. From then on it is locked (`deliveredAt`, `deliveredVia` on the record): we keep exactly the file the recipient got, as GoBD requires. Viewing it in the admin drawer doesn't count as delivery. If a delivered PDF ever goes missing from Storage, it is rendered again from the record and the restore is logged in `pdfRestoredAt`.

**PDFs are private.** They are only ever sent as the body of an authenticated request, either to the buyer who owns the payment or to an admin. There are no public links.

**Credit notes.**

- When a sale is refunded in Stripe, a credit note is issued automatically if "Credit notes on refunds" is on. A full refund reverses every line. A partial refund gives one line per VAT rate, split in proportion.
- An admin can also issue one by hand from the invoice drawer.
- A credit note does not move money. Refunds are still made in Payments.

**Corrections.** To fix the buyer's details, for example to add a company name or VAT ID afterwards, use "Correct customer details". This issues a full credit note and a new invoice with the corrected details. The old invoice is marked as replaced.

## Admin → Commerce & Orders → Invoices

- **Register.**
  - All invoices and credit notes, filtered by period and type, with totals per currency.
  - Downloads: a ZIP for the period or for the selected documents, or the CSVs only. A ZIP contains the PDFs, `journal.csv` (one row per document) and `vat-summary.csv` (net and VAT per country and rate).
  - Clicking a row opens the PDF and its data, with these actions: download, re-render, credit note, correct.
- **To invoice.** Paid sales that have no invoice yet. Select them and issue in a batch (up to 500 at once).
- **Design & content.** Everything on the invoice, with a live PDF preview. The preview can use sample data or a real payment ID. Nothing is issued by the preview.
  - Business: legal name, address, VAT ID and tax number, register details, managing directors, contact details. A callout lists the fields the law requires that are still empty.
  - Numbers & tax: prefixes, year in the number, yearly reset, number of digits, the next numbers, the small-business exemption (§19 UStG), and VAT ID collection at checkout.
  - Texts & labels: every text on the document, in German and English, with placeholders. The invoice language follows the buyer's country (configurable).
  - Design: accent and ink colours, logo, heading font, paper size (A4 or Letter), "Paid" stamp, decorations, striped rows.
  - Automation: when invoices are issued, automatic credit notes, and which purchase types are invoiced.

Permissions: the `analysis.invoices` tab. Read access allows viewing, previews and exports. Write access allows issuing, crediting and changing settings.

## New products

Nothing needs to change for a new product, as long as it is sold through Stripe Checkout:

- Invoice lines are built from the Checkout line items. A new product appears with its Stripe name and description, its VAT and its shipping.
- `excludedKinds` lists the purchase types that are **not** invoiced. A new type is therefore invoiced from day one.
- Optional: add a readable label for the new type to `KNOWN_KINDS` in `functions/src/invoices/routes.ts`, so it shows by name in the Automation list.

Only a product that is paid outside Stripe Checkout needs a new builder in `build.ts`.

## GDPR

Invoices fall under the statutory retention duty (Art. 17(3)(b) GDPR, § 147 AO, § 14b UStG). Erasing an account leaves them unchanged. They are included in the user's data export.

## EU invoice requirements and how they are covered

The legal source is the VAT Directive 2006/112/EC, Art. 226, plus the rules of the country where the business is VAT-registered. Confirm the final setup with your tax adviser.

| Requirement (Art. 226) | Covered by |
| --- | --- |
| Date of issue | Set at issue, in the configured time zone. |
| Unique sequential number | Transactional counter, separate series for credit notes. |
| Seller's name, address, VAT ID or tax number | Design & content → Business. **Must be filled in before going live.** |
| Buyer's name and address | Checkout billing details. |
| Buyer's VAT ID (B2B, reverse charge) | Collected at checkout when "Collect VAT IDs" is on, and printed on the invoice. |
| Quantity and description | Checkout line items. |
| Date of supply | Print orders: the day the order was completed at the printer. Other purchases: the payment date. |
| Net per rate, rate, VAT amount | Stripe Tax per line, plus a VAT summary when there is more than one rate. |
| Exemption or reverse-charge note | Printed automatically: small business, reverse charge, or not taxable. All the wording can be edited. |
| Credit note referencing the invoice | Credit notes name the original invoice number. |

### Other obligations

- **OSS.** Ebooks are taxed in the buyer's country. Printed books sent to other EU countries are taxed there once EU cross-border sales exceed €10,000 a year. Stripe Tax handles this for the countries listed under Settings → Tax → Registrations. `vat-summary.csv` gives the figures per country and rate for the OSS return.
- **Retention.** Keep invoices for 8 years in Germany (10 for other books and records). Export the ZIP regularly to your bookkeeping.
- **Company details.** A GmbH or UG must show its register court, register number and managing directors. There are fields for these.
- **Non-euro sales.** If an invoice is not in your national currency, the VAT must also be stated in your national currency (Art. 230). Checkout currently sells in EUR only (`adaptive_pricing` is off).
- **E-invoicing (Germany, B2B only).** Issuing structured e-invoices (XRechnung/ZUGFeRD) becomes mandatory in 2027 (turnover over €800k) and 2028 (everyone). Our PDF is not an e-invoice. Sales to consumers are not affected.

## Existing data

- Payments made before this system have no invoice in the register. Use **To invoice** to issue them, or leave them with their Stripe receipt.
- Old buyer order records (`users/*/orders/*`) still contain `fileUrls`. The app no longer shows them. A one-off admin script that deletes the field would make them unreachable.
