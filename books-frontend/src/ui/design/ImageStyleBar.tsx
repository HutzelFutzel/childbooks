/**
 * Slim Canva-style floating toolbar for selected images / page illustrations.
 * Everyday controls stay on the row; Refine / Characters / Scene / Versions /
 * Effects open the docked ImageEditPanel.
 */
import { useMemo, useRef, useState } from "react";
import {
  Crop,
  Frame,
  History,
  Lock,
  MoreHorizontal,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  Users,
  Wand2,
} from "lucide-react";
import type { Anchor, ImageElement } from "../../core/types";
import { cn } from "../lib/cn";
import { useBlobUrl } from "../hooks/useBlobUrl";
import { anchorThumbBlobId } from "../../state/ai";
import { useAppConfigStore } from "../../state/appConfigStore";
import { useStudio } from "../studio/StudioContext";
import { useStudioPanelStore } from "../studio/studioPanelStore";
import { subjectForPage, usePageIllustration } from "../studio/usePageIllustration";
import type { ImageEditSection } from "./ImageEditPanel";
import { FloatingBarPortal } from "./FloatingBarPortal";
import type { FloatingBarPlacement } from "./floatingBarPlacement";
import { PortalToolbarFlyout } from "./toolbarFlyout";
import { imageMaskStyle } from "./imageMasks";

export type ImageToolbarChrome = {
  image: ImageElement;
  pageId: string;
  onPatch: (patch: Partial<ImageElement>, opts?: { coalesce?: string }) => void;
  onCrop: () => void;
  /** False when the illustration frame has no pixels yet (empty page). */
  canCrop?: boolean;
  onDuplicate: () => void;
  onDelete: () => void;
  onToggleLock: () => void;
  /** Ephemeral page preview; null restores the saved shape. */
  onPreviewShape: (shape: { imageMaskId?: string; corner?: number } | null) => void;
};

/** Effective letterbox mode for Fit — matches KonvaImageElement defaults. */
export function effectiveFitBackdrop(image: ImageElement): "blur" | "none" {
  return image.fitBackdrop ?? (image.kind === "illustration" ? "blur" : "none");
}

export function ImageStyleBar({
  placement,
  chrome,
}: {
  placement: FloatingBarPlacement;
  chrome: ImageToolbarChrome;
}) {
  const { project } = useStudio();
  const isIllustration = chrome.image.kind === "illustration";
  const coverMode =
    isIllustration && subjectForPage(chrome.pageId, project)?.kind === "cover";
  const isFill = chrome.image.fit !== "contain";
  const softFill = effectiveFitBackdrop(chrome.image) === "blur";
  const canCrop = chrome.canCrop !== false;

  return (
    <FloatingBarPortal
      placement={placement}
      data-image-style-bar
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest("input, button, select, textarea, a")) return;
        e.preventDefault();
      }}
    >
      <div className="flex max-w-[calc(100vw-16px)] items-center gap-0.5 overflow-x-auto rounded-xl border border-ink-200 bg-white/95 p-1 shadow-lifted backdrop-blur">
        {canCrop && (
          <Toggle
            label={isFill ? "Position picture in frame" : "Crop / resize frame"}
            active={false}
            onClick={chrome.onCrop}
          >
            <Crop className="size-4" />
            <span className="hidden px-0.5 text-xs font-medium sm:inline">
              {isFill ? "Position" : "Crop"}
            </span>
          </Toggle>
        )}

        {canCrop && !coverMode && (
          <div className="mx-0.5 inline-flex rounded-lg border border-ink-200">
            <FitBtn
              label="Fill"
              title="Fill the frame — drag to choose which part shows"
              active={isFill}
              onClick={() => {
                chrome.onPatch({ fit: "cover" });
                // Aspect mismatch crops edges — open position mode so the user
                // can immediately drag the picture into place.
                chrome.onCrop();
              }}
            />
            <FitBtn
              label="Fit"
              title="Show the whole picture — may leave bars"
              active={!isFill}
              onClick={() => chrome.onPatch({ fit: "contain" })}
            />
          </div>
        )}

        <ShapePicker chrome={chrome} />

        {!coverMode && !isFill && (
          <Toggle
            label={softFill ? "Soft fill on leftover space" : "Transparent leftover space"}
            active={softFill}
            onClick={() =>
              chrome.onPatch({ fitBackdrop: softFill ? "none" : "blur" })
            }
          >
            <Square className={cn("size-4", softFill && "fill-current opacity-40")} />
            <span className="hidden px-0.5 text-xs font-medium sm:inline">
              {softFill ? "Soft fill" : "Clear"}
            </span>
          </Toggle>
        )}

        {isIllustration && (
          <>
            <span className="mx-0.5 h-5 w-px shrink-0 bg-ink-200" />
            <IllustrationActions chrome={chrome} />
          </>
        )}

        <span className="mx-0.5 h-5 w-px shrink-0 bg-ink-200" />
        <MoreMenu chrome={chrome} />
        {!coverMode && (
          <Toggle
            label={
              isIllustration
                ? "Clear art from page (versions kept)"
                : "Delete"
            }
            active={false}
            onClick={chrome.onDelete}
          >
            <Trash2 className="size-4" />
          </Toggle>
        )}
      </div>
    </FloatingBarPortal>
  );
}

