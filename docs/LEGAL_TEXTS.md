# Legal texts — how to publish them

Everything is in **Admin → Legal & Privacy → Documents**. No deploy is needed.

## Publish a document

1. **Checklist** (top of the tab): click **Add all missing**, or add single
   documents. Each comes pre-filled with label, address (`/legal/…`), market,
   footer and signup placement. Click **Save documents**.
2. For each document, pick how it's published:
   - **Text pasted here**: click **Paste text**, choose the language tab
     (English, Deutsch), paste, check **Preview**, click **Save & publish text**.
     It is served at `/legal/<address>`.
   - **External URL**: set *Published as* → *External URL* and paste the link
     (for example a legal-text provider that updates the text for you).
3. Switch the document's **market** on (Markets → EU mode / US mode).
   EU-only documents (Imprint, Right of Withdrawal) stay hidden until EU mode
   is on, and US-only documents (DMCA, Your Privacy Choices) until US mode is on.

A document goes live, in the footer, at signup, on `/legal` and in the sitemap,
only once it has a text or URL **and** its market is on. The status badge on
each card says what is missing.

## What you can paste

- **Markdown** or plain text (blank lines become paragraphs).
- **HTML** as delivered by legal-text generators (eRecht24, IT-Recht Kanzlei,
  Händlerbund, Termly, iubenda, …). The format is detected on the first paste.
  Scripts, styles, iframes and event handlers are stripped, so only the text
  and its structure are kept.
- At most 200,000 characters per language.

Visitors see the language that matches their saved language or their
browser's language. If there is no text in that language, they see English,
and otherwise whichever language exists. `?lang=de` forces a language. Paste
German texts at least for the EU documents.

## Changing a text later

- **Typo or wording fix:** paste the corrected text. It replaces the archived
  text of the current version.
- **Material change:** first raise the document's **Version** (and set an
  **Effective date**), click **Save documents**, then paste the new text. The
  previous version stays in the archive (*Archived versions* → *View*). Users
  then accept the new version at their next signup, and **Notify users** emails
  everyone a link.

Every saved text is archived per version and language in
`legalTexts/{id}/versions` (only admins can read it). The archive shows which
wording users accepted under a given version. Removing a text or a document
does not delete its archive.

## Where things are stored

| What | Where | Who can read it |
| --- | --- | --- |
| Document list, roles, versions, markets | `appConfig/legal` | public |
| Current text per language | `legalTexts/{id}` | public |
| Version archive | `legalTexts/{id}/versions/{version}__{lang}` | admins (through the backend) |

Code: `core/config/legal.ts`, `core/config/legalTexts.ts`,
`functions/src/legalTexts.ts`, `app/legal/`, `ui/admin/tabs/legal/`.
Invariants: `yarn check:legal`.

## Checkout and after-sales (EU consumer law)

Code: `core/config/consumerLaw.ts` (rules, shared by frontend and backend),
`ui/checkout/ConsumerLawNotices.tsx`, `ui/checkout/WithdrawalControl.tsx`,
`app/cancel/`, `functions/src/consumerRights.ts`. Copy: `checkout.legal.*` and
`contracts.*` in `messages/*.json`. Invariants: `yarn check:legal`.

The rules apply to everyone once **EU mode** is on, and before that to buyers
located in the EEA (geo guess).

| Requirement | Where |
| --- | --- |
| § 356(5) BGB: consent to immediate delivery of an ebook | Unticked checkbox in the ebook checkout. The server refuses a paid ebook checkout without it (`waiver_required`) and records it on the payment (`digitalWaiver`: time, text version, language, withdrawal notice version) and in the Stripe session metadata. Restated next to Stripe's pay button and in the `ebook_purchase_confirmation` email. Bump `DIGITAL_WAIVER_TEXT_VERSION` whenever the wording changes. |
| § 312g(2) no. 1 BGB: personalised books have no right of withdrawal | Note above the print order button, linking the withdrawal notice, and in the `order_confirmation` email. |
| § 312j(3) BGB: order button wording | "Buy now" / "Zahlungspflichtig bestellen" on the print and ebook buttons, "Subscribe now" / "Zahlungspflichtig abonnieren" on plans. |
| § 356a BGB: withdrawal function | **Withdraw from contract** on eligible purchases in Account → Payments (Sparks packs and gifts, ebooks without a waiver, within 14 days), and the public form at `/cancel?type=withdraw`. |
| § 312k BGB: cancellation button | **Cancel contracts here** in the footer and the Help menu (EU mode) → `/cancel`, no login needed. A signed-in subscriber's ordinary cancellation is applied at once (ends at the period end). |

Every declaration is stored in `contractDeclarations/{ref}`, confirmed to the
consumer by the `contract_declaration_received` email (content and time
received) and raised in the admin inbox (`consumer.cancellation` /
`consumer.withdrawal`). **Refunds after a withdrawal are made by support.**

Open points for a lawyer's review are listed in the pull request.
