# Discovery: read the product before writing

Legal texts must describe what the product does. Before a Privacy Policy or
Terms, look these up (they change; never rely on an old draft). Write down
what you found in a short list, so the user can correct it.

## Processors and third countries (Privacy Policy)

Search the backend and frontend for each provider, and check which ones are
configured in production (integration settings in `functions/src/integrationSettings.ts`,
`functions/src/config.ts`, `apphosting.yaml`, `.env.example` files):

```bash
grep -rliE "stripe|lulu|openai|gemini|vertex|resend|postmark|plausible|sentry|gtag|cloudflare|recaptcha|turnstile" functions/src books-frontend/src | head -50
```

Known at the time this skill was written (verify):

| Provider | Purpose | Where in code |
| --- | --- | --- |
| Google Firebase / Google Cloud (Auth, Firestore, Storage, Functions, App Hosting) | hosting, accounts, data storage | `functions/`, `books-frontend/src/lib/firebase*` |
| Stripe | payments, subscriptions, invoices | `functions/src/stripe.ts` |
| Lulu | printing and shipping books (receives name, shipping address, book files) | `functions/src/lulu.ts` |
| OpenAI, Google Gemini / Vertex AI | story text and illustrations, incl. likeness from uploaded photos | `functions/src/ai.ts`, `likeness.ts`, `imaging.ts` |
| Resend / Postmark | transactional email | `functions/src/email/` |
| Plausible | analytics (cookieless?) | search `plausible` |
| reCAPTCHA / Turnstile (App Check) | bot protection | `functions/src/appCheck.ts` |

For each: purpose, data categories, legal basis (Art. 6(1)(b) contract,
(c) legal obligation, (f) legitimate interest, (a) consent), recipient
location, transfer mechanism (EU–US Data Privacy Framework certification or
SCCs), and whether a DPA exists (ask if unknown).

## What is stored and for how long

- Collections and retention jobs: `functions/src/cleanup.ts`, `functions/src/gdpr.ts`
  (export / deletion), `firestore.rules`.
- Uploaded photos of children: where stored, how long, whether they are sent to
  AI providers, whether they are deleted after generation
  (`functions/src/likeness.ts`, storage paths).
- Contact form: `functions/src/contact/` (what is stored, abuse checks).
- Logs and analytics events: `functions/src/logs.ts`, `analytics*.ts`.

## Cookies and similar technologies (§ 25 TDDDG)

- Consent categories and what each loads: `books-frontend/src/core/config/cookie*`,
  Admin → Cookie consent.
- localStorage / sessionStorage keys set by the app: `grep -rn "localStorage\|sessionStorage" books-frontend/src | head`.
- Strictly necessary (no consent): auth session, cart, language, consent choice.

## Sales and contract (Terms)

- Products, prices, currencies, VAT display: `books-frontend/src/core/config/` pricing,
  `functions/src/markets.ts`, Admin → Products.
- Subscriptions and credits (Sparks): `functions/src/stripe.ts`, `sparks.ts`.
- Withdrawal and cancellation flows already built: `docs/LEGAL_TEXTS.md`
  (section *Checkout and after-sales*), `core/config/consumerLaw.ts`. The Terms
  must match them (personalised-goods exception, ebook waiver, withdrawal
  function, cancellation button).
- Gifts, vouchers, coupons: `functions/src/gifts.ts`, `coupons/`.
- Affiliates: `functions/src/affiliates/`.

## Where the business is

- Business details: ask the user to read them from Admin → Legal documents →
  Business details, or to tell you. Don't read production Firestore yourself.
- Brand name: Admin → Branding (`appConfig/branding`).
