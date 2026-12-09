"use client";

/**
 * Marketing → QR codes: a named, reusable library of QR codes rendered by our
 * own generator (the `qrcode` npm package, run server-side — no third-party QR
 * API, so a code baked into a printed book can't break from under it). Every
 * option the package exposes is here; a center logo (own upload, or a copy of
 * an existing brand image) is optional and composited on top by `sharp`.
 *
 * Anything else that needs a QR code (a back-cover branding block, a marketing
 * page, an order insert) points at one of these by id rather than duplicating
 * the generator.
 *
 * Layout:
 *   - A gallery of cards (preview · name · destination · tracked/scans · draft
 *     state) with quick PNG/SVG downloads, and one primary "New QR code".
 *   - Opening a card (or "New") slides in a focused editor: the live preview is
 *     pinned on one side, the settings read top to bottom in the order people
 *     decide them — Destination & tracking → Look (shape presets, then colours,
 *     scanning details folded) → Center logo (folded) → Download → Versions.
 *   - Closing the editor with unsaved edits keeps them as a session draft (see
 *     below); the card says so and still counts as unsaved for the admin shell.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Plus,
  QrCode as QrCodeIcon,
  RotateCcw,
  Trash2,
  Upload,
} from "lucide-react";
import { useAppConfigStore, type QrCodeInput } from "../../../../state/appConfigStore";
import type { BrandAssetSlot } from "../../../../core/config/branding";
import {
  QR_CORNER_STYLES,
  QR_DOT_STYLES,
  QR_ERROR_CORRECTION_LEVELS,
  QR_LOGO_QUIET_COLOR_DEFAULT,
  QR_LOGO_QUIET_DEFAULT,
  QR_LOGO_QUIET_MAX,
  QR_LOGO_QUIET_MIN,
  QR_LOGO_SIZE_MAX,
  QR_LOGO_SIZE_MIN,
  qrTrackedUrl,
  type QrCode,
  type QrCornerStyle,
  type QrDotStyle,
  type QrErrorCorrectionLevel,
  type QrFormat,
  type QrRender,
  type QrScanStats,
} from "../../../../core/config/qrCodes";
import { arrivalToken } from "../../../../core/profile/acquisition";
import { useAdminTab } from "../../adminTabStore";
import { Button } from "../../../components/Button";
import { buttonClass } from "../../../components/buttonStyles";
import { DetailSheet } from "../../DetailSheet";
import { InfoHint } from "../../../components/InfoHint";
import { Field, Input } from "../../../components/Input";
import { Select } from "../../../components/Select";
import { Toggle } from "../../../components/Toggle";
import { cn } from "../../../lib/cn";
import { Grid, NumberField, fileToBase64 } from "../products/parts";
import { useUnsavedChanges } from "../../unsavedChanges";
import { adminConfirm } from "../../ConfirmDialog";
import { EmptyPanel, FormSection, FormStack, MoreOptions, Notice, StatusBadge } from "./editorKit";

/** Every brand-image slot a logo can be copied from, in the same order the
 *  Branding tab lists them. */
const BRAND_ASSET_SLOT_LABELS: { slot: BrandAssetSlot; label: string }[] = [
  { slot: "logo", label: "Logo" },
  { slot: "logoDark", label: "Logo (dark)" },
  { slot: "icon", label: "App icon / mark" },
  { slot: "favicon", label: "Favicon" },
  { slot: "ogImage", label: "Social share image" },
  { slot: "defaultCoverFront", label: "Default front cover (square)" },
  { slot: "defaultCoverBack", label: "Default back cover (square)" },
  { slot: "defaultCoverFrontWide", label: "Default front cover (landscape)" },
  { slot: "defaultCoverBackWide", label: "Default back cover (landscape)" },
  { slot: "defaultCoverFrontPortrait", label: "Default front cover (portrait)" },
  { slot: "defaultCoverBackPortrait", label: "Default back cover (portrait)" },
];

const QR_DOT_STYLE_LABELS: Record<QrDotStyle, string> = {
  square: "Square",
  dots: "Dots",
  rounded: "Rounded",
  classy: "Classy",
  "classy-rounded": "Classy rounded",
  "extra-rounded": "Extra rounded",
};

/**
 * In-progress edits live in `sessionStorage` so switching admin tabs (which
 * unmounts this whole panel — see `AdminApp.tsx`) and coming back doesn't
 * throw away whatever the admin was in the middle of typing. Scoped to the
 * tab (session, not local storage) and to one draft per code id, plus one
 * for a not-yet-created code — cleared once a save/delete/cancel resolves.
 *
 * Also time-boxed: `sessionStorage` survives a plain page reload, not just a
 * tab switch, so without an expiry a genuinely abandoned edit (the admin
 * tried something, didn't like it, and just navigated away without an
 * explicit "discard") would silently resurrect — possibly hours later — and
 * look like the *saved* code, right up until the next save quietly pushes
 * that stale state (missing logo, old colors, …) back to the server. A short
 * expiry keeps the "resume where I left off" behavior for an actual
 * back-and-forth editing session while treating anything older as abandoned.
 */
const QR_DRAFT_STORAGE_PREFIX = "childbooks:admin:qrcodes:draft:";
const QR_NEW_DRAFT_STORAGE_KEY = `${QR_DRAFT_STORAGE_PREFIX}new`;
const QR_CREATING_STORAGE_KEY = "childbooks:admin:qrcodes:creating";
const QR_DRAFT_MAX_AGE_MS = 2 * 60 * 60 * 1000; // 2 hours

interface StoredQrDraft {
  draft: QrDraft;
  savedAt: number;
}

/** Bust browser / Storage-emulator caching of `?alt=media` URLs. Each save
 *  writes a new object path, but restores re-point at an older path the
 *  browser may still have cached; `updatedAt` changes on every swap. */
