"use client";

/**
 * "Does this look right?" on a picture that has just landed in front of the reader.
 *
 * A picture that goes wrong (somebody drawn twice, somebody missing) is seen on
 * the page, not in the chat, so the way to fix it is offered there too: one tap
 * selects the picture and puts the cursor in the composer, whose placeholder
 * shows what to type. "Looks good" sets it aside. Only a picture that arrived
 * while the pages were open asks, and only a redraw or the front cover: those
 * are the pictures the reader is waiting to judge, and the book's other pages
 * are not turned into a checklist.
 */
import { useEffect, useRef, useState } from "react";
import { Check, MessageSquareWarning } from "lucide-react";
import { COVER_FRONT_ID, type Project } from "../../../core/types";
import { getCursor } from "../../../core/versioning";
import { useJobsStore } from "../../../state/jobsStore";
import { cn } from "../../lib/cn";
import { useGuideT } from "../intl";

function versionCount(project: Project, unitId: string): number {
  return Object.keys(project.illustrations?.[unitId]?.nodes ?? {}).length;
}

function shownPicture(project: Project, unitId: string): string | null {
  const tree = project.illustrations?.[unitId];
  return tree ? (getCursor(tree).content.blobId ?? null) : null;
}

/**
 * The pictures waiting for the reader's look: each keyed by the picture shown, so stepping
 * back to an earlier version (or a newer one landing) never carries the question over.
 */
export function usePictureReview(project: Project) {
  const seen = useRef<{ projectId: string; counts: Map<string, number> } | null>(null);
  const [waiting, setWaiting] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    const unitIds = Object.keys(project.illustrations ?? {});
    const counts = new Map(unitIds.map((id) => [id, versionCount(project, id)] as const));
    const before = seen.current?.projectId === project.id ? seen.current.counts : null;
    seen.current = { projectId: project.id, counts };
    if (!before) {
      setWaiting(new Set());
      return;
    }
    const landed = unitIds.flatMap((id) => {
      const now = counts.get(id) ?? 0;
      // A picture the pages had never shown counts from nothing: its first version just landed.
      const was = before.get(id) ?? 0;
      if (now <= was || (now === 1 && id !== COVER_FRONT_ID)) return [];
      const blob = shownPicture(project, id);
      return blob ? [`${id}:${blob}`] : [];
    });
    if (landed.length > 0) setWaiting((prev) => new Set([...prev, ...landed]));
  }, [project]);

  return {
    waiting: (unitId: string): boolean => waiting.has(`${unitId}:${shownPicture(project, unitId) ?? ""}`),
    settle: (unitId: string): void =>
      setWaiting((prev) => {
        const next = new Set(prev);
        for (const key of prev) if (key.startsWith(`${unitId}:`)) next.delete(key);
        return next;
      }),
  };
}

export function PictureCheck({
  unitId,
  onFine,
  onWrong,
  className,
}: {
  unitId: string;
  onFine: () => void;
  onWrong: () => void;
  className?: string;
}) {
  const t = useGuideT("chrome");
  const drawing = useJobsStore((s) => s.activeUnitIds.has(unitId));
  if (drawing) return null;
  return (
    <div
      role="group"
      aria-label={t("pictureCheck")}
      className={cn(
        "flex items-center gap-1 rounded-full bg-white/95 py-1 pr-1 pl-3 text-xs font-medium text-ink-800 shadow-soft ring-1 ring-ink-900/10",
        className,
      )}
    >
      <span className="mr-1 whitespace-nowrap">{t("pictureCheck")}</span>
      <button
        type="button"
        onClick={onFine}
        className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-ink-600 transition hover:bg-ink-50 hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-500"
      >
        <Check className="size-3.5" aria-hidden />
        {t("pictureCheckYes")}
      </button>
      <button
        type="button"
        onClick={onWrong}
        className="inline-flex h-7 items-center gap-1 rounded-full bg-ink-900 px-2.5 text-white transition hover:bg-ink-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-500"
      >
        <MessageSquareWarning className="size-3.5" aria-hidden />
        {t("pictureCheckFix")}
      </button>
    </div>
  );
}
