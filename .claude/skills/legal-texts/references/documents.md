# What each document must contain

German law applies (business seat in Germany) and EU consumer law protects EU
buyers. Requirements below are the mandatory minimum plus what this product
(personalised, AI-illustrated children's books from parents' photos; print,
ebook, subscriptions, credits) makes necessary. Use the chapter headings from
`LEGAL_DOC_CATALOG` anchors so chapter links work.

---

## Imprint — `imprint` (§ 5 DDG, § 18 (2) MStV)

Its own page, reachable from every page. Contents, in this order:

1. Heading "Angaben gemäß § 5 DDG" / "Information pursuant to § 5 DDG".
2. `{{business.name}}`, with "handelnd unter „{{business.tradingName}}“" if a brand is used.
3. `{{address.full}}`.
4. UG/GmbH: "Vertreten durch: {{business.representative}}".
5. Contact: phone (if any) and `{{contact.email}}`, as plain text.
6. e.K./UG/GmbH: register court and number.
7. Only if present: USt-IdNr. (§ 27a UStG), Wirtschafts-ID. **Never** the Steuernummer.
8. "Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV: {{content.responsible}}" + address.
9. Consumer dispute resolution statement (§ 36 VSBG): "Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen." Adjust if the user takes part or has more than 10 employees.

Do **not** include the EU online dispute resolution (ODR) platform link: the
platform was shut down on 20 July 2025 (Regulation (EU) 2024/3228). Old
templates still carry it.

No disclaimers about "liability for links/content" are required; leave them out
unless the user wants them (they add nothing legally).

A quick start exists: the admin's **Use imprint template** button
(`imprintTemplate()` in `legalFacts.ts`). Your text should be at least as
complete.

---

## Privacy Policy — `privacy` (GDPR Art. 12–14, § 25 TDDDG)

Its own page. Chapter: **Cookies** (heading "Cookies" / "Cookies und ähnliche Technologien").

Mandatory content (Art. 13):

1. Controller: `{{business.name}}`, `{{address.full}}`, `{{contact.privacyEmailOrLegal}}`.
2. Data protection officer: `{{privacy.dpo}}` — only if appointed.
3. For each processing activity, its own section with: what data, purpose, legal
   basis (Art. 6(1)(a)/(b)/(c)/(f); name the legitimate interest for (f)),
   recipients/processors, third-country transfer + safeguard, storage period or
   criteria, whether providing the data is required.
   Activities for this product (verify with `discovery.md`):
   - Visiting the website (server logs, hosting)
   - Account and login
   - Creating a book: story inputs, **photos of children** and their likeness,
     names, ages; sent to AI providers; how long kept; not used for training
     (only if confirmed)
   - Orders, payment (Stripe), invoices, tax retention
   - Printing and shipping (print provider receives name, address, book files)
   - Ebooks and downloads
   - Subscriptions and credits
   - Emails: transactional; newsletter/marketing only if it exists (double opt-in, consent)
   - Contact form and support
   - Analytics (consent or cookieless legitimate interest, as built)
   - Bot protection (App Check / reCAPTCHA / Turnstile)
   - Affiliate / referral tracking, gifts and coupons, if offered
   - Blog comments or reviews, if any
4. Children: who is the user (parents), why children's data is processed, the
   extra care taken. Children's photos are not special-category data unless
   processed to uniquely identify a person (Art. 9: biometric data); flag
   likeness generation for the lawyer.
5. Rights: access (15), rectification (16), erasure (17), restriction (18),
   portability (20), objection (21, highlighted separately for (f) and direct
   marketing), withdrawal of consent (7(3)), complaint to a supervisory
   authority (77), naming `{{privacy.authority}}`. How to exercise them (the
   data export/deletion in the account, plus the email).
6. Automated decision-making (Art. 22): state there is none, if true.
7. Security, changes to this policy, date/version.

US section (if US market): categories collected, sources, purposes, "sale" or
"sharing" (CPRA), rights of California and other state residents, how to
exercise them, no discrimination. "Your Privacy Choices" page only if data is
sold/shared for cross-context behavioural advertising.

### Cookies chapter (§ 25 TDDDG)

Table or list per technology: name/provider, purpose, storage duration, consent
category, legal basis (§ 25 (1) TDDDG consent, or § 25 (2) No. 2 strictly
necessary), and how to change the choice ("Cookie settings" link in the footer).
Must match the categories in Admin → Cookie consent (`cookieConfig.ts`).

---

## Terms of Service (AGB) — `terms`

Its own page. B2C. Chapters inside it: **Right of withdrawal**
("Widerrufsbelehrung" / "Right of withdrawal"), **Refunds & warranty**
("Gewährleistung" / "Refunds"), **AI-generated content** ("KI-generierte Inhalte"
/ "AI-generated content"), **Accessibility** ("Barrierefreiheit" /
"Accessibility"), **Copyright & DMCA** (US; "Copyright and DMCA").