function cacheBustedUrl(url: string, updatedAt?: number): string {
  if (!updatedAt) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}v=${updatedAt}`;
}

function loadDraftFromStorage(key: string, fallback: QrDraft): QrDraft {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return fallback;
    const stored = JSON.parse(raw) as Partial<StoredQrDraft>;
    if (typeof stored.savedAt !== "number" || Date.now() - stored.savedAt > QR_DRAFT_MAX_AGE_MS) {
      window.sessionStorage.removeItem(key);
      return fallback;
    }
    // Spread over a fresh default rather than trusting the stored blob
    // outright — a draft saved before a schema change (a new field added)
    // should still load with a sane value for whatever it's missing.
    return { ...fallback, ...stored.draft };
  } catch {
    return fallback;
  }
}

function saveDraftToStorage(key: string, draft: QrDraft): void {
  if (typeof window === "undefined") return;
  try {
    const stored: StoredQrDraft = { draft, savedAt: Date.now() };
    window.sessionStorage.setItem(key, JSON.stringify(stored));
  } catch {
    // Storage full or unavailable (private browsing) — the draft just won't
    // survive a tab switch; nothing else depends on this succeeding.
  }
}

function clearDraftFromStorage(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // ignore
  }
}

const QR_CORNER_STYLE_LABELS: Record<QrCornerStyle, string> = {
  square: "Square",
  dot: "Dot",
  dots: "Dots",
  rounded: "Rounded",
  "extra-rounded": "Extra rounded",
  classy: "Classy",
  "classy-rounded": "Classy rounded",
};


/** One-click starting points for the shape. Each only sets the three shape
 *  fields below it, which stay individually editable. */
const QR_STYLE_PRESETS: {
  id: string;
  label: string;
  dotsStyle: QrDotStyle;
  cornerSquareStyle: QrCornerStyle | null;
  cornerDotStyle: QrCornerStyle | null;
}[] = [
  { id: "classic", label: "Classic", dotsStyle: "square", cornerSquareStyle: null, cornerDotStyle: null },
  { id: "rounded", label: "Rounded", dotsStyle: "rounded", cornerSquareStyle: "extra-rounded", cornerDotStyle: "dot" },
  { id: "dots", label: "Dots", dotsStyle: "dots", cornerSquareStyle: "dot", cornerDotStyle: "dot" },
  {
    id: "classy",
    label: "Classy",
    dotsStyle: "classy-rounded",
    cornerSquareStyle: "extra-rounded",
    cornerDotStyle: "classy-rounded",
  },
];

export function QrCodesTab() {
  const codes = useAppConfigStore((s) => s.qrCodes.codes);
  const loadScans = useAppConfigStore((s) => s.loadQrScanStats);
  const openAnalysis = useAdminTab((s) => s.openAnalysis);
  const [creating, setCreating] = useState(
    () => typeof window !== "undefined" && window.sessionStorage.getItem(QR_CREATING_STORAGE_KEY) === "1",
  );
  const [openId, setOpenId] = useState<string | null>(null);
  // Bumped whenever a session draft may have changed, so cards re-read it.
  const [draftsVersion, setDraftsVersion] = useState(0);
  const [scans, setScans] = useState<Record<string, QrScanStats>>({});
  // The open editor's own close logic (it knows whether there are unsaved edits).
  const closeEditorRef = useRef<(() => void) | null>(null);

  const startCreating = () => {
    setOpenId(null);
    setCreating(true);
    if (typeof window !== "undefined") window.sessionStorage.setItem(QR_CREATING_STORAGE_KEY, "1");
  };
  const stopCreating = () => {
    setCreating(false);
    clearDraftFromStorage(QR_NEW_DRAFT_STORAGE_KEY);
    if (typeof window !== "undefined") window.sessionStorage.removeItem(QR_CREATING_STORAGE_KEY);
  };
  const closeEditor = () => {
    setOpenId(null);
    setDraftsVersion((v) => v + 1);
  };

  const openCode = openId ? (codes.find((c) => c.id === openId) ?? null) : null;
  // The code was deleted (here or in another tab): nothing left to edit.
  useEffect(() => {
    if (openId && !openCode) setOpenId(null);
  }, [openId, openCode]);

  const anyTracked = codes.some((c) => c.tracked);
  useEffect(() => {
    if (!anyTracked) return;
    let live = true;
    void loadScans()
      .then((all) => {
        if (live) setScans(all);
      })
      // A missing count is not worth an error toast on a settings screen.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [anyTracked, loadScans]);

  const editorOpen = creating || Boolean(openCode);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-1.5 text-sm text-ink-600">
          <p>Printable codes from our own generator, so nothing in print can break.</p>
          <InfoHint title="About QR codes">
            Every code here is rendered by our own generator, not a free web QR API — nothing baked into a printed
            book can break because some third-party service rate-limits, re-brands, or disappears. Error correction,
            size, colors, quiet zone, version, mask pattern and cell/eye shape are all exposed, plus an optional center
            logo. Turn on Track scans on any saved code to count its scans, re-point it after it&apos;s printed, and
            hand whoever scans it an arrival token a coupon can apply itself to. Want a fixed logo + URL + QR block on
            every book&apos;s back cover? That belongs in Marketing → Branding — this library is the general-purpose
            generator any feature (including that one) points at by id.
          </InfoHint>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => openAnalysis("qrCodes")}
            className="rounded-md text-sm text-ink-500 hover:text-ink-800 hover:underline focus-visible:outline-2 focus-visible:outline-brand-400"
          >
            Analysis → QR codes
          </button>
          <Button size="sm" leftIcon={<Plus className="size-4" />} onClick={startCreating}>
            New QR code
          </Button>
        </div>
      </div>

      {codes.length === 0 ? (
        <EmptyPanel
          icon={QrCodeIcon}
          title="No QR codes yet"
          description="Create one to get a permanent, printable code. Turn on tracking to count scans and change where it points after it's printed."
          action={
            <Button leftIcon={<Plus className="size-4" />} onClick={startCreating}>
              New QR code
            </Button>
          }
        />
      ) : (
        <ul aria-label="QR codes" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {codes.map((code) => (
            <QrCard
              key={code.id}
              code={code}
              scans={scans[code.id] ?? null}
              editing={openId === code.id}
              draftsVersion={draftsVersion}
              onDraftsChanged={() => setDraftsVersion((v) => v + 1)}
              onOpen={() => {
                if (creating) return;
                setOpenId(code.id);
              }}
            />
          ))}
        </ul>
      )}

      <DetailSheet
        open={editorOpen}
        onClose={() => closeEditorRef.current?.()}
        size="3xl"
        padded={false}
        eyebrow={creating ? "QR codes" : "Edit QR code"}
        title={creating ? "New QR code" : (openCode?.name || "Untitled QR code")}
        subtitle={!creating && openCode?.data ? <span className="break-all">{openCode.data}</span> : undefined}
      >
        {creating ? (
          <QrEditor
            key="new"
            code={null}
            closeRef={closeEditorRef}
            onDone={stopCreating}
            onCreated={(id) => {
              stopCreating();
              // Keep going on the saved code: tracking can only be turned on now.
              setOpenId(id);
            }}
          />
        ) : openCode ? (
          <QrEditor key={openCode.id} code={openCode} closeRef={closeEditorRef} onDone={closeEditor} />
        ) : null}
      </DetailSheet>
    </div>
  );
}

/** A gallery card: what the code looks like, where it goes, how it's doing. */
function QrCard({
  code,
  scans,
  editing,
  draftsVersion,
  onDraftsChanged,
  onOpen,
}: {
  code: QrCode;
  scans: QrScanStats | null;
  /** Its editor is open (the editor then owns the unsaved-changes registration). */
  editing: boolean;
  draftsVersion: number;
  onDraftsChanged: () => void;
  onOpen: () => void;
}) {
  const updateQrCode = useAppConfigStore((s) => s.updateQrCode);
  const previewQrCode = useAppConfigStore((s) => s.previewQrCode);
  const [downloading, setDownloading] = useState<QrFormat | null>(null);
  const storageKey = `${QR_DRAFT_STORAGE_PREFIX}${code.id}`;
  const fresh = useMemo(() => draftFromCode(code), [code]);
  // An edit left unsaved in the editor (kept for this session, see above).
  const draft = useMemo(
    () => loadDraftFromStorage(storageKey, fresh),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [storageKey, fresh, draftsVersion],
  );
  const hasDraft = JSON.stringify(draft) !== JSON.stringify(fresh);

  // A pending draft still counts as unsaved for the admin shell (leave warning, ⌘S).
  useUnsavedChanges(hasDraft && !editing, {
    label: draft.name || code.name,
    save: async () => {
      try {
        await updateQrCode(code.id, draftToInput(draft, code.id));
        clearDraftFromStorage(storageKey);
        toast.success("QR code updated.");
        onDraftsChanged();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not save the QR code.");
      }
    },
  });

  // Downloads use the card's current state, unsaved draft included — same as the editor.
  const download = async (fmt: QrFormat) => {
    setDownloading(fmt);
    await downloadQr(draft, code.id, fmt, null, previewQrCode);
    setDownloading(null);
  };

  const name = draft.name || "Untitled QR code";
  return (
    <li className="flex flex-col overflow-hidden rounded-3xl border border-ink-100 bg-white shadow-2xs transition-shadow hover:shadow-sm">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Edit ${name}`}
        className="block rounded-t-3xl text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-400"
      >
        <div className="flex aspect-[4/3] items-center justify-center border-b border-ink-100 bg-ink-50/60 p-5">
          {code.rendered ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={code.rendered.storagePath}
              src={cacheBustedUrl(code.rendered.imageUrl, code.rendered.updatedAt)}
              alt=""
              className="max-h-full max-w-full rounded-xl object-contain"
            />
          ) : (
            <QrCodeIcon aria-hidden className="size-10 text-ink-300" />
          )}
        </div>
        <div className="space-y-0.5 px-4 pt-3">
          <p className="truncate text-sm font-semibold text-ink-900">{name}</p>
          <p className="truncate text-xs text-ink-500">{draft.data || "No URL/text set"}</p>
        </div>
      </button>
      <div className="flex flex-wrap items-center gap-1.5 px-4 pt-2">
        {draft.tracked ? (
          <StatusBadge tone="live" label="Tracked" />
        ) : (
          <StatusBadge tone="draft" label="Not tracked" />
        )}
        {hasDraft && <StatusBadge tone="warning" label="Unsaved draft" />}
        {draft.tracked && (
          <span className="text-xs tabular-nums text-ink-500">
            {scans && scans.scans > 0
              ? `${scans.scans.toLocaleString()} scan${scans.scans === 1 ? "" : "s"}${
                  scans.lastScanAt > 0 ? ` · last ${new Date(scans.lastScanAt).toLocaleDateString()}` : ""
                }`
              : "No scans yet"}
          </span>
        )}
      </div>
      <div className="mt-auto flex items-center gap-1 px-3 pb-3 pt-3">
        <Button variant="secondary" size="xs" onClick={onOpen}>
          Edit
        </Button>
        <span className="flex-1" />
        <Button
          variant="ghost"
          size="xs"
          loading={downloading === "png"}
          disabled={!draft.data.trim() || downloading !== null}
          leftIcon={<Download className="size-3.5" />}
          aria-label={`Download ${name} as PNG`}
          onClick={() => void download("png")}
        >
          PNG
        </Button>
        {/* SVG is unavailable when a logo is on (compositing forces PNG). */}
        <Button
          variant="ghost"
          size="xs"
          loading={downloading === "svg"}
          disabled={!draft.data.trim() || draft.logoEnabled || downloading !== null}
          title={draft.logoEnabled ? "A logo forces PNG output, so there's no vector version of this one." : undefined}
          leftIcon={<Download className="size-3.5" />}
          aria-label={`Download ${name} as SVG`}
          onClick={() => void download("svg")}
        >
          SVG
        </Button>
      </div>
    </li>
  );
}

