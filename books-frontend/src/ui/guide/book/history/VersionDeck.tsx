"use client";

/**
 * The versions of a picture as a small fanned deck of prints. At rest they lie
 * fanned behind the one in the book; pointing at the deck (or tabbing into it)
 * deals them out into a row, numbered, and pointing at one previews it on the
 * picture itself. Choosing one puts it in the book, for free: nothing is drawn
 * and nothing is deleted. A version that has just arrived flies into the deck
 * and wears a "new" dot until it has been looked at.
 *
 * GSAP throughout; reduced motion lays the row out flat and still.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { History } from "lucide-react";
import { pictureTimeline, type TimelineVersion } from "../../../../core/guide/changeLog";
import { pagesLocked } from "../../../../core/guide/projectState";
import type { GuideTarget } from "../../../../core/guide/target";
import type { Project } from "../../../../core/types";
import { useBlobUrl } from "../../../hooks/useBlobUrl";
import { gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import { cn } from "../../../lib/cn";
import { choosePictureVersion } from "../../bookActions";
import { useGuideT } from "../../intl";

/** Most prints in the deck: the newest, and the one in the book if it is older. */
const DECK_MAX = 7;
const GAP = 8;

export interface DeckPreview {
  blobId: string;
  number: number;
}

export function VersionDeck({
  project,
  target,
  aspect,
  size = 44,
  onPreview,
  onHistory,
  historyCount = 0,
  tone = "paper",
  className,
}: {
  project: Project;
  target: GuideTarget;
  /** Width / height of one print. */
  aspect: number;
  /** Width of one print, in px. */
  size?: number;
  /** Pointing at a print shows it on the picture; null puts the picture back. */
  onPreview?: (preview: DeckPreview | null) => void;
  /** Opens the picture's full history. */
  onHistory?: () => void;
  /** How many things were asked of the picture, shown on the history button. */
  historyCount?: number;
  tone?: "paper" | "dark";
  className?: string;
}) {
  const t = useGuideT("history");
  const root = useRef<HTMLDivElement>(null);
  const spread = useRef(false);
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const locked = target.kind === "person" && pagesLocked(project);

  const all = useMemo(
    () => pictureTimeline(project, target).filter((item): item is TimelineVersion => item.type === "version"),
    [project, target],
  );
  const deck = useMemo(() => {
    const newest = all.slice(-DECK_MAX);
    const current = all.find((v) => v.current);
    return current && !newest.includes(current) ? [current, ...newest.slice(1)] : newest;
  }, [all]);
  const idsKey = deck.map((v) => v.id).join("|");
  const currentId = deck.find((v) => v.current)?.id ?? null;
  const height = Math.round(size / aspect);
  const width = deck.length * size + (deck.length - 1) * GAP;

  const cards = () => gsap.utils.toArray<HTMLElement>("[data-deck-card]", root.current);

  /** Where each print lies: fanned behind the one in the book, or dealt out in a row. */
  const layout = (open: boolean, duration: number) => {
    const list = cards();
    const n = list.length;
    const mid = (n - 1) / 2;
    const at = Math.max(0, list.findIndex((card) => card.dataset.current === "true"));
    list.forEach((card, i) => {
      const fromCurrent = i - at;
      const vars = open || n < 2
        ? { x: (i - mid) * (size + GAP), y: card.dataset.current === "true" ? -4 : 0, rotate: 0, scale: 1 }
        : {
            x: fromCurrent * size * 0.32,
            y: Math.abs(fromCurrent) * 3,
            rotate: fromCurrent * 9,
            scale: i === at ? 1 : 0.92,
          };
      gsap.to(card, {
        ...vars,
        zIndex: open ? i + 1 : n - Math.abs(fromCurrent),
        duration,
        ease: open ? "back.out(1.4)" : "expo.out",
        delay: open ? Math.abs(i - mid) * 0.025 : 0,
        overwrite: "auto",
      });
      gsap.to(card.querySelector("[data-deck-number]"), {
        autoAlpha: open ? 1 : 0,
        y: open ? 0 : -4,
        duration: duration * 0.7,
        overwrite: "auto",
      });
    });
  };

  const { contextSafe } = useGSAP(
    () => {
      const reduce = prefersReducedMotion();
      const coarse = window.matchMedia("(pointer: coarse)").matches;
      spread.current = spread.current || coarse || reduce;
      layout(spread.current, 0);
      const list = cards();
      if (!seen.current) {
        seen.current = new Set(deck.map((v) => v.id));
        if (!reduce) gsap.from(list, { y: 12, autoAlpha: 0, duration: 0.6, stagger: 0.05, ease: "expo.out" });
        return;
      }
      // A version that just arrived flies in from the picture above.
      const arrived = list.filter((card) => !seen.current!.has(card.dataset.versionId ?? ""));
      seen.current = new Set(deck.map((v) => v.id));
      if (arrived.length) {
        setFresh(arrived.at(-1)?.dataset.versionId ?? null);
        if (!reduce) {
          gsap.from(arrived, {
            y: -90,
            scale: 1.7,
            rotate: -16,
            autoAlpha: 0,
            duration: 1,
            ease: "back.out(1.3)",
            clearProps: "opacity,visibility",
          });
        }
      }
    },
    { scope: root, dependencies: [idsKey, currentId] },
  );

  const open = contextSafe((on: boolean) => {
    if (prefersReducedMotion() || window.matchMedia("(pointer: coarse)").matches) return;
    if (spread.current === on) return;
    spread.current = on;
    layout(on, on ? 0.55 : 0.5);
    if (!on) onPreview?.(null);
  });

  const press = contextSafe((card: HTMLElement) => {
    if (prefersReducedMotion()) return;
    gsap.fromTo(card, { scale: 0.9 }, { scale: 1, duration: 0.5, ease: "back.out(3)" });
  });

  // The new dot goes once the reader has looked at the deck.
  useEffect(() => {
    if (!fresh) return;
    const timer = window.setTimeout(() => setFresh(null), 12_000);
    return () => window.clearTimeout(timer);
  }, [fresh]);

  if (deck.length < 2 && !onHistory) return null;

  return (
    <div className={cn("flex items-center gap-3", className)}>
      {deck.length >= 2 && (
        <div
          ref={root}
          role="group"
          aria-label={t("versions", { count: all.length })}
          onPointerEnter={() => open(true)}
          onPointerLeave={() => open(false)}
          onFocusCapture={() => open(true)}
          onBlurCapture={(event) => {
            if (!root.current?.contains(event.relatedTarget as Node | null)) open(false);
          }}
          className="relative shrink-0"
          style={{ width, height: height + 22 }}
        >
          {deck.map((version) => (
            <DeckCard
              key={version.id}
              version={version}
              width={size}
              height={height}
              left={width / 2 - size / 2}
              fresh={fresh === version.id && !version.current}
              tone={tone}
              disabled={locked}
              onPreview={(on) => onPreview?.(on ? { blobId: version.blobId, number: version.number } : null)}
              onChoose={(card) => {
                press(card);
                setFresh(null);
                onPreview?.(null);
                if (!version.current) void choosePictureVersion(target, version.id);
              }}
            />
          ))}
        </div>
      )}
      {onHistory && (
        <button
          type="button"
          onClick={onHistory}
          className={cn(
            "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-500",
            tone === "dark"
              ? "bg-white/10 text-white hover:bg-white/20"
              : "bg-white text-ink-700 shadow-soft ring-1 ring-ink-900/5 hover:text-ink-900",
          )}
        >
          <History className="size-3.5" aria-hidden />
          {t("open")}
          {historyCount > 0 && (
            <span className="rounded-full bg-ink-900/[0.06] px-1.5 text-[10px] tabular-nums text-ink-500">
              {historyCount}
            </span>
          )}
        </button>
      )}
    </div>
  );
}

