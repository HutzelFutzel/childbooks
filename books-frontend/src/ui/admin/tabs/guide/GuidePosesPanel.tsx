"use client";

/**
 * Guide → Persona → Character poses: one full-body image per studio state,
 * stored in the `guidePose*` branding slots (versioned like every brand image).
 *
 * Shows the live, animated character as parents see it, the export spec, a
 * ready-to-paste prompt per pose, and a ground-line overlay on each upload so a
 * pose that would "jump" when crossfading is obvious before it ships.
 */
import { useEffect, useRef, useState } from "react";
import { Check, Clapperboard, Copy, Pause, Play, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import {
  GUIDE_POSE_ASPECT,
  GUIDE_POSE_BASE_PROMPT,
  GUIDE_POSE_CANVAS,
  GUIDE_POSE_FILE_SPEC,
  GUIDE_POSE_GROUND,
  GUIDE_POSE_MAX_BYTES,
  GUIDE_POSE_META,
  GUIDE_POSE_MOTION_MAX_BYTES,
  GUIDE_POSE_MOTION_SLOT,
  GUIDE_POSE_MOTION_SPEC,
  GUIDE_POSE_SLOT,
  GUIDE_POSES,
  guidePosePrompt,
  type GuidePose,
} from "../../../../core/guide/poses";
import { useAppConfigStore } from "../../../../state/appConfigStore";
import { Button } from "../../../components/Button";
import { cn } from "../../../lib/cn";
import { GuideCharacter, useGuidePoses } from "../../../guide/chat/GuideCharacter";
import { ImpactNote, Section, fileToBase64 } from "../products/parts";

const ACCEPT = "image/webp,image/png,image/svg+xml";

export function GuidePosesSection({ readOnly, guideName }: { readOnly: boolean; guideName: string }) {
  const { urls, motion, hasPoses } = useGuidePoses();
  const [preview, setPreview] = useState<GuidePose>("idle");
  const [playing, setPlaying] = useState(false);

  // Auto-play walks through the states the way a session would.
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setPreview((p) => GUIDE_POSES[(GUIDE_POSES.indexOf(p) + 1) % GUIDE_POSES.length]!);
    }, 2800);
    return () => window.clearInterval(timer);
  }, [playing]);

  return (
    <Section
      title="Character poses"
      hint="Full-body images of the guide for each moment in the Chat studio, each with an optional animated loop. The studio animates them (breathing, a squash between poses, hops, thought dots, sparkles), so the images stay clean. Empty poses use the idle pose; with no poses at all the round avatar is used."
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,260px)_minmax(0,1fr)]">
        {/* Live preview */}
        <div className="flex flex-col items-center gap-3 rounded-xl bg-linear-to-b from-accent-50/70 to-white p-4 ring-1 ring-ink-100">
          <div className="flex h-44 items-end justify-center">
            <GuideCharacter pose={preview} size="hero" label={`${guideName}: ${GUIDE_POSE_META[preview].label}`} />
          </div>
          <div className="flex flex-wrap justify-center gap-1">
            {GUIDE_POSES.map((pose) => (
              <button
                key={pose}
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setPreview(pose);
                }}
                className={cn(
                  "rounded-full px-2.5 py-1 text-[11px] font-medium transition",
                  pose === preview ? "bg-ink-900 text-white" : "bg-white text-ink-600 ring-1 ring-ink-200 hover:bg-ink-50",
                )}
              >
                {GUIDE_POSE_META[pose].label}
              </button>
            ))}
          </div>
          <Button
            variant="ghost"
            size="sm"
            leftIcon={playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
            onClick={() => setPlaying((p) => !p)}
          >
            {playing ? "Pause" : "Play all states"}
          </Button>
          {!hasPoses && (
            <span className="rounded-full bg-accent-50 px-2 py-0.5 text-[10px] font-medium text-accent-800">
              Placeholder: avatar with animated props
            </span>
          )}
        </div>

        {/* Spec + shared prompt */}
        <div className="space-y-3 rounded-xl bg-white p-4 ring-1 ring-ink-100">
          <p className="text-sm font-semibold text-ink-900">Image rules (every pose)</p>
          <ul className="space-y-1 text-xs leading-relaxed text-ink-600">
            {GUIDE_POSE_FILE_SPEC.map((rule) => (
              <li key={rule} className="flex gap-2">
                <Check className="mt-0.5 size-3.5 shrink-0 text-success-600" aria-hidden />
                <span>{rule}</span>
              </li>
            ))}
          </ul>
          <details className="group rounded-lg bg-ink-50 px-3 py-2">
            <summary className="cursor-pointer text-xs font-medium text-ink-700">Animated loops (optional)</summary>
            <ul className="mt-2 space-y-1 text-[11px] leading-relaxed text-ink-600">
              {GUIDE_POSE_MOTION_SPEC.map((rule) => (
                <li key={rule} className="flex gap-2">
                  <Check className="mt-0.5 size-3 shrink-0 text-success-600" aria-hidden />
                  <span>{rule}</span>
                </li>
              ))}
            </ul>
          </details>
          <details className="group rounded-lg bg-ink-50 px-3 py-2">
            <summary className="cursor-pointer text-xs font-medium text-ink-700">Shared prompt rules</summary>
            <pre className="mt-2 whitespace-pre-wrap text-[11px] leading-relaxed text-ink-600">{GUIDE_POSE_BASE_PROMPT}</pre>
          </details>
          <ImpactNote>
            Generate the idle pose first, then attach it as the reference for every other pose so size, scarf and
            feet line stay identical. The dashed lines on each card below show the center and the ground line.
          </ImpactNote>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {GUIDE_POSES.map((pose) => (
          <PoseCard
            key={pose}
            pose={pose}
            url={urls[pose] ?? null}
            motionUrl={motion[pose] ?? null}
            fallback={!urls[pose] && pose !== "idle" && !!urls.idle}
            guideName={guideName}
            readOnly={readOnly}
            onPreview={() => {
              setPlaying(false);
              setPreview(pose);
            }}
          />
        ))}
      </div>
    </Section>
  );
}

