/**
 * Server-side AI execution endpoints.
 *
 * All interactive AI now runs here (not in the browser): each endpoint resolves
 * the model for its action from the admin `appConfig/models` (server-authoritative
 * — the client never chooses the model), runs the shared platform-agnostic
 * pipeline with the server-held provider key, meters token usage, and returns
 * the result for the client to fold into its version trees. Bulk/long-running
 * work still goes through the Firestore job queue (`jobs.ts`).
 *
 * Mounted under `/ai`, guarded by `requireAuth` in `app.ts` — guests generate
 * too (low-friction trial), at the same production quality but without a
 * negative-balance buffer, so a guest can never spend past granted Sparks.
 */
import express, { type Express, type Response } from "express";
import { countGuestBook, normalizeGuestBookArrival } from "./acquisition";
import { isAdminUid, isAnonymousToken, type AuthedRequest } from "./auth";
import { backendPipelineEnv } from "./pipelineEnv";
import { coverDesignForPlan, rememberCoverDesign } from "./coverDesigns";
import { newSpendLedger, runWithSpendLedger, withStep, withTextParams, withUsage } from "./usage";
import { meterAndSettle, runKindOf } from "./actionRun";
import { reportProviderOutage } from "./providerOutage";
import { isClientMilestone, setProjectDeleted, touchProject } from "./projects";
import {
  ensureAffordAction,
  InsufficientSparks,
  printPrepDue,
  printPrepShare,
  referenceLimitsForAction,
} from "./sparks";
import { hasLikenessPhotoForSubject } from "./likeness";
import {
  plannedAnchorReferences,
  plannedIllustrationReferences,
} from "../../books-frontend/src/core/billing/referencePlan";
import { standingPriceOverrides } from "./campaigns/pricing";
import { ensureWithinQuota, incrementQuota, QuotaExceeded } from "./quotas";
import { storyOf } from "../../books-frontend/src/core/book/pagePlan";
import { boundedPageSceneRequest, hasSomethingToGoOn, suggestPageScene, type PageSceneRequest } from "../../books-frontend/src/core/book/pageScene";
import { consumeRateLimit } from "./contact/abuse";
import { ALL_IMAGE_ACTION_IDS } from "../../books-frontend/src/core/ai/actions";
import { ProviderError } from "../../books-frontend/src/core/errors";
import {
  apiKeyFor,
  requireTier,
  resolveDecisionAction,
  resolveImageModels,
  resolveTextAction,
  ServiceUnavailable,
} from "./modelResolve";
import {
  analyzeStory,
  generateAnchorDescription,
  readsFactsWithDraft,
} from "../../books-frontend/src/core/pipeline/analysis";
import {
  extractArtStyleFromImages,
  type ExtractArtStyleResult,
  type SourceArtCharacterInput,
} from "../../books-frontend/src/core/pipeline/styleExtract";
import { extractArtLookFromImages } from "../../books-frontend/src/core/pipeline/lookExtract";
import { collectSourceArtGroups, firstStyleArtwork } from "../../books-frontend/src/core/book/sourceArt";
import type { CustomStyleRef } from "../../books-frontend/src/core/config/customArtStyles";
import { captureStyleCover } from "./styleShowcase";
import {
  applyCustomStyleToProject,
  findCustomStyle,
  hashDrawing,
  orderDrawings,
  refOf,
  saveCustomStyle,
  type LoadedDrawing,
} from "./customStyles";
import { coverSpread } from "../../books-frontend/src/core/book/units";
import { coverLinesOf } from "../../books-frontend/src/core/book/coverLines";
import { isBookLanguageId } from "../../books-frontend/src/core/config/bookLanguages";
import { generateStoryDraft, type StoryDraft, type StoryDraftProgress } from "../../books-frontend/src/core/pipeline/storyDraft";
import { asPremise, generateStoryPremises, pickPremise, PREMISE_CARDS, PREMISES_FOR_PICK, wantsPitchedPremise } from "../../books-frontend/src/core/pipeline/storyPremises";
import { isShortBook, lightPolishParams } from "../../books-frontend/src/core/pipeline/storyPace";
import { thoughtNeedsTranslation, translateThought } from "../../books-frontend/src/core/pipeline/storyThought";
import { translateStory } from "../../books-frontend/src/core/pipeline/storyTranslate";
import {
  askChangeScope,
  backTranslateLines,
  languagesNotWritten,
  reviseLanguageLines,
  translateBookLines,
  translateUnitsOf,
  translationFailed,
  type StepRunner,
  type TranslateModel,
} from "../../books-frontend/src/core/pipeline/lineTranslate";
import { bookLanguagesOf, hasBookLanguage, otherLanguagesOf } from "../../books-frontend/src/core/book/bookLanguages";
import { stepBase } from "../../books-frontend/src/core/billing/usageBilling";
import { checkStoryFit } from "../../books-frontend/src/core/pipeline/storyFit";
import {
  briefBlockers,
  isBriefReady,
  normalizeStoryBriefForCraft,
  storyBriefSchema,
  storyPremiseSchema,
} from "../../books-frontend/src/core/story/brief";
import { buildStoryDraftPrompt, resolveStoryCraftFor, wantsVerse } from "../../books-frontend/src/core/prompts/story";
import { pronouncerFor } from "./pronounce";
import { commonWordsFor } from "./commonWords";
import { readWritingRules } from "./writingRules";
import { readIdeaMemory, rememberStoryIdeas } from "./storyIdeaMemory";
import { createStoryTimer, type StoryRunMeta } from "../../books-frontend/src/core/analytics/storyPipeline";
import { withAccountRules } from "../../books-frontend/src/core/story/accountRules";
import { generateScreenplay } from "../../books-frontend/src/core/pipeline/screenplay";
import { renderAnchor, type AnchorRunOptions } from "../../books-frontend/src/core/pipeline/anchorRun";
import {
  renderCoverContinuation,
  renderIllustration,
  type IllustrationRunOptions,
} from "../../books-frontend/src/core/pipeline/illustrationRun";
import { stampImageProvenance } from "../../books-frontend/src/core/pipeline/imageProvenance";
import { IntentAmbiguousError } from "../../books-frontend/src/core/pipeline/intentResolve";
import {
  activeComponentId,
  interpretGuideTurn,
  patchedSlotIds,
  type GuideTurn,
} from "../../books-frontend/src/core/pipeline/guideInterpret";
import { normalizeGuideConfig } from "../../books-frontend/src/core/config/guide";
import { guidePatchContext } from "../../books-frontend/src/core/guide/patch";
import { resolveGuidePlaylist } from "../../books-frontend/src/core/guide/playlist";
import { askGuideNext, speakGuideLines } from "../../books-frontend/src/core/guide/speech";
import { answerGuideQuestion, composeGuideMessage } from "../../books-frontend/src/core/guide/agent/compose";
import {
  bookFactsText,
  enabledSkills,
  helpSheetText,
  resolveHelpArticles,
  skillsHelpText,
} from "../../books-frontend/src/core/guide/agent/help";
import { extractManuscriptCast, OWN_WORDS_MAX_CHARS } from "../../books-frontend/src/core/guide/ownWords";
import { decideOpeningKind, readOpeningText } from "../../books-frontend/src/core/guide/openingRead";
import { OPENING_READ_MAX_CHARS } from "../../books-frontend/src/core/guide/manuscript";
import { recordGuideEvent, recordGuideTurn, recordGuideTurnOutcome } from "./guideTurns";
import { isGuideEventKind } from "../../books-frontend/src/core/guide/events";
import { downloadBlobBase64 } from "./storage";
import {
  getArtStylesConfig,
  getStoryCraftConfig,
  getAudienceConfig,
  getGuideConfig,
  getLayoutsConfig,
  getTypographyConfig,
  getGenerationTuningConfig,
  getModelConfig,
  loadModelCapabilities,
  loadPromptContext,
} from "./appConfig";
import { textActionEnabled } from "../../books-frontend/src/core/config/modelConfig";
import {
  estimateProfileForAction,
  generationRenderKindOf,
} from "../../books-frontend/src/core/config/generationEstimateProfile";
import { generationTuningFor } from "../../books-frontend/src/core/config/generationTuning";
import { containedAnchorsFor } from "../../books-frontend/src/core/book/anchorGraph";
import { effectiveAnchorIds } from "../../books-frontend/src/core/book/anchorRefs";
import {
  COVER_BACK_ID,
  COVER_FRONT_ID,
  SPINE_ID,
  type BodyPlan,
  type BookConfig,
  type ModelSelection,
  type Project,
  type ScreenplayDoc,
  type ScreenplaySpread,
  type StoryBrief,
  type StoryPremise,
} from "../../books-frontend/src/core/types";

const resolveText = resolveTextAction;

function withTextModel(config: BookConfig, model: ModelSelection): BookConfig {
  return { ...config, textModel: { provider: model.provider, id: model.id } };
}

/**
 * Wall-clock budget for one `/ai/*` request, kept under the `api` function's own
 * 300s timeout.
 *
 * Without a deadline of our own the platform is the only thing that stops a slow
 * request, and it stops it by killing the instance — the client then gets an
 * unparseable 5xx body and shows "Request failed (500)." after five minutes of
 * spinning. Worse, nothing bounded the pipelines' retry budgets against the
 * function's: a text call may retry up to four times at 210–240s each, which
 * cannot fit however fast the provider is.
 *
 * `AbortSignal.timeout` (rather than a plain controller) is deliberate: it
 * aborts with a `TimeoutError`, which the provider layer classifies as
 * `kind: "timeout"` — non-retryable, and honestly described to the user as the
 * provider being too slow instead of as a cancellation.
 */
const REQUEST_BUDGET_MS = 280_000;

/**
 * How long before the request's limit a story draft stops improving itself: a
 * draft's repair, revision and polish that are still running then are skipped,
 * and the best draft so far is booked and sent instead of failing at the limit.
 */
const STORY_FINISH_MARGIN_MS = 30_000;

function requestDeadline(): AbortSignal {
  return AbortSignal.timeout(REQUEST_BUDGET_MS);
}

/**
 * Longest a single PAST turn may be when replayed as history.
 *
 * Not the limit on the message being read — that one is admin-set, because a
 * parent pasting their own story needs room. History is different: a 40,000
 * character turn three messages ago is prompt weight we pay for on every
 * subsequent turn, and its first 2,000 characters say the same thing about what
 * the conversation is doing.
 */
const MAX_GUIDE_TRANSCRIPT_TEXT = 2000;

/** Turns of history the guide sends along, capped so the prompt stays bounded. */
const MAX_GUIDE_TRANSCRIPT = 12;

/**
 * Accept a transcript from the client, dropping anything malformed.
 *
 * The history is the client's to keep — it is what the reader can see on screen,
 * and reconstructing it here from the turn log would let a stale server view
 * disagree with the conversation in front of them. It only ever resolves
 * references like "yes" and "the second one", so a dropped entry costs precision,
 * never correctness.
 */
function parseGuideTranscript(raw: unknown): GuideTurn[] {
  if (!Array.isArray(raw)) return [];
  const turns: GuideTurn[] = [];
  for (const entry of raw.slice(-MAX_GUIDE_TRANSCRIPT)) {
    if (!entry || typeof entry !== "object") continue;
    const { role, text } = entry as { role?: unknown; text?: unknown };
    if (role !== "reader" && role !== "guide") continue;
    if (typeof text !== "string" || !text.trim()) continue;
    turns.push({ role, text: text.trim().slice(0, MAX_GUIDE_TRANSCRIPT_TEXT) });
  }
  return turns;
}

/** Source drawings as the vision model reads them, plus what a saved style needs to know about each. */
type LoadedSourceArtCharacter = SourceArtCharacterInput & { drawings: LoadedDrawing[] };

