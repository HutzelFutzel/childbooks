/**
 * Platform-agnostic anchor (character / place / object) image orchestration.
 *
 * Resolves private embedded-subject references, builds the prompt, renders the
 * reference sheet, and stores the blob — returning an
 * {@link AnchorRender} for the caller to fold into the anchor's version tree.
 * Side effects are injected via {@link PipelineEnv}, so the same logic runs on
 * the client and in the backend worker.
 */
import type { ReferenceImage } from "../providers/types";
import type { Anchor, AnchorImage, AnchorSheetLayout, Project, ReferenceUse } from "../types";
import {
  addVersion,
  createVersionTree,
  DEFAULT_MAX_VERSIONS,
  pruneVersionTree,
  type VersionTree,
} from "../versioning";
import { buildAnchorPrompt, generateAnchorImage } from "./anchors";
import { cellBox, layoutOf, sheetSpecFor } from "./anchorLayout";
import { asCastSays } from "../book/anchorBeing";
import {
  containedAnchorsFor,
} from "../book/anchorGraph";
import { artStyleKey } from "../prompts/style";
import { buildRenderRecord } from "./imageProvenance";
import { sourceArtPreservesRendering } from "../book/sourceArt";
import { anchorSignature, currentAnchorImage } from "./provenance";
import {
  asRefPayload,
  removeRegionsInPlace,
  signalUntil,
  type PipelineEnv,
} from "./illustrationRun";
import { resolveMentionedAnchors } from "./intentResolve";
import { countSheetPanels, locateEmbeddedObsolete, type SubjectBox } from "./localize";
import { capabilitiesFor } from "../config/modelCapabilities";
import {
  generationIntentFor,
  generationTuningFor,
} from "../config/generationTuning";
import {
  resolveImageGenerationOptions,
  type ResolvedImageGenerationOptions,
} from "../config/imageGeneration";

export interface AnchorRunOptions {
  /** Extra revision instruction, e.g. "make her smile". */
  edit?: string;
  /** Branch from this existing version (defaults to the current cursor). */
  fromNodeId?: string;
  /** Use the source version's image as a reference for consistency. */
  useReference?: boolean;
  /**
   * Art-style transfer: re-render the current sheet in the book's new style,
   * keeping the design identical. Implies `useReference` (the existing sheet is
   * the base) and uses the dedicated restyle prompt.
   */
  restyle?: boolean;
  signal?: AbortSignal;
}

/** The product of rendering one anchor image (see {@link IllustrationRender}). */
export interface AnchorRender {
  blobId: string;
  mimeType: string;
  references: ReferenceUse[];
  prompt: string;
  label: string;
  parentId?: string;
  /** Square close-up crop of the sheet, when one could be derived. */
  thumbBlobId?: string;
  /** Grid this sheet was rendered against, so later crops can find a cell. */
  layout?: AnchorSheetLayout;
  /** Art style these pixels were drawn in (see `artStyleKey`). */
  artStyleKey?: string;
  /** Quality tier used for this render (stamped at the host boundary). */
  imageTier?: AnchorImage["imageTier"];
  /** Concrete model used for this render (stamped at the host boundary). */
  imageModel?: AnchorImage["imageModel"];
  /** Timestamp receipt for the one-use source; never contains its private object id. */
  consumedLikenessCreatedAt?: number;
  /** Actual number of image references submitted with the primary render. */
  inputReferenceCount?: number;
  /** Provider canvas requested for the primary render. */
  outputSize?: string;
  /** Best-effort output preferences and what the selected model applied. */
  generation?: ResolvedImageGenerationOptions;
  /** Look, canvas, options and inputs this sheet was drawn from. */
  render?: AnchorImage["render"];
  /**
   * Version id for the node this render becomes. Set by the worker when later
   * tasks draw against the sheet before the studio folds it in, so the page's
   * recorded reference matches the node the studio creates.
   */
  versionId?: string;
}

