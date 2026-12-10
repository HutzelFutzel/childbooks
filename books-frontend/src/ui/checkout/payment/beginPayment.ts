/**
 * The one way a purchase starts paying.
 *
 * A checkout endpoint answers with either a Stripe-hosted URL (in-app payment
 * is off, or not possible for this session) or what the in-app payment step
 * needs. Callers don't branch: they hand the answer here with a short recap of
 * what is being bought, and the buyer is either sent to Stripe as before or
 * shown the payment sheet over the current page.
 *
 * The order checkout doesn't use the sheet: it shows the same `PaymentPanel`
 * inline as its third section.
 */
import { create } from "zustand";
import { useAppConfigStore } from "../../../state/appConfigStore";
import {
  cancelInAppCheckout,
  markPaymentInProgress,
  type CheckoutStart,
  type InAppPayment,
} from "../../../platform/payments";

export type PaymentRecapKind = "order" | "ebook" | "sparks" | "gift" | "subscription";

/** What the sheet says is being paid for. The amount always comes from Stripe's session. */
export interface PaymentRecap {
  kind: PaymentRecapKind;
  /** e.g. "Mila and the Moon Lantern" or "500 Sparks". */
  title: string;
  /** One line under it: format and copies, "for anna@example.com", "billed monthly". */
  detail?: string;
  /** A legal note to show by the pay button: the ebook's § 356(5) consent, when given. */
  legal?: "digitalWaiverGiven";
}

interface PaymentSheetState {
  /**
   * `payment`: the in-app step. `hostedUrl`: in-app payment is on but this
   * session came back for Stripe's page; the sheet shows the binding "buy now"
   * button that leads there, so the buyer never leaves behind a "continue" one.
   */
  open: { payment: InAppPayment; recap: PaymentRecap; hostedUrl?: undefined } | { payment?: undefined; hostedUrl: string; recap: PaymentRecap } | null;
  show: (payment: InAppPayment, recap: PaymentRecap) => void;
  showHosted: (url: string, recap: PaymentRecap) => void;
  close: () => void;
}

/** A payment is being confirmed: the step can't be closed and the order can't change under it. */
export const usePaymentInProgress = create<{ paying: boolean }>(() => ({ paying: false }));

export function setPaymentInProgress(clientSecret: string | null): void {
  markPaymentInProgress(clientSecret);
  usePaymentInProgress.setState({ paying: clientSecret != null });
}

export const usePaymentSheet = create<PaymentSheetState>((set, get) => ({
  open: null,
  show: (payment, recap) => {
    const previous = get().open?.payment;
    if (previous && previous.clientSecret !== payment.clientSecret) void cancelInAppCheckout(previous);
    set({ open: { payment, recap } });
  },
  showHosted: (hostedUrl, recap) => {
    const previous = get().open?.payment;
    if (previous) void cancelInAppCheckout(previous);
    set({ open: { hostedUrl, recap } });
  },
  // Closing is cancelling: the session is ended so buying again works at once
  // (a successful payment never closes the sheet: it leaves for the return URL).
  close: () => {
    if (usePaymentInProgress.getState().paying) return;
    const current = get().open?.payment;
    set({ open: null });
    // A hosted session just lapses: Stripe expires it, and the webhook releases what it held.
    if (current) void cancelInAppCheckout(current);
  },
}));

/**
 * Pay for a started checkout. Returns `"redirecting"` when the browser is
 * leaving for Stripe (keep the caller's spinner), `"sheet"` when the payment
 * sheet opened (the caller can stop its own spinner).
 */
export function beginPayment(start: CheckoutStart, recap: PaymentRecap): "redirecting" | "sheet" {
  if (start.inApp) {
    usePaymentSheet.getState().show(start.inApp, recap);
    return "sheet";
  }
  if (useAppConfigStore.getState().inAppPayment) {
    // The button said "Continue to payment"; Stripe's page won't say "buy now" for us.
    usePaymentSheet.getState().showHosted(start.url, recap);
    return "sheet";
  }
  window.location.href = start.url;
  return "redirecting";
}
