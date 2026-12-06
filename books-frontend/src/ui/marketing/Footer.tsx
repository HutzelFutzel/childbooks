import { legalHref, visibleLegalLinks, type LegalConfig } from "../../core/config/legal";
import { getLandingFooterLinks } from "../../server/landingPages";
import { getBrandingConfig } from "../../server/branding";
import { LastPageFooter, type FooterChapter } from "./footer/LastPageFooter";

// Root-relative hashes (`/#…`) so they work from any page, not just the landing.
// Vocabulary matches the top margin (`Journal`, single clear `Plans & print pricing`).
const CHAPTERS: FooterChapter[] = [
  {
    title: "The Studio",
    links: [
      { href: "/#how-it-works", label: "How it works" },
      { href: "/#our-books", label: "Our books" },
      { href: "/pricing", label: "Plans & print pricing" },
      { href: "/studio", label: "Open the Studio" },
    ],
  },
  {
    title: "Around the studio",
    links: [
      { href: "/blog", label: "Journal" },
      { href: "/#faq", label: "FAQ" },
      { href: "/affiliates", label: "Affiliate program" },
      { href: "/contact", label: "Write to Hugo & the team" },
    ],
  },
];

/**
 * Site footer: "The Last Page" (see `footer/LastPageFooter.tsx`).
 *
 * Server half: loads branding, published SEO landing pages (shown as a third
 * "Storybook ideas" chapter when there are any) and the footer legal links,
 * then hands plain data to the animated client sheet.
 */
export async function Footer({
  siteName,
  logoUrl,
  legal,
}: {
  siteName: string;
  logoUrl?: string | null;
  legal?: LegalConfig;
}) {
  const [branding, landingLinks] = await Promise.all([
    getBrandingConfig(),
    getLandingFooterLinks(),
  ]);
  const legalLinks = legal
    ? visibleLegalLinks(legal, "footer").map((l) => ({ id: l.id, url: legalHref(legal, l), label: l.label }))
    : [];
  const chapters =
    landingLinks.length > 0
      ? [...CHAPTERS, { title: "Storybook ideas", links: landingLinks }]
      : CHAPTERS;

  return (
    <LastPageFooter
      siteName={siteName}
      logoUrl={logoUrl}
      iconUrl={branding.icon?.imageUrl}
      mascotUrl={branding.footerMascotRight?.imageUrl}
      mascotAlt={branding.footerMascotRight?.alt}
      year={new Date().getFullYear()}
      chapters={chapters}
      legalLinks={legalLinks}
    />
  );
}
