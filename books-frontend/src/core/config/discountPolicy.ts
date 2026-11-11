/**
 * Is this discount too generous? Answered when an admin SAVES it, never at checkout.
 *
 * A buyer who holds a valid coupon, a plan perk or a member price must simply get
 * it: checkout does no clamping and no break-even check, because a discount the
 * business meant to give (an internal order, a give-away, a make-good) is not a
 * bug. The cost of that promise is that the one place to catch an accident is the
 * moment the discount is created, and that the admin is told exactly what and why.
 *
 * Two kinds of finding:
 *   - `error`   — refused on save. Only for what has a deliberate escape hatch (a
 *                 coupon above the catalog ceiling needs `ignoreCatalogCeiling`).
 *   - `warning` — allowed, and said out loud: it will sell below the ceiling or
 *                 below cost, to whom, and by how much.
 *
 * Pure, so the server enforces the errors and the admin UI shows the very same
 * findings live while typing.
 */
import type { Coupon, CouponsConfig } from "./coupons";
import type { DiscountImpact } from "./discountImpact";
import type { PricingSettings } from "./products";

export interface PolicyIssue {
  severity: "error" | "warning";
  /** Stable identifier, for tests and for the UI to key on. */
  code:
    | "above_ceiling"
    | "above_ceiling_allowed"
    | "above_ceiling_public"
    | "above_ceiling_draft"
    | "plan_above_ceiling"
    | "plan_below_cost"
    | "ebook_below_floor";
  /** The coupon / plan / item this is about. */
  subjectId: string;
  /** Written for the admin about to save: what is wrong and why it matters. */
  message: string;
}

/** The percentage a coupon takes off at most, or null when it isn't a percentage. */
function couponPercent(coupon: Coupon): number | null {
  return coupon.mechanic.kind === "percentOff" ? coupon.mechanic.percentOff : null;
}

/** Whether a coupon is reachable without being granted or targeted (a public code). */
function isPublicCoupon(coupon: Coupon): boolean {
  return coupon.issuance === "sharedCode";
}

/**
 * Findings for the coupon catalog.
 *
 * A percentage coupon above the catalog ceiling (`PricingSettings.maxDiscountPct`)
 * is refused while it is live unless it opts out with `ignoreCatalogCeiling`.
 * The ceiling is not clamped at checkout, so without this the badge would promise
 * more than the checkout gave — the bug this exists to prevent — or, the other way
 * round, the checkout would hand out more than anyone intended.
 */
export function couponPolicyIssues(
  config: Pick<CouponsConfig, "coupons">,
  settings: Pick<PricingSettings, "maxDiscountPct">,
): PolicyIssue[] {
  const ceiling = settings.maxDiscountPct;
  const out: PolicyIssue[] = [];
  for (const coupon of config.coupons) {
    const pct = couponPercent(coupon);
    if (pct == null || pct <= ceiling) continue;
    const over = `${trim(pct)}% is above the catalog ceiling of ${trim(ceiling)}%`;
    const live = coupon.status === "active";
    const override = coupon.restrictions.ignoreCatalogCeiling;

    if (!override) {
      if (live) {
        out.push({
          severity: "error",
          code: "above_ceiling",
          subjectId: coupon.id,
          message:
            `"${coupon.name}": ${over}. Checkout applies a coupon exactly as saved, so this ` +
            `would give customers ${trim(pct)}% off. Lower it to ${trim(ceiling)}% or less, ` +
            `raise the ceiling in Financial settings, or turn on "Allow above the catalog ceiling" ` +
            `on this coupon if it is meant to be that generous.`,
        });
      } else {
        out.push({
          severity: "warning",
          code: "above_ceiling_draft",
          subjectId: coupon.id,
          message:
            `"${coupon.name}": ${over}. It can't go live like this — lower it, or turn on ` +
            `"Allow above the catalog ceiling" before activating.`,
        });
      }
      continue;
    }

    out.push({
      severity: "warning",
      code: isPublicCoupon(coupon) ? "above_ceiling_public" : "above_ceiling_allowed",
      subjectId: coupon.id,
      message: isPublicCoupon(coupon)
        ? `"${coupon.name}": ${over}, and anyone who has the code can use it. ` +
          `Make sure the redemption limits and budget are what you want.`
        : `"${coupon.name}": ${over}. Allowed because "Allow above the catalog ceiling" is on.`,
    });
  }
  return out;
}

/** Only the findings that block a save. */
export function policyErrors(issues: PolicyIssue[]): PolicyIssue[] {
  return issues.filter((i) => i.severity === "error");
}

/** The messages of the blocking findings, joined for one thrown error. */
export function policyErrorMessage(issues: PolicyIssue[]): string {
  return policyErrors(issues)
    .map((i) => i.message)
    .join(" ");
}

/**
 * Warnings for the plans' print perks.
 *
 * A plan's print discount is applied exactly as advertised, so an admin gets told
 * which products it would sell below cost (`printImpacts` are the catalog's print
 * rows for a buyer with no perks, so their break-even is the deepest TOTAL
 * discount off the sticker), and whether it is above the catalog ceiling.
 */
export function planPolicyIssues(
  plans: { id: string; name: string; printDiscountPct: number }[],
  printImpacts: DiscountImpact[],
  settings: Pick<PricingSettings, "maxDiscountPct">,
): PolicyIssue[] {
  const out: PolicyIssue[] = [];
  for (const plan of plans) {
    const pct = plan.printDiscountPct;
    if (!(pct > 0)) continue;
    if (pct > settings.maxDiscountPct) {
      out.push({
        severity: "warning",
        code: "plan_above_ceiling",
        subjectId: plan.id,
        message:
          `${plan.name}: a ${trim(pct)}% print discount is above the catalog ceiling of ` +
          `${trim(settings.maxDiscountPct)}%. Members get it in full at checkout.`,
      });
    }
    const losing = printImpacts.filter((i) => i.basePct === 0 && pct > i.breakEvenDiscountPct);
    if (losing.length > 0) {
      const names = losing.map((i) => `${i.itemLabel} (breaks even at ${trim(i.breakEvenDiscountPct)}%)`);
      out.push({
        severity: "warning",
        code: "plan_below_cost",
        subjectId: plan.id,
        message:
          `${plan.name}: a ${trim(pct)}% print discount sells below cost on ${names.join(", ")}. ` +
          `Members get it in full, so each of those orders loses money.`,
      });
    }
  }
  return out;
}

/**
 * Warning for the ebook settings: a member price plus the print-bundle discount
 * can add up to less than the processor's fixed fee, and a buyer who qualifies
 * for both pays exactly that.
 */
export function ebookPolicyIssues(
  ebookImpacts: DiscountImpact[],
  fmt: (amount: number, currency: string) => string,
  floorFor: (currency: string) => number,
): PolicyIssue[] {
  const out: PolicyIssue[] = [];
  for (const impact of ebookImpacts) {
    const floor = floorFor(impact.currency);
    if (impact.listPrice < floor) {
      out.push({
        severity: "warning",
        code: "ebook_below_floor",
        subjectId: `${impact.itemId}:${impact.currency}`,
        message:
          `${impact.currency}: ${impact.buyerLabel} pays ${fmt(impact.listPrice, impact.currency)}, ` +
          `below the ${fmt(floor, impact.currency)} that covers the payment fee. ` +
          `That buyer gets the ebook at a loss.`,
      });
    }
  }
  return out;
}

function trim(n: number): string {
  return String(Math.round(n * 100) / 100);
}
