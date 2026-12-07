import { cn } from "../lib/cn";

/**
 * The one look of every button in the product. Use it through `Button` (does
 * something) or `ButtonLink` (goes somewhere); call `buttonClass` directly only
 * for an element that can be neither (an editable link, a `<label>`).
 *
 * The rules are in `.agents/skills/ui-components/SKILL.md`, and `yarn check:ui`
 * keeps new hand-made buttons out.
 */
export type ButtonVariant =
  | "primary"
  | "secondary"
  | "ghost"
  | "subtle"
  | "dark"
  | "danger"
  | "magic"
  | "inverse";
export type ButtonSize = "xs" | "sm" | "md" | "lg";

const VARIANTS: Record<ButtonVariant, string> = {
  /** The main action of a screen. One per view. */
  primary: "bg-brand-600 text-(--color-brand-foreground) shadow-soft hover:bg-brand-700",
  /** Any other action. */
  secondary: "bg-white text-ink-700 ring-1 ring-inset ring-ink-200 hover:bg-ink-50 hover:text-ink-900",
  /** Quiet: cancel, dismiss, "learn more". */
  ghost: "bg-transparent text-ink-600 hover:bg-ink-900/[0.06] hover:text-ink-900",
  /** A secondary action that belongs to the brand. */
  subtle: "bg-brand-50 text-brand-700 hover:bg-brand-100",
  /** A confirming action beside or inside content (Apply, Redeem, Add), where coral would compete. */
  dark: "bg-ink-900 text-white shadow-soft hover:bg-ink-800",
  danger: "bg-danger-600 text-white shadow-soft hover:bg-danger-700",
  /** AI generation and Sparks only. */
  magic: "bg-magic-700 text-white shadow-soft hover:brightness-110",
  /** On a coral or dark panel. */
  inverse: "bg-canvas text-brand-700 shadow-soft hover:bg-white",
};

/** `xs` and `sm` grow to a 44px target on touch screens. */
const SIZES: Record<ButtonSize, string> = {
  xs: "h-8 gap-1.5 px-3 text-xs pointer-coarse:h-11 pointer-coarse:px-4",
  sm: "h-9 gap-1.5 px-4 text-sm pointer-coarse:h-11",
  md: "h-11 gap-2 px-5 text-sm",
  lg: "h-13 gap-2.5 px-7 text-base",
};

/**
 * Motion is CSS only: a press, a colour change and a nudge of the arrow. It
 * runs off the main thread, costs nothing per button and reverses mid-way.
 */
const BASE = cn(
  "inline-flex items-center justify-center rounded-full font-semibold select-none",
  "transition-[background-color,color,box-shadow,transform,filter] duration-150 ease-out active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100",
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900",
  "disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100",
  "[&_.lucide-arrow-right]:transition-transform [&_.lucide-arrow-right]:duration-200 motion-safe:hover:[&_.lucide-arrow-right]:translate-x-1",
);

export interface ButtonStyle {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Layout only (width, margin, position). Colour, radius and height belong to the variants. */
  className?: string;
}

export function buttonClass({ variant = "primary", size = "md", className }: ButtonStyle = {}): string {
  return cn(BASE, VARIANTS[variant], SIZES[size], className);
}
