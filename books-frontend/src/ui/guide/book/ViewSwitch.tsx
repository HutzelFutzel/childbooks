"use client";

/**
 * The view switch: the book bar's tabs (Story · Style · Cast · Pages). Same
 * Fredoka labels and the same hand-inked coral underline as the marketing
 * links, so "where you are" reads identically across the product.
 */
import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { BookOpen, Check, FileText, Palette, Users } from "lucide-react";
import type { BookViewId } from "../../../core/guide/journey";
import { cn } from "../../lib/cn";
import { InkUnderline, useInkUnderline } from "../../components/InkUnderline";
import { useGuideT } from "../intl";
import { DURATION, EASE_OUT, frameMove } from "../motion";

const VIEW_ICONS: Record<BookViewId, React.ComponentType<{ className?: string }>> = {
  story: FileText,
  style: Palette,
  cast: Users,
  pages: BookOpen,
};

export function ViewSwitch({
  views,
  active,
  onChange,
  attention,
  arrived,
  done,
  className,
}: {
  views: readonly BookViewId[];
  active: BookViewId | null;
  onChange: (view: BookViewId) => void;
  /** Views with something the reader should look at. */
  attention?: ReadonlySet<BookViewId>;
  /** Tabs that just appeared, so their arrival can be seen. */
  arrived?: ReadonlySet<BookViewId>;
  /** Steps that are settled: their icon becomes a quiet tick. */
  done?: ReadonlySet<BookViewId>;
  className?: string;
}) {
  const t = useGuideT("views");
  const tabRefs = useRef<Partial<Record<BookViewId, HTMLButtonElement | null>>>({});
  const navRef = useRef<HTMLElement>(null);
  const { markRef, pathRef } = useInkUnderline(
    navRef,
    active && views.includes(active) ? `[data-view="${active}"] [data-view-label]` : null,
  );

  useEffect(() => {
    if (!active) return;
    const node = tabRefs.current[active];
    node?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [active, views.length]);

  if (views.length === 0) return null;
  const announced = views.filter((view) => arrived?.has(view)).map((view) => t(view));
  return (
    <nav
      ref={navRef}
      className={cn(
        "relative flex h-9 min-w-0 items-center gap-0.5 overflow-x-auto scrollbar-none",
        className,
      )}
      role="tablist"
      aria-label="Book"
    >
      <span className="sr-only" aria-live="polite">
        {announced.length > 0 ? announced.join(", ") : ""}
      </span>
      {views.map((view) => {
        const fresh = arrived?.has(view) ?? false;
        const isActive = view === active;
        const settled = (done?.has(view) ?? false) && !attention?.has(view);
        const Icon = settled ? Check : VIEW_ICONS[view];
        return (
          <motion.button
            key={view}
            ref={(node) => {
              tabRefs.current[view] = node;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(view)}
            initial={fresh ? { opacity: 0, y: 6, scale: 0.94 } : false}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={frameMove}
            data-view={view}
            className={cn(
              "group relative inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 font-display text-[14px] font-medium tracking-[-0.01em] transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-900 sm:px-3",
              isActive ? "text-ink-900" : "text-ink-500 hover:bg-ink-900/[0.04] hover:text-ink-900",
            )}
          >
            {fresh && (
              <motion.span
                aria-hidden
                className="pointer-events-none absolute inset-0 rounded-full bg-accent-200/80"
                initial={{ opacity: 0.95 }}
                animate={{ opacity: 0 }}
                transition={{ duration: DURATION.settle, ease: EASE_OUT }}
              />
            )}
            <Icon
              className={cn(
                "relative size-3.5 shrink-0 transition-colors",
                settled && "stroke-[2.6]",
                isActive ? "text-brand-600" : "text-ink-400 group-hover:text-ink-700",
              )}
              aria-hidden
            />
            <span data-view-label className="relative">
              {t(view)}
            </span>
            {settled && <span className="sr-only">(done)</span>}

            {attention?.has(view) && (
              <span
                aria-hidden
                className="relative size-1.5 shrink-0 rounded-full bg-accent-400 ring-2 ring-white"
              />
            )}
          </motion.button>
        );
      })}
      <InkUnderline markRef={markRef} pathRef={pathRef} className="bottom-0" />
    </nav>
  );
}
