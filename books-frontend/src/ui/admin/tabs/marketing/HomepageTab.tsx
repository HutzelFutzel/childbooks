"use client";

import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  History,
  ImageIcon,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Type,
  Upload,
} from "lucide-react";
import { useAppConfigStore } from "../../../../state/appConfigStore";
import type { BrandAsset } from "../../../../core/config/branding";
import {
  SITE_IMAGE_CHARACTER_SHEET_PROMPT,
  SITE_IMAGE_SLOTS,
  SITE_IMAGE_SLOT_META,
  SITE_IMAGE_STYLE_BIBLE,
  type HomepageSectionId,
  type SiteImageSlot,
  type SiteImageSlotMeta,
} from "../../../../core/config/siteImages";
import {
  SITE_TEXT_SLOTS,
  SITE_TEXT_SLOT_META,
  type SiteTextSlot,
  type SiteTextSlotMeta,
} from "../../../../core/config/siteContent";
import { Button } from "../../../components/Button";
import { Input, Textarea } from "../../../components/Input";
import { Modal } from "../../../components/Modal";
import { cn } from "../../../lib/cn";
import { Disclosure, EditorTabs, Section, TabIntro } from "../products/parts";
import { CustomerStoriesPanel } from "./CustomerStoriesPanel";
import { useUnsavedChanges } from "../../unsavedChanges";

function readBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      const comma = result.indexOf(",");
      resolve({
        base64: comma >= 0 ? result.slice(comma + 1) : result,
        mimeType: file.type || "image/png",
      });
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

type SectionFilter = "all" | HomepageSectionId;

const SECTION_META: {
  id: HomepageSectionId;
  phase: string;
  title: string;
  hint: string;
}[] = [
  {
    id: "hero",
    phase: "Phase 1",
    title: "Hero & Angled Spread Bridge",
    hint: "Above-the-fold headline, single CTA button, handwritten margin note, standing hardcover (LCP), and the angled open spread bridge.",
  },
  {
    id: "familiar",
    phase: "Phase 2",
    title: "“A familiar face. On every page.”",
    hint: "Left open storybook spread and 3 horizontal feature cards with 80×60 thumbnail crops.",
  },
  {
    id: "how",
    phase: "Phase 3",
    title: "“How it works” (01 · 02 · 03)",
    hint: "Three numbered steps paired with transparent-background mascot cutouts (Pip, Lumen, Bramble).",
  },
  {
    id: "books",
    phase: "Phase 4",
    title: "“Our books” Showcase & Wooden Shelf",
    hint: "Three square book covers resting on the wooden shelf ledge, plus the three value pillars underneath.",
  },
  {
    id: "story",
    phase: "Phase 5",
    title: "“Our story” & Customer Stories",
    hint: "Warm blush founder story band with two framed 4:5 portraits, plus the Customer Stories bar with peeking mascots.",
  },
  {
    id: "pricing",
    phase: "Phase 6",
    title: "Pricing, Split FAQ & Closing CTA Band",
    hint: "Paperback and Hardcover product cards, digital eBook callout, split FAQ header, and the terracotta closing banner.",
  },
];

const ACTIVE_IMAGE_SLOTS = SITE_IMAGE_SLOTS.map((s) => SITE_IMAGE_SLOT_META[s]).filter(
  (m) => !m.legacy,
);
const ACTIVE_TEXT_SLOTS = SITE_TEXT_SLOTS.map((s) => SITE_TEXT_SLOT_META[s]).filter(
  (m) => !m.legacy,
);

/**
 * Marketing → Homepage: centralized CMS for all 18 homepage illustrations,
 * SEO alt text, AI generation prompts, and inline copy overrides across Phases 1–6.
 */
