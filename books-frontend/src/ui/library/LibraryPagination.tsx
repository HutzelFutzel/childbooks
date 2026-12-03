"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "../lib/cn";

/** 1 … 4 5 6 … 12: first, last, and the current page with its neighbours. */
function pageList(current: number, total: number): (number | "gap")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set([1, total, current - 1, current, current + 1].filter((p) => p >= 1 && p <= total));
  const sorted = [...pages].sort((a, b) => a - b);
  const out: (number | "gap")[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push("gap");
    out.push(p);
  });
  return out;
}

export function LibraryPagination({
  page,
  total,
  onChange,
}: {
  page: number;
  total: number;
  onChange: (page: number) => void;
}) {
  if (total <= 1) return null;
  const arrow =
    "flex h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium text-ink-600 transition hover:bg-white hover:text-ink-900 hover:shadow-soft disabled:pointer-events-none disabled:opacity-35";
  return (
    <nav data-lib-tail aria-label="Library pages" className="flex items-center justify-center gap-1 sm:gap-2">
      <button type="button" className={arrow} disabled={page <= 1} onClick={() => onChange(page - 1)}>
        <ChevronLeft className="size-4" />
        <span className="hidden sm:inline">Previous</span>
      </button>
      <ol className="flex items-center gap-1">
        {pageList(page, total).map((p, i) =>
          p === "gap" ? (
            <li key={`gap-${i}`} aria-hidden className="w-6 text-center text-ink-300">
              …
            </li>
          ) : (
            <li key={p}>
              <button
                type="button"
                onClick={() => onChange(p)}
                aria-current={p === page ? "page" : undefined}
                aria-label={`Page ${p}`}
                className={cn(
                  "flex size-10 items-center justify-center rounded-full font-editorial text-[15px] font-semibold tabular-nums transition",
                  p === page
                    ? "bg-ink-900 text-white shadow-[0_6px_14px_-6px_rgba(20,15,40,0.6)]"
                    : "text-ink-500 hover:bg-white hover:text-ink-900 hover:shadow-soft",
                )}
              >
                {p}
              </button>
            </li>
          ),
        )}
      </ol>
      <button type="button" className={arrow} disabled={page >= total} onClick={() => onChange(page + 1)}>
        <span className="hidden sm:inline">Next</span>
        <ChevronRight className="size-4" />
      </button>
    </nav>
  );
}
