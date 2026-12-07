import type { BlogAuthor, BlogFaqItem, BlogSource } from "@/core/config/blog";
import { ARTICLE_SECTION_IDS } from "../headings";
import { formatPostDate } from "../date";

/**
 * The answer-first sections around an article body. Plain, server-rendered
 * HTML with real headings, so readers, crawlers and answer engines see the
 * same text: "In short" (the quotable answer), key takeaways, the FAQ (also
 * emitted as FAQPage data, only because it is visible here) and sources.
 */

/** "In short": a kraft note taped to the sheet, holding the one-paragraph answer. */
export function InShort({ summary }: { summary: string }) {
  return (
    <section aria-labelledby={ARTICLE_SECTION_IDS.summary} className="relative mb-10 mt-2 -rotate-[0.6deg]">
      <span aria-hidden className="tape -top-3 left-8 rotate-[-5deg]" />
      <div className="kraft rounded-[2px] px-6 pb-6 pt-7 shadow-[0_1px_1px_rgba(60,35,10,0.18),0_10px_20px_-10px_rgba(60,35,10,0.4)] sm:px-8">
        <h2
          id={ARTICLE_SECTION_IDS.summary}
          className="scroll-mt-28 font-hand text-[1.75rem] font-bold leading-none text-ink-900"
        >
          In short
        </h2>
        <p className="mt-3 text-lg leading-relaxed text-ink-900/90">{summary}</p>
      </div>
    </section>
  );
}

/** Key takeaways: a short list with hand-drawn coral ticks. */
export function Takeaways({ items }: { items: string[] }) {
  return (
    <section aria-labelledby={ARTICLE_SECTION_IDS.takeaways} className="mb-12">
      <h2
        id={ARTICLE_SECTION_IDS.takeaways}
        className="scroll-mt-28 font-hand text-[1.75rem] font-bold leading-none text-brand-700"
      >
        Key takeaways
      </h2>
      <ul className="mt-4 list-none space-y-3 p-0">
        {items.map((item) => (
          <li key={item} className="flex gap-3 text-[17px] leading-relaxed text-ink-800">
            <svg viewBox="0 0 24 24" aria-hidden className="mt-1 size-5 shrink-0 text-brand-500">
              <path
                d="M3.5 12.5c2.2 1.6 4 3.6 5.4 6 2.8-5.6 6.6-10 11.6-13.6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Mobile table of contents (desktop gets the pinned index card). */
export function InlineToc({ items }: { items: { id: string; label: string }[] }) {
  if (items.length < 3) return null;
  return (
    <details className="group mb-12 rounded-xl border border-ink-200/70 bg-ink-50/40 px-5 py-3 lg:hidden">
      <summary className="cursor-pointer list-none font-hand text-[1.45rem] font-bold text-ink-800 [&::-webkit-details-marker]:hidden">
        On this page <span aria-hidden className="ml-1 inline-block transition-transform group-open:rotate-90">›</span>
      </summary>
      <nav aria-label="On this page">
        <ol className="mt-2 list-none space-y-1.5 p-0 pb-1">
          {items.map((item) => (
            <li key={item.id}>
              <a href={`#${item.id}`} className="text-[15px] text-ink-600 underline-offset-2 hover:text-ink-900 hover:underline">
                {item.label}
              </a>
            </li>
          ))}
        </ol>
      </nav>
    </details>
  );
}

/** Visible FAQ. Answers sit in `<details>`, which stay in the HTML for crawlers. */
export function Faq({ items }: { items: BlogFaqItem[] }) {
  return (
    <section aria-labelledby="faq-title" id={ARTICLE_SECTION_IDS.faq} className="mt-16 scroll-mt-28">
      <h2 id="faq-title" className="font-editorial text-[1.75rem] font-semibold tracking-tight text-ink-900 sm:text-[2rem]">
        Frequently asked questions
      </h2>
      <div className="mt-6 divide-y divide-ink-200/70 border-y border-ink-200/70">
        {items.map((item, i) => (
          <details key={item.question} className="group py-1" open={i === 0}>
            <summary className="flex cursor-pointer list-none items-start justify-between gap-4 py-4 text-lg font-semibold text-ink-900 [&::-webkit-details-marker]:hidden">
              <h3 className="font-sans text-lg font-semibold leading-snug">{item.question}</h3>
              <span
                aria-hidden
                className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-600 transition-transform duration-300 group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <p className="pb-5 pr-10 text-[17px] leading-relaxed text-ink-700">{item.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function Sources({ items }: { items: BlogSource[] }) {
  return (
    <section aria-labelledby={ARTICLE_SECTION_IDS.sources} className="mt-14">
      <h2
        id={ARTICLE_SECTION_IDS.sources}
        className="scroll-mt-28 font-hand text-[1.6rem] font-bold leading-none text-ink-800"
      >
        Sources
      </h2>
      <ol className="mt-4 list-decimal space-y-2 pl-6 text-[15px] leading-relaxed text-ink-600 marker:text-ink-400">
        {items.map((s) => (
          <li key={s.url} className="pl-1">
            <a
              href={s.url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-ink-800 underline decoration-ink-300 underline-offset-2 transition hover:decoration-brand-500"
            >
              {s.title}
            </a>
            {hostOf(s.url) && <span className="text-ink-400"> · {hostOf(s.url)}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Byline card closing the sheet: who wrote it, when, and when it was last checked. */
export function AuthorCard({
  author,
  publishedAt,
  updatedAt,
}: {
  author: BlogAuthor;
  publishedAt: number;
  updatedAt: number;
}) {
  const updated = updatedAt - publishedAt > 24 * 60 * 60 * 1000;
  return (
    <footer className="mt-16 flex items-start gap-4 border-t border-dashed border-ink-200 pt-8">
      {author.avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={author.avatarUrl}
          alt=""
          className="size-14 shrink-0 rotate-[-3deg] rounded-[3px] bg-white object-cover p-1 shadow-[0_6px_12px_-6px_rgba(20,22,58,0.45)]"
        />
      ) : (
        <span aria-hidden className="grid size-14 shrink-0 rotate-[-3deg] place-items-center rounded-[3px] bg-brand-50 font-hand text-3xl font-bold text-brand-600">
          {author.name.charAt(0)}
        </span>
      )}
      <div>
        <p className="text-sm text-ink-500">Written by</p>
        <p className="font-editorial text-lg font-semibold text-ink-900">{author.name}</p>
        {author.bio && <p className="mt-1 max-w-xl text-[15px] leading-relaxed text-ink-600">{author.bio}</p>}
        <p className="mt-3 text-xs text-ink-500">
          Published <time dateTime={new Date(publishedAt).toISOString()}>{formatPostDate(publishedAt)}</time>
          {updated && (
            <>
              {" · "}Last updated <time dateTime={new Date(updatedAt).toISOString()}>{formatPostDate(updatedAt)}</time>
            </>
          )}
        </p>
      </div>
    </footer>
  );
}
