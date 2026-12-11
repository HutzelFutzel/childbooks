import crypto from "node:crypto";
import express, { type Express, type Response } from "express";
import { getFirestore, type DocumentReference } from "firebase-admin/firestore";
import { getFunctions } from "firebase-admin/functions";
import { logger } from "firebase-functions/v2";
import { onTaskDispatched } from "./runtimeTriggers";
import type { AuthedRequest } from "./auth";
import { isAnonymousToken } from "./auth";
import { getModelConfig, loadPromptContext } from "./appConfig";
import { meterAndSettle } from "./actionRun";
import { apiKeyFor, resolveTextAction } from "./modelResolve";
import { ensureAffordAction, InsufficientSparks } from "./sparks";
import { ensureAdmin } from "./storage";
import { newSpendLedger, runWithSpendLedger, withStep, withTextParams, withUsage } from "./usage";
import { pronouncerFor } from "./pronounce";
import { log } from "./logs";
import { reportProviderOutage } from "./providerOutage";
import { readWritingRules } from "./writingRules";
import { withAccountRules } from "../../books-frontend/src/core/story/accountRules";
import {
  reviseStory,
  rewriteStory,
  rewriteWantsVerse,
  StoryRevisionFormatError,
  type RewriteVerseStep,
} from "../../books-frontend/src/core/pipeline/storyRevision";
import { textActionEnabled } from "../../books-frontend/src/core/config/modelConfig";
import type { TextCallParams } from "../../books-frontend/src/core/config/modelConfig";
import {
  rewritesWholeStory,
  STORY_INSTRUCTION_CHARS,
  storyTextHash,
  type StoryRevisionDecision,
  type StoryRevisionJob,
  type StoryRevisionProposal,
  type StoryRevisionSelection,
} from "../../books-frontend/src/core/story/revision";
import type { Project } from "../../books-frontend/src/core/types";

const QUEUE = "runStoryRevisionJob";
const CLAIM_MS = 210_000;
const ACTIVE = new Set<StoryRevisionJob["status"]>(["pending", "running", "ready"]);
const TERMINAL = new Set<StoryRevisionJob["status"]>(["ready", "error", "applied", "discarded"]);

function revisions(uid: string) {
  return getFirestore().collection(`users/${uid}/storyRevisions`);
}

function revisionRef(uid: string, id: string): DocumentReference {
  return revisions(uid).doc(id);
}

function clientError(res: Response, message: string, status = 400, extra?: object): void {
  res.status(status).json({ error: { message, ...extra } });
}

function parseSelection(story: string, value: unknown): StoryRevisionSelection | undefined {
  if (value == null) return undefined;
  const raw = value as Partial<StoryRevisionSelection>;
  if (!Number.isInteger(raw.start) || !Number.isInteger(raw.end)) {
    throw new Error("The selected passage is invalid.");
  }
  const start = Number(raw.start);
  const end = Number(raw.end);
  if (start < 0 || end <= start || end > story.length || story.slice(start, end) !== raw.text) {
    throw new Error("The selected passage no longer matches the manuscript.");
  }
  return { start, end, text: story.slice(start, end) };
}

async function dispatch(uid: string, jobId: string): Promise<void> {
  if (process.env.FUNCTIONS_EMULATOR === "true") {
    void runRevision(uid, jobId).catch((err) =>
      logger.error("[story-revision] inline job failed", { jobId, err: String(err) }),
    );
    return;
  }
  await getFunctions().taskQueue(QUEUE).enqueue({ uid, jobId });
}