function ShapePicker({ chrome }: { chrome: ImageToolbarChrome }) {
  const maskAssets = useAppConfigStore((state) => state.imageMasks.assets);
  const masks = useMemo(() => maskAssets.filter((mask) => !mask.archived), [maskAssets]);
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  if (masks.length === 0) return null;
  const active = Boolean(chrome.image.imageMaskId || (chrome.image.corner ?? 0) > 0);

  const choose = (patch: Partial<ImageElement>) => {
    chrome.onPreviewShape(null);
    const framed = Boolean(patch.imageMaskId || (patch.corner ?? 0) > 0);
    chrome.onPatch({
      ...patch,
      frameSource: framed ? "user" : "none",
    });
    setOpen(false);
  };
  const close = () => {
    chrome.onPreviewShape(null);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <Toggle label="Frame" active={active || open} onClick={() => setOpen((value) => !value)}>
        <Frame className="size-4" />
        <span className="hidden px-0.5 text-xs font-medium sm:inline">Frame</span>
      </Toggle>
      <PortalToolbarFlyout
        open={open}
        onClose={close}
        triggerRef={rootRef}
        className="w-72 p-2"
      >
        <div className="px-1 pb-2">
          <p className="text-[11px] font-medium text-ink-600">Photo frame</p>
          <p className="text-[10px] text-ink-400">Hover to preview on the page · click to apply</p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <ShapeOption
            label="Original"
            active={!chrome.image.imageMaskId && !(chrome.image.corner && chrome.image.corner > 0)}
            onPreview={() => chrome.onPreviewShape({ imageMaskId: undefined, corner: undefined })}
            onPreviewEnd={() => chrome.onPreviewShape(null)}
            onClick={() => choose({ imageMaskId: undefined, corner: undefined })}
          />
          <ShapeOption
            label="Rounded"
            rounded
            active={!chrome.image.imageMaskId && (chrome.image.corner ?? 0) > 0}
            onPreview={() => chrome.onPreviewShape({ imageMaskId: undefined, corner: 0.1 })}
            onPreviewEnd={() => chrome.onPreviewShape(null)}
            onClick={() => choose({ imageMaskId: undefined, corner: 0.1 })}
          />
          {masks.map((mask) => (
            <ShapeOption
              key={mask.id}
              label={mask.name}
              maskUrl={mask.imageUrl}
              active={chrome.image.imageMaskId === mask.id}
              onPreview={() => chrome.onPreviewShape({ imageMaskId: mask.id, corner: undefined })}
              onPreviewEnd={() => chrome.onPreviewShape(null)}
              onClick={() => choose({ imageMaskId: mask.id, corner: undefined })}
            />
          ))}
        </div>
      </PortalToolbarFlyout>
    </div>
  );
}

function ShapeOption({
  label,
  maskUrl,
  rounded,
  active,
  onPreview,
  onPreviewEnd,
  onClick,
}: {
  label: string;
  maskUrl?: string;
  rounded?: boolean;
  active: boolean;
  onPreview: () => void;
  onPreviewEnd: () => void;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-pressed={active}
      onPointerEnter={onPreview}
      onPointerLeave={onPreviewEnd}
      onFocus={onPreview}
      onBlur={onPreviewEnd}
      onClick={onClick}
      className={cn(
        "min-w-0 rounded-lg border p-1.5 text-left transition",
        active
          ? "border-brand-400 bg-brand-50 ring-1 ring-brand-200"
          : "border-ink-200 hover:border-ink-300 hover:bg-ink-50",
      )}
    >
      <div className="flex h-12 items-center justify-center overflow-hidden rounded-md bg-black p-1">
        <div
          className="size-full bg-white"
          style={{
            borderRadius: rounded ? 10 : undefined,
            ...imageMaskStyle(maskUrl),
          }}
        />
      </div>
      <span className="mt-1 block truncate px-0.5 text-[10px] font-medium text-ink-600">
        {label}
      </span>
    </button>
  );
}

