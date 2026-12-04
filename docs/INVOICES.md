# Invoices and post-purchase documents

## What a buyer gets after a purchase

| Purchase | What the buyer can download |
| --- | --- |
| Print book | The **invoice** only. The interior and cover PDFs sent to the printer are kept on the admin side (`orders/{id}.fileUrls`, `payments/{id}.placedFileUrls`). They are not on the buyer's order record. |
| Ebook | The **ebook** (Account → Downloads) and the **invoice**. Nothing else. |
| Sparks pack or gift | The **invoice**. |
| Membership | Stripe's subscription invoices. These go out by email and appear in the billing portal. |

### How it works

- Every one-time Checkout Session is created with `invoice_creation.enabled` (`createCheckoutSession` in `functions/src/stripe.ts`). When the payment completes, Stripe issues a finalized, paid invoice.
- `checkout.session.completed` saves the invoice data on the payment:
  - the buyer's copy gets `invoiceNumber`;
  - the admin copy gets `stripeInvoiceId`.
- The buyer downloads it with `POST /account/payments/:id/invoice`. The endpoint checks that the payment belongs to the caller, fetches the invoice from Stripe and returns a fresh PDF link. The PDF link expires, so it is never stored. If the webhook never saved the invoice id, the endpoint finds the invoice through the PaymentIntent.
- Payments made before this change have no invoice. They still show Stripe's card receipt ("View receipt").
- Test orders and unpaid payments have no invoice.

### Existing data

Order records written before this change still have `fileUrls` on `users/{uid}/orders/{id}`, which the buyer can read. The app no longer shows them. To make the links unreachable, run a one-off admin script that deletes that field from every `users/*/orders/*` document.

## EU invoice requirements and how they are covered

The legal source is the VAT Directive 2006/112/EC, Art. 226. Each member state adds its own rules, so the rules of the country where the business is VAT-registered apply. That country is also the one that applies when you use OSS (Art. 219a). Confirm the final setup with your tax adviser.

### Mandatory contents of a full invoice (Art. 226)

| Requirement | Where it comes from |
| --- | --- |
| Date of issue | Stripe sets it automatically. |
| Unique, sequential invoice number | Stripe. **Dashboard → Settings → Billing → Invoices → Invoice numbering**: choose account-level sequential numbering ("Sequentially across your account"). Do not change prefixes later. |
| Seller's full name and address | **Dashboard → Settings → Business → Public details**. Use the legal entity name and registered address. |
| Seller's VAT ID | **Dashboard → Settings → Tax → Registrations** and **Settings → Billing → Invoices → Default account tax IDs**. Add the VAT ID there so it prints on every invoice. |
| Buyer's name and address | Checkout collects the billing address when tax is on (`billing_address_collection`) and copies it to the customer (`customer_update`). |
| Buyer's VAT ID (B2B, reverse charge) | **Not collected yet.** See the open items below. |
| Quantity and description of what was sold | Line items: product name, version and number of copies. |
| Date of supply, if different from the issue date | **Open item for print books.** Delivery comes after payment. See the open items below. |
| Net amount per VAT rate, unit price before VAT, discounts | Line items and Stripe Tax. Discounts appear as their own lines. |
| VAT rate and VAT amount | Stripe Tax (`automatic_tax`). The invoices use `amount_tax_display: include_inclusive_tax`, so tax-inclusive prices still show the VAT amount. |
| Note for exemption or reverse charge | Stripe Tax adds it when it applies. |

### Other obligations

- **Where VAT is owed (B2C).**
  - Ebooks are electronically supplied services, so the VAT of the buyer's country applies.
  - Printed books shipped to consumers in other EU countries are distance sales. Once your EU-wide cross-border sales pass €10,000 a year, the buyer's country's VAT applies.
  - In both cases, declare the VAT through OSS.
  - Stripe Tax calculates this, but only for countries listed under **Settings → Tax → Registrations**. Add your home country and the EU OSS registration.
  - Books and ebooks often have reduced rates. Use the right product tax codes, as the checkout code does.
- **Small-business exemption** (for example Germany §19 UStG). If you use it, charge no VAT and print the required note, such as "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet". Set it in the invoice footer under **Settings → Billing → Invoices → Default footer**, and turn tax collection off.
- **Company details on business documents.** For example, a German GmbH must show its register court, register number and managing directors. Put these in the default invoice footer.
- **Refunds.** A refund on an invoiced sale needs a **credit note** that refers to the original invoice. Don't silently change the invoice. The refund flow currently refunds the charge only; see the open items below.
- **Retention.** Keep invoices for the period your country requires, which is usually 6–10 years (Germany: 8 years for invoices since 2025). Stripe keeps them, but export them regularly to your bookkeeping.
- **E-invoicing (Germany).** Since 2025, domestic **B2B** invoices are moving to structured e-invoices (XRechnung/ZUGFeRD). Every business must be able to receive them now. Issuing them becomes mandatory in 2027 (turnover over €800k) and 2028 (everyone). A Stripe PDF is not an e-invoice. This affects only German business customers. Consumer sales are not affected.
- **Language and currency.** Stripe renders the invoice in the customer's preferred locale. If the invoice currency is not your national currency, the VAT amount must also be stated in your national currency (Art. 230). Stripe Tax can show this; check it on a non-EUR sale.

### Open items

1. **Business buyers and their VAT ID.** Turn on `tax_id_collection: { enabled: true }` on the Checkout Sessions. Business customers can then enter their VAT ID, and Stripe Tax applies the reverse charge for intra-EU B2B sales.
2. **Date of supply for print books.** The invoice is issued at payment, before the book ships. Add an invoice footer or custom field such as "Date of supply: date of shipment, see shipping confirmation". Or confirm with your tax adviser that the payment date is acceptable as the supply date.
3. **Credit notes on refunds.** When a sale with an invoice is refunded, create the refund through `stripe.creditNotes.create({ invoice, refund_amount … })` instead of a bare refund. The invoice and credit note then stay consistent.
4. **Cost.** Invoices created after payment in Checkout are billed as Stripe Invoicing, which charges a small fee per paid invoice. Check current Stripe pricing.
