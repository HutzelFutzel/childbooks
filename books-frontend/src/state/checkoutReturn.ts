/**
 * Coming back from the payment page without paying (canceled, or a redirect
 * payment that never completed) returns to the book. The checkout opens again
 * there, with what was typed (`ui/checkout/checkoutDraft.ts`), so trying again
 * is one press instead of starting over.
 */
import { create } from "zustand";

interface CheckoutReturnState {
  /** Open the print checkout again once the book is on screen. */
  reopen: boolean;
  askReopen: () => void;
  /** Whether to reopen; answers yes once. */
  takeReopen: () => boolean;
}

export const useCheckoutReturn = create<CheckoutReturnState>((set, get) => ({
  reopen: false,
  askReopen: () => set({ reopen: true }),
  takeReopen: () => {
    if (!get().reopen) return false;
    set({ reopen: false });
    return true;
  },
}));
