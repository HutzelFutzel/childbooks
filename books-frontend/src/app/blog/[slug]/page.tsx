import type { Metadata } from "next";
import "@fontsource/fraunces/500.css";
import "@fontsource/fraunces/600.css";
import "@fontsource/fraunces/500-italic.css";
import "@fontsource/caveat/600.css";
import "@fontsource/caveat/700.css";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { getSeoConfig } from "../../../server/seo";
import { getBrandingConfig } from "../../../server/branding";
import { getLegalConfig } from "../../../server/legal";
import { getSiteContentConfig } from "../../../server/siteContent";
import { getSiteImagesConfig } from "../../../server/siteImages";
import { getPostBySlug, getPublishedPosts } from "../../../server/blog";
import { getLandingFooterLinks } from "../../../server/landingPages";
import { Nav } from "../../../ui/marketing/Nav";
import { Footer } from "../../../ui/marketing/Footer";
import { CtaBand } from "../../../ui/marketing/CtaBand";
import { BreadcrumbJsonLd } from "../../../ui/marketing/BreadcrumbJsonLd";
import { Prose } from "../../../ui/blog/Prose";
import { ArticleJsonLd } from "../../../ui/blog/ArticleJsonLd";
import { BlogAnalytics } from "../../../ui/blog/BlogAnalytics";
import { formatPostDate } from "../../../ui/blog/date";
import { ARTICLE_SECTION_IDS, extractHeadings } from "../../../ui/blog/headings";
import { Chalkboard } from "../../../ui/blog/board/Chalkboard";
import { ChalkDoodle, ChalkUnderline } from "../../../ui/blog/board/ChalkArt";
import { PinnedCard } from "../../../ui/blog/board/PinnedCard";
import { magnetColors, pinPlacement, postMagnet } from "../../../ui/blog/board/pins";
import { ArticleMotion } from "../../../ui/blog/article/ArticleMotion";
import { ArticleToc, type TocItem } from "../../../ui/blog/article/ArticleToc";
import {
  AuthorCard,
  Faq,
  InShort,
  InlineToc,
  Sources,
  Takeaways,
} from "../../../ui/blog/article/ArticleSections";
import { collectTopics, topicSlug } from "../../../core/config/blog";

/** Static params + ISR: pre-render published posts, revalidate on a short window
 *  (and on-demand from the save route). Unknown slugs render on first request. */
export const revalidate = 60;
export const dynamicParams = true;

export async function generateStaticParams() {
  const posts = await getPublishedPosts();
  return posts.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const [post, seo, branding] = await Promise.all([
    getPostBySlug(slug),
    getSeoConfig(),
    getBrandingConfig(),
  ]);
  if (!post) return { title: "Article not found", robots: { index: false, follow: false } };

  const title = post.seo.title || post.title;
  const description = post.seo.description || post.excerpt;
  const canonical = `${seo.siteUrl}${post.seo.canonicalPath || `/blog/${post.slug}`}`;
  const ogImage = post.coverImage?.imageUrl ?? branding.ogImage?.imageUrl;
  const index = seo.robots.index && !post.seo.noindex;

  return {
    title,
    description,
    alternates: {
      canonical,
      // A clean Markdown copy of the article for AI assistants and agents.
      types: { "text/markdown": `${seo.siteUrl}/blog/${post.slug}.md` },
    },
    robots: { index, follow: seo.robots.follow, googleBot: { index, follow: seo.robots.follow } },
    openGraph: {
      type: "article",
      siteName: seo.siteName,
      title,
      description,
      url: canonical,
      publishedTime: new Date(post.publishedAt ?? post.updatedAt).toISOString(),
      modifiedTime: new Date(post.updatedAt).toISOString(),
      authors: [post.author.name],
      section: post.tags[0],
      tags: post.tags,
      images: ogImage ? [{ url: ogImage, alt: post.coverImage?.alt || title }] : undefined,
    },
    twitter: {
      card: seo.twitterCard,
      title,
      description,
      images: ogImage ? [ogImage] : undefined,
    },
  };
}

