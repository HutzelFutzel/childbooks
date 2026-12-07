import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getSeoConfig } from "../../../../server/seo";
import { getBrandingConfig } from "../../../../server/branding";
import { getLegalConfig } from "../../../../server/legal";
import { getPublishedPosts } from "../../../../server/blog";
import { getSiteContentConfig } from "../../../../server/siteContent";
import { getSiteImagesConfig } from "../../../../server/siteImages";
import { getLandingFooterLinks } from "../../../../server/landingPages";
import { collectTopics, postHasTopic } from "../../../../core/config/blog";
import { JournalPage } from "../../../../ui/blog/JournalPage";

/**
 * Topic hub (`/blog/topic/{slug}`): the Journal's board, pre-filtered to one
 * tag. Gives each topic its own indexable page, title and internal links, and
 * is where the board's topic filter points. Unknown or empty topics 404.
 */
export const revalidate = 60;
export const dynamicParams = true;

export async function generateStaticParams() {
  const posts = await getPublishedPosts();
  return collectTopics(posts).map((t) => ({ topic: t.slug }));
}

async function loadTopic(slug: string) {
  const posts = await getPublishedPosts();
  const topics = collectTopics(posts);
  return { posts, topics, topic: topics.find((t) => t.slug === slug) ?? null };
}

export async function generateMetadata({ params }: { params: Promise<{ topic: string }> }): Promise<Metadata> {
  const { topic: slug } = await params;
  const [{ posts, topic }, seo, branding] = await Promise.all([loadTopic(slug), getSeoConfig(), getBrandingConfig()]);
  if (!topic) return { title: "Topic not found", robots: { index: false, follow: false } };

  const titles = posts.filter((p) => postHasTopic(p, topic.slug)).slice(0, 3).map((p) => p.title);
  const title = `${topic.name}: guides & ideas`;
  const description =
    `${topic.count} ${topic.count === 1 ? "article" : "articles"} about ${topic.name.toLowerCase()} from the ${branding.brandName} Journal` +
    (titles.length ? `, including “${titles[0]}”.` : ".");
  const canonical = `${seo.siteUrl}/blog/topic/${topic.slug}`;
  const ogImage = branding.ogImage?.imageUrl;
  // A one-article topic is thin: keep it crawlable for links, out of the index.
  const index = seo.robots.index && topic.count >= 2;

  return {
    title,
    description,
    alternates: { canonical },
    robots: { index, follow: seo.robots.follow },
    openGraph: {
      type: "website",
      siteName: seo.siteName,
      title,
      description,
      url: canonical,
      images: ogImage ? [{ url: ogImage, alt: branding.ogImage?.alt || title }] : undefined,
    },
    twitter: { card: seo.twitterCard, title, description, images: ogImage ? [ogImage] : undefined },
  };
}

export default async function BlogTopicPage({ params }: { params: Promise<{ topic: string }> }) {
  const { topic: slug } = await params;
  const [{ posts, topics, topic }, seo, branding, legal, siteContent, siteImages] = await Promise.all([
    loadTopic(slug),
    getSeoConfig(),
    getBrandingConfig(),
    getLegalConfig(),
    getSiteContentConfig(),
    getSiteImagesConfig(),
    getLandingFooterLinks(),
  ]);
  if (!topic) notFound();

  return (
    <JournalPage
      posts={posts}
      topics={topics}
      topic={topic}
      seo={seo}
      branding={branding}
      legal={legal}
      text={siteContent.text}
      images={siteImages.images}
    />
  );
}
