/**
 * Client for the server-side AI execution endpoints (`/ai/*`).
 *
 * Interactive AI no longer runs in the browser: these helpers POST a project
 * snapshot to the backend, which resolves the model from the admin config, runs
 * the shared pipeline with the server-held key, meters usage, and returns the
 * render/result. The caller folds the result into the project's version trees
 * (single writer), exactly like the job-reconcile path does.
 */
import type { PageSceneRequest, PageSceneResult } from "../core/book/pageScene";
import { backendFetch } from "./backend";
import { useAuthStore } from "../state/authStore";
import { useSparksUiStore } from "../state/sparksUiStore";
import type { Anchor, GuideEntry, Project, ScreenplayDoc, StoryBrief, StoryPremise } from "../core/types";
import { slimProjectForRender } from "../core/book/slimProject";
import type { BookLanguageId } from "../core/config/bookLanguages";
import type { BookTranslation } from "../core/pipeline/lineTranslate";
import type { LineTextWrite } from "../core/book/languageEdits";
import { bindProjectLikenessPhotos } from "./likeness";
import type { AnchorRender, AnchorRunOptions } from "../core/pipeline/anchorRun";
import type { PolishReason } from "../core/pipeline/storyDraft";
import { STORY_STEP_IDS, type PolishSummary, type StoryStepId } from "../core/pipeline/storySteps";
import type { ExtractArtStyleResult } from "../core/pipeline/styleExtract";
import type { ExtractArtLookResult } from "../core/pipeline/lookExtract";
import type { IllustrationRender, IllustrationRunOptions } from "../core/pipeline/illustrationRun";
import { IntentAmbiguousError } from "../core/pipeline/intentResolve";
import type { GuideTurn, GuideTurnResult } from "../core/pipeline/guideInterpret";
import { ProviderError, type ProviderErrorKind } from "../core/errors";
import type { ImageTier } from "../core/config/modelConfig";
import type {
  GenerationQuote,
  GenerationQuotePurpose,
  GenerationQuoteUnit,
} from "../core/billing/generationQuote";
import type { ManuscriptCast } from "../core/guide/ownWords";
import type { OpeningReading } from "../core/guide/manuscript";
import type { DecisionFallbackReason, DecisionSource } from "../core/ai/decision";
import type { GuideEventDetail, GuideEventKind } from "../core/guide/events";

export { IntentAmbiguousError };

/** Thrown when the backend rejects an AI action for lack of Sparks (HTTP 402). */
export class InsufficientSparksError extends Error {
  constructor(
    message: string,
    public balance: number,
    public needed: number,
  ) {
    super(message);
    this.name = "InsufficientSparksError";
  }
}

interface ErrorBody {
  error?: {
    message?: string;
    code?: string;
    kind?: ProviderErrorKind;
    retryable?: boolean;
    balance?: number;
    needed?: number;
    candidates?: { anchorId: string; name: string; brief?: string }[];
  };
}

/**
 * The error a failed `/ai/*` reply stands for, with what the reader is shown
 * alongside it (the wallet, the sign-in dialog). Shared by one-piece replies
 * and by the error line that ends a streamed one.
 */
function aiError(status: number, parsed: ErrorBody | null): Error {
  const message = parsed?.error?.message ?? `Request failed (${status}).`;
  if (status === 409 && parsed?.error?.code === "intent_ambiguous") {
    return new IntentAmbiguousError(message, parsed.error.candidates ?? []);
  }
  // Out of Sparks → full accounts get the wallet (pre-suggesting a pack that
  // covers the shortfall); guests/unverified users can't buy, so the next
  // Sparks for them come from the signup/verify bonus — open the auth dialog.
  if (status === 402 && parsed?.error?.code === "insufficient_sparks") {
    const balance = parsed.error.balance ?? 0;
    const needed = parsed.error.needed ?? 0;
    if (useAuthStore.getState().accessLevel === "full") {
      useSparksUiStore.getState().openWallet(Math.max(0, needed - balance));
    } else {
      useAuthStore.getState().openAuthDialog();
    }
    return new InsufficientSparksError(message, balance, needed);
  }
  // An upstream provider failure keeps its KIND across the wire, so the
  // toast can say "the AI service took too long" instead of relaying a raw
  // provider string. Rebuilt as a real ProviderError so every consumer of
  // `describeError` / `isAbortError` behaves the same as it does in-process.
  if (parsed?.error?.code === "provider_error" && parsed.error.kind) {
    return new ProviderError(message, {
      kind: parsed.error.kind,
      status: status,
      retryable: parsed.error.retryable,
    });
  }
  return new Error(message);
}

