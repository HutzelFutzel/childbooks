"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { AlertTriangle, Bug, FolderDown, ImageOff, Loader2, ShieldCheck, Wallet } from "lucide-react";
import { Modal } from "../../components/Modal";
import { Button } from "../../components/Button";
import { Tabs } from "../../components/Tabs";
import { useAdminLibrary, loadBookPicture } from "../../../state/adminLibraryStore";
import { useAdminProjects } from "../../../state/adminProjectsStore";
import { useAdminDebugExport } from "../../../state/adminDebugExportStore";
import { useAdminAssetDownload } from "../../../state/adminAssetDownloadStore";
import type { BookPreview, BookPreviewPage, BookPreviewPerson } from "../../../core/analytics/library";
import { BookStateBadge } from "./BookStateBadge";
import { ProjectIdChip } from "./ProjectIdChip";
import { fmtDateTime, fmtRelative } from "./format";

// The page renderer is heavy (canvas, fonts) and only needed once a book is open.
const AdminBookViewer = dynamic(() => import("./AdminBookViewer"), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center py-16 text-ink-400">
      <Loader2 className="size-6 animate-spin" />
    </div>
  ),
});

type BookMode = "book" | "list";
const MODES: { id: BookMode; label: string }[] = [
  { id: "book", label: "Book" },
  { id: "list", label: "Page list" },
];

/**
 * A picture of one book, loaded only once it scrolls into view.
 *
 * Pictures come through the admin's authenticated session (an <img> cannot send
 * the auth header), so each one is a request. A twenty-page book would otherwise
 * ask for everything up front; this asks for what is on screen.
 */
function BookPicture({
  bookKey,
  blobId,
  size,
  alt,
  className = "",
}: {
  bookKey: string;
  blobId: string | null | undefined;
  size: "web" | "thumb";
  alt: string;
  className?: string;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const node = holder.current;
    if (!node || visible) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || !blobId) return;
    let live = true;
    setFailed(false);
    loadBookPicture(bookKey, blobId, size)
      .then((next) => live && setUrl(next))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [visible, bookKey, blobId, size]);

  return (
    <div ref={holder} className={`relative overflow-hidden bg-ink-50 ${className}`}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- an object URL for an authenticated fetch
        <img src={url} alt={alt} className="size-full object-contain" />
      ) : (
        <div className="flex size-full flex-col items-center justify-center gap-1 text-[11px] text-ink-300">
          {!blobId ? (
            <>
              <ImageOff className="size-4" />
              Not drawn yet
            </>
          ) : failed ? (
            <>
              <AlertTriangle className="size-4" />
              Picture unavailable
            </>
          ) : (
            <Loader2 className="size-4 animate-spin" />
          )}
        </div>
      )}
    </div>
  );
}

function Person({ person, bookKey }: { person: BookPreviewPerson; bookKey: string }) {
  const detail = [person.role, person.species, typeof person.age === "number" ? `${person.age} yrs` : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="flex w-40 shrink-0 items-center gap-2 rounded-xl bg-ink-50/60 p-2 ring-1 ring-inset ring-ink-100">
      <BookPicture
        bookKey={bookKey}
        blobId={person.portraitBlobId}
        size="thumb"
        alt={person.name}
        className="size-11 shrink-0 rounded-lg"
      />
      <div className="min-w-0">
        <div className="truncate text-xs font-medium text-ink-800">{person.name || "Unnamed"}</div>
        {detail && <div className="truncate text-[11px] text-ink-400">{detail}</div>}
      </div>
    </li>
  );
}

function Page({ page, bookKey }: { page: BookPreviewPage; bookKey: string }) {
  return (
    <li className="overflow-hidden rounded-xl bg-white ring-1 ring-ink-100">
      <BookPicture
        bookKey={bookKey}
        blobId={page.blobId}
        size="web"
        alt={page.label}
        className="aspect-[4/3] w-full"
      />
      <div className="space-y-1 p-2.5">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">{page.label}</div>
        {page.text ? (
          <p className="whitespace-pre-line text-xs leading-relaxed text-ink-700">{page.text}</p>
        ) : (
          <p className="text-[11px] italic text-ink-300">No words on this page.</p>
        )}
      </div>
    </li>
  );
}

