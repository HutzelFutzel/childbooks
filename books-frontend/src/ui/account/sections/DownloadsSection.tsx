"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Download, Globe, Loader2, Monitor, Tablet } from "lucide-react";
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
import { notify } from "../../lib/notify";
import { Chip, EmptyPage, LoadingLine, PaperCard, formatDay, formatMoment } from "../parts";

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
    <ul className="grid gap-4 lg:grid-cols-2">
      {downloads.map((d) => (
        <DownloadCard key={d.id} download={d} />
      ))}
    </ul>
  );
}

/** Soft cover colours, picked from the title so a book keeps its colour. */
const COVERS = [
  "from-brand-300 to-brand-500",
  "from-magic-300 to-magic-500",
  "from-accent-200 to-accent-400",
  "from-emerald-200 to-emerald-400",
  "from-sky-200 to-sky-400",
];

function coverFor(title: string): string {
  let h = 0;
  for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COVERS[h % COVERS.length];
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
    <PaperCard as="li" className="flex flex-col p-5">
      <div className="flex gap-4">
        <div
          aria-hidden
          className={cn(
            "relative flex h-24 w-[4.5rem] shrink-0 items-end overflow-hidden rounded-[3px_10px_10px_3px] bg-gradient-to-br p-2 shadow-[0_10px_20px_-12px_rgba(20,22,58,0.5)]",
            coverFor(title),
          )}
        >
          <span className="absolute inset-y-0 left-0 w-1.5 bg-black/10" />
          <span className="line-clamp-3 font-editorial text-[10px] leading-tight font-semibold text-white">{title}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="line-clamp-2 font-editorial text-lg leading-snug font-semibold text-ink-900">{title}</p>
            {isNew && <Chip tone="brand">New</Chip>}
          </div>
          <p className="mt-1 text-xs text-ink-500">{TYPE_LABEL[download.type] ?? "Download"}</p>
          <p className="mt-0.5 text-xs text-ink-500">Bought {formatDay(download.purchasedAt)}</p>
          <p className="mt-0.5 text-xs text-ink-500">
            Downloaded {download.downloadCount} {download.downloadCount === 1 ? "time" : "times"}
            {download.lastDownloadedAt ? ` · last ${formatDay(download.lastDownloadedAt)}` : ""}
          </p>
        </div>
      </div>

      <Button className="mt-5 w-full" leftIcon={<Download className="size-4" />} loading={busy} onClick={() => void start()}>
        Download
      </Button>

      <div className="mt-4 border-t border-ink-100 pt-3">
        <button
          type="button"
          aria-expanded={showHistory}
          onClick={() => void toggleHistory()}
          className="flex w-full items-center justify-between rounded-md text-sm font-medium text-ink-500 outline-none hover:text-ink-800 focus-visible:ring-2 focus-visible:ring-brand-400/40"
        >
          <span>Download history</span>
          <ChevronDown className={cn("size-4 transition-transform duration-300", showHistory && "rotate-180")} />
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
                      {/Mobile|Android|iPhone|iPad/i.test(e.userAgent ?? "") ? (
                        <Tablet className="size-3.5" />
                      ) : (
                        <Monitor className="size-3.5" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="font-medium text-ink-700">{formatMoment(e.at)}</p>
                      {e.ip && (
                        <p className="flex items-center gap-1 text-ink-500">
                          <Globe className="size-3" /> {e.ip}
                        </p>
                      )}
                      {e.userAgent && <p className="truncate text-ink-400">{e.userAgent}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-xs text-ink-500">No downloads recorded yet.</p>
            )}
          </div>
        )}
      </div>
    </PaperCard>
  );
}