async function postAi<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await backendFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    let parsed: ErrorBody | null = null;
    try {
      parsed = (await res.json()) as ErrorBody;
    } catch {
      parsed = null;
    }
    throw aiError(res.status, parsed);
  }
  return (await res.json()) as T;
}

/**
 * Tell the backend a project exists and where the user is in it.
 *
 * Books live in the user's own KV space, so the backend otherwise only learns
 * about one when it renders something for it — which makes abandoned projects
 * invisible to analysis, and those are the ones worth understanding. Fire and
 * forget: this is telemetry, and a failed beacon must never surface to the
 * person writing a story.
 */
export function touchProjectRemote(args: {
  projectId: string;
  stage?: string;
  title?: string;
  /** True when the reader has reached the finished-book preview. */
  previewed?: boolean;
  /** Another milestone the browser observed. The server accepts a closed list. */
  reached?: "previewed" | "finished" | "setupLocked";
  /** How a guest arrived, sent with a new book (see `guestArrivalSummary`). */
  arrival?: { first: string; latest: string; tokens: string[] } | null;
}): Promise<boolean> {
  // Resolves to whether the server took it, never rejects: callers that care
  // (the milestone beacon, which must not mark a book as reported when the
  // request failed) read the answer; everyone else can ignore it.
  return postAi<{ ok: boolean }>("/ai/project-touch", args)
    .then((result) => result?.ok !== false)
    .catch(() => false);
}

/**
 * Tell the backend a book was deleted, so the admin library can say so instead of
 * listing a book with nothing behind it. Same contract as {@link touchProjectRemote}:
 * telemetry, fire and forget, never rejects. Display only on the server — the book's
 * own document stays the authority — so a lost beacon costs nothing but a stale badge.
 */
export function forgetProjectRemote(projectId: string): Promise<boolean> {
  return postAi<{ ok: boolean }>("/ai/project-forget", { projectId })
    .then((result) => result?.ok !== false)
    .catch(() => false);
}

/** Strip non-serializable fields (AbortSignal) from run options for the wire. */
function serializableOptions<T extends { signal?: AbortSignal }>(options: T): Omit<T, "signal"> {
  const { signal: _signal, ...rest } = options;
  return rest;
}

export interface AnalyzeResult {
  summary: string;
  /** A short title in the book's language, when the analysis invented one. */
  title?: string;
  /** Subtitle ideas in the book's language; older servers send none. */
  subtitles?: string[];
  anchors: Anchor[];
  model: string;
  /** Private contained-subject dependencies, keyed by name until reconciliation. */
  embeddings?: { container: string; subject: string }[];
}

export interface StoryDraftResult {
  title: string;
  story: string;
  /** Front-cover subtitle ideas written with the story (drafts only). */
  subtitles?: string[];
  /**
   * The reading of this draft, returned with its words: who is in it, and the
   * places and things that recur. Missing from older servers, and for a cast
   * with uploaded drawings, which is read on its own.
   */
  analysis?: Omit<AnalyzeResult, "title" | "subtitles">;
}

export interface StoryFitResult {
  verdict: "good" | "minor" | "mismatch";
  headline: string;
  notes: string[];
  /** Per-quality calibration against the age band's rubric. */
  dimensions?: { id: string; fit: "typical" | "lighter" | "heavier" }[];
  /**
   * The age band and its revision at the time of the read. A later edit to the
   * band changes what "right for this age" means, which outdates the read just
   * as surely as editing the story does.
   */
  profileId?: string;
  profileRevision?: number;
}

/** Ask the backend to write the story described by the brief. */
const POLISH_REASONS: readonly PolishReason[] = ["names", "rules", "longer", "shorter", "sentences", "review", "lineEdit", "critique", "revision", "verse"];
function isPolishReason(value: unknown): value is PolishReason {
  return POLISH_REASONS.includes(value as PolishReason);
}

