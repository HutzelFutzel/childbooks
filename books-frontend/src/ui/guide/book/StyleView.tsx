"use client";

/**
 * Every look as a card holding a hand of its example pictures. Choosing one
 * only changes the book; any portrait drawn in another look shows as out of
 * date until it is redrawn.
 */
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Lock, Search } from "lucide-react";
import { resolveArtStyles, type ArtStyleDefinition } from "../../../core/config/artStyles";
import { collectSourceArtGroups } from "../../../core/book/sourceArt";
import { styleArtworkName } from "../../../core/guide/artworkStyle";
import { portraitStatus, portraitSubjects } from "../../../core/guide/portrait";
import { ConfirmModal } from "../../components/ConfirmModal";
import type { Project } from "../../../core/types";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { cn } from "../../lib/cn";
import { Flip, gsap, prefersReducedMotion, ScrollTrigger } from "../../lib/gsap";
import { useBlobUrl } from "../../hooks/useBlobUrl";
import { useStylePreviewUrls, useStyleStrip } from "../../hooks/useStylePreviews";
import { chooseStyle } from "../bookActions";
import { useGuideT } from "../intl";
import { DURATION, GSAP_EASE, GSAP_EASE_TRAVEL } from "../motion";
import { StyleCard } from "./style/StyleCard";
import { MAX_PLATES } from "./style/PlateStack";

/** A preset's card: the admin's pictures, or the reader's own covers in that look. */
function PresetCard({
  style,
  selected,
  disabled,
  muted,
  index,
  onSelect,
}: {
  style: ArtStyleDefinition;
  selected: boolean;
  disabled: boolean;
  muted: boolean;
  index: number;
  onSelect: () => void;
}) {
  const strip = useStyleStrip({ key: style.id, adminExamples: style.examples, limit: MAX_PLATES });
  const images = useStylePreviewUrls(strip);
  return (
    <StyleCard
      label={style.label}
      description={style.description}
      images={images}
      selected={selected}
      disabled={disabled}
      muted={muted}
      index={index}
      onSelect={onSelect}
    />
  );
}

