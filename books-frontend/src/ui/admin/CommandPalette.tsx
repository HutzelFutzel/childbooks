"use client";

/**
 * ⌘K / Ctrl+K command bar for the admin.
 *
 * Empty: recently visited pages, pinned views and common actions.
 * Typing: fuzzy search over every page and every tab (label, area, description
 * and synonyms), actions, and — via `extraSources` — settings and records.
 * Keyboard-first: ↑/↓ move, Enter opens, ⌘/Ctrl+Enter opens in a new tab.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CornerDownLeft, Search } from "lucide-react";
import { Modal } from "../components/Modal";
import { cn } from "../lib/cn";
import { MODE_BADGE_META, NAV_INDEX, type NavEntry } from "./adminNav";
import { useAdminAccess } from "../../state/adminAccessStore";
import { guardedPush } from "./AdminNavigationGuard";
import { useAdminPrefs } from "./adminPrefs";
import { revealWithin } from "./AdminSidebarNav";
import { clientLog } from "../../platform/clientLogger";
import { modKey } from "./adminShortcuts";
import { useGlide } from "./adminMotion";

export interface PaletteItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  description?: string;
  icon?: ReactNode;
  badge?: { label: string; tone: "config" | "analytics" | "ops" | "neutral" };
  /** Text matched by the search besides the label. */
  keywords?: string;
  href?: string;
  run?: () => void;
}

/**
 * Score `query` against `text`: word starts and contiguous runs score higher; 0 = no match.
 * With `loose`, a term may also match as a tight subsequence ("prnt" → "print").
 */
