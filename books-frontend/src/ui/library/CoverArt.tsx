"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Project } from "../../core/types";
import { COVER_FRONT_ID } from "../../core/types";
import { pageTrimInches, type BookSize } from "../../core/config/options";
import type { BlobSize } from "../../core/storage/blobVariants";
import { currentIllustration } from "../../state/ai";
import { CompositedPage, pageDesignHasContent } from "../design/CompositedPage";
import { useBlobUrlState } from "../hooks/useBlobUrl";
import { clothFor } from "./libraryLayout";
import { clothSurface, FoilGlint, LinenCover } from "./LinenCover";

/**
 * True when the book has a cover picture. A designed cover face (title text
 * boxes, shapes) without a picture doesn't count: on a bare board it looks
 * unfinished, so such books get the stamped cloth cover until art exists.
 */
export function hasCoverArt(project: Project): boolean {
  return Boolean(currentIllustration(project, COVER_FRONT_ID)?.blobId);
}

function pictureSize(): BlobSize {
  // Shelf books are ~200–330 CSS px wide: the 400px thumb is crisp on 1x screens only.
  return typeof window !== "undefined" && window.devicePixelRatio > 1.25 ? "web" : "thumb";
}

/**
 * The front board of a shelf book: its real cover (composited exactly as
 * printed when it has a designed face), or the cloth binding with the title
 * stamped in foil when there is no art yet.
 *
 * `onSettled` fires once, when the cover is ready to be seen (or has failed),
 * so the library can hold its entrance until the art is there instead of
 * landing blank books that pop in later.
 */
export function CoverArt({
  project,
  format,
  drawing,
  onSettled,
}: {
  project: Project;
  format: BookSize;
  drawing?: boolean;
  onSettled?: () => void;
}) {
  const blobId = currentIllustration(project, COVER_FRONT_ID)?.blobId;
  const pageDesign = project.design?.pages[COVER_FRONT_ID];
  // The designed face (title, text boxes) is only laid over a real picture.
  const composite = Boolean(blobId) && pageDesignHasContent(pageDesign);
  const tone = clothFor(project.id);
  const [size] = useState(pictureSize);
  const { url, status } = useBlobUrlState(blobId, size);

  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el || !composite) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [composite]);

  const settledRef = useRef(false);
  const settle = () => {
    if (settledRef.current) return;
    settledRef.current = true;
    onSettled?.();
  };

  const failed = status === "missing" || status === "error";
  const pending = Boolean(blobId) && (status === "loading" || status === "idle");

  useEffect(() => {
    if (!blobId) settle();
    else if (failed) settle();
    else if (composite && status === "ready") settle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blobId, composite, failed, status]);

  if (!blobId || failed) {
    return <LinenCover title={project.title} format={format} cloth={tone.cloth} foil={tone.foil} drawing={drawing} />;
  }

  const { widthIn, heightIn } = pageTrimInches(format);

  return (
    <div ref={boxRef} className="relative size-full" style={clothSurface(tone.cloth)}>
      {composite && pageDesign && width > 0 ? (
        <CompositedPage
          pageDesign={pageDesign}
          surfaceWidthPx={width}
          surfaceHeightPx={(width * heightIn) / widthIn}
          illustrationBlobId={blobId}
          illustrationUrl={url}
          illustrationSize={size}
          illustrationFocus={{ x: 0.5, y: 0 }}
        />
      ) : url && !pending ? (
        // eslint-disable-next-line @next/next/no-img-element -- object URL from the blob store
        <img
          src={url}
          alt=""
          decoding="async"
          onLoad={settle}
          onError={settle}
          className="absolute inset-0 size-full object-cover"
          style={{ objectPosition: "50% 0%" }}
        />
      ) : null}
      <FoilGlint />
    </div>
  );
}
