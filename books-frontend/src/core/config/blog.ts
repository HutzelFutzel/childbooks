/**
 * Admin-managed **blog / articles** — the content-marketing surface.
 *
 * Unlike every other config here (a single small `appConfig/*` doc), the blog is
 * a **Firestore collection** (`blog/{slug}`) because article bodies + a growing
 * post count would blow past the 1 MB per-document limit. A lightweight,
 * world-readable **projection** (`appConfig/blogIndex`) lists just the published
 * posts' card metadata so the `/blog` index, the sitemap and `generateStatic
 * Params` never have to read every full body — mirroring the `modelCostsPublic`
 * / `plans` public-projection pattern.
 *
 * Bodies are authored as **Markdown** and rendered server-side through a
 * sanitizing pipeline (never `dangerouslySetInnerHTML` on raw input), keeping
 * the same XSS-averse posture as the rest of the marketing content.
 *
 * Reads are public (published only, enforced by Firestore rules); writes go
 * exclusively through the admin-gated backend (`/admin/blog`).
 */
import { z } from "zod";

export interface BlogAuthor {
  name: string;
  avatarUrl?: string;
  bio?: string;
}

export interface BlogImage {
  /** Public URL of the uploaded cover image. */
  imageUrl: string;
  /** Storage path, so the backend can replace/delete the old file. */
  storagePath?: string;
  /** Alt text — required for accessibility + image SEO. */
  alt: string;
}

/** Per-post SEO overrides. Empty strings fall back to the post's own fields. */
export interface BlogPostSeo {
  title: string;
  description: string;
  /** Canonical path override (defaults to `/blog/{slug}`). */
  canonicalPath: string;
  /** Exclude this single post from indexing. */
  noindex: boolean;
}

export interface BlogPost {
  version: 1;
  /** URL id, e.g. "how-to-write-a-bedtime-story". Stable, unique. */
  slug: string;
  title: string;
  /** 120–160 chars ideal; doubles as the default meta description. */
  excerpt: string;
  /** Markdown body. */
  body: string;
  coverImage: BlogImage | null;
  /**
   * Optional AI-image generation prompt for the cover — authoring aid only,
   * never rendered on the public site. Lets a seed article ship a ready-to-use
   * prompt the admin can paste into an image model, then upload the result.
   */
  coverImagePrompt: string;
  tags: string[];
  author: BlogAuthor;
  status: "draft" | "published";
  /** Epoch ms set on first publish; drives ordering + `datePublished`. */
  publishedAt: number | null;
  /** Epoch ms of the last edit; drives `dateModified` + sitemap lastmod. */
  updatedAt: number;
  seo: BlogPostSeo;
  /** Derived on save from the body word count. */
  readingMinutes: number;
  /**
   * "In short": a self-contained 40–60 word answer to the article's main
   * question, shown right under the title. Answer engines quote this.
   */
  summary: string;
  /** Three to five one-sentence takeaways, shown as a list near the top. */
  takeaways: string[];
  /** Visible FAQ at the end of the article (also emitted as FAQPage data). */
  faq: BlogFaqItem[];
  /** Outbound citations backing the article's claims. */
  sources: BlogSource[];
}

/** One question + answer pair, shown as a visible FAQ and emitted as FAQPage data. */
export interface BlogFaqItem {
  question: string;
  answer: string;
}

/** An outbound citation listed under "Sources". */
export interface BlogSource {
  title: string;
  url: string;
}

/** Lightweight card metadata for the index projection. */
export interface BlogPostSummary {
  slug: string;
  title: string;
  excerpt: string;
  coverImage: BlogImage | null;
  tags: string[];
  author: BlogAuthor;
  publishedAt: number;
  updatedAt: number;
  readingMinutes: number;
  /** The post's first FAQ entry, for the index's "Ask the Studio" notes. */
  question?: BlogFaqItem;
}

/** World-readable projection of published posts, newest first. */
export interface BlogIndex {
  version: 1;
  posts: BlogPostSummary[];
  updatedAt: number;
}

// ---- Helpers ---------------------------------------------------------------

/** Turn an arbitrary title into a URL-safe slug. */
export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // strip accents
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** Estimate reading time in minutes from a Markdown body (~200 wpm). */
export function computeReadingMinutes(body: string): number {
  const words = body.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

function str(v: unknown, fallback: string, max = 4000): string {
  return typeof v === "string" ? v.slice(0, max) : fallback;
}

function strArray(v: unknown, max = 20): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    .map((x) => x.trim().slice(0, 60))
    .slice(0, max);
}

