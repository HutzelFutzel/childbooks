"use client";

/**
 * A picture's history: every version that was drawn, each with what the reader
 * asked for that led to it ("make her hair yellow"), what is still waiting to
 * be drawn, and the times an earlier version was chosen again. Newest first,
 * on a thread that draws itself in.
 *
 * `PictureTimeline` is the list itself (the page panel shows it inline);
 * `HistoryPanel` is the same list in a sheet that slides over the book, with
 * the version deck on top.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocale } from "next-intl";
import {
  BookOpen,
  Camera,
  Check,
  Clock,
  History as HistoryIcon,
  PenLine,
  Quote,
  RefreshCw,
  Undo2,
  WandSparkles,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  changeKey,
  changesOf,
  hasPictureHistory,
  pictureTimeline,
  type ChangeEntry,
  type ChangeKind,
  type TimelineItem,
  type TimelineVersion,
} from "../../../../core/guide/changeLog";
import { pagesLocked } from "../../../../core/guide/projectState";
import type { GuideTarget } from "../../../../core/guide/target";
import type { Project } from "../../../../core/types";
import { useJobsStore } from "../../../../state/jobsStore";
import { useBlobUrl } from "../../../hooks/useBlobUrl";
import { gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import { cn } from "../../../lib/cn";
import { choosePictureVersion } from "../../bookActions";
import { useGuideT } from "../../intl";
import { DURATION, GSAP_EASE, GSAP_EASE_EXIT, STAGGER } from "../../motion";
import { VersionDeck } from "./VersionDeck";

const ICONS: Record<ChangeKind, LucideIcon> = {
  change: PenLine,
  new: RefreshCw,
  look: PenLine,
  surprise: WandSparkles,
  photo: Camera,
  drawing: PenLine,
  describe: Quote,
  chose: Undo2,
};

/** How many things were asked of a picture (choices of version included). */
export function historyCount(project: Project, target: GuideTarget): number {
  return changesOf(project, changeKey(target)).length;
}

function useAgo(): (at: number) => string {
  const locale = useLocale();
  return useMemo(() => {
    const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
    return (at: number) => {
      const seconds = Math.round((at - Date.now()) / 1000);
      const abs = Math.abs(seconds);
      if (abs < 45) return format.format(0, "second");
      if (abs < 3600) return format.format(Math.round(seconds / 60), "minute");
      if (abs < 86_400) return format.format(Math.round(seconds / 3600), "hour");
      if (abs < 86_400 * 30) return format.format(Math.round(seconds / 86_400), "day");
      return new Date(at).toLocaleDateString(locale, { day: "numeric", month: "short" });
    };
  }, [locale]);
}

/** What a request says, in a few words, when the reader's own words are not there. */
function useEntryLine(): (entry: ChangeEntry, chosen?: number) => string {
  const t = useGuideT("history");
  return (entry, chosen) => {
    switch (entry.kind) {
      case "chose":
        return chosen ? t("chose", { n: chosen }) : t("choseGone");
      case "new":
        return t("new");
      case "surprise":
        return t("surprise");
      case "photo":
        return t("photo");
      case "drawing":
        return t("drawing");
      case "describe":
        return t("describe");
      case "look":
        return t("look");
      case "change":
        return t("change");
    }
  };
}

export function PictureTimeline({
  project,
  target,
  aspect,
  className,
}: {
  project: Project;
  target: GuideTarget;
  /** Width / height of the thumbnails. */
  aspect: number;
  className?: string;
}) {
  const t = useGuideT("history");
  const root = useRef<HTMLOListElement>(null);
  const items = useMemo(() => pictureTimeline(project, target).reverse(), [project, target]);
  const unitId = target.kind === "person" ? target.castId : target.unitId;
  const working = useJobsStore((s) => s.activeUnitIds.has(unitId) || Boolean(s.unitProgress[unitId]));
  const locked = target.kind === "person" && pagesLocked(project);
  // A request a version answered is told on that version, not again on its own.
  const shown = items.filter((item) => item.type === "version" || item.open || item.entry.kind === "chose");
  const key = shown.map((item) => item.id).join("|");

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.fromTo(
        "[data-thread]",
        { scaleY: 0 },
        { scaleY: 1, transformOrigin: "50% 0%", duration: DURATION.slow, ease: GSAP_EASE },
      );
      gsap.from("[data-entry]", { x: 18, autoAlpha: 0, duration: DURATION.slow, stagger: STAGGER.base, ease: GSAP_EASE, delay: 0.05 });
      gsap.from("[data-knot]", { scale: 0.9, autoAlpha: 0, duration: DURATION.slow, stagger: STAGGER.base, ease: GSAP_EASE, delay: 0.1 });
    },
    { scope: root, dependencies: [key] },
  );

  if (shown.length === 0) {
    return <p className={cn("px-1 text-sm leading-relaxed text-ink-400", className)}>{t("empty")}</p>;
  }

  return (
    <ol ref={root} className={cn("relative flex flex-col gap-4", className)}>
      <span
        data-thread
        aria-hidden
        className="absolute top-3 bottom-3 left-[11px] w-px bg-gradient-to-b from-magic-300 via-ink-900/10 to-ink-900/5"
      />
      {shown.map((item) => (
        <TimelineRow key={item.id} item={item} target={target} aspect={aspect} working={working} locked={locked} />
      ))}
    </ol>
  );
}