function IllustrationActions({ chrome }: { chrome: ImageToolbarChrome }) {
  const openImageEdit = useStudioPanelStore((s) => s.openImageEdit);
  const toggleImageEdit = useStudioPanelStore((s) => s.toggleImageEdit);
  const imageEditSection = useStudioPanelStore((s) => s.imageEditSection);
  const illo = usePageIllustration(chrome.pageId);
  const empty = !illo.cursor;

  if (illo.coverMode) {
    return (
      <Toggle
        label={empty ? "Create cover" : "Edit cover"}
        active={imageEditSection === "refine"}
        onClick={() => (empty ? openImageEdit("refine") : toggleImageEdit("refine"))}
        tone={empty ? "accent" : undefined}
      >
        <Sparkles className="size-4" />
        <span className="px-0.5 text-xs font-medium">
          {empty ? "Create cover" : "Edit cover"}
        </span>
      </Toggle>
    );
  }

  return (
    <>
      {empty ? (
        // Open the docked toolbox first — never auto-start a generation from here.
        <Toggle
          label="Generate illustration"
          active={imageEditSection === "refine"}
          onClick={() => openImageEdit("refine")}
          tone="accent"
        >
          <Sparkles className="size-4" />
          <span className="hidden px-0.5 text-xs font-medium sm:inline">
            Generate illustration
          </span>
        </Toggle>
      ) : (
        <Toggle
          label="Edit illustration"
          active={imageEditSection === "refine"}
          onClick={() => toggleImageEdit("refine")}
        >
          <Sparkles className="size-4" />
          <span className="hidden px-0.5 text-xs font-medium sm:inline">Edit</span>
        </Toggle>
      )}
      {/* Cast stays available so you can pick who’s featured before generating. */}
      <CastToggle
        active={imageEditSection === "characters"}
        dirty={illo.isStale}
        anchors={illo.anchors}
        activeIds={illo.activeIds}
        onClick={() => toggleImageEdit("characters")}
      />
      {!empty && illo.isStale && (
        <Toggle
          label={
            illo.staleRefAnchors.length > 0
              ? "Update looks, then scene"
              : "Update scene"
          }
          active={false}
          disabled={illo.generating}
          onClick={() => void illo.updateScene()}
          tone="accent"
        >
          <RefreshCw className={cn("size-4", illo.generating && "animate-spin")} />
        </Toggle>
      )}
      {!empty && !illo.isStale && illo.layoutStale && (
        <Toggle
          label="Redraw for layout"
          active={false}
          disabled={illo.generating}
          onClick={() => void illo.redrawLayout()}
          tone="accent"
        >
          <RefreshCw className={cn("size-4", illo.generating && "animate-spin")} />
        </Toggle>
      )}
    </>
  );
}

function MoreMenu({ chrome }: { chrome: ImageToolbarChrome }) {
  const { project } = useStudio();
  const imageEditSection = useStudioPanelStore((s) => s.imageEditSection);
  const toggleImageEdit = useStudioPanelStore((s) => s.toggleImageEdit);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const isIllustration = chrome.image.kind === "illustration";
  const coverMode =
    isIllustration && subjectForPage(chrome.pageId, project)?.kind === "cover";

  const openPanel = (section: ImageEditSection) => {
    toggleImageEdit(section);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <Toggle
        label="More"
        active={
          open ||
          (imageEditSection !== null &&
            !(coverMode && imageEditSection === "refine"))
        }
        onClick={() => setOpen((o) => !o)}
      >
        <MoreHorizontal className="size-4" />
      </Toggle>
      <PortalToolbarFlyout
        open={open}
        onClose={() => setOpen(false)}
        triggerRef={rootRef}
        align="end"
        className="w-44 overflow-hidden py-1"
      >
        {isIllustration && (
          <>
            {coverMode && (
              <MenuRow
                icon={<Users className="size-4" />}
                label="Characters & places"
                active={imageEditSection === "characters"}
                onClick={() => openPanel("characters")}
              />
            )}
            <MenuRow
              icon={<Wand2 className="size-4" />}
              label={coverMode ? "Cover scene" : "Scene"}
              active={imageEditSection === "scene"}
              onClick={() => openPanel("scene")}
            />
            <MenuRow
              icon={<History className="size-4" />}
              label="Versions"
              active={imageEditSection === "versions"}
              onClick={() => openPanel("versions")}
            />
          </>
        )}
        <MenuRow
          icon={<Sparkles className="size-4" />}
          label="Effects"
          active={imageEditSection === "effects"}
          onClick={() => openPanel("effects")}
        />
        {chrome.canCrop !== false && (
          <MenuRow
            icon={<Crop className="size-4" />}
            label="Crop & position"
            active={imageEditSection === "frame"}
            onClick={() => openPanel("frame")}
          />
        )}
        <div className="my-1 border-t border-ink-100" />
        <MenuRow
          icon={<Lock className="size-4" />}
          label={chrome.image.locked ? "Unlock" : "Lock"}
          onClick={() => {
            chrome.onToggleLock();
            setOpen(false);
          }}
        />
        {!isIllustration && (
          <MenuRow
            label="Duplicate"
            onClick={() => {
              chrome.onDuplicate();
              setOpen(false);
            }}
          />
        )}
        {coverMode && (
          <>
            <div className="my-1 border-t border-ink-100" />
            <MenuRow
              icon={<Trash2 className="size-4" />}
              label="Clear cover art"
              danger
              onClick={() => {
                chrome.onDelete();
                setOpen(false);
              }}
            />
          </>
        )}
      </PortalToolbarFlyout>
    </div>
  );
}

