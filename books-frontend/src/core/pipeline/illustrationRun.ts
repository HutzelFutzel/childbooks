/**
 * Platform-agnostic illustration orchestration.
 *
 * This is the single source of truth for how a spread's illustration is
 * generated — whole-page generation, edits, mask inpainting, and surgical
 * in-place subject refreshes — including prompt assembly, reference resolution,
 * compositing and version-tree bookkeeping.
 *
 * All side-effecting capabilities (blob IO, compositing, model selection, API
 * keys) are injected via {@link PipelineEnv} so the exact same logic runs on the
 * client (browser canvas + Firestore/Storage blobs) and in the backend worker
 * (sharp + Admin SDK Storage). The function is pure with respect to project
 * state: it reads the passed-in `Project` and returns the new version tree for
 * the caller to persist.
 */
import { ProviderError } from "../errors";
import type { ProviderId } from "../config/options";
import type { ImageActionId } from "../ai/actions";
import type { ResolvedModels } from "../models/registry";
import type { ImageResult, ReferenceImage } from "../providers/types";
import type {
  Anchor,
  BakedCoverText,
  DepictedSubject,
  IllustrationImage,
  ImageRenderRecord,
  Project,
  ReferenceUse,
  ScreenplaySpread,
} from "../types";
import { COVER_BACK_ID, COVER_FRONT_ID } from "../types";

/** True for the front/back cover pseudo-spreads (adds cover-only negatives). */
function isCoverSpread(spread: ScreenplaySpread): boolean {
  return spread.id === COVER_FRONT_ID || spread.id === COVER_BACK_ID;
}
import {
  addVersion,
  createVersionTree,
  DEFAULT_MAX_VERSIONS,
  getCursor,
  pruneVersionTree,
  type VersionTree,
} from "../versioning";
import { mapSettled } from "./concurrency";
import {
  buildAnchorSwapPrompt,
  buildCoverContinuationPrompt,
  buildIllustrationPrompt,
  placeLayoutText,
  buildModifySubjectPrompt,
  buildRemoveRegionPrompt,
  chooseImageSize,
  generateIllustrationImage,
  renderAspect,
} from "./illustration";
import { embeddedPairsAmong } from "../book/anchorGraph";
import { artStyleKey } from "../prompts/style";
import { sceneSignatureOf } from "../book/sceneSignature";
import { buildRenderRecord } from "./imageProvenance";
import { paginate } from "./pagination";
import {
  coverWrapAspect,
  coverWrapLayout,
  paintedSpineIn,
  planCoverWrap,
  wrapLetteringMarks,
  wrapPromptMarks,
  type CoverWrapLayout,
  type CoverWrapPlan,
  type WrapRect,
} from "../print/coverWrap";
import { coverBackText } from "../book/coverConcepts";
import { physicalPageCount } from "../print/pagePlan";
import { bookProductForConfig } from "../book";
import type { CompositionMode, LayoutPlan, PageSide } from "../book/layouts";
import { planPageLayout } from "../book/pageLayout";
import { capabilitiesFor, resolveImageSize, type CapabilityOverrides } from "../config/modelCapabilities";
import {
  generationIntentFor,
  generationTuningFor,
  type GenerationTuningConfig,
} from "../config/generationTuning";
import {
  mergeImageGenerationHints,
  resolveImageGenerationOptions,
  type ResolvedImageGenerationOptions,
} from "../config/imageGeneration";
import { resolveArtStyle } from "../config/artStyles";
import {
  canonicalEditText,
  IntentAmbiguousError,
  isFullyStructured,
  mentionedAnchorIds,
  resolveEditIntent,
  singleSubjectEdit,
  type ResolvedEditOp,
} from "./intentResolve";
import { errorForLog, isAbortError } from "../errors";
import {
  growToMinPartSide,
  locateAndCountSubjects,
  locateEditPart,
  locateEmbeddedObsolete,
  locateSubjects,
  partOnSubject,
  type SubjectBox,
} from "./localize";
import { IN_PLACE_EDIT_FAILED } from "./inPlaceMessage";
import { effectiveAnchorIds } from "../book/anchorRefs";
import { bakedTextOf } from "../book/coverLines";
import { OVERLAY_COVER_NOTE } from "../book/units";
import {
  coverLetteringSafeArea,
  coverMarginPercent,
  judgeLettering,
  readCoverLettering,
  type LetteringBox,
  type LetteringReading,
  type LetteringVerdict,
} from "./coverLettering";
import { heightFractions } from "../book/anchorScale";
import { readPlaceSides, sidesNote, swappedPairs, type PlacedThing } from "./placeSides";
import { asCastSays } from "../book/anchorBeing";
import { cellBox } from "./anchorLayout";
import { anchorSignature, currentAnchorImage, currentReferenceUses } from "./provenance";
import type { PromptContext } from "../prompts/context";
import {
  resolveLayoutComposition,
  resolveTextWidth,
  resolveLayoutQuality,
  type LayoutsConfig,
} from "../config/layouts";
import type { ImageMasksConfig } from "../config/imageMasks";
import {
  effectiveSubjectInset,
  frameInsetFor,
  type FrameInsets,
} from "../book/subjectInset";
import {
  chooseInk,
  PIXEL_GRID_SIZE,
  regionBusyness,
  textRectOnPicture,
  type InkChoice,
  type PixelGrid,
} from "../book/regionAnalysis";
import { slotWantsCalmBand } from "../book/layouts";
import type { NormRect } from "../design";

/** Compositing operations, in base64 terms so core stays Buffer-free. */
export interface CompositeOps {
  /** Paste the edited output back over the original only inside the mask hole. */
  compositeMaskedRegion(input: {
    originalBase64: string;
    originalMime: string;
    editedBase64: string;
    editedMime: string;
    maskBase64: string;
  }): Promise<{ base64: string; mimeType: string }>;
  /** Build an inpainting mask: opaque page with a transparent hole over `box`. */
  buildHoleMask(input: {
    pageBase64: string;
    pageMime: string;
    box: { x: number; y: number; width: number; height: number };
    paddingFrac?: number;
  }): Promise<{ base64: string; mimeType: string }>;
  /**
   * Force a reference sheet's background to pure white by flood-filling inward
   * from the border. Optional: hosts that can't process pixels return the image
   * unchanged, and the sheet is simply used as generated.
   */
  flattenSheetBackground?(input: {
    base64: string;
    mimeType: string;
  }): Promise<{ base64: string; mimeType: string }>;
  /**
   * Crop one normalized cell of a reference sheet to a square thumbnail.
   * Optional; returns null when the host can't crop or the cell is empty.
   */
  cropThumbnail?(input: {
    base64: string;
    mimeType: string;
    box: { x: number; y: number; width: number; height: number };
  }): Promise<{ base64: string; mimeType: string } | null>;
  /**
   * Compose the given characters side by side on one ground line at their true
   * relative heights — a size chart the illustration model can read directly.
   * Optional; returns null when a chart can't be built.
   */
  buildScaleChart?(input: {
    figures: {
      base64: string;
      mimeType: string;
      box: { x: number; y: number; width: number; height: number };
      heightFraction: number;
    }[];
  }): Promise<{ base64: string; mimeType: string } | null>;
  /**
   * Wraparound covers only (`core/print/coverWrap`): a `width`×`height` canvas,
   * blank but for the front cover's `frontSource` pixels pasted at
   * `frontTarget` (both fractions), plus a mask that keeps those pixels
   * (opaque) and lets the rest be painted (transparent). Optional; hosts
   * without `sharp`-style pixel access can't paint a wraparound.
   */
  buildCoverWrapSeed?(input: {
    frontBase64: string;
    frontMime: string;
    width: number;
    height: number;
    frontSource: WrapRect;
    frontTarget: WrapRect;
  }): Promise<{ seedBase64: string; seedMime: string; maskBase64: string; maskMime: string } | null>;
  /** Cut a rectangle (fractions of the image) out of an image. Optional, as above. */
  cropImage?(input: {
    base64: string;
    mimeType: string;
    rect: WrapRect;
  }): Promise<{ base64: string; mimeType: string } | null>;
  /**
   * A small opaque RGB copy of an image (longest side `size`), flattened on
   * white — what the calm-area and ink measurements read. Optional; without it
   * those checks are skipped.
   */
  samplePixels?(input: { base64: string; mimeType: string; size: number }): Promise<PixelGrid | null>;
  /**
   * How much of an image is see-through: the share of all pixels, and of the pixels along its
   * four edges, that are (nearly) transparent. Optional; without it a page asked for as a
   * cutout is taken as the model drew it.
   */
  alphaCoverage?(input: { base64: string; mimeType: string }): Promise<{ clear: number; border: number } | null>;
}

/** Whether a picture really is a cutout: most of its edges and a fair part of it are empty. */
export function isCutout(coverage: { clear: number; border: number } | null): boolean {
  return Boolean(coverage && coverage.clear >= 0.05 && coverage.border >= 0.25);
}

/** Injected capabilities the orchestration needs from its host platform. */
export interface PipelineEnv {
  /** Auto-resolved models for every role. */
  models: ResolvedModels;
  /** Image action currently being rendered by this isolated environment. */
  imageAction: ImageActionId;
  /**
   * Resolve the API key for a provider. Implementations may return "" when the
   * key is injected downstream (e.g. the client talks through an authed proxy),
   * but MUST throw a friendly error when the provider is unavailable.
   */
  apiKeyFor(provider: ProviderId): string;
  /** Read a stored blob as base64, or null when missing. */
  loadBlob(blobId: string): Promise<{ base64: string; mimeType: string } | null>;
  /**
   * Read a short-lived likeness source. Kept separate from normal blobs so
   * browser uploads can never turn into retained project assets by accident.
   */
  loadLikenessPhotoForSubject?(
    projectId: string,
    subjectId: string,
  ): Promise<{ base64: string; mimeType: string; createdAt: number } | null>;
  /** Persist a base64 image and return its new blob id. */
  saveImage(base64: string, mimeType: string): Promise<string>;
  /**
   * Shrink an image that is about to be sent to a model as a REFERENCE (not as
   * a compositing base): resize + re-encode so multi-megabyte stored blobs don't
   * inflate the request payload — oversized payloads are the main cause of
   * stalled provider calls. Optional; identity when the host can't resize.
   * Never applied to images a mask must align to, or to compositing bases.
   */
  downscaleRef?(image: { base64: string; mimeType: string }): Promise<{ base64: string; mimeType: string }>;
  composite: CompositeOps;
  /** Admin-managed prompt overlays (art styles, age writing). */
  prompts?: PromptContext;
  /**
   * Admin corrections to the shipped image-model capability table. Model
   * behaviour changes faster than deploys, so what a model can do is data.
   */
  modelCapabilities?: CapabilityOverrides;
  /** Admin-managed latency and quality policy for image generation. */
  generationTuning?: GenerationTuningConfig;
  /** Admin overlay for layouts (slot treatments, allowed composition modes). */
  layoutsConfig?: LayoutsConfig;
  /**
   * The frame catalog plus how deep each frame cuts into a picture, so pages
   * keep faces clear of it. Optional; without it only the admin margin applies.
   */
  loadFrames?(): Promise<{ masks: ImageMasksConfig; insets: FrameInsets } | null>;
  /**
   * Optional step tagger for cost attribution: wraps an internal pipeline step
   * (e.g. "image", "binding", "localize") so its provider calls are metered
   * under that step while still rolling up into the action's combined cost.
   * Identity (just runs `fn`) when the host doesn't meter per step.
   */
  runStep?<T>(step: string, fn: () => Promise<T>): Promise<T>;
}

export interface IllustrationRunOptions {
  edit?: string;
  /** When intent resolution was ambiguous, the user-selected target anchor id. */
  intentTargetAnchorId?: string;
  fromNodeId?: string;
  /** Reuse the source version's image as a reference (keep composition). */
  useReference?: boolean;
  /** Inpainting mask (transparent hole = region to change). Forces composition ref. */
  mask?: ReferenceImage;
  /**
   * Art-style transfer: re-render this page's current artwork in the book's new
   * style, changing nothing else. Implies a composition reference, sends every
   * subject's (already restyled) sheet, and skips every surgical in-place path —
   * those keep the untouched pixels, which would leave the page half-restyled.
   */
  restyle?: boolean;
  /**
   * The edit is a small change to what is already drawn (a typed "make Arthur's
   * hair yellow"). When it names a subject and the model can change one spot,
   * it is done there or not at all: it never quietly turns into a redraw of the
   * whole picture. Fails with {@link InPlaceEditError} instead.
   */
  inPlaceOnly?: boolean;
  /**
   * The edit compares or places subjects ("make Arthur the same size as
   * Amanda"): no single subject can do it in place, so the page is redrawn
   * from every sheet on it, keeping the scene. Skips edit-intent resolution.
   */
  wholePage?: boolean;
  /**
   * Another page in the same place, sent along so this one draws the place the
   * same way round (`book/leadPages`). Only used on a page drawn from scratch.
   */
  placeFrom?: string;
  /**
   * Front cover drawn together with its back, for a book that wants a
   * wraparound: paint the whole cover (back, spine and front) as one picture,
   * keep the front, and carry the back and the spine as `wrapBack`. Only on a
   * front drawn from scratch; otherwise ignored.
   */
  wrapCanvas?: boolean;
  signal?: AbortSignal;
  /**
   * When the host will stop this render (epoch ms): the worker's own limit for
   * the attempt. A cover that repaints its words plans its paintings inside it,
   * rather than start one the host is about to cut off.
   */
  deadlineAt?: number;
}

/** An edit that had to stay in place could not be done there. */
export class InPlaceEditError extends Error {
  readonly name = "InPlaceEditError";
  /** Why, for logs; the message stays the one the studio recognizes. */
  readonly reason?: string;
  constructor(reason?: string) {
    super(IN_PLACE_EDIT_FAILED);
    this.reason = reason;
  }
}

/**
 * The product of rendering one illustration: the stored blob plus everything
 * needed to record it as a version. Kept separate from the version tree so the
 * heavy render can run anywhere (worker) while the tree is mutated by whoever
 * owns the project state (the client), preserving a single writer.
 */
export interface IllustrationRender {
  blobId: string;
  mimeType: string;
  references: ReferenceUse[];
  prompt: string;
  label: string;
  textMode: IllustrationImage["textMode"];
  /** Cover-only: the exact text baked into the artwork (typographic covers). */
  bakedText?: IllustrationImage["bakedText"];
  /** Cover-only: what the lettering check read (see {@link drawCoverLettering}). */
  lettering?: IllustrationImage["lettering"];
  /** Subjects bound to regions in the rendered image (post-render binding pass). */
  depicted?: DepictedSubject[];
  /** Parent version to branch from (the source node), if any. */
  parentId?: string;
  /** The layout / composition mode this artwork was composed for. */
  layoutId?: string;
  compositionMode?: CompositionMode;
  /** Art style these pixels were drawn in (see `artStyleKey`). */
  artStyleKey?: string;
  /** What the page's "what's happening" text said when these pixels were drawn (see `sceneSignatureOf`). */
  sceneSignature?: string;
  /** Quality tier used for this render (stamped at the host boundary). */
  imageTier?: IllustrationImage["imageTier"];
  /** Concrete model used for this render (stamped at the host boundary). */
  imageModel?: IllustrationImage["imageModel"];
  /** Best-effort output preferences and what the selected model applied. */
  generation?: ResolvedImageGenerationOptions;
  /** Actual number of image references submitted with the primary render. */
  inputReferenceCount?: number;
  /** Provider canvas requested for the primary render. */
  outputSize?: string;
  layoutCheck?: IllustrationImage["layoutCheck"];
  textInk?: IllustrationImage["textInk"];
  /** Look, canvas, options and inputs this picture was drawn from. */
  render?: ImageRenderRecord;
  /** Back cover painted as one wraparound with the front. */
  wrap?: IllustrationImage["wrap"];
  /** Front cover painted as the whole wraparound: the back and spine cut from it. */
  wrapBack?: IllustrationImage["wrapBack"];
}

