"use client";

/**
 * What the read-only book preview needs to draw a page: the page's design and the
 * picture bound to it. In the studio both come from the open project; the admin
 * Library has no studio, so it provides them directly. Either way the pages are
 * drawn by the same components (`BookPreview`'s `PreviewSpread`).
 */
import { createContext, useContext, useMemo } from "react";
import type { PageDesign } from "../../core/types";
import { cursorContent } from "../../core/book/bookView";
import { useStudioOptional } from "./StudioContext";

export interface PreviewSource {
  /** The design layer for a page (empty when the page has none). */
  pageDesign: (pageId: string) => PageDesign;
  /** The blob id of a page's current picture, when it has one. */
  illustrationBlobId: (pageId: string) => string | undefined;
}

const PreviewSourceContext = createContext<PreviewSource | null>(null);
export const PreviewSourceProvider = PreviewSourceContext.Provider;

/** The provided source, else the studio's own. Throws when there is neither. */
export function usePreviewSource(): PreviewSource {
  const provided = useContext(PreviewSourceContext);
  const studio = useStudioOptional();
  const project = studio?.project;
  const pageDesign = studio?.pageDesign;
  const derived = useMemo<PreviewSource | null>(
    () =>
      project && pageDesign
        ? {
            pageDesign,
            illustrationBlobId: (pageId) => cursorContent(project.illustrations?.[pageId])?.blobId,
          }
        : null,
    [project, pageDesign],
  );
  const source = provided ?? derived;
  if (!source) throw new Error("usePreviewSource needs a PreviewSourceProvider or the studio");
  return source;
}