/** Editable draft shape — a friendlier, always-valid superset of `QrCodeInput`
 *  (auto version/mask as booleans, an in-progress upload kept until saved). */
interface QrDraft {
  name: string;
  data: string;
  tracked: boolean;
  errorCorrectionLevel: QrErrorCorrectionLevel;
  margin: number;
  scalePx: number;
  colorDark: string;
  colorLight: string;
  format: QrFormat;
  versionAuto: boolean;
  version: number;
  maskPatternAuto: boolean;
  maskPattern: number;
  dotsStyle: QrDotStyle;
  cornerSquareStyle: QrCornerStyle | null;
  cornerDotStyle: QrCornerStyle | null;
  logoEnabled: boolean;
  logoSource: "keep" | "upload" | "brandingAsset";
  logoBrandingSlot: BrandAssetSlot;
  logoUpload: { base64: string; mimeType: string } | null;
  logoSizePct: number;
  /** Quiet-ring pad around the logo, as a fraction of the logo's width. */
  logoQuietPct: number;
  /** Quiet-ring fill color. */
  logoQuietColor: string;
}

function newDraft(): QrDraft {
  return {
    name: "",
    data: "",
    tracked: false,
    errorCorrectionLevel: "M",
    margin: 4,
    scalePx: 512,
    colorDark: "#000000",
    colorLight: "#ffffff",
    format: "png",
    versionAuto: true,
    version: 10,
    maskPatternAuto: true,
    maskPattern: 0,
    dotsStyle: "square",
    cornerSquareStyle: null,
    cornerDotStyle: null,
    logoEnabled: false,
    // Default to upload — branding assets are optional and can be missing
    // from Storage even when the Branding tab still lists them (emulator
    // drift). Auto-selecting a branding slot on toggle would immediately
    // error the live preview.
    logoSource: "upload",
    logoBrandingSlot: "icon",
    logoUpload: null,
    logoSizePct: 0.2,
    logoQuietPct: QR_LOGO_QUIET_DEFAULT,
    logoQuietColor: QR_LOGO_QUIET_COLOR_DEFAULT,
  };
}

function draftFromCode(code: QrCode): QrDraft {
  return {
    name: code.name,
    data: code.data,
    tracked: code.tracked,
    errorCorrectionLevel: code.errorCorrectionLevel,
    margin: code.margin,
    scalePx: code.scalePx,
    colorDark: code.colorDark,
    colorLight: code.colorLight,
    format: code.format,
    versionAuto: code.version === null,
    version: code.version ?? 10,
    maskPatternAuto: code.maskPattern === null,
    maskPattern: code.maskPattern ?? 0,
    dotsStyle: code.dotsStyle,
    cornerSquareStyle: code.cornerSquareStyle,
    cornerDotStyle: code.cornerDotStyle,
    logoEnabled: Boolean(code.logo),
    logoSource: code.logo ? "keep" : "upload",
    logoBrandingSlot: code.logo?.brandingSlot ?? "icon",
    logoUpload: null,
    logoSizePct: code.logo?.sizePct ?? 0.2,
    logoQuietPct: code.logo?.quietPct ?? QR_LOGO_QUIET_DEFAULT,
    logoQuietColor: code.logo?.quietColor ?? QR_LOGO_QUIET_COLOR_DEFAULT,
  };
}

/**
 * `id` should be the already-saved code's id whenever there is one (omit it
 * only for a brand-new, never-saved draft). Create/update ignore it (the URL
 * carries the id there), but preview/download depend on it — without it the
 * backend has no saved code to resolve a `"keep"` logo against, and silently
 * renders with no logo at all rather than erroring.
 */