/** Wrap a render into a (new or extended) version tree. Pure. */
export function applyIllustrationRender(
  tree: VersionTree<IllustrationImage> | undefined,
  render: IllustrationRender,
): VersionTree<IllustrationImage> {
  // Snapshot listeners and eager job watchers can deliver the same completed
  // task independently. A blob is one immutable render, so folding it twice
  // must not manufacture another user-visible version or move the cursor.
  if (tree && Object.values(tree.nodes).some((node) => node.content.blobId === render.blobId)) {
    return tree;
  }
  const content: IllustrationImage = {
    blobId: render.blobId,
    mimeType: render.mimeType,
    references: render.references,
    textMode: render.textMode,
    prompt: render.prompt,
    ...(render.bakedText ? { bakedText: render.bakedText } : {}),
    ...(render.lettering ? { lettering: render.lettering } : {}),
    ...(render.depicted ? { depicted: render.depicted } : {}),
    ...(render.layoutId ? { layoutId: render.layoutId } : {}),
    ...(render.compositionMode ? { compositionMode: render.compositionMode } : {}),
    ...(render.artStyleKey ? { artStyleKey: render.artStyleKey } : {}),
    ...(render.sceneSignature ? { sceneSignature: render.sceneSignature } : {}),
    ...(render.imageTier ? { imageTier: render.imageTier } : {}),
    ...(render.imageModel ? { imageModel: render.imageModel } : {}),
    ...(render.generation ? { generation: render.generation } : {}),
    ...(render.render ? { render: render.render } : {}),
    ...(render.layoutCheck ? { layoutCheck: render.layoutCheck } : {}),
    ...(render.textInk ? { textInk: render.textInk } : {}),
    ...(render.wrap ? { wrap: render.wrap } : {}),
    ...(render.wrapBack ? { wrapBack: render.wrapBack } : {}),
  };
  const next = tree
    ? addVersion(tree, content, { parentId: render.parentId, label: render.label })
    : createVersionTree(content, { label: render.label });
  // Bound history so the persisted project can't grow without limit. Blobs of
  // dropped versions are reclaimed by the scoped blob GC.
  return pruneVersionTree(next, DEFAULT_MAX_VERSIONS);
}

export { IntentAmbiguousError } from "./intentResolve";

/**
 * The physical side a content spread sits on (drives layout-aware composition
 * in the prompt). A double-page spread is "spread"; a single page is left/right
 * by its page number (recto = odd = right). Returns undefined for covers and
 * synthesized spreads not present in the paginated doc, so they skip interior
 * layout guidance.
 */
function bookArtDirection(project: Project): string {
  const tree = project.screenplay;
  if (!tree) return "";
  try {
    return getCursor(tree).content.notes?.trim() ?? "";
  } catch {
    return "";
  }
}

function bookSideLook(project: Project): string {
  const tree = project.screenplay;
  if (!tree) return "";
  try {
    return getCursor(tree).content.sideStory?.look?.trim() ?? "";
  } catch {
    return "";
  }
}

function resolvePageSide(project: Project, spread: ScreenplaySpread): PageSide | undefined {
  if (spread.kind === "spread") return "spread";
  const tree = project.screenplay;
  if (!tree) return undefined;
  try {
    const pages = paginate(getCursor(tree).content).pageMap.get(spread.id);
    if (!pages || pages.length === 0) return undefined;
    return pages[0] % 2 === 1 ? "right" : "left";
  } catch {
    return undefined;
  }
}

/**
 * The layout plan this page's artwork must be composed for — the same plan the
 * design editor lays text out with. Covers are excluded: their composition is
 * driven by the cover spec, not the interior layout.
 */
export function resolveLayoutPlan(
  project: Project,
  spread: ScreenplaySpread,
  layoutsConfig?: LayoutsConfig | null,
): LayoutPlan | undefined {
  if (isCoverSpread(spread)) return undefined;
  const side = resolvePageSide(project, spread);
  if (!side) return undefined;
  try {
    return planPageLayout(project, {
      side,
      textLength: spread.text?.length ?? 0,
      layoutsConfig,
      // A picture-only page is drawn to fill its page, with no band kept calm.
      wordless: !(spread.text ?? "").trim() && !spread.blankCanvas,
    });
  } catch {
    return undefined;
  }
}

/** Resolve style defaults first, then the selected layout's more specific hint. */
function generationHintsFor(
  project: Project,
  layoutPlan: LayoutPlan | undefined,
  env: PipelineEnv,
) {
  // Alpha output is meaningful only when artwork sits on the page as an inset
  // layer. Covers and full-bleed art must remain opaque for print/export.
  if (layoutPlan?.mode !== "inset-art") return {};
  const presetId = project.config.artStyle.presetId;
  return mergeImageGenerationHints(
    presetId
      ? resolveArtStyle(presetId, env.prompts?.artStyles)?.generationHints
      : undefined,
    layoutPlan
      ? env.layoutsConfig?.overrides[layoutPlan.layoutId]?.imageGeneration
      : undefined,
  );
}

/**
 * Best-effort reference downscale through the env's optional hook. Returns the
 * original image when the host can't resize or the hook fails. Only ever used
 * for payload copies (model references / vision inputs) — never for images a
 * mask must align to or for compositing bases.
 */
export async function asRefPayload(
  env: PipelineEnv,
  image: { base64: string; mimeType: string },
): Promise<{ base64: string; mimeType: string }> {
  if (!env.downscaleRef) return image;
  try {
    return await env.downscaleRef(image);
  } catch {
    return image;
  }
}

/** Combine a caller abort with a shorter optional-QC deadline. */
export function signalUntil(
  parent: AbortSignal | undefined,
  deadlineAt: number,
): AbortSignal {
  const remaining = deadlineAt - Date.now();
  if (remaining <= 0) return AbortSignal.abort("Quality-control budget expired");
  const timeout = AbortSignal.timeout(remaining);
  return parent ? AbortSignal.any([parent, timeout]) : timeout;
}

/**
 * A helper call an edit waits on (who the change means, where a subject
 * stands, which part to repaint) answers in seconds. One that has not after
 * this long is not going to, and the provider's own timeout is minutes: the
 * reader would wait all of it for the same failure.
 */
export const HELPER_CALL_MS = 45_000;

function helperSignal(signal: AbortSignal | undefined): AbortSignal {
  return signalUntil(signal, Date.now() + HELPER_CALL_MS);
}

function tunedReferenceLimit(
  env: PipelineEnv,
  imageModel: ResolvedModels["imageModel"],
): number {
  const tuning = generationTuningFor(env.generationTuning, env.imageAction);
  return Math.min(
    capabilitiesFor(imageModel, env.modelCapabilities).inputs.maxReferenceImages,
    tuning.references.maxImages,
  );
}

/**
 * Mask each listed region, regenerate it as matching background (subject erased),
 * and composite back so pixels outside stay identical. Best-effort when
 * strict=false (skip failed regions); aborts on first failure when strict=true.
 */
/** Shared in-place region erasure used by page/anchor repair passes. */
export async function removeRegionsInPlace(args: {
  removals: { name: string; box: SubjectBox }[];
  page: { base64: string; mimeType: string };
  config: Project["config"];
  imageModel: ResolvedModels["imageModel"];
  imageKey: string;
  size: string;
  env: PipelineEnv;
  signal?: AbortSignal;
  step: string;
  strict?: boolean;
  maxRemovals?: number;
  deadlineAt?: number;
  quality?: Parameters<typeof generateIllustrationImage>[0]["quality"];
  retries?: number;
  beforeAttempt?: Parameters<typeof generateIllustrationImage>[0]["beforeAttempt"];
}): Promise<{ base64: string; mimeType: string } | null> {
  const {
    removals,
    page,
    config,
    imageModel,
    imageKey,
    size,
    env,
    signal,
    step,
    strict,
    maxRemovals = removals.length,
    deadlineAt,
    quality = "low",
    retries,
    beforeAttempt,
  } = args;
  if (removals.length === 0) return null;
  const runStep = env.runStep ?? (<T>(_s: string, fn: () => Promise<T>) => fn());
  const supportsMask = capabilitiesFor(
    imageModel,
    env.modelCapabilities,
  ).operations.maskEditing;

  let current = page;
  let removed = 0;
  for (const r of removals.slice(0, maxRemovals)) {
    if (deadlineAt !== undefined && Date.now() >= deadlineAt) break;
    const operationSignal =
      deadlineAt === undefined ? signal : signalUntil(signal, deadlineAt);
    try {
      const mask = await env.composite.buildHoleMask({
        pageBase64: current.base64,
        pageMime: current.mimeType,
        box: r.box,
        paddingFrac: 0.08,
      });
      const result = await runStep(step, () =>
        generateIllustrationImage({
          prompt: buildRemoveRegionPrompt({
            subjectName: r.name,
            config,
            maskMode: supportsMask,
            prompts: env.prompts,
          }),
          size,
          creds: { apiKey: imageKey },
          model: imageModel.id,
          providerId: imageModel.provider,
          references: [
            { base64: current.base64, mimeType: current.mimeType, role: "composition" },
          ],
          mask: supportsMask ? mask : undefined,
          // Small masked region, composited back — low quality is visually
          // equivalent here and roughly halves the per-edit latency.
          quality,
          retries,
          beforeAttempt,
          signal: operationSignal,
        }),
      );
      const composited = await env.composite.compositeMaskedRegion({
        originalBase64: current.base64,
        originalMime: current.mimeType,
        editedBase64: result.base64,
        editedMime: result.mimeType,
        maskBase64: mask.base64,
      });
      if (composited.base64) {
        current = { base64: composited.base64, mimeType: composited.mimeType };
        removed += 1;
      } else if (strict) return null;
    } catch (error) {
      if (signal?.aborted) throw error;
      if (strict) return null;
    }
  }
  return removed > 0 ? current : strict ? null : page;
}

/**
 * Post-render binding + de-duplication pass for a page illustration.
 *
 * One vision call (admin-configurable `bindingPass` model, falling back to the
 * localize/text model) both:
 *   1. Binds each anchor that should appear on the page to its region — recorded
 *      as `depicted` on the version so later edits/removals don't have to
 *      re-derive the mapping by fuzzy text matching; and
 *   2. Detects DUPLICATES — a subject that must appear once but was drawn more
 *      than once (a common failure of cheaper image models, e.g. after an anchor
 *      change) — and removes each extra occurrence in place, filling the vacated
 *      area with matching background, so exactly one instance remains.
 *
 * Best-effort throughout: on any failure it returns the input image unchanged
 * (never blocks the render). Duplicate removal only spends image calls when a
 * duplicate is actually found. Repairs are metered under the "dedupe" step; the
 * binding vision call under "binding".
 *
 * Rectangle-composite repairs run ONLY on OpenAI, whose edits endpoint honors a
 * real inpainting mask. Gemini has no mask support — it regenerates the whole
 * frame, and compositing a rectangle from a misaligned regeneration produces
 * seams worse than the original flaw. On non-OpenAI providers this pass does
 * the (single, cheap) binding vision call and skips all repair image calls,
 * which also removes the main latency tail from "fast" generations.
 */
async function bindAndRepairPage(args: {
  anchors: Anchor[];
  embeddedPairs?: { parent: Anchor; child: Anchor }[];
  image: { base64: string; mimeType: string };
  config: Project["config"];
  imageModel: ResolvedModels["imageModel"];
  imageKey: string;
  size: string;
  env: PipelineEnv;
  signal?: AbortSignal;
}): Promise<{ image: { base64: string; mimeType: string }; depicted: DepictedSubject[] }> {
  const { anchors, embeddedPairs = [], image, config, imageModel, imageKey, size, env, signal } =
    args;
  if (anchors.length === 0) return { image, depicted: [] };
  const actionTuning = generationTuningFor(env.generationTuning, env.imageAction);
  const qc = actionTuning.qualityControl;
  if (!qc.bindingPass || qc.budgetMs === 0) {
    return { image, depicted: [] };
  }
  const deadlineAt = Date.now() + qc.budgetMs;
  let repairAttemptsRemaining = qc.maxImageCalls;
  const claimRepairAttempt = () => {
    if (repairAttemptsRemaining <= 0) return false;
    repairAttemptsRemaining -= 1;
    return true;
  };

  const model = env.models.bindingModel ?? env.models.textModel;
  let bindKey: string;
  try {
    bindKey = env.apiKeyFor(model.provider);
  } catch {
    return { image, depicted: [] };
  }
  const runStep = env.runStep ?? (<T>(_s: string, fn: () => Promise<T>) => fn());
  // Repairing a duplicate subject paints over one region and leaves the rest
  // untouched, which needs the same mask support the surgical edits do.
  const canRepair = capabilitiesFor(
    imageModel,
    env.modelCapabilities,
  ).operations.maskEditing;

  // Vision models only need to LOCATE subjects (normalized boxes), so a
  // downscaled copy keeps the payload small without affecting the result.
  const visionPage = await asRefPayload(env, image);
  let bindings: Awaited<ReturnType<typeof locateAndCountSubjects>>;
  try {
    bindings = await runStep("binding", () =>
      locateAndCountSubjects({
        pageBase64: visionPage.base64,
        pageMime: visionPage.mimeType,
        subjects: anchors.map((a) => ({ id: a.id, name: a.name, description: a.description })),
        creds: { apiKey: bindKey },
        model: model.id,
        providerId: model.provider,
        prompts: env.prompts,
        signal: signalUntil(signal, deadlineAt),
      }),
    );
  } catch (error) {
    if (signal?.aborted) throw error;
    // Visible on purpose: a page saved without positions sends every later
    // in-place edit to look for its subjects again.
    console.warn(
      `[illustration] the subjects on this page could not be located (${anchors.map((a) => a.name).join(", ")}), so it is saved without their positions:`,
      errorForLog(error),
    );
    return { image, depicted: [] };
  }

  const dupes: { name: string; box: SubjectBox }[] = [];
  for (const a of anchors) {
    const b = bindings.get(a.id);
    if (!b) continue;
    for (const box of b.extras) dupes.push({ name: a.name, box });
  }

  let current = image;
  if (
    dupes.length > 0 &&
    canRepair &&
    qc.duplicateRepairLimit > 0 &&
    repairAttemptsRemaining > 0 &&
    Date.now() < deadlineAt
  ) {
    const repairLimit = Math.min(qc.duplicateRepairLimit, repairAttemptsRemaining);
    const repaired = await removeRegionsInPlace({
      removals: dupes,
      page: current,
      config,
      imageModel,
      imageKey,
      size,
      env,
      signal,
      step: "dedupe",
      strict: false,
      maxRemovals: repairLimit,
      deadlineAt,
      quality: qc.repairQuality,
      retries: actionTuning.retries,
      beforeAttempt: claimRepairAttempt,
    });
    if (repaired) current = repaired;
  }

  // Embedded-anchor de-dup: when a child anchor is also on the page inside its
  // parent place/object, erase generic default instances (e.g. a default bed
  // when a specific bed anchor is present). Repair-capable providers only —
  // the detection vision calls are skipped too when we can't act on them.
  if (
    embeddedPairs.length > 0 &&
    canRepair &&
    qc.embeddedRepairLimit > 0 &&
    repairAttemptsRemaining > 0 &&
    Date.now() < deadlineAt
  ) {
    const byParent = new Map<string, { parent: Anchor; children: Anchor[] }>();
    for (const { parent, child } of embeddedPairs) {
      const g = byParent.get(parent.id) ?? { parent, children: [] };
      g.children.push(child);
      byParent.set(parent.id, g);
    }
    const embeddedObsolete: { name: string; box: SubjectBox }[] = [];
    const embeddedPrimary = new Map<string, SubjectBox>();
    const visionCurrent = await asRefPayload(env, current);
    for (const { parent, children } of byParent.values()) {
      if (Date.now() >= deadlineAt) break;
      let found: Awaited<ReturnType<typeof locateEmbeddedObsolete>>;
      try {
        found = await runStep("embedded", () =>
          locateEmbeddedObsolete({
            pageBase64: visionCurrent.base64,
            pageMime: visionCurrent.mimeType,
            parent: { name: parent.name, description: parent.description },
            children: children.map((c) => ({ id: c.id, name: c.name, description: c.description })),
            mode: "scene",
            creds: { apiKey: bindKey },
            model: model.id,
            providerId: model.provider,
            prompts: env.prompts,
            signal: signalUntil(signal, deadlineAt),
          }),
        );
      } catch (error) {
        if (signal?.aborted) throw error;
        break;
      }
      for (const child of children) {
        const b = found.get(child.id);
        if (!b) continue;
        embeddedPrimary.set(child.id, b.primary);
        for (const box of b.obsolete) embeddedObsolete.push({ name: child.name, box });
      }
    }
    if (embeddedObsolete.length > 0 && Date.now() < deadlineAt) {
      const repairLimit = Math.min(qc.embeddedRepairLimit, repairAttemptsRemaining);
      const repaired = await removeRegionsInPlace({
        removals: embeddedObsolete,
        page: current,
        config,
        imageModel,
        imageKey,
        size,
        env,
        signal,
        step: "embedded",
        strict: false,
        maxRemovals: repairLimit,
        deadlineAt,
        quality: qc.repairQuality,
        retries: actionTuning.retries,
        beforeAttempt: claimRepairAttempt,
      });
      if (repaired) current = repaired;
    }
    // Prefer embedded-primary boxes for child anchors when available.
    for (const [childId, box] of embeddedPrimary) {
      const idx = bindings.get(childId);
      if (idx) idx.box = box;
      else {
        const child = anchors.find((a) => a.id === childId);
        if (child) bindings.set(childId, { box, extras: [] });
      }
    }
  }

  const depicted: DepictedSubject[] = [];
  for (const a of anchors) {
    const b = bindings.get(a.id);
    if (b) depicted.push({ anchorId: a.id, box: b.box, brief: a.description, confidence: 1 });
  }
  return { image: current, depicted };
}

