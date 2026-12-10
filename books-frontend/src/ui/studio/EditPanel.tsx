"use client";

/**
 * Edit mode's page card: one panel, docked beside the book, for every change to
 * the page in front of you. It says which page (a switch when two pages face
 * each other) and what about it, as tabs: the page itself (words, what happens,
 * who is there, its picture), its layout, and its paper color. A picture sheet
 * opened from the canvas (crop, effects, versions) takes the panel over and its
 * close brings the tabs back.
 *
 * Motion (docs/MOTION.md, presence only): the chosen page's chip and the tab's
 * coral line glide to their new place; the content rises 8px and fades in.
 */
import { useCallback, useLayoutEffect, useRef } from "react";
import { Droplet, FileText, Layers, X } from "lucide-react";
import { COVER_BACK_ID, COVER_FRONT_ID } from "../../core/types";
import { pageNumberOf } from "../../core/book/pageRefs";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { cn } from "../lib/cn";
import { segmentItem, segmentTrack } from "../layout/chrome";
import { DURATION, GSAP_EASE } from "../guide/motion";
import { ElementPanel, type ArrangePageRef } from "./ElementPanel";
import { PageColorControl } from "./PageColorControl";
import { useStudio } from "./StudioContext";
import { useStudioPanelStore, type StudioToolPanel } from "./studioPanelStore";

type EditTab = "page" | "layout" | "color";

const TABS: { id: EditTab; label: string; panel: StudioToolPanel; icon: typeof FileText }[] = [
  { id: "page", label: "Page", panel: "page", icon: FileText },
  { id: "layout", label: "Layout", panel: "layers", icon: Layers },
  { id: "color", label: "Color", panel: "color", icon: Droplet },
];

/** The tab a docked tool belongs to. With nothing asked for, the page itself. */
function tabOf(toolPanel: StudioToolPanel | null): EditTab {
  if (toolPanel === "layers") return "layout";
  if (toolPanel === "color") return "color";
  return "page";
}

/** Move `marker` onto the element `on` in its track: x and width, from where it is now. */
function glide(marker: HTMLElement | null, on: HTMLElement | null, instant: boolean) {
  if (!marker || !on) return;
  gsap.to(marker, {
    x: on.offsetLeft,
    width: on.offsetWidth,
    opacity: 1,
    duration: instant || prefersReducedMotion() ? 0 : DURATION.base,
    ease: GSAP_EASE,
    overwrite: "auto",
  });
}