function TimelineRow({
  item,
  target,
  aspect,
  working,
  locked,
}: {
  item: TimelineItem;
  target: GuideTarget;
  aspect: number;
  working: boolean;
  locked: boolean;
}) {
  const t = useGuideT("history");
  const ago = useAgo();
  const line = useEntryLine();

  if (item.type === "request") {
    const Icon = ICONS[item.entry.kind];
    const open = item.open;
    return (
      <li data-entry className="relative flex gap-3 pl-0">
        <span
          data-knot
          className={cn(
            "relative z-10 mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full ring-4 ring-white",
            open ? "bg-magic-100 text-magic-700" : "bg-ink-50 text-ink-500",
          )}
        >
          {open && working ? (
            <span className="relative flex size-2" aria-hidden>
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-magic-500/70 motion-reduce:animate-none" />
              <span className="relative size-2 rounded-full bg-magic-500" />
            </span>
          ) : open ? (
            <Clock className="size-3" aria-hidden />
          ) : (
            <Icon className="size-3" aria-hidden />
          )}
        </span>
        <div className="min-w-0 flex-1">
          {item.entry.text && item.entry.kind !== "chose" ? (
            <Said text={item.entry.text} />
          ) : (
            <p className="text-sm text-ink-700">{line(item.entry, item.chosenNumber)}</p>
          )}
          <p className="mt-1 flex items-center gap-1.5 text-[11px] text-ink-400">
            {open && (
              <span className={cn("font-semibold", working ? "text-magic-600" : "text-ink-500")}>
                {working ? t("drawingNow") : t("waiting")}
              </span>
            )}
            {open && <span aria-hidden>·</span>}
            <time dateTime={new Date(item.at).toISOString()}>{ago(item.at)}</time>
          </p>
        </div>
      </li>
    );
  }
  return <VersionRow version={item} target={target} aspect={aspect} locked={locked} />;
}

/** The reader's own words, as they said them. */
function Said({ text }: { text: string }) {
  return (
    <p className="relative inline-block max-w-full rounded-2xl rounded-tl-md bg-ink-900/[0.04] px-3 py-1.5 text-sm leading-snug text-ink-800">
      <span className="line-clamp-4 break-words">“{text}”</span>
    </p>
  );
}

function VersionRow({
  version,
  target,
  aspect,
  locked,
}: {
  version: TimelineVersion;
  target: GuideTarget;
  aspect: number;
  locked: boolean;
}) {
  const t = useGuideT("history");
  const ago = useAgo();
  const line = useEntryLine();
  const url = useBlobUrl(version.blobId, "thumb");
  const width = aspect >= 1 ? 112 : 76;
  return (
    <li data-entry className="relative flex gap-3">
      <span
        data-knot
        className={cn(
          "relative z-10 mt-1 flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold tabular-nums ring-4 ring-white",
          version.current ? "bg-magic-600 text-white" : "bg-white text-ink-500 ring-ink-900/5 shadow-soft",
        )}
      >
        {version.number}
      </span>
      <div className="flex min-w-0 flex-1 gap-3">
        <button
          type="button"
          disabled={version.current || locked}
          onClick={() => void choosePictureVersion(target, version.id)}
          aria-label={version.current ? t("versionInBook", { n: version.number }) : t("useVersion", { n: version.number })}
          className={cn(
            "group/v relative shrink-0 overflow-hidden rounded-lg bg-[#efe6d6] shadow-[0_8px_20px_-10px_rgb(20_22_58/0.45)] ring-2 transition focus-visible:outline-none focus-visible:ring-ink-500 disabled:cursor-default",
            version.current ? "ring-magic-500" : "ring-white hover:-translate-y-0.5 hover:ring-ink-200",
          )}
          style={{ width, aspectRatio: aspect }}
        >
          {url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt="" className="size-full object-cover object-top" />
          )}
          {!version.current && !locked && (
            <span className="absolute inset-x-1 bottom-1 rounded-md bg-white/90 py-0.5 text-center text-[10px] font-semibold text-ink-800 opacity-0 shadow-soft transition group-hover/v:opacity-100 group-focus-visible/v:opacity-100 pointer-coarse:opacity-100">
              {t("useThis")}
            </span>
          )}
        </button>
        <div className="min-w-0 flex-1 pt-0.5">
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-ink-900">
            {t("version", { n: version.number })}
            {version.current && (
              <span className="inline-flex items-center gap-1 rounded-full bg-magic-50 px-2 py-0.5 text-[10px] font-semibold text-magic-700 ring-1 ring-magic-200">
                <Check className="size-2.5" aria-hidden />
                {t("inBook")}
              </span>
            )}
            {version.latest && !version.current && (
              <span className="rounded-full bg-ink-900 px-2 py-0.5 text-[10px] font-semibold text-white">{t("newest")}</span>
            )}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-400">
            <time dateTime={new Date(version.at).toISOString()}>{ago(version.at)}</time>
          </p>
          {version.answers.length > 0 ? (
            <div className="mt-2 flex flex-col items-start gap-1.5">
              {version.answers.map((entry) =>
                entry.text ? (
                  <Said key={entry.id} text={entry.text} />
                ) : (
                  <p key={entry.id} className="inline-flex items-center gap-1.5 text-xs text-ink-500">
                    {(() => {
                      const Icon = ICONS[entry.kind];
                      return <Icon className="size-3" aria-hidden />;
                    })()}
                    {line(entry)}
                  </p>
                ),
              )}
            </div>
          ) : (
            version.number === 1 && (
              <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-ink-500">
                <BookOpen className="size-3" aria-hidden />
                {t("first")}
              </p>
            )
          )}
        </div>
      </div>
    </li>
  );
}

