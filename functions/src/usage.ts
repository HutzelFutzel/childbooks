/**
 * Server-side AI usage + cost metering.
 *
 * Provider responses report TOKENS, never dollars, so we capture token usage
 * here and price it locally against the admin `appConfig/modelCosts` table. All
 * capture happens in ONE place: `meteredFetch` (wired into the backend provider
 * HTTP binding) clones each provider response, extracts the usage, and appends a
 * sample to the active `AsyncLocalStorage` collector. AI endpoints / the worker
 * run their work inside `withUsage(...)` and then `recordUsage(...)` prices and
 * persists the collected samples to `users/{uid}/usage` (+ aggregates).
 *
 * Because execution is server-side, the action label is assigned by us (never
 * the client), so attribution is authoritative.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { decisionUsage } from "../../books-frontend/src/core/providers/google/decision";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
import { getModelCostTable, getSparksConfig, recordImageCostSample } from "./appConfig";
import type { GenerationEstimateProfile } from "../../books-frontend/src/core/config/generationEstimateProfile";
import { recordFinanceEvent } from "./finance";
import {
  costForUsage,
  costKey,
  PUBLIC_IMAGE_ESTIMATE_USAGE,
  type UsageSample,
} from "../../books-frontend/src/core/config/modelCosts";
import type { ProviderId } from "../../books-frontend/src/core/config/options";
import { ALL_IMAGE_ACTION_IDS, type ImageActionId } from "../../books-frontend/src/core/ai/actions";
import type { ImageTier, TextCallParams } from "../../books-frontend/src/core/config/modelConfig";
import {
  learnFromRejection,
  prepareTextRequest,
  type PreparedTextRequest,
} from "../../books-frontend/src/core/providers/textParams";
import {
  isModelGoneResponse,
  requestModelOf,
  withRequestModel,
} from "../../books-frontend/src/core/providers/modelGone";
import { isKnownGone, modelFallbackAllowed, noteModelGone, planForGoneModel } from "./modelFallback";
import {
  NON_BILLABLE_GENERATION_STEPS,
  splitBillableUsage,
} from "../../books-frontend/src/core/billing/usageBilling";

function isImageAction(action: string): action is ImageActionId {
  return (ALL_IMAGE_ACTION_IDS as string[]).includes(action);
}

export interface UsageEvent {
  provider: ProviderId;
  model: string;
  modality: "text" | "image";
  usage: UsageSample;
  /**
   * The semantic pipeline step this call belongs to (e.g. "image", "binding",
   * "localize"), when the call site wrapped itself in {@link withStep}. Multiple
   * steps roll up into ONE action's cost; the step just lets an admin see the
   * per-step breakdown of that combined total.
   */
  step?: string;
  /**
   * Identifies the individual {@link withStep} INVOCATION this call was made
   * inside, as opposed to the step's label. A step that legitimately fans out
   * (one `subjectEdit` per subject) enters the scope once per unit of work and
   * so gets one id each, while a call retried inside a single scope reuses its
   * id — which is what lets {@link splitBillable} bill the work and absorb the
   * retry without having to guess which is which from the label alone.
   */
  stepId?: number;
  /** Wall-clock duration of the provider HTTP call, for latency telemetry. */
  durationMs?: number;
  /**
   * The provider never answered (timeout / abort), so there was no usage block
   * to read. The cost is a nominal per-image estimate: such a call may well have
   * been invoiced, and a cost that is booked as zero is a cost nobody sees.
   */
  estimated?: boolean;
}

/**
 * Steps that exist to fix the model's OWN output rather than to produce what
 * the user asked for: the anchor grid-count re-render, the duplicate-subject
 * erase, the embedded-anchor cleanup, the panel-count vision check that
 * triggers them, and the page redraw after the calm area under the words came
 * back too busy. They are metered, attributed and reported like every other
 * call — they just never reach the user's wallet. A reader shouldn't pay for
 * the model drawing a character twice. Under the `full` cost basis their cost
 * still reaches the price, as part of the window's average.
 */
export const NON_BILLABLE_STEPS = NON_BILLABLE_GENERATION_STEPS;

/** One provider call that failed: enough to tell which step broke, and why. */
export interface CallFailure {
  step?: string;
  provider: ProviderId;
  model: string;
  status?: number;
  error: string;
  durationMs: number;
}

/** Provider-call counters collected alongside usage events (incl. failures). */
export interface CallStats {
  /** Every provider HTTP attempt made inside the scope (incl. retries). */
  calls: number;
  /** Attempts that failed: non-2xx, network error, or timeout. */
  failures: number;
  /** The first few of those failures, kept so a run's log says what went wrong. */
  failed?: CallFailure[];
}

const FAILURES_KEPT = 6;

function noteFailure(stats: CallStats, failure: CallFailure): void {
  stats.failures += 1;
  const kept = (stats.failed ??= []);
  if (kept.length < FAILURES_KEPT) kept.push(failure);
}

