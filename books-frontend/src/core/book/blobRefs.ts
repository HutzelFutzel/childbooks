/**
 * Blob-reference accounting for safe, scoped garbage collection.
 *
 * Generated images are stored as immutable blobs (a fresh id per render). They
 * are referenced from three places:
 *   1. version-tree nodes  — every anchor / illustration version's `blobId`
 *      (NOT project-exclusive: a duplicated book points at the same pictures as
 *       the book it was copied from),
 *   2. Final Design image elements — `PageDesign.images[].blobId` (kind "asset"),
 *      which point at GLOBAL, user-uploaded assets in `settings.assets`,
 *   3. `settings.assets[].blobId` — global uploaded assets, shared across every
 *      project.
 *
 * GC must therefore only ever delete category (1) blobs, and only after
 * confirming that no other book references them (`gcBlobs` in `projectsStore`)
 * and that they are not a global asset. These
 * pure helpers enumerate the reference sets so callers never guess.
 */
import type { Project } from "../types";
import { allVersions } from "../versioning";

/**
 * Every version-tree blob id owned by a project (all anchor image versions +
 * all illustration versions, across the full history — not just the cursors).
 * These are the ONLY blobs a scoped GC may delete, once no other book uses them.
 */
export function collectProjectImageBlobIds(project: Project): Set<string> {
  const ids = new Set<string>();
  for (const image of project.config.artStyle.referenceArt ?? []) {
    ids.add(image.blobId);
  }
  for (const image of project.authoringState?.styleSourceArt ?? []) {
    ids.add(image.blobId);
  }
  const retired = project.authoringState?.retiredArtwork;
  for (const image of [
    ...(retired?.staged ?? []),
    ...(retired?.cast ?? []).flatMap((row) => row.sourceArt),
    ...(retired?.anchors ?? []).flatMap((row) => row.sourceArt),
  ]) {
    ids.add(image.blobId);
  }
  for (const tree of Object.values(project.authoringState?.portraits ?? {})) {
    for (const node of allVersions(tree)) {
      if (node.content.blobId) ids.add(node.content.blobId);
    }
  }
  for (const anchor of project.anchors ?? []) {
    for (const image of anchor.sourceArt ?? []) ids.add(image.blobId);
    if (!anchor.versions) continue;
    for (const n of allVersions(anchor.versions)) {
      if (n.content.blobId) ids.add(n.content.blobId);
      if (n.content.thumbBlobId) ids.add(n.content.thumbBlobId);
    }
  }
  for (const member of project.config.storyBrief?.cast ?? []) {
    for (const image of member.sourceArt ?? []) ids.add(image.blobId);
  }
  for (const tree of Object.values(project.illustrations ?? {})) {
    for (const n of allVersions(tree)) {
      if (n.content.blobId) ids.add(n.content.blobId);
      if (n.content.wrap?.spineBlobId) ids.add(n.content.wrap.spineBlobId);
      if (n.content.wrapBack) {
        ids.add(n.content.wrapBack.blobId);
        ids.add(n.content.wrapBack.spineBlobId);
      }
    }
  }
  // A removed page keeps its picture so it can be put back.
  for (const removed of project.removedPages ?? []) {
    if (!removed.illustration) continue;
    for (const n of allVersions(removed.illustration)) {
      if (n.content.blobId) ids.add(n.content.blobId);
    }
  }
  return ids;
}

/** Global uploaded-asset blob ids referenced by a project's design layer. */
export function collectProjectDesignAssetBlobIds(project: Project): Set<string> {
  const ids = new Set<string>();
  for (const page of Object.values(project.design?.pages ?? {})) {
    for (const img of page.images ?? []) {
      if (img.kind === "asset" && img.blobId) ids.add(img.blobId);
    }
  }
  return ids;
}
