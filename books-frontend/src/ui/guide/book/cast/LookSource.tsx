"use client";

/**
 * Where a person's look comes from, said on the cast sheet: the photos the
 * reader gave (and, once the portrait is drawn, that they were used and
 * deleted), the drawing they gave, their own description, or "surprise me",
 * imagined from the story. A person whose look nobody chose yet says so.
 *
 * `LookBadge` is the small mark on a reel portrait; `LookSourceRow` is the
 * line under the name on the stage, with the drawing's thumbnails and the
 * reader's own words.
 */
import { useRef } from "react";
import { BookOpen, Camera, CircleDashed, PenLine, Quote, ShieldCheck, WandSparkles, type LucideIcon } from "lucide-react";
import { authoringOf } from "../../../../core/guide/projectState";
import { currentPortrait, likenessPhotosOf, lookSourceOf } from "../../../../core/guide/portrait";
import type { Project, SourceArtRef, StoryCastMember } from "../../../../core/types";
import { useBlobUrl } from "../../../hooks/useBlobUrl";
import { gsap, prefersReducedMotion, useGSAP } from "../../../lib/gsap";
import { cn } from "../../../lib/cn";
import { photoWasUsedUp } from "../../chat/LookPickers";
import { useGuideT } from "../../intl";

export type LookStatus =
  | { kind: "photo"; count: number }
  | { kind: "photoUsed" }
  | { kind: "drawing"; art: readonly SourceArtRef[] }
  | { kind: "describe"; text: string }
  | { kind: "story"; text?: string }
  | { kind: "surprise"; text?: string }
  | { kind: "open" };

export function lookStatusOf(project: Project, member: StoryCastMember): LookStatus {
  const source = lookSourceOf(member);
  if (source === "photo") return { kind: "photo", count: likenessPhotosOf(member).length };
  if (photoWasUsedUp(project, member)) return { kind: "photoUsed" };
  if (source === "drawing") return { kind: "drawing", art: member.sourceArt ?? [] };
  const surprised = authoringOf(project).looksDecided?.includes(member.id) || member.lookSource === "invent";
  if (source === "describe") {
    const text = member.appearance?.trim() ?? "";
    if (!member.appearanceFromStory) return { kind: "describe", text };
    // "Surprise me": imagined from what the story says of them.
    return surprised ? { kind: "surprise", text } : { kind: "story", text };
  }
  if (surprised) return { kind: "surprise" };
  return currentPortrait(project, member.id) ? { kind: "story" } : { kind: "open" };
}

const ICONS: Record<LookStatus["kind"], LucideIcon> = {
  photo: Camera,
  photoUsed: ShieldCheck,
  drawing: PenLine,
  describe: Quote,
  story: BookOpen,
  surprise: WandSparkles,
  open: CircleDashed,
};

const TONES: Record<LookStatus["kind"], string> = {
  photo: "bg-sky-50 text-sky-700 ring-sky-200",
  photoUsed: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  drawing: "bg-amber-50 text-amber-800 ring-amber-200",
  describe: "bg-rose-50 text-rose-700 ring-rose-200",
  story: "bg-ink-50 text-ink-600 ring-ink-200",
  surprise: "bg-magic-50 text-magic-700 ring-magic-200",
  open: "bg-white text-ink-400 ring-ink-200 ring-dashed",
};

function useLookLabel(status: LookStatus): { label: string; detail: string } {
  const t = useGuideT("plate");
  switch (status.kind) {
    case "photo":
      return { label: t("lookPhoto", { count: status.count }), detail: t("lookPhotoDetail") };
    case "photoUsed":
      return { label: t("lookPhotoUsed"), detail: t("lookPhotoUsedDetail") };
    case "drawing":
      return { label: t("lookDrawing", { count: status.art.length }), detail: t("lookDrawingDetail") };
    case "describe":
      return { label: t("lookDescribe"), detail: t("lookDescribeDetail") };
    case "story":
      return { label: t("lookStory"), detail: t("lookStoryDetail") };
    case "surprise":
      return { label: t("lookSurprise"), detail: t("lookSurpriseDetail") };
    case "open":
      return { label: t("lookOpen"), detail: t("lookOpenDetail") };
  }
}

/** The small mark on a reel portrait. Nothing for someone whose look is still open. */
export function LookBadge({
  project,
  member,
  className,
}: {
  project: Project;
  member: StoryCastMember;
  className?: string;
}) {
  const status = lookStatusOf(project, member);
  const { label } = useLookLabel(status);
  if (status.kind === "open") return null;
  const Icon = ICONS[status.kind];
  return (
    <span
      title={label}
      className={cn(
        "pointer-events-none flex size-6 items-center justify-center rounded-full shadow-soft ring-1 backdrop-blur-sm",
        TONES[status.kind],
        className,
      )}
    >
      <Icon className="size-3" aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** The line under the name on the stage: where the look comes from, with what was given. */
export function LookSourceRow({ project, member }: { project: Project; member: StoryCastMember }) {
  const status = lookStatusOf(project, member);
  const { label, detail } = useLookLabel(status);
  const root = useRef<HTMLDivElement>(null);
  const Icon = ICONS[status.kind];

  // A new source settles in: the pill pops, what was given follows.
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from("[data-look-pill]", { scale: 0.85, autoAlpha: 0, duration: 0.6, ease: "back.out(2)" });
      gsap.from("[data-look-extra]", { y: 6, autoAlpha: 0, duration: 0.6, stagger: 0.06, delay: 0.1, ease: "expo.out" });
      if (status.kind === "surprise") {
        gsap.fromTo(
          "[data-look-icon]",
          { rotate: -18 },
          { rotate: 18, duration: 1.4, ease: "sine.inOut", yoyo: true, repeat: -1 },
        );
      }
    },
    { scope: root, dependencies: [status.kind], revertOnUpdate: true },
  );

  return (
    <div ref={root} className="flex flex-col items-center gap-2.5 @2xl:items-start">
      <span
        data-look-pill
        title={detail}
        className={cn(
          "inline-flex min-h-7 items-center gap-1.5 rounded-full px-3 text-xs font-semibold ring-1",
          TONES[status.kind],
          status.kind === "open" && "border border-dashed border-ink-200 ring-0",
        )}
      >
        <Icon data-look-icon className="size-3.5" aria-hidden />
        {label}
      </span>
      {status.kind === "drawing" && status.art.length > 0 && (
        <span data-look-extra className="flex items-center gap-1.5">
          {status.art.slice(0, 4).map((ref) => (
            <ArtThumb key={ref.blobId} blobId={ref.blobId} />
          ))}
        </span>
      )}
      {(status.kind === "describe" || status.kind === "story" || status.kind === "surprise") && status.text && (
        <p
          data-look-extra
          className="max-w-sm text-sm italic leading-relaxed text-ink-500 text-pretty line-clamp-3"
        >
          “{status.text}”
        </p>
      )}
      {(status.kind === "photo" || status.kind === "photoUsed" || status.kind === "open" || (status.kind === "surprise" && !status.text)) && (
        <p data-look-extra className="max-w-sm text-xs leading-relaxed text-ink-400 text-pretty">
          {detail}
        </p>
      )}
    </div>
  );
}

function ArtThumb({ blobId }: { blobId: string }) {
  const url = useBlobUrl(blobId, "thumb");
  return (
    <span className="relative size-11 overflow-hidden rounded-lg bg-[#efe6d6] shadow-soft ring-2 ring-white [&:nth-child(even)]:rotate-3 [&:nth-child(odd)]:-rotate-2">
      {url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="size-full object-cover" />
      )}
    </span>
  );
}
