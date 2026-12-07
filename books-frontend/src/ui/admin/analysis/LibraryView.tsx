"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, BookOpen, Bug, FolderDown, Loader2, RefreshCw, Search } from "lucide-react";
import { useAdminAssetDownload } from "../../../state/adminAssetDownloadStore";
import { useAdminDebugExport } from "../../../state/adminDebugExportStore";
import { Button } from "../../components/Button";
import { Input } from "../../components/Input";
import { CardHeader, CardTitle } from "../../components/Card";
import { useAdminAccess } from "../../../state/adminAccessStore";
import { useAdminLibrary, targetOfRow } from "../../../state/adminLibraryStore";
import { useAdminProjects } from "../../../state/adminProjectsStore";
import type { LibraryRow } from "../../../core/analytics/library";
import { BookStateBadge } from "./BookStateBadge";
import { ProjectIdChip } from "./ProjectIdChip";
import { fmtDateTime, fmtNumber, fmtRelative } from "./format";

function matches(row: LibraryRow, term: string): boolean {
  return (
    (row.title ?? "").toLowerCase().includes(term) ||
    (row.owner.email ?? "").toLowerCase().includes(term) ||
    (row.owner.name ?? "").toLowerCase().includes(term) ||
    row.uid.toLowerCase().includes(term) ||
    row.projectId.toLowerCase().includes(term)
  );
}

/**
 * Every book anyone has made, newest activity first — not limited to a date range.
 *
 * The other views on this page answer "how is the business doing" over a window.
 * This one answers "show me this person's books" or "what is being made right
 * now", so it pages through everything and follows the pinned user. It lists only
 * what the server already knows about each book; opening one reads the book itself,
 * which is a separate, permission-gated and logged step.
 */