export function registerStoryRevisionRoutes(app: Express): void {
  const json = express.json({ limit: "2mb" });

  app.post("/ai/story-revisions", json, async (req: AuthedRequest, res: Response) => {
    try {
      ensureAdmin();
      const uid = req.uid!;
      const body = (req.body ?? {}) as {
        project?: Project;
        instruction?: string;
        selection?: StoryRevisionSelection;
      };
      const project = body.project;
      const instruction = body.instruction?.trim() ?? "";
      const story = project?.config?.storyText ?? "";
      if (!project?.id || !project.config || story.trim().length < 20) {
        clientError(res, "Write a story before asking for a revision.");
        return;
      }
      if (!instruction || instruction.length > STORY_INSTRUCTION_CHARS) {
        clientError(res, `Describe the change in 1–${STORY_INSTRUCTION_CHARS.toLocaleString("en-US")} characters.`);
        return;
      }
      const selection = parseSelection(story, body.selection);

      const existing = await revisions(uid).where("projectId", "==", project.id).get();
      const active = existing.docs
        .map((doc) => ({ id: doc.id, ...(doc.data() as StoryRevisionJob) }))
        .filter((job) => ACTIVE.has(job.status))
        .sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (active) {
        clientError(res, "Finish the current revision before starting another.", 409, {
          revisionId: active.id,
        });
        return;
      }

      const quotedSparks = await ensureAffordAction(uid, "storyEdit", "quick", {
        noNegativeBuffer: isAnonymousToken(req.authToken),
      });
      const id = crypto.randomUUID();
      const now = Date.now();
      const job: StoryRevisionJob = {
        projectId: project.id,
        config: project.config,
        baseStory: story,
        baseHash: storyTextHash(story),
        instruction,
        ...(selection ? { selection } : {}),
        status: "pending",
        quotedSparks,
        createdAt: now,
        updatedAt: now,
      };
      await revisionRef(uid, id).set(job);
      try {
        await dispatch(uid, id);
      } catch (err) {
        await revisionRef(uid, id).update({
          status: "error",
          error: "The revision could not be queued. Please try again.",
          updatedAt: Date.now(),
        });
        throw err;
      }
      res.json({ revisionId: id });
    } catch (err) {
      logger.error("[story-revision] start failed", err);
      const message = (err as Error)?.message ?? "The revision could not be started.";
      if (err instanceof InsufficientSparks) {
        res.status(402).json({
          error: {
            message,
            code: "insufficient_sparks",
            balance: err.balance,
            needed: err.needed,
          },
        });
        return;
      }
      clientError(res, message, 500);
    }
  });

  app.patch("/ai/story-revisions/:id", json, async (req: AuthedRequest, res: Response) => {
    try {
      ensureAdmin();
      const ref = revisionRef(req.uid!, req.params.id);
      const snap = await ref.get();
      const job = snap.data() as StoryRevisionJob | undefined;
      if (!job) {
        clientError(res, "Unknown story revision.", 404);
        return;
      }
      const body = (req.body ?? {}) as {
        /** `null` takes a decision back (the reader pressed Undo before the review closed). */
        decisions?: Record<string, StoryRevisionDecision | null>;
        decisionContexts?: Record<string, string>;
        status?: "applied" | "discarded";
        resultHash?: string;
      };
      const patch: Partial<StoryRevisionJob> = { updatedAt: Date.now() };

      if (body.decisions) {
        if (job.status !== "ready" || !job.proposal) {
          clientError(res, "This revision is not ready to review.", 409);
          return;
        }
        const ids = new Set(job.proposal.changes.map((change) => change.id));
        const decisions: Record<string, StoryRevisionDecision> = { ...(job.decisions ?? {}) };
        const contexts: Record<string, string> = { ...(job.decisionContexts ?? {}) };
        for (const [id, decision] of Object.entries(body.decisions)) {
          if (!ids.has(id) || (decision !== null && decision !== "accepted" && decision !== "rejected")) {
            clientError(res, "A review decision is invalid.");
            return;
          }
          if (decision === null) {
            delete decisions[id];
            delete contexts[id];
          } else {
            decisions[id] = decision;
          }
        }
        patch.decisions = decisions;
        patch.decisionContexts = contexts;
        if (body.decisionContexts) {
          for (const [id, context] of Object.entries(body.decisionContexts)) {
            if (!ids.has(id) || typeof context !== "string" || context.length > 64) {
              clientError(res, "A review decision context is invalid.");
              return;
            }
            contexts[id] = context;
          }
        }
      }

      if (body.status) {
        if (!ACTIVE.has(job.status) && job.status !== "error") {
          clientError(res, "This revision is already finished.", 409);
          return;
        }
        if (body.status === "applied" && (job.status !== "ready" || !body.resultHash)) {
          clientError(res, "A revision can only be applied after review.", 409);
          return;
        }
        patch.status = body.status;
        if (body.status === "applied") patch.resultHash = body.resultHash;
      }

      if (!body.decisions && !body.status) {
        clientError(res, "Nothing to update.");
        return;
      }
      await ref.update(patch);
      res.json({ ok: true });
    } catch (err) {
      logger.error("[story-revision] update failed", err);
      clientError(res, "The revision state could not be saved.", 500);
    }
  });
}