/**
 * Remove one or more subjects from an existing page IN PLACE, using the regions
 * recorded for them in the previous version's binding pass. Each region is
 * masked, regenerated as matching background (the subject erased), and
 * composited back so every pixel outside the removed regions stays identical.
 * Used for the system "toggle off anchors" intent, which is a pure removal.
 *
 * Returns the updated image, or null when the regions aren't known or every
 * removal failed — the caller then falls back to a whole-page regeneration that
 * drops the subjects via the prompt.
 */
async function trySurgicalRemoval(args: {
  config: Project["config"];
  removals: { name: string; box: SubjectBox }[];
  page: { base64: string; mimeType: string };
  imageModel: ResolvedModels["imageModel"];
  imageKey: string;
  size: string;
  env: PipelineEnv;
  signal?: AbortSignal;
}): Promise<{ base64: string; mimeType: string } | null> {
  return removeRegionsInPlace({
    removals: args.removals,
    page: args.page,
    config: args.config,
    imageModel: args.imageModel,
    imageKey: args.imageKey,
    size: args.size,
    env: args.env,
    signal: args.signal,
    step: "removal",
    strict: true,
    quality: generationTuningFor(args.env.generationTuning, args.env.imageAction)
      .qualityControl.repairQuality,
    retries: generationTuningFor(args.env.generationTuning, args.env.imageAction).retries,
  });
}

/**
 * Replace one subject region with another anchor's reference design in place.
 */
