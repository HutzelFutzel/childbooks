import type { BrandAsset } from "@/core/config/branding";
import type { SiteImageSlot } from "@/core/config/siteImages";

/** SSR-resolved landing illustrations, keyed by slot (from `appConfig/siteImages`). */
export type SiteImagesMap = Partial<Record<SiteImageSlot, BrandAsset>>;

/** SSR-resolved copy overrides, keyed by slot (from `appConfig/siteContent`). */
export type SiteTextMap = Record<string, string>;

/**
 * Fill `{name}` placeholders in a copy template with live values. Used where a
 * sentence carries a number that must come from the catalog (an eBook price, a
 * discount), so the admin can reword the sentence but never retype the number.
 * An unknown placeholder is left as written so a typo is visible, not silent.
 */
export function fillSlot(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => vars[key] ?? whole);
}
