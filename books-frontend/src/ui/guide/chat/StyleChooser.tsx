"use client";

/**
 * The chat's "which look?" question: a preview of one look over a strip of
 * all of them.
 *
 * The preview shows the look's pictures the way the editor's picker spreads
 * them (one large, two stacked beside it; every picture whole and 4:3). The
 * strip below holds one small picture per look and scrolls sideways, so ten
 * looks or fifty take the same room.
 *
 * Browsing never chooses: hovering a look in the strip (after a short pause,
 * so sweeping across it stays calm), tapping it, or moving to it with the
 * arrow keys brings it up in the preview, and on a touch screen a swipe
 * across the preview moves to the next or previous look. Tapping the preview
 * or "Use this look" is the answer, as one tap is everywhere else in the chat.
 *
 * Motion (GSAP): a look picked from the strip grows out of its small picture
 * into the large spot while its other two pictures deal in beside it; a swipe
 * slides the next look in from the side. The look being replaced fades out
 * underneath, so a quick change of mind simply starts the next one. A search
 * glides the remaining looks together (Flip). Nothing moves on its own.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Search, Sparkles } from "lucide-react";
import type { ArtStyleDefinition } from "../../../core/config/artStyles";
import { ART_STYLE_PRESETS } from "../../../core/config/options";
import { cn } from "../../lib/cn";
import { Flip, gsap, Observer, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { useStylePreviewUrls, useStyleStrip } from "../../hooks/useStylePreviews";
import { useGuideT } from "../intl";
import { DURATION, GSAP_EASE, GSAP_EASE_TRAVEL } from "../motion";
import { WELL_FIELD_CLASS, WellButton } from "./wellKit";

/** The most pictures the preview shows of one look. */
const PICTURES = 3;
/** Pause before a hovered look comes up, so sweeping across the strip stays calm (ms). */
const HOVER_INTENT = 120;
/** How far a finger must travel across the preview to count as a swipe (px). */
const SWIPE = 40;

const SWATCH = new Map(ART_STYLE_PRESETS.map((preset) => [preset.id, preset.swatch]));
const DEFAULT_SWATCH = "from-violet-200 via-fuchsia-100 to-pink-200";

/**
 * Where each picture sits in the preview, in percent of the preview box
 * (left, top, width, height), by how many pictures there are.
 *
 * In shares of the box width S with a gap g = 0.025 S: the two small pictures
 * are w wide and the large one is exactly as tall as both plus the gap, so it
 * is 2w + g/0.75 wide. Filling the width gives w = 0.31389 S, a large picture
 * of 0.66111 S, and a box 0.49583 S tall (aspect 2.0168). Two pictures sit
 * side by side; one sits centred at the large picture's size.
 */
const SLOTS: Record<number, readonly (readonly [number, number, number, number])[]> = {
  1: [[16.944, 0, 66.111, 100]],
  2: [
    [0, 13.13, 48.75, 73.74],
    [51.25, 13.13, 48.75, 73.74],
  ],
  3: [
    [0, 0, 66.111, 100],
    [68.611, 0, 31.389, 47.479],
    [68.611, 52.521, 31.389, 47.479],
  ],
};

/** How a newly previewed look arrives. */
type Enter =
  | { kind: "none" }
  /** Out of its small picture in the strip, measured just before. */
  | { kind: "grow"; from: DOMRect }
  /** From the side: 1 from the right (next), -1 from the left (previous). */
  | { kind: "slide"; dir: 1 | -1 };

interface SheetEntry {
  key: number;
  style: ArtStyleDefinition;
  enter: Enter;
  leaving: boolean;
}

