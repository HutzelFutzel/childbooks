"use client";

/**
 * The book as its owner sees it: facing spreads in the book's own fonts and
 * layout, turned one at a time. Read-only.
 *
 * Pages are drawn by the studio's Book preview (`PreviewSpread` — the same
 * renderer that shows a reader the printed result), fed from the trimmed copy the
 * server sends. Pictures arrive through the admin's authenticated session instead
 * of the owner's storage (`BlobSourceProvider`), and only the spreads next to the
 * one on screen are fetched, so a long book costs a handful of requests.
 *
 * This file pulls in the page renderer (Konva and friends), so it is loaded on
 * demand by the preview modal rather than with the rest of the admin.
 */
import { Component, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, ChevronLeft, ChevronRight, Info } from "lucide-react";
import type { BookPreview } from "../../../core/analytics/library";
import { bookPictureSource, prefetchBookPicture } from "../../../state/adminLibraryStore";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { BlobSourceProvider } from "../../hooks/useBlobUrl";
import { cn } from "../../lib/cn";
import { PreviewSpread } from "../../studio/BookPreview";
import { PreviewSourceProvider } from "../../studio/previewSource";
import { dispAspect, displayEntries } from "../../studio/spreadModel";
import { prepareBookView } from "./bookViewModel";

/** A page that cannot be drawn must not take the whole preview down with it. */
class ViewerBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("AdminBookViewer: could not draw this book", error);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function Viewer({ book }: { book: BookPreview }) {
  const layouts = useAppConfigStore((s) => s.layouts);
  const languages = useAppConfigStore((s) => s.bookLanguages);
  const typography = useAppConfigStore((s) => s.typography);

  const model = useMemo(
    () => (book.view ? prepareBookView(book.view, { layouts, languages, typography }) : null),
    [book.view, layouts, languages, typography],
  );
  const source = useMemo(() => bookPictureSource(book.key), [book.key]);
  const previewSource = useMemo(
    () =>
      model ? { pageDesign: model.pageDesign, illustrationBlobId: model.illustrationBlobId } : null,
    [model],
  );

  const displays = model?.displays ?? [];
  const count = displays.length;
  const [index, setIndex] = useState(0);
  const at = Math.min(index, Math.max(0, count - 1));
  const disp = displays[at];
  const [dir, setDir] = useState(1);

  const go = (next: number) => {
    if (next < 0 || next >= count || next === at) return;
    setDir(next > at ? 1 : -1);
    setIndex(next);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (event.key === "ArrowLeft") {
        setDir(-1);
        setIndex((i) => Math.max(0, Math.min(i, count - 1) - 1));
      }
      if (event.key === "ArrowRight") {
        setDir(1);
        setIndex((i) => Math.min(count - 1, Math.min(i, count - 1) + 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [count]);

  // The spreads on either side, fetched ahead so turning a page does not wait.
  useEffect(() => {
    if (!model) return;
    for (const neighbour of [at - 1, at + 1]) {
      const next = displays[neighbour];
      if (!next) continue;
      for (const { entry } of displayEntries(next)) {
        prefetchBookPicture(book.key, model.illustrationBlobId(entry.page.id) ?? entry.page.blobId);
      }
    }
  }, [at, displays, model, book.key]);

  // Fit the spread inside the stage, keeping its shape.
  const stageRef = useRef<HTMLDivElement>(null);
  const aspect = disp ? dispAspect(disp) : 1;
  const [fit, setFit] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const host = stageRef.current;
    if (!host) return;
    const update = () => {
      const pw = host.clientWidth;
      const ph = host.clientHeight;
      if (pw <= 0 || ph <= 0) return;
      let w = pw;
      let h = w / aspect;
      if (h > ph) {
        h = ph;
        w = h * aspect;
      }
      setFit({ w: Math.max(1, Math.floor(w)), h: Math.max(1, Math.floor(h)) });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  }, [aspect]);

  if (!model || !previewSource || !disp) {
    return <p className="py-10 text-center text-sm text-ink-500">This book has no pages to show yet.</p>;
  }

  return (
    <BlobSourceProvider value={source}>
      <PreviewSourceProvider value={previewSource}>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-500">
            <span className="font-medium text-ink-700">{disp.label}</span>
            <span aria-live="polite">
              {at + 1} of {count}
            </span>
          </div>

          <div className="relative flex items-center gap-2 rounded-2xl bg-ink-900/90 p-2 sm:p-3">
            <Arrow dir="left" disabled={at === 0} onClick={() => go(at - 1)} />
            <div
              ref={stageRef}
              className="flex h-[min(58vh,560px)] min-h-[240px] min-w-0 flex-1 items-center justify-center"
            >
              <AnimatePresence mode="wait" initial={false} custom={dir}>
                <motion.div
                  key={disp.id}
                  style={fit ? { width: fit.w, height: fit.h } : { width: "100%" }}
                  initial={{ opacity: 0, x: dir * 24 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: dir * -24 }}
                  transition={{ duration: 0.18, ease: "easeOut" }}
                >
                  <PreviewSpread disp={disp} />
                </motion.div>
              </AnimatePresence>
            </div>
            <Arrow dir="right" disabled={at >= count - 1} onClick={() => go(at + 1)} />
          </div>

          <div className="flex max-w-full items-center justify-start gap-1 overflow-x-auto pb-1 sm:justify-center">
            {displays.map((d, i) => (
              <button
                key={d.id}
                type="button"
                onClick={() => go(i)}
                aria-label={`Go to ${d.label}`}
                title={d.label}
                aria-current={i === at ? "page" : undefined}
                className="flex size-5 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                <span
                  className={cn(
                    "transition-all",
                    i === at
                      ? "h-1.5 w-4 rounded-full bg-ink-700"
                      : "size-1.5 rounded-full bg-ink-200 hover:bg-ink-400",
                    d.cover && i !== at && "bg-brand-300 hover:bg-brand-400",
                  )}
                />
              </button>
            ))}
          </div>

          {model.approximated && (
            <p className="flex items-start gap-1.5 text-[11px] text-ink-400">
              <Info className="mt-px size-3 shrink-0" />
              Some pages were never opened in the editor, so their text is laid out with the default
              settings here. The owner would see the same once they open them.
            </p>
          )}
        </div>
      </PreviewSourceProvider>
    </BlobSourceProvider>
  );
}

function Arrow({ dir, disabled, onClick }: { dir: "left" | "right"; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={dir === "left" ? "Previous page" : "Next page"}
      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-20"
    >
      {dir === "left" ? <ChevronLeft className="size-5" /> : <ChevronRight className="size-5" />}
    </button>
  );
}

export default function AdminBookViewer({ book, onFallback }: { book: BookPreview; onFallback: () => void }) {
  return (
    <ViewerBoundary
      fallback={
        <div className="flex flex-col items-center gap-2 py-10 text-center">
          <AlertTriangle className="size-6 text-amber-500" />
          <p className="text-sm text-ink-600">This book could not be drawn here.</p>
          <button type="button" className="text-sm font-medium text-brand-600 hover:underline" onClick={onFallback}>
            Show the page list instead
          </button>
        </div>
      }
    >
      <Viewer book={book} />
    </ViewerBoundary>
  );
}
