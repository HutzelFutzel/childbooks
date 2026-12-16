/**
 * Bridges UI/stores to the pure core pipelines: reads credentials from the
 * settings store and the selected models from the current project, runs the
 * analysis / image generation, and persists results via the projects store.
 */
import { hasNoPicture } from "../core/book/pagePlan";
import { sceneSignatureOf } from "../core/book/sceneSignature";
import {
  buildIllustrationPrompt,
  chooseImageSize,
} from "../core/pipeline/illustration";
import {
  adoptWrapBack,
  applyIllustrationRender,
  resolveLayoutPlan,
  type IllustrationRunOptions,
} from "../core/pipeline/illustrationRun";
import {
  applyAnchorRender,
  type AnchorRunOptions,
} from "../core/pipeline/anchorRun";
import {
  anchorSignature,
  currentAnchorImage,
  currentReferenceUses,
} from "../core/pipeline/provenance";
import { effectiveAnchorIds } from "../core/book/anchorRefs";
import { staleAnchorIds as staleAnchorIdsForProject } from "../core/book/anchorFreshness";
import { spreadsById } from "../core/book/units";
import { bakedTextOf, coverLinesOf, sameCoverText } from "../core/book/coverLines";
import { reconcileScreenplaySpreadIds } from "../core/book/screenplayReconcile";
import { ProviderError } from "../core/errors";
import type { ResolvedModels } from "../core/models/registry";
import type { ProviderId } from "../core/config/options";
import type { ReferenceImage } from "../core/providers/types";
import type {
  Anchor,
  BakedCoverText,
  IllustrationImage,
  Project,
  ReferenceUse,
  ScreenplaySpread,
} from "../core/types";
import {
  addVersion,
  createVersionTree,
  getCursor,
} from "../core/versioning";
import type { BlobRef, ImageRenderRequest, JobTask } from "../core/jobs/types";
import {
  analyzeStoryRemote,
  anchorDescriptionRemote,
  anchorImageRemote,
  illustrationRemote,
  screenplayRemote,
} from "../platform/aiClient";
import { COVER_BACK_ID, COVER_FRONT_ID } from "../core/types";
import { coverSpread } from "./bookUnits";
import { resolveImageModelClient, resolveModelsClient } from "../platform/aiResolve";
import { deleteLikenessPhoto } from "../platform/likeness";
import { CUSTOMER_IMAGE_TIER, type ImageTier } from "../core/config/modelConfig";
import { capabilitiesFor } from "../core/config/modelCapabilities";
import { mergeImageGenerationHints } from "../core/config/imageGeneration";
import { resolveArtStyle } from "../core/config/artStyles";
import { useProjectsStore } from "./projectsStore";
import { withInventedTitle } from "../ui/guide/bookTitle";
import { useSettingsStore } from "./settingsStore";
import { useAppConfigStore } from "./appConfigStore";

// Re-exported for existing UI imports (moved to the platform-agnostic core).
export { anchorThumbBlobId, currentAnchorImage } from "../core/pipeline/provenance";
export {
  containedAnchorsFor,
  orderAnchorsByDependency,
} from "../core/book/anchorGraph";

/**
 * The provider keys live on the backend, so the client only verifies a provider
 * is configured + available and surfaces a friendly error otherwise.
 */
function requireKey(provider: "openai" | "google"): string {
  const available = useSettingsStore.getState().providerAvailable[provider];
  if (!available) {
    throw new ProviderError(
      "AI generation isn't available right now. It's being set up on the server.",
      { kind: "auth", retryable: false },
    );
  }
  return "";
}

/**
 * The config-resolved models for the configured + available providers. Used to
 * gate the UI and to stamp job payloads; the server re-resolves authoritatively.
 * Throws a friendly auth error when nothing usable is configured.
 */
export function getResolvedModels(tier: ImageTier): ResolvedModels {
  const models = resolveModelsClient(tier);
  if (!models) {
    throw new ProviderError(
      "AI generation isn't available right now. It's being set up on the server.",
      { kind: "auth", retryable: false },
    );
  }
  return models;
}