export function StyleChooser({
  styles,
  initialId,
  onChoose,
}: {
  styles: readonly ArtStyleDefinition[];
  /** The look previewed first; the first look when it is not one of `styles`. */
  initialId?: string | null;
  onChoose: (style: ArtStyleDefinition) => void;
}) {
  const t = useGuideT("chrome");
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return styles;
    return styles.filter((style) => `${style.label} ${style.description}`.toLocaleLowerCase().includes(needle));
  }, [query, styles]);

  const nextKey = useRef(0);
  const [sheets, setSheets] = useState<SheetEntry[]>(() => {
    const first = styles.find((style) => style.id === initialId) ?? styles[0];
    return first ? [{ key: nextKey.current++, style: first, enter: { kind: "none" }, leaving: false }] : [];
  });
  // Looks are kept by id and read fresh, so a config that arrives later (names, pictures) shows at once.
  const latest = (style: ArtStyleDefinition) => styles.find((each) => each.id === style.id) ?? style;
  const focused = sheets.at(-1) ? latest(sheets.at(-1)!.style) : null;

  /** Bring a look up in the preview. */
  const preview = (style: ArtStyleDefinition, enter: Enter) => {
    setSheets((current) => {
      if (current.at(-1)?.style.id === style.id) return current;
      // The ones on screen fade out underneath; past a couple, the oldest just go.
      const going = current.slice(-2).map((sheet) => ({ ...sheet, leaving: true }));
      return [...going, { key: nextKey.current++, style, enter, leaving: false }];
    });
  };
  const gone = (key: number) => setSheets((current) => current.filter((sheet) => sheet.key !== key));

  // The config can arrive after the first render; a search can hide the look on show.
  useEffect(() => {
    if (shown.length === 0) return;
    if (!focused) preview(shown[0]!, { kind: "none" });
    else if (!shown.some((style) => style.id === focused.id)) preview(shown[0]!, { kind: "slide", dir: 1 });
    // `preview` only sets state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, focused?.id]);

  const index = focused ? shown.findIndex((style) => style.id === focused.id) : -1;
  const stage = useRef<HTMLDivElement | null>(null);
  const { contextSafe } = useGSAP({ scope: stage });

  /** Move through the looks in order; at either end the preview gives a small nudge instead. */
  const step = contextSafe((dir: 1 | -1) => {
    const next = shown[index + dir];
    if (next) {
      preview(next, prefersReducedMotion() ? { kind: "none" } : { kind: "slide", dir });
      return;
    }
    if (!stage.current || prefersReducedMotion()) return;
    gsap.fromTo(stage.current, { x: -dir * 14 }, { x: 0, duration: DURATION.slow, ease: GSAP_EASE, overwrite: true });
  });

  // A swipe across the preview (touch only) moves to the next or previous look.
  const button = useRef<HTMLButtonElement | null>(null);
  const swipedAt = useRef(0);
  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    const target = button.current;
    if (!target) return;
    const observer = Observer.create({
      target,
      type: "touch",
      dragMinimum: 6,
      onRelease: (self) => {
        const dx = (self.x ?? 0) - (self.startX ?? 0);
        const dy = (self.y ?? 0) - (self.startY ?? 0);
        if (Math.abs(dx) < SWIPE || Math.abs(dx) < Math.abs(dy) * 1.2) return;
        swipedAt.current = Date.now();
        stepRef.current(dx < 0 ? 1 : -1);
      },
    });
    return () => observer.kill();
  }, []);

  // The strip: keep the previewed look in view and know whether it can scroll further.
  const strip = useRef<HTMLDivElement | null>(null);
  const [edges, setEdges] = useState({ back: false, forward: false });
  const measureEdges = () => {
    const el = strip.current;
    if (!el) return;
    setEdges({ back: el.scrollLeft > 4, forward: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  };
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    measureEdges();
    const resize = new ResizeObserver(measureEdges);
    resize.observe(el);
    return () => resize.disconnect();
  }, [shown.length]);
  useEffect(() => {
    const el = strip.current;
    const thumb = focused && el?.querySelector<HTMLElement>(`[data-style-thumb="${CSS.escape(focused.id)}"]`);
    if (!el || !thumb) return;
    // Scroll the strip only (scrollIntoView would also scroll the chat).
    const left = thumb.offsetLeft - el.offsetLeft;
    const pad = 24;
    let target: number | null = null;
    if (left < el.scrollLeft + pad) target = left - pad;
    else if (left + thumb.offsetWidth > el.scrollLeft + el.clientWidth - pad) {
      target = left + thumb.offsetWidth - el.clientWidth + pad;
    }
    if (target !== null) el.scrollTo({ left: Math.max(0, target), behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [focused?.id]);
  const page = (dir: 1 | -1) => {
    const el = strip.current;
    if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  };

  // Search glides the remaining looks together instead of letting them jump.
  const flipState = useRef<Flip.FlipState | null>(null);
  const search = (value: string) => {
    if (strip.current && !prefersReducedMotion()) {
      flipState.current = Flip.getState(strip.current.querySelectorAll("[data-style-thumb]"));
    }
    setQuery(value);
  };
  useLayoutEffect(() => {
    const state = flipState.current;
    flipState.current = null;
    measureEdges();
    if (!state || !strip.current) return;
    Flip.from(state, {
      targets: strip.current.querySelectorAll("[data-style-thumb]"),
      duration: DURATION.slow,
      ease: GSAP_EASE_TRAVEL,
      scale: false,
      onEnter: (els) => gsap.fromTo(els, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: DURATION.base, ease: GSAP_EASE }),
    });
  }, [shown]);

  // Keyboard: the strip is one tab stop; the arrow keys move between looks.
  const thumbKeys = (event: React.KeyboardEvent<HTMLElement>, at: number) => {
    const to =
      event.key === "ArrowRight" ? at + 1 : event.key === "ArrowLeft" ? at - 1 : event.key === "Home" ? 0 : event.key === "End" ? shown.length - 1 : null;
    if (to === null || !shown[to]) return;
    event.preventDefault();
    strip.current?.querySelector<HTMLElement>(`[data-style-thumb="${CSS.escape(shown[to]!.id)}"]`)?.focus();
  };

  return (
    <div className="flex w-full min-w-0 flex-col gap-3">
      {focused && (
        <>
          <button
            ref={button}
            type="button"
            aria-label={t("chooseStyle", { style: focused.label })}
            onClick={() => {
              // The tap that ends a swipe is not an answer.
              if (Date.now() - swipedAt.current < 400) return;
              onChoose(focused);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                event.preventDefault();
                step(event.key === "ArrowRight" ? 1 : -1);
              }
            }}
            className="group relative z-10 block w-full touch-pan-y rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400 focus-visible:ring-offset-4"
          >
            <div
              ref={stage}
              className="relative aspect-[2.0168] w-full transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-0.5"
            >
              {sheets.map((sheet) => (
                <Sheet key={sheet.key} entry={{ ...sheet, style: latest(sheet.style) }} onGone={() => gone(sheet.key)} />
              ))}
            </div>
          </button>
          <div className="flex items-start gap-3">
            <Caption key={focused.id} style={focused} />
            <WellButton kind="commit" size="sm" onClick={() => onChoose(focused)} className="mt-0.5">
              {t("useThisLook")}
            </WellButton>
          </div>
        </>
      )}

      {styles.length > 8 && (
        <label className="relative block sm:max-w-60">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-400" />
          <span className="sr-only">{t("searchStyles")}</span>
          <input
            type="search"
            value={query}
            onChange={(event) => search(event.target.value)}
            placeholder={t("searchStyles")}
            className={cn("h-9 w-full pr-3 pl-9", WELL_FIELD_CLASS)}
          />
        </label>
      )}

      <div className="group/strip relative">
        <div
          ref={strip}
          onScroll={measureEdges}
          className={cn(
            "-mx-1 flex gap-2.5 overflow-x-auto overscroll-x-contain px-1 pt-1 pb-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
            // Soft edges where more looks wait out of sight.
            edges.back && edges.forward
              ? "[mask-image:linear-gradient(to_right,transparent,black_20px,black_calc(100%-20px),transparent)]"
              : edges.forward
                ? "[mask-image:linear-gradient(to_right,black_calc(100%-20px),transparent)]"
                : edges.back && "[mask-image:linear-gradient(to_right,transparent,black_20px)]",
          )}
        >
          {shown.map((style, at) => (
            <Thumb
              key={style.id}
              style={style}
              current={style.id === focused?.id}
              tabbable={style.id === focused?.id || (index === -1 && at === 0)}
              onPreview={(from) => preview(style, prefersReducedMotion() ? { kind: "none" } : { kind: "grow", from })}
              onKeyDown={(event) => thumbKeys(event, at)}
            />
          ))}
        </div>
        {/* With a mouse, arrows wait at the strip's ends while there is more to see. */}
        <StripArrow side="left" label={t("earlierLooks")} shown={edges.back} onClick={() => page(-1)}>
          <ChevronLeft className="size-4" aria-hidden />
        </StripArrow>
        <StripArrow side="right" label={t("moreLooks")} shown={edges.forward} onClick={() => page(1)}>
          <ChevronRight className="size-4" aria-hidden />
        </StripArrow>
      </div>
      {shown.length === 0 && <p className="px-0.5 py-4 text-center text-sm text-ink-500">{t("noStyleMatches")}</p>}
    </div>
  );
}

