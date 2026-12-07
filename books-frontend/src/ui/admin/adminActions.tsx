"use client";

/**
 * Shell-level actions offered in the ⌘K command bar, and the sidebar shortcut.
 */
import { useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, FlaskConical, Keyboard, Link as LinkIcon, PanelLeft, Rows3, Star } from "lucide-react";
import { toast } from "sonner";
import type { PaletteItem } from "./CommandPalette";
import type { ResolvedView } from "./adminRoutes";
import { useAdminPrefs } from "./adminPrefs";
import { guardedPush } from "./AdminNavigationGuard";

/** True when focus is in a field where typed keys belong to the field. */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

export function usePaletteActions({
  current,
  search,
  systemHref,
  onShowShortcuts,
}: {
  current: ResolvedView | undefined;
  search: string;
  systemHref: string;
  onShowShortcuts: () => void;
}): PaletteItem[] {
  const router = useRouter();
  const collapsed = useAdminPrefs((s) => s.sidebarCollapsed);
  const setCollapsed = useAdminPrefs((s) => s.setSidebarCollapsed);
  const pinned = useAdminPrefs((s) => s.pinned);
  const togglePin = useAdminPrefs((s) => s.togglePin);
  const density = useAdminPrefs((s) => s.density);
  const setDensity = useAdminPrefs((s) => s.setDensity);

  return useMemo(() => {
    const items: PaletteItem[] = [];
    if (current) {
      const href = `${current.href}${search}`;
      const isPinned = pinned.some((p) => p.href === href);
      const label = current.page.views.length > 1 ? `${current.page.label} · ${current.view.label}` : current.page.label;
      items.push({
        id: "action:pin",
        group: "Actions",
        label: isPinned ? `Unpin “${label}”` : `Pin “${label}” to the sidebar`,
        keywords: "pin favourite favorite bookmark save view star",
        icon: <Star className="size-3.5" />,
        run: () => togglePin({ href, label }),
      });
      items.push({
        id: "action:copy-link",
        group: "Actions",
        label: "Copy link to this page",
        keywords: "share url copy link",
        icon: <LinkIcon className="size-3.5" />,
        run: () => {
          void navigator.clipboard?.writeText(window.location.href).then(
            () => toast.success("Link copied."),
            () => toast.error("Couldn't copy the link."),
          );
        },
      });
    }
    items.push(
      {
        id: "action:sidebar",
        group: "Actions",
        label: collapsed ? "Expand the sidebar" : "Collapse the sidebar",
        hint: "[",
        keywords: "sidebar menu navigation rail hide show",
        icon: <PanelLeft className="size-3.5" />,
        run: () => setCollapsed(!collapsed),
      },
      {
        id: "action:density",
        group: "Actions",
        label: density === "compact" ? "Use comfortable spacing" : "Use compact spacing (fit more on screen)",
        keywords: "density compact comfortable dense spacing zoom smaller bigger",
        icon: <Rows3 className="size-3.5" />,
        run: () => setDensity(density === "compact" ? "comfortable" : "compact"),
      },
      {
        id: "action:shortcuts",
        group: "Actions",
        label: "Show keyboard shortcuts",
        hint: "?",
        keywords: "keyboard shortcuts hotkeys keys help",
        icon: <Keyboard className="size-3.5" />,
        run: onShowShortcuts,
      },
      {
        id: "action:billing-env",
        group: "Actions",
        label: "Switch billing between Sandbox and Live",
        keywords: "sandbox live test mode stripe lulu billing environment",
        icon: <FlaskConical className="size-3.5" />,
        run: () => void guardedPush(router, systemHref),
      },
      {
        id: "action:open-site",
        group: "Actions",
        label: "Open the public site in a new tab",
        keywords: "website storefront homepage view site",
        icon: <ExternalLink className="size-3.5" />,
        run: () => window.open("/", "_blank", "noopener"),
      },
    );
    return items;
  }, [collapsed, current, density, onShowShortcuts, pinned, router, search, setCollapsed, setDensity, systemHref, togglePin]);
}

/** `[` toggles the sidebar between full width and the icon rail. */
export function SidebarShortcut({
  collapsed,
  setCollapsed,
}: {
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "[" || e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      e.preventDefault();
      setCollapsed(!collapsed);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [collapsed, setCollapsed]);
  return null;
}
