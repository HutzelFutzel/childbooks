import "@fontsource/fraunces/600.css";
import "@fontsource/caveat/600.css";
import "@fontsource/caveat/700.css";
import "./board.css";
import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import { topicSlug, type BlogPostSummary } from "../../../core/config/blog";
import { cn } from "../../lib/cn";
import { formatPostDate } from "../date";
import { pinPlacement, type MagnetColor } from "./pins";

/**
 * One article pinned to the chalkboard. Three papers, so the board has rhythm:
 *
 * - `feature`: a large instant photo of the cover with the headline on its chin
 *   (the newest article),
 * - `photo`: a smaller instant photo with the title as its caption,
 * - `index`: a ruled index card, the excerpt written on its lines.
 *
 * An article without a cover is never shown as an empty photo: it becomes an
 * index card (a large one when it is the feature).
 *
 * Each card is a real `<article>` whose title is the link (stretched over the
 * card), so the board is a plain list of headed, linked articles underneath.
 * Tilt and magnet spot come from the slug, so they are stable across renders.
 *
 * `data-pin`, `data-magnet` and `data-tilt` are the hooks the board's GSAP
 * choreography uses; without JS, the cards simply hang where they are.
 */

export type PinnedCardVariant = "feature" | "photo" | "index";

export interface PinnedCardProps {
  post: BlogPostSummary;
  variant: PinnedCardVariant;
  magnet: MagnetColor;
  /** Heading level of the title: h2 on the Journal index, h3 in "Keep reading". */
  headingLevel?: 2 | 3;
  /** Preload the cover (the first, above-the-fold card only). */
  priority?: boolean;
  className?: string;
}

function Meta({ post, className }: { post: BlogPostSummary; className?: string }) {
  return (
    <p className={cn("flex flex-wrap items-center gap-x-2 text-xs text-ink-500", className)}>
      <time dateTime={new Date(post.publishedAt).toISOString()}>{formatPostDate(post.publishedAt)}</time>
      <span aria-hidden>·</span>
      <span>{post.readingMinutes} min read</span>
    </p>
  );
}

function Cover({
  post,
  sizes,
  priority,
  className,
}: {
  post: BlogPostSummary;
  sizes: string;
  priority?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("relative overflow-hidden bg-linear-to-br from-brand-100 via-canvas to-accent-100", className)}>
      {post.coverImage?.imageUrl && (
        <Image
          src={post.coverImage.imageUrl}
          alt={post.coverImage.alt || post.title}
          fill
          sizes={sizes}
          priority={priority}
          className="object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
        />
      )}
      {/* Print sheen: the photo is behind a glossy surface. */}
      <span aria-hidden className="pointer-events-none absolute inset-0 bg-linear-to-br from-white/20 via-transparent to-black/10" />
    </div>
  );
}

