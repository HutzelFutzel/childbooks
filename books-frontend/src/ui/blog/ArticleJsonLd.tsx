import { jsonLdHtml } from "../marketing/jsonLdHtml";
import type { BlogPost } from "@/core/config/blog";
import type { SeoConfig } from "@/core/config/seo";
import type { BrandingConfig } from "@/core/config/branding";
import { blogNodeId } from "./BlogJsonLd";

/**
 * BlogPosting structured data (schema.org) for a single article. Server-rendered
 * into the raw HTML so crawlers see headline, images, dates, author and
 * publisher. Publisher/logo come from the branding kit + SEO config.
 *
 * Also: `abstract` from the visible "In short" answer, `isPartOf` the
 * Journal's `Blog` node, and a separate `FAQPage` when the article shows a FAQ
 * (only ever for questions visible on the page).
 */
export function ArticleJsonLd({
  post,
  seo,
  branding,
}: {
  post: BlogPost;
  seo: SeoConfig;
  branding: BrandingConfig;
}) {
  const url = `${seo.siteUrl}/blog/${post.slug}`;
  const logoUrl = branding.icon?.imageUrl ?? branding.logo?.imageUrl;
  const publishedAt = post.publishedAt ?? post.updatedAt;

  const wordCount = post.body.trim().split(/\s+/).filter(Boolean).length;

  const data = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    "@id": `${url}#article`,
    headline: post.title,
    description: post.seo.description || post.excerpt,
    abstract: post.summary || undefined,
    articleSection: post.tags[0] || undefined,
    inLanguage: "en",
    wordCount,
    isPartOf: { "@id": blogNodeId(seo.siteUrl) },
    image: post.coverImage?.imageUrl ? [post.coverImage.imageUrl] : undefined,
    datePublished: new Date(publishedAt).toISOString(),
    dateModified: new Date(post.updatedAt).toISOString(),
    author: { "@type": "Person", name: post.author.name },
    publisher: {
      "@type": "Organization",
      // Same node id the landing page's graph declares, so engines merge the two.
      "@id": `${seo.siteUrl}/#organization`,
      name: seo.organization.name || branding.brandName,
      logo: logoUrl ? { "@type": "ImageObject", url: logoUrl } : undefined,
    },
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    url,
    keywords: post.tags.length > 0 ? post.tags.join(", ") : undefined,
    citation: post.sources.length > 0 ? post.sources.map((s) => ({ "@type": "CreativeWork", name: s.title, url: s.url })) : undefined,
  };

  const faq =
    post.faq.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          "@id": `${url}#faq`,
          mainEntity: post.faq.map((f) => ({
            "@type": "Question",
            name: f.question,
            acceptedAnswer: { "@type": "Answer", text: f.answer },
          })),
        }
      : null;

  return (
    <>
      <script
        // eslint-disable-next-line react/no-danger
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdHtml(data) }}
      />
      {faq && (
        <script
          // eslint-disable-next-line react/no-danger
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdHtml(faq) }}
        />
      )}
    </>
  );
}