async function loadSourceArtCharacters(
  uid: string,
  project: Project,
): Promise<LoadedSourceArtCharacter[]> {
  const groups = collectSourceArtGroups(project);
  return (
    await Promise.all(
      groups.map(async (group) => {
        const drawings = (
          await Promise.all(
            group.images.map(async (image): Promise<LoadedDrawing | null> => {
              try {
                const loaded = await downloadBlobBase64(uid, image.blobId);
                return {
                  blobId: image.blobId,
                  mimeType: loaded.mimeType,
                  base64: loaded.base64,
                  sha256: hashDrawing(loaded.base64),
                  createdAt: image.createdAt,
                };
              } catch {
                return null;
              }
            }),
          )
        ).filter((row): row is LoadedDrawing => Boolean(row));
        const images = drawings.map(({ base64, mimeType }) => ({ base64, mimeType }));
        return { id: group.id, name: group.name, images, drawings };
      }),
    )
  ).filter((group) => group.images.length > 0);
}

/**
 * Save the look just read as a custom style, one per set of drawings. A failure
 * here never fails the extraction the reader has already paid for: the book
 * simply keeps its own copy of the wording and the drawing.
 */
async function saveReadLook(args: {
  uid: string;
  project: Project;
  hashes: string[];
  drawings: LoadedDrawing[];
  stylePrompt: string;
  names: string[];
  model: ModelSelection;
}): Promise<CustomStyleRef | undefined> {
  try {
    const saved = await saveCustomStyle({
      uid: args.uid,
      hashes: args.hashes,
      drawings: args.drawings,
      promptDescription: args.stylePrompt,
      derivedFromNames: args.names,
      projectId: args.project.id,
      extraction: { model: { provider: args.model.provider, id: args.model.id } },
    });
    return refOf(saved);
  } catch (error) {
    console.warn("[ai] could not save the custom art style", { error: String(error) });
    return undefined;
  }
}

function sendError(res: Response, err: unknown): void {
  const { status, body } = errorReply(err);
  res.status(status).json(body);
}

/** The status and body an error goes back as. A streamed reply carries the body as its last line. */
function errorReply(err: unknown): { status: number; body: { error: Record<string, unknown> } } {
  if (err instanceof InsufficientSparks) {
    // 402 Payment Required — the client surfaces a Spark top-up prompt.
    return {
      status: 402,
      body: {
        error: { message: err.message, code: "insufficient_sparks", balance: err.balance, needed: err.needed },
      },
    };
  }
  if (err instanceof ServiceUnavailable) {
    return { status: 503, body: { error: { message: err.message } } };
  }
  if (err instanceof QuotaExceeded) {
    // 403 Forbidden — the client surfaces an upgrade prompt.
    return {
      status: 403,
      body: {
        error: { message: err.message, code: "quota_exceeded", quota: err.quotaId, limit: err.limit },
      },
    };
  }
  if (err instanceof IntentAmbiguousError) {
    return {
      status: 409,
      body: {
        error: {
          message: err.message,
          code: "intent_ambiguous",
          candidates: err.candidates,
        },
      },
    };
  }
  // Carry the provider error's KIND across the wire, not just its message.
  // Without it the client rebuilds every failure as a bare `Error` and prints
  // the raw provider string, so all of `describeError`'s copy — the rate-limit,
  // timeout and parse wording — was unreachable for anything going through
  // HTTP. `retryable` rides along so the client never invites a retry of a
  // request that can only fail the same way again.
  if (err instanceof ProviderError) {
    // The pipeline's own retries are spent by the time a request lands here.
    void reportProviderOutage(err, { source: "backend" });
    // Always 502/504 — never the provider's own status. 401/403 here mean "the
    // CALLER's auth" everywhere else in this API, so forwarding a provider key
    // rejection as 401 would send `backendFetch` off to refresh a session that
    // was never the problem and then prompt the user to sign in again.
    return {
      status: err.kind === "timeout" ? 504 : 502,
      body: {
        error: {
          message: err.message,
          code: "provider_error",
          kind: err.kind,
          retryable: err.retryable,
        },
      },
    };
  }
  return { status: 500, body: { error: { message: (err as Error)?.message ?? "Generation failed." } } };
}

function isCoverId(id: string): boolean {
  return id === COVER_FRONT_ID || id === COVER_BACK_ID || id === SPINE_ID;
}

/**
 * The action each metered sync route settles as — the same ids the routes pass
 * to `meterAndSettle`. Used only to attribute spend that never reached it (see
 * {@link meterFailedSyncSpend}); `/ai/guide/try` is deliberately absent (an admin
 * test, never billed to a book) and so are the routes that make no provider call.
 */
function syncActionFor(path: string, body: { spreadId?: unknown } | undefined): string | null {
  switch (path) {
    case "/story-draft":
    case "/story-translate":
      return "storyDraft";
    case "/story-fit":
      return "storyCheck";
    case "/book-translate":
      return "bookTranslate";
    case "/book-back-translate":
      return "bookBackTranslate";
    case "/book-scope":
      return "bookScope";
    case "/book-revise-language":
      return "storyEdit";
    case "/analyze":
      return "storyAnalysis";
    case "/extract-art-style":
      return "extractArtStyle";
    case "/extract-art-look":
      return "extractArtLook";
    case "/anchor-description":
      return "anchorDescription";
    case "/screenplay":
      return "screenplay";
    case "/guide/interpret":
      return "guideInterpret";
    case "/guide/speak":
      return "guideSpeak";
    case "/guide/compose":
      return "guideCompose";
    case "/guide/answer":
      return "guideAnswer";
    case "/guide/extract-cast":
      return "guideExtractCast";
    case "/guide/read-opening":
      return "guideReadOpening";
    case "/page-scene":
      return "pageScene";
    case "/anchor-image":
      return "anchorImage";
    case "/illustration": {
      const id = typeof body?.spreadId === "string" ? body.spreadId : "";
      return isCoverId(id) ? "coverIllustration" : "pageIllustration";
    }
    default:
      return null;
  }
}

/**
 * Meter the provider calls a sync route paid for but never delivered.
 *
 * `withUsage` throws away its collector when the work throws, and every sync
 * route meters only AFTER `withUsage` returns — so a timed-out or rejected
 * request (and any internal retry the route swallowed) left real provider spend
 * that no run, no book total and no finance event ever saw. The render worker
 * solved this with a spend ledger; this gives every sync route the same one
 * without touching each handler: `withUsage` already hands a failed scope's calls
 * to the ambient ledger, and this settles whatever ended up there as a failed
 * run (charges nothing, costs us, counts against the book).
 */
function installFailedSpendMetering(app: Express, json: ReturnType<typeof express.json>): void {
  // The body is parsed BEFORE the ledger scope opens. Body parsing finishes inside
  // a stream callback, which does not carry the async context of the caller, so
  // parsing first is what keeps the handlers (and every `await` in them) inside it.
  //
  // Only the metered POST routes are touched: parsing here applies THIS limit, and
  // sibling `/ai` routes (generation quotes, story revisions) keep their tighter ones.
  app.use("/ai", (req, res, outerNext) => {
    if (req.method !== "POST" || syncActionFor(req.path, undefined) === null) {
      outerNext();
      return;
    }
    json(req, res, (parseErr?: unknown) => {
      if (parseErr) {
        outerNext(parseErr);
        return;
      }
      openLedgerScope(req, res, outerNext);
    });
  });

  function openLedgerScope(req: express.Request, res: Response, next: express.NextFunction): void {
    const authed = req as AuthedRequest;
    const body = (req.body ?? {}) as { spreadId?: unknown; tier?: unknown; project?: { id?: unknown }; projectId?: unknown };
    const action = syncActionFor(req.path, body);
    if (!action) {
      next();
      return;
    }
    const ledger = newSpendLedger();
    const startedAt = Date.now();
    let settled = false;
    res.once("close", async () => {
      if (settled) return;
      settled = true;
      // A streamed reply can close before its work has wound down (the reader
      // stopped it); its calls reach the ledger only once they have.
      const settling = res.locals.settling as Promise<void> | undefined;
      if (settling) await settling;
      if (ledger.events.length === 0 || !authed.uid) return;
      const projectId =
        typeof body.project?.id === "string" ? body.project.id : typeof body.projectId === "string" ? body.projectId : undefined;
      const tier = body.tier === "quick" || body.tier === "premium" ? body.tier : undefined;
      void meterAndSettle({
        uid: authed.uid,
        action,
        ...(tier && (action === "anchorImage" || action === "pageIllustration" || action === "coverIllustration")
          ? { tier }
          : {}),
        events: ledger.events,
        stats: ledger.stats,
        projectId,
        kind: "fresh",
        source: "sync",
        startedAt,
        outcome: "failed",
        errorCode: "sync_attempt_failed",
        errorMessage: "Provider calls were made but the request did not deliver a result.",
        models: {},
      }).catch((err) => console.warn("[ai] failed-spend metering skipped", err));
    });
    void runWithSpendLedger(ledger, async () => {
      next();
    });
  }
}

/** How often streamed story text is sent on, at most: often enough to read as flowing, few enough lines. */
const STORY_STREAM_FLUSH_MS = 60;

/**
 * Send a story draft as it is written, one JSON object per line
 * (`application/x-ndjson`):
 *
 *   {"type":"start"}                          at once, so the reader knows it began
 *   {"type":"idea","title","hook"}            the premise the story is built on, before its first word
 *   {"type":"writing","title","story"}        the whole text so far (first, and after a restart)
 *   {"type":"more","text"}                    words added to the end of the story
 *   {"type":"polishing","reason"}             the draft missed its rules; one more pass, sent like the first
 *   {"type":"done","draft"}                   the finished draft, as the JSON reply has it
 *   {"type":"error","status","error"}         what the JSON reply's error would have been
 *
 * Billing is unchanged: the draft settles exactly as the one-piece reply does,
 * and a reader who leaves (the Stop button closes the request) stops the
 * writing, whose provider calls the failed-spend ledger then books.
 */