/** What a draft that is being written has shown so far. */
export type StoryDraftStreamEvent =
  | { type: "idea"; title: string; hook: string }
  | { type: "writing"; title: string; story: string }
  | { type: "polishing"; reason: PolishReason }
  | { type: "step"; step: StoryStepId; state: "start" | "end"; ok: boolean }
  | { type: "summary"; summary: PolishSummary }
  | { type: "thinking"; headline: string };

function isStoryStep(value: unknown): value is StoryStepId {
  return (STORY_STEP_IDS as readonly unknown[]).includes(value);
}

/** A summary from the stream, every count a whole number of at least 0. */
function readPolishSummary(raw: unknown): PolishSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);
  return {
    editorFixes: count(r.editorFixes),
    reviewFixes: count(r.reviewFixes),
    verseFixes: count(r.verseFixes),
    lineEdits: count(r.lineEdits),
    revised: r.revised === true,
  };
}

/**
 * Write the story, following it as it is written: `onProgress` gets the title
 * and story so far each time they grow (and `polishing` when a second pass
 * starts). Resolves with the finished draft, as {@link postAi} would. A backend
 * that answers in one piece is read as one piece; nothing is followed then.
 */
/** Three story ideas for the brief as it stands. Free, rate-limited. */
export async function storyPremisesRemote(
  project: Project,
  brief: StoryBrief,
  options: { signal?: AbortSignal } = {},
): Promise<StoryPremise[]> {
  const res = await backendFetch("/ai/story-premises", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ project: slimProjectForRender(project, {}), brief }),
    signal: options.signal,
  });
  let parsed: unknown = null;
  try {
    parsed = await res.json();
  } catch {
    parsed = null;
  }
  if (!res.ok) throw aiError(res.status, parsed as ErrorBody | null);
  const premises = (parsed as { premises?: StoryPremise[] } | null)?.premises;
  return Array.isArray(premises) ? premises : [];
}

/**
 * The idea the draft would be built on, pitched now: four premises as the
 * draft would pitch them, and the one it would pick. Asked in the background
 * while the parent reviews the brief. Null when ideas are off or none came back.
 */
export async function storyPremisePickRemote(
  project: Project,
  brief: StoryBrief,
  options: { signal?: AbortSignal } = {},
): Promise<StoryPremise | null> {
  const res = await backendFetch("/ai/story-premises", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ project: slimProjectForRender(project, {}), brief, pick: true }),
    signal: options.signal,
  });
  if (!res.ok) return null;
  let parsed: { picked?: StoryPremise } | null = null;
  try {
    parsed = (await res.json()) as { picked?: StoryPremise };
  } catch {
    return null;
  }
  const picked = parsed?.picked;
  return picked && typeof picked.title === "string" && typeof picked.hook === "string" ? picked : null;
}