function PoseCard({
  pose,
  url,
  motionUrl,
  fallback,
  guideName,
  readOnly,
  onPreview,
}: {
  pose: GuidePose;
  url: string | null;
  /** The pose's animated loop, if uploaded. */
  motionUrl: string | null;
  /** No own image, the idle pose stands in. */
  fallback: boolean;
  guideName: string;
  readOnly: boolean;
  onPreview: () => void;
}) {
  const upload = useAppConfigStore((s) => s.uploadBrandingAsset);
  const remove = useAppConfigStore((s) => s.removeBrandingAsset);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const meta = GUIDE_POSE_META[pose];
  const slot = GUIDE_POSE_SLOT[pose];

  const onPick = async (file: File | undefined) => {
    if (!file) return;
    if (!ACCEPT.split(",").includes(file.type)) {
      toast.error("Use WebP, PNG or SVG with a transparent background. JPEG has no transparency.");
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setBusy(true);
    try {
      for (const warning of await checkPoseFile(file)) toast.warning(warning);
      await upload(slot, await fileToBase64(file), file.type, `${guideName}, ${meta.label.toLowerCase()}`);
      toast.success(`${meta.label} pose updated.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not upload the pose.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const onRemove = async () => {
    setBusy(true);
    try {
      await remove(slot);
      toast.success(`${meta.label} pose removed.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove the pose.");
    } finally {
      setBusy(false);
    }
  };

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(guidePosePrompt(pose));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error("Could not copy. Open the shared rules and copy by hand.");
    }
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-xl bg-white p-3 ring-1 ring-ink-100">
      <button
        type="button"
        onClick={onPreview}
        title="Preview this pose"
        className="relative w-full overflow-hidden rounded-lg bg-[conic-gradient(#f4f4f5_25%,#fff_0_50%,#f4f4f5_0_75%,#fff_0)] bg-[length:16px_16px] ring-1 ring-ink-100"
        style={{ aspectRatio: String(GUIDE_POSE_ASPECT) }}
      >
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" className="absolute inset-0 size-full object-contain" />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center text-[11px] text-ink-400">
            {fallback ? "Uses the idle pose" : "Placeholder"}
          </span>
        )}
        {/* Alignment guides: center and ground line */}
        <span aria-hidden className="absolute inset-y-0 left-1/2 border-l border-dashed border-magic-400/50" />
        <span
          aria-hidden
          className="absolute inset-x-0 border-t border-dashed border-magic-500/70"
          style={{ top: `${GUIDE_POSE_GROUND * 100}%` }}
        />
      </button>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <p className="text-sm font-semibold text-ink-900">{meta.label}</p>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[10px] font-medium",
              url ? "bg-success-50 text-success-700" : "bg-accent-50 text-accent-800",
            )}
          >
            {url ? "Uploaded" : fallback ? "Idle stands in" : "Placeholder"}
          </span>
        </div>
        <p className="mt-0.5 text-[11px] leading-snug text-ink-500">{meta.when}</p>
      </div>
      <div className="mt-auto flex flex-wrap gap-1.5">
        {!readOnly && (
          <>
            <input
              ref={fileRef}
              type="file"
              accept={ACCEPT}
              className="hidden"
              onChange={(e) => void onPick(e.target.files?.[0])}
            />
            <Button
              variant="secondary"
              size="sm"
              loading={busy}
              leftIcon={<Upload className="size-3.5" />}
              onClick={() => fileRef.current?.click()}
            >
              {url ? "Replace" : "Upload"}
            </Button>
            {url && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                aria-label={`Remove ${meta.label} pose`}
                leftIcon={<Trash2 className="size-3.5" />}
                onClick={() => void onRemove()}
              />
            )}
          </>
        )}
        <Button
          variant="ghost"
          size="sm"
          leftIcon={copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          onClick={() => void onCopy()}
        >
          {copied ? "Copied" : "Copy prompt"}
        </Button>
      </div>
      <MotionRow pose={pose} url={motionUrl} guideName={guideName} readOnly={readOnly} />
    </div>
  );
}