/** Whole-story voice changes think less. A saved "high" on a small edit drops to medium. */
function editParams(params: TextCallParams | undefined, restyle: boolean): TextCallParams {
  const reasoning = restyle ? "low" : params?.reasoning === "high" ? "medium" : params?.reasoning;
  return { ...(params ?? {}), ...(reasoning ? { reasoning } : {}) };
}

/** Write the review unless the reader already discarded this run. */
async function publishReady(ref: DocumentReference, proposal: StoryRevisionProposal): Promise<boolean> {
  return getFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.data()?.status === "discarded") return false;
    tx.update(ref, {
      status: "ready",
      proposal,
      decisions: {},
      claimedUntil: 0,
      updatedAt: Date.now(),
    });
    return true;
  });
}

class RevisionBusy extends Error {}

/** The verse editor for a rewrite, booked as its own step; undefined when it is switched off or cannot run. */
async function verseStep(locale: string | null | undefined): Promise<RewriteVerseStep | undefined> {
  try {
    const cfg = await getModelConfig();
    if (!textActionEnabled(cfg, "storyVerse")) return undefined;
    const [selection, pronounce] = await Promise.all([resolveTextAction("storyVerse"), pronouncerFor(locale)]);
    return {
      provider: selection.provider,
      model: selection.id,
      creds: { apiKey: apiKeyFor(selection.provider) },
      pronounce,
      run: (fn) => withStep("storyVerse", () => withTextParams(selection.params, fn)),
    };
  } catch {
    return undefined;
  }
}

async function claim(ref: DocumentReference): Promise<StoryRevisionJob | null> {
  return getFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const job = snap.data() as StoryRevisionJob | undefined;
    if (!job || TERMINAL.has(job.status)) return null;
    const now = Date.now();
    if (job.status === "running" && (job.claimedUntil ?? 0) > now) {
      throw new RevisionBusy("Story revision is already running.");
    }
    tx.update(ref, { status: "running", claimedUntil: now + CLAIM_MS, updatedAt: now });
    return { ...job, status: "running", claimedUntil: now + CLAIM_MS };
  });
}