/** Analyze the current project's story (server-side) and store the anchors. */
export async function analyzeCurrentStory(signal?: AbortSignal): Promise<void> {
  const project = useProjectsStore.getState().current();
  if (!project) throw new Error("No active project.");

  const { summary, title, anchors, model, embeddings } = await analyzeStoryRemote(project, signal);

  await useProjectsStore.getState().setAnalysis(
    {
      summary,
      generatedAt: Date.now(),
      model,
      // Snapshot so Cast can offer re-read only when the story text drifts.
      sourceStoryText: project.config.storyText,
    },
    anchors,
    embeddings,
  );
  if (title?.trim()) {
    await useProjectsStore.getState().patchCurrent((live) => withInventedTitle(live, title));
  }
}

/**
 * Suggest (and store) a visual description for an anchor based on the story
 * (server-side), with other named subjects available for visual consistency.
 */
export async function suggestAnchorDescription(
  anchorId: string,
  signal?: AbortSignal,
): Promise<string> {
  const project = useProjectsStore.getState().current();
  if (!project) throw new Error("No active project.");
  const anchor = project.anchors?.find((a) => a.id === anchorId);
  if (!anchor) throw new Error("Anchor not found.");
  if (!project.config.storyText.trim()) {
    throw new Error("Add your story text first.");
  }

  const description = await anchorDescriptionRemote(project, anchorId, signal);
  await useProjectsStore.getState().updateAnchor(anchorId, { description });
  return description;
}

export interface GenerateAnchorOptions {
  /** Extra revision instruction, e.g. "make her smile". */
  edit?: string;
  /** Branch from this existing version (defaults to the current cursor). */
  fromNodeId?: string;
  /** Use the source version's image as a reference for consistency. */
  useReference?: boolean;
  signal?: AbortSignal;
}

/**
 * Generate (or iterate on) an anchor image. The render runs server-side
 * (`/ai/anchor-image`); the returned render is folded into the anchor's version
 * tree here (single writer).
 */
export async function generateAnchorVersion(
  anchorId: string,
  options: GenerateAnchorOptions = {},
): Promise<void> {
  const project = useProjectsStore.getState().current();
  if (!project) throw new Error("No active project.");
  const anchor = project.anchors?.find((a) => a.id === anchorId);
  if (!anchor) throw new Error("Anchor not found.");
  const resolvedTier = CUSTOMER_IMAGE_TIER;
  const render = await anchorImageRemote(
    project,
    anchorId,
    options as AnchorRunOptions,
    resolvedTier,
  );
  const versions = applyAnchorRender(anchor.versions, render);
  const usedPhotoCreatedAt = render.consumedLikenessCreatedAt;
  await useProjectsStore.getState().patchCurrent((current) => ({
    ...current,
    config:
      usedPhotoCreatedAt !== undefined && current.config.storyBrief?.cast
        ? {
            ...current.config,
            storyBrief: {
              ...current.config.storyBrief,
              cast: current.config.storyBrief.cast.map((member) =>
                member.likenessPhoto?.createdAt === usedPhotoCreatedAt
                  ? { ...member, likenessPhoto: undefined }
                  : member,
              ),
            },
          }
        : current.config,
    anchors: current.anchors?.map((candidate) =>
      candidate.id === anchorId
        ? {
            ...candidate,
            versions,
            ...(usedPhotoCreatedAt !== undefined &&
            candidate.likenessPhoto?.createdAt === usedPhotoCreatedAt
              ? { likenessPhoto: undefined }
              : {}),
          }
        : candidate,
    ),
  }));
  if (usedPhotoCreatedAt !== undefined) {
    void deleteLikenessPhoto({
      projectId: project.id,
      subjectId: anchorId,
      createdAt: usedPhotoCreatedAt,
    }).catch(() => {});
  }
}

export interface GenerateScreenplayOptions {
  /** Refinement instruction applied to the current version. */
  edit?: string;
  signal?: AbortSignal;
}

/**
 * Generate or refine the screenplay. First run creates the version tree; a
 * refinement adds a child version (from the current cursor) and selects it.
 */
export async function generateScreenplayVersion(
  options: GenerateScreenplayOptions = {},
): Promise<void> {
  const project = useProjectsStore.getState().current();
  if (!project) throw new Error("No active project.");

  const tree = project.screenplay;
  const prevDoc = tree ? getCursor(tree).content : undefined;
  const previous = options.edit ? prevDoc : undefined;

  const generated = await screenplayRemote(project, options.edit, previous, options.signal);
  // Preserve spread identity across the regeneration so id-keyed illustrations
  // and page designs stay bound to their page (never orphaned by an edit).
  const doc = reconcileScreenplaySpreadIds(generated, prevDoc);

  const label = options.edit?.trim() || (tree ? "Regenerated" : "Initial");
  const versions = tree
    ? addVersion(tree, doc, { prompt: options.edit, label })
    : createVersionTree(doc, { label });

  await useProjectsStore.getState().setScreenplay(versions);
}

