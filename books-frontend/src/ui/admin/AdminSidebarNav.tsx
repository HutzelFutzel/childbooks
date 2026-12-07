"use client";

/**
 * The admin sidebar.
 *
 * - Areas (Orders, Customers, …) expand in place; the one holding the current
 *   page starts open, and every manual open/close is remembered. Nothing
 *   expands or collapses on its own while the admin is clicking, so items
 *   never move under the cursor.
 * - Pinned views sit on top (a pin keeps filters, so it doubles as a saved view).
 * - The whole bar collapses to an icon rail; an area icon then opens a flyout.
 * - Only one item is highlighted: the one just clicked while it loads,
 *   otherwise the current page.
 */
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Loader2, PanelLeftClose, PanelLeftOpen, Search, Star, X } from "lucide-react";
import { cn } from "../lib/cn";
import { ADMIN_AREAS, ADMIN_VIEWS, type AdminAreaDef, type AdminPageDef, type ResolvedView } from "./adminRoutes";
import { canonicalAdminPath } from "./adminTabStore";
import { useAdminBusy } from "./LoadingState";
import { useAdminPrefs } from "./adminPrefs";
import { searchKeyLabel } from "./adminShortcuts";
import { Collapse, revealIn } from "./adminMotion";

/** The href the admin just clicked, while its page loads. */
const PendingContext = createContext<{ pendingHref: string | null; setPendingHref: (href: string | null) => void }>({
  pendingHref: null,
  setPendingHref: () => {},
});

/**
 * Scroll `el` into view inside its nearest scrollable ancestor only. The
 * browser's `scrollIntoView` also scrolls every `overflow: hidden` ancestor,
 * which shifted the whole admin frame.
 */
export function revealWithin(el: HTMLElement | null) {
  if (!el) return;
  let parent = el.parentElement;
  while (parent && !/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) parent = parent.parentElement;
  if (!parent) return;
  const box = parent.getBoundingClientRect();
  const item = el.getBoundingClientRect();
  if (item.top < box.top) parent.scrollTop -= box.top - item.top + 8;
  else if (item.bottom > box.bottom) parent.scrollTop += item.bottom - box.bottom + 8;
}

export interface SidebarPage {
  page: AdminPageDef;
  /** Where the page opens: its first view the admin can read. */
  href: string;
  /** Canonical paths of every view of the page the admin can read. */
  paths: string[];
}

export interface SidebarArea {
  area: AdminAreaDef;
  pages: SidebarPage[];
}

/** The areas and pages this admin can open, each page pointing at its first readable view. */
export function reachableAreas(canOpen: (v: ResolvedView) => boolean): SidebarArea[] {
  return ADMIN_AREAS.map((area) => ({
    area,
    pages: area.pages.flatMap((page) => {
      const views = ADMIN_VIEWS.filter((v) => v.page === page && canOpen(v));
      return views.length ? [{ page, href: views[0]!.href, paths: views.map((v) => v.href) }] : [];
    }),
  })).filter((a) => a.pages.length > 0);
}

