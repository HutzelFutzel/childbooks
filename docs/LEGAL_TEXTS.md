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

## Not covered here (needs product work)

- A checkbox at checkout for digital products, where the buyer explicitly
  agrees that the right of withdrawal ends once delivery starts (§ 356(5) BGB),
  with a record of the consent.
- A "withdraw from contract" button (§ 356a BGB, since 19 June 2026), and a
  "cancel contracts here" button (§ 312k BGB) if subscriptions are sold.
- The "zahlungspflichtig bestellen" wording of the order button (§ 312j BGB).