/** Add one scope's counters (and the failures it kept) onto another's. */
export function addCallStats(into: CallStats, from: CallStats | undefined): void {
  if (!from) return;
  into.calls += from.calls;
  into.failures += from.failures;
  for (const failure of from.failed ?? []) {
    const kept = (into.failed ??= []);
    if (kept.length < FAILURES_KEPT) kept.push(failure);
  }
}

interface Collector {
  events: UsageEvent[];
  stats: CallStats;
}

const storage = new AsyncLocalStorage<Collector>();

/** One entry of the step scope: the label plus the invocation it belongs to. */
interface StepScope {
  step: string;
  id: number;
}

/**
 * Tracks the current semantic step. Separate from the usage collector so nested,
 * concurrent steps (e.g. parallel per-subject edits) each carry their own label
 * — AsyncLocalStorage propagates it through the awaited provider call that
 * `meteredFetch` records.
 */
const stepStorage = new AsyncLocalStorage<StepScope>();

/** Monotonic source of {@link StepScope} ids; only ever compared for equality. */
let nextStepId = 0;

/**
 * The admin's per-action text parameters (reasoning, temperature, output cap,
 * timeout) for provider calls made inside the scope. Applied to the request
 * body in {@link meteredFetch}, so no pipeline function has to thread them.
 */
const paramsStorage = new AsyncLocalStorage<TextCallParams>();

/**
 * Run `fn` with a fresh usage collector; provider calls inside are recorded.
 * `params` are the bound text action's call parameters, when there are any.
 */
export function withUsage<T>(
  fn: () => Promise<T>,
  params?: TextCallParams,
): Promise<{ value: T; events: UsageEvent[]; stats: CallStats }> {
  const collector: Collector = { events: [], stats: { calls: 0, failures: 0 } };
  const run = () =>
    storage.run(collector, async () => {
      try {
        const value = await fn();
        return { value, events: collector.events, stats: collector.stats };
      } catch (err) {
        // The work failed, but the provider calls it made were real. Hand them
        // to the surrounding spend ledger (if any) instead of dropping them with
        // the thrown error — see {@link runWithSpendLedger}.
        const ledger = ledgerStorage.getStore();
        if (ledger) {
          ledger.events.push(...collector.events);
          addCallStats(ledger.stats, collector.stats);
        }
        throw err;
      }
    });
  return params && Object.keys(params).length > 0 ? paramsStorage.run(params, run) : run();
}

/**
 * Provider spend that did not come with a delivered result: the calls behind
 * every {@link withUsage} scope that threw inside a {@link runWithSpendLedger}.
 */
export interface SpendLedger {
  events: UsageEvent[];
  stats: CallStats;
}

const ledgerStorage = new AsyncLocalStorage<SpendLedger>();

export function newSpendLedger(): SpendLedger {
  return { events: [], stats: { calls: 0, failures: 0 } };
}

/**
 * Run one attempt so that the provider calls of any scope that fails inside it
 * land in `ledger`. Without this a timed-out or rejected attempt left no trace:
 * `withUsage` threw before `meterAndSettle` could see its events, so the money
 * was spent and neither the finance stream nor the price window ever knew.
 */
export function runWithSpendLedger<T>(ledger: SpendLedger, fn: () => Promise<T>): Promise<T> {
  return ledgerStorage.run(ledger, fn);
}

/**
 * Cost the failed attempts of one unit already left behind. The first
 * successful sample recorded inside the scope takes it (once), so the price
 * window sees what the delivered render really cost the business.
 */
export interface CarriedCost {
  usd: number;
  imageCalls: number;
  consumed?: boolean;
}

const carryStorage = new AsyncLocalStorage<CarriedCost>();

export function runWithCarriedCost<T>(carry: CarriedCost, fn: () => Promise<T>): Promise<T> {
  return carryStorage.run(carry, fn);
}

/**
 * Tag every provider call made inside `fn` with a step label, so the collected
 * usage events (and their persisted line items) carry per-step attribution.
 * Combines with `withUsage`: the events still roll up into one action total.
 */
export function withStep<T>(step: string, fn: () => Promise<T>): Promise<T> {
  nextStepId += 1;
  return stepStorage.run({ step, id: nextStepId }, fn);
}

/**
 * Run `fn` with a text action's call parameters, for a text call made inside a
 * larger action (the binding pass inside a page render). The innermost scope wins.
 */
export function withTextParams<T>(params: TextCallParams | undefined, fn: () => Promise<T>): Promise<T> {
  return params && Object.keys(params).length > 0 ? paramsStorage.run(params, fn) : fn();
}

export interface BillableSplit {
  /** Events the user pays for — the work they actually requested. */
  billable: UsageEvent[];
  /** Internal quality-control work, absorbed by us (see {@link NON_BILLABLE_STEPS}). */
  unbilled: UsageEvent[];
}

/**
 * Split one action's provider calls into what the user asked for and what the
 * pipeline did to repair its own output. Pure, so both the settle path and the
 * estimate window can apply the exact same rule and never disagree about what
 * a render "costs".
 */
export function splitBillable(events: UsageEvent[]): BillableSplit {
  return splitBillableUsage(events);
}

