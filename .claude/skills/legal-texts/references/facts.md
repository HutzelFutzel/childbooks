# Business details (placeholders)

The authoritative list is `LEGAL_FACTS` and `DERIVED_LEGAL_FACTS` in
`books-frontend/src/core/config/legalFacts.ts`. This page explains how to use
each one in a text. Syntax: `{{key}}` (spaces inside the braces are allowed).

| Placeholder | What it is | When it's filled | Use in |
| --- | --- | --- | --- |
| `{{business.legalForm}}` | Legal form, as a label ("GmbH", "Sole trader (Einzelunternehmen)") | always | rarely needed in texts |
| `{{business.name}}` | Legal name: a sole trader's full name, or the company name with its legal form | always | Imprint, Privacy (controller), Terms (contract partner) |
| `{{business.tradingName}}` | Brand ("Childbook Studio") | optional | Imprint ("handelnd unter …"), Terms intro |
| `{{business.representative}}` | Managing director | UG / GmbH | Imprint ("Vertreten durch") |
| `{{address.street}}` `{{address.postalCode}}` `{{address.city}}` `{{address.country}}` | Address parts | always | when the address must sit on one line |
| `{{contact.email}}` | Legal email | always | Imprint, Terms (withdrawal address), Privacy fallback |
| `{{contact.phone}}` | Phone | optional | Imprint |
| `{{contact.privacyEmail}}` | Privacy email | optional | prefer `{{contact.privacyEmailOrLegal}}` |
| `{{contact.website}}` | Website URL | optional | Terms scope, Privacy |
| `{{register.court}}` `{{register.number}}` | Commercial register | e.K. / UG / GmbH | Imprint |
| `{{tax.vatId}}` | USt-IdNr. | only if one exists | Imprint |
| `{{tax.businessId}}` | Wirtschafts-ID (W-IdNr.) | only once issued | Imprint |
| `{{content.responsible}}` | Responsible for content (§ 18 (2) MStV) | always (blog) | Imprint |
| `{{privacy.dpo}}` | Data protection officer (name and contact) | only if appointed | Privacy |
| `{{privacy.authority}}` | Supervisory authority | optional, recommended | Privacy (right to complain) |

Derived (computed, never entered):

| Placeholder | Becomes |
| --- | --- |
| `{{address.full}}` | Street / postal code + city / country, on separate lines. Put it on its own line. |
| `{{business.displayName}}` | "Name, trading as Brand", or just the name |
| `{{contact.privacyEmailOrLegal}}` | The privacy email, or the legal email when there is none |

## Rules

- A line that only makes sense with an optional fact (VAT ID, phone, DPO,
  register) is written **only when the user confirmed the fact exists**.
  Empty placeholders render as nothing, which leaves "USt-IdNr.:" dangling.
- `{{address.full}}` produces line breaks; don't put it mid-sentence. For an
  address inside a sentence, use the parts: `{{address.street}}, {{address.postalCode}} {{address.city}}`.
- The legal form changes what is required: `ug`/`gmbh` need representative and
  register; `ek` needs register; `soleTrader` needs neither, and the legal name
  must be the owner's full first and last name.
- Values are escaped when filled in, so they can't break Markdown or HTML.

## Adding a fact

When a text needs a fact that isn't in the list and will be repeated or may
change (a second contact, a DPO email, a returns address):

1. Add it to `LEGAL_FACTS` in `legalFacts.ts` (key `group.name`, label, group,
   need, hint, placeholder).
2. Add a row here.
3. `yarn check:legal` must still pass (it checks keys are unique and dotted).

The admin's Business details form and the editor's *Insert detail* menu pick it
up automatically.