export default async function ArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [post, seo, branding, legal, siteContent, siteImages, allPosts] = await Promise.all([
    getPostBySlug(slug),
    getSeoConfig(),
    getBrandingConfig(),
    getLegalConfig(),
    getSiteContentConfig(),
    getSiteImagesConfig(),
    getPublishedPosts(),
    getLandingFooterLinks(),
  ]);
  if (!post) notFound();

  const logoUrl = branding.logo?.imageUrl ?? null;
  const publishedAt = post.publishedAt ?? post.updatedAt;
  const updated = post.updatedAt - publishedAt > 24 * 60 * 60 * 1000;
  const tag = post.tags[0];
  const colors = magnetColors(collectTopics(allPosts));
  const magnet = postMagnet(post.tags, colors);

  // Related: prefer posts sharing a tag, fall back to most recent; cap at 3.
  const others = allPosts.filter((p) => p.slug !== post.slug);
  const tagset = new Set(post.tags);
  const related = [...others]
    .sort((a, b) => Number(b.tags.some((t) => tagset.has(t))) - Number(a.tags.some((t) => tagset.has(t))))
    .slice(0, 3);

  const toc: TocItem[] = [
    ...(post.summary ? [{ id: ARTICLE_SECTION_IDS.summary, label: "In short" }] : []),
    ...extractHeadings(post.body)
      .filter((h) => h.level === 2)
      .map((h) => ({ id: h.id, label: h.text })),
    ...(post.faq.length ? [{ id: ARTICLE_SECTION_IDS.faq, label: "FAQ" }] : []),
  ];

  const titleTilt = pinPlacement(`title:${post.slug}`, 1.2).tilt;
  const coverTilt = pinPlacement(`cover:${post.slug}`, 3).tilt;

  return (
    <>
      <BlogAnalytics slug={post.slug} />
      <ArticleJsonLd post={post} seo={seo} branding={branding} />
      <BreadcrumbJsonLd
        items={[
          { name: "Home", url: `${seo.siteUrl}/` },
          { name: "Blog", url: `${seo.siteUrl}/blog` },
          ...(tag ? [{ name: tag, url: `${seo.siteUrl}/blog/topic/${topicSlug(tag)}` }] : []),
          { name: post.title, url: `${seo.siteUrl}/blog/${post.slug}` },
        ]}
      />
      <Nav siteName={branding.brandName} logoUrl={logoUrl} />

      <main className="overflow-x-clip bg-canvas">
        <ArticleMotion>
          <article>
            {/* ---- The board: title card + cover photo pinned up ---- */}
            <div className="mx-auto max-w-[1340px] px-3 pt-24 sm:px-6 sm:pt-28">
              <Chalkboard
                as="header"
                ledge={false}
                innerClassName="px-5 pb-28 pt-6 sm:px-10 sm:pb-40 sm:pt-9 lg:px-14 lg:pb-44"
              >
                <ChalkDoodle name="star" className="chalk-amber right-[4%] top-5 hidden w-12 sm:block" />
                <ChalkDoodle name="spark" className="chalk-blue bottom-[18%] left-[2%] hidden w-9 lg:block" />

                <nav aria-label="Breadcrumb">
                  <ol className="flex list-none flex-wrap items-center gap-x-3 gap-y-1 p-0 text-[1.35rem] leading-none">
                    <li>
                      <Link href="/blog" className="chalk opacity-80 transition-opacity hover:opacity-100">
                        ← Journal
                      </Link>
                    </li>
                    {tag && (
                      <>
                        <li aria-hidden className="chalk opacity-50">/</li>
                        <li>
                          <Link
                            href={`/blog/topic/${topicSlug(tag)}`}
                            className="chalk chalk-amber opacity-90 transition-opacity hover:opacity-100"
                          >
                            {tag}
                          </Link>
                        </li>
                      </>
                    )}
                  </ol>
                </nav>

                <div className="mt-9 grid items-start gap-12 lg:mt-12 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:gap-16">
                  {/* Title card */}
                  <div
                    data-pin
                    data-static
                    data-tilt={titleTilt}
                    className="relative"
                    style={{ transform: `rotate(${titleTilt}deg)`, transformOrigin: "50% 0%" }}
                  >
                    <span aria-hidden data-magnet data-color={magnet} className="magnet" style={{ left: "calc(12% - 13px)", top: -10, "--magnet-size": "26px" } as CSSProperties} />
                    <span aria-hidden data-magnet data-color={magnet} className="magnet" style={{ left: "calc(88% - 13px)", top: -10, "--magnet-size": "26px" } as CSSProperties} />
                    <div className="index-card pinned-shadow px-6 pb-7 pt-4 [--rule-top:3.4rem] sm:px-9 sm:pb-9">
                      <p className="flex h-[calc(3.4rem-1rem)] items-center text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">
                        {tag ?? "Journal"}
                      </p>
                      <h1 className="mt-5 font-editorial text-[2.1rem] font-semibold leading-[1.1] tracking-tight text-ink-900 text-balance sm:text-5xl lg:text-[3.35rem]">
                        {post.title}
                      </h1>
                      {post.excerpt && (
                        <p className="mt-5 max-w-2xl text-lg leading-relaxed text-ink-600">{post.excerpt}</p>
                      )}
                      <p className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-500">
                        <span className="font-semibold text-ink-800">{post.author.name}</span>
                        <span aria-hidden>·</span>
                        <time dateTime={new Date(publishedAt).toISOString()}>{formatPostDate(publishedAt)}</time>
                        {updated && (
                          <>
                            <span aria-hidden>·</span>
                            <span>
                              Updated <time dateTime={new Date(post.updatedAt).toISOString()}>{formatPostDate(post.updatedAt)}</time>
                            </span>
                          </>
                        )}
                        <span aria-hidden>·</span>
                        <span>{post.readingMinutes} min read</span>
                      </p>
                    </div>
                  </div>

                  {/* Cover photo */}
                  {post.coverImage?.imageUrl ? (
                    <figure
                      data-pin
                      data-static
                      data-tilt={coverTilt}
                      className="relative mx-auto w-full max-w-md lg:mt-6"
                      style={{ transform: `rotate(${coverTilt}deg)`, transformOrigin: "50% 0%" }}
                    >
                      <span aria-hidden data-magnet data-color="cream" className="magnet" style={{ left: "calc(50% - 12px)", top: -10, "--magnet-size": "24px" } as CSSProperties} />
                      <div className="polaroid pinned-shadow p-3 pb-14">
                        <div className="relative aspect-[4/3] w-full overflow-hidden bg-brand-50">
                          <Image
                            src={post.coverImage.imageUrl}
                            alt={post.coverImage.alt || post.title}
                            fill
                            priority
                            sizes="(max-width: 1024px) 90vw, 448px"
                            className="object-cover"
                          />
                        </div>
                        {post.coverImage.alt && (
                          <figcaption className="absolute inset-x-4 bottom-3 truncate text-center font-hand text-xl font-semibold text-ink-600">
                            {post.coverImage.alt}
                          </figcaption>
                        )}
                      </div>
                    </figure>
                  ) : (
                    <div aria-hidden className="relative hidden lg:block">
                      <p className="chalk mt-10 text-4xl leading-tight -rotate-3">
                        {post.readingMinutes} minutes,
                        <br />
                        one good idea.
                      </p>
                      <ChalkUnderline className="chalk-coral mt-2 h-4 w-64" />
                      <ChalkDoodle name="book" className="chalk-amber relative mt-8 block w-24" />
                    </div>
                  )}
                </div>
              </Chalkboard>
            </div>

            {/* ---- The sheet: the article, pinned over the board's lower edge ---- */}
            <div className="relative mx-auto -mt-20 flex max-w-[1180px] items-start justify-center gap-10 px-3 sm:-mt-28 sm:px-6 xl:gap-14">
              <div
                data-sheet
                className="article-sheet relative w-full max-w-[780px] rounded-[2px] px-6 pb-14 pt-12 sm:px-12 sm:pb-16 sm:pt-16 lg:px-16"
              >
                <span aria-hidden data-magnet data-color="coral" className="magnet" style={{ left: 28, top: -10, "--magnet-size": "26px" } as CSSProperties} />
                <span aria-hidden data-magnet data-color="coral" className="magnet" style={{ right: 28, top: -10, "--magnet-size": "26px" } as CSSProperties} />
                {/* Reading ribbon on the sheet's edge (grows with progress). */}
                <span aria-hidden className="pointer-events-none absolute -right-2.5 top-0 hidden h-full w-5 sm:block">
                  <span
                    data-ribbon
                    className="absolute inset-x-0 top-0 block h-14"
                    style={{
                      background:
                        "linear-gradient(90deg, rgba(0,0,0,0.12), rgba(255,255,255,0.18) 45%, rgba(0,0,0,0.1)), var(--color-brand-500)",
                      clipPath: "polygon(0 0, 100% 0, 100% 100%, 50% calc(100% - 9px), 0 100%)",
                      boxShadow: "0 2px 4px rgba(0,0,0,0.2)",
                    }}
                  />
                </span>

                {post.summary && <InShort summary={post.summary} />}
                {post.takeaways.length > 0 && <Takeaways items={post.takeaways} />}
                <InlineToc items={toc} />

                <Prose markdown={post.body} />

                {post.faq.length > 0 && <Faq items={post.faq} />}
                {post.sources.length > 0 && <Sources items={post.sources} />}
                <AuthorCard author={post.author} publishedAt={publishedAt} updatedAt={post.updatedAt} />
              </div>

              {toc.length >= 2 && (
                <aside className="sticky top-28 hidden w-[240px] shrink-0 pt-40 lg:block xl:w-[260px]">
                  <ArticleToc items={toc} />
                </aside>
              )}
            </div>
          </article>

          {/* ---- Keep reading: a small board with three more articles ---- */}
          {related.length > 0 && (
            <div className="mx-auto mt-24 max-w-[1340px] px-3 sm:px-6">
              <Chalkboard as="section" aria-labelledby="keep-reading" innerClassName="px-5 pb-12 pt-9 sm:px-10 sm:pb-14 lg:px-14">
                <div className="relative w-fit">
                  <h2 id="keep-reading" data-chalk-write className="chalk text-[2.5rem] font-bold leading-none sm:text-5xl">
                    Keep reading
                  </h2>
                  <ChalkUnderline className="chalk-coral mt-1 h-4 w-[105%]" />
                </div>
                <ul className="mt-12 grid list-none grid-cols-1 gap-x-10 gap-y-12 p-0 sm:grid-cols-2 lg:grid-cols-3">
                  {related.map((p, i) => (
                    <li key={p.slug}>
                      <PinnedCard
                        post={p}
                        variant={i === 1 ? "index" : "photo"}
                        magnet={postMagnet(p.tags, colors)}
                        headingLevel={3}
                      />
                    </li>
                  ))}
                </ul>
              </Chalkboard>
            </div>
          )}
        </ArticleMotion>

        <div className="mt-24">
          <CtaBand text={siteContent.text} images={siteImages.images} />
        </div>
      </main>

      <Footer siteName={branding.brandName} logoUrl={logoUrl} legal={legal} />
    </>
  );
}