function push(event: UsageEvent): void {
  const c = storage.getStore();
  if (!c) return;
  const scope = stepStorage.getStore();
  c.events.push(scope ? { ...event, step: scope.step, stepId: scope.id } : event);
}

function providerForHost(url: string): ProviderId | null {
  if (url.includes("api.openai.com")) return "openai";
  if (url.includes("generativelanguage.googleapis.com")) return "google";
  return null;
}

/** A call to Gemini's Decisions API (`/v1beta/decisions`): no `usageMetadata`, its own `usage` block. */
export function isDecisionCall(url: string): boolean {
  return /\/v1(beta)?\/decisions(\?|$)/.test(url);
}

/** Parse OpenAI/Gemini usage out of a parsed JSON body. */
function parseUsage(
  provider: ProviderId,
  url: string,
  reqModel: string | undefined,
  reqSize: string | undefined,
  body: unknown,
): UsageEvent | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;

  if (provider === "openai") {
    const isImage = url.includes("/images/");
    const usageRaw = b.usage as Record<string, unknown> | undefined;
    const model = (b.model as string | undefined) ?? reqModel ?? "unknown";
    if (isImage) {
      // Count the images the response actually carries rather than assuming one:
      // a body with no `data` produced nothing to bill for, and per-image pricing
      // has to scale with `n` when a call ever asks for more than one.
      const images = Array.isArray(b.data) ? b.data.length : 0;
      if (images === 0) return null;
      const sample: UsageSample = {
        inputTokens: num(usageRaw?.input_tokens),
        imageOutputTokens: num(usageRaw?.output_tokens),
        images,
        size: reqSize,
      };
      return { provider, model, modality: "image", usage: sample };
    }
    if (!usageRaw) return null;
    const details = usageRaw.prompt_tokens_details as Record<string, unknown> | undefined;
    const sample: UsageSample = {
      inputTokens: num(usageRaw.prompt_tokens),
      outputTokens: num(usageRaw.completion_tokens),
      cachedInputTokens: num(details?.cached_tokens),
    };
    return { provider, model, modality: "text", usage: sample };
  }

  // google, Decisions API: input tokens only, priced on the model's text row (output rate 0).
  if (isDecisionCall(url)) {
    const usage = decisionUsage(b);
    return usage ? { provider, model: reqModel ?? "unknown", modality: "text", usage } : null;
  }

  // google
  const meta = b.usageMetadata as Record<string, unknown> | undefined;
  if (!meta) return null;
  const model =
    (b.modelVersion as string | undefined) ?? modelFromGeminiUrl(url) ?? reqModel ?? "unknown";
  const modality = model.includes("image") ? "image" : "text";
  const promptTokens = num(meta.promptTokenCount);
  if (modality === "image") {
    // A safety-blocked prompt comes back 200 with a finishReason and no inline
    // data, so count the images the response really carries.
    const images = countGeminiImageParts(b);
    if (images === 0) return null;
    return {
      provider,
      model,
      modality,
      usage: {
        inputTokens: promptTokens,
        // Only the image tokens belong at the image-output rate. Thinking tokens
        // are billed as ordinary text output by the provider, so folding them in
        // here priced them at (typically) an order of magnitude too much.
        imageOutputTokens: num(meta.candidatesTokenCount),
        outputTokens: num(meta.thoughtsTokenCount),
        images,
        size: reqSize,
      },
    };
  }
  const sample: UsageSample = {
    inputTokens: promptTokens,
    outputTokens: num(meta.candidatesTokenCount) + num(meta.thoughtsTokenCount),
  };
  return { provider, model, modality, usage: sample };
}

/** How many inline images a Gemini generation response actually returned. */
function countGeminiImageParts(body: Record<string, unknown>): number {
  const candidates = body.candidates;
  if (!Array.isArray(candidates)) return 0;
  let images = 0;
  for (const candidate of candidates) {
    const parts = (candidate as { content?: { parts?: unknown } })?.content?.parts;
    if (!Array.isArray(parts)) continue;
    for (const part of parts) {
      if ((part as { inlineData?: unknown })?.inlineData) images += 1;
    }
  }
  return images;
}