function draftToInput(draft: QrDraft, id?: string): QrCodeInput {
  return {
    ...(id ? { id } : {}),
    name: draft.name.trim() || "Untitled QR code",
    data: draft.data.trim(),
    tracked: draft.tracked,
    errorCorrectionLevel: draft.errorCorrectionLevel,
    margin: draft.margin,
    scalePx: draft.scalePx,
    colorDark: draft.colorDark,
    colorLight: draft.colorLight,
    format: draft.format,
    version: draft.versionAuto ? null : draft.version,
    maskPattern: draft.maskPatternAuto ? null : draft.maskPattern,
    dotsStyle: draft.dotsStyle,
    cornerSquareStyle: draft.cornerSquareStyle,
    cornerDotStyle: draft.cornerDotStyle,
    logo: !draft.logoEnabled
      ? null
      : draft.logoSource === "upload" && draft.logoUpload
        ? {
            source: "upload",
            base64: draft.logoUpload.base64,
            mimeType: draft.logoUpload.mimeType,
            sizePct: draft.logoSizePct,
            quietPct: draft.logoQuietPct,
            quietColor: draft.logoQuietColor,
          }
        : draft.logoSource === "brandingAsset"
          ? {
              source: "brandingAsset",
              brandingSlot: draft.logoBrandingSlot,
              sizePct: draft.logoSizePct,
              quietPct: draft.logoQuietPct,
              quietColor: draft.logoQuietColor,
            }
          : draft.logoSource === "keep"
            ? {
                source: "keep",
                sizePct: draft.logoSizePct,
                quietPct: draft.logoQuietPct,
                quietColor: draft.logoQuietColor,
              }
            // "upload" picked but no file chosen yet — keep an existing logo
            // if there is one; otherwise send null so the preview doesn't
            // error (and a save without a file doesn't invent a logo).
            : id
              ? {
                  source: "keep",
                  sizePct: draft.logoSizePct,
                  quietPct: draft.logoQuietPct,
                  quietColor: draft.logoQuietColor,
                }
              : null,
  };
}

/** Download the code as an actual file — SVG when asked for and no logo is
 *  forcing PNG (see `functions/src/qrcode.ts`), otherwise PNG. Renders via
 *  the no-Storage-write preview endpoint so this works for an unsaved
 *  draft too, not just an already-saved code. `preview` (the editor's live
 *  data-URL) is reused when it already is the requested format. */
async function downloadQr(
  draft: QrDraft,
  codeId: string | undefined,
  fmt: QrFormat,
  preview: string | null,
  render: (input: QrCodeInput) => Promise<{ contentType: string; base64: string }>,
): Promise<void> {
  if (!draft.data.trim()) return;
  try {
    const currentPreviewMatch = fmt === draft.format ? /^data:([^;]+);base64,(.+)$/.exec(preview ?? "") : null;
    const { contentType, base64 } = currentPreviewMatch
      ? { contentType: currentPreviewMatch[1], base64: currentPreviewMatch[2] }
      : await render({ ...draftToInput(draft, codeId), format: fmt });
    const ext = contentType === "image/svg+xml" ? "svg" : "png";
    const safeName =
      draft.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "") || "qr-code";
    const link = document.createElement("a");
    link.href = `data:${contentType};base64,${base64}`;
    link.download = `${safeName}.${ext}`;
    link.click();
  } catch (err) {
    toast.error(err instanceof Error ? err.message : "Could not render a download.");
  }
}