async function trySurgicalReplaceOne(args: {
  config: Project["config"];
  targetBox: SubjectBox;
  sourceAnchor: Anchor;
  sourceRef: { base64: string; mimeType: string };
  page: { base64: string; mimeType: string };
  imageModel: ResolvedModels["imageModel"];
  imageKey: string;
  size: string;
  env: PipelineEnv;
  signal?: AbortSignal;
}): Promise<{ base64: string; mimeType: string } | null> {
  const { config, targetBox, sourceAnchor, sourceRef, page, imageModel, imageKey, size, env, signal } =
    args;
  const runStep = env.runStep ?? (<T>(_s: string, fn: () => Promise<T>) => fn());
  const supportsMask = capabilitiesFor(
    imageModel,
    env.modelCapabilities,
  ).operations.maskEditing;
  if (tunedReferenceLimit(env, imageModel) < 2) return null;
  try {
    const sourcePayload = await asRefPayload(env, sourceRef);
    const mask = await env.composite.buildHoleMask({
      pageBase64: page.base64,
      pageMime: page.mimeType,
      box: targetBox,
      paddingFrac: 0.12,
    });
    const result = await runStep("subjectEdit", () =>
      generateIllustrationImage({
        prompt: buildAnchorSwapPrompt({
          anchor: sourceAnchor,
          config,
          maskMode: supportsMask,
          prompts: env.prompts,
        }),
        size,
        creds: { apiKey: imageKey },
        model: imageModel.id,
        providerId: imageModel.provider,
        references: [
          { base64: page.base64, mimeType: page.mimeType, role: "composition" },
          { base64: sourcePayload.base64, mimeType: sourcePayload.mimeType, role: "subject", label: sourceAnchor.name },
        ],
        mask: supportsMask ? mask : undefined,
        quality: generationTuningFor(env.generationTuning, env.imageAction)
          .qualityControl.repairQuality,
        retries: generationTuningFor(env.generationTuning, env.imageAction).retries,
        signal,
      }),
    );
    const composited = await env.composite.compositeMaskedRegion({
      originalBase64: page.base64,
      originalMime: page.mimeType,
      editedBase64: result.base64,
      editedMime: result.mimeType,
      maskBase64: mask.base64,
    });
    return composited.base64 ? { base64: composited.base64, mimeType: composited.mimeType } : null;
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}

/**
 * Modify ONE attribute of a subject in place ("make Arthur's hair blue"): mask
 * the subject's recorded region, regenerate only that region with the change
 * applied (the subject's sheet attached for identity), composite back.
 */
async function trySurgicalModifyOne(args: {
  config: Project["config"];
  targetAnchor: Anchor;
  instruction: string;
  targetBox: SubjectBox;
  /** Set when `targetBox` covers only that part of the subject ("hair"). */
  part?: string;
  /** The subject's reference sheet (identity guard); optional. */
  sheetRef: { base64: string; mimeType: string } | null;
  page: { base64: string; mimeType: string };
  imageModel: ResolvedModels["imageModel"];
  imageKey: string;
  size: string;
  env: PipelineEnv;
  signal?: AbortSignal;
}): Promise<{ base64: string; mimeType: string } | null> {
  const { config, targetAnchor, instruction, targetBox, part, sheetRef, page, imageModel, imageKey, size, env, signal } =
    args;
  // A named part gets a hole only a little bigger than itself; a whole subject
  // keeps the wider margin its edges need.
  const paddingFrac = part ? 0.1 : 0.12;
  const runStep = env.runStep ?? (<T>(_s: string, fn: () => Promise<T>) => fn());
  const supportsMask = capabilitiesFor(
    imageModel,
    env.modelCapabilities,
  ).operations.maskEditing;
  try {
    const useSheetRef = Boolean(
      sheetRef && tunedReferenceLimit(env, imageModel) >= 2,
    );
    const sheetPayload =
      useSheetRef && sheetRef ? await asRefPayload(env, sheetRef) : null;
    const mask = await env.composite.buildHoleMask({
      pageBase64: page.base64,
      pageMime: page.mimeType,
      box: targetBox,
      paddingFrac,
    });
    const references: ReferenceImage[] = [
      { base64: page.base64, mimeType: page.mimeType, role: "composition" },
      ...(sheetPayload
        ? [{
            base64: sheetPayload.base64,
            mimeType: sheetPayload.mimeType,
            role: "subject" as const,
            label: targetAnchor.name,
          }]
        : []),
    ];
    const result = await runStep("subjectEdit", () =>
      generateIllustrationImage({
        prompt: buildModifySubjectPrompt({
          anchor: targetAnchor,
          instruction,
          config,
          maskMode: supportsMask,
          hasSheetRef: Boolean(sheetPayload),
          part,
          prompts: env.prompts,
        }),
        size,
        creds: { apiKey: imageKey },
        model: imageModel.id,
        providerId: imageModel.provider,
        references,
        mask: supportsMask ? mask : undefined,
        quality: generationTuningFor(env.generationTuning, env.imageAction)
          .qualityControl.repairQuality,
        retries: generationTuningFor(env.generationTuning, env.imageAction).retries,
        signal,
      }),
    );
    const composited = await env.composite.compositeMaskedRegion({
      originalBase64: page.base64,
      originalMime: page.mimeType,
      editedBase64: result.base64,
      editedMime: result.mimeType,
      maskBase64: mask.base64,
    });
    if (!composited.base64) {
      console.warn("[illustration] in-place change to " + targetAnchor.name + (part ? " (" + part + ")" : "") + " came back empty");
      return null;
    }
    return { base64: composited.base64, mimeType: composited.mimeType };
  } catch (error) {
    if (signal?.aborted) throw error;
    // Falling back is intended, but never silent: this is where an in-place failure comes from.
    console.warn(
      "[illustration] in-place change to " + targetAnchor.name + (part ? " (" + part + ")" : "") + " failed:",
      errorForLog(error),
    );
    return null;
  }
}

/**
 * Update each changed subject IN PLACE on an existing page: locate the subject
 * in the current page, build a tight mask around it, regenerate only that region
 * from the subject's NEW reference, then composite the result back so every
 * pixel outside the region stays byte-identical. Subjects are updated one at a
 * time (threaded through `current`) which keeps the binding unambiguous on
 * providers (OpenAI) that can't label references.
 *
 * Returns the updated image, or null when any step fails for any subject — in
 * which case the caller falls back to a whole-page regeneration.
 */
async function trySurgicalAnchorUpdate(args: {
  config: Project["config"];
  refreshAnchors: Anchor[];
  page: { base64: string; mimeType: string };
  imageModel: ResolvedModels["imageModel"];
  imageKey: string;
  size: string;
  env: PipelineEnv;
  signal?: AbortSignal;
}): Promise<{ base64: string; mimeType: string; appliedIds: string[] } | null> {
  const { refreshAnchors, imageModel, imageKey, size, env, signal } = args;
  const runStep = env.runStep ?? (<T>(_s: string, fn: () => Promise<T>) => fn());

  // Localization runs on the auto-selected (vision-capable) text model.
  const textModel = env.models.textModel;
  let textKey: string;
  try {
    textKey = env.apiKeyFor(textModel.provider);
  } catch {
    return null;
  }
  const supportsMask = capabilitiesFor(
    imageModel,
    env.modelCapabilities,
  ).operations.maskEditing;
  if (tunedReferenceLimit(env, imageModel) < 2) return null;

  // Load the NEW reference image for each changed subject (in parallel).
  type Subject = {
    anchor: Anchor;
    ref: { base64: string; mimeType: string };
  };
  const subjects = (
    await Promise.all(
      refreshAnchors.map(async (anchor): Promise<Subject | null> => {
        const img = currentAnchorImage(anchor);
        const raw = img ? await env.loadBlob(img.blobId) : null;
        const ref = raw ? await asRefPayload(env, raw) : null;
        return ref ? { anchor, ref } : null;
      }),
    )
  ).filter((s): s is Subject => Boolean(s));
  if (subjects.length === 0) return null;

  // ONE combined localization call for all subjects on the original page.
  const boxes = await runStep("localize", () =>
    locateSubjects({
      pageBase64: args.page.base64,
      pageMime: args.page.mimeType,
      subjects: subjects.map((s) => ({
        id: s.anchor.id,
        name: s.anchor.name,
        description: s.anchor.description,
      })),
      creds: { apiKey: textKey },
      model: textModel.id,
      providerId: textModel.provider,
      prompts: env.prompts,
      signal,
    }),
  );

  type Located = Subject & { box: SubjectBox };
  const located: Located[] = subjects
    .map((s) => ({ ...s, box: boxes.get(s.anchor.id) ?? null }))
    .filter((s): s is Located => Boolean(s.box));
  if (located.length === 0) return null;

  // Regenerate each subject's region IN PARALLEL against the original page
  // (disjoint masks), then composite them in afterwards. Lower quality keeps
  // each edit fast — final fidelity of a small region matters less.
  const edits = await mapSettled(
    located,
    async (s) => {
      const mask = await env.composite.buildHoleMask({
        pageBase64: args.page.base64,
        pageMime: args.page.mimeType,
        box: s.box,
        paddingFrac: 0.12,
      });
      const references: ReferenceImage[] = [
        { base64: args.page.base64, mimeType: args.page.mimeType, role: "composition" },
        { base64: s.ref.base64, mimeType: s.ref.mimeType, role: "subject", label: s.anchor.name },
      ];
      const result = await runStep("subjectEdit", () =>
        generateIllustrationImage({
          prompt: buildAnchorSwapPrompt({
            anchor: s.anchor,
            config: args.config,
            maskMode: supportsMask,
            prompts: env.prompts,
          }),
          size,
          creds: { apiKey: imageKey },
          model: imageModel.id,
          providerId: imageModel.provider,
          references,
          // OpenAI constrains the edit to the masked region; Gemini regenerates the
          // full frame and we rely on the composite below to keep the rest intact.
          mask: supportsMask ? mask : undefined,
          quality: generationTuningFor(env.generationTuning, env.imageAction)
            .qualityControl.repairQuality,
          retries: generationTuningFor(env.generationTuning, env.imageAction).retries,
          signal,
        }),
      );
      return { anchorId: s.anchor.id, edited: result, mask };
    },
    {
      concurrency:
        env.generationTuning?.execution.surgicalConcurrency ?? 3,
    },
  );

  // Composite each successful region back onto the original (cheap, sequential)
  // so every pixel outside the edited regions stays byte-identical.
  let current = args.page;
  const appliedIds: string[] = [];
  for (const e of edits) {
    if (e.status !== "fulfilled") continue;
    const { anchorId, edited, mask } = e.value;
    try {
      const composited = await env.composite.compositeMaskedRegion({
        originalBase64: current.base64,
        originalMime: current.mimeType,
        editedBase64: edited.base64,
        editedMime: edited.mimeType,
        maskBase64: mask.base64,
      });
      if (!composited.base64) continue;
      current = { base64: composited.base64, mimeType: composited.mimeType };
      appliedIds.push(anchorId);
    } catch {
      // Skip this subject; it stays stale so the user can retry it.
    }
  }

  return appliedIds.length > 0 ? { ...current, appliedIds } : null;
}

/** Where subjects stand in `page`, asked of the vision model right now. */
async function locateSubjectsNow(args: {
  anchors: Anchor[];
  page: { base64: string; mimeType: string };
  env: PipelineEnv;
  signal?: AbortSignal;
}): Promise<{ located: DepictedSubject[]; failure?: unknown }> {
  const { anchors, page, env, signal } = args;
  if (anchors.length === 0) return { located: [] };
  const model = env.models.bindingModel ?? env.models.textModel;
  let key: string;
  try {
    key = env.apiKeyFor(model.provider);
  } catch (error) {
    return { located: [], failure: error };
  }
  const runStep = env.runStep ?? (<T>(_s: string, fn: () => Promise<T>) => fn());
  try {
    const vision = await asRefPayload(env, page);
    const found = await runStep("binding", () =>
      locateAndCountSubjects({
        pageBase64: vision.base64,
        pageMime: vision.mimeType,
        subjects: anchors.map((a) => ({ id: a.id, name: a.name, description: a.description })),
        creds: { apiKey: key },
        model: model.id,
        providerId: model.provider,
        prompts: env.prompts,
        signal: helperSignal(signal),
      }),
    );
    return {
      located: anchors.flatMap((a) => {
        const b = found.get(a.id);
        return b ? [{ anchorId: a.id, box: b.box, brief: a.description, confidence: 1 }] : [];
      }),
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    console.warn(
      `[illustration] could not locate ${anchors.map((a) => a.name).join(", ")} for an in-place change:`,
      errorForLog(error),
    );
    return { located: [], failure: error };
  }
}

const area = (b: SubjectBox) => b.width * b.height;

/**
 * Narrow a change to the part it is about. "Make Arthur's hair yellow" repaints
 * the hair's box, not Arthur's: everything the box does not cover is left
 * exactly as drawn. When the part can't be told, or it is nearly all of the
 * subject, the subject's own box is used.
 */
async function narrowToPart(args: {
  anchor: Anchor;
  subjectBox: SubjectBox;
  instruction: string;
  page: { base64: string; mimeType: string };
  env: PipelineEnv;
  signal?: AbortSignal;
}): Promise<{ box: SubjectBox; part?: string }> {
  const { anchor, subjectBox, instruction, page, env, signal } = args;
  const whole = { box: subjectBox };
  const model = env.models.bindingModel ?? env.models.textModel;
  let key: string;
  try {
    key = env.apiKeyFor(model.provider);
  } catch {
    return whole;
  }
  const runStep = env.runStep ?? (<T>(_s: string, fn: () => Promise<T>) => fn());
  try {
    const vision = await asRefPayload(env, page);
    const found = await runStep("binding", () =>
      locateEditPart({
        pageBase64: vision.base64,
        pageMime: vision.mimeType,
        name: anchor.name,
        description: anchor.description,
        instruction,
        creds: { apiKey: key },
        model: model.id,
        providerId: model.provider,
        prompts: env.prompts,
        signal: helperSignal(signal),
      }),
    );
    if (!found || !found.part) return whole;
    if (!partOnSubject(subjectBox, found.box)) return whole;
    if (area(found.box) >= area(subjectBox) * 0.85) return whole;
    // A hand is a few percent of a page: give the hole room to be repainted.
    return { box: growToMinPartSide(found.box), part: found.part };
  } catch (error) {
    if (signal?.aborted) throw error;
    console.warn(`[illustration] could not narrow the change to part of ${anchor.name}; changing all of them:`, errorForLog(error));
    return whole;
  }
}

/**
 * Execute a user edit via structured intent resolution + surgical ops. Uses the
 * previous version's binding layer to locate targets by anchor id. Throws
 * {@link IntentAmbiguousError} when the resolver can't pick a unique target.
 * Returns null to fall back to prompt-based whole-page regeneration.
 */
async function tryStructuredEdit(args: {
  project: Project;
  spread: ScreenplaySpread;
  options: IllustrationRunOptions;
  env: PipelineEnv;
  anchors: Anchor[];
  effectiveIds: string[];
  byId: Map<string, Anchor>;
  compositionData: { base64: string; mimeType: string };
  prevDepicted: DepictedSubject[];
  embeddedPairs: { parent: Anchor; child: Anchor }[];
  /** Pre-resolved intent ops (resolution runs once, in renderIllustration). */
  ops: ResolvedEditOp[];
  sourceNodeId?: string;
  imageModel: ResolvedModels["imageModel"];
  imageKey: string;
  signal?: AbortSignal;
}): Promise<IllustrationRender | null> {
  const {
    project,
    spread,
    options,
    env,
    anchors,
    effectiveIds,
    byId,
    compositionData,
    prevDepicted,
    embeddedPairs,
    ops,
    sourceNodeId,
    imageModel,
    imageKey,
    signal,
  } = args;
  const edit = options.edit?.trim();
  if (!edit || !isFullyStructured(ops)) return null;

  const size = chooseImageSize(
    spread.kind,
    project.config,
    null,
    capabilitiesFor(imageModel, env.modelCapabilities),
  );

  let current = compositionData;
  const depictedByAnchor = new Map(
    prevDepicted.filter((d) => d.anchorId).map((d) => [d.anchorId!, d]),
  );
  const opLabels: string[] = [];

  for (const op of ops) {
    if (op.op === "remove" && op.targetAnchorId) {
      const a = byId.get(op.targetAnchorId);
      const d = depictedByAnchor.get(op.targetAnchorId);
      if (!a || !d) return null;
      const removed = await trySurgicalRemoval({
        config: project.config,
        removals: [{ name: a.name, box: d.box }],
        page: current,
        imageModel,
        imageKey,
        size,
        env,
        signal,
      });
      if (!removed) return null;
      current = removed;
      depictedByAnchor.delete(op.targetAnchorId);
      opLabels.push(`removed ${a.name}`);
    } else if (op.op === "refresh" && op.targetAnchorId) {
      const a = byId.get(op.targetAnchorId);
      if (!a) return null;
      const updated = await trySurgicalAnchorUpdate({
        config: project.config,
        refreshAnchors: [a],
        page: current,
        imageModel,
        imageKey,
        size,
        env,
        signal,
      });
      if (!updated) return null;
      current = { base64: updated.base64, mimeType: updated.mimeType };
      opLabels.push(`updated ${a.name}`);
    } else if (op.op === "replace" && op.targetAnchorId && op.sourceAnchorId) {
      const target = byId.get(op.targetAnchorId);
      const source = byId.get(op.sourceAnchorId);
      const d = depictedByAnchor.get(op.targetAnchorId);
      const sourceImg = source ? currentAnchorImage(source) : null;
      const sourceRef = sourceImg ? await env.loadBlob(sourceImg.blobId) : null;
      if (!target || !source || !d || !sourceRef) return null;
      const replaced = await trySurgicalReplaceOne({
        config: project.config,
        targetBox: d.box,
        sourceAnchor: source,
        sourceRef,
        page: current,
        imageModel,
        imageKey,
        size,
        env,
        signal,
      });
      if (!replaced) return null;
      current = replaced;
      opLabels.push(`replaced ${target.name} with ${source.name}`);
    } else if (op.op === "modify" && op.targetAnchorId) {
      const a = byId.get(op.targetAnchorId);
      const d = depictedByAnchor.get(op.targetAnchorId);
      if (!a || !d) return null;
      // Sheet along for identity (best-effort: a missing sheet doesn't block).
      const img = currentAnchorImage(a);
      const raw = img ? await env.loadBlob(img.blobId) : null;
      const sheetRef = raw ? await asRefPayload(env, raw) : null;
      const instruction = op.instruction?.trim() || edit;
      const region = await narrowToPart({
        anchor: a,
        subjectBox: d.box,
        instruction,
        page: current,
        env,
        signal,
      });
      // One more try: a masked edit that came back empty or unusable is often
      // fine the second time, and the alternative is a redraw of the picture. A
      // part that would not take (a hand) is retried over the whole subject,
      // still in place: a wider hole beats an edit that fails outright.
      let modified: { base64: string; mimeType: string } | null = null;
      for (let attempt = 0; attempt < 2 && !modified; attempt++) {
        const widen = attempt > 0 && Boolean(region.part);
        modified = await trySurgicalModifyOne({
          config: project.config,
          targetAnchor: a,
          instruction,
          targetBox: widen ? d.box : region.box,
          part: widen ? undefined : region.part,
          sheetRef,
          page: current,
          imageModel,
          imageKey,
          size,
          env,
          signal,
        });
      }
      if (!modified) return null;
      current = modified;
      opLabels.push(instruction);
    }
  }

  const { image: bound, depicted } = await bindAndRepairPage({
    anchors,
    embeddedPairs,
    image: current,
    config: project.config,
    imageModel,
    imageKey,
    size,
    env,
    signal,
  });
  const blobId = await env.saveImage(bound.base64, bound.mimeType);
  const prompt =
    opLabels.length > 0
      ? `${opLabels.join("; ")} (structured in-place edit).`
      : `${edit} (structured in-place edit).`;
  return {
    blobId,
    mimeType: bound.mimeType,
    references: currentReferenceUses(project.anchors, effectiveIds),
    prompt,
    label: "Edit",
    textMode: spread.textMode,
    depicted,
    parentId: sourceNodeId,
  };
}

/**
 * Render (or iterate on) the illustration for a screenplay spread, feeding the
 * spread's anchors in as reference images for consistency. Does all the heavy
 * work — prompt assembly, reference resolution, model calls, surgical edits and
 * compositing — and stores the result blob, returning a {@link IllustrationRender}
 * for the caller to fold into the project's version tree. Returns null for a
 * placeholder spread.
 */
export async function renderIllustration(
  project: Project,
  spread: ScreenplaySpread,
  options: IllustrationRunOptions,
  env: PipelineEnv,
): Promise<IllustrationRender | null> {
  const render = await renderPage(project, spread, options, env);
  if (!render || render.bakedText || render.textMode !== "in-image") return render;
  // In-place edits keep the painted words as they were, so the record carries over.
  const title = (spread.coverTitle ?? "").trim();
  if (!spread.bakeText || !title) return render;
  return {
    ...render,
    bakedText: bakedTextOf({
      title,
      subtitle: (spread.coverSubtitle ?? "").trim(),
      author: (spread.coverAuthor ?? "").trim(),
    }),
  };
}

async function renderPage(
  project: Project,
  spread: ScreenplaySpread,
  options: IllustrationRunOptions,
  env: PipelineEnv,
): Promise<IllustrationRender | null> {
  if (spread.placeholder || spread.blankCanvas || spread.completion === "text" || spread.completion === "blank") {
    return null;
  }
  const startedAt = Date.now();

  const imageModel = env.models.imageModel;
  const key = env.apiKeyFor(imageModel.provider);
  // Resolved once: every canvas this render asks for, and every in-place path
  // it may take, has to agree about what this model can do.
  const caps = capabilitiesFor(imageModel, env.modelCapabilities);
  const actionTuning = generationTuningFor(env.generationTuning, env.imageAction);
  // In-place rectangle surgery needs a real inpainting mask. Which models offer
  // one is model knowledge, not a provider assumption, so it comes from the
  // capability table; models without it fall through to a whole-page,
  // composition-preserving regeneration.
  // A restyle must repaint every pixel, so the in-place paths are off: they
  // keep everything outside the edited region untouched, which is precisely the
  // artwork that has to change.
  const surgicalCapable = caps.operations.maskEditing && !options.restyle;

  // Resolve the spread's anchors in their declared order, so reference images
  // line up with how they're enumerated in the prompt.
  const byId = new Map((project.anchors ?? []).map((a) => [a.id, a]));
  // Heal any drifted ids by name before resolving, so references aren't dropped.
  const effectiveIds = effectiveAnchorIds(project.anchors, spread);
  // Each character as the cast says it is: the family dog is never aged or sized like a child.
  const anchors = asCastSays(
    effectiveIds.map((id) => byId.get(id)).filter((a): a is Anchor => Boolean(a)),
    project.config,
  )
    // Someone the reader chose not to draw stays out of the picture, even on a
    // page planned before they were left out.
    .filter((a): a is Anchor => Boolean(a) && a!.include !== false)
    // The people come first: when the model takes fewer pictures than the page
    // has subjects, it is a place or a prop that is described, never a hero.
    .sort((a, b) => Number(b.type === "character") - Number(a.type === "character"));
  const embeddedPairs = embeddedPairsAmong(project.anchors ?? [], effectiveIds);

  // For inpainting, the mask must align to the FIRST reference image, so we
  // send only the page image (no anchor references) and rely on prompt-locking.
  const inpaint = Boolean(options.mask);
  // A restyle re-renders the existing artwork, so it always needs it as a base.
  const restyle = Boolean(options.restyle) && !inpaint;

  // A mask implies inpainting the current page, so we always need its image as
  // the final (here, only) composition reference.
  const wantCompositionRef = options.useReference || inpaint || restyle;

  // Load the previous illustration FIRST: its recorded provenance decides which
  // subjects actually changed, which in turn decides which reference sheets are
  // worth sending at all (see the reference assembly below).
  const tree = project.illustrations?.[spread.id];
  const sourceNodeId = options.fromNodeId ?? tree?.cursorId;
  let hasCompositionRef = false;
  let compositionData: { base64: string; mimeType: string } | null = null;
  // The (possibly downscaled) copy sent to the model as the composition ref;
  // appended LAST to the references array after the anchor sheets below.
  let compositionRefPayload: { base64: string; mimeType: string } | null = null;
  let removedAnchors: Anchor[] = [];
  let refreshAnchors: Anchor[] = [];
  let addedAnchors: Anchor[] = [];
  // Every subject whose DESIGN changed since the previous version (superset of
  // refreshAnchors, which additionally excludes subjects the edit text names).
  const changedDesignIds = new Set<string>();
  // Recorded reference uses of the previous version (for honest provenance when
  // only some subjects get updated).
  let prevById = new Map<string, ReferenceUse>();
  // Where each subject was drawn in the previous version (binding pass output),
  // so removals can be done surgically in place instead of a whole-page regen.
  let prevDepicted: DepictedSubject[] = [];
  // Whether the page's subject SET changed (added/removed anchors) since the
  // previous version — surgical in-place updates can't add or remove subjects,
  // so we defer to the whole-page path in that case.
  let structuralChange = false;
  const anchorsWithImage = anchors.filter((a) => Boolean(currentAnchorImage(a)));
  if (wantCompositionRef && tree && sourceNodeId) {
    const src = tree.nodes[sourceNodeId];
    if (src) {
      const data = await env.loadBlob(src.content.blobId);
      if (data) {
        // The model reference can be a downscaled copy, EXCEPT when inpainting:
        // the mask must align pixel-for-pixel to this (first) image. The
        // full-res original is kept separately as the compositing base.
        compositionRefPayload = inpaint ? data : await asRefPayload(env, data);
        compositionData = data;
        hasCompositionRef = true;
        // Subjects present in the previous version but no longer active on this
        // spread must be explicitly removed (they linger in the composition ref).
        const prevRefs = src.content.references ?? [];
        prevById = new Map(prevRefs.map((r) => [r.anchorId, r]));
        prevDepicted = src.content.depicted ?? [];
        removedAnchors = prevRefs
          .map((r) => r.anchorId)
          .filter((id) => !effectiveIds.includes(id))
          .map((id) => byId.get(id))
          .filter((a): a is Anchor => Boolean(a));
        addedAnchors = effectiveIds
          .filter((id) => !prevById.has(id))
          .map((id) => byId.get(id))
          .filter((a): a is Anchor => Boolean(a));
        structuralChange = removedAnchors.length > 0 || addedAnchors.length > 0;
        // Subjects still on the page whose design changed since this version was
        // generated (different image version or edited text). refreshAnchors is
        // derived AFTER intent resolution below, so edit-targeted subjects can
        // be excluded by resolved id instead of fragile substring matching.
        for (const a of anchorsWithImage) {
          const prev = prevById.get(a.id);
          if (!prev) continue; // newly added subject, not a "refresh"
          const versionChanged = (a.versions?.cursorId ?? undefined) !== prev.versionId;
          const textChanged =
            prev.signature !== undefined && prev.signature !== anchorSignature(byId.get(a.id) ?? a);
          if (versionChanged || textChanged) changedDesignIds.add(a.id);
        }
      }
    }
  }

  // ---- Edit-intent resolution (BOTH tiers) ---------------------------------
  // One cheap structured text call identifies WHO the edit refers to — by
  // canonical anchor id, robust to nicknames, pronouns and typos. Its output
  // drives (1) which reference sheets are sent, (2) which subjects the "keep
  // unchanged" clause may lock, (3) a canonical rewrite of the edit for the
  // whole-page prompt, and (4) surgical execution on capable providers.
  // Best-effort: on failure everything falls back to substring heuristics.
  const editText = options.edit?.trim();
  let editOps: ResolvedEditOp[] | null = null;
  if (editText && hasCompositionRef && !inpaint && !options.wholePage) {
    const intentModel = env.models.intentModel ?? env.models.textModel;
    try {
      const intentKey = env.apiKeyFor(intentModel.provider);
      const runIntent = env.runStep ?? (<T>(_s: string, fn: () => Promise<T>) => fn());
      editOps = await runIntent("intent", () =>
        resolveEditIntent({
          userEdit: editText,
          anchors: project.anchors ?? [],
          depicted: prevDepicted,
          pageAnchors: anchors,
          disambiguateTargetId: options.intentTargetAnchorId,
          creds: { apiKey: intentKey },
          model: intentModel.id,
          providerId: intentModel.provider,
          prompts: env.prompts,
          signal: helperSignal(options.signal),
        }),
      );
    } catch (e) {
      if (e instanceof IntentAmbiguousError) throw e;
      if (options.signal?.aborted) throw e;
      // Degrading is intentional (substring heuristics still work), but never
      // silent: a persistent resolver failure (bad model id, quota) would
      // otherwise quietly worsen every edit with no trace to debug from.
      console.warn(
        "[illustration] edit-intent resolution failed; falling back to substring heuristics:",
        errorForLog(e),
      );
      editOps = null;
    }
  }
  // The resolver could not decide, but the sentence names one subject on the
  // page: that is a change to that subject, not to the whole picture.
  if (editText && hasCompositionRef && !inpaint && options.inPlaceOnly) {
    editOps = singleSubjectEdit(editText, editOps, anchors) ?? editOps;
  }
  const editMentions = editOps ? mentionedAnchorIds(editOps) : null;
  const editFullyStructured = editOps ? isFullyStructured(editOps) : false;
  /** Does the edit target/mention this anchor? Resolver id match when
   *  available; substring fallback otherwise (or when a freeform op may hide
   *  an unresolved mention). */
  const editRefersTo = (a: Anchor): boolean => {
    if (!editText) return false;
    if (editMentions?.has(a.id)) return true;
    if (editOps && editFullyStructured) return false; // resolver is authoritative
    return editText.toLowerCase().includes(a.name.toLowerCase());
  };

  // With an edit, changed-design subjects the edit itself targets are NOT
  // auto-refreshed (the edit decides what happens to them).
  refreshAnchors = anchorsWithImage.filter(
    (a) => changedDesignIds.has(a.id) && !editRefersTo(a),
  );

  // Canonical rewrite: when every op resolved cleanly, the whole-page prompt
  // gets a deterministic instruction with proper anchor names — typos and
  // pronouns from the user's text never reach the image model.
  const canonicalEdit = editOps ? canonicalEditText(editOps, project.anchors ?? []) : null;
  const promptEdit = canonicalEdit ?? options.edit;

  // Anchor reference images for consistency (in order); anchors without a
  // generated image are described in the prompt instead. On a composition-
  // preserving regeneration only CHANGED, ADDED, or edit-named subjects get
  // their sheet sent — unchanged subjects are already correct in the
  // composition reference, and re-sending their sheets bloats the payload and
  // invites the model to redraw them. They're locked via a "keep" prompt
  // clause instead (keptAnchors).
  const references: ReferenceImage[] = [];
  const referencedAnchors: Anchor[] = [];
  const describedAnchors: Anchor[] = [];
  const keptAnchors: Anchor[] = [];
  // Art style is supplied through its detailed text description. The uploaded
  // example remains a selection thumbnail only: content-bearing style images
  // can leak their subjects, clothes, and props into generated pages.
  const hasStyleRef = false;
  let hasScaleChart = false;
  if (!inpaint) {
    const availableReferenceSlots = caps.operations.referenceEditing
      ? Math.min(
          caps.inputs.maxReferenceImages,
          Math.max(
            actionTuning.references.maxImages,
            hasCompositionRef ? 1 : 0,
          ),
        )
      : 0;
    const subjectSlotLimit = Math.max(
      0,
      availableReferenceSlots - (hasCompositionRef ? 1 : 0),
    );
    const needsSheet = (a: Anchor): boolean => {
      if (!hasCompositionRef) return true; // fresh render: send everything
      // A restyle redraws the whole picture, so every subject needs its (newly
      // restyled) sheet. Leaving any in `keptAnchors` would emit the "keep
      // exactly as drawn, do not restyle" clause and cancel the transfer.
      if (restyle) return true;
      if (changedDesignIds.has(a.id)) return true;
      if (!prevById.has(a.id)) return true; // newly added subject
      // The edit targets this subject — its sheet keeps it on-model, and it
      // must NOT land in the "keep unchanged" clause (which would contradict
      // the edit instruction).
      return editRefersTo(a);
    };
    const sheetAnchors: Anchor[] = [];
    for (const a of anchors) {
      if (!currentAnchorImage(a)) describedAnchors.push(a);
      else if (needsSheet(a)) sheetAnchors.push(a);
      else keptAnchors.push(a);
    }
    const omittedSheetAnchors = sheetAnchors.splice(subjectSlotLimit);
    describedAnchors.push(...omittedSheetAnchors);
    const anchorData = await Promise.all(
      sheetAnchors.map(async (a) => {
        const img = currentAnchorImage(a);
        const raw = img ? await env.loadBlob(img.blobId) : null;
        if (!raw) return null;
        // Reference-only payload: downscale so 4-6 full-res sheets don't
        // balloon the request into provider-stalling territory. The full-res
        // original is kept alongside it because the size chart crops a single
        // cell out of the sheet and then enlarges it — cropping the already
        // downscaled copy would leave the chart visibly soft.
        return { payload: await asRefPayload(env, raw), raw };
      }),
    );

    // A size chart for the characters on this page, from the sheets we just
    // loaded. Assembled here (not per anchor) because relative height only
    // means anything within one scene's cast, and inserted before the subject
    // sheets so the legend order stays easy to state.
    const fractions = heightFractions(anchors);
    if (
      fractions.size >= 2 &&
      sheetAnchors.length < subjectSlotLimit &&
      env.composite.buildScaleChart
    ) {
      const figures = sheetAnchors
        .map((a, i) => {
          const fraction = fractions.get(a.id);
          const data = anchorData[i];
          const layout = currentAnchorImage(a)?.layout;
          // Needs a recorded grid to know which cell holds the whole body;
          // sheets predating the layout contract sit this one out.
          if (!fraction || !data || !layout) return null;
          return {
            base64: data.raw.base64,
            mimeType: data.raw.mimeType,
            box: cellBox(layout, layout.bodyCell),
            heightFraction: fraction,
          };
        })
        .filter((f): f is NonNullable<typeof f> => f !== null);
      if (figures.length >= 2) {
        try {
          const chart = await env.composite.buildScaleChart({ figures });
          if (chart) {
            references.push({
              base64: chart.base64,
              mimeType: chart.mimeType,
              label: "relative sizes of the characters, drawn on one ground line",
              role: "scale",
            });
            hasScaleChart = true;
          }
        } catch {
          // Best-effort — the prompt still states the proportions in words.
        }
      }
    }

    sheetAnchors.forEach((a, i) => {
      const data = anchorData[i];
      if (data) {
        references.push({
          base64: data.payload.base64,
          mimeType: data.payload.mimeType,
          label: a.name,
          role: "subject",
        });
        referencedAnchors.push(a);
      } else {
        // Sheet expected but the blob is missing — describe it instead.
        describedAnchors.push(a);
      }
    });
  }

  // Append the previous illustration as the FINAL composition reference (or,
  // for inpainting, the only reference — the mask aligns to it).
  if (compositionRefPayload) {
    references.push({
      base64: compositionRefPayload.base64,
      mimeType: compositionRefPayload.mimeType,
      // `composition` tells the model to keep the previous colors — right for an
      // edit, wrong for a restyle, where the rendering is what must change.
      role: restyle ? "restyleBase" : "composition",
    });
  }

  const maskMode = Boolean(options.mask && hasCompositionRef);

  // Pure removal (system "toggle off anchors" intent): the only change is that
  // subjects were dropped, and we know where they sat from the previous
  // version's binding pass. Erase them in place and keep the rest identical —
  // far more reliable than asking a whole-page regen to omit them. Requires the
  // recorded region for EVERY removed subject; otherwise fall through.
  const removalBoxes = removedAnchors
    .map((a) => {
      const d = prevDepicted.find((p) => p.anchorId === a.id);
      return d ? { name: a.name, box: d.box } : null;
    })
    .filter((r): r is { name: string; box: SubjectBox } => Boolean(r));
  const isSurgicalRemoval =
    surgicalCapable &&
    Boolean(options.useReference) &&
    !options.mask &&
    !options.edit?.trim() &&
    hasCompositionRef &&
    Boolean(compositionData) &&
    removedAnchors.length > 0 &&
    addedAnchors.length === 0 &&
    refreshAnchors.length === 0 &&
    removalBoxes.length === removedAnchors.length;
  if (isSurgicalRemoval && compositionData) {
    const removedImg = await trySurgicalRemoval({
      config: project.config,
      removals: removalBoxes,
      page: compositionData,
      imageModel,
      imageKey: key,
      size: chooseImageSize(spread.kind, project.config, null, caps),
      env,
      signal: options.signal,
    });
    if (removedImg) {
      const removedNames = removedAnchors.map((a) => a.name).join(", ");
      const { image: bound, depicted } = await bindAndRepairPage({
        anchors,
        embeddedPairs,
        image: removedImg,
        config: project.config,
        imageModel,
        imageKey: key,
        size: chooseImageSize(spread.kind, project.config, null, caps),
        env,
        signal: options.signal,
      });
      const blobId = await env.saveImage(bound.base64, bound.mimeType);
      return {
        blobId,
        mimeType: bound.mimeType,
        references: currentReferenceUses(project.anchors, effectiveIds),
        prompt: `Removed ${removedNames} in-place (rest of page unchanged).`,
        label: "Update",
        textMode: spread.textMode,
        depicted,
        parentId: sourceNodeId,
      };
    }
  }

  // Plain "update this page" (refresh changed subjects, no manual mask, no text
  // edit): update each changed subject in place via an auto-located masked edit
  // so the rest of the page stays pixel-identical. Falls back to the whole-page
  // regeneration below if localization or any model call fails.
  const isPlainRefresh =
    surgicalCapable &&
    Boolean(options.useReference) &&
    !options.mask &&
    !options.edit?.trim() &&
    hasCompositionRef &&
    Boolean(compositionData) &&
    !structuralChange &&
    refreshAnchors.length > 0;
  if (isPlainRefresh && compositionData) {
    const surgical = await trySurgicalAnchorUpdate({
      config: project.config,
      refreshAnchors,
      page: compositionData,
      imageModel,
      imageKey: key,
      size: chooseImageSize(spread.kind, project.config, null, caps),
      env,
      signal: options.signal,
    });
    if (surgical) {
      const appliedSet = new Set(surgical.appliedIds);
      const appliedNames = refreshAnchors
        .filter((a) => appliedSet.has(a.id))
        .map((a) => a.name);
      const updatePrompt = `Updated ${appliedNames.join(", ")} to their new reference designs (in-place, rest of page unchanged).`;
      // Honest provenance: record applied/stable subjects at their current
      // version, but keep any subject we COULDN'T update at its previously
      // recorded version so the page stays flagged stale and can be retried.
      const refreshIds = new Set(refreshAnchors.map((a) => a.id));
      const refUses: ReferenceUse[] = effectiveIds
        .map((id): ReferenceUse | null => {
          const a = byId.get(id);
          if (!a) return null;
          const missed = refreshIds.has(id) && !appliedSet.has(id);
          if (missed) {
            const prev = prevById.get(id);
            if (prev) return prev;
          }
          return {
            anchorId: id,
            versionId: a.versions?.cursorId,
            signature: anchorSignature(byId.get(a.id) ?? a),
          };
        })
        .filter((u): u is ReferenceUse => Boolean(u));
      const { image: bound, depicted } = await bindAndRepairPage({
        anchors,
        embeddedPairs,
        image: { base64: surgical.base64, mimeType: surgical.mimeType },
        config: project.config,
        imageModel,
        imageKey: key,
        size: chooseImageSize(spread.kind, project.config, null, caps),
        env,
        signal: options.signal,
      });
      const blobId = await env.saveImage(bound.base64, bound.mimeType);
      return {
        blobId,
        mimeType: bound.mimeType,
        references: refUses,
        prompt: updatePrompt,
        label: "Update",
        textMode: spread.textMode,
        depicted,
        parentId: sourceNodeId,
      };
    }
  }

  // Custom user edit: when every op resolved cleanly and the previous version
  // has binding data, execute surgically in place. Falls back to prompt-based
  // regen (with the canonical rewrite) on failure.
  if (
    surgicalCapable &&
    editText &&
    editOps &&
    editFullyStructured &&
    options.useReference &&
    !options.mask &&
    hasCompositionRef &&
    compositionData
  ) {
    // The previous version may not record where its subjects stand (the binding
    // pass is optional). Ask now, for just the subjects this edit touches, so
    // the lack of a record never forces a whole-page redraw.
    let depictedForEdit = prevDepicted;
    const wanted = new Set(
      editOps.filter((o) => o.op !== "refresh" && o.targetAnchorId).map((o) => o.targetAnchorId!),
    );
    const known = new Set(prevDepicted.map((d) => d.anchorId));
    const missing = anchors.filter((a) => wanted.has(a.id) && !known.has(a.id));
    if (missing.length > 0) {
      const { located, failure } = await locateSubjectsNow({
        anchors: missing,
        page: compositionData,
        env,
        signal: options.signal,
      });
      depictedForEdit = [...prevDepicted, ...located];
      const lost = missing.filter((a) => !located.some((d) => d.anchorId === a.id));
      // Nothing to change in place without knowing where they are: stop now,
      // before any picture is paid for.
      if (lost.length > 0 && options.inPlaceOnly) {
        const names = lost.map((a) => a.name).join(", ");
        // The look itself failed (most often its deadline), which says nothing
        // about the picture: fail as what it was, so the edit is retried and the
        // reader isn't told the person is missing from the page.
        if (failure) {
          const ranOut =
            failure instanceof ProviderError
              ? failure.kind === "aborted" || failure.kind === "timeout"
              : isAbortError(failure);
          throw ranOut
            ? new ProviderError(`Could not check where ${names} stand on the page in time.`, {
                kind: "timeout",
                cause: failure,
                details: errorForLog(failure),
              })
            : failure;
        }
        const reason = `could not find ${names} on the page`;
        console.warn(`[illustration] in-place change stopped: ${reason}`);
        throw new InPlaceEditError(reason);
      }
    }
    const structured = await tryStructuredEdit({
      project,
      spread,
      options,
      env,
      anchors,
      effectiveIds,
      byId,
      compositionData,
      prevDepicted: depictedForEdit,
      embeddedPairs,
      ops: editOps,
      sourceNodeId,
      imageModel,
      imageKey: key,
      signal: options.signal,
    });
    if (structured) return structured;
    // The model can change one spot and the edit names a subject, yet the spot
    // could not be changed. Redrawing the whole picture would alter what the
    // reader never asked to touch, so say so instead.
    if (options.inPlaceOnly) {
      console.warn("[illustration] in-place change stopped: the change could not be made in place");
      throw new InPlaceEditError("the change could not be made in place");
    }
  }

  const configuredReferenceLimit = Math.min(
    caps.inputs.maxReferenceImages,
    actionTuning.references.maxImages,
  );
  const compositionCandidate = references.find(
    (reference) =>
      reference.role === "composition" || reference.role === "restyleBase",
  );
  const effectiveReferenceLimit = caps.operations.referenceEditing
    ? Math.min(
        caps.inputs.maxReferenceImages,
        Math.max(configuredReferenceLimit, compositionCandidate ? 1 : 0),
      )
    : 0;
  const compositionReference =
    effectiveReferenceLimit > 0 ? compositionCandidate : undefined;
  const subjectCapacity = Math.max(
    0,
    effectiveReferenceLimit - (compositionReference ? 1 : 0),
  );
  const subjectReferences = references.filter(
    (reference) => reference.role === "subject",
  );
  const selectedSubjectReferences = subjectReferences.slice(0, subjectCapacity);
  const selectedReferencedAnchors = referencedAnchors.slice(
    0,
    selectedSubjectReferences.length,
  );
  const droppedReferencedAnchors = referencedAnchors.slice(
    selectedReferencedAnchors.length,
  );
  for (const anchor of droppedReferencedAnchors) {
    if (!describedAnchors.some((described) => described.id === anchor.id)) {
      describedAnchors.push(anchor);
    }
  }
  referencedAnchors.splice(0, referencedAnchors.length, ...selectedReferencedAnchors);
  const selectedAnchorIds = new Set(selectedReferencedAnchors.map((anchor) => anchor.id));
  refreshAnchors = refreshAnchors.filter((anchor) => selectedAnchorIds.has(anchor.id));

  const remainingAfterSubjects =
    subjectCapacity - selectedSubjectReferences.length;
  const scaleReference = references.find((reference) => reference.role === "scale");
  const selectedScaleReference =
    scaleReference && remainingAfterSubjects > 0 ? scaleReference : undefined;
  hasScaleChart = Boolean(selectedScaleReference);
  // A page drawn from scratch in a place with a fixed layout takes the place
  // from a page already drawn there, when there is a free slot for it.
  const heldPlaces =
    !compositionReference && !maskMode && !restyle && !isCoverSpread(spread)
      ? referencedAnchors.filter((a) => a.type === "place" && currentAnchorImage(a)?.layout?.setViews)
      : [];
  let placePage: ReferenceImage | undefined;
  const leadTree = options.placeFrom && options.placeFrom !== spread.id ? project.illustrations?.[options.placeFrom] : undefined;
  const lead = leadTree?.nodes[leadTree.cursorId]?.content;
  if (lead && heldPlaces.length > 0 && remainingAfterSubjects - (selectedScaleReference ? 1 : 0) > 0) {
    const raw = await env.loadBlob(lead.blobId).catch(() => null);
    if (raw) {
      const payload = await asRefPayload(env, raw);
      placePage = { base64: payload.base64, mimeType: payload.mimeType, label: heldPlaces[0]!.name, role: "placePage" };
    }
  }
  const finalReferences: ReferenceImage[] = [
    ...(selectedScaleReference ? [selectedScaleReference] : []),
    ...selectedSubjectReferences,
    ...(placePage ? [placePage] : []),
    ...(compositionReference ? [compositionReference] : []),
  ];
  references.splice(0, references.length, ...finalReferences);
  const hasSubmittedComposition = Boolean(compositionReference);
  const submittedMaskMode = maskMode && hasSubmittedComposition;
  if (!hasSubmittedComposition && keptAnchors.length > 0) {
    for (const anchor of keptAnchors) {
      if (!describedAnchors.some((described) => described.id === anchor.id)) {
        describedAnchors.push(anchor);
      }
    }
    keptAnchors.splice(0, keptAnchors.length);
  }

  const layoutPlan = resolveLayoutPlan(project, spread, env.layoutsConfig);
  const generation = resolveImageGenerationOptions(
    caps,
    mergeImageGenerationHints(
      generationHintsFor(project, layoutPlan, env),
      generationIntentFor(actionTuning),
    ),
  );

  const isCover = isCoverSpread(spread);
  const composition = resolveLayoutComposition(env.layoutsConfig);
  const quality = resolveLayoutQuality(env.layoutsConfig);
  // Covers stay unframed, so only trimming eats into them.
  const frames = isCover ? null : await (env.loadFrames?.() ?? Promise.resolve(null)).catch(() => null);
  const subjectInset = effectiveSubjectInset(
    composition,
    frames ? frameInsetFor(frames.masks, frames.insets, project.design?.defaultImageMaskId) : 0,
  );
  // Only a freshly composed full-bleed page can be held to its calm area: a
  // preserved composition keeps whatever it had, and covers place their own words.
  const calmSlots =
    layoutPlan?.mode === "full-bleed" && !isCover && !maskMode && !restyle && !hasSubmittedComposition
      ? layoutPlan.slots.filter(slotWantsCalmBand)
      : [];
  // Ink is read where the words will sit on the picture: the text box is a
  // share of its slot, and the picture is drawn a little smaller than the page.
  const inkSlots: { id: string; pageRect: NormRect }[] =
    layoutPlan?.mode === "full-bleed" && !isCover
      ? layoutPlan.slots.flatMap((s) => {
          if (s.role !== "text") return [];
          const rect = textRectOnPicture(s.pageRect, {
            pictureScale: composition.pictureScale,
            widthShare: resolveTextWidth(env.layoutsConfig, layoutPlan.layoutId),
          });
          return rect ? [{ id: s.id, pageRect: rect }] : [];
        })
      : [];

  const coverSafe = coverLetteringSafeArea(project.config);
  // A front drawn with its back, for a book that wants a wraparound: the whole
  // cover is painted as one picture and the front cut out of it.
  const wrap =
    options.wrapCanvas &&
    spread.id === COVER_FRONT_ID &&
    project.config.coverWrap !== false &&
    !hasCompositionRef &&
    !options.mask &&
    env.composite.cropImage
      ? frontWrapCanvas(project, spread, caps, coverSafe)
      : null;
  const promptFor = (
    bake: boolean,
    calm?: { overshoot: number; retry: boolean },
    letteringProblems?: string[],
  ) => withLetteringNote(buildIllustrationPrompt({
    // A cover drawn without its words (the way out of a failed lettering) must
    // not be told the typography is part of the art: its words go on as text.
    spread: bake || !spread.bakeText ? spread : { ...spread, layoutNote: OVERLAY_COVER_NOTE },
    coverMarginPercent: coverMarginPercent(coverSafe),
    config: project.config,
    referencedAnchors,
    refreshAnchors,
    // Only meaningful on composition-preserving regens (the base image lacks
    // them); a fresh render already features every active subject.
    addedAnchors: hasCompositionRef ? addedAnchors : [],
    keptAnchors,
    embeddedPairs,
    describedAnchors,
    removedAnchors,
    offstageAnchors: (spread.offstageIds ?? []).flatMap((id) => (project.anchors ?? []).filter((a) => a.id === id)),
    hasStyleRef,
    hasScaleChart,
    placePageNames: placePage ? [heldPlaces[0]!.name] : [],
    hasCompositionRef: hasSubmittedComposition,
    maskMode: submittedMaskMode,
    restyle,
    // Cover-only: bake the title/subtitle/author typography into the artwork.
    bakeText: bake,
    coverTitle: spread.coverTitle,
    coverSubtitle: spread.coverSubtitle,
    coverAuthor: spread.coverAuthor,
    isCover: isCoverSpread(spread),
    // Canonical rewrite when intent resolved cleanly (proper anchor names,
    // typos corrected); the user's raw text otherwise.
    edit: promptEdit,
    prompts: env.prompts,
    // Where the text sits on this page — the prompt's composition instructions
    // are compiled from this plan (grid fraction on overlay layouts).
    layoutPlan,
    capabilities: caps,
    transparentBackground:
      generation.applied.background === "transparent",
    subjectInset,
    calmOvershoot: calm?.overshoot ?? composition.calmOvershoot,
    calmRetry: calm?.retry ?? false,
    artDirection: bookArtDirection(project),
    sideLook: bookSideLook(project),
    // Only a place whose sheet draws the fixed set views can be asked for one.
    setViewPlaces: referencedAnchors.filter((a) => a.type === "place" && currentAnchorImage(a)?.layout?.setViews),
    wrap: wrap?.marks ?? null,
  }), letteringProblems, wrap?.marks.words);

  const runStep = env.runStep ?? (<T>(_s: string, fn: () => Promise<T>) => fn());
  const submittedReferences =
    caps.operations.referenceEditing && references.length ? references : undefined;
  const outputSize = chooseImageSize(spread.kind, project.config, layoutPlan, caps);
  // Each wraparound painting, by the front cut from it.
  const wrapPaintings = new Map<string, { base64: string; mimeType: string }>();
  const callImageModel = async (prompt: string, bake: boolean) => {
    if (!wrap) return callCanvas(prompt, bake, outputSize);
    const painting = await callCanvas(prompt, bake, wrap.size);
    const cut = await env.composite.cropImage!({ ...painting, rect: wrap.plan.frontPicture });
    if (!cut) throw new Error("Could not cut the front cover out of the wraparound.");
    wrapPaintings.set(cut.base64, painting);
    return { ...painting, base64: cut.base64, mimeType: cut.mimeType };
  };
  const callCanvas = (prompt: string, bake: boolean, size: string) =>
    withImageCallTimeout(options.signal, (signal) => generateIllustrationImage({
      prompt,
      size,
      creds: { apiKey: key },
      model: imageModel.id,
      providerId: imageModel.provider,
      references: submittedReferences,
      mask: submittedMaskMode ? options.mask : undefined,
      quality: generation.applied.quality,
      output:
        generation.applied.background ||
        generation.applied.format ||
        generation.applied.outputCompression !== undefined
          ? {
              background: generation.applied.background,
              format: generation.applied.format,
              compression: generation.applied.outputCompression,
            }
          : undefined,
      retries: actionTuning.retries,
      allowText: bake,
      signal,
    }));
  let lastDrawMs = 0;
  const timedImage = async (prompt: string, bake: boolean) => {
    const drawStarted = Date.now();
    try {
      return await callImageModel(prompt, bake);
    } finally {
      lastDrawMs = Date.now() - drawStarted;
    }
  };
  const draw = (prompt: string, bake: boolean, step = "image") =>
    runStep(step, () => timedImage(prompt, bake));
  const lettered = await drawCoverLettering({
    spread,
    safe: coverSafe,
    startedAt,
    deadlineMs: letteringDeadlineMs(options.deadlineAt, startedAt),
    // A masked touch-up keeps the painted words outside the mask as they were.
    check: !maskMode,
    draw: async (bake, attempt) => {
      const prompt = promptFor(bake, undefined, attempt.problems);
      // The first drawing is the work the reader asked for; every redraw after
      // a failed reading is ours (see NON_BILLABLE_GENERATION_STEPS).
      return { prompt, image: await draw(prompt, bake, attempt.number > 1 ? "letteringRetry" : "image") };
    },
    read: spread.bakeText ? letteringReader(env, options.signal) : null,
  });
  let { prompt, image: result } = lettered;

  // A page asked for as a cutout has to come back as one. The model is only asked, so look: when
  // it painted a backdrop anyway, draw it once more (ours to pay), and if that fails too, say what
  // the picture really is, so the page is framed like any other picture instead of passing as a cutout.
  let cutoutLost = false;
  if (generation.applied.background === "transparent" && !maskMode && env.composite.alphaCoverage) {
    const measure = (image: { base64: string; mimeType: string }) =>
      env.composite.alphaCoverage!(image).catch(() => null);
    const first = await measure(result);
    // An unreadable picture is left as drawn; only a measured backdrop counts as lost.
    if (first && !isCutout(first)) {
      const fitsDeadline =
        !options.signal?.aborted && Date.now() - startedAt + lastDrawMs * 1.2 < LETTERING_DEADLINE_MS;
      let cutout = false;
      if (fitsDeadline) {
        try {
          const retryPrompt = `${promptFor(false)}\n\nThe last attempt at this page painted a background. This time the picture is only the characters and the objects and scenery features that matter to the moment, drawn as one isolated group on an empty, fully transparent canvas with no backdrop behind them.`;
          const again = await runStep("cutoutRetry", () => timedImage(retryPrompt, false));
          const second = await measure(again);
          if (isCutout(second)) {
            prompt = retryPrompt;
            result = again;
            cutout = true;
          }
        } catch (error) {
          if (options.signal?.aborted) throw error;
        }
      }
      cutoutLost = !cutout;
    }
  }

  // A place must not come out the wrong way round. Compare the page with its
  // lead (or, for the lead itself, with the place's sheet); when things changed
  // sides, draw it once more (ours to pay) and keep the better of the two.
  const heldPlace = generation.applied.background === "transparent" || spread.view === "above" ? undefined : heldPlaces[0];
  const sidesReference = heldPlace
    ? (placePage ?? references.find((r) => r.role === "subject" && r.label === heldPlace.name))
    : undefined;
  const sidesReader = heldPlace && sidesReference ? placeSidesReader(env, options.signal) : null;
  if (heldPlace && sidesReference && sidesReader) {
    const swapped = async (image: { base64: string; mimeType: string }) => {
      const things = await sidesReader({
        place: heldPlace.name,
        layout: placeLayoutText(heldPlace.description),
        reference: sidesReference,
        isSheet: sidesReference.role !== "placePage",
        page: image,
      });
      return things ? swappedPairs(things) : [];
    };
    const wrong = await swapped(result);
    const fitsDeadline =
      !options.signal?.aborted && Date.now() - startedAt + lastDrawMs * 1.2 < LETTERING_DEADLINE_MS;
    if (wrong.length > 0) {
      console.warn("[illustration] a place came out the wrong way round", spread.id, JSON.stringify(wrong), fitsDeadline ? "redrawing" : "no time to redraw");
    }
    if (wrong.length > 0 && fitsDeadline) {
      try {
        const retryPrompt = `${promptFor(false)}\n\n${sidesNote(heldPlace.name, wrong)}`;
        const again = await runStep("sidesRetry", () => timedImage(retryPrompt, false));
        const still = await swapped(again);
        if (still.length < wrong.length) {
          prompt = retryPrompt;
          result = again;
        }
        console.warn("[illustration] side check after the redraw", spread.id, JSON.stringify(still));
      } catch (error) {
        if (options.signal?.aborted) throw error;
      }
    }
  }

  const sample = (image: { base64: string; mimeType: string }) =>
    env.composite.samplePixels
      ? env.composite
          .samplePixels({ ...image, size: PIXEL_GRID_SIZE })
          .catch(() => null)
      : Promise.resolve(null);
  let layoutCheck: IllustrationImage["layoutCheck"];
  if (calmSlots.length > 0 && quality.onFail !== "ignore" && env.composite.samplePixels) {
    const calm = await holdCalmArea({
      first: { prompt, image: result },
      calmRects: calmSlots.map((s) => s.pageRect),
      threshold: quality.maxTextRegionBusyness,
      onFail: quality.onFail,
      sample,
      // The redraw is the pipeline correcting its own output: metered under
      // its own step, never charged to the reader, and part of the full cost
      // the price window averages.
      redraw: async () => {
        const retryPrompt = promptFor(false, {
          overshoot: composition.retryCalmOvershoot,
          retry: true,
        });
        return { prompt: retryPrompt, image: await runStep("layoutRetry", () => timedImage(retryPrompt, false)) };
      },
      fitsDeadline: () =>
        !options.signal?.aborted &&
        Date.now() - startedAt + lastDrawMs * 1.2 < LETTERING_DEADLINE_MS,
    });
    prompt = calm.prompt;
    result = calm.image;
    layoutCheck = calm.check;
  }

  // For masked touch-ups, paste the edited output back over the original only
  // inside the painted region so everything outside it stays pixel-identical.
  let finalBase64 = result.base64;
  let finalMime = result.mimeType;
  if (maskMode && options.mask && compositionData) {
    try {
      const composited = await env.composite.compositeMaskedRegion({
        originalBase64: compositionData.base64,
        originalMime: compositionData.mimeType,
        editedBase64: result.base64,
        editedMime: result.mimeType,
        maskBase64: options.mask.base64,
      });
      if (composited.base64) {
        finalBase64 = composited.base64;
        finalMime = composited.mimeType;
      }
    } catch {
      // Fall back to the raw model output if compositing fails.
    }
  }

  // Version label shows the canonical form so the user can see how their edit
  // was understood (e.g. "make Arthur's hair blue" for "make athrurs hair blue").
  const label = restyle ? "New style" : promptEdit?.trim() || (tree ? "Variation" : "Initial");
  // Binding and repair only polish a picture that is already drawn. When the
  // task runs out of time (or the check itself falls over) inside them, the
  // drawn page is kept — a finished, paid-for render must never be thrown away
  // by an optional step that came after it.
  const drawnPage = { base64: finalBase64, mimeType: finalMime };
  let bound: { base64: string; mimeType: string } = drawnPage;
  let depicted: DepictedSubject[] = [];
  try {
    ({ image: bound, depicted } = await bindAndRepairPage({
      anchors,
      embeddedPairs,
      image: drawnPage,
      config: project.config,
      imageModel,
      imageKey: key,
      size: outputSize,
      env,
      signal: options.signal,
    }));
  } catch (error) {
    console.warn("[illustration] binding pass failed; keeping the drawn page", String(error));
  }
  const textInk = inkSlots.length > 0 ? measureTextInk(await sample(bound), inkSlots) : undefined;
  const blobId = await env.saveImage(bound.base64, bound.mimeType);
  // The back and the spine of the same painting, for the back cover to take.
  let wrapBack: IllustrationImage["wrapBack"];
  const painting = wrap ? wrapPaintings.get(result.base64) : undefined;
  if (wrap && painting) {
    try {
      wrapBack = await cutWrapBack(env, painting, wrap.plan, letteringReader(env, options.signal));
    } catch (error) {
      if (options.signal?.aborted) throw error;
      console.warn("[illustration] could not cut the back out of the wraparound", String(error));
    }
  }
  const paintedSize = wrap && painting ? wrap.size : outputSize;
  // What the picture is, not what was asked for: a backdrop the model painted anyway is an opaque picture.
  const recordedGeneration: typeof generation = cutoutLost
    ? {
        ...generation,
        applied: Object.fromEntries(
          Object.entries(generation.applied).filter(([name]) => name !== "background"),
        ) as typeof generation.applied,
        skipped: [...generation.skipped, "transparent-background"],
      }
    : generation;
  return {
    blobId,
    mimeType: bound.mimeType,
    references: currentReferenceUses(project.anchors, effectiveIds),
    prompt,
    label,
    textMode: lettered.textMode,
    ...(layoutCheck ? { layoutCheck } : {}),
    ...(textInk ? { textInk } : {}),
    ...(lettered.bakedText ? { bakedText: lettered.bakedText } : {}),
    ...(lettered.lettering ? { lettering: lettered.lettering } : {}),
    depicted,
    parentId: sourceNodeId,
    ...(layoutPlan
      ? { layoutId: layoutPlan.layoutId, compositionMode: layoutPlan.mode }
      : {}),
    // Only whole-page renders carry the stamp: the surgical paths above leave
    // most pixels in whatever style they were already drawn in.
    artStyleKey: artStyleKey(project.config.artStyle),
    // A picture drawn from the page's description matches it; a change made to a picture keeps what it matched before.
    sceneSignature: options.edit || options.restyle || options.mask
      ? tree?.nodes[sourceNodeId ?? ""]?.content.sceneSignature
      : sceneSignatureOf(spread.illustration),
    generation: recordedGeneration,
    // The lead page is ours to add and is not in the quote's count (`referencePlan`).
    inputReferenceCount: (submittedReferences?.length ?? 0) - (placePage && submittedReferences ? 1 : 0),
    outputSize: paintedSize,
    ...(wrapBack ? { wrapBack } : {}),
    render: buildRenderRecord({
      artStyle: project.config.artStyle,
      action: env.imageAction,
      outputSize: paintedSize,
      generation: recordedGeneration,
      inputReferences: (submittedReferences ?? []).map((reference) => ({
        role: reference.role ?? "subject",
        ...(reference.label ? { label: reference.label } : {}),
      })),
    }),
  };
}

/**
 * Everything a lettered cover render (or a page and its calm-area redraw) may
 * take, image calls included: the task runs under a four-minute limit, and
 * binding and upload still follow.
 */
const LETTERING_DEADLINE_MS = 170_000;

/**
 * What a front cover may spend drawing its words. The cover is the one picture
 * that may not ship without them, so it gets its own, longer budget (the worker
 * gives a cover task eight minutes, and binding and upload still follow) and up
 * to {@link COVER_LETTERING_DRAWS} paintings inside it.
 */
const COVER_LETTERING_DEADLINE_MS = 330_000;
export const COVER_LETTERING_DRAWS = 4;
/** Paintings a cover gets once its words are right and only their placement is in question. */
const SOFT_REPAINT_DRAWS = 2;
/** What binding, the calm-area check and the upload still need once the paintings are done. */
const AFTER_DRAWING_RESERVE_MS = 60_000;

/**
 * How long, from the start of the render, the cover's paintings (and the plain
 * cover that is the way out of them) may take. The longest the cover would ever
 * spend, cut to what the host will really allow this attempt: a later attempt
 * has less of the task's time left, and a painting that would be cut off
 * halfway is paid for and thrown away.
 */
export function letteringDeadlineMs(deadlineAt: number | undefined, startedAt: number): number {
  if (deadlineAt === undefined) return COVER_LETTERING_DEADLINE_MS;
  return Math.min(COVER_LETTERING_DEADLINE_MS, Math.max(0, deadlineAt - startedAt - AFTER_DRAWING_RESERVE_MS));
}

/**
 * The longest one image request may take. A request that hangs used to hold
 * the whole attempt until its eight-minute limit; this fails it in about three
 * minutes, with a timeout the worker hands back to the queue to try again.
 */
export const IMAGE_CALL_TIMEOUT_MS = 200_000;

async function withImageCallTimeout<T>(
  parent: AbortSignal | undefined,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const timeout = AbortSignal.timeout(IMAGE_CALL_TIMEOUT_MS);
  const signal = parent ? AbortSignal.any([parent, timeout]) : timeout;
  try {
    return await run(signal);
  } catch (error) {
    // Only this call's own limit: a cancel from the host stays a cancel.
    if (timeout.aborted && !parent?.aborted && !(error instanceof ProviderError && error.kind === "timeout")) {
      throw new ProviderError("The image request took too long.", { kind: "timeout", cause: error });
    }
    throw error;
  }
}

/**
 * After a painting whose words were read back wrong, say what was wrong, so the
 * next one corrects it rather than rolling the same dice.
 */
function withLetteringNote(
  prompt: string,
  problems?: string[],
  wrapWords?: { center: number; from: number; to: number },
): string {
  if (!problems?.length) return prompt;
  // On a wraparound the edges named are the front cover's: say where that is
  // on the canvas the model sees, or "left" reads as the canvas's left.
  const where = wrapWords
    ? ` The edges named are the front cover's own: on this wraparound canvas the words belong between ${wrapWords.from}% and ${wrapWords.to}% of the width, balanced on ${wrapWords.center}%.`
    : "";
  return (
    `${prompt}\n\nThe previous painting's lettering was rejected for these reasons: ${problems.join("; ")}.${where} ` +
    "Paint the cover again and fix exactly that: spell every word exactly as written, keep all writing inside the safe area, and write nothing else."
  );
}

type Drawn = { prompt: string; image: ImageResult };

/** The busiest of the page's text regions, or null when the pixels can't be read. */
function busiestRegion(grid: PixelGrid | null, rects: NormRect[]): number | null {
  if (!grid) return null;
  let worst: number | null = null;
  for (const rect of rects) {
    const reading = regionBusyness(grid, rect);
    if (reading) worst = Math.max(worst ?? 0, reading.busyness);
  }
  return worst;
}

/**
 * Hold a full-bleed page to the calm area its words need. A page that comes
 * back busier than the tolerance is redrawn once, with a larger calm area and
 * an explicit note about what went wrong, when that fits the deadline; the
 * calmer of the two is kept. If neither is calm enough, the words get the
 * treatment's deterministic plate (`fallback: "scrim"`) instead of sitting on
 * a busy picture. A check that cannot measure accepts the page as drawn.
 */
export async function holdCalmArea(args: {
  first: Drawn;
  calmRects: NormRect[];
  threshold: number;
  onFail: "warn" | "scrim" | "retry-once";
  sample(image: ImageResult): Promise<PixelGrid | null>;
  redraw(): Promise<Drawn>;
  fitsDeadline(): boolean;
}): Promise<Drawn & { check?: IllustrationImage["layoutCheck"] }> {
  const firstBusy = busiestRegion(await args.sample(args.first.image), args.calmRects);
  if (firstBusy === null) return args.first;
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const verdict = (busy: number, attempts: number) => {
    const passed = busy <= args.threshold;
    return {
      busyness: round(busy),
      threshold: args.threshold,
      passed,
      attempts,
      ...(!passed && args.onFail !== "warn" ? { fallback: "scrim" as const } : {}),
    };
  };
  if (firstBusy <= args.threshold || args.onFail !== "retry-once" || !args.fitsDeadline()) {
    return { ...args.first, check: verdict(firstBusy, 1) };
  }
  let second: Drawn;
  try {
    second = await args.redraw();
  } catch {
    return { ...args.first, check: verdict(firstBusy, 2) };
  }
  const secondBusy = busiestRegion(await args.sample(second.image), args.calmRects);
  if (secondBusy === null || secondBusy >= firstBusy) {
    return { ...args.first, check: verdict(firstBusy, 2) };
  }
  return { ...second, check: verdict(secondBusy, 2) };
}

/** The best ink for each text slot over the final pixels, keyed by slot id. */
function measureTextInk(
  grid: PixelGrid | null,
  slots: { id: string; pageRect: NormRect }[],
): Record<string, InkChoice> | undefined {
  if (!grid) return undefined;
  const out: Record<string, InkChoice> = {};
  for (const slot of slots) {
    const ink = chooseInk(grid, slot.pageRect);
    if (ink) out[slot.id] = ink;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export interface LetteredDraw {
  prompt: string;
  image: ImageResult;
  textMode: IllustrationImage["textMode"];
  bakedText?: BakedCoverText;
  lettering?: IllustrationImage["lettering"];
}

/** Which painting of the cover this is, and what the last one got wrong. */
export interface LetteringAttempt {
  /** 1 for the first painting. */
  number: number;
  /** What the last reading found wrong (empty on the first painting). */
  problems: string[];
}

/**
 * Draw a page; for a front cover with its words painted in, read them back
 * before accepting it. A wrong letter, a line outside the safe area or stray
 * writing paints the cover again — up to `maxDraws` times, each told what was
 * wrong with the last — for as long as another painting fits the deadline,
 * judged by how long the last one took. A check that cannot run (`read` returns
 * null, or there is none) accepts the lettered cover rather than cost the
 * reader one.
 *
 * The cover always ends with something the reader can print, and never with a
 * wrong word on it:
 *  - a painting whose words are all right but sit close to an edge (or carry a
 *    stray mark) is kept — the best such one — as `accepted`;
 *  - otherwise the cover is drawn once more without words and they are set as
 *    text on top (`fellBack`, `textMode: "overlay"`). The loop keeps time back
 *    for that drawing for as long as it has nothing it could deliver;
 *  - only when there is no time left for even that does this throw, retryable,
 *    so the task is tried again from scratch (uncharged).
 * A repainting that fails (a throttle, the deadline) never loses a painting
 * that could already be delivered.
 */
export async function drawCoverLettering(args: {
  spread: ScreenplaySpread;
  safe: LetteringBox;
  startedAt: number;
  check: boolean;
  draw: (bake: boolean, attempt: LetteringAttempt) => Promise<{ prompt: string; image: ImageResult }>;
  read: ((image: ImageResult, expected: BakedCoverText) => Promise<LetteringReading | null>) | null;
  deadlineMs?: number;
  maxDraws?: number;
}): Promise<LetteredDraw> {
  const {
    spread,
    safe,
    startedAt,
    check,
    draw,
    read,
    deadlineMs = LETTERING_DEADLINE_MS,
    maxDraws = COVER_LETTERING_DRAWS,
  } = args;
  const expected: BakedCoverText | undefined =
    spread.bakeText && (spread.coverTitle ?? "").trim()
      ? bakedTextOf({
          title: spread.coverTitle!.trim(),
          subtitle: (spread.coverSubtitle ?? "").trim(),
          author: (spread.coverAuthor ?? "").trim(),
        })
      : undefined;
  if (!expected) {
    return { ...(await draw(false, { number: 1, problems: [] })), textMode: spread.textMode };
  }
  const accept = (drawn: { prompt: string; image: ImageResult }, lettering?: LetteredDraw["lettering"]) => ({
    ...drawn,
    textMode: "in-image" as const,
    bakedText: expected,
    ...(lettering ? { lettering } : {}),
  });

  let drawStarted = Date.now();
  let drawn = await draw(true, { number: 1, problems: [] });
  let drawMs = Date.now() - drawStarted;
  if (!check || spread.id !== COVER_FRONT_ID) return accept(drawn);
  if (!read) return accept(drawn, { outcome: "unchecked", attempts: 1 });
  // `drawings` more paintings of the last one's length still fit the deadline.
  const fits = (drawings: number) => Date.now() - startedAt + drawMs * 1.15 * drawings <= deadlineMs;

  let attempts = 1;
  let problems: string[] = [];
  let best: { drawn: { prompt: string; image: ImageResult }; verdict: LetteringVerdict } | undefined;
  for (;;) {
    const reading = await read(drawn.image, expected);
    if (!reading) return accept(drawn, { outcome: "unchecked", attempts });
    const verdict = judgeLettering(expected, reading, safe);
    if (verdict.ok) return accept(drawn, { outcome: "passed", attempts });
    problems = verdict.problems;
    if (
      !best ||
      verdict.blocking.length < best.verdict.blocking.length ||
      (verdict.blocking.length === best.verdict.blocking.length && verdict.problems.length < best.verdict.problems.length)
    ) {
      best = { drawn, verdict };
    }
    const deliverable = best.verdict.blocking.length === 0;
    // With every word right and only placement left to improve, one more try is
    // enough. Without a painting to deliver, one more must leave room for the
    // plain cover that is the way out.
    const limit = deliverable ? Math.min(maxDraws, SOFT_REPAINT_DRAWS) : maxDraws;
    if (attempts >= limit || !fits(deliverable ? 1 : 2)) break;
    attempts += 1;
    drawStarted = Date.now();
    try {
      drawn = await draw(true, { number: attempts, problems });
    } catch (error) {
      // The repainting was only a try at doing better: what is in hand stands.
      if (deliverable) break;
      throw error;
    }
    drawMs = Date.now() - drawStarted;
  }

  if (best && best.verdict.blocking.length === 0) {
    return accept(best.drawn, { outcome: "accepted", attempts, problems: best.verdict.problems });
  }
  const failure = `The cover's words never came out right after ${attempts} painting${attempts === 1 ? "" : "s"}: ${problems.join("; ")}.`;
  if (!fits(1)) {
    throw new ProviderError(failure, { kind: "lettering", retryable: true, details: problems.join("; ") });
  }
  // No painting spelled its words right: draw the cover without them and set
  // them as text on top. The art is told nothing about the failed lettering.
  const plain = await draw(false, { number: attempts + 1, problems: [] });
  return {
    ...plain,
    textMode: "overlay",
    lettering: { outcome: "fellBack", attempts, problems },
  };
}

/** The lettering check's reader for this host: the binding vision model, metered as "lettering". */
function placeSidesReader(
  env: PipelineEnv,
  signal?: AbortSignal,
):
  | ((input: {
      place: string;
      layout: string;
      reference: { base64: string; mimeType: string };
      isSheet: boolean;
      page: { base64: string; mimeType: string };
    }) => Promise<PlacedThing[] | null>)
  | null {
  const model = env.models.bindingModel ?? env.models.textModel;
  let apiKey: string;
  try {
    apiKey = env.apiKeyFor(model.provider);
  } catch {
    return null;
  }
  const runStep = env.runStep ?? (<T>(_s: string, fn: () => Promise<T>) => fn());
  return async (input) => {
    const page = await asRefPayload(env, input.page);
    return runStep("placeSides", () =>
      readPlaceSides({ ...input, page, creds: { apiKey }, model: model.id, providerId: model.provider, prompts: env.prompts, signal }),
    );
  };
}

function letteringReader(
  env: PipelineEnv,
  signal?: AbortSignal,
): ((image: ImageResult, expected: BakedCoverText) => Promise<LetteringReading | null>) | null {
  const model = env.models.bindingModel ?? env.models.textModel;
  let apiKey: string;
  try {
    apiKey = env.apiKeyFor(model.provider);
  } catch {
    return null;
  }
  const runStep = env.runStep ?? (<T>(_s: string, fn: () => Promise<T>) => fn());
  return async (image, expected) => {
    const vision = await asRefPayload(env, image);
    return runStep("lettering", () =>
      readCoverLettering({
        imageBase64: vision.base64,
        imageMime: vision.mimeType,
        expected,
        creds: { apiKey },
        model: model.id,
        providerId: model.provider,
        prompts: env.prompts,
        signal,
      }),
    );
  };
}

/**
 * Render + fold into the version tree in one call (the inline client path).
 * Returns the new tree, or null for a placeholder spread.
 */
export async function runIllustration(
  project: Project,
  spread: ScreenplaySpread,
  options: IllustrationRunOptions,
  env: PipelineEnv,
): Promise<VersionTree<IllustrationImage> | null> {
  const render = await renderIllustration(project, spread, options, env);
  if (!render) return null;
  return applyIllustrationRender(project.illustrations?.[spread.id], render);
}

/**
 * Paint the back cover and the spine as one picture with the front
 * (`core/print/coverWrap`), so an open book shows one scene running from the
 * back, over the spine, into the front.
 *
 * The canvas is the whole strip of paper as it is printed: the back's picture,
 * the spine band, then the front exactly where it sits, made of the front's
 * own pixels (only the part the canvas has room for). A masked edit keeps those
 * pixels and paints everything else from them; they are then put back byte for
 * byte, so the seam is the front's real edge, not a likeness of it. The back's
 * picture and the spine band are cut out afterwards, the back in the shape
 * every cover is drawn in.
 *
 * This skips the anchor/reference machinery `renderIllustration` has: the
 * front's pixels carry the scene, the cast and the style.
 *
 * Needs a mask-capable model and a host with pixel access
 * (`env.composite.buildCoverWrapSeed`, `cropImage`), and a canvas shape the
 * model offers that holds the back and enough of the front; throws a friendly
 * error otherwise, so the caller can draw the back on its own instead.
 */
export async function renderCoverContinuation(
  project: Project,
  backSpread: ScreenplaySpread,
  front: { base64: string; mimeType: string; blobId?: string },
  env: PipelineEnv,
  options: { signal?: AbortSignal } = {},
): Promise<IllustrationRender | null> {
  if (backSpread.placeholder) return null;

  const imageModel = env.models.imageModel;
  const caps = capabilitiesFor(imageModel, env.modelCapabilities);
  const { buildCoverWrapSeed, cropImage } = env.composite;
  if (!caps.operations.maskEditing || !caps.operations.outpainting || !buildCoverWrapSeed || !cropImage) {
    throw new Error("Wraparound cover generation is temporarily unavailable. Please try again later.");
  }
  const layout = coverWrapLayoutFor(project);
  // The seed canvas is built at these pixels, so the size has to be one the
  // model will actually return — not a nominal ratio carrier.
  const size = resolveImageSize(caps, coverWrapAspect(layout)).size;
  const [width, height] = size.split("x").map((n) => parseInt(n, 10));
  const plan = planCoverWrap(layout, width / height);
  if (!plan) throw new Error("This picture model can't paint a wraparound cover for this book's size.");
  const key = env.apiKeyFor(imageModel.provider);

  const seedResult = await buildCoverWrapSeed({
    frontBase64: front.base64,
    frontMime: front.mimeType,
    width,
    height,
    frontSource: plan.frontSource,
    frontTarget: plan.front,
  });
  if (!seedResult) throw new Error("Could not prepare the front cover for the wraparound.");

  const prompt = buildCoverContinuationPrompt({
    config: project.config,
    prompts: env.prompts,
    design: backSpread.coverDesign,
    plan,
  });
  const actionTuning = generationTuningFor(env.generationTuning, env.imageAction);
  const generation = resolveImageGenerationOptions(caps, generationIntentFor(actionTuning));
  const runStep = env.runStep ?? (<T>(_s: string, fn: () => Promise<T>) => fn());
  const result = await runStep("image", () =>
    generateIllustrationImage({
      prompt,
      size,
      creds: { apiKey: key },
      model: imageModel.id,
      providerId: imageModel.provider,
      references: [
        { base64: seedResult.seedBase64, mimeType: seedResult.seedMime, role: "composition" },
      ],
      mask: { base64: seedResult.maskBase64, mimeType: seedResult.maskMime },
      quality: generation.applied.quality,
      output:
        generation.applied.format || generation.applied.outputCompression !== undefined
          ? {
              format: generation.applied.format,
              compression: generation.applied.outputCompression,
            }
          : undefined,
      retries: actionTuning.retries,
      signal: options.signal,
    }),
  );

  // The front's pixels back exactly as they were, rather than trusting the
  // model to have left the kept region alone.
  const composited = await env.composite.compositeMaskedRegion({
    originalBase64: seedResult.seedBase64,
    originalMime: seedResult.seedMime,
    editedBase64: result.base64,
    editedMime: result.mimeType,
    maskBase64: seedResult.maskBase64,
  });

  const back = await cropImage({ ...composited, rect: plan.back });
  if (!back) throw new Error("Could not cut the back cover out of the wraparound.");
  const blobId = await env.saveImage(back.base64, back.mimeType);
  let wrap: IllustrationImage["wrap"];
  if (front.blobId && plan.spine.w > 0) {
    const spine = await cropImage({ ...composited, rect: plan.spine });
    if (spine) {
      wrap = {
        frontBlobId: front.blobId,
        spineBlobId: await env.saveImage(spine.base64, spine.mimeType),
        spineMime: spine.mimeType,
        bandIn: layout.bandIn,
        bleedIn: layout.bleedIn,
      };
    }
  }
  return {
    blobId,
    mimeType: back.mimeType,
    // No anchor references: the scene is carried by the front's real pixels.
    references: [],
    prompt,
    label: "Initial",
    textMode: backSpread.textMode,
    generation,
    inputReferenceCount: 1,
    outputSize: size,
    ...(wrap ? { wrap } : {}),
  };
}

/**
 * The canvas a front cover is painted on when it is painted as the whole
 * wraparound: its size, where front, spine and back fall, and what the back
 * shows. Null when the model offers no canvas that holds the whole front with
 * the back: the front is then drawn on its own.
 */
function frontWrapCanvas(
  project: Project,
  spread: ScreenplaySpread,
  caps: ReturnType<typeof capabilitiesFor>,
  safe: LetteringBox,
): {
  plan: CoverWrapPlan;
  size: string;
  marks: {
    backEnd: number;
    frontStart: number;
    back: string;
    words: { center: number; from: number; to: number };
    spine: boolean;
  };
} | null {
  try {
    const layout = coverWrapLayoutFor(project);
    const size = resolveImageSize(caps, coverWrapAspect(layout)).size;
    const [width, height] = size.split("x").map((n) => parseInt(n, 10));
    const plan = planCoverWrap(layout, width / height);
    if (!plan) return null;
    const { backEnd, frontStart } = wrapPromptMarks(plan);
    const back =
      coverBackText(spread.coverDesign) ||
      "a quieter, open stretch of the same place, with one small detail from the story.";
    // The words keep the margin the prompt asks of any cover, measured on the front.
    const words = wrapLetteringMarks(plan, coverMarginPercent(safe) / 100);
    // Whether there is a band at all: a thin spine can round to one percentage.
    const spine = plan.spine.w > 0;
    return { plan, size, marks: { backEnd, frontStart, back, words, spine } };
  } catch {
    return null;
  }
}

const FULL_BOX = { x: 0, y: 0, w: 1, h: 1 };

/** Cut the back cover and the spine out of a wraparound painting and keep them. */
async function cutWrapBack(
  env: PipelineEnv,
  painting: { base64: string; mimeType: string },
  plan: CoverWrapPlan,
  read: ((image: ImageResult, expected: BakedCoverText) => Promise<LetteringReading | null>) | null,
): Promise<IllustrationImage["wrapBack"]> {
  const crop = env.composite.cropImage;
  if (!crop) return undefined;
  // Words belong on the front only. An image model sometimes letters the
  // spine or the back anyway (a painted book spine with its title): that back
  // is not kept, and the back is painted on its own around the front instead.
  if (read) {
    const rest = await crop({ ...painting, rect: { x: 0, y: 0, w: plan.spine.x + plan.spine.w, h: 1 } });
    const reading = rest ? await read({ ...rest, model: "" }, { title: "", subtitle: "", author: "" }) : null;
    const verdict = reading ? judgeLettering({ title: "", subtitle: "", author: "" }, reading, FULL_BOX) : null;
    if (verdict && verdict.blocking.length > 0) {
      console.warn("[illustration] the wraparound has words outside the front; the back is painted on its own", verdict.blocking.join("; "));
      return undefined;
    }
  }
  const back = await crop({ ...painting, rect: plan.back });
  const spine = plan.spine.w > 0 ? await crop({ ...painting, rect: plan.spine }) : null;
  if (!back) return undefined;
  const blobId = await env.saveImage(back.base64, back.mimeType);
  // A book with no spine (stapled or coiled) still has back and front meet at the fold.
  const spineBlobId = spine ? await env.saveImage(spine.base64, spine.mimeType) : "";
  return {
    blobId,
    mimeType: back.mimeType,
    spineBlobId,
    spineMime: spine?.mimeType ?? "",
    bandIn: plan.layout.bandIn,
    bleedIn: plan.layout.bleedIn,
  };
}

/**
 * The back cover a front painted as the whole wraparound left for it
 * (`IllustrationImage.wrapBack`), as the back's own render: nothing is painted.
 * Null when the front has none, or the back already took it (a back redrawn on
 * its own is painted around the front instead).
 */
export function adoptWrapBack(project: Project, backSpread: ScreenplaySpread): IllustrationRender | null {
  if (backSpread.id !== COVER_BACK_ID || backSpread.placeholder) return null;
  const frontTree = project.illustrations?.[COVER_FRONT_ID];
  const front = frontTree ? frontTree.nodes[frontTree.cursorId]?.content : undefined;
  const wrapBack = front?.wrapBack;
  if (!front?.blobId || !wrapBack) return null;
  const backTree = project.illustrations?.[COVER_BACK_ID];
  if (backTree && Object.values(backTree.nodes).some((n) => n.content.blobId === wrapBack.blobId)) return null;
  return {
    blobId: wrapBack.blobId,
    mimeType: wrapBack.mimeType,
    references: [],
    prompt: "Painted as one wraparound with the front cover.",
    label: "Initial",
    textMode: backSpread.textMode,
    ...(wrapBack.spineBlobId
      ? {
          wrap: {
            frontBlobId: front.blobId,
            spineBlobId: wrapBack.spineBlobId,
            spineMime: wrapBack.spineMime,
            bandIn: wrapBack.bandIn,
            bleedIn: wrapBack.bleedIn,
          },
        }
      : {}),
  };
}

/**
 * The wrap of this book as it stands: its trim and bleed, and the spine band
 * at its current page count. The binding is the one the book is set to now;
 * another chosen at checkout only changes the band, which the print stretches.
 */
export function coverWrapLayoutFor(project: Project): CoverWrapLayout {
  const product = bookProductForConfig(project.config);
  const tree = project.screenplay;
  // The printed leaves, as checkout counts them.
  const pages = tree ? physicalPageCount(getCursor(tree).content) : product.minPages;
  return coverWrapLayout({
    trimWidthIn: product.trim.widthIn,
    trimHeightIn: product.trim.heightIn,
    bleedIn: product.bleedIn,
    bandIn: paintedSpineIn(product, pages),
    imageAspect: renderAspect("single", project.config),
  });
}
