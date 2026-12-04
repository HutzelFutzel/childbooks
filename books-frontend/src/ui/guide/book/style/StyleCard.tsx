"use client";

/**
 * One look as a card: a paper tile holding a hand of example plates, its name
 * and one line about it.
 *
 * The whole tile is a single button (choose this look). The plates sit above
 * it so they can be hovered or tapped to bring a picture forward, and the
 * button's arrow keys do the same for keyboard users. Leaving the card puts
 * the first picture back in front, so the grid always rests calm.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { Check } from "lucide-react";
import { gsap, prefersReducedMotion } from "../../../lib/gsap";
import { cn } from "../../../lib/cn";
import { useGuideT } from "../../intl";
import { MAX_PLATES, PlateStack } from "./PlateStack";

/** A faint paper grain, drawn once as an SVG noise tile. */
const PAPER_GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .35 0 0 0 0 .3 0 0 0 0 .25 0 0 0 .5 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

/** Shared by every card so the "Selected" tab slides from the old look to the new one. */
const SELECTED_TAB_ID = "guide-style-selected";

export function StyleCard({
  label,
  description,
  images,
  selected,
  disabled = false,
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
  const count = plates.length;
  const [front, setFront] = useState(0);
  const [fanned, setFanned] = useState(false);
  const stage = useRef<HTMLDivElement | null>(null);
  const tilt = useRef<{ x: gsap.QuickToFunc; y: gsap.QuickToFunc } | null>(null);

  // Pictures can arrive late (a reader's own covers load after the admin's).
  useEffect(() => {
    if (front >= Math.max(count, 1)) setFront(0);
  }, [count, front]);

  useEffect(() => {
    const el = stage.current;
    if (!el || prefersReducedMotion()) return;
    gsap.set(el, { transformPerspective: 900 });
    tilt.current = {
      x: gsap.quickTo(el, "rotationX", { duration: 0.6, ease: "power3.out" }),
      y: gsap.quickTo(el, "rotationY", { duration: 0.6, ease: "power3.out" }),
    };
    return () => {
      gsap.killTweensOf(el);
      tilt.current = null;
    };
  }, []);

  const choose = () => {
    if (!disabled) onSelect?.();
  };
  const cycle = (step: number) => {
    if (count > 1) setFront((current) => (current + step + count) % count);
  };
  const rest = () => {
    setFanned(false);
    setFront(0);
    tilt.current?.x(0);
    tilt.current?.y(0);
  };

  return (
    <div
      data-style-card
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setFanned(true);
      }}
      onPointerMove={(event) => {
        if (event.pointerType !== "mouse" || !tilt.current) return;
        const box = event.currentTarget.getBoundingClientRect();
        const px = (event.clientX - box.left) / box.width - 0.5;
        const py = (event.clientY - box.top) / box.height - 0.5;
        tilt.current.y(px * 7);
        tilt.current.x(-py * 5);
      }}
      onPointerLeave={rest}
      className={cn(
        "group/card relative rounded-[1.4rem] bg-[#fffdf9] p-3 transition-[box-shadow,outline-color] duration-300 sm:p-4",
        "shadow-soft ring-1 ring-ink-900/6 outline-2 outline-offset-2 outline-transparent hover:shadow-lifted",
        "has-[button:focus-visible]:outline-magic-400",
        selected && "ring-2 ring-ink-900",
        feature && "@xl:flex @xl:items-center @xl:gap-6",
      )}
    >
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
        onClick={choose}
        onFocus={() => setFanned(true)}
        onBlur={rest}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") cycle(1);
          else if (event.key === "ArrowLeft") cycle(-1);
          else return;
          event.preventDefault();
        }}
        className="absolute inset-0 z-0 cursor-pointer rounded-[inherit] focus-visible:outline-none disabled:cursor-default"
      />
      {selected && (
        <motion.span
          layoutId={SELECTED_TAB_ID}
          transition={{ type: "spring", stiffness: 420, damping: 36 }}
          className="pointer-events-none absolute -top-3 right-5 z-20 flex items-center gap-1 rounded-full bg-ink-900 py-1 pr-3 pl-2 text-[10px] font-semibold tracking-[0.12em] text-white uppercase shadow-soft"
        >
          <Check className="size-3" strokeWidth={3} aria-hidden />
          {t("styleSelected")}
        </motion.span>
      )}
      <div
        className={cn("pointer-events-none relative z-10", feature && "@xl:w-[56%] @xl:shrink-0")}
      >
        <div ref={stage} className="relative aspect-16/10">
          <PlateStack
            images={plates}
            front={front}
            fanned={fanned}
            onPromote={setFront}
            onChoose={choose}
            onImageError={(url) => setBroken((current) => new Set(current).add(url))}
            enterDelay={0.08 + Math.min(index, 8) * 0.05}
            className="absolute inset-0 *:pointer-events-auto"
          />
        </div>
      </div>
      <div className={cn("pointer-events-none relative z-10 mt-3 flex items-end gap-3 px-1", feature && "@xl:mt-0 @xl:flex-1")}>
        <div className="min-w-0 flex-1">
          {eyebrow && (
            <span className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-ink-500 uppercase">
              {eyebrow}
            </span>
          )}
          <h3 className={cn("font-display leading-tight font-medium text-ink-900", feature ? "text-xl" : "text-lg")}>
            {label}
          </h3>
          {description && (
            <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-ink-500 italic">{description}</p>
          )}
          {hint && <p className="mt-2 text-sm leading-snug text-ink-600">{hint}</p>}
        </div>
        {count > 1 && (
          <span className="mb-1 flex shrink-0 items-center gap-1" aria-hidden>
            {plates.map((_, i) => (
              <span
                key={i}
                className={cn(
                  "h-1.5 rounded-full transition-all duration-300",
                  i === front ? "w-4 bg-ink-900" : "w-1.5 bg-ink-200",
                )}
              />
            ))}
          </span>
        )}
      </div>
    </div>
  );
}