function modelFromGeminiUrl(url: string): string | undefined {
  const m = url.match(/\/models\/([^:/?]+)/);
  return m?.[1];
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function modelFromRequestBody(init?: RequestInit): string | undefined {
  const body = init?.body;
  if (typeof body === "string") {
    try {
      const parsed = JSON.parse(body) as { model?: string };
      return parsed.model;
    } catch {
      return undefined;
    }
  }
  // Image EDITS (`/images/edits`) are multipart: the model is a form field, not
  // JSON. The response body does not echo the model, so without this an edit was
  // recorded as model "unknown" — priced as nothing and flagged as a lower bound,
  // which silently dropped every edit render from the cost totals.
  if (typeof FormData !== "undefined" && body instanceof FormData) {
    const m = body.get("model");
    return typeof m === "string" && m ? m : undefined;
  }
  return undefined;
}

/** The requested output size (e.g. "1024x1024"), used for size-based image pricing. */
function sizeFromRequest(init?: RequestInit): string | undefined {
  const body = init?.body;
  if (typeof body === "string") {
    try {
      const parsed = JSON.parse(body) as { size?: string };
      return parsed.size;
    } catch {
      return undefined;
    }
  }
  if (typeof FormData !== "undefined" && body instanceof FormData) {
    const s = body.get("size");
    return typeof s === "string" ? s : undefined;
  }
  return undefined;
}

/** Image calls should fail fast; healthy Gemini image renders take seconds. */
const IMAGE_PROVIDER_TIMEOUT_MS: Record<ProviderId, number> = {
  google: 90_000,
  openai: 240_000,
};
/**
 * Structured text can legitimately take longer than image generation,
 * especially a full screenplay from a reasoning model. Keep it below the
 * worker's four-minute task lease while no longer applying the image-only 90s
 * cutoff that caused production screenplay jobs to die.
 */
const TEXT_PROVIDER_TIMEOUT_MS: Record<ProviderId, number> = {
  google: 210_000,
  openai: 240_000,
};
const DEFAULT_TIMEOUT_MS = 240_000;

/**
 * Instance-wide cap on concurrent IMAGE generation calls. Each job caps its own
 * task pool, but parallel jobs multiply: 4 jobs x 3 tasks = 12 simultaneous
 * image calls on one API key, which trips provider rate limiting and produces
 * exactly the stalled-request pattern above. Queued FIFO, never rejects.
 */
const IMAGE_CALL_CONCURRENCY = 4;
let imageCallsInFlight = 0;
const imageCallWaiters: (() => void)[] = [];

async function acquireImageSlot(): Promise<() => void> {
  if (imageCallsInFlight >= IMAGE_CALL_CONCURRENCY) {
    await new Promise<void>((resolve) => imageCallWaiters.push(resolve));
  }
  imageCallsInFlight += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    imageCallsInFlight -= 1;
    imageCallWaiters.shift()?.();
  };
}

/** The provider's own words from an error body, short enough for a log line. */
function providerMessage(body: string): string {
  if (!body) return "";
  try {
    const json = JSON.parse(body) as { error?: { message?: unknown } | { message?: unknown }[]; message?: unknown };
    const error = Array.isArray(json.error) ? json.error[0] : json.error;
    const message = error?.message ?? json.message;
    if (typeof message === "string") return message.slice(0, 300);
  } catch {
    // not JSON
  }
  return body.slice(0, 300);
}

function abortReason(signal: AbortSignal): string {
  const reason: unknown = signal.reason;
  if (reason instanceof Error) return reason.name === "TimeoutError" ? "its deadline passed" : reason.message || reason.name;
  return typeof reason === "string" && reason ? reason : "aborted";
}

/** Did the request end because a deadline or an abort signal gave up on it? */
function isGivenUp(err: unknown): boolean {
  const name = (err as { name?: string } | null)?.name;
  return name === "TimeoutError" || name === "AbortError";
}

/** Is this an image GENERATION request (the expensive, rate-limited kind)? */
function isImageGenerationCall(provider: ProviderId, url: string, init?: RequestInit): boolean {
  if (provider === "openai") return url.includes("/images/");
  const model = modelFromGeminiUrl(url) ?? modelFromRequestBody(init) ?? "";
  return model.includes("image");
}

/**
 * A streamed answer (`text/event-stream`) carries its token counts in its own
 * events: OpenAI on the last one (`stream_options.include_usage`), Gemini a
 * running total on each. The body is passed through untouched while the last
 * count seen is kept, and booked once the stream ends. A stream that is broken
 * off (the reader pressed Stop, a deadline) is booked from the count it had
 * reached, or estimated from the text that came through when it had none: the
 * provider invoices what it wrote, read or not.
 *
 * The collector and step are taken here, at the call: the body is read later,
 * outside the async context that would otherwise say where it belongs.
 */
function meterEventStream(
  res: Response,
  provider: ProviderId,
  url: string,
  init: RequestInit | undefined,
  startedAt: number,
): Response {
  const collector = storage.getStore();
  const scope = stepStorage.getStore();
  const reqModel = modelFromRequestBody(init);
  const source = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let usage: UsageEvent | null = null;
  let textChars = 0;
  let booked = false;

  const read = (line: string) => {
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    try {
      const json = JSON.parse(payload) as Record<string, unknown>;
      const event = parseUsage(provider, url, reqModel, undefined, json);
      if (event) usage = event;
      textChars += streamedTextLength(json);
    } catch {
      // not an event we can read
    }
  };
  const book = (broken: boolean) => {
    if (booked || !collector) return;
    booked = true;
    const durationMs = Date.now() - startedAt;
    let event: UsageEvent | null = usage;
    if (!event && broken && textChars > 0) {
      const prompt = typeof init?.body === "string" ? init.body.length : 0;
      event = {
        provider,
        model: reqModel ?? modelFromGeminiUrl(url) ?? "unknown",
        modality: "text",
        usage: { inputTokens: Math.ceil(prompt / 4), outputTokens: Math.ceil(textChars / 4) },
        estimated: true,
      };
    }
    if (!event) return;
    const withStepScope = scope ? { ...event, step: scope.step, stepId: scope.id } : event;
    collector.events.push({ ...withStepScope, durationMs });
  };
  const scan = (text: string) => {
    buffer += text;
    let newline: number;
    while ((newline = buffer.indexOf("\n")) !== -1) {
      read(buffer.slice(0, newline).replace(/\r$/, ""));
      buffer = buffer.slice(newline + 1);
    }
  };

  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await source.read();
        if (done) {
          scan(decoder.decode());
          read(buffer.replace(/\r$/, ""));
          book(false);
          controller.close();
          return;
        }
        scan(decoder.decode(value, { stream: true }));
        controller.enqueue(value);
      } catch (err) {
        book(true);
        controller.error(err);
      }
    },
    async cancel(reason) {
      book(true);
      await source.cancel(reason).catch(() => {});
    },
  });
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

