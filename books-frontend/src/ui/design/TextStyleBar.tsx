import { useEffect, useMemo, useRef, useState } from "react";
import { bookLanguagesOf } from "../../core/book/bookLanguages";
import type { BookLanguageId } from "../../core/config/bookLanguages";
import { createPortal } from "react-dom";
import { FloatingBarPortal } from "./FloatingBarPortal";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowUpToLine,
  Bold,
  Check,
  ChevronDown,
  ClipboardPaste,
  Italic,
  Minus,
  MoreHorizontal,
  MoveVertical,
  Paintbrush,
  Plus,
  Search,
  Trash2,
  Type,
  Underline,
} from "lucide-react";
import type { HAlign, TextBox, VAlign } from "../../core/types";
import type { ReadingModeId } from "../../core/config/ageWritingCatalog";
import {
  defaultBodyFontSeedPt,
  recommendFontSize,
  type FontSizeRec,
} from "../../core/config/typography";
import { ageBandLabel } from "../../core/config/storyCraftCatalog";
import { useAppConfigStore } from "../../state/appConfigStore";
import { useProjectsStore } from "../../state/projectsStore";
import {
  CATEGORY_LABEL,
  FONT_CATEGORY_ORDER,
  fontStack,
  fontsForBookLanguage,
  fontsForBookLanguages,
  getFont,
  loadFont,
  type FontCategory,
  type FontDef,
} from "../typography/fonts";
import { getBookLanguage } from "../../core/config/bookLanguages";
import { cn } from "../lib/cn";
import { ColorField } from "./ColorPicker";
import { LanguageInkFields, useBoxLanguages } from "./LanguageInkFields";
import { ShadowFlyout } from "./ShadowFlyout";
import { effectiveFontSizePct } from "./textFit";
import type { FloatingBarPlacement } from "./floatingBarPlacement";
import { PortalToolbarFlyout, placeViewportFlyout } from "./toolbarFlyout";

export type TextStyleKey = "bold" | "italic" | "underline";

/** Optional box-level chrome for the Canva-style whole-box toolbar. */
export type TextBoxToolbarChrome = {
  box: TextBox;
  /** Physical trim of one page (for pt conversion + age recommendations). */
  pageWidthIn: number;
  pageHeightIn: number;
  /**
   * Stage surface aspect (width/height) the box rect is normalized against —
   * equals the single-page aspect normally, or ~2× for a facing-page stage.
   */
  surfaceAspect: number;
  ageRangeId?: string;
  readingModeId?: ReadingModeId | null;
  onPatch: (patch: Partial<TextBox>, opts?: { coalesce?: string }) => void;
  /** Close a coalesced undo gesture (after a slider drag). */
  onGestureEnd: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onToggleLock: () => void;
  onCopyStyle: () => void;
  onPasteStyle: () => void;
  canPasteStyle: boolean;
  applyStyleToScope?: {
    label: string;
    count: number;
    applied: boolean;
    onApply: () => void;
  };
};

/**
 * Slim Canva-style floating toolbar: type and shadow on the row.
 * Apply / copy / paste style live under More. No dock.
 */