/** One look's pictures laid out in the preview, arriving and leaving on its own. */
function Sheet({ entry, onGone }: { entry: SheetEntry; onGone: () => void }) {
  const { style, enter, leaving } = entry;
  const strip = useStyleStrip({ key: style.id, adminExamples: style.examples, limit: PICTURES });
  const urls = useStylePreviewUrls(strip);
  const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set());
  const images = urls.filter((url) => !broken.has(url)).slice(0, PICTURES);
  const slots = SLOTS[Math.max(images.length, 1)]!;
  const root = useRef<HTMLDivElement | null>(null);
  const goneRef = useRef(onGone);
  goneRef.current = onGone;

  // Arrive.
  useGSAP(
    () => {
      const el = root.current;
      if (!el || enter.kind === "none" || prefersReducedMotion()) return;
      if (enter.kind === "slide") {
        gsap.from(el, { xPercent: 9 * enter.dir, opacity: 0, duration: DURATION.slow, ease: GSAP_EASE });
        return;
      }
      const [main, ...rest] = gsap.utils.toArray<HTMLElement>("[data-slot]", el);
      if (!main) return;
      const to = main.getBoundingClientRect();
      if (to.width > 0) {
        gsap.from(main, {
          x: enter.from.left - to.left,
          y: enter.from.top - to.top,
          scale: enter.from.width / to.width,
          transformOrigin: "0 0",
          duration: DURATION.travel,
          ease: GSAP_EASE,
        });
      }
      gsap.from(rest, { opacity: 0, y: 12, scale: 0.94, duration: DURATION.slow, ease: GSAP_EASE, stagger: 0.07, delay: 0.14 });
    },
    { scope: root },
  );

  // Leave: fade out underneath the look replacing it, then let go.
  useGSAP(
    () => {
      const el = root.current;
      if (!leaving || !el) return;
      if (prefersReducedMotion()) {
        goneRef.current();
        return;
      }
      gsap.to(el, {
        opacity: 0,
        scale: 0.985,
        duration: DURATION.base,
        ease: GSAP_EASE,
        overwrite: "auto",
        onComplete: () => goneRef.current(),
      });
    },
    { scope: root, dependencies: [leaving] },
  );

  return (
    <div ref={root} aria-hidden className="pointer-events-none absolute inset-0">
      {slots.map(([left, top, width, height], i) => {
        const url = images[i];
        return (
          <div
            key={i}
            data-slot
            style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}
            className={cn(
              "absolute overflow-hidden rounded-[4px] bg-ink-100 ring-[3px] ring-white will-change-transform",
              "shadow-[0_1px_2px_rgb(20_22_58/0.08),0_14px_30px_-16px_rgb(20_22_58/0.4)]",
              !url && "bg-linear-to-br",
              !url && (SWATCH.get(style.id) ?? DEFAULT_SWATCH),
            )}
          >
            {url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={url}
                alt=""
                draggable={false}
                decoding="async"
                onError={() => setBroken((current) => new Set(current).add(url))}
                // Fades in once loaded, rather than popping in over the grey.
                ref={(img) => {
                  if (img?.complete && img.naturalWidth > 0) img.dataset.loaded = "";
                }}
                onLoad={(event) => void (event.currentTarget.dataset.loaded = "")}
                className="size-full object-cover opacity-0 transition-opacity duration-300 select-none data-loaded:opacity-100"
              />
            ) : (
              <span className="flex size-full items-center justify-center text-magic-400">
                <Sparkles className="size-6" />
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** The previewed look's name and line; each new look's words fade in. */
function Caption({ style }: { style: ArtStyleDefinition }) {
  const root = useRef<HTMLDivElement | null>(null);
  useGSAP(
    () => {
      if (!root.current || prefersReducedMotion()) return;
      gsap.from(root.current, { opacity: 0, y: 5, duration: DURATION.slow, ease: GSAP_EASE });
    },
    { scope: root },
  );
  return (
    <div ref={root} className="min-w-0 flex-1" aria-live="polite">
      <p className="truncate font-display text-[15px] leading-tight font-medium text-ink-900">{style.label}</p>
      {style.description && (
        <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-ink-500 italic">{style.description}</p>
      )}
    </div>
  );
}

/** One look in the strip: its first picture and its name. */
function Thumb({
  style,
  current,
  tabbable,
  onPreview,
  onKeyDown,
}: {
  style: ArtStyleDefinition;
  current: boolean;
  /** The strip's one tab stop. */
  tabbable: boolean;
  onPreview: (from: DOMRect) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const strip = useStyleStrip({ key: style.id, adminExamples: style.examples, limit: 1 });
  const [image] = useStylePreviewUrls(strip);
  const [broken, setBroken] = useState(false);
  const picture = useRef<HTMLSpanElement | null>(null);
  const intent = useRef<number | null>(null);
  const warmed = useRef(false);
  useEffect(() => () => void (intent.current !== null && window.clearTimeout(intent.current)), []);
  const show = () => {
    if (picture.current) onPreview(picture.current.getBoundingClientRect());
  };
  // Start fetching the look's other pictures as soon as the pointer arrives.
  const warm = () => {
    if (warmed.current) return;
    warmed.current = true;
    for (const example of style.examples.slice(0, PICTURES)) new Image().src = example.imageUrl;
  };
  return (
    <button
      type="button"
      data-style-thumb={style.id}
      aria-pressed={current}
      tabIndex={tabbable ? 0 : -1}
      onPointerEnter={(event) => {
        if (event.pointerType !== "mouse") return;
        warm();
        intent.current = window.setTimeout(show, HOVER_INTENT);
      }}
      onPointerLeave={() => {
        if (intent.current !== null) window.clearTimeout(intent.current);
        intent.current = null;
      }}
      onClick={show}
      onFocus={(event) => {
        if (event.currentTarget.matches(":focus-visible")) show();
      }}
      onKeyDown={onKeyDown}
      className="group w-20 shrink-0 text-left focus-visible:outline-none"
    >
      <span
        ref={picture}
        className={cn(
          "block aspect-4/3 overflow-hidden rounded-md bg-ink-100 shadow-[0_1px_2px_rgb(20_22_58/0.08),0_6px_14px_-8px_rgb(20_22_58/0.35)] transition duration-300 ease-out",
          current
            ? "ring-2 ring-magic-500 ring-offset-2 ring-offset-[#fffdf8]"
            : "ring-2 ring-white group-hover:-translate-y-0.5 group-hover:ring-magic-200",
          "group-focus-visible:ring-magic-400",
          (!image || broken) && "bg-linear-to-br",
          (!image || broken) && (SWATCH.get(style.id) ?? DEFAULT_SWATCH),
        )}
      >
        {image && !broken && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setBroken(true)}
            className="size-full object-cover select-none"
          />
        )}
      </span>
      <span
        className={cn(
          "mt-1.5 block truncate px-0.5 text-[11px] leading-tight transition-colors",
          current ? "font-medium text-ink-900" : "text-ink-500 group-hover:text-ink-800",
        )}
      >
        {style.label}
      </span>
    </button>
  );
}

function StripArrow({
  side,
  label,
  shown,
  onClick,
  children,
}: {
  side: "left" | "right";
  label: string;
  shown: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      tabIndex={-1}
      onClick={onClick}
      className={cn(
        // Centred on the small pictures, not on picture and name together.
        "absolute top-[calc(0.25rem+1.875rem)] hidden size-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-ink-700 shadow-[0_4px_12px_-4px_rgb(20_22_58/0.35)] ring-1 ring-ink-900/12 transition duration-200 hover:ring-magic-300 [@media(hover:hover)]:flex",
        side === "left" ? "left-0" : "right-0",
        shown ? "opacity-0 group-hover/strip:opacity-100" : "pointer-events-none opacity-0",
      )}
    >
      {children}
    </button>
  );
}
