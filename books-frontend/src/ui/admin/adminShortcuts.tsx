"use client";

/**
 * Keyboard layer for the admin, and the `?` sheet that lists it.
 *
 *   ⌘K / Ctrl+K or /   search
 *   g then a letter    go to an area (g o → Orders)
 *   [                  collapse / expand the sidebar
 *   ⌘S / Ctrl+S        save the open editor
 *   ?                  this list
 *
 * Single keys never fire while typing in a field.
 */
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "../components/Modal";
import { ADMIN_AREAS, type AdminAreaDef } from "./adminRoutes";
import { guardedPush } from "./AdminNavigationGuard";
import { isTypingTarget } from "./adminActions";

/** The second key of a `g` sequence, per area. */
export const AREA_KEYS: Record<string, string> = {
  home: "h",
  orders: "o",
  customers: "c",
  products: "p",
  marketing: "m",
  website: "w",
  studio: "s",
  reports: "r",
  settings: ",",
};

const SEQUENCE_MS = 1200;

export function AdminShortcuts({
  onOpenPalette,
  onToggleHelp,
  areaHref,
}: {
  onOpenPalette: () => void;
  onToggleHelp: () => void;
  /** First page of the area this admin can open, or null. */
  areaHref: (area: AdminAreaDef) => string | null;
}) {
  const router = useRouter();
  const pendingG = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || isTypingTarget(e.target)) return;
      // A dialog owns the keyboard while it is open.
      if (document.querySelector("[role=dialog]")) return;

      if (pendingG.current && Date.now() - pendingG.current < SEQUENCE_MS) {
        pendingG.current = 0;
        const area = ADMIN_AREAS.find((a) => AREA_KEYS[a.id] === e.key.toLowerCase());
        const href = area ? areaHref(area) : null;
        if (href) {
          e.preventDefault();
          void guardedPush(router, href);
        }
        return;
      }
      if (e.key === "g") {
        pendingG.current = Date.now();
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        onOpenPalette();
      } else if (e.key === "?") {
        e.preventDefault();
        onToggleHelp();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [areaHref, onOpenPalette, onToggleHelp, router]);

  return null;
}

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** "⌘" on Apple devices, "Ctrl" elsewhere. The admin renders client-only, so this is safe in render. */
export const modKey = (): string => (isMac() ? "⌘" : "Ctrl");
/** The search shortcut as shown in hints: "⌘K" or "Ctrl K". */
export const searchKeyLabel = (): string => (isMac() ? "⌘K" : "Ctrl K");

function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      {keys.map((k, i) => (
        <kbd
          key={i}
          className="min-w-6 rounded-md border border-ink-200 bg-ink-50 px-1.5 py-0.5 text-center font-sans text-xs font-medium text-ink-700"
        >
          {k}
        </kbd>
      ))}
    </span>
  );
}

export function ShortcutHelp({
  open,
  onClose,
  areaHref,
}: {
  open: boolean;
  onClose: () => void;
  areaHref: (area: AdminAreaDef) => string | null;
}) {
  const mod = modKey();
  const general: [string, string[]][] = [
    ["Search pages, settings and records", [mod, "K"]],
    ["Search (when not typing)", ["/"]],
    ["Save the open editor", [mod, "S"]],
    ["Collapse or expand the sidebar", ["["]],
    ["Open a search result in a new tab", [mod, "↵"]],
    ["Show this list", ["?"]],
  ];
  const areas = ADMIN_AREAS.filter((a) => AREA_KEYS[a.id] && areaHref(a));
  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts" size="max-w-lg">
      <div className="grid gap-6 sm:grid-cols-2">
        <section>
          <h3 className="mb-2 text-xs font-medium text-ink-500">General</h3>
          <ul className="space-y-2">
            {general.map(([label, keys]) => (
              <li key={label} className="flex items-center justify-between gap-3 text-sm text-ink-700">
                <span>{label}</span>
                <Keys keys={keys} />
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h3 className="mb-2 text-xs font-medium text-ink-500">Go to</h3>
          <ul className="space-y-2">
            {areas.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 text-sm text-ink-700">
                <span>{a.label}</span>
                <Keys keys={["g", AREA_KEYS[a.id]!]} />
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Modal>
  );
}
