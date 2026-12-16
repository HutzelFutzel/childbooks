"use client";

/**
 * Edit mode: the same book, now directly editable (text, crop, layout), with
 * its page card beside it. A picture change is still typed in the composer,
 * which docks on the book, so the Studio's own instruction field is switched
 * off here. On a wide window the conversation stays beside it; otherwise it is
 * one tap away as an overlay. The Preview | Edit switch is the way out, as it
 * is the way in, and it sits on the same book bar in both.
 */
import { LanguageWritingPill } from "./languages/LanguageWriting";
import { useEffect } from "react";
import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2, MessageCircle, X } from "lucide-react";
import type { Project } from "../../../core/types";
import { useStudio } from "../../studio/StudioContext";
import { useStudioPanelStore } from "../../studio/studioPanelStore";
import { useGuideT } from "../intl";
import { fadeFast } from "../motion";
import { EditStage } from "../edit/EditStage";
import { BusyPill } from "./BusyPill";
import { ModeSwitch } from "./ModeSwitch";
import { sameTarget } from "../../../core/guide/target";
import { useChatStudio } from "../../../state/chatStudio";
import { cn } from "../../lib/cn";
import { bookBarSurface } from "../../layout/chrome";
import { dispIndexOf, unitTarget } from "./units";

const BookCanvas = dynamic(
  () => import("../../studio/BookCanvas").then((m) => m.BookCanvas),
  {
    ssr: false,
    loading: () => (
      <div
        className="flex h-full flex-1 flex-col items-center justify-center gap-3 text-ink-500"
        role="status"
        aria-live="polite"
      >
        <Loader2 className="size-6 animate-spin text-brand-400" />
        <p className="text-sm font-medium">Loading page editor…</p>
      </div>
    ),
  },
);

export function PageFocus({
  project,
  unitId,
  onLeave,
  composer,
  conversation,
  overlayOpen,
  onOverlay,
  showConversationToggle,
}: {
  project: Project;
  unitId: string | null;
  onLeave: () => void;
  /** The composer, docked under the book. */
  composer: React.ReactNode;
  /** The transcript, shown as an overlay when the chat column is hidden. */
  conversation: React.ReactNode;
  overlayOpen: boolean;
  onOverlay: (open: boolean) => void;
  showConversationToggle: boolean;
}) {
  const t = useGuideT("chrome");
  const { displays, setEditingDisp, editingDispId, selection } = useStudio();
  const setChip = useChatStudio((st) => st.setChip);
  const open = displays.find((d) => d.id === editingDispId) ?? displays[Math.max(0, dispIndexOf(displays, unitId ?? ""))];
  const setInstructionsOff = useStudioPanelStore((s) => s.setInstructionsOff);

  useEffect(() => {
    setInstructionsOff(true);
    return () => setInstructionsOff(false);
  }, [setInstructionsOff]);

  useEffect(() => {
    if (!unitId) return;
    const index = dispIndexOf(displays, unitId);
    if (index >= 0) setEditingDisp(displays[index]!.id);
    // Only when the page asked for changes, not on every display rebuild.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unitId]);

  // The page being worked on is the one a typed change is about: the composer's reference follows it.
  const selectedPage = selection.kind !== "none" && "pageId" in selection ? selection.pageId : null;
  useEffect(() => {
    if (!selectedPage) return;
    const target = unitTarget(project, selectedPage);
    if (!sameTarget(useChatStudio.getState().chip, target)) setChip(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the selected page only
  }, [selectedPage]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Escape belongs to an open dialog first (the shortcuts sheet, a confirmation): it closes that, not Edit.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (overlayOpen) onOverlay(false);
      else if (!(document.activeElement as HTMLElement | null)?.isContentEditable) onLeave();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overlayOpen, onOverlay, onLeave]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-project={project.id}>
      <div className={cn("flex h-12 shrink-0 items-center justify-between gap-2 px-2.5 sm:px-3.5", bookBarSurface)}>
        <div className="flex min-w-0 items-center gap-2">
          {showConversationToggle && (
            <>
              <button
                type="button"
                onClick={() => onOverlay(!overlayOpen)}
                aria-pressed={overlayOpen}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full px-3 font-display text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink-900 pointer-coarse:h-11",
                  overlayOpen
                    ? "bg-ink-900 text-white"
                    : "bg-ink-900/[0.05] text-ink-700 ring-1 ring-inset ring-ink-900/[0.07] hover:text-ink-900",
                )}
              >
                <MessageCircle className="size-3.5" aria-hidden />
                <span className="max-sm:sr-only">{t("conversation")}</span>
              </button>
              <span aria-hidden className="h-4 w-px shrink-0 bg-ink-900/12" />
            </>
          )}
          <p className="flex min-w-0 items-baseline gap-1.5 font-display text-sm font-medium tracking-[-0.005em]">
            <span className="text-ink-900">{t("modeEdit")}</span>
            {open?.label && <span className="truncate text-ink-500">· {open.label}</span>}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <LanguageWritingPill project={project} className="max-sm:hidden" />
          <BusyPill project={project} className="max-sm:hidden" />
          <ModeSwitch mode="edit" onChange={(next) => next === "preview" && onLeave()} />
        </div>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <BookCanvas />
        {/* A change asked for in the chat plays on the page here too, as it does in Preview. */}
        <EditStage />
        <AnimatePresence>
          {overlayOpen && (
            <motion.aside
              initial={{ opacity: 0, x: -16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={fadeFast}
              className="absolute inset-y-3 left-3 z-30 flex w-[min(26rem,calc(100%-1.5rem))] flex-col overflow-hidden rounded-2xl bg-canvas/95 shadow-lifted ring-1 ring-ink-900/5 backdrop-blur"
            >
              <button
                type="button"
                onClick={() => onOverlay(false)}
                aria-label={t("closeConversation")}
                className="absolute top-2 right-2 z-10 flex size-8 items-center justify-center rounded-full text-ink-500 transition hover:bg-ink-100 hover:text-ink-900"
              >
                <X className="size-4" />
              </button>
              {conversation}
            </motion.aside>
          )}
        </AnimatePresence>
      </div>
      {composer && (
        <div className="mx-auto w-full max-w-2xl shrink-0 px-4 pt-2 pb-4">
          {composer}
        </div>
      )}
    </div>
  );
}
