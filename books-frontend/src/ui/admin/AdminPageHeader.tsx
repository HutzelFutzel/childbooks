"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { BarChart3, ChevronRight, Radio, Settings2, Star } from "lucide-react";
import { Button } from "../components/Button";
import { cn } from "../lib/cn";
import type { ResolvedView, ViewKind } from "./adminRoutes";
import { useAdminPrefs } from "./adminPrefs";
import { useUnsavedChanges } from "./unsavedChanges";

const KIND_ICON: Record<ViewKind, ReactNode> = {
  overview: null,
  settings: <Settings2 className="size-3.5" />,
  stats: <BarChart3 className="size-3.5" />,
  live: <Radio className="size-3.5" />,
};

/**
 * The header every admin page shares: where you are (area › page), what the
 * page is for, a pin to keep it in the sidebar, and — for pages with several
 * views — the tabs between them. Tabs are links, so each has its own URL and
 * works with Back/Forward, refresh, and "open in new tab".
 */
export function AdminPageHeader({
  current,
  views,
  search,
  actions,
}: {
  current: ResolvedView;
  /** The views of this page the admin can open (tabs). */
  views: ResolvedView[];
  /** Current query string ("?…" or ""), kept when pinning. */
  search: string;
  actions?: ReactNode;
}) {
  const { area, page, view } = current;
  const multi = views.length > 1;
  const pinHref = `${current.href}${search}`;
  const pinned = useAdminPrefs((s) => s.pinned.some((p) => p.href === pinHref));
  const togglePin = useAdminPrefs((s) => s.togglePin);
  const isHome = area.id === "home";
  const pinLabel = multi ? `${page.label} · ${view.label}` : page.label;

  return (
    <header className={cn("mb-6", multi ? "" : "border-b border-ink-200/70 pb-4")}>
      {!isHome && (
        <nav aria-label="Breadcrumb" className="mb-1.5 flex items-center gap-1 text-xs text-ink-400">
          <span>{area.label}</span>
          <ChevronRight className="size-3" />
          <Link href={current.pageHref} className="text-ink-500 hover:text-ink-800">
            {page.label}
          </Link>
          {multi && (
            <>
              <ChevronRight className="size-3" />
              <span className="text-ink-500">{view.label}</span>
            </>
          )}
        </nav>
      )}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-ink-900">{page.label}</h1>
            <button
              type="button"
              onClick={() => togglePin({ href: pinHref, label: pinLabel })}
              title={pinned ? "Unpin from sidebar" : search ? "Pin this view (with its filters) to the sidebar" : "Pin to sidebar"}
              aria-pressed={pinned}
              className="rounded-md p-1 text-ink-300 transition hover:bg-ink-100 hover:text-ink-600"
            >
              <Star className={cn("size-4", pinned && "fill-accent-300 text-accent-500")} />
            </button>
          </div>
          <p className="mt-0.5 max-w-3xl text-sm text-ink-500">{page.description}</p>
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </div>

      {multi && (
        <div role="tablist" aria-label={`${page.label} views`} className="mt-4 flex gap-5 border-b border-ink-200/70">
          {views.map((v) => {
            const active = v.href === current.href;
            return (
              <Link
                key={v.href}
                href={v.href}
                scroll={false}
                role="tab"
                aria-selected={active}
                className={cn(
                  "-mb-px inline-flex items-center gap-1.5 border-b-2 pb-2.5 pt-1 text-sm font-medium transition-colors",
                  active
                    ? "border-brand-600 text-ink-900"
                    : "border-transparent text-ink-500 hover:border-ink-300 hover:text-ink-800",
                )}
              >
                <span className={active ? "text-brand-600" : "text-ink-400"}>{KIND_ICON[v.view.kind]}</span>
                {v.view.label}
              </Link>
            );
          })}
        </div>
      )}
    </header>
  );
}

export function AdminSaveBar({
  dirty,
  saving,
  onSave,
  onDiscard,
  saveLabel = "Save",
  saveDisabled,
  saveTitle,
  status = "Unsaved changes",
  discardDisabled,
}: {
  dirty: boolean;
  saving?: boolean;
  onSave: () => void;
  onDiscard: () => void;
  saveLabel?: string;
  saveDisabled?: boolean;
  saveTitle?: string;
  /** Left-hand text, e.g. what has to happen before the save. */
  status?: string;
  discardDisabled?: boolean;
}) {
  // Registers the draft with the shell: leave-page warning and ⌘S.
  useUnsavedChanges(dirty, { save: saveDisabled || saving ? undefined : onSave });
  if (!dirty) return null;
  return (
    <div className="sticky bottom-0 z-10 -mx-5 mt-8 border-t border-ink-100 bg-canvas/95 px-5 py-3 backdrop-blur sm:-mx-8 sm:px-8">
      <div className="flex items-center justify-end gap-2">
        <span className="mr-auto text-sm text-ink-500" aria-live="polite">
          {status}
        </span>
        <Button variant="ghost" size="sm" onClick={onDiscard} disabled={discardDisabled}>
          Discard
        </Button>
        <Button
          size="sm"
          onClick={onSave}
          loading={saving}
          disabled={saveDisabled}
          title={saveTitle}
        >
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}