export function TextStyleBar({
  placement,
  bold,
  italic,
  underline,
  color,
  onToggle,
  onColor,
  chrome,
  languageBox,
  newLine,
}: {
  placement: FloatingBarPlacement;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color?: string;
  onToggle: (key: TextStyleKey) => void;
  onColor: (c: string) => void;
  chrome?: TextBoxToolbarChrome;
  /** The box being styled: when it holds several of the book's languages, each gets its own color. */
  languageBox?: Pick<TextBox, "paragraphs" | "color" | "fill">;
  /**
   * A new paragraph just started in a book in several languages: which of its
   * languages it is written in (null: only here, never translated).
   */
  newLine?: NewLineChoice;
}) {
  const perLanguage = useBoxLanguages(languageBox).length > 1;
  return (
    <FloatingBarPortal
      placement={placement}
      data-text-style-bar
      onMouseDown={(e) => {
        // Keep the caret / box selection alive, but don't block sliders / fields.
        if ((e.target as HTMLElement).closest("input, button, select, textarea, a")) return;
        e.preventDefault();
      }}
    >
      <div className="flex max-w-[calc(100vw-16px)] items-center gap-0.5 overflow-x-auto rounded-xl border border-ink-200 bg-white/95 p-1 shadow-lifted backdrop-blur">
        {newLine && <NewLinePicker choice={newLine} />}
        {chrome && (
          <>
            <FontField
              value={chrome.box.fontFamily}
              onChange={(fontFamily) => chrome.onPatch({ fontFamily })}
            />
            <span className="mx-0.5 h-5 w-px shrink-0 bg-ink-200" />
            <SizeStepper chrome={chrome} />
            <span className="mx-0.5 h-5 w-px shrink-0 bg-ink-200" />
            <AlignMenu
              align={chrome.box.align}
              vAlign={chrome.box.vAlign}
              onAlign={(align) => chrome.onPatch({ align })}
              onVAlign={(vAlign) => chrome.onPatch({ vAlign })}
            />
            <span className="mx-0.5 h-5 w-px shrink-0 bg-ink-200" />
          </>
        )}

        <Toggle label="Bold" active={bold} onClick={() => onToggle("bold")}>
          <Bold className="size-4" />
        </Toggle>
        <Toggle label="Italic" active={italic} onClick={() => onToggle("italic")}>
          <Italic className="size-4" />
        </Toggle>
        <Toggle label="Underline" active={underline} onClick={() => onToggle("underline")}>
          <Underline className="size-4" />
        </Toggle>

        <span className="mx-0.5 h-5 w-px shrink-0 bg-ink-200" />

        {perLanguage && languageBox ? (
          <LanguageInkFields box={languageBox} />
        ) : (
          <ColorField
            value={color ?? "#1f2937"}
            onChange={onColor}
            allowAlpha
            compact
            look="glyph"
            label="Text"
          />
        )}

        {chrome && (
          <>
            <span className="mx-0.5 h-5 w-px shrink-0 bg-ink-200" />
            <ShadowFlyout
              effects={chrome.box.effects}
              coalesceKey={`shadow-${chrome.box.id}`}
              textGlyphs
              onChange={(effects, opts) => chrome.onPatch({ effects }, opts)}
              onGestureEnd={chrome.onGestureEnd}
            />
            <MoreMenu chrome={chrome} />
            <Toggle label="Delete" active={false} onClick={chrome.onDelete}>
              <Trash2 className="size-4" />
            </Toggle>
          </>
        )}
      </div>
    </FloatingBarPortal>
  );
}

/** Overflow: apply / copy / paste style. Duplicate is ⌘D; lock lives in Arrange. */
function MoreMenu({ chrome }: { chrome: TextBoxToolbarChrome }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  return (
    <div ref={rootRef} className="relative shrink-0">
      <Toggle label="More" active={open} onClick={() => setOpen((o) => !o)}>
        <MoreHorizontal className="size-4" />
      </Toggle>
      <PortalToolbarFlyout
        open={open}
        onClose={() => setOpen(false)}
        triggerRef={rootRef}
        align="end"
        className="min-w-52 overflow-hidden py-1"
      >
        {chrome.applyStyleToScope && (
          <>
            <MenuItem
              icon={
                chrome.applyStyleToScope.applied
                  ? <Check className="size-4" />
                  : <Type className="size-4" />
              }
              label={
                chrome.applyStyleToScope.applied
                  ? `Applied to ${chrome.applyStyleToScope.label}`
                  : `Apply to ${chrome.applyStyleToScope.label}`
              }
              meta={`${chrome.applyStyleToScope.count}`}
              disabled={chrome.applyStyleToScope.applied}
              disabledReason="Every matching text box already uses this typography"
              onClick={() => {
                chrome.applyStyleToScope?.onApply();
                setOpen(false);
              }}
            />
            <div className="my-1 border-t border-ink-100" />
          </>
        )}
        <MenuItem
          icon={<Paintbrush className="size-4" />}
          label="Copy style"
          onClick={() => {
            chrome.onCopyStyle();
            setOpen(false);
          }}
        />
        <MenuItem
          icon={<ClipboardPaste className="size-4" />}
          label="Paste style"
          disabled={!chrome.canPasteStyle}
          onClick={() => {
            chrome.onPasteStyle();
            setOpen(false);
          }}
        />
      </PortalToolbarFlyout>
    </div>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  active,
  disabled,
  disabledReason,
  meta,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  meta?: string;
}) {
  return (
    <button
      type="button"
      title={
        disabled
          ? disabledReason ??
            (label === "Paste style" ? "Copy a text box's style first" : label)
          : label
      }
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs transition",
        disabled && "pointer-events-none opacity-40",
        active
          ? "bg-brand-50 font-medium text-brand-700"
          : "text-ink-700 hover:bg-ink-50",
      )}
    >
      <span className="text-ink-500">{icon}</span>
      <span className="min-w-0 flex-1">{label}</span>
      {meta && <span className="tabular-nums text-ink-400">{meta}</span>}
    </button>
  );
}

