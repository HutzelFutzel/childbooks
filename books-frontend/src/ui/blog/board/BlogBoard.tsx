"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { postHasTopic, type BlogPostSummary, type BlogTopic } from "../../../core/config/blog";
import { cn } from "../../lib/cn";
import { Flip, ScrollTrigger, gsap, prefersReducedMotion } from "../../lib/gsap";
import { usePinboard } from "./usePinboard";
import { ChalkCircle, ChalkDoodle, ChalkUnderline } from "./ChalkArt";
import { AskNote, PinnedCard, type PinnedCardVariant } from "./PinnedCard";
import { postMagnet, type MagnetColor } from "./pins";

/**
 * The Journal's board: every published article pinned to the chalkboard, a
 * chalk-written topic filter, and "Ask the Studio" notes.
 *
 * ## Topics
 * Each topic is a real link to its hub page (`/blog/topic/{slug}`), so
 * crawlers and new tabs get a proper page. A plain click filters in place:
 * the cards re-pin with GSAP Flip (leavers drop off the board, the rest slide
 * to their new spots) and the URL follows with `history.pushState`.
 *
 * ## Motion
 * Chalk writing, pinning, hover swing and unpinning come from
 * {@link usePinboard}; the topic filter adds the Flip re-pinning. All of it
 * is skipped under `prefers-reduced-motion`.
 */

export interface BlogBoardProps {
  posts: BlogPostSummary[];
  topics: BlogTopic[];
  colors: Record<string, MagnetColor>;
  /** Topic slug to start filtered by (topic hub pages). */
  initialTopic: string | null;
  /** Visible board title, e.g. "Pinned this week". */
  title: string;
}

/** How many "Ask the Studio" notes are pinned at once. */
const ASK_NOTES = 4;

/** Card paper by position: one big photo, then a rhythm of cards and photos. */
function variantFor(index: number): PinnedCardVariant {
  if (index === 0) return "feature";
  return index % 3 === 1 ? "photo" : "index";
}

