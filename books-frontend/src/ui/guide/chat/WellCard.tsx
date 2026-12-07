"use client";

/**
 * The frame every chat card shares: a sheet of paper on the desk with a folded
 * corner, a colored edge that says what kind of moment it is (a choice, a
 * ready action, something that needs attention), and the guide's question on
 * top. Cards only fill the body; the frame stays the same everywhere, so the
 * conversation reads as one product.
 */
import { forwardRef, type ReactNode } from "react";
import { motion, type HTMLMotionProps } from "framer-motion";
import { cn } from "../../lib/cn";
import { notePress } from "./choiceFlight";

export type WellTone = "choose" | "ready" | "attention";

const EDGE: Record<WellTone, string> = {
  choose: "from-magic-400 to-magic-300",
  ready: "from-brand-400 to-accent-300",
  attention: "from-accent-400 to-accent-300",
};

const CORNER: Record<WellTone, string> = {
  choose: "from-magic-200 to-magic-100",
  ready: "from-brand-200 to-brand-100",
  attention: "from-accent-200 to-accent-100",
};

export const WellCard = forwardRef<
  HTMLElement,
  Omit<HTMLMotionProps<"section">, "children"> & { tone?: WellTone; children?: ReactNode }
>(
  function WellCard({ tone = "choose", className, children, ...rest }, ref) {
    return (
      <motion.section
        ref={ref}
        data-well-card
        data-tone={tone}
        onPointerDownCapture={notePress}
        onKeyDownCapture={notePress}
        className={cn("relative w-full", className)}
        {...rest}
      >
        {/* The paper: its own layer, so the shadow (a drop-shadow, which follows
            the cut corner) never filters the content, and the corner is truly
            see-through on any background. */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 [filter:drop-shadow(0_12px_18px_rgba(20,22,58,0.09))_drop-shadow(0_2px_3px_rgba(20,22,58,0.06))_drop-shadow(0_0_0.5px_rgba(20,22,58,0.45))]"
        >
          <span className="absolute inset-0 rounded-[20px] bg-[linear-gradient(180deg,#fff_0%,#fffdf9_100%)] [clip-path:polygon(0_0,calc(100%_-_20px)_0,100%_20px,100%_100%,0_100%)]" />
          {/* The folded flap under the cut corner */}
          <span
            className={cn(
              "absolute top-0 right-0 size-5 rounded-bl-[6px] bg-linear-to-br [clip-path:polygon(0_0,0_100%,100%_100%)]",
              CORNER[tone],
            )}
          />
          {/* The colored edge */}
          <span className={cn("absolute inset-y-3 left-0 w-[3px] rounded-r-full bg-linear-to-b", EDGE[tone])} />
        </span>
        <div className="relative py-3.5 pr-3.5 pl-[18px] sm:py-4 sm:pr-4 sm:pl-5">{children}</div>
      </motion.section>
    );
  },
);
