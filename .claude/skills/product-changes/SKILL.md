---
name: product-changes
description: Pitfalls when changing what the shop sells - subscription plans (adminSettings/plans), print and ebook products, their Stripe products and prices, and the admin routes that edit them. Use before adding, editing, deleting or retiring a plan or product, or changing how one is synced to Stripe or resolved from a webhook.
---

# Product changes

What is sold lives in admin-edited config (`adminSettings/plans`, the product catalog) and is mirrored into Stripe, per environment (`sandbox` and `live`). Webhooks find their way back from a Stripe id to our config, so anything that breaks that link breaks billing for people who already paid.

## Known traps

- **Deleting a plan that anyone has subscribed to.** Renewals (`invoice.paid` → `grantSubscriptionSparks` → `resolvePlanByPriceId` in `functions/src/stripe.ts`) look the plan up by the subscription's Stripe price id. Once the plan is gone from `adminSettings/plans`, every renewal grants no Sparks and raises a critical "belongs to no plan" alert. `deletePlan` in `functions/src/plans.ts` therefore refuses (`PlanInUseError`, HTTP 409 from `DELETE /admin/config/plans/:id`) when any `subscriptions/{id}` record, in any status, carries one of the plan's price or product ids, or Stripe lists a subscription on one of its prices. Use the status "Retired (hidden, subs kept)" instead. The same guard covers `PUT /admin/config/plans` (a bulk save that leaves a plan out). Lookups fail closed: if the check errors, nothing is deleted.
- **Superseded price ids are not kept on the plan.** Editing an amount mints a new Stripe Price and overwrites the id in `stripePriceIds`; only the Stripe product id is stable. Any "is this plan used?" check must match on `productId` too, not only `priceId`.
- **Stripe ids are per environment.** Use `priceIdForEnv` / `productIdForEnv` (`books-frontend/src/core/config/plans.ts`) and `getStripeFor(env)`, never the legacy single `stripePriceId` / `stripeProductId` alone: those are sandbox-only. Archiving or syncing only the legacy id leaves the live product active.
