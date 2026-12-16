"use client";

/**
 * The page while the reader writes: the story as one text on one sheet, in the
 * same type and place as the review page. Where pages turn is decided when the
 * book is planned, and each page can be changed there; nothing here divides it.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import type { BookLanguageDefinition } from "../../../../core/config/bookLanguages";
import { storyMarkFromText, type StoryMark } from "../../../../core/story/storyMark";
import { cn } from "../../../lib/cn";
import type { StoryHistoryOptions } from "../../../studio/story/storyUndo";
import { useGuideT } from "../../intl";
import { PAGE_COLUMN, PAGE_TEXT, pageFont } from "./pageStyle";

export function StoryEditPage({
  storyText,
  onChange,
  onMark,
  language,
  readOnly,
  placeholder,
}: {
  storyText: string;
  onChange: (text: string, options?: StoryHistoryOptions) => void;
  onMark: (mark: StoryMark | null) => void;
  language: BookLanguageDefinition;
  /** The words belong to a run (writing, translating) right now. */
  readOnly: boolean;
  placeholder?: string;
}) {
  const t = useGuideT("storyEditor");
  return (
    <div className={PAGE_COLUMN}>
      <AutoTextarea
        value={storyText}
        readOnly={readOnly}
        lang={language.id}
        dir={language.direction}
        aria-label={t("storyText")}
        placeholder={placeholder ?? `${language.storyGreeting} ${language.samplePhrase}`}
        minRows={10}
        onChange={(event) => {
          // While the story is written or translated its words are not the reader's to change.
          if (readOnly) return;
          // Any edit changes the text a mark was taken from.
          onMark(null);
          onChange(event.target.value, { coalesce: "story-text" });
        }}
        onSelect={(event) => {
          const { selectionStart, selectionEnd } = event.currentTarget;
          onMark(readOnly ? null : storyMarkFromText({ selectionStart, selectionEnd, storyText }));
        }}
      />
    </div>
  );
}

type AutoTextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  ref?: React.Ref<HTMLTextAreaElement>;
  minRows?: number;
};

/** A textarea that is exactly as tall as its words, so the page scrolls, not the field. */
export function AutoTextarea({ ref, minRows = 2, className, style, value, ...props }: AutoTextareaProps) {
  const inner = useRef<HTMLTextAreaElement | null>(null);
  const fit = () => {
    const el = inner.current;
    if (!el) return;
    // Measuring collapses the field for a moment; the page around it must not
    // scroll back up because of it (a finished draft taking over the page
    // the reader had followed down, a line typed near the end of a long story).
    const scroller = scrollParent(el);
    const top = scroller?.scrollTop ?? 0;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
    if (scroller && scroller.scrollTop !== top) scroller.scrollTop = top;
  };
  useLayoutEffect(fit, [value]);
  useEffect(() => {
    const el = inner.current;
    if (!el) return;
    const observer = new ResizeObserver(fit);
    observer.observe(el.parentElement ?? el);
    return () => observer.disconnect();
  }, []);
  return (
    <textarea
      {...props}
      value={value}
      rows={1}
      ref={(el) => {
        inner.current = el;
        if (typeof ref === "function") ref(el);
        else if (ref) (ref as React.RefObject<HTMLTextAreaElement | null>).current = el;
      }}
      style={{ ...pageFont, minHeight: `${minRows * 1.85}em`, ...style }}
      className={cn(
        PAGE_TEXT,
        "resize-none overflow-hidden border-0 bg-transparent p-0 placeholder:text-ink-400 focus:outline-none focus:ring-0 read-only:cursor-default",
        className,
      )}
    />
  );
}

/** The nearest ancestor that scrolls vertically. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if (overflow === "auto" || overflow === "scroll") return node;
  }
  return null;
}