Contents:

1. Scope and contract partner (`{{business.displayName}}`, `{{address.full}}`); consumers only (if so).
2. Account: requirements, minimum age (adults), one account per person, security.
3. Contract formation (§ 312i BGB): which click makes the binding offer, when the
   contract is concluded, correction of input errors before ordering, contract
   languages (German, English), whether the contract text is stored and
   accessible (order confirmation email).
4. The services: creating books, AI generation, credits (Sparks): what they
   buy, validity, no cash value; subscriptions; gifts and vouchers.
5. Prices incl. VAT, shipping costs, payment methods (as configured in Stripe), due date.
6. Delivery: countries, print provider, delivery times as ranges. For
   consumers the risk passes only when the book is handed over to them
   (§ 475 (2) BGB), not when it is handed to the carrier.
7. Subscriptions (if any): term, automatic renewal, notice periods consistent
   with § 309 No. 9 BGB (after the first term: indefinite, cancellable monthly),
   the cancellation button (§ 312k BGB, "Verträge hier kündigen" in the footer).
8. User content: customer warrants rights to uploaded photos/texts and consent
   of people shown (incl. the other parent if needed); prohibited content;
   shop may refuse or remove; licence the customer grants the shop to produce
   the book.
9. Rights in the result: licence to the customer (private use unless the user
   decided otherwise, question 28); AI output may resemble other works; no
   exclusivity.
10. Warranty: statutory rights (§§ 434 ff. BGB; for ebooks/digital content
    §§ 327 ff. BGB), 2 years; reprint for misprints.
11. Liability: unlimited for intent, gross negligence, injury to life/body/health,
    under the ProdHaftG and guarantees; for slight negligence only for breach of
    essential (cardinal) obligations, limited to foreseeable typical damage.
12. Changes to the terms (only with notice and a right to object for ongoing
    subscriptions; never unilateral changes to essential obligations).
13. Governing law: German law, without depriving consumers of the mandatory
    protection of their home country (Art. 6 (2) Rome I). No jurisdiction clause
    against consumers.
14. Consumer dispute resolution statement (same as Imprint).

### Right of withdrawal chapter (§§ 312g, 355, 356 BGB; Art. 246a EGBGB)

- Use the **statutory model** (Muster-Widerrufsbelehrung, Anlage 1 zu Art. 246a
  § 1 Abs. 2 S. 2 EGBGB) verbatim, in the variant for the contract type; fill
  in name, address, email via placeholders. Separate notices may be needed for
  goods (printed books), digital content (ebooks) and services/subscriptions.
- The **model withdrawal form** (Anlage 2) verbatim, with the shop's name,
  address and email via placeholders.
- Exceptions, clearly stated:
  - Personalised goods made to the consumer's specification: no right of
    withdrawal (§ 312g (2) No. 1 BGB). This covers printed personalised books.
  - Digital content (ebooks): the right expires once delivery started after the
    consumer's express consent and acknowledgement (§ 356 (5) BGB). The checkout
    already collects this; describe it as built.
- The withdrawal function (§ 356a BGB) and the cancellation button (§ 312k BGB)
  exist (`/cancel`); mention how to use them.

### Refunds & warranty chapter

What happens with misprints, damaged deliveries, failed generations; refund
of unused credits only where the law requires it; statutory warranty is not
limited.

### AI-generated content chapter (EU AI Act Art. 50)

Which content is AI-generated (text, illustrations), which models/providers in
general terms, that results can contain errors and should be checked before
ordering, how uploaded photos are used and not used, labelling of generated
images if applied. Transparency duties under Art. 50 apply from 2 August 2026;
flag the exact obligations (provider vs. deployer) for the lawyer.

### Accessibility chapter (BFSG)

Only once the shop is above the micro-enterprise threshold for services
(10 or more employees **or** more than €2 million annual turnover/balance
sheet), or if the user wants it voluntarily: conformity statement, known
limitations, contact for barriers, market surveillance authority.

### Copyright & DMCA chapter (US)

Notice-and-takedown procedure under 17 U.S.C. § 512(c), what a notice must
contain, counter-notices, repeat-infringer policy, the designated agent (must
be registered with the US Copyright Office; ask question 32).

---

## Your Privacy Choices — `privacyChoices` (US, CCPA/CPRA)

Only if personal information is sold or shared for cross-context behavioural
advertising. How to opt out, honouring Global Privacy Control, authorised
agents.

## Affiliate Program Terms — `affiliates`

B2B-style terms: eligibility, how referrals are attributed (cookie/link,
duration), commission and payout, prohibited promotion (no brand bidding, no
spam, no misleading claims, disclosure of the affiliate relationship),
termination, tax responsibility, liability. Read `functions/src/affiliates`
for the actual rules.
