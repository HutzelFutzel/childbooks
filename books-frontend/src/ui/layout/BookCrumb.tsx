"use client";

import { useEffect, useRef, useState } from "react";
import { CloudAlert, CloudCheck, Loader2 } from "lucide-react";
import { COVER_FRONT_ID } from "../../core/types";
import { currentIllustration } from "../../state/ai";
import { useProjectsStore } from "../../state/projectsStore";
import { useBlobUrl } from "../hooks/useBlobUrl";
import { cn } from "../lib/cn";

/**
 * The book's own front cover, the size of a postage stamp, in front of its
 * title in the trail: the app bar names *this* book, not "a project". Before
 * there is a cover it is a blank coral-edged board.
 */
export function CoverChip({ projectId }: { projectId: string }) {
  // Select just the cover's blob id, so edits elsewhere in the book don't
  // re-render the bar.
  const blobId = useProjectsStore((s) => {
    const project = s.projects.find((p) => p.id === projectId);
    return project ? currentIllustration(project, COVER_FRONT_ID)?.blobId : undefined;
  });
  const url = useBlobUrl(blobId, "thumb");
  return (
    <span
      aria-hidden
      className="relative hidden h-6 w-[18px] shrink-0 overflow-hidden rounded-[3px] rounded-l-[2px] bg-white shadow-[0_1px_2px_rgba(20,22,58,0.18),inset_2px_0_0_rgba(20,22,58,0.10)] ring-1 ring-ink-900/10 sm:block"
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="size-full object-cover" />
      ) : (
        <span className="absolute inset-y-0 left-0 w-[3px] bg-brand-600/70" />
      )}
    </span>
  );
}

type SaveView = "idle" | "saving" | "saved" | "failed";

/**
 * Quiet save state after the title. Saves shorter than a blink never show;
 * a longer one reads "Saving…", then "Saved" for a moment, which then folds
 * away to the bare cloud tick so the trail stays calm. A failed save stays
 * amber (the banner below explains it).
 */
export function SaveState({ projectId }: { projectId: string }) {
  const running = useProjectsStore((s) => s.savesRunning > 0);
  const failed = useProjectsStore((s) => s.saveFailedProjectId === projectId);
  const [view, setView] = useState<SaveView>("idle");
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    window.clearTimeout(timer.current);
    if (failed) {
      setView("failed");
      return;
    }
    if (running) {
      timer.current = window.setTimeout(() => setView("saving"), 450);
      return;
    }
    setView((v) => (v === "saving" || v === "failed" ? "saved" : v));
    timer.current = window.setTimeout(() => setView("idle"), 2200);
    return () => window.clearTimeout(timer.current);
  }, [running, failed]);

  const label = view === "saving" ? "Saving…" : view === "saved" ? "Saved" : view === "failed" ? "Not saved" : "";
  const Icon = view === "saving" ? Loader2 : view === "failed" ? CloudAlert : CloudCheck;

  return (
    <span
      role="status"
      aria-live="polite"
      className={cn(
        "ml-2 hidden shrink-0 items-center gap-1 font-display text-[12.5px] font-medium transition-colors duration-300 sm:inline-flex",
        view === "failed" ? "text-accent-700" : "text-ink-400",
      )}
      title={view === "idle" ? "All changes saved" : undefined}
    >
      <Icon aria-hidden className={cn("size-3.5", view === "saving" && "animate-spin")} />
      <span
        className={cn(
          "inline-block overflow-hidden whitespace-nowrap transition-[max-width,opacity] duration-500 ease-out",
          label ? "max-w-24 opacity-100" : "max-w-0 opacity-0",
        )}
      >
        {label}
      </span>
      {view === "idle" && <span className="sr-only">All changes saved</span>}
    </span>
  );
}
