/**
 * Stripe.js for the in-app payment step: loaded once per publishable key, only
 * when a payment step opens (never on page load), and styled to the brand.
 *
 * The publishable key comes from the checkout response, not from a build-time
 * variable, so the sandbox↔live switch in the admin is followed without a
 * redeploy.
 */
import { loadStripe, type Appearance, type CustomFontSource, type Stripe, type StripeElementLocale } from "@stripe/stripe-js";

const loaded = new Map<string, Promise<Stripe | null>>();

export function stripeFor(publishableKey: string, locale: string): Promise<Stripe | null> {
  const id = `${publishableKey}:${locale}`;
  let promise = loaded.get(id);
  if (!promise) {
    promise = loadStripe(publishableKey, { locale: (locale === "de" ? "de" : "en") as StripeElementLocale });
    // A failed load (offline, blocked script) must be retryable on the next open.
    promise.catch(() => loaded.delete(id));
    loaded.set(id, promise);
  }
  return promise;
}

/**
 * Inter, served from our own origin. Stripe's fields live in its own frames,
 * which can't see the page's fonts; fetching them from a font CDN would send
 * the buyer's IP there, so the files ship in `public/fonts/inter`.
 */
export function brandFonts(): CustomFontSource[] {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return (["400", "500", "600"] as const).map((weight) => ({
    family: "Inter",
    src: `url(${origin}/fonts/inter/inter-latin-${weight}-normal.woff2) format("woff2")`,
    weight,
    style: "normal",
    display: "swap",
  }));
}

/** The brand tokens of `globals.css`, in the form Stripe's Appearance API takes. */
export const BRAND_APPEARANCE: Appearance = {
  theme: "stripe",
  labels: "above",
  variables: {
    fontFamily: "Inter, system-ui, sans-serif",
    fontSizeBase: "16px",
    fontWeightNormal: "400",
    fontWeightMedium: "500",
    fontWeightBold: "600",
    colorPrimary: "#c93a1d", // brand-600: AA on white, as the focus and selection colour
    colorBackground: "#ffffff",
    colorText: "#14163a", // ink-900
    colorTextSecondary: "#484c78", // ink-600
    colorTextPlaceholder: "#656998", // ink-400, AA on white
    colorDanger: "#c81e1e",
    colorSuccess: "#047857",
    borderRadius: "16px", // rounded-2xl: fields
    spacingUnit: "4px",
    gridRowSpacing: "16px",
    gridColumnSpacing: "12px",
    focusBoxShadow: "0 0 0 3px rgba(249, 106, 77, 0.25)",
    focusOutline: "none",
  },
  rules: {
    ".Label": { fontSize: "14px", fontWeight: "500", color: "#363a61", marginBottom: "6px" },
    ".Input": {
      border: "1px solid #e0e1f0",
      boxShadow: "none",
      padding: "12px 14px",
      lineHeight: "22px",
    },
    ".Input:hover": { borderColor: "#c6c8de" },
    ".Input:focus": { borderColor: "#f96a4d", boxShadow: "0 0 0 3px rgba(249, 106, 77, 0.25)" },
    ".Input--invalid": { borderColor: "#c81e1e", boxShadow: "none" },
    ".Error": { fontSize: "14px" },
    ".AccordionItem": {
      border: "1px solid #e0e1f0",
      boxShadow: "none",
      borderRadius: "16px",
      padding: "16px",
    },
    ".AccordionItem--selected": { borderColor: "#f96a4d", backgroundColor: "#fffaf8" },
    ".Tab": { border: "1px solid #e0e1f0", boxShadow: "none", borderRadius: "16px" },
    ".Tab:hover": { borderColor: "#c6c8de" },
    ".Tab--selected": { borderColor: "#f96a4d", boxShadow: "0 0 0 1px #f96a4d" },
    ".CheckboxInput--checked": { backgroundColor: "#c93a1d", borderColor: "#c93a1d" },
    ".PickerItem": { border: "1px solid #e0e1f0", boxShadow: "none", borderRadius: "16px", padding: "14px 16px" },
    ".PickerItem--selected": { borderColor: "#f96a4d", backgroundColor: "#fff4f0", boxShadow: "0 0 0 1px #f96a4d" },
  },
};