export function HomepageTab() {
  const siteImages = useAppConfigStore((s) => s.siteImages);
  const siteContent = useAppConfigStore((s) => s.siteContent);

  const [sectionFilter, setSectionFilter] = useState<SectionFilter>("all");
  const [search, setSearch] = useState("");
  const [showLegacy, setShowLegacy] = useState(false);
  const [inspectingSlot, setInspectingSlot] = useState<SiteImageSlot | null>(null);

  const uploadedCount = useMemo(
    () => ACTIVE_IMAGE_SLOTS.filter((m) => Boolean(siteImages.images[m.slot]?.imageUrl)).length,
    [siteImages.images],
  );
  const overriddenTextCount = useMemo(
    () => ACTIVE_TEXT_SLOTS.filter((m) => siteContent.text[m.slot] !== undefined).length,
    [siteContent.text],
  );

  const q = search.trim().toLowerCase();

  const visibleSections = useMemo(
    () =>
      SECTION_META.filter((s) => sectionFilter === "all" || s.id === sectionFilter).map((sec) => {
        const images = SITE_IMAGE_SLOTS.map((id) => SITE_IMAGE_SLOT_META[id]).filter(
          (m) =>
            m.section === sec.id &&
            (showLegacy || !m.legacy) &&
            (!q ||
              m.label.toLowerCase().includes(q) ||
              m.slot.toLowerCase().includes(q) ||
              m.whereUsed.toLowerCase().includes(q) ||
              m.defaultAlt.toLowerCase().includes(q)),
        );
        const texts = SITE_TEXT_SLOTS.map((id) => SITE_TEXT_SLOT_META[id]).filter(
          (m) =>
            m.section === sec.id &&
            (showLegacy || !m.legacy) &&
            (!q ||
              m.label.toLowerCase().includes(q) ||
              m.slot.toLowerCase().includes(q) ||
              (siteContent.text[m.slot] ?? m.defaultValue).toLowerCase().includes(q)),
        );
        return { ...sec, images, texts };
      }),
    [sectionFilter, showLegacy, q, siteContent.text],
  );

  const inspectedMeta = inspectingSlot ? SITE_IMAGE_SLOT_META[inspectingSlot] : null;
  const inspectedAsset = inspectingSlot ? (siteImages.images[inspectingSlot] ?? null) : null;
  const inspectedHistory = inspectingSlot ? (siteImages.history[inspectingSlot] ?? []) : [];

  const copyText = (value: string, label: string) => {
    void navigator.clipboard.writeText(value);
    toast.success(`${label} copied to clipboard.`);
  };

  return (
    <div className="space-y-6">
      <TabIntro
        elsewhere="Site-wide logos, favicons, colors, and the Open Graph share card live in Marketing → Branding. FAQ questions and answers live in Marketing → SEO."
      >
        Manage every illustration, photograph, SEO alt description, and text slot on the public
        homepage (<code>/</code>). You can also edit directly on the live page by signing in and
        clicking <strong>Edit page</strong> in the bottom-right corner.
      </TabIntro>

      {/* Summary bar + Style Bible helper */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink-100 bg-white p-4 shadow-2xs">
        <div className="flex flex-wrap items-center gap-4 text-xs text-ink-600">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink-900">
            <ImageIcon className="size-4 text-brand-600" />
            <span>
              <strong>{uploadedCount}</strong> / {ACTIVE_IMAGE_SLOTS.length} illustrations uploaded
            </span>
          </span>
          <span className="text-ink-300">·</span>
          <span className="inline-flex items-center gap-1.5 font-medium text-ink-900">
            <Type className="size-4 text-brand-600" />
            <span>
              <strong>{overriddenTextCount}</strong> custom text override
              {overriddenTextCount === 1 ? "" : "s"} ({ACTIVE_TEXT_SLOTS.length} total slots)
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-ink-500 select-none">
            <input
              type="checkbox"
              checked={showLegacy}
              onChange={(e) => setShowLegacy(e.target.checked)}
              className="rounded border-ink-300 text-brand-600 focus:ring-brand-500"
            />
            Show legacy slots
          </label>
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-800 shadow-2xs transition hover:border-ink-300 hover:bg-ink-50"
          >
            <span>Open live homepage</span>
            <ExternalLink className="size-3.5" />
          </a>
        </div>
      </div>

      {/* Style Bible & Character Sheet Reference */}
      <Disclosure label="AI Art Direction — Style Bible & Character Reference Sheet (Phase 0)">
        <div className="grid gap-4 pt-2 lg:grid-cols-2">
          <div className="space-y-2 rounded-xl bg-ink-50/70 p-3.5 ring-1 ring-inset ring-ink-100">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink-800">
                1. Global Style Bible (prepended when copying prompts below)
              </span>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Copy className="size-3.5" />}
                onClick={() => copyText(SITE_IMAGE_STYLE_BIBLE, "Style bible")}
              >
                Copy style bible
              </Button>
            </div>
            <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-lg bg-white p-2.5 font-mono text-[11px] leading-relaxed text-ink-600 ring-1 ring-inset ring-ink-100">
              {SITE_IMAGE_STYLE_BIBLE}
            </pre>
          </div>

          <div className="space-y-2 rounded-xl bg-ink-50/70 p-3.5 ring-1 ring-inset ring-ink-100">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink-800">
                2. Character Sheet Prompt (generate once first & attach as reference)
              </span>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Sparkles className="size-3.5" />}
                onClick={() =>
                  copyText(
                    `${SITE_IMAGE_STYLE_BIBLE}\n\n${SITE_IMAGE_CHARACTER_SHEET_PROMPT}`,
                    "Character sheet full prompt",
                  )
                }
              >
                Copy full prompt
              </Button>
            </div>
            <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-lg bg-white p-2.5 font-mono text-[11px] leading-relaxed text-ink-600 ring-1 ring-inset ring-ink-100">
              {SITE_IMAGE_CHARACTER_SHEET_PROMPT}
            </pre>
          </div>
        </div>
      </Disclosure>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <EditorTabs
          value={sectionFilter}
          onChange={(id) => setSectionFilter(id as SectionFilter)}
          items={[
            { id: "all", label: "All sections" },
            { id: "hero", label: "1 · Hero" },
            { id: "familiar", label: "2 · Familiar Face" },
            { id: "how", label: "3 · How It Works" },
            { id: "books", label: "4 · Our Books" },
            { id: "story", label: "5 · Our Story" },
            { id: "pricing", label: "6 · Pricing & CTA" },
          ]}
        />
        <div className="relative min-w-60 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter slots, copy, or alt text…"
            className="pl-9"
          />
        </div>
      </div>

      {/* Customer stories: a list the admin grows, not fixed slots — shown with the Our Story section. */}
      {(sectionFilter === "all" || sectionFilter === "story") && !q && <CustomerStoriesPanel />}

      {/* Sections top-to-bottom */}
      <div className="space-y-6">
        {visibleSections.map((sec) => {
          if (sec.images.length === 0 && sec.texts.length === 0) return null;
          return (
            <Section
              key={sec.id}
              title={`${sec.phase} — ${sec.title}`}
              hint={sec.hint}
            >
              <div className="space-y-6">
                {/* Illustrations & Photos */}
                {sec.images.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-400">
                      Illustrations & Photos ({sec.images.length})
                    </h4>
                    <div className="grid gap-3 lg:grid-cols-2">
                      {sec.images.map((meta) => (
                        <SiteImageCard
                          key={meta.slot}
                          meta={meta}
                          asset={siteImages.images[meta.slot] ?? null}
                          historyCount={(siteImages.history[meta.slot] ?? []).length}
                          onInspect={() => setInspectingSlot(meta.slot)}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* Copy Slots */}
                {sec.texts.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-400">
                      Editable Copy Slots ({sec.texts.length})
                    </h4>
                    <div className="grid gap-3 md:grid-cols-2">
                      {sec.texts.map((meta) => (
                        <SiteTextCard
                          key={meta.slot}
                          meta={meta}
                          override={siteContent.text[meta.slot]}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </Section>
          );
        })}
      </div>

      <SiteImageInspectorModal
        meta={inspectedMeta}
        asset={inspectedAsset}
        history={inspectedHistory}
        onClose={() => setInspectingSlot(null)}
      />
    </div>
  );
}

// ---- Image Slot Card ---------------------------------------------------------------

function SiteImageCard({
  meta,
  asset,
  historyCount,
  onInspect,
}: {
  meta: SiteImageSlotMeta;
  asset: BrandAsset | null;
  historyCount: number;
  onInspect: () => void;
}) {
  const upload = useAppConfigStore((s) => s.uploadSiteImage);
  const updateAlt = useAppConfigStore((s) => s.updateSiteImageAlt);
  const remove = useAppConfigStore((s) => s.removeSiteImage);

  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [altDraft, setAltDraft] = useState(asset?.alt ?? meta.defaultAlt);
  const [savingAlt, setSavingAlt] = useState(false);

  const currentAlt = asset?.alt ?? meta.defaultAlt;
  const altDirty = Boolean(asset?.imageUrl) && altDraft.trim() !== currentAlt.trim();

  const onPick = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file (WebP, PNG, JPG).");
      return;
    }
    setBusy(true);
    try {
      const { base64, mimeType } = await readBase64(file);
      const nextAlt = altDraft.trim() || meta.defaultAlt;
      await upload(meta.slot, base64, mimeType, nextAlt);
      toast.success(`${meta.label} uploaded.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const onSaveAlt = async () => {
    if (!asset?.imageUrl) return;
    setSavingAlt(true);
    try {
      await updateAlt(meta.slot, altDraft.trim() || meta.defaultAlt);
      toast.success("SEO alt text saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save alt text.");
    } finally {
      setSavingAlt(false);
    }
  };

  const onRemove = async () => {
    setBusy(true);
    try {
      await remove(meta.slot);
      toast.success(`${meta.label} cleared (kept in version history).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove image.");
    } finally {
      setBusy(false);
    }
  };

  const copyPrompt = () => {
    if (!meta.prompt) return;
    const full = `${SITE_IMAGE_STYLE_BIBLE}\n\n${meta.prompt}`;
    void navigator.clipboard.writeText(full);
    toast.success(`Full prompt for ${meta.slot} copied.`);
  };

  const hasCustom = Boolean(asset?.imageUrl);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) void onPick(file);
      }}
      className={cn(
        "flex flex-col gap-3 rounded-xl bg-white p-3.5 ring-1 ring-inset transition",
        dragOver ? "bg-brand-50/40 ring-2 ring-brand-400" : "ring-ink-100 hover:ring-ink-200",
      )}
    >
      <div className="flex items-start gap-3.5">
        {/* Aspect-aware thumbnail */}
        <button
          type="button"
          onClick={onInspect}
          title="Inspect full image & version history"
          className="group relative flex h-24 w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] [background-size:8px_8px] bg-ink-50/70 ring-1 ring-inset ring-ink-100 transition hover:ring-brand-300"
        >
          {hasCustom ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={asset!.imageUrl}
              alt={currentAlt}
              className={cn(
                "size-full",
                meta.fit === "cover" ? "object-cover" : "object-contain p-1.5",
              )}
            />
          ) : (
            <div className="flex flex-col items-center gap-1 p-2 text-center">
              <ImageIcon className="size-5 text-ink-300" />
              <span className="font-mono text-[10px] text-ink-400">{meta.ratio}</span>
            </div>
          )}
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-ink-900/45 opacity-0 transition-opacity group-hover:opacity-100">
            <Eye className="size-4 text-white" />
          </span>
        </button>

        {/* Slot metadata & actions */}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-xs font-semibold text-ink-900">{meta.label}</span>
            <code className="rounded bg-ink-100 px-1.5 py-0.5 font-mono text-[10px] text-ink-600">
              {meta.slot}
            </code>
            {meta.legacy && (
              <span className="rounded bg-accent-50 px-1.5 py-0.5 text-[10px] font-semibold text-accent-700">
                Legacy
              </span>
            )}
            {hasCustom ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-success-50 px-2 py-0.5 text-[10px] font-semibold text-success-700">
                <CheckCircle2 className="size-2.5" /> Live
              </span>
            ) : (
              <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[10px] font-medium text-ink-500">
                Placeholder
              </span>
            )}
          </div>

          <p className="text-[11px] text-ink-500">
            {meta.whereUsed} · <span className="font-mono text-ink-600">{meta.spec}</span>
          </p>
          <p className="text-[11px] leading-relaxed text-ink-400">{meta.hint}</p>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <Button
              variant="secondary"
              size="sm"
              loading={busy}
              leftIcon={<Upload className="size-3.5" />}
              onClick={() => inputRef.current?.click()}
            >
              {hasCustom ? "Replace" : "Upload"}
            </Button>
            {meta.prompt && (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<Sparkles className="size-3.5 text-brand-600" />}
                onClick={copyPrompt}
                title="Copies the global Style Bible + this slot's prompt"
              >
                Copy AI prompt
              </Button>
            )}
            {historyCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<History className="size-3.5" />}
                onClick={onInspect}
              >
                History ({historyCount})
              </Button>
            )}
            {hasCustom && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                leftIcon={<Trash2 className="size-3.5" />}
                onClick={() => void onRemove()}
              >
                Clear
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* SEO Alt Text field */}
      <div className="flex items-center gap-2 border-t border-ink-100/80 pt-2.5">
        <span className="shrink-0 text-[11px] font-medium text-ink-500">SEO Alt:</span>
        <input
          type="text"
          value={altDraft}
          onChange={(e) => setAltDraft(e.target.value)}
          placeholder={meta.defaultAlt}
          className="h-8 min-w-0 flex-1 rounded-lg border border-ink-200 bg-ink-50/40 px-2.5 text-xs text-ink-800 placeholder:text-ink-400 focus:border-brand-400 focus:bg-white focus:outline-none"
        />
        {altDirty && (
          <Button
            size="sm"
            loading={savingAlt}
            leftIcon={<Check className="size-3.5" />}
            onClick={() => void onSaveAlt()}
          >
            Save alt
          </Button>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/webp,image/png,image/jpeg,image/svg+xml"
        className="hidden"
        onChange={(e) => void onPick(e.target.files?.[0])}
      />
    </div>
  );
}