export interface GenerateIllustrationOptions {
  edit?: string;
  /** When intent resolution was ambiguous, the user-selected target anchor id. */
  intentTargetAnchorId?: string;
  fromNodeId?: string;
  /** Reuse the source version's image as a reference (keep composition). */
  useReference?: boolean;
  /** Inpainting mask (transparent hole = region to change). Forces composition ref. */
  mask?: ReferenceImage;
  /** Front cover drawn with its back: paint the whole wraparound (see `IllustrationRunOptions.wrapCanvas`). */
  wrapCanvas?: boolean;
  signal?: AbortSignal;
}

/** Current illustration content for a spread, if any. */
export function currentIllustration(
  project: Project,
  spreadId: string,
): IllustrationImage | null {
  const tree = project.illustrations?.[spreadId];
  return tree ? getCursor(tree).content : null;
}

/**
 * Anchor ids whose generated image used an embedded subject that has since
 * changed, so the user can regenerate them.
 */
export function staleAnchorIds(project: Project): string[] {
  return staleAnchorIdsForProject(project);
}

/** Compare recorded reference uses to current anchors; return the changed ones. */
function changedFromUses(uses: ReferenceUse[], byId: Map<string, Anchor>): Anchor[] {
  const out: Anchor[] = [];
  for (const u of uses) {
    const a = byId.get(u.anchorId);
    if (!a) continue; // deleted anchors can't be named; handled as "removed"
    const versionChanged =
      !u.textOnly && (a.versions?.cursorId ?? undefined) !== u.versionId;
    const textChanged = u.signature !== undefined && u.signature !== anchorSignature(a);
    if (versionChanged || textChanged) out.push(a);
  }
  return out;
}

/** Anchors used by a spread's current illustration whose design has since changed. */
export function changedAnchorsForSpread(project: Project, spreadId: string): Anchor[] {
  const byId = new Map((project.anchors ?? []).map((a) => [a.id, a]));
  const tree = project.illustrations?.[spreadId];
  if (!tree) return [];
  return changedFromUses(getCursor(tree).content.references ?? [], byId);
}

/** Linked anchors used to render this anchor's image whose design has since changed. */
export function changedAnchorsForAnchor(project: Project, anchorId: string): Anchor[] {
  const byId = new Map((project.anchors ?? []).map((a) => [a.id, a]));
  const anchor = byId.get(anchorId);
  if (!anchor?.versions) return [];
  return changedFromUses(getCursor(anchor.versions).content.references ?? [], byId);
}

/** Unique names of changed anchors across the given spreads (for friendly warnings). */
export function changedAnchorNamesForSpreads(
  project: Project,
  spreadIds: string[],
): string[] {
  const names = new Set<string>();
  for (const id of spreadIds) {
    for (const a of changedAnchorsForSpread(project, id)) names.add(a.name);
  }
  return [...names];
}

/** Why a picture no longer matches its page: the people or places in it changed, or its description did. */
export type IllustrationStaleness = "looks" | "scene";

/**
 * Why one spread/cover illustration is out of date, or null when it is not.
 * "looks": a person or place in it changed since it was drawn. "scene": the page's
 * "what's happening" text changed since it was drawn. When both are true the
 * description wins, because a picture of the old moment is not worth keeping.
 */
export function illustrationStaleness(project: Project, spreadId: string): IllustrationStaleness | null {
  const tree = project.illustrations?.[spreadId];
  if (!tree) return null;
  // A page shown without its picture is not waiting on one; the kept picture is only there to be put back.
  const shown = spreadsById(project).get(spreadId);
  if (shown && hasNoPicture(shown)) return null;
  // Pictures drawn before the description was recorded are never flagged for it.
  const drawnFrom = getCursor(tree).content.sceneSignature;
  if (shown && drawnFrom !== undefined && drawnFrom !== sceneSignatureOf(shown.illustration)) return "scene";
  return looksAreStale(project, spreadId) ? "looks" : null;
}

