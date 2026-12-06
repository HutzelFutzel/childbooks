"use client";

/**
 * The parts every card in the chat is built from, so a question about ages,
 * a cover, a style or a confirmation all feel like the same sketchbook:
 *
 * - `WellButton`: `commit` is the one thing the card is for (ink, warm
 *   highlight), `option` is one of several answers (paper, violet when
 *   chosen), `quiet` is a way out (text only). Paid steps keep `PaidAction`'s
 *   coral, so coral always means Sparks.
 * - `WellField`: a paper field with a violet focus halo, for numbers and short text.
 * - `WellPanel`: a lined inset that holds a list or a summary inside a card.
 * - `WellNote`: the card's explanatory line, in the guide's voice.
 * - `WellChip`: a small selectable pill (a person, a suggestion).
 * - `WellTile` in a `WellTileGroup`: one of a few explained answers, with the
 *   shared motion (tiles rise in, the chosen outline slides across).
 * - `WellLabel`, `WellHint`, `WellLink`: a group's heading, the pointer to the
 *   chat field, and a text-only action.
 */
import { forwardRef, useLayoutEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { Check, Loader2, MessageSquareText } from "lucide-react";
import { Flip, gsap, prefersReducedMotion, useGSAP } from "../../lib/gsap";
import { cn } from "../../lib/cn";
import { DURATION, GSAP_EASE, GSAP_EASE_TRAVEL } from "../motion";

export type WellButtonKind = "commit" | "option" | "quiet";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magic-400 focus-visible:ring-offset-2";

const BUTTON: Record<WellButtonKind, string> = {
  commit:
    "bg-linear-to-b from-ink-800 to-ink-900 text-white shadow-[0_4px_14px_-6px_rgba(20,22,58,0.55),inset_0_1px_0_rgba(255,255,255,0.14)] ring-1 ring-ink-900 hover:from-ink-700 hover:to-ink-800 disabled:from-ink-200 disabled:to-ink-200 disabled:text-ink-500 disabled:shadow-none disabled:ring-ink-200",
  option:
    "bg-[linear-gradient(180deg,#fff_0%,#fdfbf7_100%)] text-ink-900 shadow-[0_1px_2px_rgba(20,22,58,0.06),inset_0_1px_0_rgba(255,255,255,0.9)] ring-1 ring-ink-900/12 hover:ring-magic-300 hover:shadow-[0_4px_12px_-6px_rgba(124,58,237,0.35)] aria-pressed:bg-magic-50 aria-pressed:text-magic-900 aria-pressed:ring-2 aria-pressed:ring-magic-500",
  quiet: "text-ink-600 hover:bg-ink-900/5 hover:text-ink-900",
};

const SIZE = {
  md: "min-h-10 gap-1.5 rounded-full px-4 text-sm",
  sm: "min-h-9 gap-1.5 rounded-full px-3.5 text-[13px]",
} as const;

export const WellButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    kind?: WellButtonKind;
    size?: keyof typeof SIZE;
    busy?: boolean;
    icon?: ReactNode;
  }
