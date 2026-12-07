import { Children, isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import type { LegalTextFormat } from "../../core/config/legalTexts";
import { toLegalSlug } from "../../core/config/legal";

/**
 * Renders a pasted legal text (Markdown, or HTML from a legal-text generator).
 *
 * Security: both formats are parsed to an AST and mapped to our own
 * components. For HTML, `rehype-raw` turns the markup into real nodes and
 * `rehype-sanitize` (GitHub's schema) then strips scripts, styles, iframes,
 * event handlers and `javascript:` URLs — so even a pasted text can't run code.
 * Nothing goes through `dangerouslySetInnerHTML`. Shared by `/legal/{slug}`
 * and the admin preview.
 *
 * Styling is deliberately quieter than the blog's `Prose`: legal texts are
 * long, dense and scanned rather than read.
 */
/** Plain text of rendered children — what a heading's anchor is derived from. */
function nodeText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return nodeText(node.props.children);
  return Children.toArray(node).map(nodeText).join("");
}

const HEADING_CLASS = {
  h1: "mt-10 font-editorial text-3xl font-semibold tracking-tight text-ink-900",
  h2: "mt-10 font-editorial text-2xl font-semibold tracking-tight text-ink-900",
  h3: "mt-8 font-editorial text-xl font-semibold text-ink-900",
  h4: "mt-6 text-lg font-semibold text-ink-900",
  h5: "mt-5 font-semibold text-ink-900",
  h6: "mt-5 font-semibold text-ink-800",
} as const;

/**
 * Headings get an `id` from their text (`Right of withdrawal` →
 * `right-of-withdrawal`), so any heading is linkable. `aliases` swaps that id
 * for a section document's stable anchor (`withdrawal`), so
 * `/legal/terms#withdrawal` lands on the right chapter in every language.
 */
function headingComponents(aliases: Readonly<Record<string, string>>): Components {
  const make = (Tag: keyof typeof HEADING_CLASS): Components[typeof Tag] =>
    function Heading({ children }) {
      const auto = toLegalSlug(nodeText(children));
      const id = aliases[auto] ?? (auto || undefined);
      return (
        <Tag id={id} className={`${HEADING_CLASS[Tag]} scroll-mt-28`}>
          {children}
        </Tag>
      );
    };
  return { h1: make("h1"), h2: make("h2"), h3: make("h3"), h4: make("h4"), h5: make("h5"), h6: make("h6") };
}

const components: Components = {
  p: ({ children }) => <p className="mt-4 leading-relaxed text-ink-700">{children}</p>,
  a: ({ href, children }) => (
    <a
      href={href}
      className="break-words font-medium text-brand-700 underline decoration-brand-300 underline-offset-2 transition hover:decoration-brand-600"
      {...(href?.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}
    >
      {children}
    </a>
  ),
  ul: ({ children }) => (
    <ul className="mt-4 list-disc space-y-1.5 pl-6 leading-relaxed text-ink-700 marker:text-brand-400">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="mt-4 list-decimal space-y-1.5 pl-6 leading-relaxed text-ink-700 marker:text-ink-400">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="pl-1">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-6 border-l-4 border-ink-200 py-1 pl-5 pr-4 text-ink-700">{children}</blockquote>
  ),
  hr: () => <hr className="my-8 border-ink-100" />,
  strong: ({ children }) => <strong className="font-semibold text-ink-900">{children}</strong>,
  table: ({ children }) => (
    <div className="my-6 overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm text-ink-700">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-b border-ink-200 px-3 py-2 font-semibold text-ink-900">{children}</th>
  ),
  td: ({ children }) => <td className="border-b border-ink-100 px-3 py-2 align-top">{children}</td>,
  img: () => null,
};

/**
 * Markdown treats lines indented by 4+ spaces as code, and generator HTML is
 * usually indented — so pasted HTML is flattened before parsing. HTML ignores
 * that whitespace anyway (legal texts don't use `<pre>`).
 */
function prepareHtml(body: string): string {
  return body
    .replace(/<!--[\s\S]*?-->/g, "")
    // The sanitizer drops these tags but would keep their contents as text.
    .replace(/<(style|script|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .join("\n");
}

export function LegalProse({
  body,
  format,
  aliases = {},
}: {
  body: string;
  format: LegalTextFormat;
  /** Heading anchor → section anchor (see {@link headingComponents}). */
  aliases?: Readonly<Record<string, string>>;
}) {
  const isHtml = format === "html";
  return (
    <div className="text-base [&>*:first-child]:mt-0">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={isHtml ? [rehypeRaw, rehypeSanitize] : [rehypeSanitize]}
        components={{ ...components, ...headingComponents(aliases) }}
      >
        {isHtml ? prepareHtml(body) : body}
      </ReactMarkdown>
    </div>
  );
}
