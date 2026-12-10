---
name: product-changes
description: What else must change when anything that is sold changes - a print format or variant, the ebook, a Spark pack or gift, a membership plan, or a new kind of purchase - across prices and currencies, markets and shipping, Stripe (price_data, plan prices, tax codes, metadata, webhook), quotes, coupons/campaigns/referrals, fulfillment, refunds, invoices, legal notices, storefront/SEO, analytics, emails and tests. Use whenever adding, editing, repricing, renaming, retiring or deleting a product, plan or pack; touching products.ts, plans.ts, sparks.ts, pricingSettings, markets, shipping, coupons, PaymentKind/PurchaseKind or any /checkout/* route; or changing how checkout, payment or invoicing reads a product.
---

# Product changes

Something sold here is one of five **kinds**. Each kind has one source of truth, and almost everything downstream reads a *projection* of it or a *snapshot* frozen at payment. Most bugs come from breaking one of those links: a projection that wasn't rebuilt, a snapshot that now points at nothing, or a kind someone forgot in a hard-coded list.

| Kind (`PaymentKind`) | What it is | Source of truth | Public projection | Sold in Stripe as |
| --- | --- | --- | --- | --- |
| `order` | Printed book (format × variant → SKU) | `adminSettings/products` (`functions/src/products.ts`), schema `books-frontend/src/core/config/products.ts` | `appConfig/products` via `projectPublic` / `reprojectPublicProducts` | inline `price_data`, `metadata.sku`, `tax.bookTaxCode` |
| `ebook` | The digital edition: one product, no id | `PricingSettings.ebook` in `appConfig/pricingSettings` | same doc | inline `price_data`, `ebook.taxCode` |
| `sparkPack` | Spark pack | `appConfig/sparks` (`core/config/sparks.ts`) | same doc | inline `price_data`, `tax.sparkTaxCode` (no Stripe Tax if unset) |
| `sparkGift` | A pack bought for someone else | the same pack + `sparkGifts/{code}` after payment | – | inline `price_data` |
| `subscription` | Membership plan | `adminSettings/plans` (`functions/src/plans.ts`, `core/config/plans.ts`) | `appConfig/plans` (active price points only) | **synced Stripe Product + Price** per environment (`syncPlanToStripe`) |

Three facts decide most answers:

1. **Only plans have Stripe Product/Price objects.** Everything else is priced by our server at checkout. Changing a book, ebook or pack price never needs anything done in Stripe. Changing a plan price mints a new Stripe Price, and existing subscribers stay on the old one.
2. **A payment is a frozen snapshot.** `payments/{id}` stores description, items, quote and `fulfillment.productSku`. Invoices are built from the Stripe Checkout line items and stored. Past orders, invoices and credit notes do not read the catalog again. The exceptions: reorder, finance and analytics names, and plan resolution by price id (see Retire).
3. **Prices are quoted, then honoured.** Print quotes (`checkoutQuotes`, 30 min TTL) keep the old price until they expire. Digital quotes (ebook/pack/gift) are refused with `priceChanged` once the price moves. Both are expected.

## Golden rules

- **Retire, never delete**, while anything references the item: past payments, subscribers, coupons, campaigns. Delete only drafts that were never sold.
- **Never remove a plan's price point (currency × interval) or clear its Stripe ids.** Renewal webhooks resolve the plan by price id (`resolvePlanByPriceId`). A missing id means no Spark grant and a critical alert.
- **Every price needs every required currency.** `REQUIRED_CURRENCIES` is USD, EUR and GBP (`core/config/currencyCoverage.ts`). The admin tabs flag gaps; don't ship with gaps.
- **Rebuild the projection** after changing anything a product's public price depends on: pricing settings, plans, markets, shipping, coverage. The admin routes do it. A script or direct Firestore write must call `reprojectPublicProducts()` (plans: `refreshProductsForPlans()`).
- **Both environments.** Print formats need `verifiedIn[env]` covering the page range in sandbox *and* live. Plans sync only to the active environment until you run *Sync live*. `goLiveReadiness` (`functions/src/readiness.ts`) fails otherwise.
- **Server decides the price.** Never trust an amount from the client. Every new checkout path goes through a server quote and `earnedDiscount`.
- **Money in minor units** only via `core/billing/minorUnits.ts` (`toMinorUnits`, `minorStep`). Don't write another conversion table (see Known traps).
- **Names are single admin strings**, not translated: `presentation.name`, `pack.label`, plan name. Interface words around them are in `messages/en.json` and `de.json`. Add both.

## What are you changing?

### A. Add a product of an existing kind

**Print format**
1. Add it in Admin → Catalog → Products, or add a row to `LULU_BOOK_FORMATS` (`core/fulfillment/lulu/products.ts`) and Seed. New products start `draft`.
2. Trim × binding must be unique: it is the `/print-pricing/<slug>` URL (`formatSlug`) and a sitemap entry.
3. Variants, page range, costs and price tiers for every required currency.
4. **Verify** in sandbox and live. Let the coverage sweep or a reproject make it `offerable`.
5. Pictures under `book/<id>` (`appConfig/catalogMedia`). Access `planIds` if it is members-only.
6. Coupons or campaigns that should include it: add its id to their `productIds`.
7. `yarn check:pricing`. Also `yarn check:print` if you edited the curated Lulu list. New binding, variant option, shipping method or provider? Those are enums: see [kind-registry.md](kind-registry.md#print-specific-enums).

**Spark pack**
1. Add it in Catalog → Packs: id (permanent; it is written into payment metadata), label, sparks, bonus, prices per required currency.
2. Pictures under `pack/<id>`. Check `tax.sparkTaxCode` is set, or it sells without Stripe Tax.
3. Duplicated pack-picking logic must still pick sensibly: `ui/layout/SparksBadge.tsx` and `ui/account/SparksAccountContent.tsx`.

**Membership plan**
1. Create it in PlansTab with prices per currency and interval. Saving syncs the active environment. Then **Sync live** before release.
2. Set its perks: member ebook price (`ebook.planPrices[planId]`), print discount, Spark grant and `actionMultipliers`. Check the break-even findings (`discountPolicy.ts`, ConfigHealthPanel).
3. Add it to the **Stripe Billing Portal** configuration in the Dashboard if people should switch to it there. No code does this.

### B. Change price, currency or attributes

| Change | Also do / know |
| --- | --- |
| Print price or tiers | Saved through admin: reprojected. Open quotes keep the old price ≤30 min. Plan discounts are re-clamped. |
| Pack or ebook price | Open digital quotes are refused with `priceChanged`, which is expected. If you change defaults in `sparks.ts`/`products.ts`, update the hard-coded ids and prices in `scripts/e2e-quote-emulator.mjs`. |
| Plan price | New Stripe Price is minted, old one archived, old subscribers keep theirs. Keep the old price point. Sync live. |
| Add a currency | Price every product, variant delta, pack, ebook and plan in it (coverage gaps). Check `MARKET_CURRENCY` (`core/config/countries.ts`) and minor units. |
| Markets, shipping, fx, tax settings | Use the admin routes; they reproject. A closed market auto-refunds paid orders at placement. |
| Tax code | Pricing/Ebook settings, then Admin → Stripe health (`stripeHealth` validates book, ebook and spark codes; plans use the account default). |
| Trim or binding | Changes the SEO URL and sitemap. Projects store `productSku`: check cover geometry and page rules for existing books (`yarn check:print-geometry`). Re-verify. |
| Variant / SKU | Re-verify in both environments. SKU code tables: `core/fulfillment/lulu/skuAxes.ts`. |
| Name or description | Applies from the next sale (Stripe line name, invoice line). Past invoices stay as issued. Plan names re-sync to Stripe. |
| Legal or waiver wording | Bump `DIGITAL_WAIVER_TEXT_VERSION` (`core/config/consumerLaw.ts`). Update `docs/LEGAL_TEXTS.md`. `yarn check:legal`. |
| Marketing copy with a price or perk | Search `messages/*.json`, `ui/marketing/printOffers.ts`, `core/config/pricingFaq.ts` and `app/llms.txt/route.ts` for stale claims. |

### C. Retire or remove

- **Print format:** set `status: "retired"`. It leaves the storefront, sitemap and llms.txt. Paid orders still fulfil from their stored SKU, and finance and analytics still map the SKU to the id. Reorder of that format is refused ("isn't available anymore"); say so in the change. Delete instead splits finance history into `print:<sku>` keys and orphans coupon `productIds`.
- **Pack:** set it inactive. Past payments carry `packId` and `sparks`. Remove it from coupon `productIds`.
- **Ebook:** disable it. Existing downloads stay; only a full refund revokes one.
- **Plan:** use *Retired (hidden, subs kept)*. **Never delete a plan that has or had subscribers**: `deletePlan` drops it from config, then renewals can't resolve their price id. Also clear `ebook.planPrices[planId]`, coupon/campaign `planIds` and product access `planIds`. Retired plans vanish from the public projection, so the UI shows those subscribers as free while the server still honours them. Check the screens they see.

### D. A new kind of purchase

This touches about 30 hard-coded unions, lists and switches, and an unknown kind **silently falls back** to `order`/`print` in several of them. Work through [kind-registry.md](kind-registry.md) top to bottom, ticking each item, then:

1. **Checkout route** `/checkout/<kind>` in `functions/src/stripe.ts`, copying the ebook/pack pattern:
   - server quote (`DigitalQuoteInputs` or a new one)
   - `earnedDiscount` with a `DiscountItemType`
   - `createCheckoutSession`, which keeps adaptive pricing off and adds VAT-id collection
   - `price_data` with a configured tax code
   - metadata `{paymentId, uid, kind, quoteId, …}` on the session **and** `payment_intent_data`
   - `affiliateChargeMetadata`
   - `createPendingPayment`
2. **Webhook:** delivery in both `checkout.session.completed` and `payment_intent.succeeded`, idempotent on paymentId. Then finance kind and category, `paymentDimensions`/`productKey`, `charge.refunded` behaviour (revoke? claw back?), and whether `reconcilePendingCheckouts` (order-only today) must cover it.
3. **Config and admin:**
   - schema with private and public docs, admin routes and tab
   - tax-code setting plus a `stripeHealth` check
   - currency coverage area and catalog media scope
   - economic findings
   - `yarn check:admin-routes` (rebuilds the admin search index check)
4. **Legal:** `withdrawalEligibility`, a waiver if digital, § 312j "buy now" button wording, `docs/LEGAL_TEXTS.md`.
5. **Invoices:** automatic through Checkout line items. Add a `KNOWN_KINDS` label and decide `excludedKinds` (`docs/INVOICES.md`, "New products").
6. **People-facing:**
   - `PurchaseConfirmation`, account Orders section
   - en + de strings
   - emails (`functions/src/email/triggers.ts`), Slack (`formatPurchaseSlackMessage`), `purchaseLabel`
   - funnel and analytics labels
   - the payment step's order recap (one per kind)
7. **Tests:** extend the coupon, discount-stack and quote invariants and `e2e-quote-emulator.mjs`.

## Checkout and payment UI

Buyers pay either on Stripe's hosted page or in the app (Stripe Elements on the same Checkout Session, `ui_mode: "elements"`). An admin switch decides (`appConfig/checkout.inApp`, Admin → Analysis → Payments → "Where buyers pay"), and it can't go on without a publishable key for the active environment (Admin → System → Secrets → Integration settings, env fallback `STRIPE_SANDBOX_PUBLISHABLE_KEY` / `STRIPE_LIVE_PUBLISHABLE_KEY`; same mode as the secret key). New keys and settings follow the [config-keys](../config-keys/SKILL.md) skill.

Payment-step tracking (`functions/src/checkoutTracking.ts`, collection `checkoutSessions`, shown in Admin → Analysis → Payments → "Inside the payment step"):

- Every session made through `createCheckoutSession` is recorded with its kind, amount and where it is paid. A new purchase kind is covered by calling it; never call `checkout.sessions.create` directly.
- The in-app `PaymentPanel` reports its moments with `trackPaymentStep`: shown, loaded, method, pay, declined, form error. Only step facts and Stripe codes are sent, never what the buyer typed.
- Webhooks and `POST /checkout/cancel` set the outcome (paid, processing, closed, expired) and Stripe's failure reason.
- Account erasure de-identifies these records (`gdpr.ts`). They are never synced to dev (`devSync/rules.ts`).
- No email is sent from this data. A "finish your purchase" reminder needs confirmed (double opt-in) marketing consent first.

- **Server (`functions/src/checkoutUi.ts`).** Every `/checkout/*` route builds its session as before, then passes `{ inApp: await wantsInAppPayment(req.body) }` to `createCheckoutSession` and answers with `checkoutStartReply(session)`: either `{url}` or `{clientSecret, publishableKey, …}`. A new route must do both, or it silently stays hosted-only. `toInAppSessionParams` turns `success_url` into `return_url` and drops `cancel_url` and `custom_text`, which Elements refuses. Anything a new kind puts in `custom_text` (a notice, a waiver) must also be shown in the app before the session is created.
- **Client.** `platform/payments.ts` returns a `CheckoutStart`. Hand it to `beginPayment(start, recap)` (`ui/checkout/payment/beginPayment.ts`), which opens the shared `PaymentSheet` or redirects. Never write `window.location.href = url` for a checkout. Add the kind to `PaymentRecapKind` and its icon in `PaymentSheet.tsx`. The print order shows the same `PaymentPanel` inline as section 3 of `OrderDialog`.
- **Wording (§ 312j BGB).** The button that actually charges is the panel's ("Zahlungspflichtig bestellen · €x" / "subscribe" for subscriptions). While `useAppConfigStore().inAppPayment` is on, the button that only opens the pay step must say `checkout.legal.continueToPayment`, and the "takes you to secure payment" `BindingOrderNote` belongs in the panel (`inApp`), not next to that button.
- **What needs no change.** The panel reads line items, discounts, tax, shipping and the total **from the session**, so new products and prices need nothing there. Card data stays in Stripe's iframes. Don't build card inputs and don't fork the panel; add a kind to it.

## Known traps (verify before relying on them; fix if you're in the area)

- `functions/src/plans.ts` has its own `toMinor` that treats ISK as zero-decimal. `core/billing/minorUnits.ts` treats ISK and UGX as two-decimal. So an ISK plan price would be minted in Stripe at the wrong scale. Use `toMinorUnits`.
- `deletePlan` archives only the legacy `stripeProductId`, and the PlansTab delete has no confirmation.
- Subscription sessions don't write `planId` metadata. Refund and tax dimensions for memberships fall back to a bare `plan` key.
- Refunding a pack or gift does not take back the Sparks (`reverseGrantedSparks` is used only for referral and campaign clawback). Decide deliberately for any new kind.
- Analytics `productDisplayNames` doesn't map packs: they show as a title-cased id.
- The Spark pack and gift buy buttons don't use the `checkout.legal.buyNow` wording that print, ebook and membership use. With in-app payment on, the pay step's button carries it; with it off, they still don't.
- `messages/en.json` `marketing.features` says a digital edition is included with every book, but the ebook is a separate, toggleable paid product.

## Before finishing

Run whatever applies, and state in your summary which ones you ran and what you did not check:

```bash
yarn check:pricing && yarn check:quote && yarn check:discounts && yarn check:coupons && yarn check:campaigns
```

```bash
yarn check:legal && yarn check:fulfillment && yarn check:admin-routes
```

Then go back over the checklist above and list in your summary what was done in code, what the admin must still do in the UI (verify, sync live, Billing Portal, pictures), and what changes for existing customers (quotes, reorder, subscribers on old prices).