export async function storyDraftRemote(
  project: Project,
  brief: StoryBrief,
  options: {
    signal?: AbortSignal;
    onProgress?: (event: StoryDraftStreamEvent) => void;
    /** An idea picked in the background during the chat: the writer starts on it at once. */
    prefetchedPremise?: StoryPremise;
    /** The reader's interface language: the writer's thinking line arrives in it. */
    thoughtLocale?: string;
  } = {},
): Promise<StoryDraftResult> {
  const { signal, onProgress, prefetchedPremise, thoughtLocale } = options;
  const res = await backendFetch("/ai/story-draft", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/x-ndjson, application/json" },
    body: JSON.stringify({
      project: slimProjectForRender(project, {}),
      brief,
      stream: Boolean(onProgress),
      ...(prefetchedPremise ? { prefetchedPremise } : {}),
      ...(thoughtLocale ? { thoughtLocale } : {}),
    }),
    signal,
  });
  if (!res.ok) {
    let parsed: ErrorBody | null = null;
    try {
      parsed = (await res.json()) as ErrorBody;
    } catch {
      parsed = null;
    }
    throw aiError(res.status, parsed);
  }
  if (!res.body || !(res.headers.get("content-type") ?? "").includes("ndjson")) {
    return (await res.json()) as StoryDraftResult;
  }

  let title = "";
  let story = "";
  let result: StoryDraftResult | null = null;
  const read = (line: string) => {
    if (!line.trim()) return;
    let event: {
      type?: string;
      title?: string;
      story?: string;
      text?: string;
      draft?: StoryDraftResult;
      reason?: string;
      status?: number;
      error?: ErrorBody["error"];
    };
    try {
      event = JSON.parse(line) as typeof event;
    } catch {
      return;
    }
    if (event.type === "idea") {
      const hook = typeof (event as { hook?: unknown }).hook === "string" ? (event as { hook: string }).hook : "";
      if (hook) onProgress?.({ type: "idea", title: event.title ?? "", hook });
    } else if (event.type === "writing") {
      title = event.title ?? "";
      story = event.story ?? "";
      onProgress?.({ type: "writing", title, story });
    } else if (event.type === "more") {
      story += event.text ?? "";
      onProgress?.({ type: "writing", title, story });
    } else if (event.type === "polishing") {
      // The second pass arrives as a new text from its first word.
      story = "";
      onProgress?.({ type: "polishing", reason: isPolishReason(event.reason) ? event.reason : "longer" });
    } else if (event.type === "step") {
      const raw = event as { step?: unknown; state?: unknown; ok?: unknown };
      if (isStoryStep(raw.step) && (raw.state === "start" || raw.state === "end")) {
        onProgress?.({ type: "step", step: raw.step, state: raw.state, ok: raw.ok !== false });
      }
    } else if (event.type === "summary") {
      const summary = readPolishSummary((event as { summary?: unknown }).summary);
      if (summary) onProgress?.({ type: "summary", summary });
    } else if (event.type === "thinking") {
      const headline = (event as { headline?: unknown }).headline;
      if (typeof headline === "string" && headline.trim()) onProgress?.({ type: "thinking", headline: headline.trim().slice(0, 120) });
    } else if (event.type === "done" && event.draft) {
      result = event.draft;
    } else if (event.type === "error") {
      throw aiError(event.status ?? 500, { error: event.error });
    }
  };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let newline: number;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        read(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
      }
      if (done) break;
    }
    read(buffer);
  } finally {
    void reader.cancel().catch(() => {});
  }
  if (!result) throw new ProviderError("The draft stopped before it was finished.", { kind: "transient", retryable: true });
  return result;
}

export interface StoryTranslateResult {
  title: string;
  /** Empty when the book had no subtitle. */
  subtitle: string;
  story: string;
  /** What the translation renamed, from names the book has. */
  names?: { from: string; to: string }[];
}

/** Ask the backend to translate and adapt an existing story into a target language. */
export function storyTranslateRemote(
  project: Project,
  sourceLocale?: string,
  targetLocale?: string,
  signal?: AbortSignal,
): Promise<StoryTranslateResult> {
  return postAi<StoryTranslateResult>(
    "/ai/story-translate",
    { project: slimProjectForRender(project, {}), sourceLocale, targetLocale },
    signal,
  );
}

/**
 * Write a book's other languages from its lead, line by line (all of them, or
 * `targets`; every page, or `pageIds`). Apply the result with
 * `withBookTranslation` (core/book/languageEdits.ts).
 */
export function bookTranslateRemote(
  project: Project,
  options: { targets?: BookLanguageId[]; pageIds?: string[]; force?: boolean; source?: BookLanguageId; lineIds?: string[] } = {},
  signal?: AbortSignal,
): Promise<BookTranslation> {
  return postAi<BookTranslation>(
    "/ai/book-translate",
    { project: slimProjectForRender(project, { keepScreenplay: true }), ...options },
    signal,
  );
}

/** Does an edit in one language change what happens? Null when the step is off or failed. */
export async function bookScopeRemote(
  project: Project,
  lang: BookLanguageId,
  before: string,
  after: string,
  signal?: AbortSignal,
): Promise<boolean | null> {
  const body = await postAi<{ changesWhatHappens: boolean | null }>(
    "/ai/book-scope",
    { project: slimProjectForRender(project, {}), lang, before, after },
    signal,
  );
  return typeof body.changesWhatHappens === "boolean" ? body.changesWhatHappens : null;
}

/** A request that names one language: the changed lines, to write with `withLineTexts`. */
export async function bookReviseLanguageRemote(
  project: Project,
  lang: BookLanguageId,
  instruction: string,
  signal?: AbortSignal,
): Promise<LineTextWrite[]> {
  const body = await postAi<{ writes: LineTextWrite[] }>(
    "/ai/book-revise-language",
    { project: slimProjectForRender(project, { keepScreenplay: true }), lang, instruction },
    signal,
  );
  return body.writes ?? [];
}

