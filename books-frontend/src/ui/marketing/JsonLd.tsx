import { jsonLdHtml } from "./jsonLdHtml";
import type { SeoConfig } from "../../core/config/seo";
import type { BrandingConfig } from "../../core/config/branding";
import type { PublicPlansConfig } from "../../core/config/plans";
import { SITE_TEXT_SLOT_META, type SiteTextSlot } from "../../core/config/siteContent";
import type { LandingPrintPricing } from "./printOffers";
import type { SiteImagesMap, SiteTextMap } from "./content";

/** The founders shown in "Our story", by their editable name/role slots. */
const FOUNDER_SLOTS: { name: SiteTextSlot; role: SiteTextSlot }[] = [
  { name: "founder.founder1.name", role: "founder.founder1.role" },
  { name: "founder.founder2.name", role: "founder.founder2.role" },
];

/** The copy the page shows for a slot: the admin override, else the code default. */
function slotText(text: SiteTextMap | undefined, slot: SiteTextSlot): string {
  return (text?.[slot] ?? SITE_TEXT_SLOT_META[slot].defaultValue).trim();
}

/**
 * Structured data (schema.org JSON-LD) for the landing page, emitted server-side
 * as ONE linked `@graph` so crawlers and AI answer engines read it as a single
 * entity model rather than unrelated fragments:
 *
 * - `Organization` (`/#organization`) — name, description, logo, founders (the
 *   same people "Our story" shows), founding date, contact point, `sameAs`.
 *   Blog posts point their `publisher` at this same `@id`.
 * - `WebSite` (`/#website`) — published by the organization.
 * - The home `WebPage` (`/#webpage`), typed `FAQPage` too when there is an FAQ,
 *   with the admin-managed questions as its `mainEntity` (the same list the
 *   on-page accordion renders).
 * - `SoftwareApplication` (`/#app`) — the browser studio, with each paid plan as
 *   a monthly subscription `Offer`.
 * - One `Product` per print format, priced "from" the same catalogue figures the
 *   pricing cards display. No ratings: we don't have verified reviews in a shape
 *   that satisfies Google's review-snippet rules.
 */
export function JsonLd({
  seo,
  branding,
  plans,
  print,
  images,
  text,
}: {
  seo: SeoConfig;
  branding: BrandingConfig;
  plans: PublicPlansConfig;
  /** The same catalogue-derived offers the pricing section shows. */
  print?: LandingPrintPricing;
  images?: SiteImagesMap;
  /** SSR-resolved copy overrides, for the founders' names and roles. */
  text?: SiteTextMap;
}) {
  const base = seo.siteUrl;
  const home = `${base}${seo.canonicalPath}`;
  const orgId = `${base}/#organization`;
  const websiteId = `${base}/#website`;
  const pageId = `${base}/#webpage`;
  const appId = `${base}/#app`;
  const orgName = seo.organization.name || branding.brandName;
  const logoUrl = branding.icon?.imageUrl ?? branding.logo?.imageUrl;
  const ogImage = branding.ogImage?.imageUrl;

  const founders = FOUNDER_SLOTS.map((f) => ({ name: slotText(text, f.name), role: slotText(text, f.role) }))
    .filter((f) => f.name.length > 0)
    .map((f) => ({
      "@type": "Person",
      name: f.name,
      ...(f.role ? { jobTitle: f.role } : {}),
      worksFor: { "@id": orgId },
    }));

  const organization = {
    "@type": "Organization",
    "@id": orgId,
    name: orgName,
    url: base,
    description: seo.organization.description || seo.description,
    ...(logoUrl ? { logo: { "@type": "ImageObject", url: logoUrl } } : {}),
    ...(founders.length > 0 ? { founder: founders } : {}),
    ...(seo.organization.foundingDate ? { foundingDate: seo.organization.foundingDate } : {}),
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer support",
      url: `${base}/contact`,
      ...(seo.organization.email ? { email: seo.organization.email } : {}),
    },
    ...(seo.organization.sameAs.length > 0 ? { sameAs: seo.organization.sameAs } : {}),
  };

  const website = {
    "@type": "WebSite",
    "@id": websiteId,
    name: seo.siteName,
    url: base,
    description: seo.description,
    inLanguage: "en",
    publisher: { "@id": orgId },
  };

  const webPage = {
    "@type": seo.faq.length > 0 ? ["WebPage", "FAQPage"] : "WebPage",
    "@id": pageId,
    url: home,
    name: seo.titleDefault,
    description: seo.description,
    inLanguage: "en",
    isPartOf: { "@id": websiteId },
    about: { "@id": orgId },
    ...(ogImage ? { primaryImageOfPage: { "@type": "ImageObject", url: ogImage } } : {}),
    ...(seo.faq.length > 0
      ? {
          mainEntity: seo.faq.map((f) => ({
            "@type": "Question",
            name: f.question,
            acceptedAnswer: { "@type": "Answer", text: f.answer },
          })),
        }
      : {}),
  };

  // A subscription to a browser-based creative tool is a SoftwareApplication
  // (schema.org's type for exactly this), not a physical Product. Each paid
  // plan is a monthly subscription: the price sits in a UnitPriceSpecification
  // with a one-month billing period so it isn't read as a one-off price. Offers
  // point at /pricing — /studio is disallowed in robots.txt.
  const paidOffers = plans.plans
    .filter((p) => !p.isFree && p.status === "active")
    .flatMap((plan) => {
      const currency = plan.prices.USD ? "USD" : Object.keys(plan.prices)[0];
      if (!currency) return [];
      const month = plan.prices[currency]?.month;
      if (!month) return [];
      return [
        {
          "@type": "Offer",
          name: plan.name,
          price: month.amount,
          priceCurrency: currency,
          priceSpecification: {
            "@type": "UnitPriceSpecification",
            price: month.amount,
            priceCurrency: currency,
            billingDuration: "P1M",
            unitText: "month",
          },
          url: `${base}/pricing`,
          availability: "https://schema.org/InStock",
        },
      ];
    });

  const application = {
    "@type": "SoftwareApplication",
    "@id": appId,
    name: seo.siteName,
    applicationCategory: "DesignApplication",
    operatingSystem: "Web",
    description: seo.description,
    url: base,
    publisher: { "@id": orgId },
    // Only advertise offers when there are paid plans; the free tier makes an
    // empty `offers` array both accurate and warning-free.
    ...(paidOffers.length > 0 ? { offers: paidOffers } : {}),
  };

  // The printed books are physical Products. Each advertises a "from" price as an
  // AggregateOffer (lowPrice only: the final price depends on page count and
  // shipping), taken from the same catalogue figures the pricing cards display, so
  // markup and page cannot disagree.
  const bookProducts = (print?.print ?? []).map((offer) => {
    const image = images?.[offer.id === "hardcover" ? "pricing.hardcover" : "pricing.paperback"]?.imageUrl;
    return {
      "@type": "Product",
      "@id": `${base}/#product-${offer.id}`,
      name: `${offer.label} personalized storybook`,
      description: offer.blurb,
      brand: { "@type": "Brand", name: orgName },
      manufacturer: { "@id": orgId },
      ...(image ? { image } : {}),
      offers: {
        "@type": "AggregateOffer",
        lowPrice: offer.fromPrice,
        priceCurrency: print?.currency,
        url: `${base}${offer.href}`,
        availability: "https://schema.org/InStock",
      },
    };
  });

  const graph = {
    "@context": "https://schema.org",
    "@graph": [organization, website, webPage, application, ...bookProducts],
  };

  return (
    <script
      // eslint-disable-next-line react/no-danger
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: jsonLdHtml(graph) }}
    />
  );
}