function FitBtn({
  label,
  title,
  active,
  onClick,
}: {
  label: string;
  title?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title ?? label}
      onClick={onClick}
      className={cn(
        "px-2 py-1 text-[11px] font-medium transition first:rounded-l-md last:rounded-r-md",
        active ? "bg-brand-50 text-brand-700" : "text-ink-500 hover:bg-ink-50",
      )}
    >
      {label}
    </button>
  );
}

function CastToggle({
  active,
  dirty,
  anchors,
  activeIds,
  onClick,
}: {
  active: boolean;
  dirty: boolean;
  anchors: Anchor[];
  activeIds: string[];
  onClick: () => void;
}) {
  const activeAnchors = activeIds
    .map((id) => anchors.find((a) => a.id === id))
    .filter((a): a is Anchor => !!a);
  const shown = activeAnchors.slice(0, 3);
  const count = activeAnchors.length;
  const label =
    count === 0
      ? "In this picture — add characters & places"
      : `In this picture · ${count}`;

  return (
    <button
      type="button"
      title={label}
      onClick={onClick}
      className={cn(
        "relative inline-flex items-center gap-1 rounded-lg px-1.5 py-1 transition",
        active ? "bg-brand-50 text-brand-700" : "text-ink-600 hover:bg-ink-100",
        dirty && !active && "ring-1 ring-inset ring-accent-300",
      )}
    >
      {shown.length === 0 ? (
        <Users className="size-4" />
      ) : (
        <span className="flex items-center pl-0.5">
          {shown.map((a, i) => (
            <MiniAvatar key={a.id} anchor={a} overlap={i > 0} />
          ))}
        </span>
      )}
      <span
        className={cn(
          "min-w-[1.1rem] rounded-full px-1 text-center text-[10px] font-bold tabular-nums leading-4",
          dirty
            ? "bg-accent-100 text-accent-800"
            : count > 0
              ? "bg-brand-100 text-brand-700"
              : "bg-ink-100 text-ink-500",
        )}
      >
        {count}
      </span>
      {dirty && (
        <span className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-accent-400 ring-1 ring-white" />
      )}
    </button>
  );
}

function MiniAvatar({ anchor, overlap }: { anchor: Anchor; overlap?: boolean }) {
  const url = useBlobUrl(anchorThumbBlobId(anchor), "thumb");
  return (
    <span
      className={cn(
        "inline-flex size-5 items-center justify-center overflow-hidden rounded-full bg-ink-200 ring-2 ring-white",
        overlap && "-ml-1.5",
      )}
      title={anchor.name}
    >
      {url ? (
        <img src={url} alt="" className="size-full object-cover" />
      ) : (
        <span className="text-[9px] font-bold text-ink-500">
          {anchor.name.slice(0, 1).toUpperCase()}
        </span>
      )}
    </span>
  );
}

function Toggle({
  children,
  label,
  active,
  onClick,
  disabled,
  tone,
}: {
  children: React.ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
  disabled?: boolean;
  tone?: "accent";
}) {
  return (
    <button
      type="button"
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-0.5 rounded-lg p-1.5 transition disabled:opacity-40",
        tone === "accent" && "text-accent-700 hover:bg-accent-50",
        !tone && active && "bg-brand-50 text-brand-700",
        !tone && !active && "text-ink-600 hover:bg-ink-100",
      )}
    >
      {children}
    </button>
  );
}

function MenuRow({
  icon,
  label,
  active,
  danger,
  onClick,
}: {
  icon?: React.ReactNode;
  label: string;
  active?: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm transition hover:bg-ink-50",
        danger
          ? "text-danger-600 hover:bg-danger-50"
          : active
            ? "text-brand-700"
            : "text-ink-600",
      )}
    >
      {icon}
      {label}
    </button>
  );
}