/** The optional animated loop of one pose: shown in place of the still at medium sizes and up. */
function MotionRow({
  pose,
  url,
  guideName,
  readOnly,
}: {
  pose: GuidePose;
  url: string | null;
  guideName: string;
  readOnly: boolean;
}) {
  const upload = useAppConfigStore((s) => s.uploadBrandingAsset);
  const remove = useAppConfigStore((s) => s.removeBrandingAsset);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const meta = GUIDE_POSE_META[pose];
  const slot = GUIDE_POSE_MOTION_SLOT[pose];

  const onPick = async (file: File | undefined) => {
    if (!file) return;
    if (file.type !== "image/webp") {
      toast.error(
        file.type === "image/gif"
          ? "Export the loop as animated WebP: GIF has jagged edges and color banding on the watercolor style."
          : "Use an animated WebP with a transparent background.",
      );
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setBusy(true);
    try {
      if (file.size > GUIDE_POSE_MOTION_MAX_BYTES) {
        toast.warning(
          `The loop is ${Math.round(file.size / 1024)} KB; under ${Math.round(GUIDE_POSE_MOTION_MAX_BYTES / 1024)} KB keeps the chat quick. Export at 512×640 or fewer frames.`,
        );
      }
      const size = await imageSize(file).catch(() => null);
      if (size && Math.abs(size.width / size.height - GUIDE_POSE_ASPECT) > 0.02) {
        toast.warning(`The loop is ${size.width}×${size.height}; it should be 4:5 like the still pose, or it will jump.`);
      }
      await upload(slot, await fileToBase64(file), file.type, `${guideName}, ${meta.label.toLowerCase()} (animated)`);
      toast.success(`${meta.label} loop updated.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not upload the loop.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const onRemove = async () => {
    setBusy(true);
    try {
      await remove(slot);
      toast.success(`${meta.label} loop removed; the still pose is used.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove the loop.");
    } finally {
      setBusy(false);
    }
  };

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(`${meta.label} loop: ${meta.motion}\n\n${GUIDE_POSE_MOTION_SPEC.join("\n")}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error("Could not copy.");
    }
  };

  return (
    <div className="flex items-center gap-2.5 border-t border-dashed border-ink-100 pt-2.5">
      <span
        className="relative flex h-12 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[conic-gradient(#f4f4f5_25%,#fff_0_50%,#f4f4f5_0_75%,#fff_0)] bg-[length:8px_8px] ring-1 ring-ink-100"
      >
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" className="absolute inset-0 size-full object-contain" />
        ) : (
          <Clapperboard className="size-4 text-ink-300" aria-hidden />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-ink-800">Animated loop</p>
        <p className="text-[11px] leading-snug text-ink-500">{url ? "Plays at medium sizes and up" : "Optional · the still pose is used"}</p>
      </div>
      <div className="flex shrink-0 gap-1">
        {!readOnly && (
          <>
            <input ref={fileRef} type="file" accept="image/webp" className="hidden" onChange={(e) => void onPick(e.target.files?.[0])} />
            <Button
              variant="ghost"
              size="sm"
              loading={busy}
              aria-label={url ? `Replace ${meta.label} loop` : `Upload ${meta.label} loop`}
              title={url ? "Replace loop" : "Upload loop (animated WebP)"}
              leftIcon={<Upload className="size-3.5" />}
              onClick={() => fileRef.current?.click()}
            />
            {url && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                aria-label={`Remove ${meta.label} loop`}
                leftIcon={<Trash2 className="size-3.5" />}
                onClick={() => void onRemove()}
              />
            )}
          </>
        )}
        <Button
          variant="ghost"
          size="sm"
          aria-label="Copy the animation brief"
          title="Copy the animation brief"
          leftIcon={copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          onClick={() => void onCopy()}
        />
      </div>
    </div>
  );
}

/** Soft checks: the upload still goes through, the admin is told what will look off. */
async function checkPoseFile(file: File): Promise<string[]> {
  const warnings: string[] = [];
  if (file.size > GUIDE_POSE_MAX_BYTES) {
    warnings.push(
      `The file is ${Math.round(file.size / 1024)} KB; under ${Math.round(GUIDE_POSE_MAX_BYTES / 1024)} KB keeps the chat quick. Export as WebP.`,
    );
  }
  if (file.type === "image/svg+xml") return warnings;
  const size = await imageSize(file).catch(() => null);
  if (!size) return warnings;
  const aspect = size.width / size.height;
  if (Math.abs(aspect - GUIDE_POSE_ASPECT) > 0.02) {
    warnings.push(
      `The canvas is ${size.width}×${size.height}; poses should be ${GUIDE_POSE_CANVAS.width}×${GUIDE_POSE_CANVAS.height} (4:5), or the pose will shift when it crossfades.`,
    );
  } else if (size.height < GUIDE_POSE_CANVAS.height * 0.75) {
    warnings.push(`The image is ${size.width}×${size.height}; it will look soft on large screens.`);
  }
  return warnings;
}

function imageSize(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const src = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(src);
    };
    img.onerror = () => {
      reject(new Error("unreadable"));
      URL.revokeObjectURL(src);
    };
    img.src = src;
  });
}
