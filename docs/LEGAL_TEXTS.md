# Legal texts — how to publish them

Everything is in **Admin → Legal & Privacy → Documents**. No deploy is needed.

## The footer stays short

You're registered in Germany, so the **Imprint** and the **Privacy Policy**
each need their own clearly labelled link on every page. Combined with the
**Terms**, the footer shows only:

> Imprint · Privacy · Terms · Cookie settings

(plus "Your Privacy Choices" for the US, once you use ad pixels or pass the
CCPA thresholds).

Everything else is a **chapter** of one of those three pages, and still has its
own link that the cookie banner and checkout use:

| Document | Lives in | Link |
| --- | --- | --- |
| Right of withdrawal + model form | Terms | `/legal/terms#withdrawal` |
| Refunds & warranty | Terms | `/legal/terms#refunds` |
| AI-generated content | Terms | `/legal/terms#ai` |
| Accessibility | Terms | `/legal/terms#accessibility` |
| Copyright & DMCA (US) | Terms | `/legal/terms#copyright` |
| Cookies | Privacy | `/legal/privacy#cookies` |

When you order the texts, ask for these chapters to be **inside** the Terms or
the Privacy Policy, each with its own heading. A chapter link jumps to the
first heading listed under *Starts at heading*. The defaults cover the usual
English and German headings ("Right of withdrawal", "Widerrufsbelehrung", …).
If your heading reads differently, add it there. When you paste a text, the
editor lists its headings and warns about any chapter it can't find.

`/legal` lists every live document and chapter.

## Publish a document

1. **Checklist** (top of the tab): click **Add all missing**, or add single
   documents, then **Save documents**. Chapters are attached to the Terms or
   Privacy Policy automatically.
2. For **Imprint, Privacy, Terms**, click **Paste text**, choose the language
   tab (English, Deutsch), paste, check **Preview**, then click **Save &
   publish text**. You can also set *Published as* → *External URL* instead.
3. Markets: Imprint, Privacy, Terms and the withdrawal notice apply to **all
   markets** (German law applies whoever buys). US-only chapters (DMCA, Your
   Privacy Choices) need **US mode**. **EU mode** is only for documents you
   explicitly mark "EU only".

A document goes live, in the footer, at signup, on `/legal` and in the sitemap,
once it, or the document it's a chapter of, has a text **and** its market is
on. The status badge on each card says what is missing.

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
