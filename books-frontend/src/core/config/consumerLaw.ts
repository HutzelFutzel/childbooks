/**
 * EU / German consumer-law rules for checkout and after-sales, shared by the
 * frontend (what to show) and the backend (what to enforce and record).
 *
 * Pure: no React, no Firebase. Exercised by `yarn check:legal`.
 *
 * NOT LEGAL ADVICE. The rules below are an engineering reading of
 *   - § 356(5) BGB: digital content not on a physical medium. The right of
 *     withdrawal ends when delivery starts, but only if the consumer EXPRESSLY
 *     agreed to delivery before the withdrawal period ends AND acknowledged
 *     losing the right, and the trader confirmed this on a durable medium.
 *   - § 312g(2) no. 1 BGB: goods made to the consumer's specifications
 *     (personalised books) are excluded from the right of withdrawal.
 *   - § 312j(3) BGB: the order button must say "zahlungspflichtig bestellen"
 *     or something equally unambiguous.
 *   - § 356a BGB (since 19 June 2026): an electronic "withdraw from contract"
 *     function for contracts that do have a right of withdrawal.
 *   - § 312k BGB: a "cancel contracts here" button for continuing obligations
 *     (subscriptions) concluded online.
 * The wording shown to buyers lives in `messages/*.json` (`checkout.legal`,
 * `contracts`) and must be reviewed by a lawyer before EU launch.
 */
import { z } from "zod";

// ---- Where the rules apply --------------------------------------------------

/**
 * EU member states plus the EEA (Iceland, Liechtenstein, Norway), ISO-2. The
 * Consumer Rights Directive (2011/83/EU) applies to all of them; Germany's
 * BGB rules are its national implementation.
 */
export const EEA_COUNTRIES: ReadonlySet<string> = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU",
  "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES",
  "SE", "IS", "LI", "NO",
]);

export function isEeaCountry(country: string | null | undefined): boolean {
  return !!country && EEA_COUNTRIES.has(country.trim().toUpperCase());
}

/**
 * Whether the EU consumer-law UI (waiver checkbox, withdrawal notes,
 * withdrawal / cancellation functions) applies.
 *
 * `euMode` is the business's deliberate "we sell to the EU" switch (Admin →
 * Legal & Privacy). Once it is on, the rules apply to EVERY buyer: the shop is
 * then a German trader, and a country guess from an IP address is not a
 * reliable enough basis to drop a statutory consent. Before EU launch an
 * EEA-located buyer still gets them, because the guess errs towards
 * protection there.
 */
export function euConsumerRulesApply(args: {
  euMode: boolean;
  country?: string | null;
}): boolean {
  return args.euMode || isEeaCountry(args.country);
}

// ---- § 356(5) BGB: digital-content waiver -----------------------------------

/**
 * Version of the waiver WORDING (`checkout.legal.digitalWaiver` in the message
 * catalogues). Bump it whenever that text changes materially, so every
 * recorded consent says which text the buyer ticked.
 */
export const DIGITAL_WAIVER_TEXT_VERSION = "2026-12-1";

/** What the buyer sends with an ebook checkout. */
export const digitalWaiverInputSchema = z.object({
  accepted: z.literal(true),
  /** {@link DIGITAL_WAIVER_TEXT_VERSION} as the client rendered it. */
  textVersion: z.string().trim().min(1).max(40),
  /** UI language the text was shown in (`en`, `de`, …). */
  locale: z.string().trim().min(2).max(10),
});
export type DigitalWaiverInput = z.infer<typeof digitalWaiverInputSchema>;

/** The consent as recorded on the payment (server-stamped). */
export interface DigitalWaiverConsent {
  accepted: true;
  /** Server time the checkout carrying the consent was accepted (ms). */
  acceptedAt: number;
  textVersion: string;
  locale: string;
  /** The withdrawal notice in force at the time (`appConfig/legal`), if any. */
  withdrawalDocId: string | null;
  withdrawalDocVersion: string | null;
}

/**
 * Compact form for Stripe metadata (values are capped at 500 chars, keys at
 * 40). Kept human-readable because it is also what support sees in Stripe.
 */
export function digitalWaiverMetadata(c: DigitalWaiverConsent): Record<string, string> {
  return {
    digital_waiver: "accepted",
    digital_waiver_at: new Date(c.acceptedAt).toISOString(),
    digital_waiver_text: c.textVersion,
    digital_waiver_locale: c.locale,
    withdrawal_doc_version: c.withdrawalDocVersion ?? "",
  };
}

// ---- § 356a BGB: withdrawal function ----------------------------------------

/** The statutory withdrawal period (§ 355(2) BGB). */
export const WITHDRAWAL_PERIOD_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export type WithdrawalKind = "order" | "subscription" | "sparkPack" | "sparkGift" | "ebook";