/** A selectable option in a small segmented control or pill row. */
function optionClass(active: boolean, shape: "segment" | "pill" = "segment"): string {
  return cn(
    "text-xs font-semibold ring-1 ring-inset transition pointer-coarse:h-11",
    "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-400",
    shape === "segment" ? "h-9 flex-1 rounded-xl px-2" : "h-8 shrink-0 rounded-full px-3",
    active ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-ink-600 ring-ink-200 hover:bg-ink-50",
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  pills = false,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  /** Wrap as pills instead of stretching to fill the row (for long option sets). */
  pills?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className={pills ? "flex flex-wrap gap-1.5" : "flex gap-1"}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={optionClass(value === o.value, pills ? "pill" : "segment")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const CORNER_OPTIONS = [
  { value: "", label: "Match cells" },
  ...QR_CORNER_STYLES.map((s) => ({ value: s, label: QR_CORNER_STYLE_LABELS[s] })),
];

/**
 * The focused editor for one code (or a new one), shown in the drawer.
 * Live preview pinned on the left; settings on the right; save bar at the bottom.
 */
function QrEditor({
  code,
  closeRef,
  onDone,
  onCreated,
}: {
  code: QrCode | null;
  /** Filled with this editor's close handler, for the drawer's ✕ / Escape / backdrop. */
  closeRef: React.MutableRefObject<(() => void) | null>;
  /** Leave the editor (after save, cancel, delete or close). */
  onDone: () => void;
  /** A new code was created; continue on it. */
  onCreated?: (id: string) => void;
}) {
  const isNew = code === null;
  const branding = useAppConfigStore((s) => s.branding);
  const createQrCode = useAppConfigStore((s) => s.createQrCode);
  const updateQrCode = useAppConfigStore((s) => s.updateQrCode);
  const removeQrCode = useAppConfigStore((s) => s.deleteQrCode);
  const restoreVersion = useAppConfigStore((s) => s.restoreQrCodeVersion);
  const deleteVersion = useAppConfigStore((s) => s.deleteQrCodeVersion);
  const previewQrCode = useAppConfigStore((s) => s.previewQrCode);

  const storageKey = code ? `${QR_DRAFT_STORAGE_PREFIX}${code.id}` : QR_NEW_DRAFT_STORAGE_KEY;
  const freshDraft = code ? draftFromCode(code) : newDraft();
  const [draft, setDraft] = useState<QrDraft>(() => {
    const loaded = loadDraftFromStorage(storageKey, freshDraft);
    // Older session drafts defaulted logo-on to "brandingAsset", which
    // immediately errors the preview when those Storage files are missing
    // (common after an emulator reset). Coerce to upload unless this code
    // already has a saved logo the admin may still want to replace from branding.
    if (loaded.logoEnabled && loaded.logoSource === "brandingAsset" && !code?.logo) {
      return { ...loaded, logoSource: "upload" };
    }
    return loaded;
  });
  // A restored draft that actually differs from the saved code (or is brand
  // new) starts dirty, so "Save changes" is enabled without the admin having
  // to touch a field first — otherwise a continued edit could look saved.
  const [dirty, setDirty] = useState(() => isNew || JSON.stringify(draft) !== JSON.stringify(freshDraft));
  useUnsavedChanges(dirty, { save: () => onSave() });

  // Persist every edit — not debounced; sessionStorage writes are cheap, and
  // a tab switch can happen at any moment mid-edit.
  useEffect(() => {
    saveDraftToStorage(storageKey, draft);
  }, [draft, storageKey]);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [downloading, setDownloading] = useState<QrFormat | null>(null);
  const [preview, setPreview] = useState<string | null>(() =>
    code?.rendered ? cacheBustedUrl(code.rendered.imageUrl, code.rendered.updatedAt) : null,
  );
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  // Bumped to force a re-fetch even when draft fields are unchanged — e.g.
  // after a backend render-path change, or after restoring a history version
  // whose settings match the current draft.
  const [previewNonce, setPreviewNonce] = useState(0);
  const requestId = useRef(0);
  // Last saved render we adopted into local state — used to detect external
  // updates (restore / store refresh) without clobbering an in-progress draft
  // on every parent re-render.
  const syncedRenderPath = useRef<string | null>(code?.rendered?.storagePath ?? null);

  const patch = (p: Partial<QrDraft>) => {
    setDraft((d) => ({ ...d, ...p }));
    setDirty(true);
  };

  const adoptSavedCode = (next: QrCode) => {
    setDraft(draftFromCode(next));
    setDirty(false);
    clearDraftFromStorage(storageKey);
    syncedRenderPath.current = next.rendered?.storagePath ?? null;
    setPreview(
      next.rendered ? cacheBustedUrl(next.rendered.imageUrl, next.rendered.updatedAt) : null,
    );
    setPreviewError(null);
  };

  // When the saved render changes underneath us (version restore, or another
  // tab's save landing in the store) and we don't have local edits pending,
  // adopt it so the preview / form don't stay on the old image.
  useEffect(() => {
    if (!code?.rendered) return;
    if (code.rendered.storagePath === syncedRenderPath.current) return;
    if (dirty) return;
    adoptSavedCode(code);
    // Force a live re-render too — restore swaps the file pointer without
    // changing draft fields, so the preview effect's normal deps wouldn't fire.
    setPreviewNonce((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code?.rendered?.storagePath, code?.updatedAt]);

  // Live preview: re-render (server-side, in memory — no Storage write) on
  // every draft change while the editor is open. Debounced so a dragged slider
  // doesn't fire a request per tick. Opening the editor mounts it, so every
  // opening gets a fresh render rather than a stale data-URL.
  useEffect(() => {
    if (!draft.data.trim()) {
      setPreview(null);
      setPreviewError(null);
      setPreviewLoading(false);
      return;
    }
    const id = ++requestId.current;
    setPreviewLoading(true);
    setPreviewError(null);
    const timer = setTimeout(() => {
      void previewQrCode(draftToInput(draft, code?.id))
        .then((res) => {
          if (id !== requestId.current) return;
          setPreview(`data:${res.contentType};base64,${res.base64}`);
        })
        .catch((err) => {
          if (id !== requestId.current) return;
          // Drop the stale image so a failed re-render can't look like a
          // successful one.
          setPreview(null);
          setPreviewError(err instanceof Error ? err.message : "Could not render a preview.");
        })
        .finally(() => {
          if (id === requestId.current) setPreviewLoading(false);
        });
    }, 450);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    draft.data,
    // Tracking changes what's encoded, so it changes the image.
    draft.tracked,
    draft.errorCorrectionLevel,
    draft.margin,
    draft.scalePx,
    draft.colorDark,
    draft.colorLight,
    draft.format,
    draft.versionAuto,
    draft.version,
    draft.maskPatternAuto,
    draft.maskPattern,
    draft.dotsStyle,
    draft.cornerSquareStyle,
    draft.cornerDotStyle,
    draft.logoEnabled,
    draft.logoSource,
    draft.logoBrandingSlot,
    draft.logoUpload,
    draft.logoSizePct,
    draft.logoQuietPct,
    draft.logoQuietColor,
    previewNonce,
  ]);

  const onSave = async () => {
    if (!draft.data.trim()) {
      toast.error("Enter a URL or text to encode.");
      return;
    }
    setSaving(true);
    try {
      const input = draftToInput(draft, code?.id);
      if (isNew) {
        const created = await createQrCode(input);
        toast.success("QR code created.");
        adoptSavedCode(created);
        onCreated?.(created.id);
      } else {
        const updated = await updateQrCode(code.id, input);
        toast.success("QR code updated.");
        adoptSavedCode(updated);
        // The edit is done — back to the gallery.
        onDone();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the QR code.");
    } finally {
      setSaving(false);
    }
  };

  /** Revert to the last-saved version, discarding whatever's pending — the
   *  explicit escape hatch out of an in-progress edit the admin decided not
   *  to keep (closing the editor instead keeps it as a draft). */
  const onDiscard = () => {
    setDraft(freshDraft);
    setDirty(false);
    clearDraftFromStorage(storageKey);
    setPreview(
      code?.rendered ? cacheBustedUrl(code.rendered.imageUrl, code.rendered.updatedAt) : null,
    );
    setPreviewError(null);
    setPreviewNonce((n) => n + 1);
  };

  /**
   * Leaving the editor. An existing code's unsaved edits stay as the session
   * draft (the card shows "Unsaved draft"); a new code that has content asks
   * first, because cancelling a new code throws its draft away.
   */
  const close = async () => {
    if (isNew) {
      const hasContent = Boolean(draft.name.trim() || draft.data.trim() || draft.logoUpload);
      if (
        hasContent &&
        !(await adminConfirm({ message: "Discard this new QR code?", confirmLabel: "Discard", danger: true }))
      ) {
        return;
      }
      onDone();
      return;
    }
    if (dirty) toast("Your changes are kept as a draft on this card.");
    else clearDraftFromStorage(storageKey);
    onDone();
  };
  closeRef.current = () => void close();

  const downloadFormat = async (fmt: QrFormat) => {
    setDownloading(fmt);
    await downloadQr(draft, code?.id, fmt, preview, previewQrCode);
    setDownloading(null);
  };

  const onDelete = async () => {
    if (!code) return;
    if (!(await adminConfirm({ message: `Delete "${code.name}"? This can't be undone.`, confirmLabel: "Delete", danger: true }))) return;
    setDeleting(true);
    try {
      await removeQrCode(code.id);
      toast.success("QR code deleted.");
      clearDraftFromStorage(storageKey);
      onDone();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete.");
      setDeleting(false);
    }
  };

  const brandingSlots = BRAND_ASSET_SLOT_LABELS.filter((s) => branding[s.slot]?.imageUrl);
  const shapeIsStyled = draft.dotsStyle !== "square" || Boolean(draft.cornerSquareStyle || draft.cornerDotStyle);
  const scanningCount =
    (draft.errorCorrectionLevel !== "M" ? 1 : 0) +
    (draft.margin !== 4 ? 1 : 0) +
    (draft.versionAuto ? 0 : 1) +
    (draft.maskPatternAuto ? 0 : 1);
  const noLogoSvg = draft.logoEnabled ? "A logo forces PNG output, so there's no vector version of this one." : undefined;

  return (
    <div className="flex min-h-full flex-col">
      <div className="grid flex-1 gap-6 px-5 py-6 sm:px-6 md:grid-cols-[15rem_minmax(0,1fr)]">
        {/* Live preview, pinned while the settings scroll. */}
        <aside className="space-y-2 md:sticky md:top-6 md:self-start" aria-label="Live preview">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-ink-500">Live preview</p>
            {previewLoading && <Loader2 aria-label="Rendering" className="size-3.5 animate-spin text-brand-500" />}
          </div>
          <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-2xl bg-ink-50 ring-1 ring-inset ring-ink-100">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={preview.slice(0, 64)}
                src={preview}
                alt="QR code preview"
                className="max-h-full max-w-full object-contain p-3"
              />
            ) : previewError ? (
              <span role="alert" className="p-3 text-center text-xs text-danger-600">
                {previewError}
              </span>
            ) : (
              <span className="p-3 text-center text-xs text-ink-400">Enter a URL to preview</span>
            )}
            {previewLoading && <div aria-hidden className="absolute inset-0 bg-white/50" />}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="min-w-0 truncate text-sm font-semibold text-ink-900">{draft.name || "Untitled QR code"}</p>
            {draft.tracked && <StatusBadge tone="live" label="Tracked" />}
            {dirty && !isNew && <StatusBadge tone="warning" label="Unsaved changes" />}
          </div>
        </aside>

        <div className="min-w-0">
          <FormStack>
            <FormSection title="Destination & tracking">
              <Grid cols={2}>
                <Field label="Name">
                  <Input value={draft.name} placeholder="e.g. Back cover CTA" onChange={(e) => patch({ name: e.target.value })} />
                </Field>
                <Field label={draft.tracked ? "Destination URL" : "URL / text"} required>
                  <Input value={draft.data} placeholder="https://example.com" onChange={(e) => patch({ data: e.target.value })} />
                </Field>
              </Grid>
              <TrackedPanel code={code} draft={draft} patch={patch} />
            </FormSection>

            <FormSection
              title="Look"
              help="Rounded or dotted cells and eyes. Anything other than plain squares switches this code from the qrcode package to qr-code-styling."
            >
              <Field label="Style">
                <div role="group" aria-label="Style presets" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {QR_STYLE_PRESETS.map((p) => {
                    const active =
                      draft.dotsStyle === p.dotsStyle &&
                      draft.cornerSquareStyle === p.cornerSquareStyle &&
                      draft.cornerDotStyle === p.cornerDotStyle;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          patch({
                            dotsStyle: p.dotsStyle,
                            cornerSquareStyle: p.cornerSquareStyle,
                            cornerDotStyle: p.cornerDotStyle,
                          })
                        }
                        className={cn(
                          "h-11 rounded-xl text-sm font-medium ring-1 ring-inset transition",
                          "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-400",
                          active
                            ? "bg-brand-50 text-brand-800 ring-2 ring-brand-500"
                            : "bg-white text-ink-700 ring-ink-200 hover:bg-ink-50",
                        )}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </Field>
              <Field label="Cells">
                <Segmented
                  label="Cells"
                  pills
                  value={draft.dotsStyle}
                  options={QR_DOT_STYLES.map((style) => ({ value: style, label: QR_DOT_STYLE_LABELS[style] }))}
                  onChange={(v) => patch({ dotsStyle: v })}
                />
              </Field>
              <Grid cols={2}>
                <Field label="Outer eye ring">
                  <Select
                    value={draft.cornerSquareStyle ?? ""}
                    onChange={(e) => patch({ cornerSquareStyle: (e.target.value || null) as QrCornerStyle | null })}
                    options={CORNER_OPTIONS}
                  />
                </Field>
                <Field label="Inner eye dot">
                  <Select
                    value={draft.cornerDotStyle ?? ""}
                    onChange={(e) => patch({ cornerDotStyle: (e.target.value || null) as QrCornerStyle | null })}
                    options={CORNER_OPTIONS}
                  />
                </Field>
              </Grid>
              <Grid cols={2}>
                <ColorField label="Foreground" value={draft.colorDark} onChange={(v) => patch({ colorDark: v })} />
                <ColorField label="Background" value={draft.colorLight} onChange={(v) => patch({ colorLight: v })} />
              </Grid>

              <MoreOptions
                label="Scanning details"
                description="Error correction, quiet zone, version, mask pattern"
                activeCount={scanningCount}
              >
                <Grid cols={2}>
                  <Field
                    label="Error correction"
                    tip="How much of the code can be damaged or covered and still scan: L ~7%, M ~15%, Q ~25%, H ~30%. A center logo raises it to at least Q automatically."
                  >
                    <Segmented
                      label="Error correction"
                      value={draft.errorCorrectionLevel}
                      options={QR_ERROR_CORRECTION_LEVELS.map((lvl) => ({ value: lvl, label: lvl }))}
                      onChange={(v) => patch({ errorCorrectionLevel: v })}
                    />
                  </Field>
                  <NumberField label="Quiet zone (margin)" value={draft.margin} min={0} onChange={(n) => patch({ margin: n })} />
                </Grid>
                <Grid cols={2}>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-ink-700">QR version (size)</span>
                      <Toggle checked={draft.versionAuto} onChange={(v) => patch({ versionAuto: v })} label="Auto version" />
                    </div>
                    {!draft.versionAuto && (
                      <NumberField
                        label="Version (1–40)"
                        value={draft.version}
                        min={1}
                        onChange={(n) => patch({ version: Math.min(40, Math.max(1, n)) })}
                      />
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-ink-700">Mask pattern</span>
                      <Toggle checked={draft.maskPatternAuto} onChange={(v) => patch({ maskPatternAuto: v })} label="Auto mask" />
                    </div>
                    {!draft.maskPatternAuto && (
                      <NumberField
                        label="Mask (0–7)"
                        value={draft.maskPattern}
                        min={0}
                        onChange={(n) => patch({ maskPattern: Math.min(7, Math.max(0, n)) })}
                      />
                    )}
                    {shapeIsStyled && (
                      <p className="text-xs leading-relaxed text-ink-400">
                        Ignored while the shape isn&apos;t plain squares — the styling renderer picks its own.
                      </p>
                    )}
                  </div>
                </Grid>
              </MoreOptions>
            </FormSection>

            <MoreOptions
              label="Center logo"
              description="Optional: your own picture or a brand image in the middle"
              activeCount={draft.logoEnabled ? 1 : 0}
              defaultOpen={draft.logoEnabled}
            >
              <LogoFields draft={draft} patch={patch} brandingSlots={brandingSlots} hasExistingLogo={Boolean(code?.logo)} />
            </MoreOptions>

            <FormSection title="Download">
              <Grid cols={2}>
                <Field label="Saved format" tip="The file format of the saved image (the one “Copy URL” and other features use).">
                  <Segmented
                    label="Saved format"
                    value={draft.format}
                    options={[
                      { value: "png", label: "PNG" },
                      { value: "svg", label: "SVG" },
                    ]}
                    onChange={(v) => patch({ format: v })}
                  />
                </Field>
                <NumberField
                  label="Output size"
                  value={draft.scalePx}
                  min={128}
                  step="32"
                  suffix="px"
                  onChange={(n) => patch({ scalePx: n })}
                />
              </Grid>
              {draft.logoEnabled && draft.format === "svg" && (
                <Notice tone="warning">
                  A logo can&apos;t be composited onto vector SVG — this will render as PNG instead.
                </Notice>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={downloading === "png"}
                  disabled={!draft.data.trim() || downloading !== null}
                  leftIcon={<Download className="size-3.5" />}
                  onClick={() => void downloadFormat("png")}
                >
                  Download PNG
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={downloading === "svg"}
                  disabled={!draft.data.trim() || draft.logoEnabled || downloading !== null}
                  title={noLogoSvg}
                  leftIcon={<Download className="size-3.5" />}
                  onClick={() => void downloadFormat("svg")}
                >
                  Download SVG
                </Button>
                {code?.rendered && (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<Copy className="size-3.5" />}
                      onClick={() => {
                        void navigator.clipboard.writeText(code.rendered!.imageUrl);
                        toast.success("URL copied.");
                      }}
                    >
                      Copy URL
                    </Button>
                    <a
                      href={code.rendered.imageUrl}
                      target="_blank"
                      rel="noreferrer"
                      className={buttonClass({ variant: "ghost", size: "sm" })}
                    >
                      <ExternalLink aria-hidden className="size-3.5" /> Open
                    </a>
                  </>
                )}
              </div>
              <p className="text-xs leading-relaxed text-ink-400">
                Downloads use the settings above, saved or not.
                {code?.rendered && (
                  <>
                    {" "}
                    &ldquo;Copy URL&rdquo; and &ldquo;Open&rdquo; point at the last <em>saved</em> image, not this
                    live preview.
                  </>
                )}
              </p>
            </FormSection>

            {code && code.history.length > 0 && (
              <FormSection
                title={`Versions (${code.history.length})`}
                description="Earlier saved images. Restore one, or delete it for good."
              >
                <VersionsStrip
                  history={code.history}
                  onRestore={async (sp) => {
                    await restoreVersion(code.id, sp);
                    // Restore must win over any in-progress draft — the store
                    // just swapped the rendered file, so pull the fresh code
                    // and show it immediately (don't wait for the sync effect,
                    // which skips when dirty).
                    const next = useAppConfigStore.getState().qrCodes.codes.find((c) => c.id === code.id);
                    if (next) adoptSavedCode(next);
                    setPreviewNonce((n) => n + 1);
                  }}
                  onDelete={(sp) => deleteVersion(code.id, sp)}
                />
              </FormSection>
            )}
          </FormStack>
        </div>
      </div>

      {/* Save bar, always in reach. */}
      <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t border-ink-100 bg-white px-5 py-3 sm:px-6">
        {!isNew && (
          <Button
            variant="ghost"
            size="sm"
            disabled={deleting}
            loading={deleting}
            leftIcon={<Trash2 className="size-3.5" />}
            onClick={() => void onDelete()}
          >
            Delete
          </Button>
        )}
        <span className="flex-1" />
        {!isNew && dirty && (
          <Button variant="ghost" size="sm" onClick={onDiscard}>
            Discard changes
          </Button>
        )}
        {isNew && (
          <Button variant="ghost" size="sm" onClick={() => void close()}>
            Cancel
          </Button>
        )}
        <Button size="sm" loading={saving} disabled={!dirty} onClick={() => void onSave()}>
          {isNew ? "Create QR code" : "Save changes"}
        </Button>
      </div>
    </div>
  );
}

/**
 * Turn a code into a **tracked** one, and show what that gets you.
 *
 * A plain code encodes its destination directly, which is fine for "put our
 * homepage on the back cover" and useless for attribution: the scan is
 * indistinguishable from a direct visit, and the destination is frozen in ink.
 * Tracked codes encode `{site}/q/{id}` instead and let the server forward the
 * scan on — which counts it, keeps the destination editable after the poster is
 * on a wall, and hands the scanner an arrival token a coupon can key off.
 *
 * Only offered on a SAVED code, because the id is what gets encoded and the
 * server mints it. The download button works on an unsaved draft by design, so
 * without this rule an admin could print a code pointing at a placeholder id
 * that resolves to nothing.
 */
function TrackedPanel({
  code,
  draft,
  patch,
}: {
  code: QrCode | null;
  draft: QrDraft;
  patch: (p: Partial<QrDraft>) => void;
}) {
  const siteUrl = useAppConfigStore((s) => s.seo.siteUrl);
  const loadScans = useAppConfigStore((s) => s.loadQrScanStats);
  const openMarketingTab = useAdminTab((s) => s.openMarketingTab);
  const [scans, setScans] = useState<QrScanStats | null>(null);

  const id = code?.id ?? null;
  useEffect(() => {
    if (!id || !draft.tracked) return;
    let live = true;
    void loadScans()
      .then((all) => {
        if (live) setScans(all[id] ?? null);
      })
      // A missing count is not worth an error toast on a settings screen.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id, draft.tracked, loadScans]);

  const encoded = id ? qrTrackedUrl(siteUrl, id) : "";
  const token = id ? arrivalToken("qr", id) : "";

  const copy = (value: string, what: string) => {
    void navigator.clipboard.writeText(value);
    toast.success(`${what} copied.`);
  };

  return (
    <div className="space-y-3 rounded-2xl border border-ink-100 px-4 py-3">
      <div className="flex items-start gap-3">
        <Toggle checked={draft.tracked} disabled={!id} onChange={(v) => patch({ tracked: v })} label="Track scans" />
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink-800">Track scans</p>
          <p className="text-xs leading-relaxed text-ink-500">
            Count scans, change where this code points after it&apos;s printed, and let a coupon apply itself to
            whoever scans it.
          </p>
        </div>
      </div>
      {!id ? (
        <Notice>
          Save this code first. Tracking encodes the code&apos;s own id, and that id is assigned when it&apos;s created
          — offering it now would let you download an image pointing at an id that doesn&apos;t exist yet.
        </Notice>
      ) : !draft.tracked ? (
        <p className="text-xs leading-relaxed text-ink-400">
          Off: the destination above is encoded straight into the image. Nothing counts the scan, and the URL is fixed
          for as long as the code exists in print. Turning this on re-renders the image — anything already printed
          keeps working, because the old image still encodes the old URL.
        </p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-ink-700">
            {scans && scans.scans > 0 ? (
              <>
                <span className="font-semibold tabular-nums text-ink-900">{scans.scans.toLocaleString()}</span> scan
                {scans.scans === 1 ? "" : "s"}
                {scans.lastScanAt > 0 && <> · last {new Date(scans.lastScanAt).toLocaleDateString()}</>}
              </>
            ) : (
              "No scans yet."
            )}
          </p>
          <CopyRow
            label="Encoded in the image"
            value={encoded}
            onCopy={() => copy(encoded, "Link")}
            hint="Scans hit this, get counted, and are forwarded to the destination above."
          />
          <CopyRow
            label="Coupon audience token"
            value={token}
            onCopy={() => copy(token, "Token")}
            hint={
              <>
                Paste this into a coupon&apos;s <span className="font-medium">Arrived via</span> field to auto-grant it
                to everyone who scans this code.{" "}
                <button
                  type="button"
                  className="rounded-md font-medium text-brand-600 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-brand-400"
                  onClick={() => openMarketingTab("coupons")}
                >
                  Coupons →
                </button>
              </>
            }
          />
          {!siteUrl && (
            <Notice tone="warning">
              No site URL is set in SEO settings, so there&apos;s no absolute address to encode — this code still
              renders, but with the destination encoded directly and nothing tracked. Set the site URL and save again.
            </Notice>
          )}
        </div>
      )}
    </div>
  );
}

function CopyRow({
  label,
  value,
  hint,
  onCopy,
}: {
  label: string;
  value: string;
  hint?: React.ReactNode;
  onCopy: () => void;
}) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-ink-500">{label}</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-xl bg-ink-50 px-2.5 py-1.5 text-xs text-ink-700">{value}</code>
        <Button variant="secondary" size="xs" leftIcon={<Copy className="size-3.5" />} onClick={onCopy} aria-label={`Copy ${label.toLowerCase()}`}>
          Copy
        </Button>
      </div>
      {hint && <p className="text-xs leading-relaxed text-ink-400">{hint}</p>}
    </div>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`${label}: pick a colour`}
          value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : "#000000"}
          onChange={(e) => onChange(e.target.value)}
          className="size-11 shrink-0 cursor-pointer rounded-xl border border-ink-200 bg-white p-1 focus-visible:outline-2 focus-visible:outline-brand-400"
        />
        <Input aria-label={`${label} (hex)`} value={value} onChange={(e) => onChange(e.target.value)} placeholder="#000000" />
      </div>
    </Field>
  );
}

function LogoFields({
  draft,
  patch,
  brandingSlots,
  hasExistingLogo,
}: {
  draft: QrDraft;
  patch: (p: Partial<QrDraft>) => void;
  brandingSlots: { slot: BrandAssetSlot; label: string }[];
  hasExistingLogo: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const onPick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const base64 = await fileToBase64(file);
      patch({ logoSource: "upload", logoUpload: { base64, mimeType: file.type || "image/png" } });
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const sources: { value: QrDraft["logoSource"]; label: string }[] = [
    ...(hasExistingLogo ? [{ value: "keep" as const, label: "Keep current" }] : []),
    { value: "brandingAsset", label: "Branding asset" },
    { value: "upload", label: "Upload a picture" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <Toggle
          checked={draft.logoEnabled}
          onChange={(v) => {
            if (!v) {
              patch({ logoEnabled: false });
              return;
            }
            // Turning the logo on shouldn't immediately fetch a branding
            // asset (those can 404 after local Storage drift). Prefer keep
            // when there's already a logo on this code, otherwise upload.
            const logoSource = hasExistingLogo
              ? draft.logoSource === "upload" || draft.logoSource === "brandingAsset"
                ? draft.logoSource
                : ("keep" as const)
              : ("upload" as const);
            patch({ logoEnabled: true, logoSource });
          }}
          label="Add a center logo"
        />
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink-800">Add a center logo</p>
          <p className="text-xs leading-relaxed text-ink-500">
            Composited over the middle by our own generator. A logo bumps error correction to at least Q so the code
            still scans.
          </p>
        </div>
      </div>

      {draft.logoEnabled && (
        <div className="space-y-4">
          <Field label="Picture">
            <Segmented label="Logo source" value={draft.logoSource} options={sources} onChange={(v) => patch({ logoSource: v })} />
          </Field>

          {draft.logoSource === "brandingAsset" &&
            (brandingSlots.length === 0 ? (
              <Notice>
                No branding images are set yet — upload one in Marketing → Branding, or upload a picture here instead.
              </Notice>
            ) : (
              <Field
                label="Which brand image"
                tip="If preview fails saying the file is missing, re-upload that image in Marketing → Branding — the config can outlive the Storage file after a local emulator reset."
              >
                <Select
                  value={draft.logoBrandingSlot}
                  onChange={(e) => patch({ logoBrandingSlot: e.target.value as BrandAssetSlot })}
                  options={brandingSlots.map((s) => ({ value: s.slot, label: s.label }))}
                />
              </Field>
            ))}

          {draft.logoSource === "upload" && (
            <div className="flex items-center gap-3">
              <input
                ref={inputRef}
                type="file"
                accept="image/png,image/svg+xml,image/webp,image/jpeg"
                className="hidden"
                onChange={(e) => void onPick(e.target.files?.[0])}
              />
              {draft.logoUpload && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`data:${draft.logoUpload.mimeType};base64,${draft.logoUpload.base64}`}
                  alt="Chosen logo"
                  className="size-14 rounded-xl bg-white object-contain p-1 ring-1 ring-inset ring-ink-100"
                />
              )}
              <Button
                variant="secondary"
                size="sm"
                loading={busy}
                leftIcon={<Upload className="size-3.5" />}
                onClick={() => inputRef.current?.click()}
              >
                {draft.logoUpload ? "Replace picture" : "Choose a picture"}
              </Button>
            </div>
          )}

          {draft.logoSource === "keep" && <p className="text-xs text-ink-500">Using the logo already saved on this code.</p>}

          <Grid cols={2}>
            <RangeField
              label="Logo size"
              value={draft.logoSizePct}
              min={QR_LOGO_SIZE_MIN}
              max={QR_LOGO_SIZE_MAX}
              onChange={(n) => patch({ logoSizePct: n })}
            />
            <RangeField
              label="Quiet ring"
              tip="Padding around the logo (as a % of logo size). Clears nearby modules without a hard square — 0% sits flush on the code."
              value={draft.logoQuietPct}
              min={QR_LOGO_QUIET_MIN}
              max={QR_LOGO_QUIET_MAX}
              onChange={(n) => patch({ logoQuietPct: n })}
            />
          </Grid>

          <div className="space-y-1">
            <ColorField label="Quiet ring color" value={draft.logoQuietColor} onChange={(v) => patch({ logoQuietColor: v })} />
            <Button variant="ghost" size="xs" onClick={() => patch({ logoQuietColor: draft.colorLight })}>
              Match QR background
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** A labelled slider showing its value as a percentage. */
function RangeField({
  label,
  tip,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  tip?: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-1.5 font-medium text-ink-700">
          {label}
          {tip && <InfoHint title={label}>{tip}</InfoHint>}
        </span>
        <span className="tabular-nums text-ink-500">{Math.round(value * 100)}%</span>
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={0.01}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-brand-600"
      />
    </div>
  );
}

/** A strip of previous renders with restore + permanent-delete actions. */
function VersionsStrip({
  history,
  onRestore,
  onDelete,
}: {
  history: QrRender[];
  onRestore: (storagePath: string) => Promise<void>;
  onDelete: (storagePath: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (sp: string, fn: () => Promise<void>, ok: string) => {
    setBusy(sp);
    try {
      await fn();
      toast.success(ok);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <ul className="flex flex-wrap gap-3">
      {history.map((v, i) => (
        <li key={v.storagePath} className="w-20 shrink-0">
          <div className="flex size-20 items-center justify-center overflow-hidden rounded-xl bg-ink-50 ring-1 ring-inset ring-ink-100">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={v.storagePath}
              src={cacheBustedUrl(v.imageUrl, v.updatedAt)}
              alt={`Version ${i + 1}`}
              className="max-h-full max-w-full object-contain p-1"
            />
          </div>
          <div className="mt-1 flex justify-center gap-0.5">
            <Button
              variant="ghost"
              size="xs"
              className="px-2"
              title="Restore this version"
              aria-label={`Restore version ${i + 1}`}
              disabled={busy === v.storagePath}
              onClick={() => void run(v.storagePath, () => onRestore(v.storagePath), "Version restored.")}
            >
              <RotateCcw aria-hidden className="size-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="px-2"
              title="Delete permanently"
              aria-label={`Delete version ${i + 1} permanently`}
              disabled={busy === v.storagePath}
              onClick={async () => {
                if ((await adminConfirm({ message: "Permanently delete this version? This can't be undone.", confirmLabel: "Delete", danger: true }))) {
                  void run(v.storagePath, () => onDelete(v.storagePath), "Version deleted.");
                }
              }}
            >
              <Trash2 aria-hidden className="size-3.5" />
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}