/** The history in a sheet over the book: the deck on top, the timeline beneath. */
export function HistoryPanel({
  project,
  target,
  title,
  aspect,
  onClose,
}: {
  project: Project;
  target: GuideTarget;
  title: string;
  aspect: number;
  onClose: () => void;
}) {
  const t = useGuideT("history");
  const root = useRef<HTMLDivElement>(null);
  const closing = useRef(false);

  const { contextSafe } = useGSAP(
    () => {
      if (prefersReducedMotion()) {
        gsap.from("[data-panel]", { autoAlpha: 0, duration: DURATION.fast });
        return;
      }
      gsap.from("[data-scrim]", { autoAlpha: 0, duration: DURATION.slow, ease: GSAP_EASE });
      gsap.from("[data-panel]", { xPercent: 104, duration: DURATION.travel, ease: GSAP_EASE });
      gsap.from("[data-panel-head] > *", { y: 10, autoAlpha: 0, duration: DURATION.slow, stagger: STAGGER.base, delay: 0.15, ease: GSAP_EASE });
    },
    { scope: root },
  );

  const close = contextSafe(() => {
    if (closing.current) return;
    closing.current = true;
    if (prefersReducedMotion()) {
      onClose();
      return;
    }
    gsap
      .timeline({ onComplete: onClose })
      .to("[data-panel]", { xPercent: 104, duration: DURATION.slow, ease: GSAP_EASE_EXIT }, 0)
      .to("[data-scrim]", { autoAlpha: 0, duration: DURATION.slow }, 0);
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div ref={root} className="fixed inset-0 z-[70] flex justify-end">
      <button
        type="button"
        data-scrim
        aria-label={t("close")}
        onClick={close}
        className="absolute inset-0 cursor-default bg-ink-900/25 backdrop-blur-[2px]"
      />
      <aside
        data-panel
        role="dialog"
        aria-modal="true"
        aria-label={t("title", { name: title })}
        className="relative flex h-full w-[min(100%,26rem)] flex-col bg-white shadow-lifted"
      >
        <header data-panel-head className="flex shrink-0 flex-col gap-3 border-b border-ink-100 px-5 pt-5 pb-4">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-ink-400">{t("kicker")}</p>
              <h2 className="truncate font-editorial text-3xl leading-tight tracking-[-0.02em] text-ink-900">{title}</h2>
            </div>
            <button
              type="button"
              onClick={close}
              autoFocus
              aria-label={t("close")}
              className="flex size-9 shrink-0 items-center justify-center rounded-full text-ink-500 transition hover:bg-ink-50 hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-400"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
          <VersionDeck project={project} target={target} aspect={aspect} size={aspect >= 1 ? 60 : 40} />
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          <PictureTimeline project={project} target={target} aspect={aspect} />
        </div>
      </aside>
    </div>,
    document.body,
  );
}

/**
 * A small round button on a picture that opens its history. Nothing when the
 * picture has no history yet (one version, nothing asked).
 */
export function HistoryButton({
  project,
  target,
  title,
  aspect,
  className,
}: {
  project: Project;
  target: GuideTarget;
  title: string;
  aspect: number;
  className?: string;
}) {
  const t = useGuideT("history");
  const [open, setOpen] = useState(false);
  const count = historyCount(project, target);
  if (!hasPictureHistory(project, target)) return null;
  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
        aria-label={t("openFor", { name: title })}
        title={t("openFor", { name: title })}
        className={cn(
          "inline-flex h-7 items-center gap-1 rounded-full bg-white/90 px-2 text-[11px] font-semibold text-ink-700 shadow-soft ring-1 ring-ink-900/5 transition hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-500",
          className,
        )}
      >
        <HistoryIcon className="size-3.5" aria-hidden />
        {count > 0 && <span className="tabular-nums">{count}</span>}
      </button>
      {open && (
        <HistoryPanel project={project} target={target} title={title} aspect={aspect} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