/** "What it says": lines of one book language in the parent's studio language, by line id. */
export async function bookBackTranslateRemote(
  project: Project,
  lang: BookLanguageId,
  readerLocale: string,
  lineIds?: string[],
  signal?: AbortSignal,
): Promise<Record<string, string>> {
  const body = await postAi<{ lines: Record<string, string> }>(
    "/ai/book-back-translate",
    { project: slimProjectForRender(project, { keepScreenplay: true }), lang, readerLocale, ...(lineIds ? { lineIds } : {}) },
    signal,
  );
  return body.lines ?? {};
}

/** Advisory: does the author's own story suit the age band they picked? */
export function storyFitRemote(
  project: Project,
  signal?: AbortSignal,
): Promise<StoryFitResult> {
  return postAi<StoryFitResult>(
    "/ai/story-fit",
    { project: slimProjectForRender(project, {}) },
    signal,
  );
}

export function analyzeStoryRemote(
  project: Project,
  signal?: AbortSignal,
  /** Recurring things the page plan found that the book has no anchor for. */
  missing?: string[],
): Promise<AnalyzeResult> {
  // Text-only: needs config.storyText; drop all version history/design. The
  // anchors ride along (without their pictures) so the reading can say which
  // of them it found again.
  return postAi<AnalyzeResult>(
    "/ai/analyze",
    { project: slimProjectForRender(project, {}), ...(missing?.length ? { missing } : {}) },
    signal,
  );
}

/**
 * Ask the backend to read one chat message from the guided studio.
 *
 * The reply is a PROPOSAL: `patch` is untrusted and must go through
 * `applyGuidePatch` (see `state/guideTurn.ts`, the only caller that should exist).
 *
 * Slimmed differently from every other text call, and it matters. The others send
 * the artifact they are about to work on; this one asks "where is this book, and
 * what does it still need", so it reads the *presence* of every artifact — the
 * story analysis, the character sheets, the page plan, the finished pages. Sending
 * the usual text-only snapshot would show it a book with no artwork and no pages
 * however far along the reader actually is, and it would answer accordingly:
 * offering to draw characters that have been drawn for days.
 *
 * Cheap despite that, because presence is all it needs: version trees reduce to
 * their cursor lineage and the nodes hold blob references rather than image bytes,
 * so the payload grows with the page count and not with the edit history.
 * `guide-interpreter-invariants.ts` holds this to the letter — it compares the
 * guide's view of a book before and after slimming, over every state in the ladder,
 * because getting this wrong produces no error at all, just a guide that is
 * confidently wrong about the book in front of it.
 */
export function interpretGuideTurnRemote(
  project: Project,
  message: string,
  args: {
    transcript?: GuideTurn[];
    /** The follow-up the guide just asked, so a short reply finds its skill. */
    pending?: string;
    /** The story passage the reader marked, so "make this nicer" finds its skill. */
    marked?: string;
    /** The picture the reader has selected, so "redraw her" finds who. */
    selected?: string;
  } = {},
  signal?: AbortSignal,
): Promise<GuideTurnResult & { turnId: string | null }> {
  return postAi<GuideTurnResult & { turnId: string | null }>(
    "/ai/guide/interpret",
    {
      project: slimProjectForRender(project, {
        keepScreenplay: true,
        keepAnchorVersions: true,
        keepAnalysis: true,
        illustrationTargets: Object.keys(project.illustrations ?? {}).map((id) => ({ id })),
      }),
      message,
      transcript: args.transcript ?? [],
      ...(args.pending ? { pending: args.pending } : {}),
      ...(args.marked ? { marked: args.marked } : {}),
      ...(args.selected ? { selected: args.selected } : {}),
    },
    signal,
  );
}

/** What the admin's "try it" reads out of one sentence. Nothing is applied. */
export interface GuideTryResult {
  skillsOn: boolean;
  intent: string;
  reply: string;
  confidence: number;
  commands: { id: string; args: Record<string, unknown>; evidence: string; confidence: number }[];
  overflowCommands: { id: string; args: Record<string, unknown> }[];
  refusedCommands: { id: string; reason: string; evidence: string }[];
  facts: string[];
  refusedFacts: number;
}

