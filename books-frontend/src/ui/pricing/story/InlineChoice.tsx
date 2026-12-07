"use client";

import { ChevronDown } from "lucide-react";
import { cn } from "../../lib/cn";

/**
 * One choice inside the pricing sentence ("I'd like a *hardcover* …").
 *
 * The visible part is just the chosen word, underlined; a real `<select>` lies
 * invisibly over it. So it reads as prose, while picking still uses the
 * platform's own menu — the right one on every phone, with the keyboard and
 * screen-reader behaviour built in. With a single option it is plain text: an
 * underline that opens a menu of one is a promise of choice we can't keep.
 */
export function InlineChoice<T extends string | number>({
  label,
  value,
  options,
  onChange,
  display,
  className,
}: {
  /** Accessible name of the control, e.g. "Binding". */
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  /** What the sentence shows; defaults to the selected option's label. */
  display?: string;
  className?: string;
}) {
  const selected = options.find((o) => o.value === value);
  const text = display ?? selected?.label ?? String(value);
  const isStatic = options.length <= 1;

  if (isStatic) {
    return (
      <span data-static="true" className={cn("inline-choice", className)}>
        {text}
      </span>
    );
  }

  return (
    <label className={cn("inline-choice", className)}>
      <span data-choice-text>{text}</span>
      <ChevronDown aria-hidden className="size-[0.55em] shrink-0 self-center opacity-70" />
      <select
        aria-label={label}
        value={String(value)}
        onChange={(e) => {
          const next = options.find((o) => String(o.value) === e.target.value);
          if (next) onChange(next.value);
        }}
      >
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
