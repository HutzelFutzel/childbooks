"use client";

/**
 * The shared shape of every Growth & Marketing editor (campaigns, coupons,
 * referrals, affiliates, tracked links, QR codes, surveys).
 *
 * One pattern, so an admin who has learned one page has learned them all:
 *
 *   ┌ ProgramBar ─ what this feature is doing right now + its master switch ┐
 *   ├ RecordList ─┬─ RecordHeader (name · status · one-line summary · ⋯)    │
 *   │  search     │  FormSection  (the few fields almost everyone needs)    │
 *   │  rows       │  MoreOptions  (everything else, folded, with a count)   │
 *   └─────────────┴──────────────────────────────────────────────────────────┘
 *
 * Rules the pieces encode:
 *   - Status is always a coloured pill with the same colours everywhere.
 *   - Explanations longer than a line go behind an (i), not under the field.
 *   - Rare settings are folded, and the fold says how many are in use, so
 *     nothing that changes behaviour is ever hidden without a trace.
 *   - Empty states say what the thing is and offer the one action that starts it.
 */
import { useId, useState, type ReactNode } from "react";
import { AlertTriangle, ChevronRight, Info, OctagonAlert, Search, type LucideIcon } from "lucide-react";
import { Badge } from "../../../components/Badge";
import { InfoHint } from "../../../components/InfoHint";
import { Input } from "../../../components/Input";
import { Toggle } from "../../../components/Toggle";
import { useReadOnly } from "../../../components/ReadOnlyContext";
import { cn } from "../../../lib/cn";

// ---- Status -----------------------------------------------------------------

export type StatusTone = "live" | "draft" | "paused" | "ended" | "warning" | "error";

const STATUS_TONE: Record<StatusTone, "success" | "neutral" | "accent" | "danger"> = {
  live: "success",
  draft: "neutral",
  paused: "accent",
  ended: "neutral",
  warning: "accent",
  error: "danger",
};

/** Map the common lifecycle words onto a tone. Anything unknown reads as a draft. */
export function toneForStatus(status: string): StatusTone {
  switch (status) {
    case "active":
    case "live":
    case "published":
    case "on":
      return "live";
    case "paused":
    case "scheduled":
      return "paused";
    case "ended":
    case "archived":
    case "expired":
    case "off":
      return "ended";
    default:
      return "draft";
  }
}

/** A lifecycle pill. Same colours on every marketing page. */
export function StatusBadge({
  status,
  label,
  tone,
  className,
}: {
  /** The raw status ("active", "draft"…); picks the colour unless `tone` is given. */
  status?: string;
  label: ReactNode;
  tone?: StatusTone;
  className?: string;
}) {
  const t = tone ?? toneForStatus(status ?? "");
  return (
    <Badge
      tone={STATUS_TONE[t]}
      className={cn("shrink-0 px-2 py-0 text-xs", t === "ended" && "opacity-70", className)}
    >
      {t === "live" && <span aria-hidden className="size-1.5 rounded-full bg-success-500" />}
      {label}
    </Badge>
  );
}

// ---- Program bar ------------------------------------------------------------

/**
 * The feature's master switch, said in words. "Coupons are on" with a line on
 * what that means beats a bare toggle next to a "New" button.
 */