export function AdminSidebarNav({
  pathname,
  canOpen,
  onOpenPalette,
  onNavigate,
  allowCollapse = true,
}: {
  pathname: string;
  canOpen: (v: ResolvedView) => boolean;
  onOpenPalette?: () => void;
  onNavigate?: () => void;
  /** The mobile drawer always shows the full bar. */
  allowCollapse?: boolean;
}) {
  const areas = useMemo(() => reachableAreas(canOpen), [canOpen]);
  const current = canonicalAdminPath(pathname);
  const collapsedPref = useAdminPrefs((s) => s.sidebarCollapsed);
  const setCollapsed = useAdminPrefs((s) => s.setSidebarCollapsed);
  const openAreas = useAdminPrefs((s) => s.openAreas);
  const setAreaOpen = useAdminPrefs((s) => s.setAreaOpen);
  const pinned = useAdminPrefs((s) => s.pinned);
  const togglePin = useAdminPrefs((s) => s.togglePin);
  const collapsed = allowCollapse && collapsedPref;

  const [pendingHref, setPendingHref] = useState<string | null>(null);
  useEffect(() => setPendingHref(null), [pathname]);
  const pendingValue = useMemo(() => ({ pendingHref, setPendingHref }), [pendingHref]);

  const top = areas.filter((a) => !a.area.bottom);
  const bottom = areas.filter((a) => a.area.bottom);
  const currentFull = typeof window === "undefined" ? current : `${current}${window.location.search}`;

  const renderArea = ({ area, pages }: SidebarArea) => {
    const containsCurrent = pages.some((p) => p.paths.includes(current));
    // A one-page area (Home) is a plain link.
    if (pages.length === 1 && pages[0]!.page.label === area.label) {
      return (
        <NavItem
          key={area.id}
          href={pages[0]!.href}
          label={area.label}
          icon={area.icon}
          current={containsCurrent}
          collapsed={collapsed}
          onNavigate={onNavigate}
        />
      );
    }
    if (collapsed) {
      return (
        <RailFlyout key={area.id} area={area} pages={pages} current={current} containsCurrent={containsCurrent} onNavigate={onNavigate} />
      );
    }
    const open = openAreas[area.id] ?? containsCurrent;
    return (
      <div key={area.id}>
        <button
          type="button"
          onClick={() => setAreaOpen(area.id, !open)}
          aria-expanded={open}
          className={cn(
            "group flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left text-[13px] font-medium transition-colors",
            containsCurrent && !open ? "text-brand-700" : "text-ink-700",
            "hover:bg-ink-100/70 hover:text-ink-900",
          )}
        >
          <span className={cn("shrink-0", containsCurrent ? "text-brand-600" : "text-ink-400 group-hover:text-ink-600")}>
            {area.icon}
          </span>
          <span className="min-w-0 flex-1 truncate">{area.label}</span>
          {containsCurrent && !open && <span className="size-1.5 rounded-full bg-brand-500" aria-hidden />}
          <ChevronRight className={cn("size-3.5 shrink-0 text-ink-400 transition-transform duration-200 ease-out", open && "rotate-90")} />
        </button>
        <Collapse open={open}>
          <div className="mb-1 ml-[15px] space-y-px border-l border-ink-200/70 py-0.5 pl-2.5">
            {pages.map((p) => (
              <NavItem
                key={p.page.id}
                href={p.href}
                label={p.page.label}
                current={p.paths.includes(current)}
                collapsed={false}
                onNavigate={onNavigate}
                nested
              />
            ))}
          </div>
        </Collapse>
      </div>
    );
  };

  return (
    <PendingContext.Provider value={pendingValue}>
      <div className="flex h-full flex-col">
        <div className={cn("shrink-0 pb-2", collapsed ? "px-2" : "px-3")}>
          {onOpenPalette && (
            <button
              type="button"
              onClick={onOpenPalette}
              title={`Search pages, settings and actions (${searchKeyLabel()})`}
              className={cn(
                "flex h-8 w-full items-center gap-2 rounded-md bg-white text-[13px] text-ink-400 ring-1 ring-inset ring-ink-200 transition hover:text-ink-700 hover:ring-ink-300",
                collapsed ? "justify-center" : "px-2.5",
              )}
            >
              <Search className="size-3.5 shrink-0" />
              {!collapsed && (
                <>
                  <span className="flex-1 text-left">Search…</span>
                  <kbd className="rounded border border-ink-200 px-1 text-2xs font-medium text-ink-400">{searchKeyLabel()}</kbd>
                </>
              )}
            </button>
          )}
        </div>

        <nav
          aria-label="Admin"
          className={cn("min-h-0 flex-1 space-y-px overflow-y-auto pb-3", collapsed ? "px-2" : "px-3")}
          data-admin-sidebar-scroll
        >
          {pinned.length > 0 && !collapsed && (
            <div className="mb-3">
              <p className="px-2 pb-1 text-2xs font-medium text-ink-400">Pinned</p>
              {pinned.map((pin) => (
                <div key={pin.href} className="group/pin relative">
                  <NavItem
                    href={pin.href}
                    label={pin.label}
                    icon={<Star className="size-3.5 fill-accent-300 text-accent-500" />}
                    current={pin.href === currentFull}
                    collapsed={false}
                    onNavigate={onNavigate}
                  />
                  <button
                    type="button"
                    onClick={() => togglePin(pin)}
                    aria-label={`Unpin ${pin.label}`}
                    className="absolute right-1 top-1/2 hidden -translate-y-1/2 rounded p-1 text-ink-400 hover:bg-ink-200/60 hover:text-ink-700 group-hover/pin:block"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
          {top.map(renderArea)}
        </nav>

        <div className={cn("shrink-0 space-y-px border-t border-ink-200/70 pt-2", collapsed ? "px-2" : "px-3")}>
          {bottom.map(renderArea)}
          {allowCollapse && (
            <button
              type="button"
              onClick={() => setCollapsed(!collapsed)}
              className={cn(
                "flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-[13px] text-ink-500 transition hover:bg-ink-100/70 hover:text-ink-800",
                collapsed && "justify-center px-0",
              )}
              title={collapsed ? "Expand sidebar ([)" : "Collapse sidebar ([)"}
            >
              {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
              {!collapsed && <span>Collapse</span>}
            </button>
          )}
        </div>
      </div>
    </PendingContext.Provider>
  );
}

function NavItem({
  href,
  label,
  icon,
  current,
  collapsed,
  nested = false,
  onNavigate,
}: {
  href: string;
  label: string;
  icon?: React.ReactNode;
  current: boolean;
  collapsed: boolean;
  nested?: boolean;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const { pendingHref, setPendingHref } = useContext(PendingContext);
  // Light the top progress bar too — the spinner on this one row is easy to miss.
  useAdminBusy(isPending);
  const highlighted = pendingHref ? pendingHref === href : current;
  const ref = useRef<HTMLAnchorElement>(null);
  // Keep the current page visible, e.g. after jumping with ⌘K.
  useEffect(() => {
    if (current) revealWithin(ref.current);
  }, [current]);

  return (
    <Link
      ref={ref}
      href={href}
      scroll={false}
      aria-current={current ? "page" : undefined}
      aria-busy={isPending}
      title={collapsed ? label : undefined}
      onClick={(e) => {
        onNavigate?.();
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        const here = `${window.location.pathname}${window.location.search}`;
        if (here === href) return;
        e.preventDefault();
        setPendingHref(href);
        startTransition(() => router.push(href, { scroll: false }));
      }}
      className={cn(
        "group flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] transition-colors",
        collapsed && "justify-center px-0",
        highlighted
          ? "bg-brand-50 font-medium text-brand-700"
          : nested
            ? "text-ink-500 hover:bg-ink-100/70 hover:text-ink-900"
            : "font-medium text-ink-700 hover:bg-ink-100/70 hover:text-ink-900",
      )}
    >
      {icon && (
        <span className={cn("shrink-0", highlighted ? "text-brand-600" : "text-ink-400 group-hover:text-ink-600")}>
          {icon}
        </span>
      )}
      {!collapsed && <span className="min-w-0 flex-1 truncate">{label}</span>}
      {!collapsed && isPending && <Loader2 className="size-3.5 shrink-0 animate-spin text-brand-500" />}
    </Link>
  );
}

/** Collapsed-rail area button with a flyout listing its pages. */
function RailFlyout({
  area,
  pages,
  current,
  containsCurrent,
  onNavigate,
}: {
  area: AdminAreaDef;
  pages: SidebarPage[];
  current: string;
  containsCurrent: boolean;
  onNavigate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (panelRef.current?.contains(e.target as Node) || buttonRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => setOpen(false), [current]);

  useLayoutEffect(() => {
    if (open && panelRef.current) revealIn(panelRef.current, { shift: 4 });
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        title={area.label}
        aria-expanded={open}
        onClick={() => {
          const r = buttonRef.current!.getBoundingClientRect();
          setPos({ top: Math.min(r.top, window.innerHeight - 34 * pages.length - 60), left: r.right + 8 });
          setOpen((o) => !o);
        }}
        className={cn(
          "flex h-8 w-full items-center justify-center rounded-md transition-colors",
          containsCurrent ? "bg-brand-50 text-brand-600" : "text-ink-400 hover:bg-ink-100/70 hover:text-ink-700",
        )}
      >
        {area.icon}
      </button>
      {open && pos && (
        <div
          ref={panelRef}
          style={{ top: Math.max(8, pos.top), left: pos.left }}
          className="fixed z-[70] w-56 rounded-lg bg-white p-1.5 shadow-lg ring-1 ring-ink-200"
        >
          <p className="px-2 pb-1 pt-0.5 text-2xs font-medium text-ink-400">{area.label}</p>
          {pages.map((p) => (
            <NavItem
              key={p.page.id}
              href={p.href}
              label={p.page.label}
              current={p.paths.includes(current)}
              collapsed={false}
              nested
              onNavigate={() => {
                setOpen(false);
                onNavigate?.();
              }}
            />
          ))}
        </div>
      )}
    </>
  );
}
