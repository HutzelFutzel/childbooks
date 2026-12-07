/**
 * Marketing header information architecture. One source for the desktop
 * margin links, the mobile Table of Contents and scroll-spy.
 */
export interface NavItem {
  href: string;
  label: string;
  /**
   * Id of a landing-page section this link points at, highlighted while the
   * section is in view (scroll-spy), independent of locale prefixes. On the
   * landing the link glides to it in place (`lib/smoothNav.ts`).
   */
  section?: string;
  /** Route match for links that open their own page. */
  matches?: (pathname: string) => boolean;
}

export const PRIMARY_NAV: readonly NavItem[] = [
  { href: "/#how-it-works", label: "How it works", section: "how-it-works" },
  { href: "/#our-books", label: "Our books", section: "our-books" },
  {
    href: "/pricing",
    label: "Pricing",
    matches: (p) => p === "/pricing" || p.startsWith("/print-pricing"),
  },
  {
    href: "/blog",
    label: "Journal",
    matches: (p) => p === "/blog" || p.startsWith("/blog/"),
  },
];

/** Reachable from the mobile sheet; on desktop they live in the Footer. */
export const SECONDARY_NAV: readonly NavItem[] = [
  { href: "/#faq", label: "FAQ", section: "faq" },
  { href: "/contact", label: "Contact" },
];

export function routeActiveHref(pathname: string | null): string | null {
  if (!pathname) return null;
  return PRIMARY_NAV.find((l) => l.matches?.(pathname))?.href ?? null;
}