function SizeStepper({ chrome }: { chrome: TextBoxToolbarChrome }) {
  const typography = useAppConfigStore((s) => s.typography);
  const { box, pageWidthIn, pageHeightIn, surfaceAspect, ageRangeId, readingModeId, onPatch } =
    chrome;
  const trimH = pageHeightIn > 0 ? pageHeightIn : 8.27;
  const ptPerPct = trimH * 72;
  const sizePt = Math.round(effectiveFontSizePct(box, surfaceAspect) * ptPerPct * 2) / 2;
  const boxWidthIn = box.rect.w * surfaceAspect * trimH;

  const rec: FontSizeRec | null =
    ageRangeId && pageHeightIn && pageWidthIn
      ? recommendFontSize({
          ageRangeId,
          readingModeId,
          trim: { widthIn: pageWidthIn, heightIn: pageHeightIn },
          boxWidthIn,
          config: typography,
        })
      : null;
  const defaultPt =
    ageRangeId && pageHeightIn && pageWidthIn
      ? defaultBodyFontSeedPt({
          ageRangeId,
          readingModeId,
          trim: { widthIn: pageWidthIn, heightIn: pageHeightIn },
          config: typography,
        })
      : null;

  const setPt = (pt: number) => onPatch({ fontSizePct: Math.max(6, pt) / ptPerPct });

  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <Toggle label="Smaller" active={false} onClick={() => setPt(sizePt - 1)}>
        <Minus className="size-3.5" />
      </Toggle>
      <button
        type="button"
        title={
          defaultPt != null && ageRangeId
            ? `Default for ${ageBandLabel(ageRangeId)}: ${defaultPt}pt. Larger sizes are always allowed.`
            : "Font size"
        }
        onClick={() => defaultPt != null && setPt(defaultPt)}
        className={cn(
          "min-w-9 rounded-lg px-1 py-1 text-center text-xs font-semibold tabular-nums transition",
          rec && sizePt < rec.floorPt
            ? "text-accent-600 hover:bg-accent-50"
            : rec && sizePt >= rec.minPt && sizePt <= rec.maxPt
              ? "text-brand-700 hover:bg-brand-50"
              : "text-ink-700 hover:bg-ink-100",
        )}
      >
        {sizePt}
      </button>
      <Toggle label="Larger" active={false} onClick={() => setPt(sizePt + 1)}>
        <Plus className="size-3.5" />
      </Toggle>
    </div>
  );
}

