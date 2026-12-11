/**
 * Provider abstraction. Adding a new provider means implementing these
 * interfaces in a new folder and registering it in ./index.ts — no UI changes.
 */
import type { z } from "zod";
import type { ProviderId } from "../config/options";
import type { ImageFormat, ImageQuality } from "../config/modelCapabilities";

export interface ProviderCredentials {
  apiKey: string;
}

export interface RawModel {
  id: string;
  displayName?: string;
  /** Generation methods / capabilities reported by the provider, if any. */
  capabilities?: string[];
}

export interface TextMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface TextRequest {
  model: string;
  messages: TextMessage[];
  temperature?: number;
  maxOutputTokens?: number;
  signal?: AbortSignal;
}

export interface TextResponse {
  text: string;
  model: string;
}

/** An image attached to a (vision) request, e.g. for subject localization. */
export interface InputImage {
  /** base64-encoded image data (no data: prefix). */
  base64: string;
  mimeType: string;
  /**
   * Caption emitted as a text part immediately before this image so the model
   * can bind "Image (n)" in the prompt to the right picture.
   */
  label?: string;
}

export interface StructuredRequest<T> {
  model: string;
  messages: TextMessage[];
  schema: z.ZodType<T>;
  /**
   * Name for the schema. OpenAI's structured-output endpoint requires one
   * (`^[A-Za-z0-9_-]{1,64}$`); Gemini ignores it. Each provider converts this
   * Zod schema into its own JSON-Schema subset — see `providers/google/schema.ts`
   * and `providers/openai/schema.ts`.
   */
  schemaName?: string;
  /**
   * Images appended to the final user message for vision-capable models. Used by
   * the localization step to find where a subject sits inside a page image.
   */
  images?: InputImage[];
  temperature?: number;
  /** Upper bound for structured responses that may contain many book pages. */
  maxOutputTokens?: number;
  signal?: AbortSignal;
  /**
   * Follow the answer as it is written. When set, the provider streams the
   * response and calls this with the raw text so far (partial JSON) on every
   * piece that arrives; the promise still resolves with the parsed, validated
   * whole. A model or account that cannot stream answers in one piece instead,
   * so callers must not depend on being called at all.
   */
  onText?: (soFar: string) => void;
  /**
   * Follow the model's thinking while it streams (with `onText` only): called
   * with the thought summaries so far. Only providers and models that
   * summarize their thinking call it (Gemini's thinking models); callers must
   * not depend on being called at all.
   */
  onThought?: (soFar: string) => void;
}

/** A reference image fed to image generation for consistency (e.g. anchors). */
export interface ReferenceImage {
  /** base64-encoded image data (no data: prefix). */
  base64: string;
  mimeType: string;
  /**
   * Short caption describing what this image is (e.g. an anchor's name). Used to
   * emit a labeled text part immediately before the image so providers reliably
   * bind the caption to the correct image rather than guessing from order.
   */
  label?: string;
  /**
   * What this reference is for:
   *   - "subject": an appearance reference (an anchor/character/place).
   *   - "likeness": a one-use real-person photo. Preserve recognizable facial
   *     identity and key physical traits, but not its photographic style,
   *     background, pose or incidental clothing.
   *   - "sourceArt": an existing illustration of this character. Preserve
   *     identity, design, outfit and colours; extract from any background.
   *     Rendering is kept when this drawing is the book's look, otherwise
   *     redrawn in the book's art style.
   *   - "composition": the previous/current page, used only for layout & pose.
   *   - "relation": a related subject for context (a relative to resemble, or an
   *     object/place contained in the subject being drawn).
   *   - "style": an art-style exemplar — only its rendering technique/palette/
   *     texture should be copied, never its subjects, layout or composition.
   *   - "scale": a size chart of several characters on one ground line — only
   *     their relative heights should be copied, never their poses or spacing.
   *   - "placePage": another page of the book in the same place. Only the place
   *     (what stands where) should be copied, never its characters or framing.
   *   - "restyleBase": the image being re-rendered in a new art style. Its
   *     CONTENT must be reproduced exactly (subjects, layout, poses, framing);
   *     only the rendering technique changes. Never "match this exactly", which
   *     would preserve the very style we're replacing.
   */
  role?:
    | "subject"
    | "likeness"
    | "sourceArt"
    | "composition"
    | "relation"
    | "style"
    | "scale"
    | "placePage"
    | "restyleBase";
}