function normalizeFaq(v: unknown): BlogFaqItem[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => {
      const item = (x ?? {}) as Partial<BlogFaqItem>;
      return { question: str(item.question, "", 300).trim(), answer: str(item.answer, "", 1500).trim() };
    })
    .filter((x) => x.question && x.answer)
    .slice(0, 12);
}

function normalizeSources(v: unknown): BlogSource[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => {
      const item = (x ?? {}) as Partial<BlogSource>;
      return { title: str(item.title, "", 300).trim(), url: str(item.url, "", 2000).trim() };
    })
    .filter((x) => x.title && /^https?:\/\//i.test(x.url))
    .slice(0, 20);
}

function normalizeAuthor(v: unknown): BlogAuthor {
  const a = (v ?? {}) as Partial<BlogAuthor>;
  const out: BlogAuthor = { name: str(a.name, "", 120).trim() || "Childbook Studio" };
  const avatarUrl = str(a.avatarUrl, "", 2000).trim();
  const bio = str(a.bio, "", 500).trim();
  if (avatarUrl) out.avatarUrl = avatarUrl;
  if (bio) out.bio = bio;
  return out;
}

function normalizeImage(v: unknown): BlogImage | null {
  if (!v || typeof v !== "object") return null;
  const img = v as Partial<BlogImage>;
  const imageUrl = str(img.imageUrl, "", 2000).trim();
  if (!imageUrl) return null;
  const out: BlogImage = { imageUrl, alt: str(img.alt, "", 300).trim() };
  const storagePath = str(img.storagePath, "", 500).trim();
  if (storagePath) out.storagePath = storagePath;
  return out;
}

function normalizeSeo(v: unknown): BlogPostSeo {
  const s = (v ?? {}) as Partial<BlogPostSeo>;
  const canonicalPath = str(s.canonicalPath, "", 300).trim();
  return {
    title: str(s.title, "", 200).trim(),
    description: str(s.description, "", 400).trim(),
    canonicalPath: canonicalPath && !canonicalPath.startsWith("/") ? `/${canonicalPath}` : canonicalPath,
    noindex: s.noindex === true,
  };
}

export function createDefaultBlogPost(): BlogPost {
  const now = Date.now();
  return {
    version: 1,
    slug: "",
    title: "",
    excerpt: "",
    body: "",
    coverImage: null,
    coverImagePrompt: "",
    tags: [],
    author: { name: "Childbook Studio" },
    status: "draft",
    publishedAt: null,
    updatedAt: now,
    seo: { title: "", description: "", canonicalPath: "", noindex: false },
    readingMinutes: 1,
    summary: "",
    takeaways: [],
    faq: [],
    sources: [],
  };
}

export function normalizeBlogPost(input: unknown): BlogPost {
  const d = createDefaultBlogPost();
  const s = (input ?? {}) as Partial<BlogPost>;
  const body = str(s.body, "", 100_000);
  const rawSlug = str(s.slug, "", 80).trim();
  const title = str(s.title, "", 200).trim();
  const status = s.status === "published" ? "published" : "draft";
  return {
    version: 1,
    slug: rawSlug ? slugify(rawSlug) : slugify(title),
    title,
    excerpt: str(s.excerpt, "", 400).trim(),
    body,
    coverImage: normalizeImage(s.coverImage),
    coverImagePrompt: str(s.coverImagePrompt, "", 1200).trim(),
    tags: strArray(s.tags),
    author: normalizeAuthor(s.author),
    status,
    publishedAt:
      typeof s.publishedAt === "number" && Number.isFinite(s.publishedAt)
        ? s.publishedAt
        : status === "published"
          ? Date.now()
          : null,
    updatedAt: typeof s.updatedAt === "number" ? s.updatedAt : d.updatedAt,
    seo: normalizeSeo(s.seo),
    readingMinutes:
      typeof s.readingMinutes === "number" && s.readingMinutes > 0
        ? Math.round(s.readingMinutes)
        : computeReadingMinutes(body),
    summary: str(s.summary, "", 600).trim(),
    takeaways: Array.isArray(s.takeaways)
      ? s.takeaways
          .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
          .map((x) => x.trim().slice(0, 300))
          .slice(0, 8)
      : [],
    faq: normalizeFaq(s.faq),
    sources: normalizeSources(s.sources),
  };
}