/** Wrap an anchor render into a (new or extended) version tree. Pure. */
export function applyAnchorRender(
  tree: VersionTree<AnchorImage> | undefined,
  render: AnchorRender,
): VersionTree<AnchorImage> {
  const content: AnchorImage = {
    blobId: render.blobId,
    mimeType: render.mimeType,
    references: render.references,
    ...(render.thumbBlobId ? { thumbBlobId: render.thumbBlobId } : {}),
    ...(render.layout ? { layout: render.layout } : {}),
    ...(render.artStyleKey ? { artStyleKey: render.artStyleKey } : {}),
    ...(render.imageTier ? { imageTier: render.imageTier } : {}),
    ...(render.imageModel ? { imageModel: render.imageModel } : {}),
    ...(render.render ? { render: render.render } : {}),
  };
  const next = tree
    ? addVersion(tree, content, {
        parentId: render.parentId,
        prompt: render.prompt,
        label: render.label,
        id: render.versionId,
      })
    : createVersionTree(content, { prompt: render.prompt, label: render.label, id: render.versionId });
  return pruneVersionTree(next, DEFAULT_MAX_VERSIONS);
}

/**
 * Render (or iterate on) an anchor's reference image. Returns the render for the
 * caller to persist into the anchor's version tree.
 */
export async function renderAnchor(
  project: Project,
  anchor: Anchor,
  options: AnchorRunOptions,
  env: PipelineEnv,
): Promise<AnchorRender> {
  const isIteration = Boolean(anchor.versions);
  const restyle = Boolean(options.restyle);
  // A restyle is never an edit: it changes the rendering, not the design.
  const isEdit = !restyle && Boolean(options.edit?.trim());
  const sourceNodeId = options.fromNodeId ?? anchor.versions?.cursorId;

  // Private embedded-subject dependencies inferred from the story. Their
  // current images are fed in so contained objects stay consistent.
  const all = project.anchors ?? [];
  const containedAnchors = containedAnchorsFor(anchor, all);

  // Cross-referencing: when the edit text mentions OTHER anchors ("make him
  // the same age as Amanda", typos included), detect them with one cheap
  // structured text call and inject their descriptions as prompt context — no
  // user tagging required. Best-effort: failures just skip the context.
  let mentionedAnchors: Anchor[] = [];
  if (isEdit) {
    const intentModel = env.models.intentModel ?? env.models.textModel;
    try {
      const intentKey = env.apiKeyFor(intentModel.provider);
      const runStepFn = env.runStep ?? (<T>(_s: string, fn: () => Promise<T>) => fn());
      const candidates = all.filter((a) => a.id !== anchor.id);
      const ids = await runStepFn("intent", () =>
        resolveMentionedAnchors({
          text: options.edit!,
          candidates,
          creds: { apiKey: intentKey },
          model: intentModel.id,
          providerId: intentModel.provider,
          prompts: env.prompts,
          signal: options.signal,
        }),
      );
      const idSet = new Set(ids);
      mentionedAnchors = candidates.filter((a) => idSet.has(a.id));
    } catch {
      // Provider unavailable — proceed without mention context.
    }
  }

  // Anchors normally use a faster/cheaper dedicated model. But when a
  // place/object embeds other anchors (e.g. a room containing a specific bed),
  // the embedded subjects must stay pixel-consistent with their own reference
  // sheets — which needs higher fidelity — so prefer the production model when
  // its profile says it can bind references strongly.
  const hasEmbedded = anchor.type !== "character" && containedAnchors.length > 0;
  const productionCaps = capabilitiesFor(
    env.models.imageModel,
    env.modelCapabilities,
  );
  const imageModel =
    hasEmbedded &&
    productionCaps.operations.referenceEditing &&
    productionCaps.traits.referenceConsistency === "strong"
      ? env.models.imageModel
      : env.models.anchorImageModel;
  const imageCapabilities = capabilitiesFor(imageModel, env.modelCapabilities);
  const actionTuning = generationTuningFor(env.generationTuning, "anchorImage");
  const generation = resolveImageGenerationOptions(
    imageCapabilities,
    generationIntentFor(actionTuning),
  );
  const maxReferences = Math.min(
    imageCapabilities.inputs.maxReferenceImages,
    actionTuning.references.maxImages,
  );
  const key = env.apiKeyFor(imageModel.provider);

  // Contained children are drawn INTO this sheet and must match their own
  // reference exactly — pass them with the strong "subject" role (same strategy
  // as page illustration). Related anchors are context only ("resembles a
  // sibling"): passing their image invites the model to draw them, so they stay
  // TEXT-ONLY in the prompt. Blobs load in parallel, preserving order.
  const containedRefs: ReferenceImage[] = (
    await Promise.all(
      containedAnchors.map(async (rel): Promise<ReferenceImage | null> => {
        const img = currentAnchorImage(rel);
        const raw = img ? await env.loadBlob(img.blobId) : null;
        if (!raw) return null;
        const data = await asRefPayload(env, raw);
        return {
          base64: data.base64,
          mimeType: data.mimeType,
          role: "subject",
          label: rel.name,
        };
      }),
    )
  ).filter((r): r is ReferenceImage => Boolean(r));

  // The anchor's own previous image (restyle base, edit base, or likeness on
  // iterations). A restyle labels it `restyleBase`, so the provider tells the
  // model to reproduce its content while replacing the rendering — "match this
  // exactly" would preserve the very style being replaced.
  let subjectRef: ReferenceImage | null = null;
  // The grid the base sheet was actually drawn on. A restyle reproduces that
  // sheet cell for cell, so the prompt (and the recorded layout) must describe
  // the base — not the grid this anchor's type would get today, which may have
  // changed since.
  let baseLayout: AnchorSheetLayout | undefined;
  if ((options.useReference || restyle) && anchor.versions && sourceNodeId) {
    const src = anchor.versions.nodes[sourceNodeId];
    if (src) {
      const raw = await env.loadBlob(src.content.blobId);
      if (raw) {
        const data = await asRefPayload(env, raw);
        subjectRef = {
          base64: data.base64,
          mimeType: data.mimeType,
          role: restyle ? "restyleBase" : "subject",
          label: anchor.name,
        };
        baseLayout = src.content.layout;
      }
    }
  }
  // A restyle needs its base image; without it we'd redraw from the description
  // and lose the design the reader approved.
  if (restyle && !subjectRef) {
    throw new Error("The current reference sheet could not be loaded for the style update.");
  }

  // A real-person photo is a one-use seed for the FIRST character sheet only.
  // Later edits use the generated sheet, never the source photo, so the source
  // can be deleted as soon as this initial render succeeds.
  let likenessRef: ReferenceImage | null = null;
  let likenessCreatedAt: number | undefined;
  if (anchor.type === "character" && !isIteration && env.loadLikenessPhotoForSubject) {
    const raw = await env.loadLikenessPhotoForSubject(project.id, anchor.id);
    if (raw) {
      const data = await asRefPayload(env, raw);
      likenessCreatedAt = raw.createdAt;
      likenessRef = {
        base64: data.base64,
        mimeType: data.mimeType,
        role: "likeness",
        label: anchor.name,
      };
    }
  }

  // Existing drawings seed from-scratch sheets, including Redesign (which
  // discards the previous sheet). Later edits and restyles use the generated
  // sheet, not the original drawing.
  const fromScratch = !isEdit && !restyle && !(isIteration && options.useReference);
  const sourceArtRefs: ReferenceImage[] = [];
  if (anchor.type === "character" && fromScratch && (anchor.sourceArt?.length ?? 0) > 0) {
    for (const image of anchor.sourceArt ?? []) {
      const raw = await env.loadBlob(image.blobId);
      if (!raw) continue;
      const data = await asRefPayload(env, raw);
      sourceArtRefs.push({
        base64: data.base64,
        mimeType: data.mimeType,
        role: "sourceArt",
        label: anchor.name,
      });
    }
    if (sourceArtRefs.length === 0) {
      throw new Error("The character artwork could not be loaded.");
    }
  }
  const fromSourceArt = sourceArtRefs.length > 0;
  const preserveRendering = fromSourceArt
    ? sourceArtPreservesRendering(project.config.artStyle, anchor.name)
    : false;

  // gpt-image-2's images/edits endpoint composes a NEW image from every
  // reference it's given (no mask = no single "canvas" image), so we can pass
  // the anchor's own likeness together with its contained references — even on
  // a from-scratch generation — and let the prompt describe how they combine.
  // We still lead with the anchor's own image when present so an edit is framed
  // as a change to that sheet. Gemini composes labeled references regardless of
  // order.
  const usesOrderedReferences =
    imageCapabilities.inputs.referenceBinding === "ordered";
  const editFromImage = isEdit && Boolean(subjectRef);
  let references: ReferenceImage[];
  if (restyle) {
    // Only the sheet being re-rendered: its contained subjects are already
    // drawn into it, and re-sending their sheets invites the model to add a
    // second copy — a restyle must not change what is in the picture.
    references = [subjectRef!];
  } else if (editFromImage || usesOrderedReferences) {
    references = [
      ...(subjectRef ? [subjectRef] : []),
      ...(likenessRef ? [likenessRef] : []),
      ...sourceArtRefs,
      ...containedRefs,
    ];
  } else {
    references = [
      ...(likenessRef ? [likenessRef] : []),
      ...sourceArtRefs,
      ...containedRefs,
      ...(subjectRef ? [subjectRef] : []),
    ];
  }

  // A base image, likeness, or source-art image is correctness-critical.
  // `maxImages = 0` disables optional references, but must not turn an edit,
  // restyle, or reader-supplied design into an unseeded redraw.
  const hasRequiredReference = Boolean(
    subjectRef || likenessRef || sourceArtRefs.length > 0,
  );
  const submittedReferences = imageCapabilities.operations.referenceEditing
    ? references.slice(
        0,
        Math.min(
          imageCapabilities.inputs.maxReferenceImages,
          Math.max(maxReferences, hasRequiredReference ? 1 : 0),
        ),
      )
    : [];
  const submittedFromSourceArt = submittedReferences.some(
    (reference) => reference.role === "sourceArt",
  );
  const submittedLikeness = submittedReferences.some(
    (reference) => reference.role === "likeness",
  );

  // Art style is text-only here. Content-bearing example images are selection
  // thumbnails, not generation references: image models can copy their
  // characters, clothes, and props even when instructed to use only the style.

  // Ordered reference legend so the model can bind each image to the right
  // subject (essential for OpenAI, whose images carry no labels). MUST mirror
  // the final `references` order above.
  const legendNames = submittedReferences.map((r) => {
    if (r.role === "style") return "an art-style reference (match its style only, not its content)";
    if (r.role === "restyleBase") return `the sheet of ${anchor.name} being re-rendered`;
    if (r.role === "likeness") {
      return `a one-use likeness photo of ${anchor.name} (preserve recognizable facial identity and key physical traits; redraw fully in the requested art style; ignore its background, pose, lighting and incidental clothing)`;
    }
    if (r.role === "sourceArt") {
      return preserveRendering
        ? `existing artwork of ${anchor.name} (keep this character exactly as drawn — identity, design, outfit, colours and rendering; extract from any background; do not restyle)`
        : `existing artwork of ${anchor.name} (keep identity, design, outfit and colours; extract from any background; redraw in the book's art style)`;
    }
    if (r.label === anchor.name) return `the current reference sheet of ${anchor.name}`;
    return `${r.label ?? "a contained subject"} (must match this reference exactly)`;
  });
  const legend = legendNames.map((name, i) => `(${i + 1}) ${name}`).join(", ");

  // The sheet is drawn as the cast says this character is: a dog gets a dog's views, and no child's age.
  const drawn = asCastSays([anchor], project.config)[0] ?? anchor;
  const spec = sheetSpecFor(drawn);
  let prompt = buildAnchorPrompt({
    anchor: drawn,
    artStyle: project.config.artStyle,
    ageRangeId: project.config.ageRangeId,
    readingModeId: project.config.readingModeId,
    containedAnchors,
    mentionedAnchors,
    edit: options.edit,
    editFromImage,
    restyle,
    baseLayout,
    legend: submittedReferences.length > 0 ? legend : undefined,
    fromSourceArt: submittedFromSourceArt,
    preserveRendering: submittedFromSourceArt && preserveRendering,
    prompts: env.prompts,
  });

  const runStep = env.runStep ?? (<T>(_s: string, fn: () => Promise<T>) => fn());
  let result = await runStep("image", () =>
    generateAnchorImage({
      prompt,
      creds: { apiKey: key },
      model: imageModel.id,
      providerId: imageModel.provider,
      references: submittedReferences.length ? submittedReferences : undefined,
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
      // Cast references have one landscape output contract, including restyles
      // of legacy square/portrait sheets.
      size: spec.size,
    }),
  );
  const qc = actionTuning.qualityControl;
  const qcDeadlineAt = Date.now() + qc.budgetMs;
  let qcAttemptsRemaining = qc.maxImageCalls;
  const claimQcAttempt = () => {
    if (qcAttemptsRemaining <= 0) return false;
    qcAttemptsRemaining -= 1;
    return true;
  };

  // Grid-count repair: the prompt above already demands an exact cell count,
  // but text instructions baked into an image-generation call aren't reliably
  // obeyed — observed with Gemini Flash rendering 6 or 8 panels for the same
  // 6-cell layout, inconsistently between runs. One cheap follow-up vision
  // call catches a miscount before the sheet is saved (and before the
  // embedded-dedup/thumbnail-crop steps below, which both assume the grid is
  // correct); on a mismatch, regenerate ONCE, this time naming the actual
  // miss — a far stronger corrective than repeating the same instruction.
  // Skipped for single-cell layouts (nothing to miscount) and for edit-from-
  // image (a minimal edit of an already-laid-out sheet, whose prompt has no
  // corrective slot to retry into — the check would just spend Sparks with no
  // fix path). Best-effort throughout: a failed check just leaves the first
  // sheet as-is rather than blocking the render on a check that can't answer.
  // A restyle is also skipped: the base sheet already fixes the grid, and the
  // restyle prompt has no corrective slot to retry into.
  if (
    qc.gridCheck &&
    qc.budgetMs > 0 &&
    qc.maxImageCalls > 0 &&
    spec.views.length > 1 &&
    !editFromImage &&
    !restyle
  ) {
    try {
      const checkModel = env.models.bindingModel ?? env.models.textModel;
      const checkKey = env.apiKeyFor(checkModel.provider);
      const gridVision = await asRefPayload(env, {
        base64: result.base64,
        mimeType: result.mimeType,
      });
      const actualCount = await runStep("gridCheck", () =>
        countSheetPanels({
          sheetBase64: gridVision.base64,
          sheetMime: gridVision.mimeType,
          subjectName: anchor.name,
          expectedCount: spec.views.length,
          creds: { apiKey: checkKey },
          model: checkModel.id,
          providerId: checkModel.provider,
          prompts: env.prompts,
          signal: signalUntil(options.signal, qcDeadlineAt),
        }),
      );
      if (
        actualCount !== null &&
        actualCount !== spec.views.length &&
        qcAttemptsRemaining > 0 &&
        Date.now() < qcDeadlineAt
      ) {
        prompt = buildAnchorPrompt({
          anchor: drawn,
          artStyle: project.config.artStyle,
          ageRangeId: project.config.ageRangeId,
          readingModeId: project.config.readingModeId,
          containedAnchors,
          mentionedAnchors,
          edit: options.edit,
          editFromImage,
          restyle,
          legend: submittedReferences.length > 0 ? legend : undefined,
          actualPanelCount: actualCount,
          fromSourceArt: submittedFromSourceArt,
          preserveRendering: submittedFromSourceArt && preserveRendering,
          prompts: env.prompts,
        });
        // Labelled apart from the first render: this one exists because the
        // model miscounted, so the backend meters it but doesn't charge for it.
        result = await runStep("imageRepair", () =>
          generateAnchorImage({
            prompt,
            creds: { apiKey: key },
            model: imageModel.id,
            providerId: imageModel.provider,
            references: submittedReferences.length ? submittedReferences : undefined,
            quality: generation.applied.quality,
            output:
              generation.applied.format ||
              generation.applied.outputCompression !== undefined
                ? {
                    format: generation.applied.format,
                    compression: generation.applied.outputCompression,
                  }
                : undefined,
            retries: actionTuning.retries,
            beforeAttempt: claimQcAttempt,
            signal: signalUntil(options.signal, qcDeadlineAt),
            size: spec.size,
          }),
        );
      }
    } catch (error) {
      if (options.signal?.aborted) throw error;
      // Best-effort — keep the unchecked sheet rather than failing the render.
    }
  }

  // Embedded de-dup on reference sheets: when this place/object contains other
  // anchors, erase generic default instances (e.g. a default bed) that conflict
  // with the anchored embedded design. Respects multi-angle panel layout.
  // Only mask-capable profiles can repair in place. Models that regenerate the
  // full frame would leave visible seams after the region is composited back.
  if (
    hasEmbedded &&
    containedAnchors.length > 0 &&
    imageCapabilities.operations.maskEditing &&
    qc.embeddedRepairLimit > 0 &&
    qcAttemptsRemaining > 0 &&
    qc.budgetMs > 0 &&
    Date.now() < qcDeadlineAt
  ) {
    const bindModel = env.models.bindingModel ?? env.models.textModel;
    try {
      const bindKey = env.apiKeyFor(bindModel.provider);
      const embeddedVision = await asRefPayload(env, {
        base64: result.base64,
        mimeType: result.mimeType,
      });
      const obsolete = await runStep("embedded", () =>
        locateEmbeddedObsolete({
          pageBase64: embeddedVision.base64,
          pageMime: embeddedVision.mimeType,
          parent: { name: anchor.name, description: anchor.description },
          children: containedAnchors.map((c) => ({
            id: c.id,
            name: c.name,
            description: c.description,
          })),
          mode: "sheet",
          creds: { apiKey: bindKey },
          model: bindModel.id,
          providerId: bindModel.provider,
          prompts: env.prompts,
          signal: signalUntil(options.signal, qcDeadlineAt),
        }),
      );
      const removals: { name: string; box: SubjectBox }[] = [];
      for (const child of containedAnchors) {
        const b = obsolete.get(child.id);
        if (!b) continue;
        for (const box of b.obsolete) removals.push({ name: child.name, box });
      }
      if (removals.length > 0) {
        const repairLimit = Math.min(
          qc.embeddedRepairLimit,
          qcAttemptsRemaining,
        );
        const repaired = await removeRegionsInPlace({
          removals,
          page: { base64: result.base64, mimeType: result.mimeType },
          config: project.config,
          imageModel,
          imageKey: key,
          size: spec.size,
          env,
          signal: options.signal,
          step: "embedded",
          strict: false,
          maxRemovals: repairLimit,
          deadlineAt: qcDeadlineAt,
          quality: qc.repairQuality,
          retries: actionTuning.retries,
          beforeAttempt: claimQcAttempt,
        });
        if (repaired) result = { ...result, base64: repaired.base64, mimeType: repaired.mimeType };
      }
    } catch (error) {
      if (options.signal?.aborted) throw error;
      // Best-effort; keep the un-repaired sheet rather than failing the render.
    }
  }

  // Make the white background true rather than merely requested. The prompt
  // asks for it, but the art-style reference simultaneously tells the model to
  // match the exemplar's texture and finish, and a textured exemplar wins often
  // enough to matter. Thumbnail crops and the cast lineup are both built on the
  // assumption of white, so it gets enforced here.
  //
  // Places are exempt: their cells are full scenes that legitimately run to the
  // cell edge, and flood-filling inward from the border would eat the artwork.
  if (
    qc.flattenBackground &&
    qc.budgetMs > 0 &&
    Date.now() < qcDeadlineAt &&
    anchor.type !== "place" &&
    env.composite.flattenSheetBackground
  ) {
    try {
      const flattened = await env.composite.flattenSheetBackground({
        base64: result.base64,
        mimeType: result.mimeType,
      });
      result = { ...result, base64: flattened.base64, mimeType: flattened.mimeType };
    } catch (error) {
      if (options.signal?.aborted) throw error;
      // Best-effort: an un-flattened sheet still works everywhere.
    }
  }

  const blobId = await env.saveImage(result.base64, result.mimeType);

  // Thumbnail: a crop of the sheet's own pixels, never a second generation.
  // Prefer the head close-up cell; fall back to the canonical whole-subject
  // cell for grids without one (objects, places).
  let thumbBlobId: string | undefined;
  // A restyle keeps the base grid/cell identities but moves legacy sheets onto
  // the canonical landscape canvas.
  const targetLayout = layoutOf(spec);
  const drawnLayout =
    restyle && baseLayout
      ? { ...baseLayout, width: targetLayout.width, height: targetLayout.height }
      : targetLayout;
  // An edit of an older place sheet keeps that sheet's own views, which were not
  // drawn from a layout: it must not claim the fixed set views.
  const { setViews: _claimed, ...withoutViews } = drawnLayout;
  const layout = editFromImage && !baseLayout?.setViews ? withoutViews : drawnLayout;
  if (env.composite.cropThumbnail) {
    try {
      const cell = layout.headCell ?? layout.bodyCell;
      const thumb = await env.composite.cropThumbnail({
        base64: result.base64,
        mimeType: result.mimeType,
        box: cellBox(layout, cell),
      });
      if (thumb) thumbBlobId = await env.saveImage(thumb.base64, thumb.mimeType);
    } catch {
      // The UI falls back to the full sheet when there's no thumbnail.
    }
  }

  return {
    blobId,
    mimeType: result.mimeType,
    thumbBlobId,
    layout,
    inputReferenceCount: submittedReferences.length,
    outputSize: spec.size,
    generation,
    // Provenance: contained anchors were used as IMAGES (track their version).
    // Plus a self-entry:
    // without recording the anchor's OWN signature at generation time, editing
    // its own description after the sheet exists had nothing to compare
    // against, so the portrait never flagged itself as out of date — the
    // description box could say one thing and the art another, forever.
    // `textOnly` because there's no separate "version of yourself" to track;
    // only the text signature drift matters here.
    references: [
      { anchorId: anchor.id, signature: anchorSignature(anchor), textOnly: true },
      ...containedAnchors.map((r) => ({
        anchorId: r.id,
        versionId: r.versions?.cursorId,
        signature: anchorSignature(r),
      })),
    ],
    prompt,
    label: restyle ? "New style" : options.edit?.trim() || (isIteration ? "Variation" : "Initial"),
    parentId: sourceNodeId,
    artStyleKey: artStyleKey(project.config.artStyle),
    render: buildRenderRecord({
      artStyle: project.config.artStyle,
      action: "anchorImage",
      outputSize: spec.size,
      generation,
      inputReferences: submittedReferences.map((reference) => ({
        role: reference.role ?? "subject",
        ...(reference.label ? { label: reference.label } : {}),
      })),
    }),
    ...(submittedLikeness && likenessCreatedAt !== undefined
      ? { consumedLikenessCreatedAt: likenessCreatedAt }
      : {}),
  };
}
