"use client";

/**
 * Edit mode's page card: one panel, docked beside the book, for every change to
 * the page in front of you. It says which page (a switch when two pages face
 * each other) and what about it, as tabs: the page itself (words, what happens,
 * who is there, its picture), its layout, and its paper color. A picture sheet
 * opened from the canvas (crop, effects, versions) takes the panel over and its
 * close brings the tabs back.
 *
 * Motion (docs/MOTION.md, presence only): the paper chips behind the chosen
 * page and tab glide to their new place; the content rises 8px and fades in.
 * When a change asked for in the chat lands on this page, a violet note says so
 * and the fields refresh, after the change has played on the page itself.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Droplet, FileText, Layers, Sparkles, X } from "lucide-react";
import { COVER_BACK_ID, COVER_FRONT_ID } from "../../core/types";
import { pageNumberOf } from "../../core/book/pageRefs";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { cn } from "../lib/cn";
import { segmentItem, segmentTrack } from "../layout/chrome";
import { DURATION, GSAP_EASE, GSAP_EASE_EXIT } from "../guide/motion";
import { useEditStage } from "../../state/editStage";
import { ElementPanel, type ArrangePageRef } from "./ElementPanel";
import { PageColorControl } from "./PageColorControl";
import { useStudio } from "./StudioContext";
import { useStudioPanelStore, type StudioToolPanel } from "./studioPanelStore";

/** The raised paper chip that glides behind the chosen page and tab (the segment thumb of layout/chrome, movable). */
const CHIP =
  "absolute inset-y-0.5 left-0 rounded-full bg-white shadow-[0_1px_2px_rgba(20,22,58,0.10),0_0_0_1px_rgba(20,22,58,0.07)]";

type EditTab = "page" | "layout" | "color";

const TABS: { id: EditTab; label: string; panel: StudioToolPanel; icon: typeof FileText }[] = [
  { id: "page", label: "Page", panel: "page", icon: FileText },
  { id: "layout", label: "Layers", panel: "layers", icon: Layers },
  { id: "color", label: "Background", panel: "color", icon: Droplet },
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

  // A change asked for in the chat landed on this page: the card says so while its fields refresh,
  // so what the chat did and what the card shows are plainly the same thing.
  const [fromChat, setFromChat] = useState(0);
  const pageNow = useRef(activePageId);
  pageNow.current = activePageId;
  useEffect(
    () =>
      useEditStage.subscribe((state, previous) => {
        if (state.queue.length <= previous.queue.length) return;
        const play = state.queue[state.queue.length - 1];
        const here = pageNow.current;
        // An undo or a redo (here or in the chat) plays on the page as a rewind; only new changes are "from the chat".
        if (!play || play.settleOnly || play.direction === "rewind" || !here) return;
        if (play.events.some((event) => event.units.includes(here))) setFromChat((n) => n + 1);
      }),
    [],
  );
  const chatNote = useRef<HTMLParagraphElement>(null);
  useGSAP(
    () => {
      const note = chatNote.current;
      if (!fromChat || !note) return;
      const reduce = prefersReducedMotion();
      const tl = gsap.timeline();
      // After the change has played on the page (sweep, change), the card follows.
      tl.fromTo(note, { opacity: 0, y: reduce ? 0 : 4 }, { opacity: 1, y: 0, duration: DURATION.base, ease: GSAP_EASE, delay: reduce ? 0 : DURATION.slow })
        .to(note, { opacity: 0, duration: DURATION.base, ease: GSAP_EASE_EXIT }, `+=${DURATION.settle * 2}`);
      if (body.current) {
        tl.fromTo(
          body.current,
          { opacity: 0.35 },
          { opacity: 1, duration: DURATION.slow, ease: GSAP_EASE, clearProps: "opacity" },
          reduce ? 0 : DURATION.slow,
        );
      }
    },
    { dependencies: [fromChat], scope: root },
  );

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
      <header className="shrink-0 border-b border-ink-900/6 px-4 pt-4 pb-3">
        <div className="flex min-h-8 items-center justify-between gap-2">
          {arrangePages.length > 1 ? (
            <div role="radiogroup" aria-label="Which page" data-track className={segmentTrack}>
              <span ref={pageThumb} aria-hidden className={cn(CHIP, "w-0 opacity-0")} />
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
            <p className="font-display text-lg font-medium tracking-[-0.01em] text-ink-900">{pageName(activePageId)}</p>
          )}
          {fromChat > 0 && (
          <p
            key={fromChat}
            ref={chatNote}
            role="status"
            className="ml-auto flex shrink-0 items-center gap-1 rounded-full bg-magic-50 px-2.5 py-1 text-xs font-medium text-magic-700 opacity-0"
          >
            <Sparkles className="size-3" aria-hidden />
            Changed in the chat
          </p>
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
        <div role="tablist" aria-label="Page tools" data-track className={cn(segmentTrack, "mt-3 flex w-full")}>
          <span ref={tabLine} aria-hidden className={cn(CHIP, "w-0 opacity-0")} />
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
                className={cn(segmentItem, "flex-1 justify-center", on ? "text-ink-900" : "text-ink-500 hover:text-ink-800")}
              >
                <Icon className={cn("relative size-3.5", on ? "text-brand-600" : "text-ink-400")} aria-hidden />
                <span className="relative">{item.label}</span>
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
