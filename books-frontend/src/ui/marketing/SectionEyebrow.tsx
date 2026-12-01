import type { ElementType, ReactNode } from "react";
import { cn } from "../lib/cn";

/**
 * The editorial section opener used down the whole landing page: a small
 * uppercase terracotta label followed by a hairline rule that runs to the
 * right edge of the container ("HOW IT WORKS ———————").
 *
 * Pass an `EditableText` as `children` so the label stays admin-editable.
 * `as` lets a section promote the label to its `h2` when it has no larger
 * heading of its own (How it works); otherwise keep the default `p` so the
 * real headline owns the heading outline.
 */
export function SectionEyebrow({
  children,
  as: Tag = "p",
  id,
  className,
}: {
  children: ReactNode;
  as?: ElementType;
  id?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-4", className)}>
      <Tag
        id={id}
        className="shrink-0 text-xs font-semibold uppercase tracking-[0.2em] text-brand-600 sm:text-[13px]"
      >
        {children}
      </Tag>
      <span aria-hidden data-eyebrow-rule className="editorial-rule h-px flex-1 origin-left" />
    </div>
  );
}