export function ProgramBar({
  enabled,
  onChange,
  name,
  onText,
  offText,
  actions,
  disabled,
}: {
  enabled: boolean;
  onChange?: (enabled: boolean) => void;
  /** Plural noun: "Coupons", "Referrals". */
  name: string;
  /** What being on means, e.g. "Codes are accepted at checkout." */
  onText: ReactNode;
  offText: ReactNode;
  /** The page's primary action (usually "New …"). */
  actions?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink-100 bg-white px-4 py-3 shadow-2xs">
      <div className="flex min-w-0 items-center gap-3">
        {onChange && (
          <Toggle checked={enabled} onChange={onChange} disabled={disabled} label={`${name} on`} />
        )}
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink-900">
            {name} {enabled ? "are on" : "are off"}
          </p>
          <p className="text-xs leading-relaxed text-ink-500">{enabled ? onText : offText}</p>
        </div>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

// ---- List / detail ----------------------------------------------------------

/** The two-column editor layout: a list to pick from, the selected record to edit. */
export function ListDetail({ list, children }: { list: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
      <div className="lg:sticky lg:top-4 lg:self-start">{list}</div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export type RecordListItem = {
  id: string;
  title: string;
  subtitle?: ReactNode;
  /** Usually a `StatusBadge`. */
  status?: ReactNode;
  /** A small warning shown before the status (e.g. "Above ceiling"). */
  flag?: ReactNode;
  /** Extra text the search box matches against. */
  searchText?: string;
};

/** A searchable, keyboard-reachable list of records. Search appears once there are enough to need it. */
export function RecordList({
  items,
  selectedId,
  onSelect,
  label,
  searchThreshold = 6,
  footer,
}: {
  items: RecordListItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Accessible name, e.g. "Coupons". */
  label: string;
  searchThreshold?: number;
  /** Below the list, e.g. "3 of 50 used". */
  footer?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const visible = q
    ? items.filter((i) => `${i.title} ${i.searchText ?? ""}`.toLowerCase().includes(q))
    : items;
  return (
    <nav aria-label={label} className="space-y-2">
      {items.length >= searchThreshold && (
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-300"
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${label.toLowerCase()}`}
            aria-label={`Search ${label.toLowerCase()}`}
            className="pl-9"
          />
        </div>
      )}
      {visible.length === 0 ? (
        <p className="px-3 py-6 text-sm text-ink-400">Nothing matches “{query}”.</p>
      ) : (
        <ul className="space-y-0.5">
          {visible.map((item) => {
            const active = item.id === selectedId;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  aria-current={active ? "true" : undefined}
                  onClick={() => onSelect(item.id)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm transition-colors",
                    "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-400",
                    "pointer-coarse:min-h-11",
                    active
                      ? "bg-white text-ink-900 shadow-2xs ring-1 ring-inset ring-ink-200"
                      : "text-ink-600 hover:bg-ink-100/70",
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{item.title || "Untitled"}</span>
                    {item.subtitle && (
                      <span className="block truncate text-xs text-ink-400">{item.subtitle}</span>
                    )}
                  </span>
                  {item.flag}
                  {item.status}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {footer && <p className="px-3 text-xs text-ink-400">{footer}</p>}
    </nav>
  );
}

/** The selected record's title row: name, status, one-line summary, and its actions. */
export function RecordHeader({
  title,
  status,
  summary,
  actions,
}: {
  title: string;
  status?: ReactNode;
  summary?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink-100 pb-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h2 className="truncate text-lg font-semibold text-ink-900">{title || "Untitled"}</h2>
          {status}
        </div>
        {summary && <p className="mt-0.5 text-sm text-ink-500">{summary}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
    </div>
  );
}

// ---- Form structure ---------------------------------------------------------

/**
 * A titled group of fields inside an editor. Flat (no card) so a long form
 * reads top to bottom; the heading and rule do the separating.
 */
export function FormSection({
  title,
  description,
  help,
  action,
  children,
  className,
}: {
  title: string;
  description?: ReactNode;
  /** A longer explanation, behind an (i). */
  help?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("space-y-4", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-semibold text-ink-900">{title}</h3>
            {help && <InfoHint title={title}>{help}</InfoHint>}
          </div>
          {description && <p className="mt-0.5 text-sm text-ink-500">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Vertical rhythm for a stack of FormSections, with a hairline between them. */
export function FormStack({ children }: { children: ReactNode }) {
  return <div className="space-y-8 [&>*+*]:border-t [&>*+*]:border-ink-100 [&>*+*]:pt-8">{children}</div>;
}

/**
 * Settings most people never touch, folded. The bar says how many are in use
 * (`activeCount`) so a changed setting is never invisible.
 */
export function MoreOptions({
  label = "More options",
  description,
  activeCount = 0,
  defaultOpen,
  children,
}: {
  label?: string;
  /** What's inside, while folded: "Countries, currencies, budgets…" */
  description?: ReactNode;
  /** How many settings inside differ from their default. */
  activeCount?: number;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen ?? false);
  const id = useId();
  return (
    <div className="rounded-2xl border border-ink-100 bg-ink-50/40">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 rounded-2xl px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-brand-400"
      >
        <ChevronRight
          aria-hidden
          className={cn("size-4 shrink-0 text-ink-400 transition-transform", open && "rotate-90")}
        />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-ink-800">{label}</span>
          {!open && description && <span className="block truncate text-xs text-ink-500">{description}</span>}
        </span>
        {activeCount > 0 && (
          <Badge tone="brand" className="px-2 py-0 text-xs">
            {activeCount} set
          </Badge>
        )}
      </button>
      {open && (
        <div id={id} className="space-y-5 border-t border-ink-100 px-4 py-4">
          {children}
        </div>
      )}
    </div>
  );
}

// ---- Feedback ---------------------------------------------------------------

const NOTICE_STYLE = {
  info: { cls: "border-ink-100 bg-ink-50 text-ink-700", icon: Info, iconCls: "text-ink-400" },
  warning: { cls: "border-accent-200 bg-accent-50 text-accent-900", icon: AlertTriangle, iconCls: "text-accent-600" },
  danger: { cls: "border-danger-200 bg-danger-50 text-danger-800", icon: OctagonAlert, iconCls: "text-danger-600" },
} as const;

/** A one-paragraph inline message. `danger` blocks saving; `warning` is worth reading; `info` is context. */
export function Notice({
  tone = "info",
  title,
  children,
  action,
  className,
}: {
  tone?: keyof typeof NOTICE_STYLE;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const s = NOTICE_STYLE[tone];
  const Icon = s.icon;
  return (
    <div
      role={tone === "danger" ? "alert" : undefined}
      className={cn("flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-sm", s.cls, className)}
    >
      <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", s.iconCls)} />
      <div className="min-w-0 flex-1 space-y-0.5 leading-relaxed">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? "text-xs" : undefined}>{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** First-run / nothing-here state: what it is, and the one action that starts it. */
export function EmptyPanel({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  const readOnly = useReadOnly();
  return (
    <div className="flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-ink-200 px-6 py-14 text-center">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
        <Icon aria-hidden className="size-6" />
      </span>
      <div className="space-y-1">
        <p className="text-base font-semibold text-ink-900">{title}</p>
        {description && <p className="mx-auto max-w-md text-sm leading-relaxed text-ink-500">{description}</p>}
      </div>
      {action && !readOnly && <div className="mt-1">{action}</div>}
    </div>
  );
}

/** A compact metric tile for summaries at the top of a page. */
export function Metric({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-ink-100 bg-white px-4 py-3">
      <p className="text-xs text-ink-500">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums text-ink-900">{value}</p>
      {hint && <p className="text-xs text-ink-400">{hint}</p>}
    </div>
  );
}

/** Explicit chevron used by rows that open a drawer/detail. */
export function RowChevron({ className }: { className?: string }) {
  return <ChevronRight aria-hidden className={cn("size-4 text-ink-300", className)} />;
}
