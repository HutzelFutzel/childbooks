import { getSeoConfig } from "../../../server/seo";
import { getPostBySlug } from "../../../server/blog";
import { formatPostDate } from "../../../ui/blog/date";

/**
 * `/blog/{slug}.md` (rewritten here in next.config): one article as clean
 * Markdown for AI assistants and agents, the way llms.txt recommends: title,
 * byline, the "In short" answer, takeaways, the body, FAQ and sources, with no
 * page chrome. The HTML article stays canonical: the response says so in a
 * `Link` header and keeps itself out of search indexes.
 *
 * 404 while the site is noindex (staging) or the post is excluded from search.
 */
export const revalidate = 60;

function line(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [seo, post] = await Promise.all([getSeoConfig(), getPostBySlug(slug)]);
  if (!seo.robots.index || !post || post.seo.noindex) {
    return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }

  const canonical = `${seo.siteUrl}${post.seo.canonicalPath || `/blog/${post.slug}`}`;
  const publishedAt = post.publishedAt ?? post.updatedAt;
  const out: string[] = [`# ${line(post.title)}`, ""];
  if (post.excerpt) out.push(`> ${line(post.excerpt)}`, "");
  out.push(
    `By ${line(post.author.name)} · Published ${formatPostDate(publishedAt)} · Updated ${formatPostDate(post.updatedAt)} · ${post.readingMinutes} min read`,
    `Source: ${canonical}`,
    "",
  );
  if (post.summary) out.push("## In short", "", line(post.summary), "");
  if (post.takeaways.length) out.push("## Key takeaways", "", ...post.takeaways.map((t) => `- ${line(t)}`), "");
  out.push(post.body.trim(), "");
  if (post.faq.length) {
    out.push("## Frequently asked questions", "");
    for (const f of post.faq) out.push(`### ${line(f.question)}`, "", line(f.answer), "");
  }
  if (post.sources.length) {
    out.push("## Sources", "", ...post.sources.map((s) => `- [${line(s.title)}](${s.url})`), "");
  }

  return new Response(out.join("\n"), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      Link: `<${canonical}>; rel="canonical"`,
      "X-Robots-Tag": "noindex",
    },
  });
}
