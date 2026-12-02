/**
 * Marketing header information architecture. One source for the desktop
 * margin links, the mobile Table of Contents and scroll-spy.
 */
export interface NavItem {
  href: string;
  label: string;
  /**
   * Id of a landing-page section this link points at. When that section is on
   * the current page the link scrolls in place and is highlighted while the
   * section is in view (scroll-spy), independent of locale prefixes.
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

/**
 * If `item` targets a section that exists on the current page, scroll to it in
 * place (respecting `scroll-mt-*` on the section) and return true so the
 * caller can cancel the route navigation.
 */
export function scrollToSectionInPlace(item: NavItem, reduceMotion: boolean): boolean {
  if (!item.section || typeof document === "undefined") return false;
  const el = document.getElementById(item.section);
  if (!el) return false;
  el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  history.replaceState(null, "", `#${item.section}`);
  return true;
}
