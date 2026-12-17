/**
 * Backend binding of the shared illustration pipeline (`core/pipeline/
 * illustrationRun`). Supplies blob IO via the Admin SDK, `sharp` compositing,
 * and server-held provider keys, so the worker runs the exact same orchestration
 * the client does.
 */
import { serverConfig } from "./config";
import {
  alphaCoverage,
  buildCoverWrapSeed,
  cropFraction,
  buildHoleMask,
  buildScaleChart,
  compositeMaskedRegion,
  cropSheetThumbnail,
  downscaleReference,
  flattenSheetBackground,
  samplePixels,
} from "./imaging";
import { downloadBlobBase64, uploadBlob } from "./storage";
import { withStep, withTextParams } from "./usage";
import type { TextCallParams } from "../../books-frontend/src/core/config/modelConfig";
import { getImageMasksConfig } from "./appConfig";
import { measureImageMaskPng } from "./imageMasks";
import type { FrameInsets } from "../../books-frontend/src/core/book/subjectInset";
import type { PipelineEnv } from "../../books-frontend/src/core/pipeline/illustrationRun";
import type { ResolvedModels } from "../../books-frontend/src/core/models/registry";
import type { ProviderId } from "../../books-frontend/src/core/config/options";
import type { ImageActionId } from "../../books-frontend/src/core/ai/actions";
import type { PromptContext } from "../../books-frontend/src/core/prompts/context";
import type { CapabilityOverrides } from "../../books-frontend/src/core/config/modelCapabilities";
import type { LayoutsConfig } from "../../books-frontend/src/core/config/layouts";
import {
  generationTuningFor,
  type GenerationTuningConfig,
} from "../../books-frontend/src/core/config/generationTuning";
import { loadLikenessPhotoForSubject } from "./likeness";

/** Longest a single text/vision call inside a render step may run (images keep their own limit). */
const STEP_TEXT_TIMEOUT_MS = Number(process.env.PIPELINE_STEP_TIMEOUT_MS) || 60_000;

function apiKeyFor(provider: ProviderId): string {
  const cfg = serverConfig();
  const key = provider === "openai" ? cfg.openaiApiKey : cfg.googleApiKey;
  if (!key) throw new Error(`The ${provider} provider is not configured on the server.`);
  return key;
}

const b64ToBuf = (b64: string) => Buffer.from(b64, "base64");
const bufToB64 = (buf: Buffer) => buf.toString("base64");

/**
 * Frame insets measured on this instance. A frame id names one immutable SVG,
 * so a measurement never goes stale.
 */
const measuredFrameInsets = new Map<string, Promise<number | null>>();

function measureFrame(id: string, url: string): Promise<number | null> {
  let pending = measuredFrameInsets.get(id);
  if (!pending) {
    pending = fetch(url)
      .then(async (res) => (res.ok ? measureImageMaskPng(Buffer.from(await res.arrayBuffer())) : null))
      .catch(() => null);
    measuredFrameInsets.set(id, pending);
    // A failed fetch is retried by the next render rather than remembered.
    void pending.then((v) => {
      if (v === null) measuredFrameInsets.delete(id);
    });
  }
  return pending;
}

/**
 * The frame catalog with every active frame's inset. Frames uploaded before
 * insets were recorded at upload are measured from their stored PNG.
 */
async function loadFrames() {
  const masks = await getImageMasksConfig();
  const insets: FrameInsets = {};
  await Promise.all(
    masks.assets
      .filter((asset) => !asset.archived)
      .map(async (asset) => {
        const inset = asset.safeInset ?? (await measureFrame(asset.id, asset.imageUrl));
        if (inset !== null) insets[asset.id] = inset;
      }),
  );
  return { masks, insets };
}

