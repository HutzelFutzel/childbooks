# Where a kind of purchase is hard-coded

Every place below lists, switches on or labels the kinds of purchase. A new kind must be added to **each**, or it will be mislabelled, under-reported or silently treated as a printed book. Paths: `F/` = `functions/src/`, `FE/` = `books-frontend/src/`. Search by symbol; line numbers drift.

## Payment and checkout

- [ ] `PaymentKind`: `F/payments.ts`
- [ ] Client payment kind union and the `mapPayment` whitelist: `FE/platform/payments.ts` (unknown kinds become `"order"`)
- [ ] `PurchaseKind`: `FE/state/checkoutUiStore.ts`, and the switch in `FE/ui/checkout/PurchaseConfirmation.tsx`
- [ ] `DigitalQuoteInputs.kind`: `FE/core/billing/printQuote.ts`
- [ ] Webhook branches on `metadata.kind` in `F/stripe.ts` `handleEvent`:
  - grants and delivery
  - the quote-mismatch check
  - tax remitted
  - finance category ternaries
  - `charge.refunded`
  - the `payment_intent` kind default, which falls back to `order`
- [ ] `purchaseLabel`: `F/stripe.ts`
- [ ] In-app payment: the route passes `{ inApp: await wantsInAppPayment(req.body) }` and replies with `checkoutStartReply`; the client calls `beginPayment` with a recap; `PaymentRecapKind` and its icon in `FE/ui/checkout/payment/PaymentSheet.tsx`
- [ ] `reconcilePendingCheckouts` scope: `F/stripe.ts` and `F/payments.ts` (order only today)

## Discounts, referrals, campaigns, affiliates

- [ ] `DiscountItemType` and `DISCOUNT_ITEM_LABELS`: `FE/core/config/discountImpact.ts`
- [ ] Literal copies of the item types:
  - `COUPON_ITEM_TYPES` in `FE/core/config/coupons.ts`
  - `FE/core/config/referral.ts`
  - `FE/core/config/campaigns.ts`
  - `campaignImpact.ts`
  - `referralImpact.ts`
- [ ] `itemTypeForPaymentKind`: `F/campaigns/index.ts` (unknown kinds become `print`)
- [ ] `COMMISSIONABLE_KINDS` and `KIND_LABELS`: `FE/core/config/affiliates.ts`; `categoryFor`: `F/affiliates/mirror.ts`

## Money, finance, analytics

- [ ] `FinanceKind` and `productKey` families: `F/finance.ts`
- [ ] `parseProductKey`, `FAMILY_LABELS` and `productDisplayNames`: `F/analytics.ts`; the maps in `FE/ui/admin/analysis/ProductsAnalysis.tsx`
- [ ] Funnel `KIND_LABELS`: `FE/ui/admin/analysis/FunnelCard.tsx`; kind labels in `FinanceAnalysis`
- [ ] `paymentDimensions`: `F/stripe.ts`
- [ ] Daily summary counts: `F/dailySummary.ts`
- [ ] `CoverageArea`: `FE/core/config/currencyCoverage.ts`
- [ ] `EconomicFinding.area` and ConfigHealthPanel `goto`: `FE/core/config/configHealth.ts`

## Content, legal, comms

- [ ] `MEDIA_SCOPES`: `FE/core/config/catalogMedia.ts`
- [ ] `WithdrawalKind` and `withdrawalEligibility`: `FE/core/config/consumerLaw.ts`; `docs/LEGAL_TEXTS.md`
- [ ] Invoices `KNOWN_KINDS`: `F/invoices/routes.ts`; `excludedKinds` default: `FE/core/invoices/settings.ts`
- [ ] Emails: `F/email/triggers.ts`; Slack: `formatPurchaseSlackMessage` in `F/notify.ts`
- [ ] Surveys: `itemTypeForPurchaseKind` in `FE/core/config/surveys.ts`; `paymentKindToConfirmationKind` in `F/surveys/context.ts`
- [ ] Account: `FE/ui/account/sections/OrdersSection.tsx` (and Downloads, if it is digital)
- [ ] i18n: `checkout.confirmation.<kind>` and the strings around it, in `messages/en.json` **and** `de.json`

## Print-specific enums

Extend these only when adding print options, not a new kind:

- [ ] Binding: the enum in `FE/core/config/products.ts`, `BINDING_CODES` in `FE/core/fulfillment/lulu/skuAxes.ts`, and i18n `checkout.binding.*`
- [ ] Variant axes and options (`FE/core/config/variants.ts`), the SKU code tables (`skuAxes.ts`) and i18n `checkout.variant.*`
- [ ] Shipping methods: `FE/core/config/shipping.ts` and the enum in `products.ts`
- [ ] `FulfillmentProviderId`: `FE/core/config/products.ts` and `F/lulu.ts` (`fulfillmentProvider`)

## Tests

- [ ] `scripts/coupon-invariants.ts`, `discount-stack-invariants.ts`, `quote-invariants.ts`, `campaign-invariants.ts`
- [ ] `scripts/e2e-quote-emulator.mjs`, which hard-codes pack ids and prices, the ebook price and a print SKU