/** What {@link withdrawalEligibility} needs to know about a payment. */
export interface WithdrawalCandidate {
  kind: WithdrawalKind;
  status: string;
  amount: number;
  refundedAmount: number;
  /** When the contract was concluded (the payment's creation), ms. */
  createdAt: number | null;
  testOrder?: boolean;
  /** Set once a waiver was recorded at checkout (ebooks). */
  digitalWaiver?: { accepted: boolean } | null;
  /** Set once the buyer has withdrawn. */
  withdrawal?: { requestedAt: number } | null;
}

export type WithdrawalVerdict =
  | { eligible: true; deadline: number }
  | {
      eligible: false;
      reason:
        | "personalised" // § 312g(2) no. 1 BGB
        | "waived" // § 356(5) BGB: consent + delivery started
        | "expired"
        | "not_paid"
        | "refunded"
        | "already_withdrawn"
        | "test_order";
    };

/**
 * Whether a purchase still carries a right of withdrawal that the in-account
 * "Withdraw from contract" function should offer.
 *
 * The period is counted from contract conclusion, which is right for digital
 * content and services. Physical goods would count from delivery, but every
 * printed book here is personalised and so excluded. The deadline is the end
 * of the 14th day in UTC: a few hours generous rather than short.
 *
 * Sparks packs and gifts are treated as withdrawable (no waiver is collected
 * for them yet). Whether a partial value must be refunded for Sparks already
 * spent is for support and a lawyer to decide case by case; this function only
 * decides whether the button is shown.
 */
export function withdrawalEligibility(p: WithdrawalCandidate, now: number): WithdrawalVerdict {
  if (p.testOrder) return { eligible: false, reason: "test_order" };
  if (p.withdrawal) return { eligible: false, reason: "already_withdrawn" };
  if (p.kind === "order") return { eligible: false, reason: "personalised" };
  if (p.status === "refunded" || (p.amount > 0 && p.refundedAmount >= p.amount)) {
    return { eligible: false, reason: "refunded" };
  }
  if (p.status !== "paid" && p.status !== "partially_refunded") {
    return { eligible: false, reason: "not_paid" };
  }
  // Free grants (plan-included ebooks) were never a separate paid contract.
  if (p.amount <= 0) return { eligible: false, reason: "not_paid" };
  if (p.kind === "ebook" && p.digitalWaiver?.accepted) return { eligible: false, reason: "waived" };
  if (p.createdAt == null) return { eligible: false, reason: "expired" };
  const deadline = withdrawalDeadline(p.createdAt);
  if (now > deadline) return { eligible: false, reason: "expired" };
  return { eligible: true, deadline };
}

/** End of the 14th day (UTC) after `concludedAt`. */
export function withdrawalDeadline(concludedAt: number): number {
  const startOfDay = Math.floor(concludedAt / DAY_MS) * DAY_MS;
  return startOfDay + (WITHDRAWAL_PERIOD_DAYS + 1) * DAY_MS - 1;
}

// ---- § 312k / § 356a BGB: the public declaration form -----------------------

export const CONTRACT_DECLARATION_TYPES = ["cancel", "withdraw"] as const;
export type ContractDeclarationType = (typeof CONTRACT_DECLARATION_TYPES)[number];

/**
 * The public "Cancel contracts here" / "Withdraw from contract" form
 * (`/cancel`). § 312k(3) BGB lists what the confirmation page must let the
 * consumer give: the kind of cancellation (ordinary, or extraordinary with a
 * reason), their identity, the contract, the date it should end, and an
 * address for the confirmation. No login is required.
 */
export const contractDeclarationSchema = z
  .object({
    type: z.enum(CONTRACT_DECLARATION_TYPES),
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().email().max(320),
    /** Order / payment reference or the plan's name. Free text: the buyer may not know an id. */
    contract: z.string().trim().min(1).max(300),
    /** Cancellation only. */
    mode: z.enum(["ordinary", "extraordinary"]).optional().default("ordinary"),
    /** Required for an extraordinary cancellation (§ 312k(3) no. 1 b). */
    reason: z.string().trim().max(2000).optional().default(""),
    /** `earliest`, or an ISO date (yyyy-mm-dd) the contract should end on. */
    endDate: z
      .string()
      .trim()
      .regex(/^(earliest|\d{4}-\d{2}-\d{2})$/)
      .optional()
      .default("earliest"),
    /** UI language the form was shown in. */
    locale: z.string().trim().min(2).max(10).optional().default("en"),
    /** Honeypot. */
    company: z.string().max(200).optional().default(""),
    elapsedMs: z.number().optional(),
  })
  .refine((d) => d.type !== "cancel" || d.mode !== "extraordinary" || d.reason.length > 0, {
    message: "A reason is required for an extraordinary cancellation.",
    path: ["reason"],
  });
export type ContractDeclarationInput = z.input<typeof contractDeclarationSchema>;
