"use client";

import Link from "next/link";
import type { AnchorHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { useEditMode } from "./editMode";

/**
 * A link that stops being one while an admin edits the page. Text inside an
 * anchor can't be edited in place (the first click navigates away), so in edit
 * mode the same element renders as a plain span with identical styling.
 */
export function EditableLink({
  href,
  className,
  children,
  ...rest
}: { href: string; className?: string; children: ReactNode } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  const editing = useEditMode((s) => s.enabled);
  if (editing) {
    return (
      <span className={className} {...(rest as HTMLAttributes<HTMLSpanElement>)}>
        {children}
      </span>
    );
  }
  return (
    <Link href={href} className={className} {...rest}>
      {children}
    </Link>
  );
}