// ---- Copy Slot Card ----------------------------------------------------------------

function SiteTextCard({
  meta,
  override,
}: {
  meta: SiteTextSlotMeta;
  override: string | undefined;
}) {
  const save = useAppConfigStore((s) => s.saveSiteText);
  const reset = useAppConfigStore((s) => s.resetSiteText);

  const effectiveValue = override ?? meta.defaultValue;
  const [draft, setDraft] = useState(effectiveValue);
  const [busy, setBusy] = useState(false);

  // Sync draft when external override changes
  const [prevEffective, setPrevEffective] = useState(effectiveValue);
  if (effectiveValue !== prevEffective) {
    setPrevEffective(effectiveValue);
    setDraft(effectiveValue);
  }

  const isDirty = draft.trim() !== effectiveValue.trim();
  useUnsavedChanges(isDirty);
  const isOverridden = override !== undefined;

  const onSave = async () => {
    const trimmed = draft.trim();
    setBusy(true);
    try {
      if (trimmed === "" || trimmed === meta.defaultValue.trim()) {
        await reset(meta.slot);
        setDraft(meta.defaultValue);
        toast.success(`${meta.label} restored to default.`);
      } else {
        await save(meta.slot, trimmed);
        toast.success(`${meta.label} saved.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save copy.");
    } finally {
      setBusy(false);
    }
  };

  const onReset = async () => {
    setBusy(true);
    try {
      await reset(meta.slot);
      setDraft(meta.defaultValue);
      toast.success(`${meta.label} reset to default.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not reset copy.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col justify-between gap-2.5 rounded-xl bg-white p-3.5 ring-1 ring-inset ring-ink-100">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-ink-900">{meta.label}</span>
            <code className="rounded bg-ink-100 px-1.5 py-0.5 font-mono text-[10px] text-ink-500">
              {meta.slot}
            </code>
          </div>
          <div className="flex items-center gap-1.5">
            {isOverridden ? (
              <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-700">
                Custom override
              </span>
            ) : (
              <span className="text-[10px] text-ink-400">Default</span>
            )}
          </div>
        </div>

        {meta.multiline ? (
          <Textarea
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={meta.defaultValue}
            className="text-xs"
          />
        ) : (
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={meta.defaultValue}
            className="text-xs"
          />
        )}
      </div>

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="truncate text-[11px] text-ink-400" title={meta.defaultValue}>
          Default: “{meta.defaultValue.replace(/\n/g, " ↵ ") || "(live catalog)"}”
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          {isOverridden && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              leftIcon={<RotateCcw className="size-3.5" />}
              onClick={() => void onReset()}
            >
              Reset
            </Button>
          )}
          {isDirty && (
            <Button
              size="sm"
              loading={busy}
              leftIcon={<Check className="size-3.5" />}
              onClick={() => void onSave()}
            >
              Save
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---- Inspector & Version History Modal ---------------------------------------------

function SiteImageInspectorModal({
  meta,
  asset,
  history,
  onClose,
}: {
  meta: SiteImageSlotMeta | null;
  asset: BrandAsset | null;
  history: BrandAsset[];
  onClose: () => void;
}) {
  const upload = useAppConfigStore((s) => s.uploadSiteImage);
  const remove = useAppConfigStore((s) => s.removeSiteImage);
  const restore = useAppConfigStore((s) => s.restoreSiteImage);
  const deleteVersion = useAppConfigStore((s) => s.deleteSiteImageVersion);

  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  if (!meta) return null;

  const onPick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const { base64, mimeType } = await readBase64(file);
      await upload(meta.slot, base64, mimeType, asset?.alt ?? meta.defaultAlt);
      toast.success(`${meta.label} updated.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <Modal open={Boolean(meta)} onClose={onClose} title={meta.label} size="max-w-xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-500">
          <span>
            <strong className="font-medium text-ink-700">Where used:</strong> {meta.whereUsed}
          </span>
          <span className="rounded bg-ink-100 px-2 py-0.5 font-mono text-[11px] text-ink-600">
            {meta.spec} · ratio {meta.ratio}
          </span>
        </div>

        <p className="text-xs leading-relaxed text-ink-500">{meta.hint}</p>

        {/* Full-size preview */}
        <div className="flex max-h-72 min-h-48 w-full items-center justify-center overflow-hidden rounded-xl bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] [background-size:12px_12px] bg-ink-50 p-4 ring-1 ring-inset ring-ink-100">
          {asset?.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={asset.imageUrl}
              alt={asset.alt ?? meta.defaultAlt}
              className="max-h-64 max-w-full object-contain"
            />
          ) : (
            <span className="text-xs text-ink-400">
              No custom image uploaded for <code>{meta.slot}</code> yet.
            </span>
          )}
        </div>

        {meta.prompt && (
          <div className="space-y-1.5 rounded-xl bg-ink-50/70 p-3 ring-1 ring-inset ring-ink-100">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink-700">AI Generation Prompt</span>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Copy className="size-3.5" />}
                onClick={() => {
                  void navigator.clipboard.writeText(`${SITE_IMAGE_STYLE_BIBLE}\n\n${meta.prompt}`);
                  toast.success("Style bible + slot prompt copied.");
                }}
              >
                Copy with Style Bible
              </Button>
            </div>
            <p className="font-mono text-[11px] leading-relaxed text-ink-600">{meta.prompt}</p>
          </div>
        )}

        <input
          ref={inputRef}
          type="file"
          accept="image/webp,image/png,image/jpeg,image/svg+xml"
          className="hidden"
          onChange={(e) => void onPick(e.target.files?.[0])}
        />

        <div className="flex items-center justify-between gap-2">
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={busy}
              leftIcon={<Upload className="size-3.5" />}
              onClick={() => inputRef.current?.click()}
            >
              {asset?.imageUrl ? "Replace file" : "Upload file"}
            </Button>
            {asset?.imageUrl && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                leftIcon={<Trash2 className="size-3.5" />}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await remove(meta.slot);
                    toast.success("Image cleared.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Clear
              </Button>
            )}
          </div>
          {asset?.updatedAt && (
            <span className="text-[11px] text-ink-400">
              Updated {new Date(asset.updatedAt).toLocaleDateString()}
            </span>
          )}
        </div>

        {history.length > 0 && (
          <div className="space-y-2 border-t border-ink-100 pt-3">
            <h5 className="text-xs font-semibold text-ink-700">
              Previous versions ({history.length})
            </h5>
            <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
              {history.map((ver) => (
                <div
                  key={ver.storagePath ?? ver.updatedAt}
                  className="flex items-center justify-between gap-3 rounded-lg bg-ink-50/70 p-2 ring-1 ring-inset ring-ink-100"
                >
                  <div className="flex items-center gap-2.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={ver.imageUrl}
                      alt=""
                      className="size-10 rounded bg-white object-contain p-0.5 ring-1 ring-ink-100"
                    />
                    <span className="text-xs text-ink-600">
                      {new Date(ver.updatedAt).toLocaleString()}
                    </span>
                  </div>
                  {ver.storagePath && (
                    <div className="flex items-center gap-1">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        leftIcon={<RotateCcw className="size-3.5" />}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await restore(meta.slot, ver.storagePath!);
                            toast.success("Previous version restored.");
                          } catch (err) {
                            toast.error(
                              err instanceof Error ? err.message : "Could not restore version.",
                            );
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        Restore
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        leftIcon={<Trash2 className="size-3.5" />}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await deleteVersion(meta.slot, ver.storagePath!);
                            toast.success("Version deleted.");
                          } catch (err) {
                            toast.error(
                              err instanceof Error ? err.message : "Could not delete version.",
                            );
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
