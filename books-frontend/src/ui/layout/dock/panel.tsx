"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight, ExternalLink } from "lucide-react";
import { cn } from "../../lib/cn";

/**
 * The one skin every panel opened from the app bar wears — the help, Sparks
 * and account menus, and (larger) the dialogs they lead to. Same warm paper
 * as the bars, an ink hairline, one radius, one shadow. No coral band: coral
 * means "action / you are here" and is kept for that.
 */
export const panelSurface =
  "rounded-2xl border border-ink-900/12 bg-canvas shadow-[0_18px_40px_-12px_rgba(20,22,58,0.28),0_2px_6px_rgba(20,22,58,0.06)]";

export type PanelTone = "ink" | "magic" | "brand";

const tileTone: Record<PanelTone, string> = {
  ink: "bg-ink-900/[0.06] text-ink-700 ring-ink-900/[0.06]",
  magic: "bg-magic-100 text-magic-700 ring-magic-300/60",
  brand: "bg-brand-50 text-brand-600 ring-brand-100",
};

/** The square icon tile that opens every panel head. */
export function PanelTile({ tone = "ink", className, children }: { tone?: PanelTone; className?: string; children: ReactNode }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-[10px] ring-1 ring-inset [&_svg]:size-4.5",
        tileTone[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Panel head: icon tile, title in Fredoka, one quiet line under it. */
export function PanelHead({
  icon,
  tone,
  title,
  subtitle,
  aside,
  titleId,
  className,
}: {
  icon?: ReactNode;
  tone?: PanelTone;
  title: ReactNode;
  subtitle?: ReactNode;
  aside?: ReactNode;
  titleId?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-3 px-4 pb-3 pt-4", className)}>
      {icon && <PanelTile tone={tone}>{icon}</PanelTile>}
      <div className="min-w-0 flex-1">
        <p id={titleId} className="truncate font-display text-[16px] font-semibold leading-snug tracking-[-0.01em] text-ink-900">
          {title}
        </p>
        {subtitle && <p className="truncate text-[12.5px] leading-snug text-ink-500">{subtitle}</p>}
      </div>
      {aside}
    </div>
  );
}

export function PanelDivider() {
  return <div aria-hidden className="mx-4 h-px bg-ink-900/[0.08]" />;
}

export function PanelSection({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("p-1.5", className)}>{children}</div>;
}

/**
 * One row. Links and buttons share the look; a trailing count or dot marks
 * what needs attention (on the row it concerns, never on the trigger).
 */
export function PanelRow({
  icon,
  label,
  hint,
  href,
  external = false,
  onClick,
  count,
  attention = false,
  tone = "ink",
}: {
  icon: ReactNode;
  label: ReactNode;
  hint?: ReactNode;
  href?: string;
  external?: boolean;
  onClick?: (event?: React.MouseEvent) => void;
  count?: number;
  attention?: boolean;
  tone?: "ink" | "danger" | "strong";
}) {
  const className = cn(
    "group/row flex min-h-10 w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left font-display text-[14px] font-medium tracking-[-0.005em] transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-900",
    tone === "danger"
      ? "text-ink-600 hover:bg-danger-50 hover:text-danger-700"
      : tone === "strong"
        ? "text-ink-900 hover:bg-ink-900/[0.05]"
        : "text-ink-700 hover:bg-ink-900/[0.05] hover:text-ink-900",
  );
  const content = (
    <>
      <span
        aria-hidden
        className={cn(
          "flex size-4 shrink-0 items-center justify-center [&_svg]:size-4",
          tone === "danger" ? "text-ink-400 group-hover/row:text-danger-600" : "text-ink-400 group-hover/row:text-ink-700",
        )}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {hint && <span className="block truncate font-sans text-[12px] font-normal text-ink-500">{hint}</span>}
      </span>
      {count != null && count > 0 ? (
        <span className="rounded-full bg-brand-600 px-1.5 py-px font-sans text-[11px] font-semibold tabular-nums text-white">
          {count}
        </span>
      ) : attention ? (
        <span className="size-2 shrink-0 rounded-full bg-brand-600" aria-label="Needs attention" />
      ) : external ? (
        <ExternalLink aria-hidden className="size-3.5 shrink-0 text-ink-300" />
      ) : href ? (
        <ChevronRight
          aria-hidden
          className="size-3.5 shrink-0 -translate-x-1 text-ink-300 opacity-0 transition-all group-hover/row:translate-x-0 group-hover/row:opacity-100"
        />
      ) : null}
    </>
  );
  if (href) {
    return external ? (
      <a href={href} target="_blank" rel="noreferrer" onClick={onClick} className={className}>
        {content}
      </a>
    ) : (
      <Link href={href} onClick={onClick} className={className}>
        {content}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} className={className}>
      {content}
    </button>
  );
}

/** Quiet foot strip: small links on the left, an optional action on the right. */
export function PanelFoot({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 rounded-b-2xl border-t border-ink-900/[0.07] bg-ink-900/[0.025] px-4 py-2.5 text-[12px] text-ink-500",
        className,
      )}
    >
      {children}
    </div>
  );
}
