"use client";

/**
 * Tell the reader when a new picture lands somewhere they are not looking.
 *
 * A picture that lands on the spread in view plays its reveal in its frame
 * (`ArtSlot`); one that lands elsewhere is told with a small toast that shows
 * it and offers to go there. Several landing close together are one toast.
 * The book is never turned for the reader.
 */
import { useEffect, useRef } from "react";
import { pageNumberOf } from "../../../core/book/pageRefs";
import { unitNeedsArtwork } from "../../../core/book/pageCompletion";
import { illustrationUnits } from "../../../core/book/units";
import { authoringOf } from "../../../core/guide/projectState";
import { COVER_BACK_ID, COVER_FRONT_ID, type Project } from "../../../core/types";
import { getCursor } from "../../../core/versioning";
import { useJobsStore } from "../../../state/jobsStore";
import { useBlobUrl } from "../../hooks/useBlobUrl";
import { toast } from "../../lib/notify";
import { useGuideT } from "../intl";

/** Arrivals this close together are told as one. */
const BUNDLE_MS = 1_500;
/** How long the toast stays up to read and tap (a lifetime, not a motion). */
const TOAST_MS = 6_000;

function artBlobId(project: Project, unitId: string): string | undefined {
  const tree = project.illustrations?.[unitId];
  return tree ? getCursor(tree).content.blobId : undefined;
}

/** Pages and covers still waiting for their first picture from a running job. */
function awaitedUnits(project: Project, progress: ReturnType<typeof useJobsStore.getState>["unitProgress"]): Set<string> {
  const phase = authoringOf(project).drawBook?.phase;
  const running = phase === "cast" || phase === "pages";
  const out = new Set<string>();
  for (const unit of illustrationUnits(project)) {
    if (artBlobId(project, unit.id)) continue;
    if (progress[unit.id] || (running && unitNeedsArtwork(unit))) out.add(unit.id);
  }
  return out;
}

export function useArrivalToasts({
  project,
  inView,
  onShow,
}: {
  project: Project;
  /** Units on the spread in front of the reader: their arrival is seen, not told. */
  inView: readonly string[];
  /** Bring a unit into view. */
  onShow: (unitId: string) => void;
}): void {
  const t = useGuideT("chrome");
  const progress = useJobsStore((s) => s.unitProgress);
  const awaited = useRef<Set<string> | null>(null);
  const pending = useRef<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ project, inView, onShow, t });
  latest.current = { project, inView, onShow, t };

  useEffect(() => {
    const now = awaitedUnits(project, progress);
    const before = awaited.current;
    awaited.current = now;
    if (!before) return;
    const arrived = [...before].filter((id) => !now.has(id) && artBlobId(project, id));
    if (arrived.length === 0) return;
    pending.current.push(...arrived);
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      const { project: live, inView: seen, onShow: show, t: say } = latest.current;
      const unseen = pending.current.filter((id) => !seen.includes(id));
      pending.current = [];
      if (unseen.length === 0) return;
      const first = unseen
        .slice()
        .sort((a, b) => (pageNumberOf(live, a) ?? (a === COVER_FRONT_ID ? 0 : 1e6)) - (pageNumberOf(live, b) ?? (b === COVER_FRONT_ID ? 0 : 1e6)))[0]!;
      const title =
        unseen.length > 1
          ? say("picturesArrived", { count: unseen.length })
          : first === COVER_FRONT_ID || first === COVER_BACK_ID
            ? say("coverReady")
            : say("pageReady", { n: pageNumberOf(live, first) ?? "" });
      toast(title, {
        icon: <ArrivalThumb blobId={artBlobId(live, first)} />,
        duration: TOAST_MS,
        action: { label: say("showArrived"), onClick: () => show(first) },
      });
    }, BUNDLE_MS);
  }, [project, progress]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
}

function ArrivalThumb({ blobId }: { blobId?: string }) {
  const url = useBlobUrl(blobId, "thumb");
  return (
    <span className="block size-6 shrink-0 overflow-hidden rounded bg-[#f4efe6] ring-1 ring-ink-900/10">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url ? <img src={url} alt="" className="size-full object-cover" /> : null}
    </span>
  );
}
