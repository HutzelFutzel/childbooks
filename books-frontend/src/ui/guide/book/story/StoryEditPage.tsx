"use client";

/**
 * The page while the reader writes: the story's sections, one after another, on
 * one sheet. A section is a quiet heading and its words; its actions (split at
 * the cursor, merge with the next, remove when empty) sit in a small menu on
 * the heading. A one-section story has no heading at all.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Merge, MoreHorizontal, Scissors, Trash2 } from "lucide-react";
import type { BookLanguageDefinition } from "../../../../core/config/bookLanguages";
import { defaultBeatLabel } from "../../../../core/story/beats";
import { cn } from "../../../lib/cn";
import { gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import { useGuideT } from "../../intl";
import { PAGE_COLUMN, PAGE_TEXT, SECTION_GAP, SECTION_HEADING, pageFont } from "./pageStyle";
import { isRemovable, type StorySections } from "./useStorySections";
import { scrollPageTo } from "./scrollPage";

export function StoryEditPage({
  sections: model,
  language,
  readOnly,
  placeholder,
  scrollerRef,
}: {
  sections: StorySections;
  language: BookLanguageDefinition;
  readOnly: boolean;
  placeholder?: string;
  scrollerRef: RefObject<HTMLDivElement | null>;
}) {
  const t = useGuideT("storyEditor");
  const { sections, focus, clearFocus } = model;
  const fields = useRef(new Map<number, HTMLTextAreaElement>());
  /** The last caret in each section, so "Split at cursor" works from the menu. */
  const carets = useRef(new Map<number, number>());
  const many = sections.length > 1 || Boolean(sections[0]?.title.trim());

  // The flash runs from an effect after the hook, so it joins the context to be reverted on unmount.
  const { contextSafe } = useGSAP();
  const flash = contextSafe((section: HTMLElement) => {
    gsap.fromTo(
      section,
      { backgroundColor: "rgba(20,22,58,0.045)" },
      { backgroundColor: "rgba(20,22,58,0)", duration: 1.1, ease: "power2.out", clearProps: "backgroundColor" },
    );
  });

  // After a structural change: put the caret where the words went, and show it.
  useEffect(() => {
    if (!focus) return;
    const field = fields.current.get(focus.index);
    clearFocus();
    if (!field) return;
    field.focus({ preventScroll: true });
    const at = focus.caret === "end" ? field.value.length : 0;
    field.setSelectionRange(at, at);
    const section = field.closest<HTMLElement>("[data-section]");
    if (section && scrollerRef.current) scrollPageTo(scrollerRef.current, section, 0.2);
    if (focus.flash && section && !prefersReducedMotion()) flash(section);
  }, [focus, clearFocus, scrollerRef]); // eslint-disable-line react-hooks/exhaustive-deps -- `flash` is a fresh context-safe wrapper each render

  return (
    <div className={PAGE_COLUMN}>
      {sections.map((section, index) => (
        <section
          key={section.id}
          id={`story-section-${index}`}
          data-section={index}
          className={cn("-mx-3 rounded-xl px-3", index > 0 && SECTION_GAP)}
        >
          {many && (
            <SectionHeading
              index={index}
              title={section.title}
              total={sections.length}
              readOnly={readOnly}
              canSplit={Boolean(section.text.trim())}
              canRemove={isRemovable(section, sections.length)}
              onRename={(title) => model.rename(index, title)}
              onEnter={() => fields.current.get(index)?.focus()}
              onSplit={() => model.split(index, carets.current.get(index))}
              onMerge={index < sections.length - 1 ? () => model.merge(index) : undefined}
              onRemove={() => model.remove(index)}
            />
          )}
          <AutoTextarea
            ref={(el) => {
              if (el) fields.current.set(index, el);
              else fields.current.delete(index);
            }}
            value={section.text}
            readOnly={readOnly}
            lang={language.id}
            dir={language.direction}
            aria-label={many ? t("sectionText", { n: index + 1 }) : t("storyText")}
            placeholder={
              index === 0 && !many
                ? placeholder ?? `${language.storyGreeting} ${language.samplePhrase}`
                : t("sectionPlaceholder", { name: section.title.trim() || defaultBeatLabel(index) })
            }
            minRows={many ? 1 : 10}
            onChange={(event) => model.setText(index, event.target.value)}
            onSelect={(event) => {
              const { selectionStart, selectionEnd } = event.currentTarget;
              carets.current.set(index, selectionStart);
              model.select(index, selectionStart, selectionEnd);
            }}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key === "Enter") {
                event.preventDefault();
                model.split(index, event.currentTarget.selectionStart);
              }
            }}
          />
        </section>
      ))}
    </div>
  );
}

