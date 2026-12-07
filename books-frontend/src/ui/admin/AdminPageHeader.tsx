"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { BarChart3, Check, ChevronRight, Radio, Settings2, Star } from "lucide-react";
import { Button } from "../components/Button";
import { cn } from "../lib/cn";
import type { ResolvedView, ViewKind } from "./adminRoutes";
import { useAdminPrefs } from "./adminPrefs";
import { useUnsavedChanges } from "./unsavedChanges";
import { MOTION, dur, motionOn, useGlide, useRevealOnChange } from "./adminMotion";
import { gsap } from "../lib/gsap";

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

  // A new page's title fades in; switching tabs within a page glides the underline.
  const titleRef = useRef<HTMLDivElement>(null);
  useRevealOnChange(titleRef, page);
  const tabsRef = useRef<HTMLDivElement>(null);
  const underlineRef = useRef<HTMLSpanElement>(null);
  useGlide({
    containerRef: tabsRef,
    indicatorRef: underlineRef,
    findActive: (el) => el.querySelector<HTMLElement>('[aria-selected="true"]'),
    key: current.href,
    axis: "x",
  });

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

      <div ref={titleRef} className="flex flex-wrap items-start justify-between gap-4">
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
        <div
          // A different page brings different tabs: a fresh bar places its underline instead of sliding it.
          key={`${area.id}/${page.id}`}
          ref={tabsRef}
          role="tablist"
          aria-label={`${page.label} views`}
          className="relative mt-4 flex gap-5 border-b border-ink-200/70"
        >
          <span
            ref={underlineRef}
            aria-hidden
            className="pointer-events-none invisible absolute bottom-[-1px] left-0 h-0.5 w-0 rounded-full bg-brand-600"
          />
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
                    ? "border-transparent text-ink-900"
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

  // The bar slides up with the first edit. After a save it says so for a
  // moment before sliding away; after a discard it just goes.
  const [mounted, setMounted] = useState(dirty);
  const [saved, setSaved] = useState(false);
  if (dirty && !mounted) setMounted(true);
  const barRef = useRef<HTMLDivElement>(null);
  const wasDirty = useRef(dirty);
  const lastSavingAt = useRef(0);
  const leaveTimer = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    if (saving) lastSavingAt.current = Date.now();
  }, [saving]);

  useLayoutEffect(() => {
    const el = barRef.current;
    const was = wasDirty.current;
    wasDirty.current = dirty;
    if (dirty === was) return;
    window.clearTimeout(leaveTimer.current);
    if (el) gsap.killTweensOf(el);
    if (dirty) {
      setSaved(false);
      if (el && motionOn())
        gsap.fromTo(
          el,
          { yPercent: 100, autoAlpha: 0 },
          { yPercent: 0, autoAlpha: 1, duration: dur(MOTION.base), ease: MOTION.ease, clearProps: "transform,opacity,visibility" },
        );
      return;
    }
    const leave = () => {
      if (!el || !motionOn()) return setMounted(false);
      gsap.to(el, {
        yPercent: 100,
        autoAlpha: 0,
        duration: dur(MOTION.fast),
        ease: MOTION.easeInOut,
        onComplete: () => setMounted(false),
      });
    };
    if (Date.now() - lastSavingAt.current < 1500) {
      setSaved(true);
      leaveTimer.current = window.setTimeout(leave, 900);
    } else {
      leave();
    }
  }, [dirty]);

  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);

  if (!mounted) return null;
  return (
    <div
      ref={barRef}
      className="sticky bottom-0 z-10 -mx-5 mt-8 border-t border-ink-100 bg-canvas/95 px-5 py-3 backdrop-blur sm:-mx-8 sm:px-8"
    >
      <div className="flex items-center justify-end gap-2">
        <span className="mr-auto flex items-center gap-1.5 text-sm text-ink-500" aria-live="polite">
          {saved ? (
            <>
              <Check className="size-4 text-success-600" />
              <span className="font-medium text-ink-700">Saved</span>
            </>
          ) : (
            status
          )}
        </span>
        <Button variant="ghost" size="sm" onClick={onDiscard} disabled={discardDisabled || !dirty}>
          Discard
        </Button>
        <Button
          size="sm"
          onClick={onSave}
          loading={saving}
          disabled={saveDisabled || !dirty}
          title={saveTitle}
        >
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}