export interface ImageRequest {
  model: string;
  prompt: string;
  /** WxH, e.g. "1024x1024". Providers map this to supported sizes. */
  size?: string;
  /**
   * Rendering quality hint. Lower quality is dramatically faster/cheaper and is
   * used for in-place region edits where final fidelity matters less. Providers
   * that don't support it (e.g. Gemini) ignore it.
   */
  quality?: ImageQuality;
  /** Provider-named output resolution tier, e.g. Gemini's "2K". */
  resolution?: string;
  /** Resolved output controls. Unsupported best-effort intent is removed earlier. */
  output?: {
    format?: ImageFormat;
    background?: "opaque" | "transparent" | "auto";
    /** JPEG/WebP compression quality, 0..100. */
    compression?: number;
  };
  /** Reference images for character/place consistency. */
  references?: ReferenceImage[];
  /**
   * Optional inpainting mask (PNG with transparent areas marking the region to
   * regenerate). Applied against the first reference image. Provider support
   * varies; ignored by providers that lack a mask/edit endpoint.
   */
  mask?: ReferenceImage;
  /**
   * Whether rendered text belongs in the output (cover typography). Default
   * false, which lets providers that interleave caption text parts with the
   * reference images (Gemini) close with a hard "never draw these captions"
   * instruction — without it, labels get baked into the artwork.
   */
  allowText?: boolean;
  signal?: AbortSignal;
}

export interface ImageResult {
  /** base64-encoded image (no data: prefix). */
  base64: string;
  mimeType: string;
  model: string;
}

export interface TextProvider {
  readonly provider: ProviderId;
  listModels(creds: ProviderCredentials, signal?: AbortSignal): Promise<RawModel[]>;
  generateText(creds: ProviderCredentials, req: TextRequest): Promise<TextResponse>;
  generateStructured<T>(
    creds: ProviderCredentials,
    req: StructuredRequest<T>,
  ): Promise<T>;
}

export interface ImageProvider {
  readonly provider: ProviderId;
  generateImage(creds: ProviderCredentials, req: ImageRequest): Promise<ImageResult>;
}

// ---- Decisions ---------------------------------------------------------------------------------

/**
 * One typed question for a decision model. Provider-neutral: each adapter maps
 * it onto its own wire format (Gemini's Decisions API: `noul`, `choice`, `score`).
 */
export type DecisionQuestion =
  | {
      type: "yesNo";
      instructions: string;
    }
  | {
      type: "choice";
      instructions: string;
      /**
       * Option key → what it means. 2 to 255 options. A choice always spreads its
       * probability over these, even when none fits, so give a catch-all option
       * (e.g. "unclear") whenever "none of them" is a real answer.
       */
      options: Record<string, string>;
    }
  | {
      type: "score";
      instructions: string;
      /** Ordered levels, lowest first. 2 to 255 (2 to 10 recommended). */
      levels: string[];
    };

/** The answer to one {@link DecisionQuestion}. Every probability is in [0, 1]. */
export type DecisionAnswer =
  | {
      type: "yesNo";
      /** Probability of "yes". */
      yes: number;
      /** Probability that the more likely side is right: max(yes, 1 - yes). */
      confidence: number;
    }
  | {
      type: "choice";
      /** The most likely option key. */
      choice: string;
      probabilities: Record<string, number>;
      /** Probability of `choice`. */
      confidence: number;
    }
  | {
      type: "score";
      /** Probability-weighted level index (fractional), 0 = the first level. */
      score: number;
      /** Level index (as a string) → probability. */
      probabilities: Record<string, number>;
      /** Probability of the most likely level. */
      confidence: number;
    };

export interface DecisionRequest {
  model: string;
  /** What the questions are about. Text only for now; never empty. */
  input: string;
  /** Question key ([A-Za-z0-9_-], 1–64 chars) → question. 1 to 1,000 questions. */
  questions: Record<string, DecisionQuestion>;
  signal?: AbortSignal;
}

export interface DecisionResponse {
  /** Keyed like the request's questions; every question asked is answered. */
  answers: Record<string, DecisionAnswer>;
  /** Input tokens the provider reported (decisions produce no output tokens). */
  inputTokens?: number;
  model: string;
}

/** A provider's decision endpoint. Not every provider has one (see `getDecisionProvider`). */
export interface DecisionProvider {
  readonly provider: ProviderId;
  decide(creds: ProviderCredentials, req: DecisionRequest): Promise<DecisionResponse>;
}