/** Characters of answer text one streamed event carries (OpenAI delta or Gemini parts). */
function streamedTextLength(json: Record<string, unknown>): number {
  const choices = json.choices as { delta?: { content?: unknown } }[] | undefined;
  if (Array.isArray(choices)) {
    const content = choices[0]?.delta?.content;
    return typeof content === "string" ? content.length : 0;
  }
  const candidates = json.candidates as { content?: { parts?: { text?: unknown }[] } }[] | undefined;
  if (!Array.isArray(candidates)) return 0;
  return (candidates[0]?.content?.parts ?? []).reduce(
    (sum, part) => sum + (typeof part.text === "string" ? part.text.length : 0),
    0,
  );
}

/**
 * Fetch wrapper that records token usage + call latency from provider
 * responses. It clones the response so the caller still consumes the body
 * normally. Failures never break the request — metering is best-effort.
 */
export async function meteredFetch(url: string, init?: RequestInit): Promise<Response> {
  const provider = providerForHost(url);
  const collector = storage.getStore();
  const imageGeneration = Boolean(provider && isImageGenerationCall(provider, url, init));
  const release =
    provider && imageGeneration ? await acquireImageSlot() : null;
  // A text call may move to the admin's stand-in model when its own is gone at the
  // provider (modelFallback.ts); one already known to be gone goes there at once.
  const mayStandIn = Boolean(provider && !imageGeneration && typeof init?.body === "string" && !isDecisionCall(url) && modelFallbackAllowed());
  if (provider && mayStandIn) {
    const asked = requestModelOf(provider, url, init!.body as string);
    if (asked && isKnownGone(provider, asked)) {
      const { fallback } = await planForGoneModel(provider, asked);
      const moved = fallback ? withRequestModel(provider, url, init!.body as string, fallback.id) : null;
      if (moved) {
        url = moved.url;
        init = { ...init, body: moved.body };
      }
    }
  }
  // Start the timeout clock only once the request actually goes out (time
  // spent queued in the semaphore must not eat into the request budget).
  // Every text request is prepared, with or without per-action parameters: what
  // a model refuses (a reasoning level, `temperature` on a reasoning model) is
  // left out even when the call site wrote it.
  const params = provider && !imageGeneration ? paramsStorage.getStore() ?? {} : undefined;
  let unparamedBody = typeof init?.body === "string" ? init.body : undefined;
  let prepared: PreparedTextRequest | undefined;
  if (provider && params && unparamedBody !== undefined) {
    prepared = prepareTextRequest(provider, url, unparamedBody, params);
    init = { ...init, body: prepared.body };
  }
  const timeoutMs = provider
    ? imageGeneration
      ? IMAGE_PROVIDER_TIMEOUT_MS[provider]
      : params?.timeoutMs ?? TEXT_PROVIDER_TIMEOUT_MS[provider]
    : DEFAULT_TIMEOUT_MS;
  const timeout = AbortSignal.timeout(
    timeoutMs,
  );
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  if (provider && collector) collector.stats.calls += 1;
  const startedAt = Date.now();
  const failed = (error: string, status?: number) => {
    if (!provider) return;
    const failure: CallFailure = {
      ...(stepStorage.getStore()?.step ? { step: stepStorage.getStore()!.step } : {}),
      provider,
      model: modelFromRequestBody(init) ?? modelFromGeminiUrl(url) ?? "unknown",
      ...(status !== undefined ? { status } : {}),
      error,
      durationMs: Date.now() - startedAt,
    };
    if (collector) noteFailure(collector.stats, failure);
    console.warn(
      `[provider] ${failure.provider} ${failure.model}${failure.step ? ` (${failure.step})` : ""} failed after ${Math.round(failure.durationMs / 100) / 10}s: ${error}`,
    );
  };
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal });
  } catch (err) {
    failed(
      timeout.aborted
        ? `no answer within ${Math.round(timeoutMs / 1000)}s`
        : init?.signal?.aborted
          ? `stopped by the caller (${abortReason(init.signal)})`
          : err instanceof Error
            ? err.message
            : String(err),
    );
    // A generation that ran until WE gave up on it was most likely still
    // invoiced. Book a nominal image so the attempt is not free on paper.
    if (provider && collector && imageGeneration && isGivenUp(err)) {
      push({
        provider,
        model: modelFromRequestBody(init) ?? modelFromGeminiUrl(url) ?? "unknown",
        modality: "image",
        usage: { ...PUBLIC_IMAGE_ESTIMATE_USAGE, size: sizeFromRequest(init) ?? PUBLIC_IMAGE_ESTIMATE_USAGE.size },
        durationMs: Date.now() - startedAt,
        estimated: true,
      });
    }
    throw err;
  } finally {
    release?.();
  }
  const durationMs = Date.now() - startedAt;
  if (!res.ok) {
    const body = await res.clone().text().catch(() => "");
    const message = providerMessage(body);
    failed(`${res.status} ${message}`.trim(), res.status);
    // The model refused a setting it was sent (a reasoning level, `temperature`). Remember the
    // refusal and ask once more without it: a setting that fits is a better answer than a failed
    // turn, and the failure above is still logged so the configuration can be corrected.
    if (provider && params && prepared && unparamedBody !== undefined && learnFromRejection(provider, prepared, res.status, message)) {
      const retried = { ...init, body: prepareTextRequest(provider, url, unparamedBody, params).body };
      if (collector) collector.stats.calls += 1;
      try {
        res = await fetch(url, { ...retried, signal });
      } catch (err) {
        failed(err instanceof Error ? err.message : String(err));
        throw err;
      }
      if (!res.ok) {
        const again = await res.clone().text().catch(() => "");
        failed(`${res.status} ${providerMessage(again)}`.trim(), res.status);
      }
    }
    // The model itself is gone (retired, renamed): the admin is alerted, and the call is
    // asked once more on another text slot the admin set for this provider. The failure
    // above stays in the run's record, so the stand-in is never invisible.
    if (provider && mayStandIn && unparamedBody !== undefined && !res.ok) {
      const refusal = await res.clone().text().catch(() => "");
      const asked = requestModelOf(provider, url, unparamedBody);
      if (asked && isModelGoneResponse(res.status, refusal)) {
        const plan = await planForGoneModel(provider, asked);
        noteModelGone(provider, asked, `${res.status} ${providerMessage(refusal)}`.trim(), plan);
        const moved = plan.fallback ? withRequestModel(provider, url, unparamedBody, plan.fallback.id) : null;
        if (moved) {
          url = moved.url;
          unparamedBody = moved.body;
          prepared = prepareTextRequest(provider, url, unparamedBody, params ?? {});
          init = { ...init, body: prepared.body };
          if (collector) collector.stats.calls += 1;
          try {
            res = await fetch(url, { ...init, signal });
          } catch (err) {
            failed(err instanceof Error ? err.message : String(err));
            throw err;
          }
          if (!res.ok) {
            const again = await res.clone().text().catch(() => "");
            failed(`${res.status} ${providerMessage(again)}`.trim(), res.status);
          }
        }
      }
    }
  }
  try {
    if (provider && collector) {
      const contentType = res.headers.get("content-type") ?? "";
      // Only a SUCCESSFUL response describes work the provider will invoice us
      // for. An error body still parses as JSON, and the OpenAI image branch
      // below infers `images: 1` from the endpoint rather than from a usage
      // block — so metering a 429 would bill the user a full image for a render
      // that never happened. Failures are counted in `stats`, never priced.
      if (res.ok && contentType.includes("application/json")) {
        const reqModel = modelFromRequestBody(init);
        const reqSize = sizeFromRequest(init);
        const json = await res.clone().json();
        const event = parseUsage(provider, url, reqModel, reqSize, json);
        if (event) push({ ...event, durationMs });
      } else if (res.ok && contentType.includes("text/event-stream") && res.body) {
        res = meterEventStream(res, provider, url, init, startedAt);
      }
    }
  } catch {
    // best-effort
  }
  return res;
}