export function fuzzyScore(query: string, text: string, loose = false): number {
  const q = query.toLowerCase().trim();
  const t = text.toLowerCase();
  if (!q) return 1;
  // Every whitespace-separated term must match somewhere.
  let total = 0;
  for (const term of q.split(/\s+/)) {
    const idx = t.indexOf(term);
    if (idx >= 0) {
      const wordStart = idx === 0 || /[\s›·&/(-]/.test(t[idx - 1]!);
      total += 10 + term.length * 2 + (wordStart ? 8 : 0) - Math.min(idx, 40) / 10;
      continue;
    }
    // Subsequence fallback ("prnt ord" → "print orders"), kept tight: it must
    // start at a word and span at most twice the term's length.
    if (!loose || term.length < 3) return 0;
    let ti = 0;
    let first = -1;
    let run = 0;
    let score = 0;
    for (const ch of term) {
      const found = t.indexOf(ch, ti);
      if (found < 0) return 0;
      if (first < 0) {
        if (found > 0 && !/[\s›·&/(-]/.test(t[found - 1]!)) return 0;
        first = found;
      }
      if (found - first > term.length * 2) return 0;
      run = found === ti ? run + 1 : 0;
      score += 1 + run;
      ti = found + 1;
    }
    total += score / 2;
  }
  return total;
}

function entryToItem(entry: NavEntry, group: string): PaletteItem {
  const badge =
    entry.mode && entry.mode !== "overview"
      ? { label: MODE_BADGE_META[entry.mode].label, tone: entry.mode }
      : undefined;
  return {
    id: `${group}:${entry.id}`,
    group,
    label: entry.label,
    hint: entry.sectionLabel,
    description: entry.description,
    icon: entry.icon,
    badge,
    keywords: `${entry.sectionLabel} ${entry.pageLabel} ${entry.description} ${entry.keywords ?? ""}`,
    href: entry.href,
  };
}

const BADGE_TONE = {
  config: "bg-ink-100 text-ink-600",
  analytics: "bg-info-100/80 text-info-800",
  ops: "bg-accent-100/80 text-accent-800",
  neutral: "bg-ink-100 text-ink-600",
} as const;

export function CommandPalette({
  open,
  onOpenChange,
  actions = [],
  extraSources = [],
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions?: PaletteItem[];
  /** More searchable items (settings, records), only shown while typing. */
  extraSources?: ((query: string) => PaletteItem[])[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const canRead = useAdminAccess((s) => s.canRead);
  const isOwner = useAdminAccess((s) => s.isOwner());
  const recent = useAdminPrefs((s) => s.recent);
  const pinned = useAdminPrefs((s) => s.pinned);

  const reachable = useMemo(
    () => NAV_INDEX.filter((e) => (e.ownerOnly ? isOwner : !e.key || canRead(e.key))),
    [canRead, isOwner],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setHighlighted(0);
    }
  }, [open]);

  const results = useMemo<PaletteItem[]>(() => {
    const q = query.trim();
    if (!q) {
      const byHref = new Map(reachable.map((e) => [e.href, e]));
      const recentItems = recent
        .map((href) => byHref.get(href))
        .filter((e): e is NavEntry => Boolean(e))
        .slice(0, 6)
        .map((e) => entryToItem(e, "Recent"));
      const pinnedItems = pinned.map<PaletteItem>((p) => ({
        id: `Pinned:${p.href}`,
        group: "Pinned",
        label: p.label,
        hint: p.href.includes("?") ? "saved view" : undefined,
        href: p.href,
      }));
      const pages = reachable.filter((e) => !recent.includes(e.href)).map((e) => entryToItem(e, "All pages"));
      return [...recentItems, ...pinnedItems, ...actions, ...pages];
    }
    const scored: { item: PaletteItem; score: number }[] = [];
    const consider = (item: PaletteItem, boost = 0) => {
      const labelScore = fuzzyScore(q, item.label, true) * 2;
      const keywordScore = item.keywords ? fuzzyScore(q, `${item.label} ${item.keywords}`) : 0;
      const score = Math.max(labelScore, keywordScore);
      if (score > 0) scored.push({ item, score: score + boost });
    };
    reachable.forEach((e) => consider(entryToItem(e, "Pages"), 2));
    actions.forEach((a) => consider(a));
    extraSources.forEach((source) => source(q).forEach((item) => consider(item, -1)));
    scored.sort((a, b) => b.score - a.score);
    // Keep groups together, ordered by their best hit.
    const groups = new Map<string, PaletteItem[]>();
    for (const { item } of scored) {
      const list = groups.get(item.group) ?? [];
      if (list.length < 12) list.push(item);
      groups.set(item.group, list);
    }
    return [...groups.values()].flat();
  }, [query, reachable, recent, pinned, actions, extraSources]);

  useEffect(() => setHighlighted(0), [query]);

  // A search that finds nothing is a missing synonym or a missing feature:
  // log it (once per query, after the admin stops typing) so the index can
  // learn the words admins actually use. Never log anything that looks like
  // an email address.
  const loggedMisses = useRef(new Set<string>());
  // Record search answers any query ("Find users matching …"), so it doesn't count as a hit.
  const hits = results.filter((r) => r.group !== "Records").length;
  useEffect(() => {
    const q = query.trim().toLowerCase();
    if (!open || q.length < 3 || hits > 0 || q.includes("@") || loggedMisses.current.has(q)) return;
    const timer = window.setTimeout(() => {
      loggedMisses.current.add(q);
      clientLog.info({
        domain: "system",
        event: "admin.search.no_results",
        message: `Admin search found nothing for "${q.slice(0, 80)}"`,
        context: { query: q.slice(0, 80) },
      });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [open, query, hits]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${highlighted}"]`);
    revealWithin(el ?? null);
  }, [highlighted]);

  // One highlight that glides between rows as the selection moves, and jumps
  // when the results change under it.
  const highlightRef = useRef<HTMLSpanElement>(null);
  useGlide({
    containerRef: listRef,
    indicatorRef: highlightRef,
    findActive: (list) => list.querySelector<HTMLElement>(`[data-index="${highlighted}"]`),
    key: highlighted,
    // Opening counts as new results: the list (and this highlight) only exist while open.
    jumpKey: open ? results : null,
    axis: "y",
  });

  const select = (item: PaletteItem, newTab = false) => {
    onOpenChange(false);
    if (item.run) return item.run();
    if (!item.href) return;
    if (newTab) window.open(item.href, "_blank", "noopener");
    else void guardedPush(router, item.href);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlighted((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlighted((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = results[highlighted];
      if (item) select(item, e.metaKey || e.ctrlKey);
    }
  };

  let lastGroup = "";
  return (
    <Modal open={open} onClose={() => onOpenChange(false)} title="Search the admin" size="max-w-2xl" bare>
      <div className="overflow-hidden rounded-xl bg-white shadow-2xl ring-1 ring-ink-200">
        <div className="flex items-center gap-2.5 border-b border-ink-200/70 px-4">
          <Search className="size-4 shrink-0 text-ink-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search pages, tabs, settings and actions…"
            aria-label="Search the admin"
            role="combobox"
            aria-expanded
            aria-controls="admin-palette-results"
            aria-activedescendant={`admin-palette-${highlighted}`}
            className="h-12 w-full bg-transparent text-[15px] text-ink-900 outline-none placeholder:text-ink-400"
          />
          <span className="w-6 shrink-0" aria-hidden />
        </div>

        <div ref={listRef} id="admin-palette-results" role="listbox" className="relative max-h-[60vh] overflow-y-auto p-2">
          <span
            ref={highlightRef}
            aria-hidden
            className="pointer-events-none invisible absolute inset-x-2 top-0 rounded-lg bg-brand-50"
          />
          {results.length === 0 ? (
            <p className="px-2 py-10 text-center text-sm text-ink-400">Nothing matches &ldquo;{query}&rdquo;.</p>
          ) : (
            results.map((item, i) => {
              const header = item.group !== lastGroup ? item.group : null;
              lastGroup = item.group;
              const active = i === highlighted;
              return (
                <div key={item.id}>
                  {header && <p className="px-2 pb-1 pt-2.5 text-2xs font-medium text-ink-400 first:pt-1">{header}</p>}
                  <button
                    type="button"
                    id={`admin-palette-${i}`}
                    data-index={i}
                    role="option"
                    aria-selected={active}
                    onClick={(e) => select(item, e.metaKey || e.ctrlKey)}
                    onMouseMove={() => !active && setHighlighted(i)}
                    className={cn(
                      "relative flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm",
                      active ? "text-ink-900" : "text-ink-700",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-7 shrink-0 items-center justify-center rounded-md",
                        active ? "bg-white text-brand-600 shadow-2xs" : "bg-ink-100/80 text-ink-500",
                      )}
                    >
                      {item.icon ?? <CornerDownLeft className="size-3.5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate font-medium">{item.label}</span>
                        {item.badge && (
                          <span className={cn("shrink-0 rounded px-1.5 py-px text-2xs font-medium", BADGE_TONE[item.badge.tone])}>
                            {item.badge.label}
                          </span>
                        )}
                      </span>
                      {item.description && active && (
                        <span className="mt-0.5 block truncate text-xs text-ink-500">{item.description}</span>
                      )}
                    </span>
                    {item.hint && <span className="shrink-0 text-xs text-ink-400">{item.hint}</span>}
                    {active && <CornerDownLeft className="size-3.5 shrink-0 text-ink-400" />}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center gap-4 border-t border-ink-200/70 bg-ink-50/60 px-4 py-2 text-2xs text-ink-400">
          <span>
            <kbd className="font-sans">↑↓</kbd> move
          </span>
          <span>
            <kbd className="font-sans">↵</kbd> open
          </span>
          <span>
            <kbd className="font-sans">{modKey()}↵</kbd> new tab
          </span>
          <span className="ml-auto">
            <kbd className="font-sans">?</kbd> keyboard shortcuts
          </span>
        </div>
      </div>
    </Modal>
  );
}
