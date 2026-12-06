"use client";

/**
 * One look as a card: a paper tile holding a hand of example plates, its name
 * and one line about it.
 *
 * The whole tile is a single button: choose this look.
 *
 * Its hand of pictures spreads out, every picture whole, while the card has
 * the reader's attention:
 *   - mouse: while the pointer is over the card;
 *   - keyboard: while the card's button has visible focus;
 *   - touch (no hover): while the card crosses the middle of the scrolling
 *     view, so scrolling through the looks opens each in turn. A
 *     tap also presses the pictures down a little before it chooses.
 * The card's deeper shadow fades in alongside, on its own layer.
 *
 * With a mouse (or keyboard), the spread also pops out of the grid: the
 * pictures rise onto a floating paper panel about a quarter larger than the
 * card, so the spread pictures are big enough to judge, while the other cards
 * dim. It grows up and sideways from its bottom edge so the name stays in
 * view, and shifts itself to stay inside the scrolling view. The card sits
 * above its neighbours until the panel has fully settled back. Touch screens
 * spread in place: a pop-out would run off a phone.
 */
import { useMemo, useRef, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { Check } from "lucide-react";
import { cn } from "../../../lib/cn";
import { gsap, prefersReducedMotion, ScrollTrigger, useGSAP } from "../../../lib/gsap";
import { useGuideT } from "../../intl";
import { DURATION, GSAP_EASE, layoutMove, moveBase } from "../../motion";
import { MAX_PLATES, PlateStack, SPREAD_IN, SPREAD_OUT } from "./PlateStack";

/** A faint paper grain, drawn once as an SVG noise tile. */
const PAPER_GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .35 0 0 0 0 .3 0 0 0 0 .25 0 0 0 .5 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

/** How much larger the popped-out spread is than the card's picture area. */
const POP_SCALE = 1.24;
/** Room kept between the popped-out panel and the edges of the scrolling view, in pixels. */
const POP_MARGIN = 14;
/** How far the floating panel reaches past the pictures (matches its -inset-3), in pixels. */
const PANEL_INSET = 12;

/** Shared by every card so the "Selected" tab slides from the old look to the new one. */
const SELECTED_TAB_ID = "guide-style-selected";

export function StyleCard({
  label,
  description,
  images,
  selected,
  disabled = false,
  muted = false,
  onSelect,
  index = 0,
  feature = false,
  eyebrow,
  hint,
}: {
  label: string;
  description: string;
  images: readonly string[];
  selected: boolean;
  disabled?: boolean;
  /** Shown to browse but not to take (the book's look is already fixed). */
  muted?: boolean;
  onSelect?: () => void;
  /** Position in the grid, for the deal-in stagger. */
  index?: number;
  /** A wide card: plates on the left, words on the right (the drawing's own look). */
  feature?: boolean;
  /** A small label over the name. */
  eyebrow?: ReactNode;
  /** A longer line under the description. */
  hint?: ReactNode;
}) {
  const t = useGuideT("chrome");
  // A picture that will not load leaves the hand rather than showing a broken frame.
  const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set());
  const plates = useMemo(
    () => images.filter((url) => !broken.has(url)).slice(0, MAX_PLATES),
    [images, broken],
  );
  const card = useRef<HTMLDivElement | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);
  const popBase = useRef<HTMLDivElement | null>(null);
  const pop = useRef<HTMLDivElement | null>(null);
  const panel = useRef<HTMLSpanElement | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [inView, setInView] = useState(false);
  const active = hovered || focused || inView;
  // Only a pointer that can hover (or the keyboard) pops the spread out of the grid.
  // A look with no pictures yet has nothing worth enlarging.
  const popped = (hovered || focused) && !feature && plates.length > 0;

  const { contextSafe } = useGSAP(
    () => {
      // Touch screens have no hover: the card in the middle of the view is the one "hovered".
      const media = gsap.matchMedia();
      media.add("(hover: none) and (prefers-reduced-motion: no-preference)", () => {
        const el = card.current;
        if (!el) return;
        const trigger = ScrollTrigger.create({
          trigger: el,
          scroller: el.closest<HTMLElement>("[data-style-scroller]") ?? undefined,
          // Open while the card crosses the middle of the view: one card at a time.
          start: "top 55%",
          end: "bottom 55%",
          onToggle: (self) => setInView(self.isActive),
        });
        return () => {
          trigger.kill();
          setInView(false);
        };
      });
      return () => media.revert();
    },
    { scope: card },
  );

  // Pop the spread out of the grid, or settle it back.
  useGSAP(
    () => {
      const base = popBase.current;
      const el = pop.current;
      const sheet = panel.current;
      const tile = card.current;
      if (!base || !el || !sheet || !tile) return;
      const canPop = window.matchMedia("(hover: hover)").matches && !prefersReducedMotion();
      if (!popped || !canPop) {
        gsap.to(el, {
          scale: 1,
          x: 0,
          y: 0,
          ...SPREAD_OUT,
          overwrite: "auto",
          // Stay above the neighbours until the panel has fully landed.
          onComplete: () => void gsap.set(tile, { clearProps: "zIndex" }),
        });
        gsap.to(sheet, { opacity: 0, ...SPREAD_OUT, overwrite: "auto" });
        return;
      }
      // Where the panel would land, growing up and sideways from its bottom edge.
      const home = base.getBoundingClientRect();
      const view = tile.closest<HTMLElement>("[data-style-scroller]")?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
      const bounds = {
        left: Math.max(view.left, 0) + POP_MARGIN,
        right: Math.min(view.right, innerWidth) - POP_MARGIN,
        top: Math.max(view.top, 0) + POP_MARGIN,
        bottom: Math.min(view.bottom, innerHeight) - POP_MARGIN,
      };
      // The paper panel reaches PANEL_INSET past the pictures on every side; it is what must fit.
      const room = Math.min(
        POP_SCALE,
        (bounds.right - bounds.left) / (home.width + 2 * PANEL_INSET),
        // Grow less rather than slide down over the name when there is little room above.
        (home.bottom - bounds.top) / (home.height + PANEL_INSET),
      );
      const scale = Math.max(1, room);
      const width = (home.width + 2 * PANEL_INSET) * scale;
      const left = home.left + home.width / 2 - width / 2;
      const top = home.bottom - (home.height + PANEL_INSET) * scale;
      // Nudge it back inside the view where it would still spill over an edge.
      let x = 0;
      if (left < bounds.left) x = bounds.left - left;
      else if (left + width > bounds.right) x = bounds.right - (left + width);
      let y = 0;
      if (top < bounds.top) y = bounds.top - top;
      else if (home.bottom > bounds.bottom) y = bounds.bottom - home.bottom;
      gsap.set(tile, { zIndex: 30 });
      gsap.to(el, { scale, x, y, ...SPREAD_IN, overwrite: "auto" });
      gsap.to(sheet, { opacity: 1, ...SPREAD_IN, overwrite: "auto" });
    },
    { scope: card, dependencies: [popped] },
  );

  // A tap presses the pictures down a touch, then lets them settle back.
  const press = contextSafe((down: boolean) => {
    if (!stage.current || prefersReducedMotion()) return;
    gsap.to(stage.current, {
      scale: down ? 0.975 : 1,
      duration: down ? DURATION.fast : DURATION.slow,
      ease: GSAP_EASE,
      overwrite: true,
    });
  });

  return (
    <div
      ref={card}
      data-style-card
      data-edit={selected ? "*:style" : undefined}
      data-active={active}
      data-popped={popped}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setHovered(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") setHovered(false);
      }}
      onPointerDown={(event) => {
        if (event.pointerType !== "mouse") press(true);
      }}
      onPointerUp={() => press(false)}
      onPointerCancel={() => press(false)}
      className={cn(
        "relative rounded-[1.6rem] bg-[#fffdf9] p-4 transition-[outline-color,opacity] duration-500 ease-out sm:p-5",
        "shadow-soft ring-1 ring-ink-900/6 outline-2 outline-offset-2 outline-transparent",
        "has-[button:focus-visible]:outline-magic-400",
        selected && "ring-2 ring-ink-900",
        // A look the reader can only browse steps back, but not while its own pictures are up:
        // the panel would turn see-through.
        muted && !popped && "opacity-55",
        feature && "@xl:flex @xl:items-center @xl:gap-6",
      )}
    >
      {/* The deeper shadow of an active card: its own layer, faded rather than repainted. */}
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 rounded-[inherit] shadow-lifted",
          "opacity-0 transition-opacity duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]",
          active && "opacity-100",
        )}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-[0.35] mix-blend-multiply"
        style={{ backgroundImage: PAPER_GRAIN }}
      />
      <button
        type="button"
        disabled={disabled}
        aria-pressed={selected}
        aria-label={t("chooseStyle", { style: label })}
        onClick={() => onSelect?.()}
        onFocus={(event) => setFocused(event.currentTarget.matches(":focus-visible"))}
        onBlur={() => setFocused(false)}
        className="absolute inset-0 z-0 cursor-pointer rounded-[inherit] focus-visible:outline-none disabled:cursor-default"
      />
      {selected && (
        <motion.span
          layoutId={SELECTED_TAB_ID}
          transition={{ ...layoutMove, opacity: moveBase }}
          // Steps aside while the pictures are popped out, so it never sits on one.
          initial={false}
          animate={{ opacity: popped ? 0 : 1 }}
          className="pointer-events-none absolute -top-3 right-5 z-20 flex items-center gap-1 rounded-full bg-ink-900 py-1 pr-3 pl-2 text-[10px] font-semibold tracking-[0.12em] text-white uppercase shadow-soft"
        >
          <Check className="size-3" strokeWidth={3} aria-hidden />
          {t("styleSelected")}
        </motion.span>
      )}
      <div
        className={cn("pointer-events-none relative z-10", feature && "@xl:w-[56%] @xl:shrink-0")}
      >
        <div ref={popBase} className="relative">
          <div
            ref={pop}
            // The pictures take clicks themselves, so a popped-out spread that reaches
            // past the card still chooses this look (and still counts as hovering it).
            onClick={() => {
              if (!disabled) onSelect?.();
            }}
            className={cn("pointer-events-auto relative origin-bottom will-change-transform", !disabled && "cursor-pointer")}
          >
            {/* The floating paper panel the popped-out spread rests on. */}
            <span
              ref={panel}
              aria-hidden
              className="pointer-events-none absolute -inset-3 rounded-[1.1rem] bg-[#fffdf9] opacity-0 shadow-[0_2px_6px_rgb(20_22_58/0.06),0_28px_60px_-20px_rgb(20_22_58/0.35)] ring-1 ring-ink-900/6"
            />
            <div ref={stage} className="relative aspect-16/10">
              <PlateStack
                images={plates}
                active={active}
                onImageError={(url) => setBroken((current) => new Set(current).add(url))}
                enterDelay={0.08 + Math.min(index, 8) * 0.05}
                className="absolute inset-0"
              />
            </div>
          </div>
        </div>
      </div>
      <div className={cn("pointer-events-none relative z-10 mt-3 px-1", feature && "@xl:mt-0 @xl:flex-1")}>
        {eyebrow && (
          <span className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-ink-500 uppercase">
            {eyebrow}
          </span>
        )}
        <h3 className="font-display text-xl leading-tight font-medium text-ink-900">
          {label}
        </h3>
        {description && (
          <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-ink-500 italic">{description}</p>
        )}
        {hint && <p className="mt-2 text-sm leading-snug text-ink-600">{hint}</p>}
      </div>
    </div>
  );
}
