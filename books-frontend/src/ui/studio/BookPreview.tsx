/**
 * The book as it prints, read-only, turned like a real one.
 *
 *   - `SpreadPage` draws one page of a display spread with the same PageStage the
 *     editor uses (non-interactive), so what is previewed is what prints. A picture
 *     across both pages, or a facing pair that shares one surface, is drawn whole
 *     and cut at the spine, so art and text crossing the fold stay continuous.
 *   - `BookFlipView` puts the spreads in the page-turning engine (`FlipBook`).
 *   - `BookReader` is the full-screen reading mode.
 *   - `PreviewSpread` is a whole spread flat, for places that show one at a time.
 */
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { motion, useReducedMotion } from "framer-motion";
import { BookOpen, ChevronLeft, ChevronRight, X } from "lucide-react";
import type { PageDesign } from "../../core/types";
import { getCursor } from "../../core/versioning";
import { prefetchBlob } from "../../state/blobs";
import { PageStage } from "../design/PageStage";
import { useBlobUrl } from "../hooks/useBlobUrl";
import { defaultIllustrationFocus, type DesignPage } from "../design/designInit";
import { Endpaper, FlipBook, type BookSide, type FlipBookHandle, type FlipBookProps, type TurnStyle } from "../book/FlipBook";
import { cn } from "../lib/cn";
import { useStudio, useStudioOptional } from "./StudioContext";
import { PreviewSourceProvider, usePreviewSource, type PreviewSource } from "./previewSource";
import { bookLanguagesOf, languageName, languageTag } from "../../core/book/bookLanguages";
import { withoutRuns } from "../../core/book/lineBindings";
import type { BookLanguageId } from "../../core/config/bookLanguages";
import {
  COVER_META,
  coverSideOf,
  DeadPageFill,
  dispAspect,
  displayEntries,
  PairPreview,
  sideAspect,
  type DisplaySpread,
  type Entry,
  type SpreadSide,
} from "./SpreadEditor";
import { isPlainPagePair } from "./spreadModel";
import { useBlankPagePlan } from "./useBlankPagePlan";
import { useArtSlot } from "./artSlot";

const FOLD_GRADIENT =
  "linear-gradient(to right, rgba(15,23,42,0) 0%, rgba(15,23,42,0.12) 42%, rgba(15,23,42,0.2) 50%, rgba(15,23,42,0.12) 58%, rgba(15,23,42,0) 100%)";

// ---------------------------------------------------------------------------
// One page of a spread
// ---------------------------------------------------------------------------

/** Width ÷ height of one page of the book: an inside page's, else the cover's. */
export function bookPageAspect(displays: readonly DisplaySpread[]): number {
  for (const disp of displays) if (!disp.cover) return dispAspect(disp) / 2 || 0.75;
  const first = displays[0];
  return first ? dispAspect(first) || 0.75 : 0.75;
}

/** Whether a spread has paper on this side (a closed cover has only one). */
export function spreadHasPage(disp: DisplaySpread, side: BookSide): boolean {
  if (disp.cover === "front") return side === "right";
  if (disp.cover === "back") return side === "left";
  return true;
}

/** A surface of `aspect`, as large as fits, centred in the page. */
function Fit({ aspect, children }: { aspect: number; children: ReactNode }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center" style={{ containerType: "size" }}>
      <div className="relative" style={{ width: `min(100cqw, calc(100cqh * ${aspect || 1}))` }}>
        {children}
      </div>
    </div>
  );
}

