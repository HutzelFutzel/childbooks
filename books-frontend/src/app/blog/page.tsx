import type { Metadata } from "next";
import { getSeoConfig } from "../../server/seo";
import { getBrandingConfig } from "../../server/branding";
import { getLegalConfig } from "../../server/legal";
import { getPublishedPosts } from "../../server/blog";
import { getSiteContentConfig } from "../../server/siteContent";
import { getSiteImagesConfig } from "../../server/siteImages";
import { getLandingFooterLinks } from "../../server/landingPages";
import { marketingPageMetadata } from "../../server/pageSeo";
import { collectTopics } from "../../core/config/blog";
import { JournalPage } from "../../ui/blog/JournalPage";

/**
 * Blog index ("the Journal") — every published article pinned to a chalkboard.
 * Server-rendered with ISR so published articles appear within the
 * revalidation window (and instantly via on-demand revalidation on save). Reads
 * the lightweight published-posts projection, never the full bodies.
 */
export const revalidate = 60;

const PATH = "/blog" as const;

export async function generateMetadata(): Promise<Metadata> {
  const [seo, branding] = await Promise.all([getSeoConfig(), getBrandingConfig()]);
  return marketingPageMetadata(seo, PATH, branding);
}

export default async function BlogIndexPage() {
  const [seo, branding, legal, posts, siteContent, siteImages] = await Promise.all([
    getSeoConfig(),
    getBrandingConfig(),
    getLegalConfig(),
    getPublishedPosts(),
    getSiteContentConfig(),
    getSiteImagesConfig(),
    getLandingFooterLinks(),
  ]);

  return (
    <JournalPage
      posts={posts}
      topics={collectTopics(posts)}
      topic={null}
      seo={seo}
      branding={branding}
      legal={legal}
      text={siteContent.text}
      images={siteImages.images}
    />
  );
}
