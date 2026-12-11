/**
 * Payload slimming for backend render/generation requests.
 *
 * The backend render pipeline (and the interactive `/ai/*` endpoints) only ever
 * read the ACTIVE version of each artifact — plus an explicit branch point
 * (`fromNodeId`) when one is given — and never the sibling history, the Final
 * Design overlay, the analysis or the share state. Sending the whole project
 * (with 40-deep version trees per page, the design layer, etc.) needlessly
 * bloats every request and, for job documents persisted in Firestore, pushes
 * toward the 1 MB per-document limit.
 *
 * These helpers produce a minimal, correctness-preserving snapshot: version
 * trees are reduced to their cursor lineage (+ requested branch points), the
 * design/analysis/share layers are dropped, and only the illustration trees the
 * request actually targets are kept. The client keeps its full in-memory project
 * and folds returned renders into the complete trees (single writer), so nothing
 * is lost by slimming the wire payload.
 */
import type { Project } from "../types";
import { keepLineages } from "../versioning";

/** A render target: an anchor id or spread id, with an optional branch node. */
export interface RenderTarget {
  id: string;
  nodeId?: string;
}

export interface SlimOptions {
  /** Keep the screenplay (cursor lineage). Needed by illustration rendering. */
  keepScreenplay?: boolean;
  /**
   * Keep anchor image version trees (reduced to cursor lineage). Required for
   * image rendering (anchors are fed in as references). When false, anchors keep
   * their text fields but drop all image versions (text-only endpoints).
   */
  keepAnchorVersions?: boolean;
  /** Extra branch nodes to retain per anchor (implies keepAnchorVersions). */
  anchorTargets?: RenderTarget[];
  /**
   * Illustration trees to retain, by spread id (+ optional branch node). Only
   * these are kept (each reduced to cursor + branch lineage); all others are
   * dropped. Omit to drop every illustration tree.
   */
  illustrationTargets?: RenderTarget[];
  /**
   * Keep the story analysis, minus the story copy it was derived from.
   *
   * Render endpoints have no use for it, but anything reasoning about *where a book
   * is* does: the cast is only "settled" once the story has been read, so an absent
   * analysis is what distinguishes a book with no characters from one whose
   * characters were never looked for. `sourceStoryText` is dropped because it is a
   * second copy of the story and exists only to detect edits.
   */
  keepAnalysis?: boolean;
  /** Keep only the staged guide drawing used to derive an art style before cast exists. */
  keepStyleSourceArt?: boolean;
  /**
   * Keep the cast's photo receipts (timestamps only, never the photo or its
   * storage id). A portrait job needs them to know it draws from photos, and
   * how many; the worker still loads the photos from the backend-only lane.
   */
  keepCastPhotoReceipts?: boolean;
}

/**
 * Return a minimal snapshot of `project` for a backend request. See file header.
 * Always preserves the fields the backend reads: id (quotas), config, and the
 * requested artifacts; always drops design/analysis/share.
 */
export function slimProjectForRender(project: Project, opts: SlimOptions): Project {
  const keepAnchorVersions = opts.keepAnchorVersions || (opts.anchorTargets?.length ?? 0) > 0;
  const anchorNodeById = new Map<string, string[]>();
  for (const t of opts.anchorTargets ?? []) {
    if (t.nodeId) anchorNodeById.set(t.id, [...(anchorNodeById.get(t.id) ?? []), t.nodeId]);
  }

  const anchors = project.anchors?.map((source) => {
    // A worker resolves temporary photos from its backend-only binding table.
    // Never serialize even the UI's short-lived status receipt into a job.
    const { likenessPhoto: _dropPhoto, ...a } = source;
    void _dropPhoto;
    if (!a.versions) return a;
    if (!keepAnchorVersions) {
      const { versions: _drop, ...rest } = a;
      void _drop;
      return rest;
    }
    return { ...a, versions: keepLineages(a.versions, anchorNodeById.get(a.id) ?? []) };
  });

  let illustrations: Project["illustrations"];
  if (opts.illustrationTargets?.length) {
    illustrations = {};
    for (const t of opts.illustrationTargets) {
      const tree = project.illustrations?.[t.id];
      if (tree) illustrations[t.id] = keepLineages(tree, t.nodeId ? [t.nodeId] : []);
    }
  }

  const screenplay =
    opts.keepScreenplay && project.screenplay
      ? keepLineages(project.screenplay, [])
      : undefined;

  const config =
    !opts.keepCastPhotoReceipts && project.config.storyBrief?.cast?.some((member) => member.likenessPhoto)
      ? {
          ...project.config,
          storyBrief: {
            ...project.config.storyBrief,
            cast: project.config.storyBrief.cast.map((member) => {
              const { likenessPhoto: _drop, moreLikenessPhotos: _more, ...rest } = member;
              void _drop;
              void _more;
              return rest;
            }),
          },
        }
      : project.config;

  const analysis =
    opts.keepAnalysis && project.analysis
      ? (() => {
          const { sourceStoryText: _drop, readStoryText: _read, ...rest } = project.analysis;
          void _drop;
          void _read;
          return rest;
        })()
      : undefined;
  const keepStyle = Boolean(opts.keepStyleSourceArt && project.authoringState?.styleSourceArt?.length);
  // The cover's words as the reader chose them: a front-cover render paints them.
  const cover = opts.keepScreenplay ? project.authoringState?.cover : undefined;
  const styleAuthoring =
    keepStyle || cover
      ? {
          version: 1 as const,
          ...(keepStyle
            ? {
                styleSourceArt: project.authoringState!.styleSourceArt,
                ...(project.authoringState!.styleSourceOnly ? { styleSourceOnly: true } : {}),
              }
            : {}),
          ...(cover ? { cover } : {}),
        }
      : undefined;

  return {
    id: project.id,
    title: project.title,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    stage: project.stage,
    furthestStage: project.furthestStage,
    config,
    ...(anchors ? { anchors } : {}),
    ...(screenplay ? { screenplay } : {}),
    ...(illustrations ? { illustrations } : {}),
    ...(analysis ? { analysis } : {}),
    ...(styleAuthoring ? { authoringState: styleAuthoring } : {}),
  };
}