export function EditPanel({
  arrangePages,
  activePageId,
  onClose,
}: {
  /** The pages on the open canvas: one, or two facing. */
  arrangePages: ArrangePageRef[];
  /** The page the panel is about. */
  activePageId?: string;
  /** Shown as a close button where the panel is a sheet (phones). */
  onClose?: () => void;
}) {
  const { project, select } = useStudio();
  const toolPanel = useStudioPanelStore((s) => s.toolPanel);
  const imageEditSection = useStudioPanelStore((s) => s.imageEditSection);
  const openToolPanel = useStudioPanelStore((s) => s.openToolPanel);
  const closeToolPanel = useStudioPanelStore((s) => s.closeToolPanel);
  const closeImageEdit = useStudioPanelStore((s) => s.closeImageEdit);
  const tab = tabOf(toolPanel);
  const active = TABS.find((t) => t.id === tab) ?? TABS[0]!;

  const root = useRef<HTMLElement>(null);
  const pageThumb = useRef<HTMLSpanElement>(null);
  const tabLine = useRef<HTMLSpanElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  const sheet = Boolean(imageEditSection);
  const pageKey = arrangePages.map((p) => p.id).join("|");

  const place = useCallback((instant: boolean) => {
    const scope = root.current;
    if (!scope) return;
    glide(pageThumb.current, scope.querySelector<HTMLElement>('[data-page-pick][aria-checked="true"]'), instant);
    glide(tabLine.current, scope.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]'), instant);
  }, []);

  // The markers land where they belong before the first paint, then glide on every change.
  useLayoutEffect(() => {
    place(!placed.current);
    placed.current = true;
  }, [place, tab, activePageId, pageKey, sheet]);

  // Labels change width as the web fonts arrive or the panel resizes: follow without motion.
  useLayoutEffect(() => {
    const scope = root.current;
    if (!scope || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => place(true));
    scope.querySelectorAll("[data-track]").forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  }, [place, pageKey, sheet]);

  // A new tab or page: its content rises into place. Not on the panel's own arrival.
  const bodyKey = `${tab}|${activePageId ?? ""}`;
  const firstBody = useRef(true);
  useGSAP(
    () => {
      if (firstBody.current) {
        firstBody.current = false;
        return;
      }
      if (!body.current) return;
      const reduce = prefersReducedMotion();
      gsap.from(body.current, {
        opacity: 0,
        y: reduce ? 0 : 8,
        duration: reduce ? DURATION.fast : DURATION.base,
        ease: GSAP_EASE,
        clearProps: "transform,opacity",
      });
    },
    { dependencies: [bodyKey], scope: root },
  );

  if (sheet) {
    return (
      <section ref={root} aria-label="Picture" className="flex h-full min-h-0 flex-col bg-white">
        <ElementPanel
          toolPanel={null}
          arrangePages={arrangePages}
          activePageId={activePageId}
          onClose={closeImageEdit}
        />
      </section>
    );
  }

  const pageName = (id: string | undefined) =>
    !id
      ? "Page"
      : id === COVER_FRONT_ID
        ? "Front cover"
        : id === COVER_BACK_ID
          ? "Back cover"
          : `Page ${pageNumberOf(project, id)}`;

  return (
    <section ref={root} aria-label={`Edit ${pageName(activePageId).toLowerCase()}`} className="flex h-full min-h-0 flex-col bg-white">
      <header className="shrink-0 px-4 pt-3.5">
        <div className="flex min-h-8 items-center justify-between gap-2">
          {arrangePages.length > 1 ? (
            <div role="radiogroup" aria-label="Which page" data-track className={segmentTrack}>
              <span
                ref={pageThumb}
                aria-hidden
                className="absolute inset-y-0.5 left-0 w-0 rounded-full bg-white opacity-0 shadow-[0_1px_2px_rgba(20,22,58,0.10),0_0_0_1px_rgba(20,22,58,0.07)]"
              />
              {arrangePages.map((page) => {
                const on = page.id === activePageId;
                return (
                  <button
                    key={page.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    data-page-pick
                    onClick={() => !on && select({ kind: "page", pageId: page.id })}
                    className={cn(segmentItem, on ? "text-ink-900" : "text-ink-500 hover:text-ink-800")}
                  >
                    <span className="relative">{pageName(page.id)}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="font-display text-base font-medium tracking-[-0.005em] text-ink-900">{pageName(activePageId)}</p>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close page tools"
              className="flex size-9 shrink-0 items-center justify-center rounded-full text-ink-500 transition hover:bg-ink-900/[0.06] hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-ink-900 pointer-coarse:size-11"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
        <div role="tablist" aria-label="Page tools" data-track className="relative -mx-1 mt-2 flex gap-0.5 border-b border-ink-900/8">
          <span ref={tabLine} aria-hidden className="absolute -bottom-px left-0 h-0.5 w-0 rounded-full bg-brand-500 opacity-0" />
          {TABS.map((item) => {
            const on = item.id === tab;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`edit-tab-${item.id}`}
                aria-selected={on}
                aria-controls="edit-tab-panel"
                tabIndex={on ? 0 : -1}
                onClick={() => !on && openToolPanel(item.panel)}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                  event.preventDefault();
                  const at = TABS.findIndex((t) => t.id === tab);
                  const next = TABS[(at + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]!;
                  openToolPanel(next.panel);
                  requestAnimationFrame(() => document.getElementById(`edit-tab-${next.id}`)?.focus());
                }}
                className={cn(
                  "relative inline-flex h-10 items-center gap-1.5 rounded-t-lg px-2.5 font-display text-sm font-medium tracking-[-0.005em] transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-900 pointer-coarse:h-11",
                  on ? "text-ink-900" : "text-ink-500 hover:text-ink-800",
                )}
              >
                <Icon className={cn("size-3.5", on ? "text-brand-600" : "text-ink-400")} aria-hidden />
                {item.label}
              </button>
            );
          })}
        </div>
      </header>
      <div
        ref={body}
        id="edit-tab-panel"
        role="tabpanel"
        aria-labelledby={`edit-tab-${active.id}`}
        className="min-h-0 flex-1"
      >
        {active.id === "color" ? (
          activePageId ? (
            <div className="h-full overflow-y-auto p-4">
              <PageColorControl pageId={activePageId} label={`${pageName(activePageId)} color`} />
            </div>
          ) : null
        ) : (
          <ElementPanel
            chromeless
            toolPanel={active.panel}
            arrangePages={arrangePages}
            activePageId={activePageId}
            onClose={closeToolPanel}
          />
        )}
      </div>
    </section>
  );
}