export function LibraryView() {
  const uid = useAdminProjects((s) => s.uid);
  const openCosts = useAdminProjects((s) => s.openDetail);
  const canReadBook = useAdminAccess((s) => s.canRead("analysis.users.pii"));
  const openDebugExport = useAdminDebugExport((s) => s.open);
  const openAssets = useAdminAssetDownload((s) => s.open);

  const rows = useAdminLibrary((s) => s.rows);
  const nextCursor = useAdminLibrary((s) => s.nextCursor);
  const loading = useAdminLibrary((s) => s.loading);
  const loadingMore = useAdminLibrary((s) => s.loadingMore);
  const loaded = useAdminLibrary((s) => s.loaded);
  const error = useAdminLibrary((s) => s.error);
  const refresh = useAdminLibrary((s) => s.refresh);
  const loadMore = useAdminLibrary((s) => s.loadMore);
  const openBook = useAdminLibrary((s) => s.openBook);

  const [search, setSearch] = useState("");
  const [hideDeleted, setHideDeleted] = useState(false);

  useEffect(() => {
    void refresh(uid);
  }, [uid, refresh]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rows.filter((row) => (!hideDeleted || !row.deletedAt) && (!term || matches(row, term)));
  }, [rows, search, hideDeleted]);

  // Opening reads the book, so it needs the personal-data grant. Without it the
  // row still goes somewhere useful: the economics view of the same book.
  const open = (row: LibraryRow) => {
    if (canReadBook) void openBook(targetOfRow(row));
    else void openCosts(row.key);
  };

  const filtered = search.trim() !== "" || hideDeleted;

  return (
    <div className="rounded-2xl bg-white ring-1 ring-ink-100 shadow-soft">
      <CardHeader className="flex flex-wrap items-center justify-between gap-3 py-3.5">
        <CardTitle className="text-sm">
          Library{" "}
          <span className="font-normal text-ink-400">
            ({fmtNumber(visible.length)}
            {nextCursor ? "+" : ""}
            {filtered && rows.length !== visible.length ? ` of ${fmtNumber(rows.length)} loaded` : ""})
          </span>
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-300" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Title, owner or id"
              className="h-9 w-56 pl-8 text-sm"
            />
          </div>
          {/* A plain checkbox, not <Toggle>: that renders as static text for a
              read-only admin, and a view filter is not a write. */}
          <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-500">
            <input
              type="checkbox"
              checked={hideDeleted}
              onChange={(e) => setHideDeleted(e.target.checked)}
              className="size-4 rounded border-ink-300 accent-brand-600"
            />
            Hide deleted
          </label>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />}
            onClick={() => void refresh(uid)}
            disabled={loading}
          >
            Refresh
          </Button>
        </div>
      </CardHeader>

      {error && (
        <div className="mx-4 mb-3 flex items-center gap-2 rounded-xl bg-danger-50 px-4 py-3 text-sm text-danger-700 ring-1 ring-danger-100">
          <AlertTriangle className="size-4 shrink-0" />
          {error}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-ink-100 text-left text-xs font-medium text-ink-500">
              <th className="px-4 py-2.5">Book</th>
              <th className="px-4 py-2.5">Owner</th>
              <th className="px-4 py-2.5" title="Draft until the book is paid for, then ready">
                Status
              </th>
              <th className="px-4 py-2.5">Stage</th>
              <th className="px-4 py-2.5 text-right" title="Pages with a picture, of all pages">
                Pictures
              </th>
              <th className="px-4 py-2.5">Started</th>
              <th className="px-4 py-2.5">Last active</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody className={loading ? "opacity-50" : ""}>
            {visible.map((row) => (
              <tr
                key={row.key}
                onClick={() => open(row)}
                className="cursor-pointer border-b border-ink-50 last:border-0 hover:bg-ink-50/40"
              >
                <td className="px-4 py-2.5">
                  <div className="font-medium text-ink-800">{row.title || "Untitled"}</div>
                  <div className="text-[11px] text-ink-400">Book #{row.seq}</div>
                  <ProjectIdChip projectId={row.projectId} />
                </td>
                <td className="px-4 py-2.5">
                  <div className="text-ink-700">{row.owner.email ?? row.owner.name ?? "Guest"}</div>
                  <button
                    type="button"
                    title="Show only this person's books"
                    onClick={(e) => {
                      e.stopPropagation();
                      // Set directly: `setQuery` would also reload the economics report.
                      useAdminProjects.setState({ uid: row.uid });
                    }}
                    className="font-mono text-[11px] text-ink-400 hover:text-brand-600"
                  >
                    {row.uid.slice(0, 10)}…
                  </button>
                </td>
                <td className="px-4 py-2.5">
                  <BookStateBadge ordered={row.ordered} orderedAt={row.orderedAt} />
                </td>
                <td className="px-4 py-2.5 text-ink-600">{row.stage ?? "—"}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-ink-700">
                  {fmtNumber(row.illustrated)} / {fmtNumber(row.pages)}
                </td>
                <td className="px-4 py-2.5 text-ink-600">{fmtDateTime(row.createdAt)}</td>
                <td className="px-4 py-2.5 text-ink-600" title={fmtDateTime(row.lastActionAt)}>
                  <div>{fmtRelative(row.lastActionAt)}</div>
                  {row.deletedAt && (
                    <span
                      className="mt-0.5 inline-block rounded-full bg-accent-50 px-2 py-0.5 text-[10px] font-medium text-accent-700 ring-1 ring-inset ring-accent-100"
                      title={`Deleted by its owner ${fmtDateTime(row.deletedAt)}. Open it to confirm.`}
                    >
                      Deleted
                    </span>
                  )}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <div className="flex flex-col items-end gap-1.5">
                    <span className="inline-flex items-center gap-1 text-xs text-brand-600">
                      <BookOpen className="size-3.5" />
                      {canReadBook ? "Open" : "Costs"}
                    </span>
                    {canReadBook && (
                      <button
                        type="button"
                        title="Everything about this book (chat, logs, jobs, assets, orders) as one file to paste into an AI"
                        onClick={(e) => {
                          // The row opens the book; this opens the export instead.
                          e.stopPropagation();
                          openDebugExport({ key: row.key, title: row.title || null });
                        }}
                        className="inline-flex items-center gap-1 rounded text-xs text-ink-500 hover:text-brand-600"
                      >
                        <Bug className="size-3.5" />
                        Debug
                      </button>
                    )}
                    {canReadBook && (
                      <button
                        type="button"
                        title="Pick this book's pictures, portraits, uploads and print files and download them as one ZIP"
                        onClick={(e) => {
                          e.stopPropagation();
                          openAssets({ key: row.key, title: row.title || null });
                        }}
                        className="inline-flex items-center gap-1 rounded text-xs text-ink-500 hover:text-brand-600"
                      >
                        <FolderDown className="size-3.5" />
                        Assets
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!loaded && loading && (
        <div className="flex items-center justify-center py-12 text-ink-400">
          <Loader2 className="size-5 animate-spin" />
        </div>
      )}
      {loaded && visible.length === 0 && (
        <p className="px-4 py-10 text-center text-sm text-ink-400">
          {rows.length === 0
            ? uid
              ? "This person has no books on record."
              : "No books on record yet."
            : "No loaded book matches. Load more, or clear the filters."}
        </p>
      )}

      {nextCursor && (
        <div className="flex justify-center border-t border-ink-100 px-4 py-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadMore(uid)}
            disabled={loadingMore}
            leftIcon={loadingMore ? <Loader2 className="size-4 animate-spin" /> : undefined}
          >
            Load more
          </Button>
        </div>
      )}
    </div>
  );
}
