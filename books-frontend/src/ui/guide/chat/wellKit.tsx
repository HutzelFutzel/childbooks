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
 */
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { Check, Loader2 } from "lucide-react";
import { cn } from "../../lib/cn";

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

/** One of a few answers that each need a line of explanation: a title over a hint. */
export function WellTile({
  title,
  hint,
  onClick,
  pressed,
  leading,
  className,
}: {
  title: ReactNode;
  hint?: ReactNode;
  onClick: () => void;
  pressed?: boolean;
  leading?: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "group flex items-start gap-3 rounded-2xl px-3.5 py-3 text-left transition duration-150 active:scale-[0.99]",
        pressed
          ? "bg-magic-50 ring-2 ring-magic-500"
          : "bg-[linear-gradient(180deg,#fff_0%,#fdfbf7_100%)] shadow-[0_1px_2px_rgba(20,22,58,0.05)] ring-1 ring-ink-900/10 hover:shadow-[0_6px_16px_-8px_rgba(124,58,237,0.35)] hover:ring-magic-300",
        FOCUS,
        className,
      )}
    >
      {leading}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-display text-[14.5px] font-semibold tracking-tight text-ink-900">{title}</span>
        {hint && <span className="mt-0.5 text-xs leading-snug text-ink-500">{hint}</span>}
      </span>
      <span
        aria-hidden
        className={cn(
          "mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded-full ring-1 transition",
          pressed ? "bg-magic-600 text-white ring-magic-600" : "bg-white ring-ink-900/15 group-hover:ring-magic-400",
        )}
      >
        {pressed && <Check className="size-3" strokeWidth={3} />}
      </span>
    </button>
  );
}