async function runRevision(uid: string, jobId: string): Promise<void> {
  ensureAdmin();
  const ref = revisionRef(uid, jobId);
  let job: StoryRevisionJob | null;
  try {
    job = await claim(ref);
  } catch (err) {
    if (err instanceof RevisionBusy) throw err;
    throw err;
  }
  if (!job) return;

  const startedAt = Date.now();
  // Calls behind a revision that then fails (a malformed reply, a timeout) were
  // still paid for: `withUsage` hands them to this ledger instead of dropping them.
  const spend = newSpendLedger();
  try {
    const [model, prompts, accountRules] = await Promise.all([
      resolveTextAction("storyEdit"),
      loadPromptContext(),
      readWritingRules(uid),
    ]);
    const restyle = !job.selection && rewritesWholeStory(job.instruction);
    const params = editParams(model.params, restyle);
    // A rewrite that asks for rhyme, or keeps a rhyming story rhyming, gets the verse editor.
    const verse = restyle && rewriteWantsVerse(job.baseStory, job.instruction, job.config) ? await verseStep(job.config.contentLocale) : undefined;
    const editInput = {
      config: {
        ...job.config,
        // The parent's rules for every book hold in an edit too, under the book's own.
        storyBrief: withAccountRules(job.config.storyBrief, accountRules),
        textModel: { ...model, params },
      },
      story: job.baseStory,
      instruction: job.instruction,
      selection: job.selection,
      provider: model.provider,
      model: model.id,
      creds: { apiKey: apiKeyFor(model.provider) },
      prompts,
      ...(verse ? { verse } : {}),
    };
    const { value: proposal, events, stats } = await runWithSpendLedger(spend, () =>
      withUsage(() => (restyle ? rewriteStory(editInput) : reviseStory(editInput)), params),
    );
    const published = await publishReady(ref, proposal);
    if (!published) return;
    // The reader already has the review. Settling Sparks must not hold it back,
    // and a billing failure must not turn a finished revision into an error.
    try {
      await meterAndSettle({
        uid,
        action: "storyEdit",
        events,
        stats,
        projectId: job.projectId,
        kind: "edit",
        jobId,
        targetId: "story",
        source: "worker",
        quotedSparks: job.quotedSparks,
        // The review is already visible. Key the charge to the job so a retry
        // of this settle does not bill the reader twice.
        settleKey: `storyRevision:${jobId}`,
        startedAt,
        ...(typeof job.createdAt === "number" ? { waitStartedAt: job.createdAt } : {}),
        models: { text: model },
      });
    } catch (err) {
      logger.error("[story-revision] settle failed", { uid, jobId, err: String(err) });
    }
  } catch (err) {
    const message = (err as Error)?.message ?? "The story could not be revised.";
    logger.error("[story-revision] generation failed", {
      uid,
      jobId,
      err: message,
      ...(err instanceof StoryRevisionFormatError && err.details
        ? { details: err.details }
        : {}),
    });
    void log.error({
      source: "worker",
      domain: "ai",
      event: "ai.story_revision.failed",
      message: `Story revision failed: ${message}`,
      uid,
      projectId: job.projectId,
      jobId,
      error: err,
      context: {
        instructionLength: job.instruction.length,
        hasSelection: Boolean(job.selection),
        ...(err instanceof StoryRevisionFormatError && err.details ? { details: err.details } : {}),
      },
    });
    await reportProviderOutage(err, { source: "worker", uid, projectId: job.projectId, jobId, action: "storyEdit" });
    if (spend.events.length > 0) {
      await meterAndSettle({
        uid,
        action: "storyEdit",
        events: spend.events,
        stats: spend.stats,
        projectId: job.projectId,
        kind: "edit",
        jobId,
        targetId: "story",
        source: "worker",
        startedAt,
        outcome: "failed",
        errorCode: "story_revision_failed",
        errorMessage: message,
        models: {},
      }).catch((meterErr) => logger.error("[story-revision] failed-spend metering skipped", { uid, jobId, err: String(meterErr) }));
    }
    const latest = await ref.get();
    if (latest.data()?.status === "discarded") return;
    await ref.update({
      status: "error",
      error: message,
      claimedUntil: 0,
      updatedAt: Date.now(),
    });
  }
}

export const runStoryRevisionJob = onTaskDispatched<{ uid: string; jobId: string }>(
  {
    memory: "512MiB",
    timeoutSeconds: 240,
    concurrency: 10,
    retryConfig: { maxAttempts: 8, minBackoffSeconds: 5, maxBackoffSeconds: 60 },
    rateLimits: { maxConcurrentDispatches: 20, maxDispatchesPerSecond: 10 },
  },
  async (req) => {
    await runRevision(req.data.uid, req.data.jobId);
  },
);