/** Build the worker's pipeline environment for a given user + resolved models. */
export function backendPipelineEnv(
  uid: string,
  models: ResolvedModels,
  prompts?: PromptContext,
  modelCapabilities?: CapabilityOverrides,
  layoutsConfig?: LayoutsConfig,
  generationTuning?: GenerationTuningConfig,
  imageAction: ImageActionId = "pageIllustration",
): PipelineEnv {
  const actionTuning = generationTuningFor(generationTuning, imageAction);
  const binding = (models.bindingModel ?? models.textModel).params;
  const stepParams: Record<string, TextCallParams | undefined> = {
    binding,
    embedded: binding,
    intent: (models.intentModel ?? models.textModel).params,
    localize: models.textModel.params,
  };
  return {
    models,
    imageAction,
    apiKeyFor,
    modelCapabilities,
    layoutsConfig,
    generationTuning,
    loadFrames,
    loadBlob: (id) => downloadBlobBase64(uid, id),
    loadLikenessPhotoForSubject: (projectId, subjectId) =>
      loadLikenessPhotoForSubject(uid, projectId, subjectId),
    saveImage: (base64, mimeType) => uploadBlob(uid, b64ToBuf(base64), mimeType),
    // Reference payload shrinker: multi-megabyte stored PNGs sent inline are the
    // main cause of stalled provider calls (a page with 4-5 anchor sheets can
    // exceed 10 MB base64). The pipeline only applies this to reference/vision
    // copies, never to mask-aligned images or compositing bases.
    async downscaleRef(image) {
      const small = await downscaleReference(
        b64ToBuf(image.base64),
        actionTuning.references.maxDimension,
        actionTuning.references.encodingQuality,
      );
      return small ? { base64: bufToB64(small.buf), mimeType: small.mimeType } : image;
    },
    // A text call inside a render runs with its own action's parameters (the
    // binding pass's "low" reasoning), not the provider's slow default.
    // Every text call inside a render step (locate, binding, lettering, checks) is a quick look at a
    // picture, not a screenplay. Without a bound timeout it ran for the provider's 210s default, and
    // when it hung the task burned its whole lease and was retried. The admin's own timeout for the
    // step still wins.
    runStep: (step, fn) => {
      const own = stepParams[step];
      return withStep(step, () =>
        withTextParams({ ...own, timeoutMs: own?.timeoutMs ?? STEP_TEXT_TIMEOUT_MS }, fn),
      );
    },
    composite: {
      async compositeMaskedRegion(input) {
        const out = await compositeMaskedRegion({
          original: b64ToBuf(input.originalBase64),
          edited: b64ToBuf(input.editedBase64),
          mask: b64ToBuf(input.maskBase64),
        });
        return { base64: bufToB64(out), mimeType: "image/png" };
      },
      async buildHoleMask(input) {
        const out = await buildHoleMask({
          page: b64ToBuf(input.pageBase64),
          box: input.box,
          paddingFrac: input.paddingFrac,
        });
        return { base64: bufToB64(out), mimeType: "image/png" };
      },
      async flattenSheetBackground(input) {
        const out = await flattenSheetBackground(b64ToBuf(input.base64));
        return { base64: bufToB64(out), mimeType: "image/png" };
      },
      async cropThumbnail(input) {
        const out = await cropSheetThumbnail(b64ToBuf(input.base64), input.box);
        return out ? { base64: bufToB64(out.buf), mimeType: out.mimeType } : null;
      },
      async buildScaleChart(input) {
        const out = await buildScaleChart(
          input.figures.map((f) => ({
            buf: b64ToBuf(f.base64),
            box: f.box,
            heightFraction: f.heightFraction,
          })),
        );
        return out ? { base64: bufToB64(out), mimeType: "image/png" } : null;
      },
      async buildCoverWrapSeed(input) {
        const out = await buildCoverWrapSeed({
          front: b64ToBuf(input.frontBase64),
          width: input.width,
          height: input.height,
          frontSource: input.frontSource,
          frontTarget: input.frontTarget,
        });
        return {
          seedBase64: bufToB64(out.seed),
          seedMime: "image/png",
          maskBase64: bufToB64(out.mask),
          maskMime: "image/png",
        };
      },
      async cropImage(input) {
        const out = await cropFraction(b64ToBuf(input.base64), input.rect);
        return { base64: bufToB64(out), mimeType: "image/png" };
      },
      samplePixels: (input) => samplePixels(b64ToBuf(input.base64), input.size),
      alphaCoverage: (input) => alphaCoverage(b64ToBuf(input.base64)),
    },
    prompts,
  };
}