export function PinnedCard({
  post,
  variant: wanted,
  magnet,
  headingLevel = 2,
  priority,
  className,
}: PinnedCardProps) {
  const hasCover = Boolean(post.coverImage?.imageUrl);
  const variant = wanted === "photo" && !hasCover ? "index" : wanted;
  const placement = pinPlacement(post.slug, variant === "feature" ? 1.4 : 2.6);
  const { tilt } = placement;
  // The big photo is held by two magnets near its top corners; the rest by one.
  const magnetX = variant === "feature" ? 14 : placement.magnetX;
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const tag = post.tags[0];
  const href = `/blog/${post.slug}`;
  const topics = post.tags.map(topicSlug).join(" ");

  const title = (
    <Link
      href={href}
      data-pin-link
      className="outline-none after:absolute after:inset-0 after:z-[2] after:content-[''] focus-visible:after:rounded-sm focus-visible:after:ring-2 focus-visible:after:ring-accent-300 focus-visible:after:ring-offset-4 focus-visible:after:ring-offset-[#1f2434]"
    >
      {post.title}
    </Link>
  );

  return (
    <article
      data-pin
      data-slug={post.slug}
      data-topics={topics}
      data-tilt={tilt}
      className={cn("board-card group relative h-full", className)}
      style={{ transform: `rotate(${tilt}deg)`, transformOrigin: variant === "feature" ? "50% 0%" : `${magnetX}% 0%` } as CSSProperties}
    >
      <span
        aria-hidden
        data-magnet
        data-color={magnet}
        className="magnet"
        style={{ left: `calc(${magnetX}% - var(--magnet-size, 22px) / 2)`, top: -9, ...(variant === "feature" ? { "--magnet-size": "28px" } : {}) } as CSSProperties}
      />
      {variant === "feature" && (
        <span
          aria-hidden
          data-magnet
          data-color={magnet}
          className="magnet"
          style={{ left: "calc(86% - 14px)", top: -11, "--magnet-size": "28px" } as CSSProperties}
        />
      )}

      {variant === "feature" && !hasCover && (
        <div className="index-card pinned-shadow relative flex h-full flex-col px-6 pb-7 pt-3 sm:px-9">
          <p className="flex h-[calc(3.1rem-0.75rem)] items-center text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">
            {tag ?? "Journal"}
          </p>
          <Heading className="mt-6 font-editorial text-3xl font-semibold leading-[1.15] tracking-tight text-ink-900 text-balance sm:text-[2.5rem]">
            {title}
          </Heading>
          <p className="mb-6 mt-4 max-w-2xl text-base leading-[1.6rem] text-ink-700 sm:text-lg sm:leading-[1.6rem]">{post.excerpt}</p>
          <Meta post={post} className="mt-auto" />
        </div>
      )}

      {variant === "feature" && hasCover && (
        <div className="polaroid pinned-shadow relative flex h-full flex-col p-3 pb-6 sm:p-4 sm:pb-7">
          <Cover
            post={post}
            priority={priority}
            sizes="(max-width: 640px) 90vw, (max-width: 1024px) 80vw, 640px"
            className="aspect-[16/10] w-full"
          />
          <div className="px-1 pt-5 sm:px-2">
            {tag && <p className="font-hand text-2xl font-semibold leading-none text-brand-600">{tag}</p>}
            <Heading className="mt-2 font-editorial text-2xl font-semibold leading-[1.15] tracking-tight text-ink-900 text-balance sm:text-[2rem]">
              {title}
            </Heading>
            <p className="mt-3 line-clamp-3 text-base leading-relaxed text-ink-600">{post.excerpt}</p>
            <Meta post={post} className="mt-4" />
          </div>
        </div>
      )}

      {variant === "photo" && (
        <div className="polaroid pinned-shadow relative flex h-full flex-col p-2.5 pb-4">
          <Cover post={post} sizes="(max-width: 640px) 90vw, (max-width: 1024px) 45vw, 340px" className="aspect-[4/3] w-full" />
          <div className="flex flex-1 flex-col px-1.5 pt-3.5">
            {tag && <p className="font-hand text-xl font-semibold leading-none text-brand-600">{tag}</p>}
            <Heading className="mt-1.5 font-editorial text-lg font-semibold leading-snug text-ink-900 text-balance">
              {title}
            </Heading>
            <Meta post={post} className="mt-auto pt-3" />
          </div>
        </div>
      )}

      {variant === "index" && (
        <div className="index-card pinned-shadow relative flex h-full flex-col px-5 pb-5 pt-3">
          {post.coverImage?.imageUrl && (
            <div className="absolute -right-3 -top-4 z-[1] w-[4.6rem] rotate-6 bg-white p-1 pb-2.5 shadow-[0_6px_10px_-4px_rgba(0,0,0,0.45)]">
              <span aria-hidden className="tape -top-2 left-1/2 -translate-x-1/2 rotate-[-8deg] [--tape-w:2.8rem]" />
              <div className="relative aspect-square w-full overflow-hidden">
                <Image src={post.coverImage.imageUrl} alt="" fill sizes="80px" className="object-cover" />
              </div>
            </div>
          )}
          <p className="flex h-[calc(3.1rem-0.75rem)] items-center pr-16 text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">
            {tag ?? "Journal"}
          </p>
          <Heading className="mt-2 font-editorial text-xl font-semibold leading-[1.6rem] text-ink-900 text-balance">
            {title}
          </Heading>
          <p className="mt-[1.6rem] line-clamp-3 text-base leading-[1.6rem] text-ink-700">{post.excerpt}</p>
          <Meta post={post} className="mt-auto pt-4" />
        </div>
      )}
    </article>
  );
}

/**
 * A kraft-paper "Ask the Studio" note: one question an article answers, with
 * the start of the answer and a link into the article's FAQ.
 */
export function AskNote({
  post,
  className,
}: {
  post: BlogPostSummary & { question: NonNullable<BlogPostSummary["question"]> };
  className?: string;
}) {
  const { tilt } = pinPlacement(`ask:${post.slug}`, 3.2);
  return (
    <article
      data-pin
      data-slug={post.slug}
      data-topics={post.tags.map(topicSlug).join(" ")}
      data-tilt={tilt}
      className={cn("board-card group relative h-full", className)}
      style={{ transform: `rotate(${tilt}deg)`, transformOrigin: "50% 0%" }}
    >
      <span aria-hidden className="tape -top-3 left-1/2 -translate-x-1/2 rotate-[-4deg]" />
      <div className="kraft pinned-shadow relative flex h-full flex-col px-5 pb-5 pt-6">
        <h3 className="font-hand text-[1.7rem] font-bold leading-[1.05] text-ink-900 text-balance">
          <Link
            href={`/blog/${post.slug}#faq`}
            data-pin-link
            className="outline-none after:absolute after:inset-0 after:z-[2] after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-accent-300 focus-visible:after:ring-offset-4 focus-visible:after:ring-offset-[#1f2434]"
          >
            {post.question.question}
          </Link>
        </h3>
        <p className="mt-3 line-clamp-4 text-sm leading-relaxed text-ink-800/85">{post.question.answer}</p>
        <p className="mt-auto pt-4 text-xs font-semibold text-ink-900/70">
          From “{post.title}” <span aria-hidden className="inline-block transition-transform group-hover:translate-x-1">→</span>
        </p>
      </div>
    </article>
  );
}
