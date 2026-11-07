"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { Check, ImageIcon, Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "../lib/cn";
import { useAppConfigStore } from "@/state/appConfigStore";
import { SITE_IMAGE_SLOT_META, type SiteImageSlot } from "@/core/config/siteImages";
import { useEditMode } from "./editMode";
import { GraphicPlaceholder } from "./GraphicPlaceholder";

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

/**
 * A remote image rendered at a fixed aspect ratio (next/image).
 * `object-contain` (not `cover`) is used for transparent-background
 * illustrations so the full artwork is always visible without cropping.
 */
function ImageFrame({
  url,
  alt,
  ratio,
  className,
  sizes,
  fit,
  priority,
  transparent,
  onError,
}: {
  url: string;
  alt: string;
  ratio: string;
  className?: string;
  sizes: string;
  fit: "contain" | "cover";
  priority?: boolean;
  transparent?: boolean;
  /** Fired when the file can't be loaded (deleted upload, 404) so the slot can fall back. */
  onError?: () => void;
}) {
  return (
    <div
      style={{ aspectRatio: ratio }}
      className={cn(
        "relative w-full overflow-hidden",
        !transparent && "rounded-2xl",
        className,
      )}
    >
      <Image
        src={url}
        alt={alt}
        fill
        priority={priority}
        sizes={sizes}
        onError={onError}
        className={fit === "cover" ? "object-cover" : "object-contain"}
      />
    </div>
  );
}

/**
 * A landing-page illustration slot. For visitors it renders the admin-uploaded
 * image (or a {@link GraphicPlaceholder} when none is set). For a signed-in admin
 * in edit mode it becomes a drag-&-drop drop zone: drop (or click) an image to
 * preview it, then Accept to upload it to public storage or Cancel to discard.
 * The previous image is retained in version history (managed by the backend).
 */
