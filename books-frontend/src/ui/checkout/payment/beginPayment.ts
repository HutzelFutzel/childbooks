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
import { cancelInAppCheckout, type CheckoutStart, type InAppPayment } from "../../../platform/payments";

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
  open: { payment: InAppPayment; recap: PaymentRecap } | null;
  show: (payment: InAppPayment, recap: PaymentRecap) => void;
  close: () => void;
}

export const usePaymentSheet = create<PaymentSheetState>((set, get) => ({
  open: null,
  show: (payment, recap) => {
    const previous = get().open;
    if (previous && previous.payment.clientSecret !== payment.clientSecret) void cancelInAppCheckout(previous.payment);
    set({ open: { payment, recap } });
  },
  // Closing is cancelling: the session is ended so buying again works at once
  // (a successful payment never closes the sheet: it leaves for the return URL).
  close: () => {
    const current = get().open;
    set({ open: null });
    if (current) void cancelInAppCheckout(current.payment);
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
  window.location.href = start.url;
  return "redirecting";
}
