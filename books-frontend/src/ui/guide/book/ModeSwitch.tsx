"use client";

/**
 * Preview | Edit: the one control that says whether the finished book is being
 * read or worked on. It is always on screen once the pages exist, on a phone as
 * well, and it is the way in and the way out. Preview is the book as it prints;
 * Edit is the same page with handles.
 */
import { useRef } from "react";
import { motion } from "framer-motion";
import { Eye, SlidersHorizontal } from "lucide-react";
import { cn } from "../../lib/cn";
import { segmentItem, segmentThumb, segmentTrack } from "../../layout/chrome";
import { useGuideT } from "../intl";
import { frameMove } from "../motion";

export type BookMode = "preview" | "edit";

const MODES: readonly BookMode[] = ["preview", "edit"];

export function ModeSwitch({
  mode,
  onChange,
  className,
}: {
  mode: BookMode;
  onChange: (mode: BookMode) => void;
  className?: string;
}) {
  const t = useGuideT("chrome");
  const refs = useRef<Record<BookMode, HTMLButtonElement | null>>({ preview: null, edit: null });

  // A radio group: arrows move between the two and choose, as the platform does.
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const next: BookMode = mode === "preview" ? "edit" : "preview";
    onChange(next);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={t("bookMode")}
      onKeyDown={onKeyDown}
      className={cn(segmentTrack, className)}
    >
      {MODES.map((id) => {
        const active = id === mode;
        const Icon = id === "preview" ? Eye : SlidersHorizontal;
        return (
          <button
            key={id}
            ref={(node) => {
              refs.current[id] = node;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => !active && onChange(id)}
            className={cn(
              segmentItem,
              "w-9 justify-center px-0 sm:w-auto sm:px-3",
              active ? "text-ink-900" : "text-ink-500 hover:text-ink-800",
            )}
          >
            {active && (
              <motion.span
                aria-hidden
                layoutId="guide-mode-pill"
                transition={frameMove}
                className={segmentThumb}
              />
            )}
            <Icon
              className={cn(
                "relative size-3.5 shrink-0",
                active ? "text-brand-600" : "text-ink-400",
              )}
              aria-hidden
            />
            <span className="relative max-sm:sr-only">{t(id === "preview" ? "modePreview" : "modeEdit")}</span>
          </button>
        );
      })}
    </div>
  );
}