/**
 * Whether one spread/cover illustration is out of date vs current anchors or its description.
 * Prefer this over {@link staleIllustrationSpreadIds} in per-page UI hot paths.
 */
export function isIllustrationStale(project: Project, spreadId: string): boolean {
  return illustrationStaleness(project, spreadId) !== null;
}

function looksAreStale(project: Project, spreadId: string): boolean {
  const tree = project.illustrations?.[spreadId];
  if (!tree) return false;
  // Words painted into a cover that the book no longer says.
  if ((spreadId === COVER_FRONT_ID || spreadId === COVER_BACK_ID) && coverTextDrift(project, spreadId)) return true;
  const byId = new Map((project.anchors ?? []).map((a) => [a.id, a]));
  const content = getCursor(tree).content;
  const used = content.references ?? [];
  if (
    used.some((u) => {
      const a = byId.get(u.anchorId);
      if (!a) return true; // anchor was deleted
      if (!u.textOnly && (a.versions?.cursorId ?? undefined) !== u.versionId) return true;
      // Only compare signatures for records that carry one (back-compat).
      if (u.signature !== undefined && u.signature !== anchorSignature(a)) return true;
      return false;
    })
  ) {
    return true;
  }
  // Anchors were toggled on/off the page since the render: the recorded
  // reference set no longer matches the page's current anchor set.
  const spread = spreadsById(project).get(spreadId);
  if (!spread) return false;
  const current = new Set(
    effectiveAnchorIds(project.anchors, spread).filter((id) => byId.has(id)),
  );
  const recorded = new Set(used.map((u) => u.anchorId).filter((id) => byId.has(id)));
  return current.size !== recorded.size || [...current].some((id) => !recorded.has(id));
}

/**
 * Returns the ids of illustrated spreads whose recorded references no longer
 * match the anchors' current state: the selected image version changed, the
 * descriptive text changed, or the anchor was removed entirely.
 */
export function staleIllustrationSpreadIds(project: Project): string[] {
  const stale: string[] = [];
  for (const spreadId of Object.keys(project.illustrations ?? {})) {
    if (isIllustrationStale(project, spreadId)) stale.push(spreadId);
  }
  return stale;
}

/** The baked-in cover text vs. the current form text, when they differ. */
export interface CoverTextDrift {
  /** What the current artwork actually shows. */
  baked: BakedCoverText;
  /** What the title/subtitle/author fields say now. */
  current: BakedCoverText;
}

/**
 * Detect when a typographic (baked-text) cover's artwork no longer matches the
 * book's current title/subtitle/author — e.g. the user renamed the book after
 * generating the cover, so the drawn title is now wrong. Returns null when the
 * cover isn't baked, hasn't been generated, or is still in sync.
 */
export function coverTextDrift(project: Project, coverId: string): CoverTextDrift | null {
  const tree = project.illustrations?.[coverId];
  if (!tree) return null;
  const content = getCursor(tree).content;
  if (content.textMode !== "in-image" || !content.bakedText) return null;
  const doc = project.screenplay ? getCursor(project.screenplay).content : null;
  const back = doc?.backCover;
  const current: BakedCoverText =
    coverId === COVER_FRONT_ID
      ? bakedTextOf(coverLinesOf(project))
      : { title: back?.title, subtitle: back?.subtitle, author: back?.author };
  const baked = content.bakedText;
  const drifted = !sameCoverText(baked, current);
  return drifted ? { baked, current } : null;
}

/**
 * Generate (or iterate on) the illustration for a screenplay spread. The render
 * runs server-side (`/ai/illustration`); the result is folded into the spread's
 * version tree here (single writer).
 */
export async function generateIllustrationVersion(
  spread: ScreenplaySpread,
  options: GenerateIllustrationOptions = {},
): Promise<void> {
  const project = useProjectsStore.getState().current();
  if (!project) throw new Error("No active project.");
  const resolvedTier = CUSTOMER_IMAGE_TIER;
  const render = await illustrationRemote(
    project,
    spread.id,
    options as IllustrationRunOptions,
    resolvedTier,
  );
  if (!render) return;
  const versions = applyIllustrationRender(project.illustrations?.[spread.id], render);
  await useProjectsStore.getState().setIllustration(spread.id, versions);
}