function Body({ book }: { book: BookPreview }) {
  // The flip-through book when the server could build one, else the plain page list.
  const [mode, setMode] = useState<BookMode>(book.view ? "book" : "list");
  const facts = [
    book.language,
    book.ageRangeId ? `ages ${book.ageRangeId}` : null,
    book.artStyle,
    book.stage ? `at ${book.stage}` : null,
  ].filter(Boolean);

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display text-xl font-semibold text-ink-900">{book.title || "Untitled"}</h3>
          <BookStateBadge ordered={book.ordered} orderedAt={book.orderedAt} />
          <ProjectIdChip projectId={book.projectId} />
        </div>
        {(book.subtitle || book.author) && (
          <p className="text-sm text-ink-500">
            {book.subtitle}
            {book.subtitle && book.author ? " · " : ""}
            {book.author && `by ${book.author}`}
          </p>
        )}
        <p className="text-xs text-ink-400">
          {facts.join(" · ")}
          {facts.length > 0 ? " · " : ""}
          started {fmtDateTime(book.createdAt)} · last saved{" "}
          <span title={fmtDateTime(book.savedAt)}>{fmtRelative(book.savedAt)}</span>
        </p>
        <p className="text-[11px] text-ink-300">
          This is the last saved copy. The owner may have newer changes that have not synced yet.
        </p>
      </div>

      {book.partial && (
        <div className="flex items-start gap-2 rounded-xl bg-accent-50 px-3 py-2 text-xs text-accent-800 ring-1 ring-inset ring-accent-200">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>
            This book was saved in an older version, so its pages can&apos;t be shown. The story and
            cast below are what could be read.
          </span>
        </div>
      )}

      {book.view && (
        <Tabs items={MODES} value={mode} onChange={(id) => setMode(id as BookMode)} className="w-fit" />
      )}

      {mode === "book" && book.view && (
        <AdminBookViewer book={book} onFallback={() => setMode("list")} />
      )}

      {book.cast.length > 0 && (
        <section>
          <h4 className="mb-1.5 text-xs font-semibold text-ink-700">Cast</h4>
          <ul className="flex gap-2 overflow-x-auto pb-1">
            {book.cast.map((person) => (
              <Person key={person.id} person={person} bookKey={book.key} />
            ))}
          </ul>
        </section>
      )}

      {book.story && (
        <section>
          <details className="group rounded-xl ring-1 ring-ink-100">
            <summary className="cursor-pointer select-none px-3 py-2 text-xs font-semibold text-ink-700">
              The story as written
              <span className="ml-1 font-normal text-ink-400">(click to read)</span>
            </summary>
            <p className="whitespace-pre-line border-t border-ink-100 px-3 py-3 text-sm leading-relaxed text-ink-700">
              {book.story}
            </p>
          </details>
        </section>
      )}

      {mode === "list" && (
      <section>
        <h4 className="mb-1.5 text-xs font-semibold text-ink-700">
          Covers and pages <span className="font-normal text-ink-400">({book.pages.length})</span>
        </h4>
        {book.pages.length === 0 ? (
          <p className="text-xs text-ink-400">
            {book.partial ? "Pages can't be shown for this older book." : "This book has no page plan yet."}
          </p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {book.pages.map((page) => (
              <Page key={page.id} page={page} bookKey={book.key} />
            ))}
          </ul>
        )}
      </section>
      )}
    </div>
  );
}

/**
 * Read one book: its words, who is in it, and the current picture on every page.
 *
 * Read-only by construction — it shows a snapshot, never opens the studio and
 * cannot write to the book. Reading a customer's story is personal data, so
 * opening a book needs the personal-data permission and is audit-logged on the
 * server; the footer says so rather than leaving an admin to find out.
 */
export function BookPreviewModal() {
  const target = useAdminLibrary((s) => s.openTarget);
  const book = useAdminLibrary((s) => s.book);
  const loading = useAdminLibrary((s) => s.bookLoading);
  const error = useAdminLibrary((s) => s.bookError);
  const gone = useAdminLibrary((s) => s.bookGone);
  const incompatible = useAdminLibrary((s) => s.bookIncompatible);
  const close = useAdminLibrary((s) => s.closeBook);
  const openBook = useAdminLibrary((s) => s.openBook);
  const openCosts = useAdminProjects((s) => s.openDetail);
  const openDebugExport = useAdminDebugExport((s) => s.open);
  const openAssets = useAdminAssetDownload((s) => s.open);

  const title = book?.title || target?.title || "Book";

  return (
    <Modal
      open={target !== null}
      onClose={close}
      size="max-w-5xl"
      title={target ? `${title}${target.ownerLabel ? ` · ${target.ownerLabel}` : ""}` : "Book"}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] text-ink-400">
            <ShieldCheck className="size-3.5" /> Opening a book is logged in the audit trail.
          </span>
          {target && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Bug className="size-3.5" />}
                title="Everything about this book (chat, logs, jobs, assets, orders) as one file to paste into an AI"
                onClick={() => {
                  const next = { key: target.key, title: book?.title || target.title || null };
                  close();
                  openDebugExport(next);
                }}
              >
                Debug export
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<FolderDown className="size-3.5" />}
                title="Pick this book's pictures, portraits, uploads and print files and download them as one ZIP"
                onClick={() => {
                  const next = { key: target.key, title: book?.title || target.title || null };
                  close();
                  openAssets(next);
                }}
              >
                Download assets
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Wallet className="size-3.5" />}
                onClick={() => {
                  const key = target.key;
                  close();
                  void openCosts(key);
                }}
              >
                Costs &amp; activity
              </Button>
            </div>
          )}
        </div>
      }
    >
      {loading && !book ? (
        <div className="flex items-center justify-center py-16 text-ink-400">
          <Loader2 className="size-6 animate-spin" />
        </div>
      ) : gone ? (
        <p className="py-10 text-center text-sm text-ink-500">
          The owner deleted this book, so there is nothing left to read. Its costs and activity are
          still on record.
        </p>
      ) : incompatible ? (
        <div className="mx-auto flex max-w-md flex-col items-center gap-2 py-10 text-center">
          <AlertTriangle className="size-6 text-accent-500" />
          <p className="text-sm font-medium text-ink-800">This book can&apos;t be shown here</p>
          <p className="text-sm text-ink-500">
            It was saved in an older version that the admin viewer doesn&apos;t understand, so its
            pages can&apos;t be displayed. Nothing is wrong with the book itself, and its costs and
            activity are still on record.
          </p>
        </div>
      ) : error ? (
        <div className="space-y-3 py-10 text-center">
          <p className="text-sm text-danger-600">{error}</p>
          {target && (
            <Button variant="secondary" size="sm" onClick={() => void openBook(target)}>
              Try again
            </Button>
          )}
        </div>
      ) : book ? (
        <Body book={book} />
      ) : null}
    </Modal>
  );
}