export interface RecordUsageOptions {
  /** The project the action ran for (per-project cost attribution). */
  projectId?: string;
  /** Exact model/quality/render policy used for apples-to-apples estimates. */
  estimateProfile?: GenerationEstimateProfile;
  /** Provider call/failure counters from the same `withUsage` scope. */
  stats?: CallStats;
  /** The action run these calls belong to (see `actionRun.ts`). */
  runId?: string;
  /** This project's 1-based sequence number for the user, when known. */
  projectSeq?: number;
}

/** Priced totals for one action's calls — the input to the run record + settle. */
export interface UsageTotals {
  /** Every priced call, charged or not. */
  totalUsd: number;
  /** The portion the user pays for. */
  billableUsd: number;
  /** Internal quality-control cost we absorb. */
  unbilledUsd: number;
  /** False when any model had no configured rate (totals are a lower bound). */
  knownCost: boolean;
  costByStep: Record<string, number>;
  callsByStep: Record<string, number>;
  /**
   * Cost by the kind of PROVIDER CALL: image generation versus text/vision.
   * An image action's helper calls (binding, localize, the grid check) are text
   * calls, so this is how an admin sees what the pictures themselves cost.
   */
  imageCallsUsd: number;
  textCallsUsd: number;
  /** `${provider}:${model}` of the first image call, for the estimate window. */
  imageModelKey: string | null;
  /** Total tokens across every call. */
  tokens: number;
}

