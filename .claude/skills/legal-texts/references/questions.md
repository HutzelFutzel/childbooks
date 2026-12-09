# Questions

Ask only what is **required** for the documents being written and not already
known (conversation, code, Business details). Group the questions into as few
rounds as possible: choices through `AskUserQuestion`, free-text facts in one
chat message.

Legend: **R** required, no safe default: must be asked. **D** has a safe
default: use it and mention it instead of asking. **C** only if the condition
holds.

## Everyone (any document)

| # | Question | Kind | Why it matters |
| --- | --- | --- | --- |
| 1 | Legal form: sole trader, e.K., UG, GmbH, other? | R | Decides name format, representative, register, liability wording |
| 2 | Legal name (full first + last name for a sole trader) | R → Business details | Imprint, Privacy, Terms |
| 3 | Address where legal post is received (no PO box) | R → Business details | Imprint, withdrawal address |
| 4 | Legal email that is set up and monitored | R → Business details | § 5 DDG; withdrawal declarations |
| 5 | Which languages? | D: German + English | |
| 6 | Which markets are actually targeted (EU only, also US)? | R | US chapters (DMCA, CCPA), currency, governing law |

## Imprint

| # | Question | Kind |
| --- | --- | --- |
| 7 | Phone number, or another fast contact channel? | D: include a phone if given; otherwise mention the contact form as second channel and flag it |
| 8 | Brand / trading name shown with the legal name? | D: the brand from Branding config |
| 9 | Managing director(s)? | C: UG/GmbH, R |
| 10 | Register court and number? | C: e.K./UG/GmbH, R |
| 11 | VAT ID? (Kleinunternehmer often have none) | R (yes/no; the ID itself → Business details) |
| 12 | Wirtschafts-ID issued? | D: no |
| 13 | Responsible for content under § 18 (2) MStV (the blog)? | D: the owner / managing director |
| 14 | Regulated profession, supervisory authority for a licensed trade? | D: no (personalised books need no licence) |
| 15 | Consumer arbitration: willing to take part? More than 10 employees? | D: "not willing and not obliged" for ≤ 10 employees; R if more than 10 |

## Privacy Policy

Most answers come from the code (`discovery.md`). Ask only:

| # | Question | Kind |
| --- | --- | --- |
| 16 | Data protection officer appointed? (needed from 20 people regularly processing personal data, or for core activities like large-scale monitoring) | R (yes/no; name/contact → Business details) |
| 17 | Which supervisory authority (federal state of the business seat)? | D: derive from the city in Business details; confirm |
| 18 | Analytics / ad pixels / marketing emails actually switched on in production? (code may support more than is used) | R |
| 19 | Where are servers / Firebase project located (EU region)? | D: read `firebase.json` / functions region; ask only if unclear |
| 20 | Retention periods beyond the code (tax records 8 or 10 years under § 147 AO, § 257 HGB)? | D: statutory periods; flag |
| 21 | Are children themselves users, or only parents who upload children's photos? | R |
| 22 | Are uploaded photos used to train or improve AI models (own or provider's)? | R |

## Terms (AGB), withdrawal, refunds

| # | Question | Kind |
| --- | --- | --- |
| 23 | Sell to consumers only, or also businesses? | D: consumers only (B2C), state it |
| 24 | Products sold right now: printed books, ebooks, subscriptions, credit packs (Sparks), gifts, vouchers? | R, confirm against code |
| 25 | Subscription terms: initial term, renewal, notice period? | C: if subscriptions; read Stripe config first, ask what is missing |
| 26 | Countries shipped to and who pays shipping? | D: read print/markets config; ask if unclear |
| 27 | Reprint/refund policy beyond the law for misprints or damaged books? | D: statutory warranty only + reprint of faulty books; confirm |
| 28 | Rights in generated content: does the customer get a licence for private use only, or more (commercial)? | R |
| 29 | Moderation: may the shop refuse orders or remove content (e.g. third-party photos without consent)? | D: yes, state it |
| 30 | Liability limitation wording | D: standard limitation that keeps liability for intent, gross negligence, life/body/health, ProdHaftG and cardinal obligations |

## Chapters

| # | Question | Kind |
| --- | --- | --- |
| 31 | Accessibility: more than 10 employees **or** more than €2 million annual turnover? (BFSG micro-enterprise exemption for services) | R if writing the accessibility chapter |
| 32 | DMCA: designated agent registered with the US Copyright Office? | C: US market; R |
| 33 | CCPA/CPRA: ads pixels or data "sharing" for cross-context behavioural ads? Revenue over the threshold? | C: US market; R |
| 34 | Affiliate programme: commission model, payout threshold, cookie duration, tax handling | C: affiliate terms; read `functions/src/affiliates` first |

## If the user doesn't know

- Write the safer variant (the one that discloses more or promises less), and
  add the point to **For your lawyer**.
- Never write a placeholder-free guess for a fact (e.g. a made-up register
  number). Leave the line out and say what is missing.
