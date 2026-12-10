"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown, ChevronUp, Copy, Link2, MoreHorizontal, X } from "lucide-react";
import { cn } from "../lib/cn";
import { springSoft } from "../lib/motion";
import { useDialogFocus } from "../lib/dialogFocus";
import { Skeleton } from "../components/Skeleton";
import { Popover } from "../components/Popover";
import { buttonClass } from "../components/buttonStyles";

/**
 * The admin's one right-side panel for "open a thing and act on it" — an order,
 * a purchase, an invoice, a link, a QR code.
 *
 *   ┌──────────────────────────────────────────┐
 *   │ PRINT ORDER          ↑ ↓  🔗  ✕          │  sticky header: what it is, where you are
 *   │ Jane Doe                                  │  the object's own name
 *   │ jane@example.com                          │
 *   │ [Shipped] [Test order]                    │  status
 *   ├──────────────────────────────────────────┤
 *   │ sections (heading + content), padded      │  scrolls
 *   ├──────────────────────────────────────────┤
 *   │                     [Secondary] [Primary] │  sticky footer: the actions
 *   └──────────────────────────────────────────┘
 *
 * Escape, the ✕ and the backdrop close it; focus is trapped and restored; with
 * `nav`, ↑/↓ (or K/J) step through the list it was opened from.
 */

const WIDTH = {
  md: "sm:max-w-lg",
  lg: "sm:max-w-xl",
  xl: "sm:max-w-2xl",
  "2xl": "sm:max-w-4xl",
  "3xl": "sm:max-w-5xl",
} as const;

export type DetailSheetSize = keyof typeof WIDTH;

export interface DetailSheetNav {
  onPrev?: (() => void) | null;
  onNext?: (() => void) | null;
  /** e.g. "3 of 24". */
  position?: string;
}

export interface DetailSheetProps {
  open: boolean;
  onClose: () => void;
  /** What kind of thing this is: "Print order", "Purchase", "Invoice". */
  eyebrow?: ReactNode;
  /** The thing's own name: the customer, the invoice number, the link's label. */
  title?: ReactNode;
  /** One line under the title: an email, an amount and a date. */
  subtitle?: ReactNode;
  /** Status badges, shown under the title. */
  badges?: ReactNode;
  /** Extra icon buttons beside the close button. */
  headerActions?: ReactNode;
  /** Shareable address of this panel; adds a "Copy link" button. */
  shareUrl?: string;
  /** Step to the previous/next item of the list behind the panel. */
  nav?: DetailSheetNav;
  /** Sticky action bar at the bottom. */
  footer?: ReactNode;
  /** Show a skeleton in place of the body (the header still shows what's known). */
  loading?: boolean;
  size?: DetailSheetSize;
  /** `false` when the body lays itself out edge to edge (an editor, a PDF). */
  padded?: boolean;
  children?: ReactNode;
}

export function DetailSheet({
  open,
  onClose,
  eyebrow,
  title,
  subtitle,
  badges,
  headerActions,
  shareUrl,
  nav,
  footer,
  loading = false,
  size = "lg",
  padded = true,
  children,
}: DetailSheetProps) {
  const titleId = useId();
  const panelRef = useDialogFocus<HTMLElement>(open);

  // Land on the panel itself rather than its first button (the "previous" arrow
  // with a focus ring is noise); Tab still walks into it from the top.
  useEffect(() => {
    if (open) panelRef.current?.focus({ preventScroll: true });
  }, [open, panelRef]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      // Another dialog (a confirm, a menu) on top owns the keyboard.
      if (t && panelRef.current && !panelRef.current.contains(t) && t !== document.body) return;
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (!nav || e.metaKey || e.ctrlKey || e.altKey) return;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if ((e.key === "ArrowUp" || e.key === "k") && nav.onPrev) {
        e.preventDefault();
        nav.onPrev();
      } else if ((e.key === "ArrowDown" || e.key === "j") && nav.onNext) {
        e.preventDefault();
        nav.onNext();
      }
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose, nav, panelRef]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50">
          <motion.div
            className="absolute inset-0 bg-ink-900/25"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.aside
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            className={cn(
              "absolute inset-y-0 right-0 flex w-full flex-col bg-white shadow-lifted outline-none sm:border-l sm:border-ink-100",
              WIDTH[size],
            )}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={springSoft}
          >
            <header className="shrink-0 border-b border-ink-100 bg-white px-5 pb-4 pt-3 sm:px-6">
              <div className="flex h-9 items-center gap-1">
                <p className="min-w-0 flex-1 truncate text-xs font-medium text-ink-500">{eyebrow}</p>
                {nav && (nav.onPrev || nav.onNext) && (
                  <div className="mr-1 flex items-center gap-0.5">
                    {nav.position && <span className="mr-1.5 hidden text-xs tabular-nums text-ink-400 sm:inline">{nav.position}</span>}
                    <SheetIconButton label="Previous (↑)" disabled={!nav.onPrev} onClick={() => nav.onPrev?.()}>
                      <ChevronUp className="size-4" />
                    </SheetIconButton>
                    <SheetIconButton label="Next (↓)" disabled={!nav.onNext} onClick={() => nav.onNext?.()}>
                      <ChevronDown className="size-4" />
                    </SheetIconButton>
                  </div>
                )}
                {headerActions}
                {shareUrl && <CopyLinkButton url={shareUrl} />}
                <SheetIconButton label="Close (Esc)" onClick={onClose}>
                  <X className="size-5" />
                </SheetIconButton>
              </div>
              <h2 id={titleId} className="mt-1 break-words text-lg font-semibold leading-snug text-ink-900">
                {title ?? (loading ? <Skeleton className="h-6 w-48" rounded="lg" /> : null)}
              </h2>
              {subtitle && <div className="mt-0.5 break-words text-sm text-ink-500">{subtitle}</div>}
              {badges && <div className="mt-3 flex flex-wrap items-center gap-1.5">{badges}</div>}
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {loading ? <SheetSkeleton /> : padded ? <div className="space-y-8 px-5 py-6 sm:px-6">{children}</div> : children}
            </div>

            {footer && !loading && (
              <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-ink-100 bg-white px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
                {footer}
              </footer>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** A square icon button for the sheet's header. */
export function SheetIconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex size-8 shrink-0 items-center justify-center rounded-full text-ink-500 transition hover:bg-ink-900/[0.06] hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-ink-900 disabled:pointer-events-none disabled:opacity-30 pointer-coarse:size-11"
    >
      {children}
    </button>
  );
}

function CopyLinkButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <SheetIconButton
      label={copied ? "Link copied" : "Copy link"}
      onClick={() => {
        const abs = new URL(url, window.location.origin).toString();
        void navigator.clipboard?.writeText(abs);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check className="size-4 text-success-600" /> : <Link2 className="size-4" />}
    </SheetIconButton>
  );
}

