/**
 * What the customer typed into the print checkout, kept for the rest of the
 * visit. Leaving checkout (to fix a page, after a canceled payment, or by
 * Back) unmounts the form; coming back finds it as it was instead of empty.
 *
 * Session storage, per book: it never outlives the tab, so an address typed
 * on a shared computer is not there for the next person tomorrow.
 */
import type { ShippingMethod } from "../../core/fulfillment/types";

export interface CheckoutDraft {
  country: string;
  name: string;
  contactEmail: string;
  phone: string;
  line1: string;
  line2: string;
  city: string;
  region: string;
  postal: string;
  taxId: string;
  shipping: ShippingMethod;
  copies: number;
  selectedAddressId: string;
  saveForNextTime: boolean;
}

const KEY = "checkoutDraft:";

export function readCheckoutDraft(projectId: string): Partial<CheckoutDraft> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(KEY + projectId);
    if (!raw) return null;
    const value = JSON.parse(raw) as unknown;
    return value && typeof value === "object" ? (value as Partial<CheckoutDraft>) : null;
  } catch {
    return null;
  }
}

export function writeCheckoutDraft(projectId: string, draft: CheckoutDraft): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(KEY + projectId, JSON.stringify(draft));
  } catch {
    // Storage full or blocked: the form simply starts empty next time.
  }
}

export function clearCheckoutDraft(projectId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(KEY + projectId);
  } catch {
    // Nothing kept, nothing to clear.
  }
}