function SectionHeading({
  index,
  title,
  readOnly,
  canSplit,
  canRemove,
  onRename,
  onEnter,
  onSplit,
  onMerge,
  onRemove,
}: {
  index: number;
  title: string;
  total: number;
  readOnly: boolean;
  canSplit: boolean;
  canRemove: boolean;
  onRename: (title: string) => void;
  onEnter: () => void;
  onSplit: () => void;
  onMerge?: () => void;
  onRemove: () => void;
}) {
  const t = useGuideT("storyEditor");
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);

  const item =
    "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] normal-case tracking-normal text-ink-700 transition hover:bg-ink-50 hover:text-ink-900 disabled:pointer-events-none disabled:opacity-40";
  return (
    <div className={cn(SECTION_HEADING, "group/heading")}>
      <SectionNumber index={index} />
      <input
        value={title}
        readOnly={readOnly}
        onChange={(event) => onRename(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onEnter();
          }
        }}
        placeholder={defaultBeatLabel(index)}
        aria-label={t("sectionTitle", { n: index + 1 })}
        className="min-w-0 flex-1 rounded-md border-0 bg-transparent p-0 font-sans text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-500 placeholder:text-ink-300 focus:text-ink-900 focus:outline-none focus:ring-0"
      />
      {!readOnly && (
        <div ref={menuRef} className="relative">
          <button
            type="button"
            // Keep the caret in the text: "Split at cursor" needs it.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setOpen((value) => !value)}
            aria-label={t("sectionActions")}
            aria-expanded={open}
            className={cn(
              "flex size-7 items-center justify-center rounded-lg text-ink-400 transition hover:bg-ink-50 hover:text-ink-800 focus-visible:opacity-100",
              open ? "opacity-100" : "opacity-0 group-hover/heading:opacity-100",
            )}
          >
            <MoreHorizontal className="size-4" aria-hidden />
          </button>
          {open && (
            <div
              role="menu"
              className="absolute right-0 top-8 z-30 w-52 rounded-xl bg-white p-1 shadow-lifted ring-1 ring-ink-900/5"
            >
              <button
                type="button"
                role="menuitem"
                disabled={!canSplit}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setOpen(false);
                  onSplit();
                }}
                className={item}
              >
                <Scissors className="size-3.5 text-ink-400" aria-hidden />
                {t("splitAtCursor")}
                <kbd className="ml-auto font-sans text-[10.5px] text-ink-400">⌘⇧↵</kbd>
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!onMerge}
                onClick={() => {
                  setOpen(false);
                  onMerge?.();
                }}
                className={item}
              >
                <Merge className="size-3.5 text-ink-400" aria-hidden />
                {t("mergeWithNext")}
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!canRemove}
                onClick={() => {
                  setOpen(false);
                  onRemove();
                }}
                className={item}
              >
                <Trash2 className="size-3.5 text-ink-400" aria-hidden />
                {t("removeSection")}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The section's number, hung in the page's left margin. */
export function SectionNumber({ index }: { index: number }) {
  return (
    <span
      aria-hidden
      className="absolute -left-9 hidden w-5 text-center font-serif text-xs tracking-normal text-ink-300 sm:block"
    >
      {index + 1}
    </span>
  );
}

type AutoTextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  ref?: React.Ref<HTMLTextAreaElement>;
  minRows?: number;
};

/** A textarea that is exactly as tall as its words, so the page scrolls, not the field. */
function AutoTextarea({ ref, minRows = 2, className, style, value, ...props }: AutoTextareaProps) {
  const inner = useRef<HTMLTextAreaElement | null>(null);
  const fit = () => {
    const el = inner.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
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
        "resize-none overflow-hidden border-0 bg-transparent p-0 placeholder:text-ink-300 focus:outline-none focus:ring-0 read-only:cursor-default",
        className,
      )}
    />
  );
}
