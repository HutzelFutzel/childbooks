import { Children, isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import { createHeadingIds } from "./headings";

/**
 * Renders an article's Markdown body into brand-styled elements.
 *
 * Security: the body is parsed to an AST and mapped to our own components —
 * `rehype-sanitize` strips any raw/dangerous HTML, and we never use
 * `dangerouslySetInnerHTML` on the input. Safe to render admin-authored content.
 * Shared by the public article page and the admin live preview.
 *
 * `##` / `###` headings get stable ids (see {@link createHeadingIds}) so the
 * table of contents, deep links and answer engines can point into a section.
 */

/** Plain text of rendered heading children (emphasis, code, links flattened). */
function textOf(node: ReactNode): string {
  let out = "";
  Children.forEach(node, (child) => {
    if (typeof child === "string" || typeof child === "number") out += String(child);
    else if (isValidElement<{ children?: ReactNode }>(child)) out += textOf(child.props.children);
  });
  return out;
}

const components: Components = {
  h1: ({ children }) => (
    <h1 className="mt-10 font-editorial text-3xl font-semibold tracking-tight text-ink-900 sm:text-4xl">
      {children}
    </h1>
  ),
  h4: ({ children }) => (
    <h4 className="mt-6 font-editorial text-lg font-semibold text-ink-800">{children}</h4>
  ),
  p: ({ children }) => <p className="mt-5 text-lg leading-relaxed text-ink-700">{children}</p>,
  a: ({ href, children }) => (
    <a
      href={href}
      className="font-medium text-brand-700 underline decoration-brand-300 underline-offset-2 transition hover:decoration-brand-600"
      {...(href?.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}
    >
      {children}
    </a>
  ),
  ul: ({ children }) => (
    <ul className="mt-5 list-disc space-y-2 pl-6 text-lg leading-relaxed text-ink-700 marker:text-brand-400">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="mt-5 list-decimal space-y-2 pl-6 text-lg leading-relaxed text-ink-700 marker:text-ink-400">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="pl-1.5">{children}</li>,
  // A pull quote: large italic serif with a hand-drawn coral quote mark.
  blockquote: ({ children }) => (
    <blockquote className="relative my-10 py-2 pl-12 pr-2 font-editorial text-2xl leading-snug text-ink-800 italic sm:pl-14 sm:text-[1.7rem] [&_p]:mt-0 [&_p]:font-editorial [&_p]:text-inherit [&_p]:leading-snug">
      <span
        aria-hidden
        className="absolute left-0 top-0 font-editorial text-7xl leading-none text-brand-400 not-italic select-none"
      >
        &ldquo;
      </span>
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-10 border-ink-100" />,
  strong: ({ children }) => <strong className="font-semibold text-ink-900">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  code: ({ className, children }) => {
    const isBlock = (className ?? "").includes("language-");
    if (isBlock) {
      return <code className={className}>{children}</code>;
    }
    return (
      <code className="rounded-md bg-ink-100 px-1.5 py-0.5 font-mono text-[0.85em] text-ink-800">
        {children}
      </code>
    );
  },
  pre: ({ children }) => (
    <pre className="my-6 overflow-x-auto rounded-2xl bg-ink-900 p-5 text-sm leading-relaxed text-ink-50">
      {children}
    </pre>
  ),
  img: ({ src, alt }) =>
    typeof src === "string" ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt={alt ?? ""} loading="lazy" className="my-8 w-full rounded-2xl shadow-soft" />
    ) : null,
  table: ({ children }) => (
    <div className="my-7 overflow-x-auto">
      <table className="w-full border-collapse text-left text-base text-ink-700">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-b border-ink-200 px-3 py-2 font-semibold text-ink-900">{children}</th>
  ),
  td: ({ children }) => <td className="border-b border-ink-100 px-3 py-2 align-top">{children}</td>,
};

export function Prose({ markdown }: { markdown: string }) {
  // Fresh per render: ids are numbered in document order, like extractHeadings.
  const nextId = createHeadingIds();
  const withIds: Components = {
    ...components,
    h2: ({ children }) => (
      <h2
        id={nextId(textOf(children))}
        className="mt-14 scroll-mt-28 font-editorial text-[1.75rem] font-semibold leading-tight tracking-tight text-ink-900 sm:text-[2rem]"
      >
        {children}
      </h2>
    ),
    h3: ({ children }) => (
      <h3
        id={nextId(textOf(children))}
        className="mt-9 scroll-mt-28 font-editorial text-xl font-semibold text-ink-900 sm:text-[1.4rem]"
      >
        {children}
      </h3>
    ),
  };
  return (
    <div className="[&>*:first-child]:mt-0">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={withIds}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
}
