"use client";

/**
 * Per-browser admin preferences: sidebar shape, pinned pages (which double as
 * saved views — a pin keeps the full URL, filters included) and recently
 * visited pages, and how dense the screens are. Stored in localStorage; nothing here is shared or synced.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface PinnedView {
  /** Full admin URL, query included, so a pinned filtered view reopens as it was. */
  href: string;
  label: string;
}

export type AdminDensity = "comfortable" | "compact";

interface AdminPrefsState {
  sidebarCollapsed: boolean;
  /** Area id → expanded. Areas not listed follow the default (open when they hold the current page). */
  openAreas: Record<string, boolean>;
  pinned: PinnedView[];
  /** Most recent first; canonical paths (no query). */
  recent: string[];
  density: AdminDensity;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setAreaOpen: (id: string, open: boolean) => void;
  togglePin: (view: PinnedView) => void;
  renamePin: (href: string, label: string) => void;
  visit: (path: string) => void;
  setDensity: (density: AdminDensity) => void;
}

const MAX_RECENT = 8;

export const useAdminPrefs = create<AdminPrefsState>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      openAreas: {},
      pinned: [],
      recent: [],
      density: "comfortable",
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      setAreaOpen: (id, open) => set((s) => ({ openAreas: { ...s.openAreas, [id]: open } })),
      togglePin: (view) =>
        set((s) =>
          s.pinned.some((p) => p.href === view.href)
            ? { pinned: s.pinned.filter((p) => p.href !== view.href) }
            : { pinned: [...s.pinned, view] },
        ),
      renamePin: (href, label) =>
        set((s) => ({ pinned: s.pinned.map((p) => (p.href === href ? { ...p, label } : p)) })),
      visit: (path) =>
        set((s) => (s.recent[0] === path ? s : { recent: [path, ...s.recent.filter((p) => p !== path)].slice(0, MAX_RECENT) })),
      setDensity: (density) => set({ density }),
    }),
    { name: "admin.prefs.v1" },
  ),
);
