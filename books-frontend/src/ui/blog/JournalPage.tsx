import "@fontsource/fraunces/500.css";
import "@fontsource/fraunces/600.css";
import "@fontsource/fraunces/500-italic.css";
import "@fontsource/caveat/600.css";
import Link from "next/link";
import { postHasTopic, type BlogPostSummary, type BlogTopic } from "@/core/config/blog";
import type { SeoConfig } from "@/core/config/seo";
import type { BrandingConfig } from "@/core/config/branding";
import type { LegalConfig } from "@/core/config/legal";
import type { SiteImagesMap, SiteTextMap } from "../marketing/content";
import { Nav } from "../marketing/Nav";
import { Footer } from "../marketing/Footer";
import { CtaBand } from "../marketing/CtaBand";
import { BreadcrumbJsonLd } from "../marketing/BreadcrumbJsonLd";
import { Chalkboard } from "./board/Chalkboard";
import { BlogBoard } from "./board/BlogBoard";
import { magnetColors } from "./board/pins";
import { BlogJsonLd } from "./BlogJsonLd";

/**
 * The Journal (`/blog`) and its topic hubs (`/blog/topic/{slug}`): a short
 * editorial header on the cream canvas, then every article pinned to the
 * chalkboard. Both routes render this, so a topic hub is the same board
 * pre-filtered (and the board can switch topics in place without a reload).
 */
export function JournalPage({
  posts,
  topics,
  topic,
  seo,
  branding,
  legal,
  text,
  images,
}: {
  posts: BlogPostSummary[];
  topics: BlogTopic[];
  /** Set on a topic hub page. */
  topic: BlogTopic | null;
  seo: SeoConfig;
  branding: BrandingConfig;
  legal: LegalConfig;
  text: SiteTextMap;
  images: SiteImagesMap;
}) {
  const logoUrl = branding.logo?.imageUrl ?? null;
  const journal = `The ${branding.brandName} Journal`;
  const heading = topic ? topic.name : "Notes on stories, reading & making children’s books";
  const lead = topic
    ? `${topic.count} ${topic.count === 1 ? "article" : "articles"} from the ${branding.brandName} Journal about ${topic.name.toLowerCase()}: practical guides, ideas and research for parents and storytellers.`
    : "Practical guides, story ideas and research for parents, grandparents and teachers who want to raise readers, and turn their own stories into beautiful picture books.";
  const topicPosts = topic ? posts.filter((p) => postHasTopic(p, topic.slug)) : posts;

  return (
    <>
      <BreadcrumbJsonLd
        items={[
          { name: "Home", url: `${seo.siteUrl}/` },
          { name: "Blog", url: `${seo.siteUrl}/blog` },
          ...(topic ? [{ name: topic.name, url: `${seo.siteUrl}/blog/topic/${topic.slug}` }] : []),
        ]}
      />
      <BlogJsonLd
        posts={topicPosts}
        seo={seo}
        name={topic ? `${topic.name} · ${journal}` : journal}
        description={lead}
        topic={topic ?? undefined}
      />
      <Nav siteName={branding.brandName} logoUrl={logoUrl} />

      <main className="overflow-x-clip bg-canvas">
        <header className="relative mx-auto max-w-6xl px-6 pb-12 pt-28 sm:pb-16 sm:pt-36">
          {topic ? (
            <nav aria-label="Breadcrumb" className="mb-6 text-sm text-ink-500">
              <ol className="flex list-none items-center gap-2 p-0">
                <li>
                  <Link href="/blog" className="font-medium transition hover:text-ink-800">
                    Journal
                  </Link>
                </li>
                <li aria-hidden>/</li>
                <li aria-current="page" className="text-ink-700">
                  {topic.name}
                </li>
              </ol>
            </nav>
          ) : null}
          <p className="w-fit -rotate-2 font-hand text-[1.7rem] font-semibold leading-none text-brand-600">
            {topic ? "Journal topic" : journal}
          </p>
          <h1 className="mt-4 max-w-4xl font-editorial text-[2.6rem] font-semibold leading-[1.04] tracking-tight text-ink-900 text-balance sm:text-6xl lg:text-7xl">
            {heading}
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-ink-600 sm:text-xl">{lead}</p>
          {!topic && posts.length > 0 && (
            <p className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-500">
              <span>
                <strong className="font-semibold text-ink-800">{posts.length}</strong> articles
              </span>
              <span aria-hidden>·</span>
              <span>
                <strong className="font-semibold text-ink-800">{topics.length}</strong> topics
              </span>
              <span aria-hidden>·</span>
              <span>Updated {new Date(Math.max(...posts.map((p) => p.updatedAt))).toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span>
            </p>
          )}
        </header>

        <div className="mx-auto max-w-[1340px] px-3 pb-24 sm:px-6">
          {posts.length === 0 ? (
            <Chalkboard innerClassName="px-6 py-20 text-center">
              <p className="chalk text-4xl">Nothing pinned yet. Check back soon!</p>
            </Chalkboard>
          ) : (
            <Chalkboard
              as="section"
              aria-labelledby="board-title"
              innerClassName="px-5 pb-12 pt-9 sm:px-10 sm:pb-16 sm:pt-12 lg:px-14 lg:pb-20"
            >
              <BlogBoard
                posts={posts}
                topics={topics}
                colors={magnetColors(topics)}
                initialTopic={topic?.slug ?? null}
                title="Fresh off the press"
              />
            </Chalkboard>
          )}
        </div>

        <CtaBand text={text} images={images} />
      </main>
      <Footer siteName={branding.brandName} logoUrl={logoUrl} legal={legal} />
    </>
  );
}