/**
 * Generate the front cover, then the back cover referencing the freshly
 * rendered front for visual continuity (same setting/palette/lighting), and
 * fold each into its cover's version tree. Two correctly-shaped renders,
 * guaranteed to match — rather than one double-wide canvas cropped in half.
 *
 * Deliberately TWO separate `/ai/illustration` requests (front first, folded
 * in immediately; then back, referencing the front's blob id) rather than one
 * combined backend call: a single request doing both renders sequentially
 * could run past the function's timeout, failing the whole pair with no
 * partial progress (and nothing to show for it). This way the front shows up
 * on canvas the moment it's ready, and each request is bounded to a single
 * render.
 *
 * `onFrontSettled`/`onBackStart` fire right at the front→back handoff, so a
 * caller tracking per-cover busy state (e.g. canvas loading veils) can clear
 * the front's and raise the back's exactly when each is actually in flight,
 * instead of holding both "generating" for the whole pair.
 *
 * Returns false only when generation cannot continue after the front render.
 */
export async function generateCoverWrap(options: {
  onFrontSettled?: () => void;
  onBackStart?: () => void;
} = {}): Promise<boolean> {
  const project = useProjectsStore.getState().current();
  if (!project) throw new Error("No active project.");
  const resolvedTier = CUSTOMER_IMAGE_TIER;
  const doc = project.screenplay ? getCursor(project.screenplay).content : undefined;
  const frontSpec = doc?.frontCover;
  const backSpec = doc?.backCover;
  if (!frontSpec || !backSpec) throw new Error("Both covers must be drafted first.");

  // FRONT — an ordinary front-cover generation, folded into its version tree
  // (and shown on canvas) as soon as it's ready, before the back even starts.
  await generateIllustrationVersion(coverSpread(COVER_FRONT_ID, frontSpec, project), {
    wrapCanvas: project.config.coverWrap !== false,
  });
  options.onFrontSettled?.();

  // BACK — references the front's freshly-saved image (by blob id, since the
  // client never gets the raw pixels back, only a blob id/URL) so it continues
  // the same scene/palette/lighting. Re-read the project first: the front
  // fold above is the single writer of truth for its tree/blob id.
  const afterFront = useProjectsStore.getState().current();
  const frontBlobId = afterFront?.illustrations?.[COVER_FRONT_ID]
    ? getCursor(afterFront.illustrations[COVER_FRONT_ID]).content.blobId
    : undefined;
  if (!afterFront || !frontBlobId) return true; // front didn't render; nothing to continue

  options.onBackStart?.();
  // The front was painted as the whole wraparound: the back is already in it.
  const adopted = adoptWrapBack(afterFront, coverSpread(COVER_BACK_ID, backSpec, afterFront));
  if (adopted) {
    await useProjectsStore.getState().setIllustration(
      COVER_BACK_ID,
      applyIllustrationRender(afterFront.illustrations?.[COVER_BACK_ID], adopted),
    );
    return true;
  }
  const render = await illustrationRemote(
    afterFront,
    COVER_BACK_ID,
    {},
    resolvedTier,
    frontBlobId,
  );
  if (!render) return true;
  const afterBack = useProjectsStore.getState().current() ?? afterFront;
  await useProjectsStore.getState().setIllustration(
    COVER_BACK_ID,
    applyIllustrationRender(afterBack.illustrations?.[COVER_BACK_ID], render),
  );
  return true;
}

/**
 * Build a from-scratch illustration render task for the backend job queue: the
 * spread's anchors (that have an image) become reference blobs, the rest are
 * described in the prompt. Used for bulk "generate all pages" so generation runs
 * server-side and survives a refresh. Throws if no provider is configured.
 */