/** One half of a two-page surface: drawn whole, cut at the spine. */
function HalfOf({ side, aspect, children }: { side: BookSide; aspect: number; children: ReactNode }) {
  return (
    <div className="absolute inset-0 overflow-hidden" style={{ containerType: "size" }}>
      <div
        className="absolute top-1/2"
        style={{
          width: `min(200cqw, calc(100cqh * ${aspect || 2}))`,
          left: side === "left" ? "100%" : "0%",
          transform: "translate(-50%, -50%)",
        }}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * The left or right page of a display spread, exactly as it prints. Memoised: the
 * book keeps six pages mounted, and its parent re-renders on every hover.
 */
export const SpreadPage = memo(function SpreadPage({ disp, side }: { disp: DisplaySpread; side: BookSide }) {
  if (disp.cover) {
    const coverSide = disp.kind === "pair" ? coverSideOf(disp) : null;
    const entry =
      coverSide && coverSide.kind === "page" ? coverSide.entry : disp.kind === "full" ? disp.entry : null;
    return (
      <div className="absolute inset-0 bg-ink-800">
        {entry ? (
          <Fit aspect={entry.page.aspect}>
            <PreviewPage entry={entry} />
          </Fit>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-ink-800 p-6 text-center text-white">
            <BookOpen className="size-8 text-white/40" />
            <span className="text-sm font-semibold text-white/80">{COVER_META[disp.cover].title}</span>
            <span className="text-xs text-white/50">No cover artwork yet</span>
          </div>
        )}
        {/* A board, not paper: a faint sheen along the hinge and a crisp outer edge. */}
        <div
          aria-hidden
          className={cn("pointer-events-none absolute inset-y-0 w-[7%]", side === "right" ? "left-[4%]" : "right-[4%]")}
          style={{
            background:
              "linear-gradient(to right, rgba(255,255,255,0) 0%, rgba(255,255,255,0.18) 45%, rgba(0,0,0,0.10) 55%, rgba(255,255,255,0) 100%)",
          }}
        />
        <div aria-hidden className="pointer-events-none absolute inset-0 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.12)]" />
      </div>
    );
  }
  if (disp.kind === "full") {
    return (
      <HalfOf side={side} aspect={disp.entry.page.aspect}>
        <PreviewPage entry={disp.entry} />
      </HalfOf>
    );
  }
  if (isPlainPagePair(disp)) {
    return (
      <HalfOf side={side} aspect={(disp.left.entry.page.aspect || disp.right.entry.page.aspect || 1) * 2}>
        <PairPreview left={disp.left.entry} right={disp.right.entry} size="web" />
      </HalfOf>
    );
  }
  const page = side === "left" ? disp.left : disp.right;
  if (page.kind === "page") {
    return (
      <Fit aspect={page.entry.page.aspect}>
        <PreviewPage entry={page.entry} />
      </Fit>
    );
  }
  // A side with no printed page: the inside of the cover board.
  if (page.kind === "edge") return <Endpaper />;
  return <div className="absolute inset-0 bg-white" />;
});

// ---------------------------------------------------------------------------
// The book, turnable
// ---------------------------------------------------------------------------

export type BookFlipViewProps = Omit<
  FlipBookProps,
  "count" | "renderPage" | "pageAspect" | "closedFront" | "closedBack" | "skipInSingle"
> & { displays: readonly DisplaySpread[] };

/** Single-page reading passes over the plain inside of a cover board. */
function insideOfBoard(disp: DisplaySpread | undefined, side: BookSide): boolean {
  return !!disp && !disp.cover && disp.kind === "pair" && disp[side].kind === "edge";
}

/** The display spreads in the page-turning book. */
export function BookFlipView({ displays, ...rest }: BookFlipViewProps) {
  const renderPage = useCallback(
    (spread: number, side: BookSide) => {
      const disp = displays[spread];
      if (!disp || !spreadHasPage(disp, side)) return null;
      return <SpreadPage disp={disp} side={side} />;
    },
    [displays],
  );
  const skipInSingle = useCallback(
    (spread: number, side: BookSide) => insideOfBoard(displays[spread], side),
    [displays],
  );
  return (
    <FlipBook
      {...rest}
      skipInSingle={skipInSingle}
      count={displays.length}
      pageAspect={bookPageAspect(displays)}
      renderPage={renderPage}
      closedFront={displays[0]?.cover === "front"}
      closedBack={displays.length > 1 && displays[displays.length - 1]?.cover === "back"}
    />
  );
}

/** Fetch the pictures of the spreads within `reach` of `at`, so turning never waits. */
export function usePrefetchAround(displays: readonly DisplaySpread[], at: number, reach = 2) {
  const { project } = useStudio();
  useEffect(() => {
    for (let d = 1; d <= reach; d++) {
      for (const neighborIdx of [at + d, at - d]) {
        const neighbor = displays[neighborIdx];
        if (!neighbor) continue;
        for (const { entry } of displayEntries(neighbor)) {
          const tree = project.illustrations?.[entry.page.id];
          const blobId = (tree ? getCursor(tree).content.blobId : undefined) ?? entry.page.blobId;
          prefetchBlob(blobId, "web");
        }
      }
    }
  }, [displays, at, reach, project.illustrations]);
}

// ---------------------------------------------------------------------------
// Full-screen reading
// ---------------------------------------------------------------------------

const TURN_STYLE_KEY = "book-reader-turn-style";

function readTurnStyle(): TurnStyle {
  try {
    return window.localStorage.getItem(TURN_STYLE_KEY) === "hinge" ? "hinge" : "curl";
  } catch {
    return "curl";
  }
}

/** The book alone on a dark table: turn it by dragging, tapping a corner, or the keys. */
export function BookReader({
  displays,
  startIndex = 0,
  onClose,
}: {
  displays: DisplaySpread[];
  startIndex?: number;
  /** Closed on this spread. */
  onClose: (index: number) => void;
}) {
  const count = displays.length;
  const [index, setIndex] = useState(() => Math.min(Math.max(0, startIndex), Math.max(0, count - 1)));
  const at = Math.min(index, Math.max(0, count - 1));
  const rootRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const reduceMotion = useReducedMotion();
  const atRef = useRef(at);
  atRef.current = at;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const go = useCallback((next: number) => setIndex(Math.min(Math.max(0, next), Math.max(0, count - 1))), [count]);
  const bookRef = useRef<FlipBookHandle>(null);
  const step = useCallback((dir: 1 | -1) => (bookRef.current ? bookRef.current.step(dir) : go(atRef.current + dir)), [go]);
  const [turnStyle, setTurnStyle] = useState<TurnStyle>(() => readTurnStyle());
  const chooseStyle = (next: TurnStyle) => {
    setTurnStyle(next);
    try {
      window.localStorage.setItem(TURN_STYLE_KEY, next);
    } catch {
      // private mode: the choice lasts this visit
    }
  };

  useEffect(() => {
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current(atRef.current);
      else if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") step(1);
      else if (e.key === "ArrowLeft" || e.key === "PageUp") step(-1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(count - 1);
      else if (e.key === "Tab") {
        const focusable = Array.from(
          rootRef.current?.querySelectorAll<HTMLElement>(
            "button:not(:disabled):not([tabindex='-1']), [href], [tabindex]:not([tabindex='-1'])",
          ) ?? [],
        );
        if (focusable.length === 0) return;
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = overflow;
      returnFocus?.focus();
    };
  }, [count, go, step]);

  usePrefetchAround(displays, at, 2);

  // A book in more than one language reads in all of them, or in one alone.
  const project = useStudioOptional()?.project;
  const languages = project ? bookLanguagesOf(project.config) : [];
  const [reading, setReading] = useState<BookLanguageId | "all">("all");
  const source = usePreviewSource();
  const shownSource = useMemo<PreviewSource>(
    () =>
      reading === "all"
        ? source
        : { ...source, pageDesign: (pageId) => withoutRuns(source.pageDesign(pageId), (from) => from.lang !== reading) },
    [reading, source],
  );

  const disp = displays[at];
  // The printer's blank pages sit after the story and before the back cover.
  const blankInfo = useBlankPagePlan();
  const lastStoryIndex = displays.reduce((last, d, i) => (d.cover ? last : i), -1);
  const atBlanks =
    blankInfo !== null &&
    blankInfo.plan.blank > 0 &&
    blankInfo.plan.status !== "too-long" &&
    (at === lastStoryIndex || disp?.cover === "back");

  return createPortal(
    <motion.div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-60 flex flex-col overflow-hidden text-white"
      style={{
        background:
          "radial-gradient(ellipse 80% 70% at 50% 45%, #3a3550 0%, #22202f 55%, #15141d 100%)",
      }}
      initial={reduceMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
    >
      <div className="flex shrink-0 items-center justify-between gap-3 px-4 py-2.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span id={titleId} className="text-sm font-medium text-white/90">
            Read the book
          </span>
          {atBlanks && blankInfo && (
            <span className="hidden truncate rounded-md border border-white/15 bg-white/10 px-2 py-0.5 text-xs font-medium text-white/75 sm:inline">
              {blankInfo.plan.blank === 1
                ? "1 blank page is added at the end"
                : `${blankInfo.plan.blank} blank pages are added at the end`}{" "}
              · {blankInfo.plan.story} + {blankInfo.plan.blank} = {blankInfo.plan.printed} printed pages
            </span>
          )}
        </div>
        <span className="truncate text-xs text-white/55" aria-live="polite">
          {disp?.label}
        </span>
        <div className="flex shrink-0 items-center gap-1">
        {languages.length > 1 && (
          <div role="radiogroup" aria-label="Language" className="flex items-center rounded-lg bg-white/10 p-0.5 text-xs font-medium">
            {(["all", ...languages] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={reading === value}
                aria-label={value === "all" ? "All languages" : languageName(value)}
                onClick={() => setReading(value)}
                className={cn(
                  "min-h-11 rounded-md px-2.5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:min-h-0 sm:py-1",
                  reading === value ? "bg-white text-ink-900" : "text-white/70 hover:text-white",
                )}
              >
                {value === "all" ? "All" : languageTag(value)}
              </button>
            ))}
          </div>
        )}
        <div role="radiogroup" aria-label="Pages" className="hidden items-center rounded-lg bg-white/10 p-0.5 text-xs font-medium sm:flex">
          {(
            [
              ["curl", "Soft pages"],
              ["hinge", "Stiff pages"],
            ] as const
          ).map(([value, text]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={turnStyle === value}
              onClick={() => chooseStyle(value)}
              className={cn(
                "rounded-md px-2.5 py-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
                turnStyle === value ? "bg-white text-ink-900" : "text-white/70 hover:text-white",
              )}
            >
              {text}
            </button>
          ))}
        </div>
        <button
          ref={closeRef}
          type="button"
          onClick={() => onClose(at)}
          className="flex size-11 shrink-0 items-center justify-center rounded-lg text-white/70 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          aria-label="Close"
        >
          <X className="size-5" />
        </button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 sm:px-16">
        <PreviewSourceProvider value={shownSource}>
          <BookFlipView
            ref={bookRef}
            displays={displays}
            index={at}
            onIndex={go}
            tone="dark"
            inset={20}
            turnStyle={turnStyle}
            label="Book"
          />
        </PreviewSourceProvider>
        <ReaderArrow side="left" disabled={at === 0} onClick={() => step(-1)} />
        <ReaderArrow side="right" disabled={at >= count - 1} onClick={() => step(1)} />
      </div>

      <div className="flex shrink-0 flex-col items-center gap-2 px-4 pt-1 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex max-w-full items-center gap-1 overflow-x-auto [scrollbar-width:none]">
          {displays.map((d, i) => (
            <button
              key={d.id}
              type="button"
              onClick={() => go(i)}
              aria-label={`Go to ${d.label}`}
              title={d.label}
              aria-current={i === at ? "page" : undefined}
              className="flex size-6 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <span
                className={cn(
                  "transition-all duration-300",
                  i === at ? "h-1.5 w-5 rounded-full bg-white" : "size-1.5 rounded-full bg-white/30 hover:bg-white/60",
                  d.cover && i !== at && "bg-brand-300/50 hover:bg-brand-300/80",
                )}
              />
            </button>
          ))}
        </div>
        <p className="hidden text-xs text-white/40 sm:block">
          Drag a page, tap a corner, or use the arrow keys to turn
        </p>
      </div>
    </motion.div>,
    document.body,
  );
}

function ReaderArrow({ side, disabled, onClick }: { side: "left" | "right"; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={side === "left" ? "Previous page" : "Next page"}
      className={cn(
        "absolute top-1/2 z-40 hidden size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-md transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:pointer-events-none disabled:opacity-0 sm:flex",
        side === "left" ? "left-3" : "right-3",
      )}
    >
      {side === "left" ? <ChevronLeft className="size-6" /> : <ChevronRight className="size-6" />}
    </button>
  );
}

// ---------------------------------------------------------------------------
// One spread, flat
// ---------------------------------------------------------------------------

function PreviewCover({ disp }: { disp: DisplaySpread }) {
  const isFront = disp.cover === "front";
  const side = disp.kind === "pair" ? coverSideOf(disp) : null;
  const entry = side && side.kind === "page" ? side.entry : disp.kind === "full" ? disp.entry : null;
  const meta = disp.cover ? COVER_META[disp.cover] : null;
  const aspect = entry?.page.aspect ?? 1;

  return (
    <div className="relative flex w-full items-center justify-center">
      <div
        className={cn(
          "relative w-full overflow-hidden bg-white shadow-lifted ring-1 ring-ink-900/8 transition-all",
          isFront ? "rounded-r-xs rounded-l-sm" : "rounded-l-xs rounded-r-sm",
        )}
      >
        {entry ? (
          <PreviewPage entry={entry} />
        ) : (
          <div
            className="flex w-full flex-col items-center justify-center gap-2 bg-ink-900/60 p-8 text-center text-white"
            style={{ aspectRatio: String(aspect) }}
          >
            <BookOpen className="size-8 text-white/40" />
            <span className="text-sm font-semibold text-white/80">{meta?.title ?? "Cover"}</span>
            <span className="text-xs text-white/50">No cover artwork yet</span>
          </div>
        )}
        <div
          className={cn(
            "pointer-events-none absolute inset-y-0 w-6 from-black/35 via-black/12 to-transparent",
            isFront ? "left-0 bg-linear-to-r" : "right-0 bg-linear-to-l",
          )}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}

/** One spread exactly as it prints, flat and non-interactive. */
export function PreviewSpread({ disp }: { disp: DisplaySpread }) {
  if (disp.cover) {
    return <PreviewCover disp={disp} />;
  }
  if (disp.kind === "full") {
    return (
      <div className="relative w-full overflow-hidden rounded-[3px] bg-white shadow-[0_14px_36px_-12px_rgba(20,22,58,0.22),0_2px_6px_rgba(20,22,58,0.08)] ring-1 ring-ink-900/10">
        <PreviewPage entry={disp.entry} />
      </div>
    );
  }
  if (isPlainPagePair(disp)) {
    return (
      <div className="relative w-full overflow-hidden rounded-[3px] bg-white shadow-[0_14px_36px_-12px_rgba(20,22,58,0.22),0_2px_6px_rgba(20,22,58,0.08)] ring-1 ring-ink-900/10">
        <PairPreview left={disp.left.entry} right={disp.right.entry} size="web" />
        <div
          className="pointer-events-none absolute inset-y-0 left-1/2 w-10 -translate-x-1/2"
          style={{ background: FOLD_GRADIENT }}
        />
      </div>
    );
  }
  const aspect = sideAspect(disp.left, disp.right);
  return (
    <div className="relative flex w-full overflow-hidden rounded-[3px] bg-white shadow-[0_14px_36px_-12px_rgba(20,22,58,0.22),0_2px_6px_rgba(20,22,58,0.08)] ring-1 ring-ink-900/10">
      <PreviewHalf side={disp.left} aspect={aspect} />
      <PreviewHalf side={disp.right} aspect={aspect} />
      <div
        className="pointer-events-none absolute inset-y-0 left-1/2 w-10 -translate-x-1/2"
        style={{ background: FOLD_GRADIENT }}
      />
    </div>
  );
}

function PreviewHalf({ side, aspect }: { side: SpreadSide; aspect: number }) {
  if (side.kind === "page") {
    return (
      <div className="relative min-w-0 flex-1">
        <PreviewPage entry={side.entry} />
      </div>
    );
  }
  if (side.kind === "edge") {
    return (
      <div className="relative flex min-w-0 flex-1 items-center justify-center">
        <DeadPageFill aspect={aspect} />
      </div>
    );
  }
  return (
    <div className="relative flex min-w-0 flex-1 items-center justify-center bg-ink-50">
      <div style={{ aspectRatio: String(aspect), width: "100%" }} />
    </div>
  );
}

function PreviewPage({ entry }: { entry: Entry }) {
  const { pageDesign } = usePreviewSource();
  const pd: PageDesign = pageDesign(entry.page.id);
  return <PreviewSurface page={entry.page} pd={pd} />;
}

function PreviewSurface({ page, pd }: { page: DesignPage; pd: PageDesign }) {
  const url = useBlobUrl(page.blobId);
  // While its picture is drawn, the frame shows what is coming; the rest of the page as it is.
  const slot = useArtSlot(page.id, Boolean(url));
  return (
    <PageStage
      pageDesign={pd}
      imageUrl={url ?? undefined}
      artBusy={slot.spec ? { left: slot.spec } : undefined}
      artSlot={slot.node ? { left: slot.node } : undefined}
      aspect={page.aspect}
      illustrationFocus={defaultIllustrationFocus(page)}
      editable={false}
      chromeless
      selectedId={null}
      onSelectElement={() => {}}
      onChangeElement={() => {}}
    />
  );
}
