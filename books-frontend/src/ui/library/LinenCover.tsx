"use client";

import "@fontsource/fraunces/600.css";
import { motion } from "framer-motion";
import type { CSSProperties, ReactNode } from "react";
import type { BookSize } from "../../core/config/options";
import { cn } from "../lib/cn";
import type { FoilKind } from "./libraryLayout";

/**
 * Cloth-bound board for a book that has no cover art yet, made to be the
 * `media` of a {@link BookCover} (which adds the hinge, sheen and shadows).
 *
 * The cloth is a photographic bookbinding scan (`/textures/book-linen.jpg`,
 * neutral grey, CC0 from Poly Haven) multiplied with the book's cloth colour,
 * the same trick {@link WoodShelf} uses for oak. On top: a fine debossed frame,
 * the title stamped in foil, and a small foil flourish.
 *
 * Sizes are in `cqw` (BookCover is an inline-size container), so the cover
 * looks the same at any width.
 */

/**
 * Displayed tile size of the 1024² scan, relative to the cover width (the
 * cover is an inline-size container): a ~300px board gets threads ~2–3 CSS px
 * apart, and a small phone-sized board keeps the same fine weave instead of
 * looking like sackcloth.
 */
const WEAVE_SIZE = "290cqw";

export function clothSurface(cloth: string): CSSProperties {
  return {
    backgroundColor: cloth,
    backgroundImage: [
      // Light from the top left, falling off toward the fore-edge and foot.
      "radial-gradient(130% 100% at 22% 12%, rgba(255,255,255,0.22), rgba(255,255,255,0) 55%)",
      "radial-gradient(140% 120% at 50% 40%, rgba(0,0,0,0) 55%, rgba(40,20,5,0.16) 100%)",
      // A veil of the cloth colour over the weave, so the scan textures the
      // colour instead of greying it (pale cloths would otherwise go dull).
      `linear-gradient(color-mix(in srgb, ${cloth} 42%, transparent), color-mix(in srgb, ${cloth} 42%, transparent))`,
      "url(/textures/book-linen.jpg)",
    ].join(", "),
    backgroundSize: `auto, auto, auto, ${WEAVE_SIZE}`,
    backgroundBlendMode: "normal, normal, normal, multiply",
  };
}

const FOIL_TEXT: Record<FoilKind, CSSProperties> = {
  gold: {
    backgroundImage:
      "linear-gradient(100deg, #7a5718 0%, #c9a24f 22%, #f5e1a0 42%, #b48a37 60%, #e7cd85 78%, #8a6420 100%)",
    backgroundClip: "text",
    WebkitBackgroundClip: "text",
    color: "transparent",
    filter: "drop-shadow(0 1px 0 rgba(255,255,255,0.3)) drop-shadow(0 -0.5px 0 rgba(50,28,4,0.45))",
  },
  cream: {
    backgroundImage: "linear-gradient(100deg, #e2d2ad 0%, #fffaf0 40%, #e9dcbd 65%, #fbf3df 100%)",
    backgroundClip: "text",
    WebkitBackgroundClip: "text",
    color: "transparent",
    filter: "drop-shadow(0 1px 0 rgba(255,255,255,0.18)) drop-shadow(0 -0.5px 0 rgba(30,15,5,0.5))",
  },
  ink: {
    color: "#3b2742",
    // Pressed into the cloth: a lit lower lip and a shaded upper one.
    textShadow: "0 1px 0 rgba(255,255,255,0.5), 0 -0.5px 0 rgba(0,0,0,0.22)",
  },
};

/** Flat colour for the flourish and frame, matching the foil. */
const FOIL_LINE: Record<FoilKind, string> = {
  gold: "#d9b866",
  cream: "#f4ead2",
  ink: "#4a3352",
};

const TITLE_SIZE: Record<BookSize, number> = { square: 10.5, portrait: 11.5, landscape: 8.6 };

function titleScale(title: string): number {
  const longestWord = Math.max(...title.split(/\s+/).map((w) => w.length));
  let scale = title.length > 44 ? 0.7 : title.length > 28 ? 0.84 : 1;
  // Long compound words ("Geburtstags-Abenteuer") must still fit on one line.
  if (longestWord > 11) scale = Math.min(scale, 11 / longestWord + 0.04);
  return scale;
}

export function Flourish({ color, className }: { color: string; className?: string }) {
  return (
    <svg viewBox="0 0 120 16" aria-hidden className={className} fill="none">
      <path d="M6 8h38M76 8h38" stroke={color} strokeWidth="2" strokeLinecap="round" opacity="0.8" />
      <path d="M44 8c5 0 7-3 9-5M76 8c-5 0-7 3-9 5" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <path
        d="M60 0.5l2.2 5.3 5.3 2.2-5.3 2.2L60 15.5l-2.2-5.5L52.5 8l5.3-2.2z"
        fill={color}
        stroke="rgba(0,0,0,0.12)"
        strokeWidth="0.4"
      />
    </svg>
  );
}

/** A soft band of light that GSAP sweeps across the cover once, after the book lands. */
export function FoilGlint() {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <span
        data-foil-glint
        className="absolute inset-y-[-20%] left-0 w-[55%] opacity-0 mix-blend-soft-light"
        style={{
          transform: "translateX(-120%) skewX(-18deg)",
          background:
            "linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.85) 50%, rgba(255,255,255,0) 100%)",
        }}
      />
    </span>
  );
}

export interface LinenCoverProps {
  title: string;
  format: BookSize;
  cloth: string;
  foil: FoilKind;
  /** Illustrations are being drawn right now: a slow light passes over the cloth. */
  drawing?: boolean;
  className?: string;
  children?: ReactNode;
}

export function LinenCover({ title, format, cloth, foil, drawing, className, children }: LinenCoverProps) {
  const text = title.trim() || "Untitled story";
  const fontSize = `${(TITLE_SIZE[format] * titleScale(text)).toFixed(2)}cqw`;
  const line = FOIL_LINE[foil];

  return (
    <div className={cn("relative size-full select-none", className)} style={clothSurface(cloth)}>
      {/* Debossed frame, set in from the hinge so it frames the board, not the spine. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-[6.5%] right-[6.5%] left-[15%] rounded-[1.2cqw]"
        style={{
          border: `max(1px, 0.32cqw) solid ${line}`,
          opacity: 0.5,
          boxShadow: "0 1px 0 rgba(255,255,255,0.28), inset 0 1px 0 rgba(0,0,0,0.12)",
        }}
      />

      <div
        className={cn(
          "absolute inset-y-[6.5%] right-[6.5%] left-[15%] flex flex-col items-center px-[7%] text-center",
          format === "portrait" ? "justify-start pt-[24%]" : "justify-center",
        )}
      >
        <p
          className="font-editorial leading-[1.08] font-semibold text-balance hyphens-auto tracking-[-0.01em]"
          style={{ fontSize, ...FOIL_TEXT[foil] }}
        >
          {text}
        </p>
        <Flourish
          color={line}
          className={cn("mt-[9%] w-[42%]", format === "portrait" && "mt-[14%]", format === "landscape" && "mt-[5%] w-[30%]")}
        />
      </div>

      {drawing && (
        <motion.span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 w-[70%] mix-blend-soft-light"
          style={{
            background:
              "linear-gradient(100deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.75) 50%, rgba(255,255,255,0) 100%)",
          }}
          initial={{ left: "-80%" }}
          animate={{ left: "120%" }}
          transition={{ duration: 2.6, ease: "easeInOut", repeat: Infinity, repeatDelay: 0.6 }}
        />
      )}

      <FoilGlint />
      {children}
    </div>
  );
}