export function EditableImage({
  slotId,
  label,
  ratio,
  hint,
  className,
  serverUrl,
  alt,
  sizes,
  fit,
  priority,
  transparent,
}: {
  slotId: SiteImageSlot;
  label?: string;
  ratio?: string;
  hint?: string;
  className?: string;
  /** URL resolved during SSR from `appConfig/siteImages` (may be undefined). */
  serverUrl?: string;
  alt?: string;
  sizes?: string;
  /**
   * `"contain"` letterboxes so the whole image is always visible —
   * right for transparent-background illustrations. `"cover"` crops to fill
   * the frame edge-to-edge — right for photos (e.g. a founder portrait).
   */
  fit?: "contain" | "cover";
  /** Preload above-the-fold hero images for optimal LCP. */
  priority?: boolean;
  /** Omit default rounded-2xl clipping for transparent mascot cutouts. */
  transparent?: boolean;
}) {
  const meta = SITE_IMAGE_SLOT_META[slotId];
  const resolvedLabel = label ?? meta?.label ?? slotId;
  const resolvedRatio = ratio ?? meta?.ratio ?? "16/9";
  const resolvedHint = hint ?? meta?.spec;
  const resolvedSizes = sizes ?? meta?.sizes ?? "(max-width: 1024px) 100vw, 600px";
  const resolvedFit = fit ?? meta?.fit ?? "contain";
  const resolvedTransparent = transparent ?? meta?.transparent ?? false;

  const editing = useEditMode((s) => s.enabled);
  const storeAsset = useAppConfigStore((s) => s.siteImages.images[slotId]);
  const upload = useAppConfigStore((s) => s.uploadSiteImage);

  const url = storeAsset?.imageUrl ?? serverUrl ?? null;
  const altText = storeAsset?.alt || alt || meta?.defaultAlt || resolvedLabel;

  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ previewUrl: string; file: File } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  // Public (non-editing) render — identical to the original placeholder flow.
  // A URL that 404s (e.g. an upload removed from storage) degrades to the
  // placeholder instead of a broken-image icon and a collapsed layout.
  if (!editing) {
    return url && url !== failedUrl ? (
      <ImageFrame
        url={url}
        alt={altText}
        ratio={resolvedRatio}
        className={className}
        sizes={resolvedSizes}
        fit={resolvedFit}
        priority={priority}
        transparent={resolvedTransparent}
        onError={() => setFailedUrl(url)}
      />
    ) : (
      <GraphicPlaceholder
        label={resolvedLabel}
        ratio={resolvedRatio}
        hint={resolvedHint}
        className={className}
      />
    );
  }

  const takeFile = (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file.");
      return;
    }
    if (pending) URL.revokeObjectURL(pending.previewUrl);
    setPending({ previewUrl: URL.createObjectURL(file), file });
  };

  const cancel = () => {
    if (pending) URL.revokeObjectURL(pending.previewUrl);
    setPending(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const accept = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const { base64, mimeType } = await readBase64(pending.file);
      await upload(slotId, base64, mimeType, storeAsset?.alt ?? alt ?? meta?.defaultAlt);
      toast.success(`${resolvedLabel} updated.`);
      URL.revokeObjectURL(pending.previewUrl);
      setPending(null);
      if (inputRef.current) inputRef.current.value = "";
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{ aspectRatio: resolvedRatio }}
      className={cn(
        "group relative w-full overflow-hidden rounded-2xl ring-2 ring-dashed transition",
        dragOver ? "ring-brand-500 bg-brand-50/50" : "ring-brand-300/70",
        className,
      )}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        takeFile(e.dataTransfer.files?.[0]);
      }}
    >
      {pending ? (
        // Local preview of the dropped file (blob URL — not yet uploaded).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={pending.previewUrl}
          alt=""
          className={cn(
            "absolute inset-0 size-full",
            resolvedFit === "cover" ? "object-cover" : "object-contain",
          )}
        />
      ) : url ? (
        <Image
          src={url}
          alt={altText}
          fill
          priority={priority}
          sizes={resolvedSizes}
          className={resolvedFit === "cover" ? "object-cover" : "object-contain"}
        />
      ) : (
        <div className="flex size-full flex-col items-center justify-center gap-2 bg-brand-50/60 bg-grid p-6 text-center">
          <span className="flex size-10 items-center justify-center rounded-xl bg-white/80 text-brand-500 shadow-soft">
            <ImageIcon className="size-5" />
          </span>
          <span className="text-sm font-semibold text-brand-700">{resolvedLabel}</span>
          {resolvedHint && <span className="text-xs text-brand-400">{resolvedHint}</span>}
        </div>
      )}

      {/* Idle affordance: click anywhere (or drop) to choose a replacement. */}
      {!pending && (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-ink-900/0 p-2 opacity-0 outline-none transition group-hover:bg-ink-900/50 group-hover:opacity-100 focus-visible:bg-ink-900/50 focus-visible:opacity-100"
          aria-label={`Replace ${resolvedLabel}`}
        >
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-white/95 text-ink-800 shadow-soft">
            <Upload className="size-4.5" />
          </span>
          <span className="rounded-full bg-white/95 px-2.5 py-0.5 text-xs font-semibold text-ink-800 shadow-soft">
            Replace
          </span>
        </button>
      )}

      {/* Confirmation overlay while a dropped image is pending upload. */}
      {pending && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-ink-900/60 p-2 backdrop-blur-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void accept();
              }}
              disabled={busy}
              title="Save and upload"
              className="inline-flex size-9 items-center justify-center rounded-full bg-emerald-600 text-white shadow-lifted transition hover:bg-emerald-700 disabled:opacity-60"
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4.5 stroke-[2.5]" />}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                cancel();
              }}
              disabled={busy}
              title="Cancel"
              className="inline-flex size-9 items-center justify-center rounded-full bg-white text-ink-700 shadow-lifted transition hover:bg-ink-100 disabled:opacity-60"
            >
              <X className="size-4.5 stroke-[2.5]" />
            </button>
          </div>
          <span className="rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white drop-shadow">
            {busy ? "Uploading…" : "Save photo?"}
          </span>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
        className="hidden"
        onChange={(e) => takeFile(e.target.files?.[0])}
      />
    </div>
  );
}