function DeckCard({
  version,
  width,
  height,
  left,
  fresh,
  tone,
  disabled,
  onPreview,
  onChoose,
}: {
  version: TimelineVersion;
  width: number;
  height: number;
  left: number;
  fresh: boolean;
  tone: "paper" | "dark";
  disabled: boolean;
  onPreview: (on: boolean) => void;
  onChoose: (card: HTMLElement) => void;
}) {
  const t = useGuideT("history");
  const url = useBlobUrl(version.blobId, "thumb");
  return (
    <button
      type="button"
      data-deck-card
      data-version-id={version.id}
      data-current={version.current ? "true" : "false"}
      disabled={disabled && !version.current}
      onPointerEnter={() => onPreview(true)}
      onPointerLeave={() => onPreview(false)}
      onFocus={() => onPreview(true)}
      onBlur={() => onPreview(false)}
      onClick={(event) => onChoose(event.currentTarget)}
      aria-pressed={version.current}
      aria-label={version.current ? t("versionInBook", { n: version.number }) : t("useVersion", { n: version.number })}
      className="group/card absolute top-0 flex flex-col items-center gap-1 focus-visible:outline-none disabled:cursor-default"
      style={{ left, width }}
    >
      <span
        className={cn(
          "relative block w-full overflow-hidden rounded-md bg-[#efe6d6] shadow-[0_6px_14px_-6px_rgb(20_22_58/0.45)] ring-2 transition-[box-shadow] duration-300 group-focus-visible/card:ring-ink-500",
          version.current ? "ring-magic-500" : "ring-white group-hover/card:ring-ink-200",
        )}
        style={{ height }}
      >
        {url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" className="size-full object-cover object-top" draggable={false} />
        )}
        {fresh && (
          <span aria-hidden className="absolute top-1 right-1 flex size-2.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-magic-400 motion-reduce:animate-none" />
            <span className="relative size-2.5 rounded-full bg-magic-500 ring-2 ring-white" />
          </span>
        )}
      </span>
      <span
        data-deck-number
        aria-hidden
        className={cn(
          "text-[10px] font-semibold tabular-nums",
          version.current ? "text-magic-600" : tone === "dark" ? "text-white/70" : "text-ink-400",
        )}
      >
        {version.number}
      </span>
    </button>
  );
}
