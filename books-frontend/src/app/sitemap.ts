import type { MetadataRoute } from "next";
import { getSeoConfig } from "../server/seo";
import { getPublishedPosts } from "../server/blog";
import { getPublicProducts } from "../server/products";
import { getLandingIndex } from "../server/landingPages";
import { getLegalConfig } from "../server/legal";
import { isLegalLinkLive, legalPagePath } from "../core/config/legal";
import { collectTopics, postHasTopic } from "../core/config/blog";
import { landingSitemapEntries } from "../core/config/landingPages";
import { publishedLocales } from "../core/i18n/publish";
import { formatSlug, offerablePublicProducts } from "../core/config/products";

// Reflects the admin SEO config (base URL + last edit time), the published blog
// and the sellable print formats without a redeploy. Only lists publicly
// indexable routes — /studio and /admin are disallowed in robots.ts, so they MUST
// NOT appear here (a sitemap must never list a URL that robots blocks, or Search
// Console flags the conflict).
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [seo, posts, catalog, landingIndex, legal] = await Promise.all([
    getSeoConfig(),
    getPublishedPosts(),
    getPublicProducts(),
    getLandingIndex(),
    getLegalConfig(),
  ]);
  // Hosted legal pages that are live (have a text, market switched on).
  const legalPages = legal.links.filter((l) => l.source === "page" && isLegalLinkLive(legal, l));
  // Use the admin's last SEO/content edit as the change signal instead of
  // "now" on every crawl — a stable lastModified is what tells crawlers a page
  // actually changed.
  const lastModified = new Date(seo.updatedAt);
  // Only formats actually on sale. A per-format page 404s when its product isn't
  // offerable, so listing every catalog entry would advertise soft 404s — and the
  // same `offerablePublicProducts` gate the page uses keeps the two in step.
  const formats = offerablePublicProducts(catalog.products);
  return [
    { url: `${seo.siteUrl}/`, lastModified, changeFrequency: "weekly", priority: 1 },
    { url: `${seo.siteUrl}/pricing`, lastModified, changeFrequency: "weekly", priority: 0.8 },
    { url: `${seo.siteUrl}/blog`, lastModified, changeFrequency: "weekly", priority: 0.7 },
    { url: `${seo.siteUrl}/affiliates`, lastModified, changeFrequency: "monthly", priority: 0.5 },
    { url: `${seo.siteUrl}/contact`, lastModified, changeFrequency: "yearly", priority: 0.3 },
    ...formats.map((product) => ({
      url: `${seo.siteUrl}/print-pricing/${formatSlug(product.spec)}`,
      lastModified,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    // Only published, indexable pages in a live locale — a draft, a retired page
    // or a `noindex` campaign page must never be advertised to crawlers.
    ...landingSitemapEntries(seo.siteUrl, landingIndex, publishedLocales()).map((entry) => ({
      url: entry.url,
      lastModified: entry.lastModified,
      changeFrequency: "monthly" as const,
      priority: 0.7,
      ...(entry.languages ? { alternates: { languages: entry.languages } } : {}),
    })),
    ...legalPages.map((link) => ({
      url: `${seo.siteUrl}${legalPagePath(link)}`,
      lastModified: new Date(legal.updatedAt),
      changeFrequency: "yearly" as const,
      priority: 0.2,
    })),
    ...posts.map((post) => ({
      url: `${seo.siteUrl}/blog/${post.slug}`,
      lastModified: new Date(post.updatedAt),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    // Topic hubs with at least two articles (one-article hubs are noindex).
    ...collectTopics(posts)
      .filter((topic) => topic.count >= 2)
      .map((topic) => ({
        url: `${seo.siteUrl}/blog/topic/${topic.slug}`,
        lastModified: new Date(
          Math.max(...posts.filter((p) => postHasTopic(p, topic.slug)).map((p) => p.updatedAt)),
        ),
        changeFrequency: "weekly" as const,
        priority: 0.5,
      })),
  ];
}
