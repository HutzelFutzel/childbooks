"use client";

/**
 * The small set of parts the operational admin pages (orders, purchases,
 * customers, inbox, data requests) are built from, so they look and behave
 * alike: a toolbar, panels, stat tiles, filter chips, a search field, status
 * rows and banners.
 *
 * Kept deliberately plain: one surface style, one heading style, one way to
 * show "this needs you" — so the eye learns where to look once.
 */
import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, Search, X, XCircle } from "lucide-react";
import { Button } from "../../components/Button";
import { Tabs } from "../../components/Tabs";
import { cn } from "../../lib/cn";
import { fmtRelative } from "./format";

// ---- Formatting ---------------------------------------------------------------

/** "12 min", "5 h", "41 days" — an age a person reads at a glance. */
export function fmtAge(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  const min = Math.max(0, Math.round(ms / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} days`;
}

// ---- Layout -------------------------------------------------------------------

/** One card. Header (title, one line of help, actions) is optional. */
export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
  tone = "default",
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  bodyClassName?: string;
  tone?: "default" | "danger";
}) {
  const head = title || description || actions;
  return (
    <section
      className={cn(
        "overflow-hidden rounded-2xl border bg-white",
        tone === "danger" ? "border-danger-200" : "border-ink-100",
        className,
      )}
    >
      {head && (
        <header
          className={cn(
            "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3",
            children ? "border-b" : "",
            tone === "danger" ? "border-danger-100 bg-danger-50" : "border-ink-100",
          )}
        >
          <div className="min-w-0">
            {title && (
              <h3 className={cn("text-sm font-semibold", tone === "danger" ? "text-danger-800" : "text-ink-800")}>{title}</h3>
            )}
            {description && (
              <p className={cn("text-xs", tone === "danger" ? "text-danger-700" : "text-ink-500")}>{description}</p>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      {children && <div className={bodyClassName}>{children}</div>}
    </section>
  );
}

/** A number with its label. `tone` colors the value only. */
export function StatTile({
  label,
  value,
  hint,
  tone = "default",
  onClick,
  active,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: "default" | "good" | "bad" | "warn";
  onClick?: () => void;
  active?: boolean;
}) {
  const body = (
    <>
      <p className="text-xs font-medium text-ink-500">{label}</p>
      <p
        className={cn(
          "mt-0.5 text-lg font-semibold tabular-nums",
          tone === "bad" ? "text-danger-600" : tone === "warn" ? "text-accent-700" : tone === "good" ? "text-success-700" : "text-ink-900",
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-ink-400">{hint}</p>}
    </>
  );
  const cls = cn(
    "rounded-xl border px-3 py-2.5 text-left",
    active ? "border-brand-300 bg-brand-50" : "border-ink-100 bg-white",
  );
  if (!onClick) return <div className={cls}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(cls, "transition hover:border-ink-200 focus-visible:outline-2 focus-visible:outline-brand-400")}
    >
      {body}
    </button>
  );
}

// ---- Toolbar ------------------------------------------------------------------

export const WINDOW_TABS = [
  { id: "7", label: "7 days" },
  { id: "30", label: "30 days" },
  { id: "90", label: "90 days" },
  { id: "365", label: "12 months" },
];

/** Window picker on the left, freshness and Refresh on the right. */
export function Toolbar({
  days,
  onDays,
  lastUpdated,
  loading,
  onRefresh,
  children,
}: {
  days?: number;
  onDays?: (days: number) => void;
  lastUpdated: number | null;
  loading: boolean;
  onRefresh: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {days != null && onDays && (
          <Tabs items={WINDOW_TABS} value={String(days)} onChange={(id) => onDays(Number(id))} />
        )}
        {children}
      </div>
      <div className="flex items-center gap-3">
        {lastUpdated && <span className="text-xs text-ink-400">Updated {fmtRelative(lastUpdated)}</span>}
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<RefreshCw className={cn("size-4", loading && "animate-spin")} />}
          onClick={onRefresh}
          disabled={loading}
        >
          Refresh
        </Button>
      </div>
    </div>
  );
}

// ---- Filters ------------------------------------------------------------------

export interface ChipOption<T extends string> {
  id: T;
  label: string;
  count?: number;
  /** Drawn in the danger color when it has a count: something waits on a person. */
  urgent?: boolean;
}

/** A single-choice row of chips, each with an optional count. */
export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: ChipOption<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = o.id === value;
        const hot = o.urgent && (o.count ?? 0) > 0;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.id)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-medium ring-1 ring-inset transition pointer-coarse:h-11",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400",
              on ? "bg-ink-900 text-white ring-ink-900" : "bg-white text-ink-600 ring-ink-200 hover:bg-ink-50",
            )}
          >
            {o.label}
            {o.count != null && (
              <span
                className={cn(
                  "rounded-full px-1.5 text-xs tabular-nums",
                  hot ? "bg-danger-500 text-white" : on ? "bg-white/20 text-white" : "bg-ink-100 text-ink-500",
                )}
              >
                {o.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** A search box. `onSubmit` makes Enter run the search (server-side lists). */
export function SearchField({
  value,
  onChange,
  onSubmit,
  placeholder,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit?: () => void;
  placeholder: string;
  className?: string;
}) {
  return (
    <form
      role="search"
      className={cn("relative", className)}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.();
      }}
    >
      <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-400" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-9 w-full rounded-xl bg-white pl-9 pr-8 text-sm text-ink-800 ring-1 ring-inset ring-ink-200 placeholder:text-ink-400 focus:outline-none focus:ring-2 focus:ring-brand-400 pointer-coarse:h-11"
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onChange("");
            // Let the cleared value land before a server-side list re-runs.
            if (onSubmit) setTimeout(onSubmit, 0);
          }}
          className="absolute right-1.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-ink-400 hover:bg-ink-100 hover:text-ink-600"
        >
          <X className="size-3.5" />
        </button>
      )}
    </form>
  );
}

// ---- Status -------------------------------------------------------------------

export type Tone = "ok" | "warn" | "bad";

export function ToneIcon({ tone, className }: { tone: Tone; className?: string }) {
  if (tone === "ok") return <CheckCircle2 aria-label="OK" className={cn("size-4 shrink-0 text-success-500", className)} />;
  if (tone === "warn") return <AlertTriangle aria-label="Warning" className={cn("size-4 shrink-0 text-accent-500", className)} />;
  return <XCircle aria-label="Problem" className={cn("size-4 shrink-0 text-danger-500", className)} />;
}

/** A labelled status line: icon, what it is, what we know. */
export function StatusRows({ rows }: { rows: { label: string; detail: string; tone: Tone }[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((r) => (
        <div key={r.label} className="flex items-start gap-2">
          <ToneIcon tone={r.tone} className="mt-0.5" />
          <div className="min-w-0">
            <dt className="text-xs font-medium text-ink-500">{r.label}</dt>
            <dd className="break-words text-sm text-ink-800">{r.detail}</dd>
          </div>
        </div>
      ))}
    </dl>
  );
}

/** The worst tone of a set, for a one-line summary. */
export function worstTone(tones: Tone[]): Tone {
  return tones.includes("bad") ? "bad" : tones.includes("warn") ? "warn" : "ok";
}

export function ErrorBanner({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex items-center gap-2 rounded-xl bg-danger-50 px-4 py-3 text-sm text-danger-700 ring-1 ring-danger-100">
      <AlertTriangle className="size-4 shrink-0" />
      {children}
    </div>
  );
}

/** A quiet note: partial data, a filter in effect. */
export function NoteBanner({
  children,
  onClear,
  action,
  tone = "accent",
}: {
  children: ReactNode;
  onClear?: () => void;
  /** A button of its own, instead of "Clear". */
  action?: ReactNode;
  tone?: "accent" | "danger" | "brand";
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 rounded-xl px-4 py-2.5 text-sm ring-1",
        tone === "danger"
          ? "bg-danger-50 text-danger-800 ring-danger-100"
          : tone === "brand"
            ? "bg-brand-50 text-brand-800 ring-brand-100"
            : "bg-accent-50 text-accent-800 ring-accent-100",
      )}
    >
      <span className="min-w-0 flex-1">{children}</span>
      {action}
      {onClear && !action && (
        <Button variant="ghost" size="xs" onClick={onClear}>
          Clear
        </Button>
      )}
    </div>
  );
}

/** Label/value pairs in a detail view. */
export function Facts({ items, className }: { items: { label: string; value: ReactNode }[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-2 gap-x-6 gap-y-3 text-sm", className)}>
      {items.map((f) => (
        <div key={f.label} className="min-w-0">
          <dt className="text-xs text-ink-500">{f.label}</dt>
          <dd className="break-words text-ink-800">{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A small section heading inside a drawer or panel. */
export function SectionLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <h4 className={cn("mb-2 text-xs font-semibold uppercase tracking-wide text-ink-400", className)}>{children}</h4>;
}

/** Plain table chrome shared by every list. */
export const tableHead = "border-b border-ink-100 text-left text-xs font-medium text-ink-500";
export const th = "px-4 py-2.5 font-medium";
export const td = "px-4 py-3";
