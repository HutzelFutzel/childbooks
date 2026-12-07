"use client";

import { useRef, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { InkUnderline, useInkUnderline } from "../components/InkUnderline";
import { cn } from "../lib/cn";

/**
 * Shared building blocks for the account chapters, so every section reads as
 * part of the same book: editorial headings, paper cards with a coloured spine,
 * handwritten empty states and the ink-underlined tabs.
 */

/** A titled part of a chapter. */
export function SheetSection({
  title,
  aside,
  children,
  className,
  id,
}: {
  title: string;
  /** Right of the title: a hint, a count or a small control. */
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={cn("scroll-mt-24", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-editorial text-[1.4rem] font-semibold tracking-[-0.01em] text-ink-900">{title}</h2>
        {aside && <div className="text-sm text-ink-500">{aside}</div>}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

const SPINE = {
  brand: "border-l-brand-300",
  magic: "border-l-magic-300",
  accent: "border-l-accent-300",
  emerald: "border-l-success-300",
  sky: "border-l-info-300",
  amber: "border-l-accent-300",
  rose: "border-l-danger-300",
  ink: "border-l-ink-200",
} as const;

export type SpineTone = keyof typeof SPINE;

/** A card bound like a book: square at the spine, rounded at the fore-edge. */
export function PaperCard({
  spine,
  className,
  children,
  as: Tag = "div",
}: {
  spine?: SpineTone;
  className?: string;
  children: ReactNode;
  as?: "div" | "li" | "article";
}) {
  return (
    <Tag
      className={cn(
        "rounded-[6px_20px_20px_6px] border border-ink-200/80 bg-white",
        spine && ["border-l-[6px]", SPINE[spine]],
        className,
      )}
    >
      {children}
    </Tag>
  );
}

/** "Nothing here yet", said kindly: a drawn frame, a title and a handwritten line. */
export function EmptyPage({
  icon,
  title,
  note,
  children,
}: {
  icon: ReactNode;
  title: string;
  note: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-[6px_24px_24px_6px] border border-dashed border-paper-500 bg-paper-100 px-6 py-12 text-center">
      <span className="flex size-14 -rotate-3 items-center justify-center rounded-2xl bg-white text-brand-500 shadow-soft ring-1 ring-paper-400">
        {icon}
      </span>
      <p className="mt-5 font-editorial text-xl font-semibold text-ink-900">{title}</p>
      <p className="mt-1 max-w-sm font-hand text-xl leading-snug text-ink-500">{note}</p>
      {children && <div className="mt-5">{children}</div>}
    </div>
  );
}

export function LoadingLine({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center justify-center gap-2 py-14 text-sm text-ink-500" role="status">
      <Loader2 className="size-4 animate-spin text-brand-500" />
      {children}
    </div>
  );
}

const CHIP = {
  neutral: "bg-ink-100 text-ink-600",
  brand: "bg-brand-50 text-brand-700",
  magic: "bg-magic-50 text-magic-700",
  emerald: "bg-success-50 text-success-700",
  sky: "bg-info-50 text-info-700",
  amber: "bg-accent-50 text-accent-800",
  rose: "bg-danger-50 text-danger-700",
} as const;

export type ChipTone = keyof typeof CHIP;

export function Chip({ tone = "neutral", children, className }: { tone?: ChipTone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold", CHIP[tone], className)}>
      {children}
    </span>
  );
}

/**
 * Text tabs marked by the brand's coral ink underline, which glides to the
 * chosen tab (and follows the pointer) like the contents menu.
 */
export function InkTabs<T extends string>({
  items,
  value,
  onChange,
  label,
  className,
}: {
  items: { id: T; label: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const { markRef, pathRef } = useInkUnderline(rowRef, `[data-ink-tab="${value}"]`);

  return (
    <div
      ref={rowRef}
      role="tablist"
      aria-label={label}
      className={cn("relative flex flex-wrap gap-x-6 gap-y-1 border-b border-ink-100", className)}
    >
      {items.map((item) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(item.id)}
            className="rounded-md pt-1 pb-3 outline-none focus-visible:ring-2 focus-visible:ring-brand-400/40"
          >
            <span
              data-ink-tab={item.id}
              className={cn(
                "text-[15px] transition-colors",
                selected ? "font-semibold text-ink-900" : "font-medium text-ink-500 hover:text-ink-800",
              )}
            >
              {item.label}
            </span>
          </button>
        );
      })}
      <InkUnderline markRef={markRef} pathRef={pathRef} className="bottom-1.5" />
    </div>
  );
}

/** A small, quiet action pill (receipts, print files, tracking). */
export function PillLink({
  href,
  icon,
  children,
}: {
  href: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-paper-200 px-3.5 text-xs font-semibold text-ink-700 ring-1 ring-paper-400 transition ring-inset hover:bg-paper-400 hover:text-ink-900"
    >
      {icon}
      {children}
    </a>
  );
}

export function formatDay(ms: number | null | undefined): string {
  if (!ms) return "Just now";
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleDateString();
  }
}

export function formatMoment(ms: number | null | undefined): string {
  if (!ms) return "Just now";
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}
