/**
 * One set of type and colour for the story page, shared by the editor and the
 * review so the text sits in exactly the same place in both.
 */
import type { CSSProperties } from "react";
import { fontStack } from "../../../typography/fonts";
import type { ChangeKind } from "./reviewModel";

/** The story's words: the textarea and the review page both use exactly this. */
export const PAGE_TEXT =
  "block w-full whitespace-pre-wrap break-words font-serif text-[17px] leading-[1.85] text-ink-900 sm:text-[18px]";

/**
 * A book's other languages under the main one (`languages/LanguageLines.tsx`): a step
 * smaller and softer at every width. Merged over `PAGE_TEXT`, so it repeats the leading
 * (a font size set after it would drop it) and the `sm:` size.
 */
export const PAGE_TEXT_SOFT = "text-base leading-[1.85] text-ink-500 sm:text-base";

export const pageFont: CSSProperties = { fontFamily: fontStack("Lora"), hyphens: "auto" };

/** The page column: a comfortable reading measure. */
export const PAGE_COLUMN = "relative mx-auto w-full max-w-[42rem] px-6 pb-28 pt-8 sm:px-12";

export interface KindColors {
  /** Strong colour: pins, card accents, the active line. */
  solid: string;
  /** Tint behind marked words and the card's diff box. */
  tint: string;
  /** The resting connector line. */
  line: string;
  /** Text inside an active mark. */
  ink: string;
}

export const KIND_COLORS: Record<ChangeKind, KindColors> = {
  add: { solid: "#2e8a52", tint: "#e3f4e7", line: "#8fcfa5", ink: "#1d5d36" },
  del: { solid: "#c2473b", tint: "#fbe5e1", line: "#eea89f", ink: "#8a2d24" },
  rw: { solid: "#2f63b0", tint: "#e4edfb", line: "#9dbbe8", ink: "#1f4580" },
  cf: { solid: "#a86a12", tint: "#fcefd3", line: "#e7c27c", ink: "#7a4c0b" },
};

/** A highlighter stroke the motion can sweep in and lift off (`backgroundSize`). */
export function tintStyle(kind: ChangeKind): CSSProperties {
  const tint = KIND_COLORS[kind].tint;
  return {
    backgroundImage: `linear-gradient(${tint}, ${tint})`,
    backgroundRepeat: "no-repeat",
    backgroundSize: "100% 100%",
    WebkitBoxDecorationBreak: "clone",
    boxDecorationBreak: "clone",
  };
}

/** Below this width the rail folds away and cards open beside their words. */
export const NARROW_WIDTH = 760;
