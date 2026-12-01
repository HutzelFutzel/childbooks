import type { Metadata, Viewport } from "next";
import "@fontsource/fraunces/500.css";
import "@fontsource/fraunces/600.css";
import "@fontsource/fraunces/700.css";
import "@fontsource/fraunces/500-italic.css";
import "@fontsource/caveat/500.css";
import "@fontsource/caveat/600.css";
import { getSeoConfig } from "../server/seo";
import { getBrandingConfig } from "../server/branding";
import { getPublicPlans } from "../server/plans";
import { getPricingSettings, getPublicProducts } from "../server/products";
import { getSiteImagesConfig } from "../server/siteImages";
import { getSiteContentConfig } from "../server/siteContent";
import { getLegalConfig } from "../server/legal";
import { getLandingFooterLinks } from "../server/landingPages";
import { buildLandingPrintPricing } from "../ui/marketing/printOffers";
import { Nav } from "../ui/marketing/Nav";
import { Hero } from "../ui/marketing/Hero";
import { HowItWorks } from "../ui/marketing/HowItWorks";
import { Features } from "../ui/marketing/Features";
import { FounderStory } from "../ui/marketing/FounderStory";
import { Pricing } from "../ui/marketing/Pricing";
import { Faq } from "../ui/marketing/Faq";
import { CtaBand } from "../ui/marketing/CtaBand";
import { Footer } from "../ui/marketing/Footer";
import { JsonLd } from "../ui/marketing/JsonLd";
import { AdminEditBar } from "../ui/marketing/AdminEditBar";

/**
 * Marketing landing page — server-rendered for SEO. Title/description, social
 * metadata, robots and structured data all come from the admin-managed SEO
 * config (`appConfig/seo`); print prices come from the public catalog, and
 * memberships from the public plans projection.
 * Rendered per request so admin edits appear without a redeploy.
 */
export const revalidate = 60;

function safeUrl(url: string): URL | undefined {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const [seo, branding] = await Promise.all([getSeoConfig(), getBrandingConfig()]);
  const canonical = `${seo.siteUrl}${seo.canonicalPath}`;
  const ogImage = branding.ogImage?.imageUrl;
  const ogAlt = branding.ogImage?.alt || seo.titleDefault;

  return {
    metadataBase: safeUrl(seo.siteUrl),
    title: { default: seo.titleDefault, template: seo.titleTemplate },
    description: seo.description,
    keywords: seo.keywords.length > 0 ? seo.keywords : undefined,
    applicationName: seo.siteName,
    alternates: { canonical },
    robots: {
      index: seo.robots.index,
      follow: seo.robots.follow,
      googleBot: { index: seo.robots.index, follow: seo.robots.follow },
    },
    openGraph: {
      type: "website",
      siteName: seo.siteName,
      title: seo.titleDefault,
      description: seo.description,
      url: canonical,
      images: ogImage ? [{ url: ogImage, alt: ogAlt }] : undefined,
    },
    twitter: {
      card: seo.twitterCard,
      site: seo.twitterHandle || undefined,
      title: seo.titleDefault,
      description: seo.description,
      images: ogImage ? [ogImage] : undefined,
    },
    verification: {
      google: seo.verification.google || undefined,
      other: seo.verification.bing ? { "msvalidate.01": seo.verification.bing } : undefined,
    },
  };
}

export async function generateViewport(): Promise<Viewport> {
  const branding = await getBrandingConfig();
  return { themeColor: branding.colors.primary };
}

export default async function Home() {
  const [seo, branding, plans, siteImages, siteContent, legal, catalog, settings] = await Promise.all([
    getSeoConfig(),
    getBrandingConfig(),
    getPublicPlans(),
    getSiteImagesConfig(),
    getSiteContentConfig(),
    getLegalConfig(),
    getPublicProducts(),
    getPricingSettings(),
    getLandingFooterLinks(),
  ]);
  const logoUrl = branding.logo?.imageUrl ?? null;
  const images = siteImages.images;
  const text = siteContent.text;
  const print = buildLandingPrintPricing({
    products: catalog.products,
    settings,
    plans: plans.plans,
  });

  return (
    <>
      <JsonLd seo={seo} branding={branding} plans={plans} />
      <Nav siteName={branding.brandName} logoUrl={logoUrl} />
      <main>
        <Hero images={images} text={text} />
        <HowItWorks images={images} text={text} />
        <Features text={text} />
        <FounderStory images={images} text={text} />
        <Pricing initial={plans} print={print} text={text} />
        <Faq items={seo.faq} />
        <CtaBand text={text} />
      </main>
      <Footer siteName={branding.brandName} logoUrl={logoUrl} legal={legal} />
      <AdminEditBar />
    </>
  );
}
