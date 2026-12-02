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
import { getCustomerStories, getStoryTranslations } from "../server/customerStories";
import { DEFAULT_LOCALE } from "../core/i18n/locales";
import { buildDisplayStories, sameLanguage } from "../core/config/customerStories";
import { StoryTranslationEnsure } from "../ui/marketing/StoryTranslationEnsure";
import { getLegalConfig } from "../server/legal";
import { buildLandingPrintPricing } from "../ui/marketing/printOffers";
import { Nav } from "../ui/marketing/Nav";
import { Hero } from "../ui/marketing/Hero";
import { FamiliarFace } from "../ui/marketing/FamiliarFace";
import { HowItWorks } from "../ui/marketing/HowItWorks";
import { OurBooks } from "../ui/marketing/OurBooks";
import { OurStory } from "../ui/marketing/OurStory";
import { CustomerStories } from "../ui/marketing/CustomerStories";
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
  // No uploaded share image → the generated brand card, so links never share blank.
  const ogImage = branding.ogImage?.imageUrl ?? `${seo.siteUrl}/og-image.png`;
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
      images: [{ url: ogImage, alt: ogAlt, ...(branding.ogImage ? {} : { width: 1200, height: 630 }) }],
    },
    twitter: {
      card: seo.twitterCard,
      site: seo.twitterHandle || undefined,
      title: seo.titleDefault,
      description: seo.description,
      images: [ogImage],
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
  const [seo, branding, plans, siteImages, siteContent, legal, catalog, settings, customerStories] = await Promise.all([
    getSeoConfig(),
    getBrandingConfig(),
    getPublicPlans(),
    getSiteImagesConfig(),
    getSiteContentConfig(),
    getLegalConfig(),
    getPublicProducts(),
    getPricingSettings(),
    getCustomerStories(),
  ]);
  // The page language. NOT `getLocale()`: reading the request's cookie/headers would
  // make this page dynamic and end its ISR (`revalidate`). Visitors get the default
  // language until the site is served under per-language routes; the translation
  // plumbing below is already keyed by locale and needs no change then.
  const locale = DEFAULT_LOCALE;
  const needsTranslations = customerStories.stories.some((s) => s.language && !sameLanguage(s.language, locale));
  const storyTranslations = needsTranslations ? await getStoryTranslations(locale) : null;
  const displayStories = buildDisplayStories(customerStories.stories, locale, storyTranslations);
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
      <JsonLd seo={seo} branding={branding} plans={plans} print={print} images={images} text={text} />
      <Nav siteName={branding.brandName} logoUrl={logoUrl} />
      <main>
        <Hero images={images} text={text} />
        <FamiliarFace images={images} text={text} />
        <HowItWorks images={images} text={text} />
        <OurBooks images={images} text={text} />
        <OurStory images={images} text={text} />
        <CustomerStories stories={displayStories.stories} locale={locale} images={images} text={text} />
        {displayStories.untranslated > 0 && <StoryTranslationEnsure locale={locale} />}
        <Pricing print={print} images={images} text={text} />
        <Faq
          items={seo.faq.map((f) => ({ q: f.question, a: f.answer }))}
          text={text}
        />
        <CtaBand text={text} images={images} />
      </main>
      <Footer siteName={branding.brandName} logoUrl={logoUrl} legal={legal} />
      <AdminEditBar />
    </>
  );
}
