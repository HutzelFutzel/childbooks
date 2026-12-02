/**
 * Shared vocabulary for the two workspace bars, so they read as one system:
 *
 *   App bar  (TopBar, h-13)  — where you are and who you are: imprint, trail,
 *                              Sparks, help, account.
 *   Book bar (BookPane, h-12) — what you are working on: Story · Style · Cast ·
 *                              Pages, progress, Preview|Edit, Order.
 *
 * Same paper, same hairline, same control height (h-8), same Fredoka labels.
 * Colour has one meaning everywhere: coral = action / where you are (the
 * hand-inked underline, the primary button, the job thread), violet = AI at
 * work and Sparks, ink = everything quiet.
 */

/** App bar surface: warm paper, frosted, closed by an ink hairline. */
export const appBarSurface =
  "border-b border-ink-900/10 bg-canvas/95 backdrop-blur-md backdrop-saturate-150";

/** Book bar surface: the same paper a shade lighter, a softer hairline. */
export const bookBarSurface =
  "border-b border-ink-900/[0.07] bg-white/55 backdrop-blur-md backdrop-saturate-150";

/** Segmented control track (Preview | Edit, guided | own). */
export const segmentTrack =
  "relative inline-flex h-8 shrink-0 items-center rounded-full bg-ink-900/[0.05] p-0.5 ring-1 ring-inset ring-ink-900/[0.07]";

/** One option in a segment track; pair with `segmentThumb` for the active one. */
export const segmentItem =
  "relative inline-flex h-7 items-center gap-1.5 rounded-full px-3 font-display text-[13px] font-medium tracking-[-0.005em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink-900";

/** The raised paper chip behind the active segment. */
export const segmentThumb =
  "absolute inset-0 rounded-full bg-white shadow-[0_1px_2px_rgba(20,22,58,0.10),0_0_0_1px_rgba(20,22,58,0.07)]";

/** Quiet status pill (ink). */
export const statusPill =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 font-display text-[13px] font-medium ring-1 ring-inset";

/** Violet "AI at work" pill tone. */
export const magicTone = "bg-magic-100/60 text-magic-700 ring-magic-300/60";

/** The one primary action per bar: a coral button. */
export const primaryAction =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-brand-600 px-3.5 font-display text-[13.5px] font-medium text-(--color-brand-foreground) [text-shadow:0_1px_1.5px_rgba(20,22,58,0.22)] shadow-[0_1px_2px_rgba(20,22,58,0.14)] transition-colors hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 disabled:cursor-not-allowed disabled:bg-ink-100 disabled:text-ink-400 disabled:shadow-none disabled:[text-shadow:none]";

/** Hairline divider between groups inside a bar. */
export const barDivider = "hidden h-4 w-px shrink-0 bg-ink-900/12 sm:block";

/**
 * The account dock at the right of the app bar: Sparks · help · you, set in
 * one capsule built from the same track as the book bar's Preview | Edit, so
 * the two bars share a control language.
 */
export const dockTrack =
  "relative inline-flex h-9 shrink-0 items-center gap-px rounded-full bg-ink-900/[0.045] p-0.5 ring-1 ring-inset ring-ink-900/[0.07]";

/** One item in the dock; it rises onto the paper chip when hovered or open. */
export const dockItem =
  "relative inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 font-display text-[13.5px] font-medium tracking-[-0.005em] text-ink-600 transition-[background-color,color,box-shadow] duration-200 hover:bg-white hover:text-ink-900 hover:shadow-[0_1px_2px_rgba(20,22,58,0.10),0_0_0_1px_rgba(20,22,58,0.07)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink-900 group-focus-visible:outline-2 group-focus-visible:outline-offset-1 group-focus-visible:outline-ink-900";

/** A dock item while its menu is open: the raised paper chip, like a chosen segment. */
export const dockItemOpen =
  "bg-white text-ink-900 shadow-[0_1px_2px_rgba(20,22,58,0.10),0_0_0_1px_rgba(20,22,58,0.07)]";

/** Hairline between dock items; hidden next to a raised item by the chip itself. */
export const dockDivider = "h-4 w-px shrink-0 bg-ink-900/10";