export function buildIllustrationTask(
  project: Project,
  spread: ScreenplaySpread,
  tier: ImageTier,
): JobTask {
  const imageModel = resolveImageModelClient("pageIllustration", tier);
  if (!imageModel) {
    throw new ProviderError(
      "AI generation isn't available right now. It's being set up on the server.",
      { kind: "auth", retryable: false },
    );
  }
  requireKey(imageModel.provider);

  const byId = new Map((project.anchors ?? []).map((a) => [a.id, a]));
  const anchors = effectiveAnchorIds(project.anchors, spread)
    .map((id) => byId.get(id))
    .filter((a): a is Anchor => Boolean(a));

  const references: BlobRef[] = [];
  const referencedAnchors: Anchor[] = [];
  const describedAnchors: Anchor[] = [];
  for (const a of anchors) {
    const img = currentAnchorImage(a);
    if (img) {
      references.push({
          blobId: img.blobId,
          mimeType: img.mimeType,
          label: a.name,
          role: "subject",
        });
      referencedAnchors.push(a);
    } else {
      describedAnchors.push(a);
    }
  }

  // Art-style example images are selection thumbnails only. Generation uses
  // the detailed text description so subjects and clothes cannot leak from an
  // example image into the book.
  const artStyles = useAppConfigStore.getState().artStyles;

  const appConfig = useAppConfigStore.getState();
  const layoutsConfig = appConfig.layouts;
  const modelCapabilities = appConfig.modelConfig.capabilities;

  // The same plan the interactive path and the design editor use, so a bulk
  // render can't compose its pages differently from a single one.
  const layoutPlan = resolveLayoutPlan(project, spread, layoutsConfig);

  const prompt = buildIllustrationPrompt({
    spread,
    config: project.config,
    referencedAnchors,
    refreshAnchors: [],
    describedAnchors,
    removedAnchors: [],
    hasStyleRef: false,
    hasCompositionRef: false,
    maskMode: false,
    bakeText: spread.bakeText,
    coverTitle: spread.coverTitle,
    coverSubtitle: spread.coverSubtitle,
    coverAuthor: spread.coverAuthor,
    layoutPlan,
    capabilities: capabilitiesFor(imageModel, modelCapabilities),
    prompts: {
      artStyles,
      audience: appConfig.audience,
      ageWriting: appConfig.ageWriting,
      storyCraft: appConfig.storyCraft,
      templates: appConfig.prompts,
    },
  });

  const request: ImageRenderRequest = {
    provider: imageModel.provider,
    model: imageModel.id,
    prompt,
    // Advisory: the worker re-resolves this against the model it actually
    // picks (see `sanitizeImageSize`), so a stale client can't queue a canvas
    // the server-side model won't produce.
    size: chooseImageSize(
      spread.kind,
      project.config,
      layoutPlan,
      capabilitiesFor(imageModel, modelCapabilities),
    ),
    references: references.length ? references : undefined,
    generation:
      layoutPlan?.mode === "inset-art"
        ? mergeImageGenerationHints(
            project.config.artStyle.presetId
              ? resolveArtStyle(
                  project.config.artStyle.presetId,
                  artStyles,
                )?.generationHints
              : undefined,
            layoutsConfig.overrides[layoutPlan.layoutId]?.imageGeneration,
          )
        : undefined,
  };

  return {
    id: spread.id,
    status: "pending",
    request,
    // Provenance captured at BUILD time (what the render actually uses), so a
    // reconcile that happens after further anchor edits doesn't stamp the page
    // with versions it never saw (which would silently skip the stale warning).
    referenceUses: currentReferenceUses(
      project.anchors,
      effectiveAnchorIds(project.anchors, spread),
    ),
  };
}

/** Apply a completed render task's result blob to a spread's illustration tree. */
export async function applyIllustrationResult(
  project: Project,
  spread: ScreenplaySpread,
  result: {
    blobId: string;
    mimeType: string;
    imageTier?: IllustrationImage["imageTier"];
    imageModel?: IllustrationImage["imageModel"];
    generation?: IllustrationImage["generation"];
  },
  prompt: string,
  referenceUses?: ReferenceUse[],
): Promise<void> {
  const content: IllustrationImage = {
    blobId: result.blobId,
    mimeType: result.mimeType,
    references:
      referenceUses ??
      currentReferenceUses(project.anchors, effectiveAnchorIds(project.anchors, spread)),
    textMode: spread.textMode,
    prompt,
    ...(result.imageTier ? { imageTier: result.imageTier } : {}),
    ...(result.imageModel ? { imageModel: result.imageModel } : {}),
    ...(result.generation ? { generation: result.generation } : {}),
  };
  const tree = project.illustrations?.[spread.id];
  const versions = tree
    ? addVersion(tree, content, { parentId: tree.cursorId, prompt, label: "Initial" })
    : createVersionTree(content, { prompt, label: "Initial" });
  await useProjectsStore.getState().setIllustration(spread.id, versions);
}
