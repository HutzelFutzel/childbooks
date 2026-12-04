/**
 * Client store for the per-book debug export (`/admin/projects/:key/debug-export`).
 *
 * Holds which book the dialog is open for, the admin's choices (sections and
 * options, remembered between opens so a routine "chat problem" export is two
 * clicks) and the last bundle. The Markdown is rendered client-side from the
 * bundle, so editing the problem description or "summaries only" never refetches.
 */
import { create } from "zustand";
import { backendFetch } from "../platform/backend";
import {
  DEBUG_PRESETS,
  DEFAULT_DEBUG_OPTIONS,
  type DebugExportBundle,
  type DebugExportOptions,
  type DebugSectionId,
} from "../core/analytics/projectDebugExport";

export interface DebugExportTarget {
  key: string;
  title: string | null;
}

interface State {
  target: DebugExportTarget | null;
  sections: DebugSectionId[];
  options: DebugExportOptions;
  problem: string;
  summariesOnly: boolean;
  loading: boolean;
  error: string | null;
  bundle: DebugExportBundle | null;
  /** The choices `bundle` was built with differ from the current ones. */
  stale: boolean;
  open: (target: DebugExportTarget) => void;
  close: () => void;
  setSections: (sections: DebugSectionId[]) => void;
  toggleSection: (id: DebugSectionId) => void;
  setOption: <K extends keyof DebugExportOptions>(key: K, value: DebugExportOptions[K]) => void;
  setProblem: (problem: string) => void;
  setSummariesOnly: (value: boolean) => void;
  build: () => Promise<void>;
}

const PREFS_KEY = "admin.debugExport.prefs.v1";

function loadPrefs(): Pick<State, "sections" | "options"> {
  const fallback = { sections: DEBUG_PRESETS[0].sections, options: DEFAULT_DEBUG_OPTIONS };
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(PREFS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Pick<State, "sections" | "options">>;
    return {
      sections: Array.isArray(parsed.sections) ? parsed.sections : fallback.sections,
      options: { ...DEFAULT_DEBUG_OPTIONS, ...(parsed.options ?? {}) },
    };
  } catch {
    return fallback;
  }
}

function savePrefs(sections: DebugSectionId[], options: DebugExportOptions): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify({ sections, options }));
  } catch {
    /* a convenience only */
  }
}

export const useAdminDebugExport = create<State>((set, get) => ({
  target: null,
  ...loadPrefs(),
  problem: "",
  summariesOnly: false,
  loading: false,
  error: null,
  bundle: null,
  stale: false,

  open(target) {
    const same = get().target?.key === target.key;
    set({ target, error: null, ...(same ? {} : { bundle: null, problem: "", stale: false }) });
  },
  close() {
    set({ target: null, loading: false });
  },
  setSections(sections) {
    set({ sections, stale: Boolean(get().bundle) });
    savePrefs(sections, get().options);
  },
  toggleSection(id) {
    const cur = get().sections;
    get().setSections(cur.includes(id) ? cur.filter((s) => s !== id) : [...cur, id]);
  },
  setOption(key, value) {
    const options = { ...get().options, [key]: value };
    set({ options, stale: Boolean(get().bundle) });
    savePrefs(get().sections, options);
  },
  setProblem(problem) {
    set({ problem });
  },
  setSummariesOnly(summariesOnly) {
    set({ summariesOnly });
  },

  async build() {
    const { target, sections, options } = get();
    if (!target || sections.length === 0) return;
    set({ loading: true, error: null });
    try {
      const q = new URLSearchParams({ sections: sections.join(",") });
      for (const [k, v] of Object.entries(options)) q.set(k, String(v));
      const res = await backendFetch(`/admin/projects/${encodeURIComponent(target.key)}/debug-export?${q}`);
      if (!res.ok) {
        let message = `Export failed (${res.status}).`;
        try {
          message = ((await res.json()) as { error?: { message?: string } }).error?.message ?? message;
        } catch {
          /* keep the status */
        }
        throw new Error(message);
      }
      const bundle = (await res.json()) as DebugExportBundle;
      // Closed or moved to another book while loading: drop it.
      if (get().target?.key !== target.key) return;
      set({ bundle, stale: false, loading: false });
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : "Export failed." });
    }
  },
}));