/** Horizontal + vertical align in one flyout. */
function AlignMenu({
  align,
  vAlign,
  onAlign,
  onVAlign,
}: {
  align: HAlign;
  vAlign: VAlign;
  onAlign: (a: HAlign) => void;
  onVAlign: (a: VAlign) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const hOpts: { id: HAlign; icon: React.ReactNode; title: string }[] = [
    { id: "left", icon: <AlignLeft className="size-4" />, title: "Align left" },
    { id: "center", icon: <AlignCenter className="size-4" />, title: "Align center" },
    { id: "right", icon: <AlignRight className="size-4" />, title: "Align right" },
    { id: "justify", icon: <AlignJustify className="size-4" />, title: "Justify" },
  ];
  const vOpts: { id: VAlign; icon: React.ReactNode; title: string }[] = [
    { id: "top", icon: <ArrowUpToLine className="size-4" />, title: "Align top" },
    { id: "center", icon: <MoveVertical className="size-4" />, title: "Align middle" },
    { id: "bottom", icon: <ArrowDownToLine className="size-4" />, title: "Align bottom" },
  ];
  const current = hOpts.find((o) => o.id === align) ?? hOpts[0];

  return (
    <div ref={rootRef} className="relative shrink-0">
      <Toggle label="Align" active={open} onClick={() => setOpen((o) => !o)}>
        {current.icon}
      </Toggle>
      <PortalToolbarFlyout
        open={open}
        onClose={() => setOpen(false)}
        triggerRef={rootRef}
        className="flex flex-col gap-1 p-1.5"
      >
        <div className="flex gap-0.5">
          {hOpts.map((o) => (
            <Toggle
              key={o.id}
              label={o.title}
              active={align === o.id}
              onClick={() => onAlign(o.id)}
            >
              {o.icon}
            </Toggle>
          ))}
        </div>
        <div className="flex gap-0.5">
          {vOpts.map((o) => (
            <Toggle
              key={o.id}
              label={o.title}
              active={vAlign === o.id}
              onClick={() => onVAlign(o.id)}
            >
              {o.icon}
            </Toggle>
          ))}
        </div>
      </PortalToolbarFlyout>
    </div>
  );
}

/**
 * Grouped font picker with live face previews and language-aware sample phrases.
 */
function FontField({ value, onChange }: { value: string; onChange: (family: string) => void }) {
  const current = getFont(value);
  const languageId = useProjectsStore((state) => state.current()?.config.contentLocale);
  // A book in several languages offers only fonts that print every language's letters.
  const languageKey = useProjectsStore((state) => {
    const config = state.current()?.config;
    return config ? bookLanguagesOf(config).join(",") : "";
  });
  const language = getBookLanguage(languageId);
  const languagePolicy = useAppConfigStore((state) => state.bookLanguages);
  const availableFonts = useMemo(
    () => (languageKey.includes(",") ? fontsForBookLanguages(languageKey.split(","), languagePolicy) : fontsForBookLanguage(languageId, languagePolicy)),
    [languageId, languageKey, languagePolicy],
  );
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"all" | FontCategory>("all");
  const [menuPos, setMenuPos] = useState<{
    left: number;
    top: number;
    width: number;
    maxHeight?: number;
  } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (value) loadFont(value);
  }, [value]);

  useEffect(() => {
    if (!open) return;
    for (const f of availableFonts) loadFont(f.id);
    const place = () => {
      const el = triggerRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const panel = menuRef.current;
      const box = placeViewportFlyout({
        trigger: r,
        width: panel?.offsetWidth ?? 340,
        height: panel?.offsetHeight || 480,
      });
      setMenuPos({
        left: box.left,
        top: box.top,
        width: 340,
        maxHeight: box.maxHeight,
      });
    };
    place();
    const raf = requestAnimationFrame(place);
    requestAnimationFrame(() => searchRef.current?.focus());
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [availableFonts, open]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function pick(font: FontDef) {
    loadFont(font.family);
    onChange(font.family);
    setOpen(false);
    setQuery("");
  }

  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    return availableFonts.filter((font) => {
      if (categoryFilter !== "all" && font.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        font.label.toLowerCase().includes(q) ||
        CATEGORY_LABEL[font.category].toLowerCase().includes(q)
      );
    });
  }, [availableFonts, categoryFilter, q]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{ fontFamily: fontStack(current?.family ?? value) }}
        className="flex h-7 max-w-32 shrink-0 items-center justify-between gap-1.5 rounded-lg border border-ink-200 bg-white px-2 text-left text-xs text-ink-800 transition hover:border-brand-300"
      >
        <span className="truncate">{current?.label ?? value}</span>
        <ChevronDown className="size-3.5 shrink-0 text-ink-400" />
      </button>

      {open &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            data-text-style-bar
            className="fixed z-100 overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-2xl ring-1 ring-black/5"
            style={{
              left: menuPos.left,
              top: menuPos.top,
              width: menuPos.width,
              ...(menuPos.maxHeight
                ? { maxHeight: menuPos.maxHeight, overflowY: "auto" }
                : {}),
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {/* Header: Language certified notice */}
            <div className="flex items-center justify-between border-b border-ink-100/80 bg-linear-to-r from-ink-50/70 to-brand-50/30 px-3 py-2 text-xs">
              <div className="flex items-center gap-1.5 font-medium text-ink-700">
                <span className="text-sm select-none">{language.flag}</span>
                <span>Certified for {language.endonym}</span>
                <span className="font-mono text-xs text-ink-400">({language.regionShort})</span>
              </div>
              <span className="font-mono text-xs text-ink-400">
                {availableFonts.length} fonts
              </span>
            </div>

            {/* Search */}
            <div className="flex items-center gap-2 border-b border-ink-100 px-3 py-2">
              <Search className="size-3.5 shrink-0 text-ink-400" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search certified fonts…"
                className="w-full text-xs text-ink-800 outline-none placeholder:text-ink-400"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="rounded p-0.5 text-ink-400 hover:text-ink-700"
                >
                  <Search className="size-3" />
                </button>
              )}
            </div>

            {/* Category Filter Pills */}
            <div className="flex items-center gap-1 overflow-x-auto border-b border-ink-100/70 px-2 py-1.5 scrollbar-none">
              <button
                type="button"
                onClick={() => setCategoryFilter("all")}
                className={cn(
                  "shrink-0 rounded-md px-2 py-0.5 text-xs font-medium transition",
                  categoryFilter === "all"
                    ? "bg-brand-600 text-white"
                    : "bg-ink-100/60 text-ink-600 hover:bg-ink-100",
                )}
              >
                All ({availableFonts.length})
              </button>
              {FONT_CATEGORY_ORDER.map((cat) => {
                const count = availableFonts.filter((f) => f.category === cat).length;
                if (count === 0) return null;
                const active = categoryFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={cn(
                      "shrink-0 rounded-md px-2 py-0.5 text-xs font-medium transition",
                      active
                        ? "bg-brand-600 text-white"
                        : "bg-ink-100/60 text-ink-600 hover:bg-ink-100",
                    )}
                  >
                    {CATEGORY_LABEL[cat]}
                  </button>
                );
              })}
            </div>

            {/* Font list */}
            <div className="max-h-72 overflow-y-auto p-1.5">
              {filtered.length > 0 ? (
                <FontOptionList
                  fonts={filtered}
                  currentId={current?.id}
                  samplePhrase={language.samplePhrase}
                  onPick={pick}
                />
              ) : (
                <div className="py-6 text-center text-xs text-ink-400">
                  No fonts match &ldquo;{query}&rdquo;
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

function FontOptionList({
  fonts,
  currentId,
  samplePhrase,
  onPick,
}: {
  fonts: FontDef[];
  currentId?: string;
  samplePhrase: string;
  onPick: (font: FontDef) => void;
}) {
  return (
    <div className="space-y-0.5">
      {fonts.map((f) => {
        const isCurrent = f.id === currentId;
        return (
          <button
            key={f.id}
            type="button"
            onClick={() => onPick(f)}
            className={cn(
              "group flex w-full flex-col justify-center rounded-xl px-2.5 py-2 text-left transition",
              isCurrent
                ? "bg-brand-50/80 ring-1 ring-brand-300"
                : "hover:bg-ink-50/90",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                style={{ fontFamily: fontStack(f.family) }}
                className={cn(
                  "truncate text-base leading-snug tracking-tight",
                  isCurrent ? "font-semibold text-brand-900" : "text-ink-900",
                )}
              >
                {f.label}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="rounded bg-ink-100/70 px-1.5 py-0.5 text-xs font-medium text-ink-500 uppercase">
                  {CATEGORY_LABEL[f.category]}
                </span>
                {isCurrent && <Check className="size-3.5 text-brand-600" strokeWidth={3} />}
              </div>
            </div>

            {/* Live localized sample phrase */}
            <span
              style={{ fontFamily: fontStack(f.family) }}
              className="mt-0.5 truncate text-xs text-ink-400 group-hover:text-ink-600 transition-colors"
            >
              {samplePhrase}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export interface NewLineChoice {
  langs: readonly { id: BookLanguageId; tag: string; name: string }[];
  chosen: BookLanguageId | null;
  onPick: (lang: BookLanguageId | null) => void;
}

/**
 * The language of a paragraph just started with Enter (docs/MULTI_LANGUAGE.md,
 * "New lines"): one of the book's languages, the others then written from it,
 * or "Only here", the parent's own words, never translated.
 */
function NewLinePicker({ choice }: { choice: NewLineChoice }) {
  const option = (lang: BookLanguageId | null, label: string, title: string) => {
    const active = choice.chosen === lang;
    return (
      <button
        key={lang ?? "here"}
        type="button"
        role="radio"
        aria-checked={active}
        title={title}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => choice.onPick(lang)}
        className={cn(
          "flex h-7 shrink-0 items-center rounded-lg border px-1.5 text-xs font-medium transition pointer-coarse:h-11",
          active ? "border-brand-500 bg-brand-50 text-brand-700" : "border-transparent text-ink-600 hover:bg-ink-100",
        )}
      >
        {label}
      </button>
    );
  };
  return (
    <>
      <div role="radiogroup" aria-label="Language of the new paragraph" className="flex shrink-0 items-center gap-0.5">
        <span className="px-1 text-xs text-ink-500">New paragraph in</span>
        {choice.langs.map((lang) => option(lang.id, lang.tag, `${lang.name}: the other languages are written from it`))}
        {option(null, "Only here", "Your own words on this page, not translated")}
      </div>
      <span className="mx-0.5 h-5 w-px shrink-0 bg-ink-200" />
    </>
  );
}

function Toggle({
  children,
  active,
  onClick,
  label,
  disabled,
}: {
  children: React.ReactNode;
  active: boolean;
  onClick: () => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-lg border transition",
        disabled && "pointer-events-none opacity-40",
        active
          ? "border-brand-500 bg-brand-50 text-brand-700"
          : "border-transparent text-ink-600 hover:bg-ink-100 hover:text-brand-600",
      )}
    >
      {children}
    </button>
  );
}