function topicFromPath(pathname: string): string | null {
  const m = /^\/blog\/topic\/([^/?#]+)/.exec(pathname);
  return m ? decodeURIComponent(m[1]) : null;
}

export function BlogBoard({ posts, topics, colors, initialTopic, title }: BlogBoardProps) {
  const scope = useRef<HTMLDivElement>(null);
  const flipState = useRef<Flip.FlipState | null>(null);
  const [topic, setTopic] = useState<string | null>(initialTopic);

  const visible = useMemo(
    () => new Set(posts.filter((p) => !topic || postHasTopic(p, topic)).map((p) => p.slug)),
    [posts, topic],
  );
  const questions = useMemo(
    () => posts.filter((p): p is BlogPostSummary & { question: NonNullable<BlogPostSummary["question"]> } => !!p.question),
    [posts],
  );
  // A handful of notes, not a wall: the newest four matching the filter.
  const askShown = useMemo(
    () => new Set(questions.filter((p) => visible.has(p.slug)).slice(0, ASK_NOTES).map((p) => p.slug)),
    [questions, visible],
  );
  const visibleQuestions = askShown.size;
  const activeTopic = topics.find((t) => t.slug === topic) ?? null;
  // The chalk row lists the main topics (2+ articles, at most eight); smaller
  // tags still have hub pages, linked from their articles. The current topic
  // always shows, so a hub page can be un-filtered from where it is.
  const shelfTopics = useMemo(() => {
    const main = topics.filter((t) => t.count >= 2).slice(0, 8);
    return activeTopic && !main.includes(activeTopic) ? [...main, activeTopic] : main;
  }, [topics, activeTopic]);

  // ---- Filtering -----------------------------------------------------------

  const capture = useCallback(() => {
    const root = scope.current;
    if (!root || prefersReducedMotion()) return;
    flipState.current = Flip.getState(root.querySelectorAll("[data-flip-item]"));
  }, []);

  const select = useCallback(
    (next: string | null, e?: MouseEvent<HTMLAnchorElement>) => {
      // Let modified clicks open the hub page in a new tab/window as usual.
      if (e && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)) return;
      e?.preventDefault();
      if (next === topic) return;
      capture();
      setTopic(next);
      const href = next ? `/blog/topic/${next}` : "/blog";
      if (window.location.pathname !== href) window.history.pushState(null, "", href);
    },
    [capture, topic],
  );

  // Back/forward between /blog and topic URLs re-filters in place.
  useEffect(() => {
    const onPop = () => {
      capture();
      setTopic(topicFromPath(window.location.pathname));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [capture]);

  // After the filter re-renders, animate from the captured layout.
  useLayoutEffect(() => {
    const state = flipState.current;
    const root = scope.current;
    if (!state || !root) return;
    flipState.current = null;
    Flip.from(state, {
      duration: 0.75,
      ease: "power3.inOut",
      absolute: true,
      stagger: 0.025,
      onEnter: (els) =>
        gsap.fromTo(
          els,
          { autoAlpha: 0, y: -46, rotation: () => gsap.utils.random(-9, 9) },
          { autoAlpha: 1, y: 0, rotation: 0, duration: 0.7, delay: 0.25, ease: "back.out(1.5)", stagger: 0.05 },
        ),
      onLeave: (els) =>
        gsap.to(els, {
          autoAlpha: 0,
          y: 70,
          rotation: () => gsap.utils.random(-14, 14),
          duration: 0.45,
          ease: "power2.in",
        }),
    });
    // Ring the chosen topic in chalk.
    const ring = root.querySelector<SVGSVGElement>("[data-chalk-circle][data-active] path");
    if (ring) gsap.fromTo(ring, { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.55, ease: "power1.inOut" });
    ScrollTrigger.refresh();
  }, [topic]);

  // ---- Entrance + hover (shared with the article page) -----------------------

  const handlers = usePinboard(scope);

  // ---- Render ----------------------------------------------------------------

  const count = visible.size;

  return (
    <div ref={scope} className="relative" {...handlers}>
      <ChalkDoodle name="star" className="chalk-amber right-[3%] top-6 hidden w-14 sm:block" />
      <ChalkDoodle name="moon" className="chalk-blue bottom-[22%] left-[1.5%] hidden w-12 lg:block" />

      <div className="flex flex-col gap-7">
        <div className="relative w-fit">
          <h2 id="board-title" data-chalk-write className="chalk text-[2.6rem] leading-none font-bold sm:text-6xl">
            {activeTopic ? activeTopic.name : title}
          </h2>
          <ChalkUnderline className="chalk-coral mt-1 h-4 w-[105%]" />
        </div>

        {topics.length > 1 && (
          <nav aria-label="Topics">
            {/* Phones: one row that scrolls sideways; wider screens wrap. */}
            <ul className="-mx-5 flex list-none snap-x items-center gap-x-6 gap-y-3 overflow-x-auto py-3 pl-8 pr-5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pl-0 [&::-webkit-scrollbar]:hidden">
              <li className="shrink-0 snap-start">
                <TopicLink href="/blog" active={!topic} onClick={(e) => select(null, e)}>
                  All
                </TopicLink>
              </li>
              {shelfTopics.map((t) => (
                <li key={t.slug} className="shrink-0 snap-start">
                  <TopicLink href={`/blog/topic/${t.slug}`} active={topic === t.slug} onClick={(e) => select(t.slug, e)} color={colors[t.slug]}>
                    {t.name}
                  </TopicLink>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>

      <p className="sr-only" aria-live="polite">
        {activeTopic ? `${count} ${count === 1 ? "article" : "articles"} about ${activeTopic.name}` : `${count} articles`}
      </p>

      <ol className="mt-12 grid list-none grid-cols-1 gap-x-8 gap-y-12 p-0 sm:grid-cols-2 sm:gap-x-10 lg:grid-cols-3 lg:gap-x-12 lg:gap-y-14 [grid-auto-flow:dense]">
        {posts.map((post, i) => {
          const variant = variantFor(i);
          return (
            <li
              key={post.slug}
              data-flip-item
              data-flip-id={`post:${post.slug}`}
              className={cn(
                variant === "feature" && "sm:col-span-2",
                // Only the big photo is tall enough to fill two rows.
                variant === "feature" && post.coverImage?.imageUrl && "lg:row-span-2",
                !visible.has(post.slug) && "hidden",
              )}
            >
              <PinnedCard
                post={post}
                variant={variant}
                magnet={postMagnet(post.tags, colors)}
                headingLevel={3}
                priority={i === 0}
              />
            </li>
          );
        })}
      </ol>

      {questions.length > 0 && (
        <section aria-labelledby="ask-title" className={cn("relative mt-20", visibleQuestions === 0 && "hidden")}>
          <div className="relative w-fit">
            <h2 id="ask-title" className="chalk chalk-amber text-4xl font-bold leading-none sm:text-5xl">
              Ask the Studio
            </h2>
            <ChalkDoodle name="arrow" className="chalk-amber -right-20 top-3 hidden w-16 rotate-[18deg] sm:block" />
          </div>
          <p className="chalk chalk-blue mt-3 max-w-xl text-xl leading-snug">
            Quick answers from our articles. Tap a note for the whole story.
          </p>
          <ul className="mt-10 grid list-none grid-cols-1 gap-x-8 gap-y-10 p-0 sm:grid-cols-2 lg:grid-cols-4">
            {questions.map((post) => (
              <li
                key={post.slug}
                data-flip-item
                data-flip-id={`ask:${post.slug}`}
                className={cn(!askShown.has(post.slug) && "hidden")}
              >
                <AskNote post={post} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function TopicLink({
  href,
  active,
  onClick,
  color,
  children,
}: {
  href: string;
  active: boolean;
  onClick: (e: MouseEvent<HTMLAnchorElement>) => void;
  color?: MagnetColor;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      data-topic-link
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={cn(
        "relative inline-flex items-center gap-2 rounded-sm text-[1.55rem] leading-none font-semibold outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-accent-300 focus-visible:ring-offset-4 focus-visible:ring-offset-[#1f2434]",
        active ? "opacity-100" : "opacity-70 hover:opacity-100",
      )}
    >
      {color && <span aria-hidden className="magnet !static inline-block [--magnet-size:12px]" data-color={color} />}
      <span className="chalk">{children}</span>
      <ChalkCircle active={active} />
    </a>
  );
}
