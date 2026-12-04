"use client";

import { useEffect, useState } from "react";
import {
  ChevronDown,
  Download,
  Globe,
  Loader2,
  Monitor,
  Tablet,
} from "lucide-react";
import {
  fetchDownloadEvents,
  fetchDownloadLink,
  markDownloadsSeen,
  type DownloadEntitlement,
  type DownloadEvent,
} from "../../../platform/downloads";
import { useDownloadsStore } from "../../../state/downloadsStore";
import { Button } from "../../components/Button";
import { cn } from "../../lib/cn";
import { BookCover } from "../../components/BookCover";
import { CoverArt } from "../../library/CoverArt";
import { LinenCover } from "../../library/LinenCover";
import { clothFor, projectFormat } from "../../library/libraryLayout";
import { useProjectsStore } from "../../../state/projectsStore";
import { notify } from "../../lib/notify";
import {
  Chip,
  EmptyPage,
  LoadingLine,
  PaperCard,
  formatDay,
  formatMoment,
} from "../parts";

const TYPE_LABEL: Record<string, string> = {
  ebook: "Digital edition · PDF",
};

/** Digital editions, each shown as a small book with its own download history. */
export function DownloadsSection() {
  const downloads = useDownloadsStore((s) => s.downloads);
  const loading = useDownloadsStore((s) => s.loading);

  // Looking at the list clears the "new" badge (the backend stamps seenAt).
  useEffect(() => {
    void markDownloadsSeen();
  }, []);

  if (loading) return <LoadingLine>Loading your downloads…</LoadingLine>;
  if (downloads.length === 0) {
    return (
      <EmptyPage
        icon={<Download className="size-6" />}
        title="No downloads yet"
        note="Buy the digital edition of a book and it'll wait for you here, on any device."
      />
    );
  }
  return (
    <ul className="grid gap-5 sm:grid-cols-2">
      {downloads.map((d) => (
        <DownloadCard key={d.id} download={d} />
      ))}
    </ul>
  );
}

/**
 * The book as it stands in the library: its real cover when the project can be
 * loaded on this device, else the library's cloth binding with the title in foil.
 */
function DownloadCover({
  download,
  title,
}: {
  download: DownloadEntitlement;
  title: string;
}) {
  const project = useProjectsStore(
    (s) => s.projects.find((p) => p.id === download.projectId) ?? null,
  );
  const loadSingleProject = useProjectsStore((s) => s.loadSingleProject);

  useEffect(() => {
    if (project || !download.projectId) return;
    // Best effort: a book deleted since, or made on another device and not
    // synced, simply keeps the cloth cover.
    loadSingleProject(download.projectId).catch(() => {});
  }, [download.projectId, loadSingleProject, project]);

  const format = project ? projectFormat(project) : "square";
  const tone = clothFor(download.projectId || download.id);
  return (
    <BookCover
      format={format}
      sizes="200px"
      media={
        project ? (
          <CoverArt project={project} format={format} />
        ) : (
          <LinenCover
            title={title}
            format={format}
            cloth={tone.cloth}
            foil={tone.foil}
          />
        )
      }
    />
  );
}

function DownloadCard({ download }: { download: DownloadEntitlement }) {
  const [busy, setBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [events, setEvents] = useState<DownloadEvent[] | null>(null);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const isNew = download.seenAt == null;
  const title = download.title || "Your book";

  const start = async () => {
    // Open a tab synchronously so the async link fetch isn't blocked as a popup.
    const win = window.open("", "_blank");
    setBusy(true);
    try {
      const url = await fetchDownloadLink(download.id);
      if (win) win.location.href = url;
      else window.location.href = url;
    } catch (err) {
      win?.close();
      notify.error(err);
    } finally {
      setBusy(false);
    }
  };

  const toggleHistory = async () => {
    const next = !showHistory;
    setShowHistory(next);
    if (next && events === null && !loadingEvents) {
      setLoadingEvents(true);
      try {
        setEvents(await fetchDownloadEvents(download.id));
      } finally {
        setLoadingEvents(false);
      }
    }
  };

  return (
    <PaperCard as="li" className="flex flex-col overflow-hidden">
      <div className="relative flex items-end justify-center bg-[#f6f1e8] px-8 pt-8 pb-6">
        {isNew && (
          <Chip tone="brand" className="absolute top-4 right-4">
            New
          </Chip>
        )}
        <div className="w-[52%] max-w-[11rem]">
          <DownloadCover download={download} title={title} />
        </div>
        <span
          aria-hidden
          className="absolute inset-x-6 bottom-5 h-px bg-[#e2d7c3]"
        />
      </div>
      <div className="flex flex-1 flex-col px-5 pt-5 pb-5">
        <p className="line-clamp-2 font-editorial text-xl leading-snug font-semibold text-ink-900">
          {title}
        </p>
        <p className="mt-1 text-sm text-ink-500">
          {TYPE_LABEL[download.type] ?? "Download"} · bought{" "}
          {formatDay(download.purchasedAt)}
        </p>
        <p className="mt-0.5 text-xs text-ink-500">
          Downloaded {download.downloadCount}{" "}
          {download.downloadCount === 1 ? "time" : "times"}
          {download.lastDownloadedAt
            ? ` · last ${formatDay(download.lastDownloadedAt)}`
            : ""}
        </p>
        <div className="mt-auto pt-5">
          <Button
            className="w-full"
            leftIcon={<Download className="size-4" />}
            loading={busy}
            onClick={() => void start()}
          >
            Download
          </Button>
        </div>

        <div className="mt-4 border-t border-ink-100 pt-3">
          <button
            type="button"
            aria-expanded={showHistory}
            onClick={() => void toggleHistory()}
            className="flex w-full items-center justify-between rounded-md text-sm font-medium text-ink-500 outline-none hover:text-ink-800 focus-visible:ring-2 focus-visible:ring-brand-400/40"
          >
            <span>Download history</span>
            <ChevronDown
              className={cn(
                "size-4 transition-transform duration-300",
                showHistory && "rotate-180",
              )}
            />
          </button>
          {showHistory && (
            <div className="mt-3">
              {loadingEvents ? (
                <p className="flex items-center gap-2 text-xs text-ink-500">
                  <Loader2 className="size-3.5 animate-spin" /> Loading history…
                </p>
              ) : events && events.length > 0 ? (
                <ol className="space-y-3">
                  {events.map((e, i) => (
                    <li key={i} className="flex items-start gap-3 text-xs">
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-ink-50 text-ink-500">
                        {/Mobile|Android|iPhone|iPad/i.test(
                          e.userAgent ?? "",
                        ) ? (
                          <Tablet className="size-3.5" />
                        ) : (
                          <Monitor className="size-3.5" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="font-medium text-ink-700">
                          {formatMoment(e.at)}
                        </p>
                        {e.ip && (
                          <p className="flex items-center gap-1 text-ink-500">
                            <Globe className="size-3" /> {e.ip}
                          </p>
                        )}
                        {e.userAgent && (
                          <p className="truncate text-ink-400">{e.userAgent}</p>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-ink-500">
                  No downloads recorded yet.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </PaperCard>
  );
}