function SheetSkeleton() {
  return (
    <div className="space-y-8 px-5 py-6 sm:px-6" role="status" aria-label="Loading">
      <div className="grid grid-cols-3 gap-3">
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
      </div>
      {[0, 1].map((s) => (
        <div key={s} className="space-y-3">
          <Skeleton className="h-4 w-28" rounded="lg" />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex gap-6">
              <Skeleton className="h-4 w-28" rounded="lg" />
              <Skeleton className="h-4 flex-1" rounded="lg" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// ---- Building blocks for the body ---------------------------------------------------------

/** A titled part of the sheet. */
export function SheetSection({
  title,
  description,
  action,
  children,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  /** A small control on the heading's right (a link, a ghost button). */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={className}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-ink-900">{title}</h3>
          {description && <p className="mt-0.5 text-sm text-ink-500">{description}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  );
}

export interface Property {
  label: string;
  value: ReactNode;
  /** Hide the row when there's nothing to say (keeps lists short). */
  hidden?: boolean;
}

/** Label → value rows, the way Stripe and Linear show an object's fields. */
export function PropertyList({
  items,
  className,
  compact = false,
}: {
  items: Property[];
  className?: string;
  /** Narrow label column, for a side column. */
  compact?: boolean;
}) {
  const rows = items.filter((i) => !i.hidden);
  if (rows.length === 0) return null;
  return (
    <dl className={cn("divide-y divide-ink-100 border-y border-ink-100 text-sm", className)}>
      {rows.map((row) => (
        <div
          key={row.label}
          className={cn("grid gap-0.5 py-2.5 sm:gap-4", compact ? "sm:grid-cols-[6.5rem_minmax(0,1fr)]" : "sm:grid-cols-[10rem_minmax(0,1fr)]")}
        >
          <dt className="text-ink-500">{row.label}</dt>
          <dd className="min-w-0 break-words text-ink-900">{row.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Two to four headline figures in a row: amount, net, copies… */
export function KeyFigures({ items }: { items: { label: string; value: ReactNode; hint?: ReactNode }[] }) {
  return (
    <dl
      className={cn(
        "grid divide-x divide-ink-100 rounded-2xl border border-ink-100",
        items.length >= 4 ? "grid-cols-2 sm:grid-cols-4" : items.length === 3 ? "grid-cols-3" : "grid-cols-2",
      )}
    >
      {items.map((f) => (
        <div key={f.label} className="min-w-0 px-4 py-3">
          <dt className="truncate text-xs text-ink-500">{f.label}</dt>
          <dd className="mt-0.5 break-words text-sm font-semibold tabular-nums text-ink-900 sm:text-base">{f.value}</dd>
          {f.hint && <dd className="truncate text-xs text-ink-500">{f.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}

const CALLOUT_TONE = {
  danger: { box: "bg-danger-50 ring-danger-100", title: "text-danger-900", body: "text-danger-800", icon: "text-danger-600" },
  success: { box: "bg-success-50 ring-success-100", title: "text-success-900", body: "text-success-800", icon: "text-success-600" },
  accent: { box: "bg-accent-50 ring-accent-100", title: "text-accent-900", body: "text-accent-800", icon: "text-accent-600" },
  neutral: { box: "bg-ink-50 ring-ink-100", title: "text-ink-900", body: "text-ink-600", icon: "text-ink-500" },
} as const;

/** A highlighted message at the top of the body: a problem, a resolution, a warning. */
export function SheetCallout({
  tone,
  icon,
  title,
  children,
  actions,
}: {
  tone: keyof typeof CALLOUT_TONE;
  icon?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  const t = CALLOUT_TONE[tone];
  return (
    <div className={cn("rounded-2xl p-4 ring-1 ring-inset", t.box)} role={tone === "danger" ? "alert" : undefined}>
      <div className="flex gap-3">
        {icon && <span className={cn("mt-0.5 shrink-0 [&_svg]:size-5", t.icon)}>{icon}</span>}
        <div className="min-w-0 flex-1">
          <p className={cn("text-sm font-semibold", t.title)}>{title}</p>
          {children && <div className={cn("mt-1 space-y-1 text-sm", t.body)}>{children}</div>}
          {actions && <div className="mt-3 flex flex-wrap gap-2">{actions}</div>}
        </div>
      </div>
    </div>
  );
}

/** An activity feed: newest first, a line joining the dots. */
export function SheetTimeline({
  items,
  empty = "Nothing recorded yet.",
}: {
  items: { id: string; title: ReactNode; meta?: ReactNode; tone?: "neutral" | "danger" | "success" | "brand" }[];
  empty?: string;
}) {
  if (items.length === 0) return <p className="text-sm text-ink-500">{empty}</p>;
  const dot = { neutral: "bg-ink-300", danger: "bg-danger-500", success: "bg-success-500", brand: "bg-brand-500" };
  return (
    <ol className="relative">
      {items.map((item, i) => (
        <li key={item.id} className="relative flex gap-3 pb-4 last:pb-0">
          {i < items.length - 1 && <span aria-hidden className="absolute left-[4.5px] top-3 h-full w-px bg-ink-100" />}
          <span aria-hidden className={cn("relative mt-1.5 size-2.5 shrink-0 rounded-full ring-4 ring-white", dot[item.tone ?? "neutral"])} />
          <div className="min-w-0">
            <p className="text-sm text-ink-900">{item.title}</p>
            {item.meta && <p className="text-xs text-ink-500">{item.meta}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** A monospace id with a copy button. */
export function CopyValue({ text, mono = true }: { text: string; mono?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="group inline-flex max-w-full items-center gap-1">
      <span className={cn("truncate", mono && "font-mono text-xs")}>{text}</span>
      <button
        type="button"
        aria-label={copied ? "Copied" : `Copy ${text}`}
        onClick={() => {
          void navigator.clipboard?.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        }}
        className="flex size-6 shrink-0 items-center justify-center rounded-full text-ink-400 hover:bg-ink-100 hover:text-ink-700 focus-visible:outline-2 focus-visible:outline-ink-900 pointer-coarse:size-9"
      >
        {copied ? <Check className="size-3.5 text-success-600" /> : <Copy className="size-3.5" />}
      </button>
    </span>
  );
}

export interface SheetMenuItem {
  label: string;
  onSelect: () => void;
  /** Red, for actions that stop or give back money. */
  danger?: boolean;
  disabled?: boolean;
  /** Items with a new group name start a new block under that heading. */
  group?: string;
}

/** "More actions" — everything that isn't the one main action, out of the way but one click off. */
export function SheetMenu({
  items,
  label = "More actions",
  side = "top",
  busy = false,
}: {
  items: SheetMenuItem[];
  label?: string;
  side?: "top" | "bottom";
  busy?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <Popover
      align="start"
      side={side}
      panelClassName="w-64 rounded-2xl bg-white p-1.5 shadow-lg ring-1 ring-ink-100"
      trigger={(open) => (
        <span className={buttonClass({ variant: "secondary", size: "sm" })} aria-expanded={open}>
          <MoreHorizontal aria-hidden className="size-4" />
          {busy ? "Working…" : label}
        </span>
      )}
    >
      {(close) => (
        <ul role="menu" className="max-h-[60vh] overflow-y-auto">
          {items.map((item, i) => {
            const newGroup = item.group && item.group !== items[i - 1]?.group;
            return (
              <li key={`${item.group ?? ""}:${item.label}`} role="none">
                {newGroup && (
                  <p className={cn("px-3 pb-1 text-xs font-medium text-ink-400", i > 0 ? "mt-1.5 border-t border-ink-100 pt-2" : "pt-1")}>
                    {item.group}
                  </p>
                )}
                <button
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    close();
                    item.onSelect();
                  }}
                  className={cn(
                    "w-full rounded-xl px-3 py-2 text-left text-sm transition hover:bg-ink-50 disabled:pointer-events-none disabled:opacity-40 pointer-coarse:py-3",
                    item.danger ? "text-danger-700 hover:bg-danger-50" : "text-ink-800",
                  )}
                >
                  {item.label}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Popover>
  );
}