/**
 * Admin-only: read a sentence against a book with the guide settings as edited
 * (the unsaved draft) and report which skills would run. Writes nothing.
 */
export function tryGuideTurnRemote(
  project: Project,
  message: string,
  draft: unknown,
  signal?: AbortSignal,
): Promise<GuideTryResult> {
  return postAi<GuideTryResult>(
    "/ai/guide/try",
    {
      project: slimProjectForRender(project, {
        keepScreenplay: true,
        keepAnchorVersions: true,
        keepAnalysis: true,
        illustrationTargets: Object.keys(project.illustrations ?? {}).map((id) => ({ id })),
      }),
      message,
      draft,
    },
    signal,
  );
}

/**
 * Tell the server what the browser did with a proposal.
 *
 * Fire-and-forget by design: this is the audit trail, and the reader's turn must
 * not wait on it or fail with it. A dropped report costs one row's outcome field;
 * a report that could block the conversation would cost the conversation.
 */
/**
 * Record something the reader did that is not a typed message — a tap, an undo, a
 * price shown. Fire-and-forget for the same reason as the outcome report: the
 * reader's action must not wait on, or fail with, its own bookkeeping.
 */
export function reportGuideEventRemote(event: {
  projectId: string;
  kind: GuideEventKind;
  detail?: GuideEventDetail;
}): void {
  void postAi<{ ok: boolean }>("/ai/guide/event", event).catch(() => {});
}

export function reportGuideTurnOutcomeRemote(report: {
  turnId: string;
  applied: string[];
  unchanged: string[];
  rejected: { key: string; reason: string }[];
  admittedFailure: boolean;
}): void {
  void postAi<{ ok: boolean }>("/ai/guide/outcome", report).catch(() => {});
}

export function extractArtStyleRemote(
  project: Project,
  signal?: AbortSignal,
): Promise<ExtractArtStyleResult> {
  return postAi<ExtractArtStyleResult>(
    "/ai/extract-art-style",
    {
      project: slimProjectForRender(project, {
        keepAnchorVersions: false,
        keepStyleSourceArt: true,
      }),
    },
    signal,
  );
}

export function extractArtLookRemote(
  project: Project,
  signal?: AbortSignal,
): Promise<ExtractArtLookResult> {
  return postAi<ExtractArtLookResult>(
    "/ai/extract-art-look",
    { project: slimProjectForRender(project, { keepAnchorVersions: false }) },
    signal,
  );
}

export async function anchorDescriptionRemote(
  project: Project,
  anchorId: string,
  signal?: AbortSignal,
): Promise<string> {
  const { description } = await postAi<{ description: string }>(
    "/ai/anchor-description",
    { project: slimProjectForRender(project, {}), anchorId },
    signal,
  );
  return description;
}

export function screenplayRemote(
  project: Project,
  edit?: string,
  previous?: ScreenplayDoc,
  signal?: AbortSignal,
): Promise<ScreenplayDoc> {
  // Reads anchors' text + config only; the previous screenplay is sent separately.
  return postAi<ScreenplayDoc>(
    "/ai/screenplay",
    { project: slimProjectForRender(project, {}), edit, previous },
    signal,
  );
}

export async function anchorImageRemote(
  project: Project,
  anchorId: string,
  options: AnchorRunOptions,
  tier: ImageTier,
): Promise<AnchorRender> {
  await bindProjectLikenessPhotos(project, [anchorId]);
  // Image render: keep anchors' active images (+ this anchor's branch point).
  const slim = slimProjectForRender(project, {
    keepAnchorVersions: true,
    anchorTargets: [{ id: anchorId, nodeId: options.fromNodeId }],
  });
  return postAi<AnchorRender>(
    "/ai/anchor-image",
    { project: slim, anchorId, options: serializableOptions(options), tier },
    options.signal,
  );
}

