"use client";

import "@fontsource/fraunces/600.css";
import { useRef } from "react";
import { Plus, Sparkles } from "lucide-react";
import { Button } from "../components/Button";
import { SHELF_SCOPE_STYLE, WoodShelf } from "../components/WoodShelf";
import { LIBRARY_ROOT_STYLE } from "./LibraryShelves";
import { NewBookSlot } from "./ShelfBook";

const STARTERS = ["Bedtime Adventure", "The Lost Dinosaur", "Space Explorer", "The Magic Treehouse"] as const;

/**
 * First visit: one board with the blank "+" volume standing in the middle,
 * then the invitation. The book, the button and the starter ideas all create
 * a book; the book swings open as it does.
 */
export function LibraryEmpty({
  creating,
  onCreate,
}: {
  creating: boolean;
  onCreate: (bookEl: HTMLElement | null, title?: string) => void;
}) {
  const bookRef = useRef<HTMLElement | null>(null);
  const create = (title?: string) => onCreate(bookRef.current, title);

  return (
    <section className="mx-auto flex w-full max-w-3xl flex-col items-center pt-4 text-center sm:pt-10">
      <div className="w-full max-w-xl [container-type:inline-size]" style={LIBRARY_ROOT_STYLE}>
        <div
          data-lib-shelf
          className="grid"
          style={{ ...SHELF_SCOPE_STYLE, gridTemplateColumns: "minmax(0,1fr) minmax(0,46%) minmax(0,1fr)" }}
        >
          <WoodShelf data-lib-board className="self-end" style={{ gridColumn: "1 / -1", gridRow: 1 }} />
          <NewBookSlot
            column={2}
            busy={creating}
            showLabel={false}
            bookRef={bookRef}
            width="100%"
            onCreate={(el) => onCreate(el)}
          />
        </div>
      </div>

      <h1
        data-lib-head
        className="mt-12 font-editorial text-[clamp(1.9rem,3.2vw+0.9rem,3rem)] leading-[1.1] font-semibold tracking-[-0.02em] text-balance text-ink-900 sm:mt-16"
      >
        Your first story is waiting{" "}
        <span className="relative inline-block whitespace-nowrap">
          for you.
          <svg
            aria-hidden
            viewBox="0 0 200 14"
            preserveAspectRatio="none"
            className="absolute -bottom-2.5 left-[-4%] h-3 w-[108%] overflow-visible"
          >
            <path
              data-lib-underline
              pathLength={1}
              d="M3 9.5C46 4.2 112 2.6 197 6.4"
              fill="none"
              stroke="var(--color-brand-500)"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
          </svg>
        </span>
      </h1>
      <p data-lib-head className="mt-5 max-w-md text-base leading-relaxed text-balance text-ink-500 sm:text-lg">
        Make your child the hero of a picture book that stays.
      </p>

      <div data-lib-tail className="mt-8">
        <Button size="lg" leftIcon={<Plus className="size-5" />} loading={creating} onClick={() => create()}>
          Create your first story
        </Button>
      </div>

      <div data-lib-tail className="mt-9 flex flex-col items-center gap-3">
        <p className="text-xs font-medium tracking-wide text-ink-400 uppercase">Or start from an idea</p>
        <div className="flex flex-wrap justify-center gap-2">
          {STARTERS.map((title) => (
            <button
              key={title}
              type="button"
              disabled={creating}
              onClick={() => create(title)}
              className="inline-flex pointer-coarse:min-h-11 items-center gap-1.5 rounded-full border border-ink-200/80 bg-white/70 px-3.5 py-1.5 text-sm font-medium text-ink-700 transition hover:-translate-y-px hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 active:translate-y-0 disabled:opacity-50"
            >
              <Sparkles className="size-3.5 text-brand-600" />
              {title}
            </button>
          ))}
        </div>
      </div>

      <p data-lib-tail className="mt-10 text-sm text-ink-400">
        All you need is an idea. We&apos;ll shape the rest together.
      </p>
    </section>
  );
}