async function streamStoryDraft(
  res: Response,
  draft: (signal: AbortSignal, onProgress: (progress: StoryDraftProgress) => void) => Promise<StoryDraft>,
): Promise<void> {
  const left = new AbortController();
  let finished = false;
  res.once("close", () => {
    if (!finished) left.abort(new DOMException("The reader stopped the draft.", "AbortError"));
  });
  res.status(200);
  res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
  const line = (event: Record<string, unknown>) => {
    if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(event)}\n`);
  };
  line({ type: "start" });

  let sentTitle = "";
  let sentStory: string | null = null;
  let pending: { title: string; story: string } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    timer = null;
    if (!pending) return;
    const { title, story } = pending;
    pending = null;
    if (sentStory !== null && title === sentTitle && story.startsWith(sentStory)) {
      if (story.length > sentStory.length) line({ type: "more", text: story.slice(sentStory.length) });
    } else {
      line({ type: "writing", title, story });
    }
    sentTitle = title;
    sentStory = story;
  };
  const onProgress = (progress: StoryDraftProgress) => {
    if (progress.phase === "idea") {
      line({ type: "idea", title: progress.premise.title, hook: progress.premise.hook });
      return;
    }
    if (progress.phase === "step") {
      line({ type: "step", step: progress.step, state: progress.state, ...(progress.ok === false ? { ok: false } : {}) });
      return;
    }
    if (progress.phase === "summary") {
      line({ type: "summary", summary: progress.summary });
      return;
    }
    if (progress.phase === "thinking") {
      line({ type: "thinking", headline: progress.headline });
      return;
    }
    if (progress.phase === "polishing") {
      if (timer) clearTimeout(timer);
      flush();
      line({ type: "polishing", reason: progress.reason });
      // The second pass is sent from its first word, as a new text.
      sentTitle = "";
      sentStory = null;
      return;
    }
    pending = { title: progress.title, story: progress.story };
    timer ??= setTimeout(flush, STORY_STREAM_FLUSH_MS);
  };

  // The ledger that books a stopped draft's spend waits for the writing to wind down.
  const work = draft(AbortSignal.any([requestDeadline(), left.signal]), onProgress);
  res.locals.settling = work.then(
    () => undefined,
    () => undefined,
  );
  try {
    const value = await work;
    if (timer) clearTimeout(timer);
    line({ type: "done", draft: value });
  } catch (err) {
    if (timer) clearTimeout(timer);
    if (!left.signal.aborted) {
      const { status, body } = errorReply(err);
      line({ type: "error", status, ...body });
    }
  } finally {
    finished = true;
    if (!res.writableEnded) res.end();
  }
}

type StoryStepAction =
  | "storyPremise"
  | "storyCritique"
  | "storyReview"
  | "storyLineEdit"
  | "storyVerse"
  | "storyThought"
  | "storyAnalysis"
  | "bookStyle"
  | "bookScope";

/**
 * The model for an optional step around a fresh draft (the review, the line
 * edit), or null when the step is switched off or no model can run it. A
 * missing step never blocks the draft.
 */
async function optionalStoryStepModel(action: StoryStepAction): Promise<ModelSelection | null> {
  const cfg = await getModelConfig();
  if (!textActionEnabled(cfg, action)) return null;
  try {
    return await resolveText(action);
  } catch {
    return null;
  }
}

/**
 * A step model for the draft pipeline: its own parameters, and its own step in
 * the cost breakdown (`step`, the action's own unless another is named).
 * `light` caps its reasoning, for a board book's polish.
 */
function storyStep(action: StoryStepAction, selection: ModelSelection | null, options: { light?: boolean; step?: string } = {}) {
  if (!selection) return undefined;
  const params = options.light ? lightPolishParams(selection.params ?? {}) : selection.params;
  return {
    provider: selection.provider,
    model: selection.id,
    creds: { apiKey: apiKeyFor(selection.provider) },
    run: <T,>(fn: () => Promise<T>) => withStep(options.step ?? action, () => withTextParams(params, fn)),
  };
}

/** Page suggestions a person may ask for in one window. Generous for real use, closed to loops. */
const PAGE_SCENE_PER_WINDOW = 40;
const PAGE_SCENE_WINDOW_MS = 10 * 60_000;
/** Rounds of idea cards a person may ask for in one window: plenty to browse, closed to loops. */
const PREMISE_CARDS_PER_WINDOW = 20;
const PREMISE_CARDS_WINDOW_MS = 10 * 60_000;
/**
 * The background pick (`pick: true`) has its own allowance: the parent never
 * asked for it, so it must not use up their "Other ideas" taps.
 */
const PREMISE_PICKS_PER_WINDOW = 12;

export function registerAiRoutes(app: Express): void {
  const json = express.json({ limit: "50mb" });
  installFailedSpendMetering(app, json);

  // --- Text actions ---------------------------------------------------------

  app.post("/ai/story-draft", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { project, brief: rawBrief, prefetchedPremise, thoughtLocale: rawThoughtLocale } = req.body as {
        project: Project;
        brief: unknown;
        prefetchedPremise?: unknown;
        thoughtLocale?: unknown;
      };
      // The reader's interface language, for the writer's thinking line.
      const thoughtLocale = typeof rawThoughtLocale === "string" && /^[a-z]{2}$/i.test(rawThoughtLocale) ? rawThoughtLocale.toLowerCase() : "en";
      // Never let a client-supplied brief reach a prompt unchecked: the mode
      // selects the template, and the theme/device ids index the admin catalog.
      const parsed = storyBriefSchema.safeParse(rawBrief);
      if (!parsed.success) {
        res.status(400).json({ error: { message: "That story brief isn't valid." } });
        return;
      }
      const parsedBrief = parsed.data as StoryBrief;
      if (parsedBrief.mode === "own") {
        res.status(400).json({ error: { message: "This mode writes its own story." } });
        return;
      }
      if (!isBriefReady(parsedBrief)) {
        res.status(400).json({
          error: { message: briefBlockers(parsedBrief)[0] ?? "The story brief is incomplete." },
        });
        return;
      }
      // A rhyming book has a writer of its own: verse is where the wait is.
      const verseRequested = wantsVerse(parsedBrief);
      const [model, prompts, review, lineEdit, premise, critique, accountRules] = await Promise.all([
        resolveText(verseRequested ? "storyDraftVerse" : "storyDraft"),
        loadPromptContext(),
        optionalStoryStepModel("storyReview"),
        optionalStoryStepModel("storyLineEdit"),
        optionalStoryStepModel("storyPremise"),
        optionalStoryStepModel("storyCritique"),
        readWritingRules(req.uid),
      ]);
      // The ideas this family was pitched lately, so an idea the writer picks itself is new to them.
      const ideaMemory = premise ? await readIdeaMemory(req.uid) : null;
      // Only a rhyming book needs the verse editor, and only an English one the dictionary.
      const verse = verseRequested ? await optionalStoryStepModel("storyVerse") : null;
      // A reader not in English gets the thinking line translated; without the step, they get none.
      const translateThoughts = thoughtNeedsTranslation(thoughtLocale);
      const thinker = translateThoughts ? await optionalStoryStepModel("storyThought") : null;
      const pronounce = verse ? await pronouncerFor(project.config.contentLocale) : null;
      const commonWords = lineEdit ? await commonWordsFor(project.config.contentLocale) : null;
      // The parent's rules for every book sit under this book's own, for every step.
      const normalized = withAccountRules(
        normalizeStoryBriefForCraft(parsedBrief, resolveStoryCraftFor(project.config.ageRangeId, prompts)),
        accountRules,
      );
      // An idea picked in the background while the parent was still in the chat:
      // the writer starts at once instead of waiting for a pitch. Used only where
      // a pitch would have run (no idea card picked, no plot of their own).
      const prefetched = premise && wantsPitchedPremise(normalized) ? storyPremiseSchema.safeParse(prefetchedPremise) : null;
      const brief: StoryBrief = prefetched?.success ? { ...normalized, premise: prefetched.data } : normalized;
      // A board book's editor and line edit think less: there are few lines to weigh.
      const light = isShortBook(buildStoryDraftPrompt(project.config, brief, prompts).craft.structure);
      const startedAt = Date.now();
      const verseBook = wantsVerse(brief);
      // Who is in the story is read on the reading's own model, alongside the
      // polish: no time added for the parent. Cast drawings still need their own look first.
      const reader = readsFactsWithDraft(project.config) ? storyStep("storyAnalysis", await optionalStoryStepModel("storyAnalysis")) : undefined;
      const readFacts = reader ? { step: reader, ...(project.anchors ? { previousAnchors: project.anchors } : {}) } : undefined;
      const draft = async (signal: AbortSignal, onProgress?: (progress: StoryDraftProgress) => void) => {
        let chosenIdea: StoryPremise | null = null;
        // The run's timeline and kind, for the admin's story pipeline view (never shown to the parent).
        const timer = createStoryTimer(startedAt);
        const meta: Omit<StoryRunMeta, "timeline"> = {
          verse: verseBook,
          ageRangeId: project.config.ageRangeId,
          ...(project.config.contentLocale ? { locale: project.config.contentLocale } : {}),
          premise: Boolean(prefetched?.success),
          ...(prefetched?.success ? { premisePrefetched: true } : {}),
          ...(light ? { lightPolish: true } : {}),
        };
        // The thinking line, translated for a reader not in English. Only the newest
        // line is shown, none once the first words are there, and a late one never.
        const translations = new Set<Promise<void>>();
        let thoughtSeq = 0;
        let wordsShown = false;
        const showThought = (headline: string) => {
          if (!onProgress || wordsShown) return;
          if (!translateThoughts) {
            onProgress({ phase: "thinking", headline });
            return;
          }
          if (!thinker) return;
          const seq = ++thoughtSeq;
          const work = withStep("storyThought", () =>
            withTextParams(thinker.params, () =>
              translateThought({
                line: headline,
                uiLocale: thoughtLocale,
                provider: thinker.provider,
                model: thinker.id,
                creds: { apiKey: apiKeyFor(thinker.provider) },
                signal,
                prompts,
              }),
            ),
          )
            .then((line) => {
              if (line && seq === thoughtSeq && !wordsShown) onProgress({ phase: "thinking", headline: line });
            })
            .catch(() => undefined);
          translations.add(work);
          void work.finally(() => translations.delete(work));
        };
        const follow = onProgress
          ? (progress: StoryDraftProgress) => {
              if (progress.phase === "thinking") {
                showThought(progress.headline);
                return;
              }
              if (progress.phase === "writing" && progress.story) {
                timer.firstWords();
                wordsShown = true;
              }
              onProgress(progress);
            }
          : undefined;
        const { value, events, stats } = await withUsage(async () => {
          const written = await generateStoryDraft({
            brief,
            config: withTextModel(project.config, model),
            creds: { apiKey: apiKeyFor(model.provider) },
            model: model.id,
            prompts,
            signal,
            ...(follow ? { onProgress: follow } : {}),
            ...(readFacts ? { readFacts } : {}),
            finishBy: startedAt + REQUEST_BUDGET_MS - STORY_FINISH_MARGIN_MS,
            onStep: (event) => timer.step(event),
            onSummary: (summary) => {
              meta.summary = summary;
            },
            ideaMemory,
            onPremise: (chosen) => {
              meta.premise = Boolean(chosen);
              if (chosen) chosenIdea = chosen;
            },
            onVoice: (voiceId) => {
              if (voiceId) meta.voiceId = voiceId;
            },
            onMetre: (metreId) => {
              if (metreId) meta.metre = metreId;
            },
            onCritique: (_critique, outcome) => {
              meta.critique = outcome;
            },
            // The writer's own calls get steps of their own in the cost breakdown.
            writerRun: (kind, fn) => withStep(kind === "repair" ? "storyRepair" : "storyDraft", fn),
            ...(review ? { review: storyStep("storyReview", review) } : {}),
            // A draft that missed a hard rule is repaired in place on the review's model, booked as the repair.
            ...(review ? { fix: storyStep("storyReview", review, { step: "storyRepair" }) } : {}),
            ...(lineEdit ? { lineEdit: { ...storyStep("storyLineEdit", lineEdit, { light })!, commonWords } } : {}),
            ...(premise ? { premise: storyStep("storyPremise", premise) } : {}),
            ...(verse ? { verse: { ...storyStep("storyVerse", verse)!, pronounce } } : {}),
            ...(critique
              ? {
                  critique: {
                    ...storyStep("storyCritique", critique, { light })!,
                    // The revision is written by the story's own writer, with its
                    // parameters, but booked on its own absorbed step, not the parent's.
                    runRevision: <T,>(fn: () => Promise<T>) => withStep("storyRevision", fn),
                  },
                }
              : {}),
          });
          // A translation still on its way is booked with the run it belongs to.
          await Promise.allSettled([...translations]);
          // The idea the writer picked is one this family has now had.
          if (chosenIdea) await rememberStoryIdeas(req.uid, [chosenIdea]);
          return written;
        }, model.params);
        await meterAndSettle({
          uid: req.uid!,
          action: "storyDraft",
          events,
          stats,
          projectId: project.id,
          project,
          kind: "fresh",
          source: "sync",
          startedAt,
          models: { text: model },
          story: { ...meta, timeline: timer.timeline() },
          ...(verseBook ? { waitAction: "storyDraftVerse" } : {}),
        });
        const { facts, ...words } = value;
        if (!facts) return words;
        return {
          ...words,
          analysis: { summary: facts.summary, anchors: facts.anchors, embeddings: facts.embeddings, model: facts.model },
        };
      };
      if ((req.body as { stream?: unknown }).stream === true) {
        await streamStoryDraft(res, draft);
        return;
      }
      res.json(await draft(requestDeadline()));
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/ai/story-translate", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { project, sourceLocale, targetLocale } = req.body as {
        project: Project;
        sourceLocale?: BookConfig["contentLocale"];
        targetLocale?: BookConfig["contentLocale"];
      };
      const story = project.config.storyText?.trim() ?? "";
      if (story.length < 5) {
        res.status(400).json({ error: { message: "There's no story to translate yet." } });
        return;
      }
      if (targetLocale !== undefined && !isBookLanguageId(targetLocale)) {
        res.status(400).json({ error: { message: `"${String(targetLocale)}" is not a book language.` } });
        return;
      }
      const target = targetLocale ?? project.config.contentLocale;
      if (!target || !isBookLanguageId(target)) {
        res.status(400).json({ error: { message: "Pick a language for the story first." } });
        return;
      }
      const source = sourceLocale && isBookLanguageId(sourceLocale) ? sourceLocale : project.config.contentLocale;
      const [model, prompts, accountRules] = await Promise.all([resolveText("storyDraft"), loadPromptContext(), readWritingRules(req.uid)]);
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(() =>
        translateStory({
          config: withTextModel(
            {
              ...project.config,
              storyBrief: withAccountRules(project.config.storyBrief, accountRules),
              contentLocale: target,
            },
            model,
          ),
          story,
          title: project.title,
          subtitle: coverLinesOf(project).subtitle,
          anchors: project.anchors,
          sourceLocale: source,
          targetLocale: target,
          creds: { apiKey: apiKeyFor(model.provider) },
          model: model.id,
          prompts,
          signal: requestDeadline(),
        }),
        model.params,
      );
      await meterAndSettle({
        uid: req.uid!,
        action: "storyDraft",
        events,
        stats,
        projectId: project.id,
        project,
        kind: "fresh",
        source: "sync",
        startedAt,
        models: { text: model },
      });
      res.json(value);
    } catch (err) {
      sendError(res, err);
    }
  });

  // A book's other languages, line by line from its lead (core/pipeline/lineTranslate.ts).
  // Each call is booked under its step and language ("bookTranslate@de-DE"), so the
  // admin's story pipeline view shows what each language and each check costs.
  app.post("/ai/book-translate", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { project, targets, pageIds, force, source, lineIds } = req.body as {
        project: Project;
        targets?: unknown;
        pageIds?: unknown;
        force?: unknown;
        source?: unknown;
        lineIds?: unknown;
      };
      if (!project?.config) {
        res.status(400).json({ error: { message: "There's no book to translate." } });
        return;
      }
      if (otherLanguagesOf(project.config).length === 0) {
        res.status(400).json({ error: { message: "This book is in one language." } });
        return;
      }
      if (translateUnitsOf(project).length === 0) {
        res.status(400).json({ error: { message: "There's no story to translate yet." } });
        return;
      }
      const wanted = Array.isArray(targets) ? targets.filter((lang): lang is string => typeof lang === "string" && isBookLanguageId(lang)) : undefined;
      const pages = Array.isArray(pageIds) ? pageIds.filter((id): id is string => typeof id === "string").slice(0, 200) : undefined;
      const lines = Array.isArray(lineIds) ? lineIds.filter((id): id is string => typeof id === "string").slice(0, 2000) : undefined;
      const from = typeof source === "string" && hasBookLanguage(project.config, source) ? source : undefined;
      const languages = bookLanguagesOf(project.config);
      const [model, prompts, accountRules, verse, style, pronouncers] = await Promise.all([
        resolveText("bookTranslate"),
        loadPromptContext(),
        readWritingRules(req.uid),
        optionalStoryStepModel("storyVerse"),
        optionalStoryStepModel("bookStyle"),
        Promise.all(languages.map((lang) => pronouncerFor(lang))),
      ]);
      const pronounceFor = (lang: string) => pronouncers[languages.indexOf(lang as (typeof languages)[number])] ?? null;
      const selection = (m: ModelSelection): TranslateModel => ({ provider: m.provider, model: m.id, creds: { apiKey: apiKeyFor(m.provider) } });
      const paramsOf = (step: string) => {
        const base = stepBase(step);
        return base === "bookVerse" ? verse?.params : base === "bookStyle" ? style?.params : model.params;
      };
      const run: StepRunner = (step, fn) => withStep(step, () => withTextParams(paramsOf(step), fn));
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(
        () =>
          translateBookLines({
            project: { ...project, config: { ...project.config, storyBrief: withAccountRules(project.config.storyBrief, accountRules) } },
            ...(wanted ? { targets: wanted as never } : {}),
            ...(pages ? { pageIds: pages } : {}),
            ...(lines ? { lineIds: lines } : {}),
            ...(from ? { source: from } : {}),
            force: force === true,
            translator: selection(model),
            verse: verse ? selection(verse) : null,
            style: style ? selection(style) : null,
            pronounceFor,
            prompts,
            signal: requestDeadline(),
            run,
          }),
        model.params,
      );
      // Every call failed and no language got written: the run failed, and says so
      // (in its record, with the failed calls, and to the studio, which offers "Write it again").
      const failed = translationFailed(value);
      await meterAndSettle({
        uid: req.uid!,
        action: "bookTranslate",
        events,
        stats,
        projectId: project.id,
        project,
        kind: "fresh",
        source: "sync",
        startedAt,
        models: { text: model },
        ...(failed
          ? {
              outcome: "failed" as const,
              errorCode: "nothing_written",
              errorMessage: `Nothing was written in ${languagesNotWritten(value).join(", ")}: ${stats.failures} of ${stats.calls} provider call(s) failed.`,
            }
          : {}),
      });
      res.json(failed ? { ...value, outcome: "failed" } : value);
    } catch (err) {
      sendError(res, err);
    }
  });

  // An edit in one language of a book in several: does it change what happens, so the others follow?
  // Answers null when the step is switched off or fails; the studio then carries the edit along.
  app.post("/ai/book-scope", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { project, lang, before, after } = req.body as { project: Project; lang?: unknown; before?: unknown; after?: unknown };
      if (!project?.config || typeof lang !== "string" || !hasBookLanguage(project.config, lang) || typeof before !== "string" || typeof after !== "string") {
        res.status(400).json({ error: { message: "That edit can't be read." } });
        return;
      }
      const model = await optionalStoryStepModel("bookScope");
      if (!model) {
        res.json({ changesWhatHappens: null });
        return;
      }
      const prompts = await loadPromptContext();
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(
        () =>
          askChangeScope({
            lang,
            before,
            after,
            model: { provider: model.provider, model: model.id, creds: { apiKey: apiKeyFor(model.provider) } },
            prompts,
            signal: requestDeadline(),
            run: (step, fn) => withStep(step, fn),
          }),
        model.params,
      );
      await meterAndSettle({
        uid: req.uid!,
        action: "bookScope",
        events,
        stats,
        projectId: project.id,
        project,
        kind: "fresh",
        source: "sync",
        startedAt,
        models: { text: model },
      });
      res.json({ changesWhatHappens: value });
    } catch (err) {
      sendError(res, err);
    }
  });

  // A chat request that names one language: only that language's lines change (on the story refinement model).
  app.post("/ai/book-revise-language", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { project, lang, instruction } = req.body as { project: Project; lang?: unknown; instruction?: unknown };
      if (!project?.config || typeof lang !== "string" || !hasBookLanguage(project.config, lang)) {
        res.status(400).json({ error: { message: "That language isn't in this book." } });
        return;
      }
      if (typeof instruction !== "string" || !instruction.trim()) {
        res.status(400).json({ error: { message: "Say what should change." } });
        return;
      }
      const [model, prompts] = await Promise.all([resolveText("storyEdit"), loadPromptContext()]);
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(
        () =>
          reviseLanguageLines({
            project,
            lang,
            instruction,
            model: { provider: model.provider, model: model.id, creds: { apiKey: apiKeyFor(model.provider) } },
            prompts,
            signal: requestDeadline(),
            run: (step, fn) => withStep(step, fn),
          }),
        model.params,
      );
      await meterAndSettle({
        uid: req.uid!,
        action: "storyEdit",
        events,
        stats,
        projectId: project.id,
        project,
        kind: "fresh",
        source: "sync",
        startedAt,
        models: { text: model },
      });
      res.json({ writes: value });
    } catch (err) {
      sendError(res, err);
    }
  });

  // "What it says": lines of one book language, in the parent's studio language, on request.
  app.post("/ai/book-back-translate", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { project, lang, readerLocale, lineIds } = req.body as {
        project: Project;
        lang?: unknown;
        readerLocale?: unknown;
        lineIds?: unknown;
      };
      if (!project?.config || typeof lang !== "string" || !hasBookLanguage(project.config, lang)) {
        res.status(400).json({ error: { message: "That language isn't in this book." } });
        return;
      }
      const reader = typeof readerLocale === "string" && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/u.test(readerLocale) ? readerLocale : "en";
      const only = Array.isArray(lineIds) ? new Set(lineIds.filter((id): id is string => typeof id === "string")) : null;
      const lines = translateUnitsOf(project)
        .flatMap((unit) => unit.lines)
        .filter((line) => !only || only.has(line.id))
        .map((line) => ({ id: line.id, text: line.text[lang] ?? "" }))
        .filter((line) => line.text.trim())
        .slice(0, 400);
      if (lines.length === 0) {
        res.json({ lines: {} });
        return;
      }
      const [model, prompts] = await Promise.all([resolveText("bookBackTranslate"), loadPromptContext()]);
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(
        () =>
          backTranslateLines({
            lines,
            source: lang,
            readerLocale: reader,
            model: { provider: model.provider, model: model.id, creds: { apiKey: apiKeyFor(model.provider) } },
            prompts,
            signal: requestDeadline(),
            run: (step, fn) => withStep(step, fn),
          }),
        model.params,
      );
      await meterAndSettle({
        uid: req.uid!,
        action: "bookBackTranslate",
        events,
        stats,
        projectId: project.id,
        project,
        kind: "fresh",
        source: "sync",
        startedAt,
        models: { text: model },
      });
      res.json({ lines: value });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/ai/story-fit", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { project } = req.body as { project: Project };
      const story = project.config.storyText?.trim() ?? "";
      if (story.length < 20) {
        res.status(400).json({ error: { message: "There's no story to check yet." } });
        return;
      }
      const [model, prompts] = await Promise.all([resolveText("storyCheck"), loadPromptContext()]);
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(() =>
        checkStoryFit({
          story,
          config: withTextModel(project.config, model),
          creds: { apiKey: apiKeyFor(model.provider) },
          model: model.id,
          prompts,
          signal: requestDeadline(),
        }),
        model.params,
      );
      await meterAndSettle({
        uid: req.uid!,
        action: "storyCheck",
        events,
        stats,
        projectId: project.id,
        project,
        kind: "fresh",
        source: "sync",
        startedAt,
        models: { text: model },
      });
      res.json(value);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/ai/analyze", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { project, missing } = req.body as { project: Project; missing?: unknown };
      const [model, prompts] = await Promise.all([resolveText("storyAnalysis"), loadPromptContext()]);
      let artworkLooks: { name: string; description: string; bodyPlan?: BodyPlan }[] = [];
      const sourceCharacters = await loadSourceArtCharacters(req.uid!, project).catch(() => []);
      if (sourceCharacters.length > 0) {
        try {
          const lookModel = await resolveText("extractArtLook");
          const lookStarted = Date.now();
          const lookRun = await withUsage(() =>
            extractArtLookFromImages({
              characters: sourceCharacters,
              creds: { apiKey: apiKeyFor(lookModel.provider) },
              model: lookModel.id,
              providerId: lookModel.provider,
              prompts,
              signal: requestDeadline(),
            }),
            lookModel.params,
          );
          await meterAndSettle({
            uid: req.uid!,
            action: "extractArtLook",
            events: lookRun.events,
            stats: lookRun.stats,
            projectId: project.id,
            project,
            kind: "fresh",
            source: "sync",
            startedAt: lookStarted,
            models: { text: lookModel },
          });
          artworkLooks = lookRun.value.characters;
        } catch {
          // Analysis still runs; pages then rely on the attached sheets.
        }
      }
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(() =>
        analyzeStory({
          story: project.config.storyText,
          config: withTextModel(project.config, model),
          creds: { apiKey: apiKeyFor(model.provider) },
          model: model.id,
          prompts,
          artworkLooks,
          previousAnchors: project.anchors,
          missing: Array.isArray(missing) ? missing.filter((name): name is string => typeof name === "string") : undefined,
          signal: requestDeadline(),
        }),
        // Without the bound action's parameters the analysis ran at the provider's
        // default thinking level, with no timeout of its own.
        model.params,
      );
      await meterAndSettle({
        uid: req.uid!,
        action: "storyAnalysis",
        events,
        stats,
        projectId: project.id,
        project,
        kind: "fresh",
        source: "sync",
        startedAt,
        models: { text: model },
      });
      res.json({ ...value, model: model.id });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/ai/extract-art-style", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { project } = req.body as { project: Project };
      const groups = collectSourceArtGroups(project);
      if (groups.length === 0) {
        res.status(400).json({ error: { message: "Add character artwork first." } });
        return;
      }
      const guest = isAnonymousToken(req.authToken);
      const characters = await loadSourceArtCharacters(req.uid!, project);
      if (characters.length === 0) {
        res.status(400).json({ error: { message: "The artwork could not be loaded." } });
        return;
      }
      // The same drawings are the same look. When they were read before, hand
      // back the saved style: no model call, no charge, the same wording.
      const allDrawings = characters.flatMap((character) => character.drawings);
      const allHashes = allDrawings.map((drawing) => drawing.sha256);
      const saved = await findCustomStyle(req.uid!, allHashes).catch(() => null);
      if (saved) {
        res.json({
          compatible: true,
          stylePrompt: saved.revision.promptDescription,
          characters: characters.map((character) => ({
            id: character.id,
            name: character.name,
            stylePrompt: saved.revision.promptDescription,
          })),
          customStyle: refOf(saved),
          cached: true,
        });
        return;
      }
      await ensureAffordAction(req.uid!, "extractArtStyle", requireTier(undefined, guest), {
        noNegativeBuffer: guest,
      });
      const [model, prompts] = await Promise.all([
        resolveText("extractArtStyle"),
        loadPromptContext(),
      ]);
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(() =>
        extractArtStyleFromImages({
          characters,
          creds: { apiKey: apiKeyFor(model.provider) },
          model: model.id,
          providerId: model.provider,
          prompts,
          signal: requestDeadline(),
        }),
        model.params,
      );
      await meterAndSettle({
        uid: req.uid!,
        action: "extractArtStyle",
        events,
        stats,
        projectId: project.id,
        project,
        kind: "fresh",
        source: "sync",
        startedAt,
        models: { text: model },
      });

      // Save what was read. A shared look is one style for all the drawings;
      // a clash saves one candidate per character, and the book points at
      // whichever the reader picks (it becomes active when a render uses it).
      const first = firstStyleArtwork(project, collectSourceArtGroups(project));
      let out: ExtractArtStyleResult = value;
      if (value.compatible && value.stylePrompt.trim()) {
        const customStyle = await saveReadLook({
          uid: req.uid!,
          project,
          hashes: allHashes,
          drawings: orderDrawings(allDrawings, first?.ref.blobId),
          stylePrompt: value.stylePrompt,
          names: first?.name ? [first.name] : characters.slice(0, 1).map((character) => character.name),
          model,
        });
        if (customStyle) out = { ...value, customStyle };
      } else {
        const options = await Promise.all(
          value.characters.map(async (option) => {
            const character = characters.find((candidate) => candidate.id === option.id);
            if (!character || character.drawings.length === 0) return option;
            const customStyle = await saveReadLook({
              uid: req.uid!,
              project,
              hashes: character.drawings.map((drawing) => drawing.sha256),
              drawings: orderDrawings(character.drawings),
              stylePrompt: option.stylePrompt,
              names: [option.name],
              model,
            });
            return customStyle ? { ...option, customStyle } : option;
          }),
        );
        out = { ...value, characters: options };
      }
      res.json(out);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/ai/extract-art-look", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { project } = req.body as { project: Project };
      const groups = collectSourceArtGroups(project);
      if (groups.length === 0) {
        res.status(400).json({ error: { message: "Add character artwork first." } });
        return;
      }
      const guest = isAnonymousToken(req.authToken);
      await ensureAffordAction(req.uid!, "extractArtLook", requireTier(undefined, guest), {
        noNegativeBuffer: guest,
      });
      const characters = await loadSourceArtCharacters(req.uid!, project);
      if (characters.length === 0) {
        res.status(400).json({ error: { message: "The artwork could not be loaded." } });
        return;
      }
      const [model, prompts] = await Promise.all([
        resolveText("extractArtLook"),
        loadPromptContext(),
      ]);
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(() =>
        extractArtLookFromImages({
          characters,
          creds: { apiKey: apiKeyFor(model.provider) },
          model: model.id,
          providerId: model.provider,
          prompts,
          signal: requestDeadline(),
        }),
        model.params,
      );
      await meterAndSettle({
        uid: req.uid!,
        action: "extractArtLook",
        events,
        stats,
        projectId: project.id,
        project,
        kind: "fresh",
        source: "sync",
        startedAt,
        models: { text: model },
      });
      res.json(value);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/ai/anchor-description", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { project, anchorId } = req.body as { project: Project; anchorId: string };
      const anchor = project.anchors?.find((a) => a.id === anchorId);
      if (!anchor) {
        res.status(400).json({ error: { message: "Anchor not found." } });
        return;
      }
      const model = await resolveText("anchorDescription");
      const prompts = await loadPromptContext();
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(() =>
        generateAnchorDescription({
          // The story as it reads now: once drawing has started, what the pages say.
          story: storyOf(project),
          config: withTextModel(project.config, model),
          creds: { apiKey: apiKeyFor(model.provider) },
          model: model.id,
          name: anchor.name,
          type: anchor.type,
          existingAnchors: (project.anchors ?? [])
            .filter((a) => a.id !== anchorId)
            .map((a) => ({ name: a.name, type: a.type, description: a.description })),
          prompts,
          signal: requestDeadline(),
        }),
        model.params,
      );
      await meterAndSettle({
        uid: req.uid!,
        action: "anchorDescription",
        events,
        stats,
        projectId: project.id,
        project,
        kind: "fresh",
        targetId: anchorId,
        source: "sync",
        startedAt,
        models: { text: model },
      });
      res.json({ description: value });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/ai/screenplay", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { project, edit, previous } = req.body as {
        project: Project;
        edit?: string;
        previous?: ScreenplayDoc;
      };
      const [model, prompts, typography, layouts] = await Promise.all([
        resolveText("screenplay"),
        loadPromptContext(),
        getTypographyConfig(),
        getLayoutsConfig(),
      ]);
      const coverDesign = await coverDesignForPlan(req.uid!, project, previous);
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(() =>
        generateScreenplay({
          coverDesign,
          config: withTextModel(project.config, model),
          anchors: project.anchors ?? [],
          creds: { apiKey: apiKeyFor(model.provider) },
          model: model.id,
          edit,
          previous,
          prompts,
          signal: requestDeadline(),
          findTies: true,
          pageRoom: { typography, layouts, fontFamily: project.design?.defaultFontFamily },
        }),
        model.params,
      );
      await meterAndSettle({
        uid: req.uid!,
        action: "screenplay",
        events,
        stats,
        projectId: project.id,
        project,
        kind: edit?.trim() ? "edit" : "fresh",
        source: "sync",
        startedAt,
        models: { text: model },
      });
      res.json(value);
    } catch (err) {
      sendError(res, err);
    }
  });

  /**
   * Read one chat message from the guided studio and return the facts it states.
   *
   * Server-side for the same reasons as every other AI call — the model comes from
   * the admin config, the key never leaves here, and usage is metered — plus one
   * specific to this route: the world the model is offered (age bands, art styles,
   * printable sizes) is read from the live config here, so a client cannot widen it
   * by claiming a band that no longer exists.
   *
   * It returns a PROPOSAL. The patch is applied on the client, through
   * `applyGuidePatch`, into the project the client already owns — this route never
   * writes a book. That keeps the single-writer rule intact (the client owns the
   * project document and its undo history) and means a bad interpretation costs a
   * rejected patch rather than a corrupted book.
   */
  app.post("/ai/guide/interpret", json, async (req: AuthedRequest, res: Response) => {
    try {
      const {
        project,
        message: rawMessage,
        transcript: rawTranscript,
        pending,
        marked: rawMarked,
        selected: rawSelected,
      } = req.body as {
        project: Project;
        message?: unknown;
        transcript?: unknown;
        pending?: unknown;
        marked?: unknown;
        selected?: unknown;
      };
      // What the reader has selected on the book ("Amanda's portrait"). Context
      // for "her" and "this" only, like the marked passage.
      const selected =
        typeof rawSelected === "string" && rawSelected.trim() ? rawSelected.trim().slice(0, 120) : undefined;
      // A marked passage is only believed when it is really in the story; the
      // model reads it to resolve "make this nicer", never to decide anything else.
      const marked =
        typeof rawMarked === "string" && rawMarked.trim() && project?.config?.storyText?.includes(rawMarked.trim())
          ? rawMarked.trim().slice(0, 1500)
          : undefined;
      const message = typeof rawMessage === "string" ? rawMessage.trim() : "";
      if (!message) {
        res.status(400).json({ error: { message: "There's no message to read." } });
        return;
      }
      const guide = await getGuideConfig();

      // Bounded before it reaches a prompt: an unbounded paste is a cost we'd pay
      // per turn. The ceiling is admin-set rather than a constant because the one
      // message we actively ask for — the parent's own story text, pasted — is
      // 40,000 characters, and a 2,000-character wall built for conversational
      // turns was rejecting it.
      if (message.length > guide.extraction.maxMessageChars) {
        res.status(400).json({ error: { message: "That message is too long to read at once." } });
        return;
      }

      // Free by default (every text action ships free), so there is no Spark gate
      // to hold the line here. This counter is the one that can, if an admin ever
      // needs it to — checked before the call so a refusal costs us nothing.
      await ensureWithinQuota(req.uid!, "guideTurnsPerBook", project.id);

      const [model, prompts, audience, artStyles, storyCraft] = await Promise.all([
        resolveText("guideInterpret"),
        loadPromptContext(),
        getAudienceConfig(),
        getArtStylesConfig(),
        getStoryCraftConfig(),
      ]);
      const playlist = resolveGuidePlaylist(guide.playlist);
      // The same context the browser will build when it applies the result. It has
      // to be, or the server's dry run clears a claim the client then refuses —
      // and the repair loop would be correcting against the wrong rules.
      const patchContext = guidePatchContext({ audience, artStyles, storyCraft });
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(() =>
        interpretGuideTurn({
          project,
          message,
          playlist,
          transcript: parseGuideTranscript(rawTranscript),
          patchContext,
          creds: { apiKey: apiKeyFor(model.provider) },
          model: model.id,
          providerId: model.provider,
          prompts,
          thresholds: guide.extraction.thresholds,
          repairAttempts: guide.extraction.repairAttempts,
          temperature: guide.extraction.temperature,
          ...(marked ? { marked } : {}),
          ...(selected ? { selected } : {}),
          ...(guide.agent.enabled
            ? {
                skills: {
                  enabled: enabledSkills(guide.agent),
                  floor: guide.agent.turn.commandFloor,
                  max: guide.agent.turn.maxCommands,
                  pending: typeof pending === "string" ? pending.slice(0, 300) : undefined,
                },
              }
            : {}),
          signal: requestDeadline(),
        }),
        model.params,
      );
      await meterAndSettle({
        uid: req.uid!,
        action: "guideInterpret",
        events,
        stats,
        projectId: project.id,
        project,
        kind: "fresh",
        source: "sync",
        startedAt,
        models: { text: model },
      });
      await incrementQuota(req.uid!, "guideTurnsPerBook", project.id);

      // Logged whatever came back, including the turns we failed to read — those
      // are the rows worth reading later. Best-effort: a log write must never cost
      // the reader their answer.
      const turnId = await recordGuideTurn({
        uid: req.uid!,
        projectId: project.id,
        message,
        componentId: activeComponentId(playlist, project),
        result: value,
        proposedSlots: patchedSlotIds(value.patch),
        model,
        latencyMs: Date.now() - startedAt,
      }).catch(() => null);

      res.json({ ...value, turnId });
    } catch (err) {
      sendError(res, err);
    }
  });

  /**
   * Admin "try it": read one sentence against a book with the guide settings AS
   * EDITED (the unsaved draft), and say which skills would run with which
   * arguments, which were refused and why. Nothing is written, logged, metered or
   * counted against a quota — the book is only read, and the result is not applied.
   * Admin-only; a customer gets the same refusal as for any admin route.
   */
  app.post("/ai/guide/try", json, async (req: AuthedRequest, res: Response) => {
    try {
      if (!(await isAdminUid(req.uid!))) {
        res.status(403).json({ error: { message: "Admins only." } });
        return;
      }
      const { project, message: rawMessage, draft } = req.body as {
        project: Project;
        message?: unknown;
        draft?: unknown;
      };
      const message = typeof rawMessage === "string" ? rawMessage.trim().slice(0, 2000) : "";
      if (!message || !project?.id) {
        res.status(400).json({ error: { message: "Pick a book and type a sentence." } });
        return;
      }
      const guide = draft ? normalizeGuideConfig(draft) : await getGuideConfig();
      const [model, prompts, audience, artStyles, storyCraft] = await Promise.all([
        resolveText("guideInterpret"),
        loadPromptContext(),
        getAudienceConfig(),
        getArtStylesConfig(),
        getStoryCraftConfig(),
      ]);
      const playlist = resolveGuidePlaylist(guide.playlist);
      const { value } = await withUsage(
        () =>
          interpretGuideTurn({
            project,
            message,
            playlist,
            transcript: [],
            patchContext: guidePatchContext({ audience, artStyles, storyCraft }),
            creds: { apiKey: apiKeyFor(model.provider) },
            model: model.id,
            providerId: model.provider,
            prompts,
            thresholds: guide.extraction.thresholds,
            repairAttempts: guide.extraction.repairAttempts,
            temperature: guide.extraction.temperature,
            ...(guide.agent.enabled
              ? {
                  skills: {
                    enabled: enabledSkills(guide.agent),
                    floor: guide.agent.turn.commandFloor,
                    max: guide.agent.turn.maxCommands,
                  },
                }
              : {}),
            signal: requestDeadline(),
          }),
        model.params,
      );
      res.json({
        skillsOn: guide.agent.enabled,
        intent: value.intent,
        reply: value.reply,
        confidence: value.confidence,
        commands: value.commands ?? [],
        overflowCommands: value.overflowCommands ?? [],
        refusedCommands: value.refusedCommands ?? [],
        facts: value.claims.map((c) => c.slot),
        refusedFacts: value.refused.length,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  /**
   * What the browser did with the proposal it was given.
   *
   * Its own route because the answer is not known when the turn is answered: the
   * patch is applied client-side, against the live project. Without this, the log
   * holds only what the model suggested, and the question anyone actually has
   * — "did the parent's message end up in their book?" — cannot be asked of it.
   *
   * Cheap and unmetered. It writes four short arrays onto a row this user already
   * owns, keyed by an id the server minted for them, so there is nothing here to
   * ration and no other user's row to reach.
   */
  app.post("/ai/guide/outcome", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { turnId, applied, unchanged, rejected, admittedFailure } = req.body as {
        turnId?: unknown;
        applied?: unknown;
        unchanged?: unknown;
        rejected?: unknown;
        admittedFailure?: unknown;
      };
      if (typeof turnId !== "string" || !turnId) {
        res.status(400).json({ error: { message: "No turn to report on." } });
        return;
      }
      const slots = (value: unknown): string[] =>
        Array.isArray(value)
          ? value.filter((id): id is string => typeof id === "string").slice(0, 24)
          : [];

      await recordGuideTurnOutcome({
        uid: req.uid!,
        turnId,
        outcome: {
          applied: slots(applied),
          unchanged: slots(unchanged),
          rejected: Array.isArray(rejected)
            ? rejected
                .filter(
                  (entry): entry is { key: string; reason: string } =>
                    !!entry &&
                    typeof entry === "object" &&
                    typeof (entry as { key?: unknown }).key === "string",
                )
                .map((entry) => ({ key: entry.key, reason: String(entry.reason ?? "") }))
                .slice(0, 24)
            : [],
          admittedFailure: admittedFailure === true,
        },
      });
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err);
    }
  });

  /**
   * Something the reader did that is not a typed message — a tap, an undo, a price
   * shown, the order screen opened.
   *
   * The turn log only ever sees sentences, so a book answered by tapping was
   * invisible to every report. This is the other half. A closed list of kinds, a
   * flat bounded detail, a per-user rate ceiling, and an answer that is always
   * `ok` unless the request is malformed: telemetry must never be something the
   * reader can feel.
   */
  app.post("/ai/guide/event", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { projectId, kind, detail } = (req.body ?? {}) as {
        projectId?: unknown;
        kind?: unknown;
        detail?: unknown;
      };
      if (typeof projectId !== "string" || !projectId || !isGuideEventKind(kind)) {
        res.status(400).json({ error: { message: "Nothing to record." } });
        return;
      }
      const kept = await recordGuideEvent({ uid: req.uid!, projectId, kind, detail });
      res.json({ ok: true, kept });
    } catch (err) {
      sendError(res, err);
    }
  });

  /**
   * Phrase the guide's configured lines in the reader's chat language.
   *
   * The configured sentence is the meaning; this only decides the words. Names
   * are passed separately and a phrasing that loses one falls back to the
   * meaning (`speakGuideLines`).
   */
  app.post("/ai/guide/speak", json, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        projectId?: unknown;
        language?: unknown;
        names?: unknown;
        lines?: unknown;
        mode?: unknown;
        open?: unknown;
        learned?: unknown;
        transcript?: unknown;
      };
      if (body.mode === "next") {
        const open = typeof body.open === "string" ? body.open.slice(0, 2000) : "";
        const learned = typeof body.learned === "string" ? body.learned.slice(0, 1000) : "";
        const transcript = typeof body.transcript === "string" ? body.transcript.slice(0, 4000) : "";
        if (typeof body.language !== "string" || !body.language.trim()) {
          res.status(400).json({ error: { message: "Nothing to say." } });
          return;
        }
        const [model, prompts] = await Promise.all([resolveText("guideSpeak"), loadPromptContext()]);
        const startedAt = Date.now();
        const { value, events, stats } = await withUsage(() =>
          askGuideNext({
            language: String(body.language).slice(0, 80),
            names: Array.isArray(body.names)
              ? body.names.filter((n): n is string => typeof n === "string").slice(0, 24)
              : [],
            learned,
            open,
            transcript,
            creds: { apiKey: apiKeyFor(model.provider) },
            model: model.id,
            providerId: model.provider,
            prompts,
            signal: requestDeadline(),
          }),
          model.params,
        );
        await meterAndSettle({
          uid: req.uid!,
          action: "guideSpeak",
          events,
          stats,
          ...(typeof body.projectId === "string" && body.projectId ? { projectId: body.projectId } : {}),
          kind: "fresh",
          source: "sync",
          startedAt,
          models: { text: model },
        });
        res.json(value);
        return;
      }
      const lines = Array.isArray(body.lines)
        ? body.lines
            .filter(
              (line): line is { id: string; meaning: string } =>
                !!line &&
                typeof (line as { id?: unknown }).id === "string" &&
                typeof (line as { meaning?: unknown }).meaning === "string",
            )
            .slice(0, 12)
            .map((line) => ({ id: line.id.slice(0, 60), meaning: line.meaning.slice(0, 1200) }))
        : [];
      if (typeof body.language !== "string" || !body.language.trim() || lines.length === 0) {
        res.status(400).json({ error: { message: "Nothing to say." } });
        return;
      }
      const [model, prompts] = await Promise.all([resolveText("guideSpeak"), loadPromptContext()]);
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(() =>
        speakGuideLines({
          language: String(body.language).slice(0, 80),
          names: Array.isArray(body.names)
            ? body.names.filter((n): n is string => typeof n === "string").slice(0, 24)
            : [],
          lines,
          creds: { apiKey: apiKeyFor(model.provider) },
          model: model.id,
          providerId: model.provider,
          prompts,
          signal: requestDeadline(),
        }),
        model.params,
      );
      await meterAndSettle({
        uid: req.uid!,
        action: "guideSpeak",
        events,
        stats,
        ...(typeof body.projectId === "string" && body.projectId ? { projectId: body.projectId } : {}),
        kind: "fresh",
        source: "sync",
        startedAt,
        models: { text: model },
      });
      res.json({ lines: value });
    } catch (err) {
      sendError(res, err);
    }
  });

  /**
   * Phrase one guide message in the persona and the chat language.
   *
   * The meanings are decided on the client from trusted beats; the persona and
   * style are read from the admin config here, so a client cannot restyle the
   * guide. The client validates the result (`validateComposed`) and shows the
   * configured wording when it fails.
   */
  app.post("/ai/guide/compose", json, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        projectId?: unknown;
        language?: unknown;
        locale?: unknown;
        names?: unknown;
        meanings?: unknown;
        transcript?: unknown;
      };
      const meanings = Array.isArray(body.meanings)
        ? body.meanings.filter((m): m is string => typeof m === "string" && Boolean(m.trim())).slice(0, 6).map((m) => m.slice(0, 600))
        : [];
      if (typeof body.language !== "string" || !body.language.trim() || meanings.length === 0) {
        res.status(400).json({ error: { message: "Nothing to say." } });
        return;
      }
      const guide = await getGuideConfig();
      if (!guide.agent.composer.enabled || !guide.agent.persona.enabled) {
        res.status(409).json({ error: { message: "The composer is off." } });
        return;
      }
      const [model, prompts] = await Promise.all([resolveText("guideCompose"), loadPromptContext()]);
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(
        () =>
          composeGuideMessage({
            language: String(body.language).slice(0, 80),
            locale: typeof body.locale === "string" ? body.locale.slice(0, 16) : "en-US",
            names: Array.isArray(body.names)
              ? body.names.filter((n): n is string => typeof n === "string").slice(0, 24)
              : [],
            meanings,
            transcript: typeof body.transcript === "string" ? body.transcript.slice(0, 3000) : "",
            persona: guide.agent.persona,
            style: guide.agent.style.lines,
            creds: { apiKey: apiKeyFor(model.provider) },
            model: model.id,
            providerId: model.provider,
            prompts,
            signal: requestDeadline(),
          }),
        model.params,
      );
      await meterAndSettle({
        uid: req.uid!,
        action: "guideCompose",
        events,
        stats,
        ...(typeof body.projectId === "string" && body.projectId ? { projectId: body.projectId } : {}),
        kind: "fresh",
        source: "sync",
        startedAt,
        models: { text: model },
      });
      res.json({ text: value });
    } catch (err) {
      sendError(res, err);
    }
  });

  /**
   * Answer a how-to question from the help articles and the book's state.
   * Never states prices; says it isn't sure when the sheet doesn't cover it.
   */
  app.post("/ai/guide/answer", json, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        project?: Project;
        question?: unknown;
        language?: unknown;
        locale?: unknown;
        transcript?: unknown;
      };
      const question = typeof body.question === "string" ? body.question.trim().slice(0, 800) : "";
      const project = body.project;
      if (!question || !project || typeof project !== "object") {
        res.status(400).json({ error: { message: "There's no question to answer." } });
        return;
      }
      const guide = await getGuideConfig();
      if (!guide.agent.enabled || !guide.agent.answers.enabled) {
        res.status(409).json({ error: { message: "Answers are off." } });
        return;
      }
      const [model, prompts] = await Promise.all([resolveText("guideAnswer"), loadPromptContext()]);
      const startedAt = Date.now();
      const guest = isAnonymousToken(req.authToken);
      const { value, events, stats } = await withUsage(
        () =>
          answerGuideQuestion({
            language: typeof body.language === "string" ? body.language.slice(0, 80) : "English (en-US)",
            locale: typeof body.locale === "string" ? body.locale.slice(0, 16) : "en-US",
            question,
            help: helpSheetText(resolveHelpArticles(guide.agent.help.articles)),
            skills: skillsHelpText(guide.agent),
            book: bookFactsText(project, guest),
            transcript: typeof body.transcript === "string" ? body.transcript.slice(0, 3000) : "",
            persona: guide.agent.persona,
            style: guide.agent.style.answers,
            creds: { apiKey: apiKeyFor(model.provider) },
            model: model.id,
            providerId: model.provider,
            prompts,
            signal: requestDeadline(),
          }),
        model.params,
      );
      await meterAndSettle({
        uid: req.uid!,
        action: "guideAnswer",
        events,
        stats,
        projectId: project.id,
        kind: "fresh",
        source: "sync",
        startedAt,
        models: { text: model },
      });
      res.json(value);
    } catch (err) {
      sendError(res, err);
    }
  });

  /**
   * Read who is in a manuscript the reader wrote or pasted. Returns names and
   * stated ages only; the story is never rewritten.
   */
  app.post("/ai/guide/extract-cast", json, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body ?? {}) as { projectId?: unknown; story?: unknown };
      const story = typeof body.story === "string" ? body.story.slice(0, OWN_WORDS_MAX_CHARS) : "";
      if (!story.trim()) {
        res.status(400).json({ error: { message: "There's no story to read yet." } });
        return;
      }
      const [model, prompts] = await Promise.all([resolveText("guideExtractCast"), loadPromptContext()]);
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(() =>
        extractManuscriptCast({
          story,
          creds: { apiKey: apiKeyFor(model.provider) },
          model: model.id,
          providerId: model.provider,
          prompts,
          signal: requestDeadline(),
        }),
        model.params,
      );
      await meterAndSettle({
        uid: req.uid!,
        action: "guideExtractCast",
        events,
        stats,
        ...(typeof body.projectId === "string" && body.projectId ? { projectId: body.projectId } : {}),
        kind: "fresh",
        source: "sync",
        startedAt,
        models: { text: model },
      });
      res.json(value);
    } catch (err) {
      sendError(res, err);
    }
  });

  /**
   * Read a parent's first longer message: the finished story, or a description of
   * the story they want written. The decision model reads it first; the text
   * binding's LLM answers when that one is off, fails or is unsure. Only a
   * reading either way: the client decides, and asks the parent whenever this is
   * unsure, fails or is late.
   */
  app.post("/ai/guide/read-opening", json, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body ?? {}) as { projectId?: unknown; text?: unknown; entry?: unknown };
      const text = typeof body.text === "string" ? body.text.slice(0, OPENING_READ_MAX_CHARS) : "";
      if (!text.trim()) {
        res.status(400).json({ error: { message: "There's nothing to read yet." } });
        return;
      }
      const entry = body.entry === "guided" || body.entry === "own" ? body.entry : null;
      const [decision, prompts] = await Promise.all([resolveDecisionAction("guideReadOpening"), loadPromptContext()]);
      const startedAt = Date.now();
      const signal = requestDeadline();
      // The LLM is resolved only when it is needed, so a missing text binding
      // never stands in the way of a decision model that can answer.
      let fallbackModel: ModelSelection | undefined;
      const { value: run, events, stats } = await withUsage(() =>
        decideOpeningKind({
          text,
          entry,
          prompts,
          resolution: decision,
          credentials: (provider) => {
            try {
              return { apiKey: apiKeyFor(provider) };
            } catch {
              return null;
            }
          },
          // Each side is its own step in the run, so the debug export and the
          // logs show which model answered, what it cost and why the LLM was asked.
          scope: (phase, _timeoutMs, fn) => withStep(phase === "decision" ? "decision" : "decisionFallback", fn),
          fallback: async () => {
            const model = await resolveText(decision.fallback);
            fallbackModel = model;
            return withTextParams(model.params, () =>
              readOpeningText({
                text,
                entry,
                creds: { apiKey: apiKeyFor(model.provider) },
                model: model.id,
                providerId: model.provider,
                prompts,
                signal,
              }),
            );
          },
          signal,
        }),
      );
      if (run.fallbackReason === "error") {
        console.warn(`[ai] story-or-idea decision failed, the LLM answered: ${run.decisionError ?? "unknown error"}`);
      }
      await meterAndSettle({
        uid: req.uid!,
        action: "guideReadOpening",
        events,
        stats,
        ...(typeof body.projectId === "string" && body.projectId ? { projectId: body.projectId } : {}),
        kind: "fresh",
        source: "sync",
        startedAt,
        models: { decision: run.decisionModel, text: fallbackModel },
      });
      res.json({
        ...run.value,
        source: run.source,
        ...(run.fallbackReason ? { fallbackReason: run.fallbackReason } : {}),
        ...(run.decisionConfidence !== undefined ? { decisionConfidence: run.decisionConfidence } : {}),
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  /**
   * Suggest what happens on one page, from its words and its neighbors. Free for the
   * reader (text only, no picture), so it is limited per person instead of priced.
   * The answer is cleaned in code: a style request is taken out and only the book's
   * own people can be named.
   */
  // Idea cards for the chat: a few premises the parent can pick from before the
  // story is written. Free (no price rule), rate-limited, and off when the
  // storyPremise step is switched off in Admin. With `pick`, it pitches as the
  // draft would and also returns the one it would write: the chat asks for that
  // in the background while the parent reviews the brief, so the writer can
  // start at once when they say go.
  app.post("/ai/story-premises", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { project, brief: rawBrief, pick } = req.body as { project?: Project; brief?: unknown; pick?: unknown };
      const forDraft = pick === true;
      const parsed = storyBriefSchema.safeParse(rawBrief);
      if (!project?.config || !parsed.success || parsed.data.mode === "own") {
        res.status(400).json({ error: { message: "That story brief isn't valid." } });
        return;
      }
      const selection = await optionalStoryStepModel("storyPremise");
      if (!selection) {
        res.status(409).json({ error: { message: "Story ideas are switched off." } });
        return;
      }
      const limited = forDraft
        ? await consumeRateLimit(`story_premise_picks_${req.uid}`, PREMISE_PICKS_PER_WINDOW, PREMISE_CARDS_WINDOW_MS)
        : await consumeRateLimit(`story_premises_${req.uid}`, PREMISE_CARDS_PER_WINDOW, PREMISE_CARDS_WINDOW_MS);
      if (limited) {
        res.status(429).json({ error: { message: "That's a lot of ideas in a short time. Pick one, or just write the story." } });
        return;
      }
      const [prompts, accountRules, memory] = await Promise.all([loadPromptContext(), readWritingRules(req.uid), readIdeaMemory(req.uid)]);
      const brief = withAccountRules(
        normalizeStoryBriefForCraft(
          { ...(parsed.data as StoryBrief), premise: undefined },
          resolveStoryCraftFor(project.config.ageRangeId, prompts),
        ),
        accountRules,
      );
      const startedAt = Date.now();
      // A pick the app no longer wants (the brief moved on, or a card was picked) stops here too.
      const left = new AbortController();
      res.once("close", () => {
        if (!res.writableEnded) left.abort(new DOMException("The app stopped the idea pitch.", "AbortError"));
      });
      const { value, events, stats } = await withUsage(
        () =>
          generateStoryPremises({
            brief,
            config: project.config,
            count: forDraft ? PREMISES_FOR_PICK : PREMISE_CARDS,
            provider: selection.provider,
            model: selection.id,
            creds: { apiKey: apiKeyFor(selection.provider) },
            prompts,
            signal: AbortSignal.any([requestDeadline(), left.signal]),
            memory,
          }),
        selection.params,
      );
      await meterAndSettle({
        uid: req.uid!,
        action: "storyPremise",
        events,
        stats,
        ...(typeof project.id === "string" && project.id ? { projectId: project.id } : {}),
        kind: "fresh",
        source: "sync",
        startedAt,
        models: { text: selection },
      });
      if (value.length === 0) {
        res.status(422).json({ error: { message: "No ideas came back this time. Try again, or just write the story." } });
        return;
      }
      const picked = forDraft ? pickPremise(value) : null;
      // Cards the parent sees are remembered; of a background pick, only the idea that will be written.
      await rememberStoryIdeas(req.uid, forDraft ? (picked ? [picked] : []) : value);
      res.json({ premises: value.map(asPremise), ...(picked ? { picked } : {}) });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/ai/page-scene", json, async (req: AuthedRequest, res: Response) => {
    try {
      const body = (req.body ?? {}) as { projectId?: unknown; request?: unknown };
      const request = boundedPageSceneRequest(body.request as Partial<PageSceneRequest> | undefined);
      if (!hasSomethingToGoOn(request)) {
        res.status(400).json({ error: { message: "Add the words for this page first, then I can suggest what happens." } });
        return;
      }
      if (await consumeRateLimit(`page_scene_${req.uid}`, PAGE_SCENE_PER_WINDOW, PAGE_SCENE_WINDOW_MS)) {
        res.status(429).json({
          error: { message: "That's a lot of suggestions in a short time. Wait a few minutes, or write the description yourself." },
        });
        return;
      }
      const [model, prompts] = await Promise.all([resolveText("pageScene"), loadPromptContext()]);
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(() =>
        suggestPageScene({
          request,
          creds: { apiKey: apiKeyFor(model.provider) },
          model: model.id,
          providerId: model.provider,
          prompts,
          signal: requestDeadline(),
        }),
        model.params,
      );
      await meterAndSettle({
        uid: req.uid!,
        action: "pageScene",
        events,
        stats,
        ...(typeof body.projectId === "string" && body.projectId ? { projectId: body.projectId } : {}),
        kind: "fresh",
        source: "sync",
        startedAt,
        models: { text: model },
      });
      if (!value) {
        res.status(422).json({ error: { message: "I couldn't come up with a description for this page. Try writing a few words about it." } });
        return;
      }
      res.json(value);
    } catch (err) {
      sendError(res, err);
    }
  });

  // --- Image actions --------------------------------------------------------

  app.post("/ai/anchor-image", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { project, anchorId, options, tier: rawTier } = req.body as {
        project: Project;
        anchorId: string;
        options?: AnchorRunOptions;
        tier?: string;
      };
      const anchor = project.anchors?.find((a) => a.id === anchorId);
      if (!anchor) {
        res.status(400).json({ error: { message: "Anchor not found." } });
        return;
      }
      // A saved custom style speaks for itself: the wording and drawing come
      // from the record, not from whatever the client sent next to the pointer.
      await applyCustomStyleToProject(req.uid!, project);
      // Guests receive the same production quality, with no negative buffer.
      const guest = isAnonymousToken(req.authToken);
      const tier = requireTier(rawTier, guest);
      const anchorIsEdit = typeof options?.edit === "string" && options.edit.trim().length > 0;
      const renderKind = runKindOf(options, anchorIsEdit);
      const hasPhoto =
        anchor.type === "character" && !anchor.versions
          ? await hasLikenessPhotoForSubject(req.uid!, project.id, anchorId).catch(() => false)
          : false;
      const referenceCount = plannedAnchorReferences(
        project,
        anchorId,
        { ...(options ?? {}), hasPhoto },
        await referenceLimitsForAction("anchorImage", tier),
      );
      const quotedSparks = await ensureAffordAction(req.uid!, "anchorImage", tier, {
        noNegativeBuffer: guest,
        kind: renderKind,
        referenceCount,
      });
      const [models, prompts, layouts, capabilities, generationTuning] = await Promise.all([
        resolveImageModels("anchorImage", tier),
        loadPromptContext(),
        getLayoutsConfig(),
        loadModelCapabilities(),
        getGenerationTuningConfig(),
      ]);
      const env = backendPipelineEnv(
        req.uid!,
        models,
        prompts,
        capabilities,
        layouts,
        generationTuning,
        "anchorImage",
      );
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(() =>
        renderAnchor(project, anchor, { ...(options ?? {}), signal: requestDeadline() }, env),
      );
      const estimateProfile = estimateProfileForAction({
        action: "anchorImage",
        tier,
        model: models.anchorImageModel,
        tuning: generationTuningFor(generationTuning, "anchorImage"),
        kind: renderKind,
      });
      await meterAndSettle({
        uid: req.uid!,
        action: "anchorImage",
        tier,
        events,
        stats,
        projectId: project.id,
        project,
        kind: renderKind,
        targetId: anchorId,
        source: "sync",
        quotedSparks,
        startedAt,
        models: { image: models.anchorImageModel, text: models.textModel },
        generation: value.generation,
        estimateProfile,
        inputReferenceCount: value.inputReferenceCount,
        outputSize: value.outputSize,
        latency: {
          profile: estimateProfile,
          refs:
            value.inputReferenceCount ??
            containedAnchorsFor(anchor, project.anchors ?? []).length,
        },
      });
      res.json(stampImageProvenance(value, tier, models.anchorImageModel));
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/ai/illustration", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { project, spreadId, options, tier: rawTier, coverContinuationBlobId } = req.body as {
        project: Project;
        spreadId: string;
        options?: IllustrationRunOptions;
        tier?: string;
        /**
         * Cover-pair generation only: blob id of the already-rendered FRONT
         * cover. When present, the back cover is rendered as a true outpaint
         * continuation of the front's real edge pixels (`renderCoverContinuation`)
         * instead of a normal `renderIllustration` call. Sent as its own
         * request (front, then back) rather than combined into one, so
         * neither render risks the function's timeout the way a single
         * "generate both" request used to.
         */
        coverContinuationBlobId?: string;
      };
      const spread = findSpread(project, spreadId);
      if (!spread) {
        res.status(400).json({ error: { message: "Spread not found." } });
        return;
      }
      const cover = isCoverId(spreadId);
      const action = cover ? "coverIllustration" : "pageIllustration";
      // A design the reader chose in the studio counts as this book's, so the
      // next book avoids it too.
      if (cover && spread.coverDesign) void rememberCoverDesign(req.uid!, project.id, spread.coverDesign);
      await applyCustomStyleToProject(req.uid!, project);
      // Guests receive the same production quality, with no negative buffer.
      const guest = isAnonymousToken(req.authToken);
      // A continuous back cover uses the same production-quality binding as
      // every other customer image.
      const tier = requireTier(rawTier, guest);
      // An "edit" is a re-roll carrying an instruction. These count against the
      // per-book edit quota (scoped to the project); fresh generations don't.
      const isEdit = typeof options?.edit === "string" && options.edit.trim().length > 0;
      if (isEdit) await ensureWithinQuota(req.uid!, "editsPerBook", project.id);
      // A manual mask is an edit for pricing too — it takes the same surgical
      // path, and `meterAndSettle` below already classifies it that way.
      const renderKind = generationRenderKindOf({
        ...options,
        continuation: Boolean(coverContinuationBlobId),
      });
      const referenceCount = plannedIllustrationReferences(
        project,
        spreadId,
        { ...(options ?? {}), masked: Boolean(options?.mask), continuation: Boolean(coverContinuationBlobId) },
        await referenceLimitsForAction(action, tier),
      );
      const printPrep = await printPrepDue(req.uid!, project, spreadId, action);
      const quotedSparks = await ensureAffordAction(req.uid!, action, tier, {
        noNegativeBuffer: guest,
        kind: renderKind,
        referenceCount,
        printPrep,
      });
      const printPrepSparks = printPrep
        ? await printPrepShare(req.uid!, action, tier, renderKind, referenceCount, quotedSparks)
        : 0;
      const [models, prompts, layouts, capabilities, generationTuning] = await Promise.all([
        resolveImageModels(cover ? "coverIllustration" : "pageIllustration", tier),
        loadPromptContext(),
        getLayoutsConfig(),
        loadModelCapabilities(),
        getGenerationTuningConfig(),
      ]);
      const env = backendPipelineEnv(
        req.uid!,
        models,
        prompts,
        capabilities,
        layouts,
        generationTuning,
        action,
      );
      const startedAt = Date.now();
      const { value, events, stats } = await withUsage(async () => {
        const signal = requestDeadline();
        if (coverContinuationBlobId) {
          const front = await env.loadBlob(coverContinuationBlobId);
          if (!front) throw new Error("The front cover couldn't be loaded for continuation.");
          try {
            return await renderCoverContinuation(project, spread, { ...front, blobId: coverContinuationBlobId }, env, { signal });
          } catch (err) {
            // A back cover all the same: drawn on its own when the wraparound can't be painted.
            if (signal.aborted) throw err;
            console.warn("[ai] wraparound back cover failed; drawing it on its own", { err: String(err) });
          }
        }
        return renderIllustration(project, spread, { ...(options ?? {}), signal }, env);
      });
      const estimateProfile = estimateProfileForAction({
        action,
        tier,
        model: models.imageModel,
        tuning: generationTuningFor(generationTuning, action),
        kind: renderKind,
      });
      await meterAndSettle({
        uid: req.uid!,
        action,
        tier,
        events,
        stats,
        projectId: project.id,
        project,
        // A manual mask is an edit for both pricing history and bucketing.
        kind: renderKind,
        targetId: spreadId,
        source: "sync",
        quotedSparks,
        ...(printPrep ? { printPrep: { slotId: spreadId, sparks: printPrepSparks } } : {}),
        startedAt,
        models: { image: models.imageModel, text: models.textModel },
        generation: value?.generation,
        estimateProfile,
        inputReferenceCount: value?.inputReferenceCount,
        outputSize: value?.outputSize,
        ...(value
          ? {
              latency: {
                profile: estimateProfile,
                refs:
                  value.inputReferenceCount ??
                  effectiveAnchorIds(project.anchors, spread).length,
              },
            }
          : {}),
      });
      if (isEdit) await incrementQuota(req.uid!, "editsPerBook", project.id);
      if (value) {
        if (spreadId === COVER_FRONT_ID && value.artStyleKey && !coverContinuationBlobId) {
          await captureStyleCover(req.uid!, {
            style: project.config.artStyle,
            projectId: project.id,
            blobId: value.blobId,
          });
        }
        res.json(stampImageProvenance(value, tier, models.imageModel));
        return;
      }
      res.json(value);
    } catch (err) {
      sendError(res, err);
    }
  });

  // --- Pricing ---------------------------------------------------------------

  /**
   * The standing campaign price overrides that apply to THIS caller.
   *
   * Everything else the studio needs to quote a render is world-readable config
   * it already subscribes to (the Sparks peg, the cost table, the recent-cost
   * window, the plan's own multiplier). Campaign overrides are the exception:
   * they depend on audience eligibility, which is evaluated against account
   * facts the client can't see. Without this the studio quoted the undiscounted
   * price all the way through a "renders are free this week" promotion, while
   * the wallet charged the discounted one — the exact quote/charge split
   * `campaigns/pricing.ts` exists to prevent, just pointing the other way.
   *
   * Soft-fails to "no overrides": a price preview that can't load must show the
   * normal price, never block generation.
   */
  app.get("/ai/price-overrides", async (req: AuthedRequest, res: Response) => {
    try {
      res.json({ actions: await standingPriceOverrides(req.uid!, ALL_IMAGE_ACTION_IDS) });
    } catch (err) {
      console.warn("[ai] price overrides failed", err);
      res.json({ actions: {} });
    }
  });

  // --- Project mirror --------------------------------------------------------

  /**
   * Register a project with the backend and report where the user is in it.
   *
   * Books are created and progressed entirely client-side, so without this a
   * project only becomes visible to analysis once it makes its first AI call —
   * which hides exactly the projects that matter most: the abandoned ones. The
   * client calls this on create and on stage changes. Everything it sends is
   * stored as untrusted `reported` data; the money numbers still come only from
   * what the backend metered itself.
   */
  app.post("/ai/project-touch", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { projectId, stage, title, previewed, reached, arrival } = req.body as {
        projectId?: string;
        stage?: string;
        title?: string;
        previewed?: unknown;
        reached?: unknown;
        arrival?: unknown;
      };
      if (!projectId) {
        res.status(400).json({ error: { message: "projectId is required." } });
        return;
      }
      await touchProject({
        uid: req.uid!,
        projectId,
        stage,
        title,
        ...(previewed === true ? { previewed: true } : {}),
        // Same rule: only milestones a browser is allowed to name.
        ...(isClientMilestone(reached) ? { reached } : {}),
      });
      // A guest's first book, counted for the links they came through (only
      // counts are kept; see countGuestBook).
      const guestArrival = normalizeGuestBookArrival(arrival);
      if (guestArrival) await countGuestBook(req.uid!, projectId, guestArrival);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err);
    }
  });

  /**
   * The browser deleted a book. The book lives in the user's own space, so the
   * backend's mirror of it would otherwise outlive it and the admin Library would
   * list a book with nothing behind it. This only marks the mirror (display
   * only); the admin book view re-checks the real document, so a beacon that is
   * wrong or never arrives cannot hide a live book for long. The uid comes from
   * the session, so a user can only ever mark their own books.
   */
  app.post("/ai/project-forget", json, async (req: AuthedRequest, res: Response) => {
    try {
      const { projectId } = req.body as { projectId?: unknown };
      if (typeof projectId !== "string" || !projectId || projectId.length > 200) {
        res.status(400).json({ error: { message: "projectId is required." } });
        return;
      }
      await setProjectDeleted(req.uid!, projectId, true);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err);
    }
  });
}

/** Resolve a spread (or a cover pseudo-spread) from the project snapshot. */
function findSpread(project: Project, spreadId: string): ScreenplaySpread | undefined {
  const doc = project.screenplay ? currentScreenplay(project) : undefined;
  if (!doc) return undefined;
  const direct = doc.spreads.find((s) => s.id === spreadId);
  if (direct) return direct;
  // Covers/spine are rendered through the same pipeline as a synthetic spread.
  if (spreadId === COVER_FRONT_ID && doc.frontCover) {
    return coverSpread(spreadId, doc.frontCover, project);
  }
  if (spreadId === COVER_BACK_ID && doc.backCover) {
    return coverSpread(spreadId, doc.backCover, project);
  }
  return undefined;
}

function currentScreenplay(project: Project): ScreenplayDoc | undefined {
  const tree = project.screenplay;
  if (!tree) return undefined;
  const node = tree.nodes[tree.cursorId];
  return node?.content;
}
