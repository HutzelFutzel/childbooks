"use client";

import { useId, type ReactNode } from "react";
import { cn } from "../lib/cn";

/**
 * Small building blocks for forms written as letters: fill-in-the-blank
 * inputs on a ruled page, sentence-style labels, and stamp-like option chips.
 */

/** Underlined "fill in the blank" look for `Input`/`Textarea` on `.paper-letter`. */
export const letterField =
  "h-auto rounded-none! bg-transparent px-0.5 py-1.5 text-base text-ink-900 ring-0 ring-inset " +
  "border-0 border-b-2 border-ink-900/15 placeholder:text-ink-300 " +
  "focus:bg-transparent focus:ring-0 focus:border-brand-500 transition-colors";

export function LetterLabel({ htmlFor, children }: { htmlFor?: string; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-1 block font-hand text-[1.35rem] leading-tight text-ink-600">
      {children}
    </label>
  );
}

export interface LetterChipOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

/** A single-choice group of stamp-like chips (radio semantics, arrow keys move). */
export function LetterChips<T extends string>({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: LetterChipOption<T>[];
  className?: string;
}) {
  const labelId = useId();

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const i = options.findIndex((o) => o.value === value);
    const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
    const next = options[(i + dir + options.length) % options.length];
    onChange(next.value);
    const btn = e.currentTarget.querySelector<HTMLButtonElement>(`[data-value="${next.value}"]`);
    btn?.focus();
  };

  return (
    <div className={className}>
      <span id={labelId} className="mb-2 block font-hand text-[1.35rem] leading-tight text-ink-600">
        {label}
      </span>
      <div role="radiogroup" aria-labelledby={labelId} onKeyDown={onKeyDown} className="flex flex-wrap gap-2">
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              data-value={o.value}
              onClick={() => onChange(o.value)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-display text-sm font-medium transition-all",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900",
                selected
                  ? "-rotate-1 border-brand-500 bg-brand-500 text-white shadow-soft"
                  : "border-ink-900/12 bg-white/80 text-ink-700 hover:-translate-y-0.5 hover:border-brand-300 hover:text-ink-900",
              )}
            >
              {o.icon}
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