export function StyleView({ project, locked }: { project: Project; locked: boolean }) {
  const t = useGuideT("chrome");
  const artStyles = useAppConfigStore((s) => s.artStyles);
  const [query, setQuery] = useState("");
  const styles = useMemo(() => resolveArtStyles(artStyles, { includeDisabled: locked }), [artStyles, locked]);
  const current = project.config.styleReady !== false ? project.config.artStyle.presetId : null;
  const shown = useMemo(() => {
    // A locked book still shows every look to browse; a hidden one only if it is the book's own.
    const available = locked
      ? styles.filter((style) => style.enabled || style.id === current)
      : styles;
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return available;
    return available.filter((style) =>
      `${style.label} ${style.description}`.toLocaleLowerCase().includes(needle),
    );
  }, [current, locked, query, styles]);
  const derived = project.config.styleReady !== false && project.config.artStyle.origin === "derived";
  const derivedBlobId =
    project.config.artStyle.referenceArt?.[0]?.blobId ??
    collectSourceArtGroups(project)[0]?.images[0]?.blobId;
  const drawingImage = useBlobUrl(derivedBlobId);
  // The covers drawn in this look, or its neutral sample, lead; the drawing
  // it was read from comes last.
  const lookStrip = useStyleStrip({ key: project.config.artStyle.customStyle?.id, limit: MAX_PLATES });
  const lookPreviews = useStylePreviewUrls(lookStrip);
  const derivedImages = useMemo(
    () => [...new Set([...lookPreviews, ...(drawingImage ? [drawingImage] : [])])].slice(0, MAX_PLATES),
    [lookPreviews, drawingImage],
  );
  const artworkName = derived ? styleArtworkName(project) : "";
  const anyDrawn = portraitSubjects(project).some((m) => portraitStatus(project, m.id) === "current");
  const [switching, setSwitching] = useState<ArtStyleDefinition | null>(null);
  // The look is a drawing's: taking a preset takes the drawing off the book, so it asks first.
  const pick = (style: ArtStyleDefinition) => {
    if (derived) setSwitching(style);
    else void chooseStyle(style.id);
  };

  // Search reflows the grid: cards glide to their new places instead of jumping.
  const grid = useRef<HTMLDivElement | null>(null);
  const flipState = useRef<Flip.FlipState | null>(null);
  const search = (value: string) => {
    if (grid.current && !prefersReducedMotion()) {
      flipState.current = Flip.getState(grid.current.querySelectorAll("[data-style-card]"));
    }
    setQuery(value);
  };
  useLayoutEffect(() => {
    const state = flipState.current;
    flipState.current = null;
    if (!state || !grid.current) return;
    Flip.from(state, {
      targets: grid.current.querySelectorAll("[data-style-card]"),
      duration: DURATION.slow,
      ease: GSAP_EASE_TRAVEL,
      scale: false,
      // Cards moved: the touch screens' "middle of the view" bands must be measured again.
      onComplete: () => ScrollTrigger.refresh(),
      onEnter: (cards) =>
        gsap.fromTo(cards, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: DURATION.base, ease: GSAP_EASE }),
    });
  }, [shown]);

  return (
    <div data-style-scroller className="@container h-full overflow-y-auto px-5 py-6 sm:px-8">
      <div className="flex flex-col gap-6">
        {locked && (
          <p className="flex items-center gap-2 text-sm text-ink-600">
            <Lock className="size-3.5 shrink-0 text-ink-400" aria-hidden />
            {t("styleLocked")}
          </p>
        )}
        {styles.length > 8 && (
          <label className="relative block max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-400" />
            <span className="sr-only">{t("searchStyles")}</span>
            <input
              type="search"
              value={query}
              onChange={(event) => search(event.target.value)}
              placeholder={t("searchStyles")}
              className="h-11 w-full rounded-full bg-white pr-4 pl-10 text-sm text-ink-900 shadow-soft ring-1 ring-ink-900/6 outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-magic-400"
            />
          </label>
        )}
        {derived && (
          <StyleCard
            feature
            label={artworkName ? t("styleFromArtwork", { name: artworkName }) : t("styleFromArtworkAny")}
            description=""
            hint={t("styleFromArtworkHint")}
            eyebrow={
              <>
                <Lock className="size-3" aria-hidden />
                {t("fromDrawing")}
              </>
            }
            images={derivedImages}
            selected
            disabled
          />
        )}
        {derived && !locked && <p className="-mb-2 text-xs font-medium text-ink-500">{t("styleFromArtworkPick")}</p>}
        <div
          ref={grid}
          className={cn(
            "grid gap-x-6 gap-y-8 pt-2",
            // While one look pops out, the others step back.
            "[&:has(>[data-popped=true])>[data-style-card]:not([data-popped=true])]:opacity-45",
            "grid-cols-1 @xl:grid-cols-2 @5xl:grid-cols-3",
          )}
        >
          {shown.map((style, index) => (
            <PresetCard
              key={style.id}
              style={style}
              index={index}
              selected={!derived && style.id === current}
              disabled={locked}
              muted={locked && style.id !== current}
              onSelect={() => pick(style)}
            />
          ))}
        </div>
        {shown.length === 0 && query.trim() && (
          <p className="py-10 text-center text-sm text-ink-500">{t("noStyleMatches")}</p>
        )}
      </div>
      <ConfirmModal
        open={switching !== null}
        onClose={() => setSwitching(null)}
        onConfirm={() => {
          const style = switching;
          setSwitching(null);
          if (style) void chooseStyle(style.id);
        }}
        title={t("switchStyleTitle", { style: switching?.label ?? "" })}
        confirmLabel={t("switchStyleConfirm", { style: switching?.label ?? "" })}
        cancelLabel={t("switchStyleKeep")}
        danger
      >
        <p>{artworkName ? t("switchStyleBody", { name: artworkName }) : t("switchStyleBodyAny")}</p>
        {anyDrawn && <p className="mt-2 text-ink-500">{t("switchStyleUndo")}</p>}
      </ConfirmModal>
    </div>
  );
}