/** Project a full post down to its index-card metadata. */
export function toBlogSummary(post: BlogPost): BlogPostSummary {
  return {
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    coverImage: post.coverImage,
    tags: post.tags,
    author: post.author,
    publishedAt: post.publishedAt ?? post.updatedAt,
    updatedAt: post.updatedAt,
    readingMinutes: post.readingMinutes,
    ...(post.faq[0] ? { question: post.faq[0] } : {}),
  };
}

export function normalizeBlogSummary(input: unknown): BlogPostSummary {
  const s = (input ?? {}) as Partial<BlogPostSummary>;
  // The projection stores `question` (not the full `faq`), so carry it over.
  const post = normalizeBlogPost({ ...s, faq: s.question ? [s.question] : [] });
  return toBlogSummary(post);
}

export function createDefaultBlogIndex(): BlogIndex {
  return { version: 1, posts: [], updatedAt: Date.now() };
}

export function normalizeBlogIndex(input: unknown): BlogIndex {
  const s = (input ?? {}) as Partial<BlogIndex>;
  const posts = Array.isArray(s.posts) ? s.posts.map(normalizeBlogSummary) : [];
  posts.sort((a, b) => b.publishedAt - a.publishedAt);
  return {
    version: 1,
    posts: posts.slice(0, 500),
    updatedAt: typeof s.updatedAt === "number" ? s.updatedAt : Date.now(),
  };
}

// ---- Validation (backend, before persisting) -------------------------------

export const blogPostSchema = z.object({
  version: z.literal(1).optional(),
  slug: z.string().max(120).optional(),
  title: z.string().max(200),
  excerpt: z.string().max(400).optional(),
  body: z.string().max(100_000).optional(),
  coverImage: z
    .object({
      imageUrl: z.string().max(2000),
      storagePath: z.string().max(500).optional(),
      alt: z.string().max(300).optional(),
    })
    .nullable()
    .optional(),
  coverImagePrompt: z.string().max(1200).optional(),
  tags: z.array(z.string().max(60)).optional(),
  author: z
    .object({
      name: z.string().max(120),
      avatarUrl: z.string().max(2000).optional(),
      bio: z.string().max(500).optional(),
    })
    .partial()
    .optional(),
  status: z.enum(["draft", "published"]).optional(),
  publishedAt: z.number().nullable().optional(),
  updatedAt: z.number().optional(),
  seo: z
    .object({
      title: z.string().max(200),
      description: z.string().max(400),
      canonicalPath: z.string().max(300),
      noindex: z.boolean(),
    })
    .partial()
    .optional(),
  readingMinutes: z.number().optional(),
  summary: z.string().max(600).optional(),
  takeaways: z.array(z.string().max(300)).max(8).optional(),
  faq: z
    .array(z.object({ question: z.string().max(300), answer: z.string().max(1500) }))
    .max(12)
    .optional(),
  sources: z
    .array(z.object({ title: z.string().max(300), url: z.string().max(2000) }))
    .max(20)
    .optional(),
});

// ---- Topics (tag hub pages) ------------------------------------------------

export interface BlogTopic {
  /** Tag as authored, e.g. "Bedtime". */
  name: string;
  /** URL id, e.g. "bedtime" → `/blog/topic/bedtime`. */
  slug: string;
  /** Number of published posts carrying the tag. */
  count: number;
}

/** URL id for a tag. */
export function topicSlug(tag: string): string {
  return slugify(tag);
}

/**
 * Every tag used by the given posts, most-used first (ties alphabetical).
 * Tags that differ only in case/punctuation share one slug and merge.
 */
export function collectTopics(posts: BlogPostSummary[]): BlogTopic[] {
  const bySlug = new Map<string, BlogTopic>();
  for (const post of posts) {
    const seen = new Set<string>();
    for (const tag of post.tags) {
      const slug = topicSlug(tag);
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      const topic = bySlug.get(slug);
      if (topic) topic.count += 1;
      else bySlug.set(slug, { name: tag, slug, count: 1 });
    }
  }
  return [...bySlug.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Does the post carry the topic? */
export function postHasTopic(post: Pick<BlogPostSummary, "tags">, slug: string): boolean {
  return post.tags.some((t) => topicSlug(t) === slug);
}