export function illustrationRemote(
  project: Project,
  spreadId: string,
  options: IllustrationRunOptions,
  tier: ImageTier,
  /**
   * Cover-pair generation only: the blob id of an already-rendered sibling
   * cover (the front), so the backend attaches it as a reference image for
   * visual continuity. Resolved server-side via `env.loadBlob` — a blob id,
   * not raw bytes, since the client never receives the rendered pixels
   * itself, only a blob id/URL. Kept as a sibling of `options` (not inside
   * it) since it's a wire-level lookup instruction, not a pipeline option.
   */
  coverContinuationBlobId?: string,
): Promise<IllustrationRender | null> {
  // Illustration render: needs the screenplay (to resolve the spread/cover), the
  // anchors' active images, and this spread's illustration tree (+ branch point).
  const slim = slimProjectForRender(project, {
    keepScreenplay: true,
    keepAnchorVersions: true,
    illustrationTargets: [{ id: spreadId, nodeId: options.fromNodeId }],
  });
  return postAi<IllustrationRender | null>(
    "/ai/illustration",
    {
      project: slim,
      spreadId,
      options: serializableOptions(options),
      tier,
      ...(coverContinuationBlobId ? { coverContinuationBlobId } : {}),
    },
    options.signal,
  );
}

/** Ask the backend for a stored estimate covering exactly these units. */
export function requestGenerationQuoteRemote(args: {
  projectId: string;
  purpose: GenerationQuotePurpose;
  tier: ImageTier;
  units: GenerationQuoteUnit[];
}): Promise<GenerationQuote> {
  return postAi<GenerationQuote>("/ai/generation-quote", args);
}

/**
 * Freeze a book quote so its covers can be drawn now and its pages later at the
 * same price. Returns when the freeze ends; asking again returns the same end.
 */
export function freezeGenerationQuoteRemote(quoteId: string): Promise<{ frozenUntil: number }> {
  return postAi<{ frozenUntil: number }>("/ai/generation-quote/freeze", { quoteId });
}

/** The next thing the guide says, after a turn is saved. The caller checks the asks. */
export function guideAskNextRemote(args: {
  projectId: string;
  language: string;
  names: string[];
  learned: string;
  open: string;
  transcript: string;
}): Promise<{ text: string; asks: string[] }> {
  return postAi("/ai/guide/speak", { ...args, mode: "next" });
}

/** Phrase configured guide lines in the chat language. Names come back unchanged. */
export function guideSpeakRemote(args: {
  projectId: string;
  language: string;
  names: string[];
  lines: { id: string; meaning: string }[];
}): Promise<{ lines: Record<string, string> }> {
  return postAi("/ai/guide/speak", args);
}

/** Phrase one guide message in the persona. The caller validates the text. */
export function guideComposeRemote(
  args: {
    projectId: string;
    language: string;
    locale: string;
    names: string[];
    meanings: string[];
    transcript: string;
  },
  signal?: AbortSignal,
): Promise<{ text: string }> {
  return postAi("/ai/guide/compose", args, signal);
}

/** Answer a how-to question from the help articles and this book. */
export function guideAnswerRemote(
  project: Project,
  args: { question: string; language: string; locale: string; transcript: string },
  signal?: AbortSignal,
): Promise<{ text: string; grounded: boolean }> {
  return postAi("/ai/guide/answer", { project: slimProjectForRender(project, {}), ...args }, signal);
}

/** Read the names and stated ages in a manuscript, without rewriting it. */
export function guideExtractCastRemote(args: {
  projectId: string;
  story: string;
}): Promise<ManuscriptCast> {
  return postAi("/ai/guide/extract-cast", args);
}

/** Read whether a first longer message is the finished story or a request for one. Only a reading. */
/** A story-or-idea reading, with which model gave it and why the LLM was asked, if it was. */
export interface OpeningReadingResult extends OpeningReading {
  source?: DecisionSource;
  fallbackReason?: DecisionFallbackReason;
  decisionConfidence?: number;
}

export function guideReadOpeningRemote(
  args: { projectId: string; text: string; entry: GuideEntry | null },
  signal?: AbortSignal,
): Promise<OpeningReadingResult> {
  return postAi("/ai/guide/read-opening", args, signal);
}

/** Suggest what happens on one page. Free; the server limits how often. */
export function pageSceneRemote(
  projectId: string,
  request: PageSceneRequest,
  signal?: AbortSignal,
): Promise<PageSceneResult> {
  return postAi("/ai/page-scene", { projectId, request }, signal);
}
