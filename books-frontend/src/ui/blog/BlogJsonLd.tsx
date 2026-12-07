import { jsonLdHtml } from "../marketing/jsonLdHtml";
import type { BlogPostSummary, BlogTopic } from "@/core/config/blog";
import type { SeoConfig } from "@/core/config/seo";

/**
 * Structured data for the Journal's list pages, server-rendered into the HTML.
 *
 * - `/blog`: a `Blog` node (stable `@id` that every article's `isPartOf`
 *   points at) listing its newest posts as `BlogPosting` stubs.
 * - `/blog/topic/{slug}`: a `CollectionPage` whose main entity is an ordered
 *   `ItemList` of the topic's articles.
 *
 * Only facts visible on the page are stated (titles, dates, authors, excerpts).
 */
export function blogNodeId(siteUrl: string): string {
  return `${siteUrl}/blog#blog`;
}

export function BlogJsonLd({
  posts,
  seo,
  name,
  description,
  topic,
}: {
  posts: BlogPostSummary[];
  seo: SeoConfig;
  /** Visible name of the Journal (or the topic page's H1). */
  name: string;
  description: string;
  topic?: BlogTopic;
}) {
  const base = seo.siteUrl;
  const publisher = { "@id": `${base}/#organization` };
  const stub = (p: BlogPostSummary) => ({
    "@type": "BlogPosting",
    headline: p.title,
    url: `${base}/blog/${p.slug}`,
    description: p.excerpt || undefined,
    datePublished: new Date(p.publishedAt).toISOString(),
    dateModified: new Date(p.updatedAt).toISOString(),
    image: p.coverImage?.imageUrl || undefined,
    author: { "@type": "Person", name: p.author.name },
  });

  const data = topic
    ? {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        "@id": `${base}/blog/topic/${topic.slug}#page`,
        url: `${base}/blog/topic/${topic.slug}`,
        name,
        description,
        about: { "@type": "Thing", name: topic.name },
        isPartOf: { "@id": blogNodeId(base) },
        publisher,
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: posts.length,
          itemListElement: posts.slice(0, 50).map((p, i) => ({
            "@type": "ListItem",
            position: i + 1,
            url: `${base}/blog/${p.slug}`,
            name: p.title,
          })),
        },
      }
    : {
        "@context": "https://schema.org",
        "@type": "Blog",
        "@id": blogNodeId(base),
        url: `${base}/blog`,
        name,
        description,
        publisher,
        blogPost: posts.slice(0, 30).map(stub),
      };

  return (
    <script
      type="application/ld+json"
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: jsonLdHtml(data) }}
    />
  );
}