>(function WellButton({ kind = "option", size = "md", busy, icon, className, children, type, disabled, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type ?? "button"}
      disabled={disabled || busy}
      className={cn(
        "inline-flex shrink-0 items-center justify-center font-medium transition duration-150 active:scale-[0.97] disabled:cursor-not-allowed",
        SIZE[size],
        BUTTON[kind],
        FOCUS,
        className,
      )}
      {...rest}
    >
      {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

/** A paper field; `suffix` sits inside it (a unit, a counter). */
export const WellField = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & { label?: string; suffix?: ReactNode; boxClassName?: string }
>(function WellField({ label, suffix, boxClassName, className, ...rest }, ref) {
  return (
    <label
      className={cn(
        "flex items-center gap-1 rounded-xl bg-[#fffdf8] px-2.5 py-1.5 ring-1 ring-ink-900/12 transition",
        "shadow-[inset_0_1px_2px_rgba(20,22,58,0.05)] focus-within:bg-white focus-within:ring-2 focus-within:ring-magic-400 focus-within:shadow-[0_0_0_4px_rgba(167,139,250,0.18)]",
        boxClassName,
      )}
    >
      {label && <span className="sr-only">{label}</span>}
      <input
        ref={ref}
        className={cn(
          "min-w-0 bg-transparent text-sm text-ink-900 outline-none placeholder:text-ink-400 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
          className,
        )}
        {...rest}
      />
      {suffix && <span className="shrink-0 text-[10px] font-medium text-ink-400">{suffix}</span>}
    </label>
  );
});

/** An inset list or summary inside a card. Children are rows; dividers come for free. */
export function WellPanel({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        "w-full divide-y divide-ink-900/6 overflow-hidden rounded-xl bg-[#fbf8f2]/70 ring-1 ring-inset ring-amber-900/8",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** The card's explanatory line. */
export function WellNote({ className, children }: { className?: string; children: ReactNode }) {
  return <p className={cn("max-w-prose text-[13.5px] leading-snug text-ink-600", className)}>{children}</p>;
}

/** A small pill: a person, a suggestion, a filter. `pressed` marks the chosen one. */
export const WellChip = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { pressed?: boolean; done?: boolean; leading?: ReactNode }
>(function WellChip({ pressed, done, leading, className, children, type, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type ?? "button"}
      aria-pressed={pressed}
      className={cn(
        "inline-flex min-h-9 items-center gap-1.5 rounded-full py-1 text-[13px] font-medium ring-1 transition duration-150 active:scale-[0.97]",
        leading ? "pr-3 pl-1" : "px-3",
        pressed
          ? "bg-magic-50 text-magic-900 ring-2 ring-magic-500"
          : "bg-white text-ink-800 ring-ink-900/12 hover:ring-magic-300",
        FOCUS,
        className,
      )}
      {...rest}
    >
      {leading}
      {children}
      {done && <Check className={cn("size-3.5", pressed ? "text-magic-600" : "text-emerald-600")} aria-hidden />}
    </button>
  );
});

/** The paper-field look, for a textarea or a search box that can't use `WellField`. */
export const WELL_FIELD_CLASS =
  "rounded-xl bg-[#fffdf8] text-sm text-ink-900 ring-1 ring-ink-900/12 shadow-[inset_0_1px_2px_rgba(20,22,58,0.05)] outline-none transition placeholder:text-ink-400 focus:bg-white focus:ring-2 focus:ring-magic-400 focus:shadow-[0_0_0_4px_rgba(167,139,250,0.18)]";

/**
 * One of a few answers that each need a line of explanation: a title over a
 * hint, with a tick on the right that fills in when it is the chosen one.
 * `media` puts a picture above the words (a book shape, a page layout); every
 * tile in a row then lines its words up, whatever the picture or hint.
 *
 * Put tiles in a {@link WellTileGroup} for the shared motion. The chosen
 * tile's outline is its own layer (`data-well-ring`) so the group can slide
 * it from one tile to the next.
 */
export function WellTile({
  title,
  hint,
  onClick,
  pressed,
  leading,
  media,
  mediaClassName,
  size = "md",
  className,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title" | "onClick"> & {
  title: ReactNode;
  hint?: ReactNode;
  onClick: () => void;
  pressed?: boolean;
  leading?: ReactNode;
  media?: ReactNode;
  /** The picture area's height and background, when the default doesn't suit. */
  mediaClassName?: string;
  /** `sm` for a secondary row under a recommended choice. */
  size?: "md" | "sm";
}) {
  return (
    <button
      type="button"
      data-well-tile
      aria-pressed={rest["aria-expanded"] === undefined ? pressed : undefined}
      onClick={onClick}
      className={cn(
        "group relative flex flex-col justify-start overflow-hidden rounded-2xl text-left transition duration-150 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100",
        pressed
          ? "bg-magic-50"
          : "bg-[linear-gradient(180deg,#fff_0%,#fdfbf7_100%)] shadow-[0_1px_2px_rgba(20,22,58,0.05)] ring-1 ring-ink-900/10 enabled:hover:shadow-[0_6px_16px_-8px_rgba(124,58,237,0.35)] enabled:hover:ring-magic-300",
        FOCUS,
        className,
      )}
      {...rest}
    >
      {media && (
        <span
          className={cn(
            "flex h-32 w-full shrink-0 items-center justify-center overflow-hidden border-b border-ink-900/6 bg-[#fbf8f2]",
            mediaClassName,
          )}
        >
          {media}
        </span>
      )}
      <span className={cn("flex w-full items-start", size === "sm" ? "gap-2.5 px-3 py-2.5" : "gap-3 px-3.5 py-3")}>
        {leading}
        <span className="flex min-w-0 flex-1 flex-col">
          <span
            className={cn(
              "font-display font-semibold tracking-tight text-ink-900",
              size === "sm" ? "text-[13.5px] leading-tight" : "text-[14.5px]",
            )}
          >
            {title}
          </span>
          {hint && (
            <span className={cn("mt-0.5 leading-snug text-ink-500", size === "sm" ? "text-[11.5px]" : "text-xs")}>{hint}</span>
          )}
        </span>
        <span
          aria-hidden
          data-well-tick
          className={cn(
            "mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded-full ring-1 transition-colors",
            pressed ? "bg-magic-600 text-white ring-magic-600" : "bg-white ring-ink-900/15 group-enabled:group-hover:ring-magic-400",
          )}
        >
          {pressed && <Check className="size-3" strokeWidth={3} />}
        </span>
      </span>
      {pressed && (
        <span
          aria-hidden
          data-well-ring
          data-flip-id="well-ring"
          className="pointer-events-none absolute inset-0 rounded-2xl ring-2 ring-magic-500 ring-inset"
        />
      )}
    </button>
  );
}

/** A tile's small icon box, filled violet when its tile is the chosen one. */
export function WellTileIcon({ pressed, children }: { pressed?: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-lg ring-1 transition-colors",
        pressed ? "bg-magic-600 text-white ring-magic-600" : "bg-[#fbf8f2] text-ink-500 ring-amber-900/8 group-enabled:group-hover:text-magic-600",
      )}
    >
      {children}
    </span>
  );
}

/**
 * A row or grid of {@link WellTile}s, and their motion: the tiles rise in one
 * after another when the card opens, and when the choice changes the violet
 * outline slides from the old tile to the new one and the tick pops in. A
 * choice can land a moment after the tap (it is saved first), so the slide
 * waits for it. Reduced motion: no motion at all.
 */
export function WellTileGroup({ className, children, label }: { className?: string; children: ReactNode; label?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const pending = useRef<{ state: Flip.FlipState; from: Element | null; at: number } | null>(null);

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from("[data-well-tile]", {
        y: 10,
        autoAlpha: 0,
        duration: DURATION.slow,
        stagger: 0.05,
        ease: GSAP_EASE,
        clearProps: "transform,opacity,visibility",
      });
    },
    { scope: root },
  );

  // Before the tap reaches the tile: where the outline is now.
  const capture = () => {
    const rings = root.current?.querySelectorAll("[data-well-ring]");
    if (!rings) return;
    pending.current = { state: Flip.getState(rings), from: rings[0] ?? null, at: Date.now() };
  };

  // After each render: once the outline sits on another tile, move it there.
  useLayoutEffect(() => {
    const was = pending.current;
    const el = root.current;
    if (!was || !el) return;
    if (Date.now() - was.at > PICK_SETTLES_MS) {
      pending.current = null;
      return;
    }
    const ring = el.querySelector("[data-well-ring]");
    if (!ring || ring === was.from) return;
    pending.current = null;
    if (prefersReducedMotion()) return;
    if (was.from) Flip.from(was.state, { targets: ring, duration: DURATION.slow, ease: GSAP_EASE_TRAVEL });
    else gsap.from(ring, { autoAlpha: 0, scale: 0.97, duration: DURATION.base, ease: GSAP_EASE, clearProps: "transform,opacity,visibility" });
    const tick = ring.parentElement?.querySelector("[data-well-tick]");
    if (tick) gsap.fromTo(
        tick,
        { scale: 0.9, autoAlpha: 0 },
        { scale: 1, autoAlpha: 1, duration: DURATION.slow, ease: GSAP_EASE, clearProps: "transform,opacity,visibility" },
      );
  });

  return (
    <div ref={root} role="group" aria-label={label} onClickCapture={capture} className={className}>
      {children}
    </div>
  );
}

/** How long a tap may take to become the chosen tile before the slide is dropped. */
const PICK_SETTLES_MS = 2500;

/** A small heading over a group inside a card ("Or use your own"). */
export function WellLabel({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <p className={cn("px-0.5 text-[10px] font-semibold tracking-[0.12em] text-ink-500 uppercase", className)}>{children}</p>
  );
}

/** "Say it in your own words": points at the chat field below the card. */
export function WellHint({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-xl border border-dashed border-ink-900/12 px-3 py-2 text-left text-xs leading-snug text-ink-500 transition hover:border-magic-300 hover:bg-magic-50/40 hover:text-ink-700",
        FOCUS,
      )}
    >
      <MessageSquareText className="size-3.5 shrink-0 text-ink-400" aria-hidden />
      <span>{children}</span>
    </button>
  );
}

/** A text-only way to do something smaller (close, the same for everyone, add a photo again). */
export const WellLink = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(function WellLink(
  { className, type, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? "button"}
      className={cn(
        "rounded-md px-1 py-0.5 text-xs font-medium text-ink-600 underline decoration-ink-300 underline-offset-2 transition hover:text-ink-900 hover:decoration-ink-500",
        FOCUS,
        className,
      )}
      {...rest}
    />
  );
});