/**
 * Which side of the books an action's spend belongs to. An image action owns
 * every call it makes, helper text calls included — they exist only to produce
 * the picture. Everything else is text work (story, screenplay, guide chat).
 */
export type CostGroup = "image" | "text";

export function costGroupOf(action: string): CostGroup {
  return isImageAction(action) ? "image" : "text";
}

function emptyTotals(): UsageTotals {
  return {
    totalUsd: 0,
    billableUsd: 0,
    unbilledUsd: 0,
    imageCallsUsd: 0,
    textCallsUsd: 0,
    knownCost: true,
    costByStep: {},
    callsByStep: {},
    imageModelKey: null,
    tokens: 0,
  };
}

/** How long raw per-call line items are kept (a TTL policy reads `expiresAt`). */
const USAGE_TTL_MS = 180 * 86_400_000;

/**
 * Price the collected usage events and persist them under the user's space.
 * Writes immutable line items and increments period aggregates, and appends a
 * `providerCost` finance event so the admin dashboard sees every dollar of AI
 * spend (charged or free). Best-effort: never throws into the calling request.
 */
export async function recordUsage(
  uid: string,
  action: string,
  events: UsageEvent[],
  tier?: ImageTier,
  opts: RecordUsageOptions = {},
): Promise<UsageTotals> {
  if (!uid) return emptyTotals();
  try {
    ensureAdmin();
    const costs = await getModelCostTable();
    const db = getFirestore();
    const at = Date.now();
    const period = new Date(at).toISOString().slice(0, 7); // YYYY-MM
    const usageCol = db.collection(`users/${uid}/usage`);
    const aggRef = db.doc(`users/${uid}/usageAggregates/${period}`);

    // The user pays for what they asked for; repair passes are on us. Both are
    // written as line items — only the billable half reaches the wallet.
    const { billable, unbilled } = splitBillable(events);
    const unbilledSet = new Set(unbilled);

    const totals = emptyTotals();
    let totalCost = 0;
    let knownCost = true;
    let totalTokens = 0;
    let imageModelKey: string | null = null;
    const batch = db.batch();
    for (const e of events) {
      const cost = costForUsage(costs.models[costKey(e.provider, e.model)], e.usage);
      const billable = !unbilledSet.has(e);
      if (cost == null) knownCost = false;
      else {
        totalCost += cost;
        if (billable) totals.billableUsd += cost;
        else totals.unbilledUsd += cost;
        if (e.modality === "image") totals.imageCallsUsd += cost;
        else totals.textCallsUsd += cost;
        const step = e.step ?? "unlabeled";
        totals.costByStep[step] = round6((totals.costByStep[step] ?? 0) + cost);
      }
      const stepKey = e.step ?? "unlabeled";
      totals.callsByStep[stepKey] = (totals.callsByStep[stepKey] ?? 0) + 1;
      if (e.modality === "image" && !imageModelKey) imageModelKey = costKey(e.provider, e.model);
      const tokens =
        (e.usage.inputTokens ?? 0) +
        (e.usage.outputTokens ?? 0) +
        (e.usage.imageInputTokens ?? 0) +
        (e.usage.imageOutputTokens ?? 0);
      totalTokens += tokens;
      batch.set(usageCol.doc(), {
        action,
        provider: e.provider,
        model: e.model,
        modality: e.modality,
        usage: e.usage,
        costUsd: cost,
        // Whether this call reached the user's wallet — the QC tax is the sum
        // of everything marked false.
        billable,
        // Per-step attribution so an admin can break one action's combined cost
        // into its steps (e.g. image vs binding vs localize).
        ...(e.step ? { step: e.step } : {}),
        ...(e.estimated ? { estimated: true } : {}),
        // Call latency, so slow steps/models are visible in cost intelligence.
        ...(typeof e.durationMs === "number" ? { durationMs: e.durationMs } : {}),
        // Stamp the tier on image line items so cost intelligence can facet by it.
        ...(tier && e.modality === "image" ? { tier } : {}),
        ...(opts.projectId ? { projectId: opts.projectId } : {}),
        // Line items roll up into `actionRuns`, which are kept indefinitely;
        // the raw calls age out under a TTL policy on this field.
        ...(opts.runId ? { runId: opts.runId } : {}),
        ...(typeof opts.projectSeq === "number" ? { projectSeq: opts.projectSeq } : {}),
        at,
        expiresAt: at + USAGE_TTL_MS,
      });
    }
    totals.totalUsd = round6(totalCost);
    totals.billableUsd = round6(totals.billableUsd);
    totals.unbilledUsd = round6(totals.unbilledUsd);
    totals.imageCallsUsd = round6(totals.imageCallsUsd);
    totals.textCallsUsd = round6(totals.textCallsUsd);
    totals.knownCost = knownCost;
    totals.imageModelKey = imageModelKey;
    totals.tokens = totalTokens;
    const failures = opts.stats?.failures ?? 0;
    if (events.length > 0 || failures > 0) {
      batch.set(
        aggRef,
        {
          period,
          tokens: FieldValue.increment(totalTokens),
          costUsd: FieldValue.increment(totalCost),
          ...(failures > 0 ? { failedCalls: FieldValue.increment(failures) } : {}),
          // Flags any unpriced model so the admin knows the total is a lower bound.
          hasUnpricedModels: knownCost ? FieldValue.delete() : true,
          updatedAt: at,
        },
        { merge: true },
      );
      await batch.commit();
    }

    // Every dollar of provider spend lands in the finance stream — including
    // spend behind actions that are FREE in Sparks (that subsidy is a real cost).
    if (totalCost > 0) {
      await recordFinanceEvent({
        category: "sparks",
        kind: "providerCost",
        amountUsd: -totalCost,
        uid,
        projectId: opts.projectId,
        ...(opts.runId ? { ref: `providerCost_${opts.runId}` } : {}),
        meta: {
          action,
          // Stamped at write time: the stream is immutable, so a cost that
          // didn't record which side it belongs to can't be split later without
          // guessing from the action name.
          group: costGroupOf(action),
          imageCallsUsd: totals.imageCallsUsd,
          textCallsUsd: totals.textCallsUsd,
          ...(tier ? { tier } : {}),
          ...(knownCost ? {} : { partial: true }),
          ...(opts.runId ? { runId: opts.runId } : {}),
          ...(typeof opts.projectSeq === "number" ? { projectSeq: opts.projectSeq } : {}),
        },
      });
    }
    const basis = (await getSparksConfig()).estimation.costBasis;
    // The repair passes no reader is charged for individually. Booked as waste
    // (not as a Spark discount) so "what our quality control costs us" is one
    // query away; `forwardedToPrice` says whether the price average recovers it.
    if (totals.unbilledUsd > 0) {
      await recordFinanceEvent({
        category: "waste",
        kind: "qcCost",
        amountUsd: 0, // the dollars are already booked by `providerCost` above
        uid,
        projectId: opts.projectId,
        meta: {
          action,
          ...(tier ? { tier } : {}),
          unbilledUsd: totals.unbilledUsd,
          forwardedToPrice: basis === "full",
          steps: unbilled.map((e) => e.step ?? "unlabeled"),
          ...(opts.runId ? { runId: opts.runId } : {}),
        },
      });
    }
    // Failed/timed-out provider attempts: persisted as waste markers so the
    // failure rate (and any silently-billed timeouts) are visible in admin.
    if (failures > 0) {
      await recordFinanceEvent({
        category: "waste",
        kind: "failedCalls",
        amountUsd: 0,
        uid,
        projectId: opts.projectId,
        meta: { action, failures, calls: opts.stats?.calls ?? failures, ...(tier ? { tier } : {}) },
      });
    }

    // Feed the rolling window that powers Spark estimate ranges. Only a fully
    // priced render qualifies — a partial cost would skew the range.
    //
    // Every model/quality/render/reference/call-count profile keeps its own
    // window. There is no fallback from a sparse high-quality profile to low
    // quality (or from a multi-call edit to a one-call fresh render).
    //
    // A reader is always charged the quote they confirmed, never the run's own
    // cost, so this sample only decides the NEXT quotes. Under the `full`
    // basis it is everything the render cost — retries and repair passes
    // included — and the window's statistic spreads that overhead across every
    // reader instead of absorbing it. The `requested` basis keeps the old rule.
    // What the unit's earlier, failed attempts cost is part of what this
    // delivered render cost: taken once, by the first sample recorded for it.
    const carry = carryStorage.getStore();
    const carried =
      basis === "full" && opts.estimateProfile && carry && !carry.consumed && carry.usd > 0 ? carry : null;
    const sampleUsd = (basis === "full" ? totals.totalUsd : totals.billableUsd) + (carried?.usd ?? 0);
    if (tier && knownCost && sampleUsd > 0 && isImageAction(action)) {
      // Sanity clamp: a sample wildly above the model's nominal per-image rate
      // is a misconfigured cost entry or an outlier batch — don't poison the
      // window (and with it the pre-flight reserve) for the next 10 calls. The
      // ceiling scales with the image calls the sample actually pays for, so a
      // render that legitimately needed a retry is never mistaken for one.
      const nominal = imageModelKey
        ? costForUsage(costs.models[imageModelKey], PUBLIC_IMAGE_ESTIMATE_USAGE)
        : null;
      const counted = basis === "full" ? events : billable;
      const imageCalls = Math.max(
        1,
        counted.filter((e) => e.modality === "image").length + (carried?.imageCalls ?? 0),
      );
      const ceiling = nominal != null && nominal > 0 ? nominal * 10 * imageCalls : null;
      const outlier = ceiling != null && sampleUsd > ceiling;
      if (carried) carried.consumed = true;
      if (!outlier && opts.estimateProfile) {
        await recordImageCostSample(action, tier, sampleUsd, opts.estimateProfile, {
          projectId: opts.projectId,
          rate: nominal,
          basis,
        });
      }
    }
    return totals;
  } catch {
    // Metering must never break generation.
    return emptyTotals();
  }
}

function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}
