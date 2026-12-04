/**
 * Rendering a book, server-side.
 *
 * The pages of a book used to be rasterized on the buyer's own machine, by
 * serializing the DOM into an SVG image and drawing it to a canvas. That made
 * the product's central artifact depend on which browser the buyer happened to
 * use: WebKit refuses to load subresources inside an SVG image, so every book
 * rendered in Safari came out with the illustrations silently missing — pages
 * of text over white, no error raised anywhere, all the way through to a paid
 * download and a printed copy.
 *
 * So the browser moved here. A private page in the web app mounts the SAME
 * `PrintBook` components the editor draws with, headless Chrome loads it and
 * photographs each page element, and those pixels go into the existing render
 * cache — where `saveRasters` and `assembleDocument` turn them into the very
 * same PDFs as before. What changed is only WHOSE browser paints, and that it
 * is now one browser we control instead of every browser there is.
 *
 * The shape of a job:
 *   1. the client asks for the documents it needs (ebook, or interior+cover)
 *      against a fingerprint it already computed;
 *   2. a job doc is written with a single-use token, and a Cloud Task picks it
 *      up (the emulator has no task queue, so it runs inline there);
 *   3. the worker drives Chrome, writing progress onto the job as it goes —
 *      the client polls that, the way it used to watch its own render;
 *   4. every page is checked for ink before it's kept, so a render that loses
 *      its artwork fails loudly instead of shipping a blank book.
 *
 * The render page is reachable without a session, so its token is the whole
 * guard: 32 random bytes, one job, minutes long, and it authorizes nothing
 * beyond reading that job's project and the blobs the project references.
 */
import crypto from "node:crypto";
import express, { type Express, type Response } from "express";
import { getFirestore } from "firebase-admin/firestore";
import { getFunctions } from "firebase-admin/functions";
import { logger } from "firebase-functions/v2";
import { onTaskDispatched } from "./runtimeTriggers";
import sharp from "sharp";
import type { Browser, Page } from "puppeteer-core";
import { getBrandingConfig, getImageMasksConfig } from "./appConfig";
import type { AuthedRequest } from "./auth";
import { isEmulator, launchBrowser } from "./browser";
import { blobBucket, downloadBlob, ensureAdmin } from "./storage";
import type { ArtworkDemand } from "../../books-frontend/src/core/print/printPrep";
import { appBaseUrl } from "./stripeClient";
import {
  BACK_COVER_LOGO_FIXED_CM,
  cmToIn,
  SAFETY_MARGIN_IN as COVER_SAFETY_MARGIN_IN,
} from "../../books-frontend/src/core/book/format";
import { COVER_BACK_ID, type Project } from "../../books-frontend/src/core/types";
import {
  assembleDocument,
  recordArtworkDemand,
  saveRasters,
  validFingerprint,
  type DocumentRequest,
  type RasterRole,
} from "./renders";
import { markFirstBookCompleted } from "./referrals";
import { readOrderSnapshot } from "./orderSnapshots";
import { log, type LogHelperArgs } from "./logs";
import { MAX_ORDER_VERSIONS } from "../../books-frontend/src/core/orders/orderLines";
import { renderPasses } from "./checkoutFiles";

/** How long a job's page token stays usable. Renders take a minute, not an hour. */
const TOKEN_TTL_MS = 30 * 60_000;

/** Ceiling on one render pass, after which something is wrong, not slow. */
const RENDER_TIMEOUT_MS = 8 * 60_000;

/** How long to wait for the render page to say it's laid out and loaded. */
const PAGE_READY_TIMEOUT_MS = 4 * 60_000;

/** A page bigger than this in either direction isn't a book page. */
const MAX_VIEWPORT_PX = 4000;

interface RenderJobDoc {
  projectId: string;
  fingerprint: string;
  /** What to build once the pages are captured. */
  documents: DocumentRequest[];
  token: string;
  status: "pending" | "running" | "done" | "error";
  /** Human-readable progress, shown to the person waiting. */
  step: string;
  done: number;
  total: number;
  error?: string;
  createdAt: number;
  updatedAt: number;
  /**
   * Print preparation's renders. `probeOnly` loads the page to measure how the
   * pictures are drawn and captures nothing; `blobOverrides` serves upscaled
   * pictures in place of the originals (blob id → Storage path); `storeAs` files
   * the rasters and documents under a separate fingerprint, so the standard
   * render the order was quoted from is never overwritten. `fingerprint` stays
   * the book's own, which the page checks the project against.
   */
  purpose?: "customer" | "printPrep";
  probeOnly?: boolean;
  blobOverrides?: Record<string, string>;
  storeAs?: string;
  /** The payment whose print preparation is waiting on this job. */
  printPrepId?: string;
  /** Read the book from this order snapshot (see `orderSnapshots`) instead of the live project. */
  snapshotId?: string;
  /** Which stage of the customer's progress this render is, mirrored onto their payment as it goes. */
  progressStage?: CustomerPrepStage;
}

/** The stages a customer sees while their order's files are made. */
export type CustomerPrepStage = "pages" | "pictures" | "print";

/** What print preparation reads back from one of its render jobs. */
export interface PrintRenderJobStatus {
  status: RenderJobDoc["status"];
  step: string;
  error: string | null;
  updatedAt: number;
}

/**
 * Start a render for print preparation. Same worker, same page, same checks as
 * a customer render — only what it reads and where it files the result differ.
 */
export async function startPrintRenderJob(
  uid: string,
  args: {
    projectId: string;
    fingerprint: string;
    documents: DocumentRequest[];
    printPrepId: string;
    probeOnly?: boolean;
    blobOverrides?: Record<string, string>;
    storeAs?: string;
    snapshotId?: string | null;
    progressStage?: CustomerPrepStage;
  },
): Promise<string> {
  ensureAdmin();
  const jobId = crypto.randomUUID();
  const now = Date.now();
  const job: RenderJobDoc = {
    projectId: args.projectId,
    fingerprint: args.fingerprint,
    documents: args.documents,
    token: crypto.randomBytes(32).toString("hex"),
    status: "pending",
    step: args.probeOnly ? "Measuring the pictures…" : "Getting ready…",
    done: 0,
    total: 0,
    createdAt: now,
    updatedAt: now,
    purpose: "printPrep",
    printPrepId: args.printPrepId,
    ...(args.probeOnly ? { probeOnly: true } : {}),
    ...(args.blobOverrides ? { blobOverrides: args.blobOverrides } : {}),
    ...(args.storeAs ? { storeAs: args.storeAs } : {}),
    ...(args.snapshotId ? { snapshotId: args.snapshotId } : {}),
    ...(args.progressStage ? { progressStage: args.progressStage } : {}),
  };
  await jobRef(uid, jobId).set(job);
  await dispatchRender(uid, jobId);
  return jobId;
}

export async function readPrintRenderJob(uid: string, jobId: string): Promise<PrintRenderJobStatus | null> {
  ensureAdmin();
  const job = (await jobRef(uid, jobId).get()).data() as RenderJobDoc | undefined;
  if (!job) return null;
  return { status: job.status, step: job.step, error: job.error ?? null, updatedAt: job.updatedAt };
}

/**
 * One page the render page wants photographed.
 *
 * Which pages exist, what they're called and where they belong in a document
 * is decided in the browser, by the same plan code the editor uses. The worker
 * stays deliberately ignorant of book structure: it photographs what it's
 * handed, in the order it's handed it.
 */
interface CaptureSpec {
  id: string;
  role: RasterRole;
  index: number;
  label: string;
  widthIn: number;
  heightIn: number;
  /** Whether a blank result means a failed render rather than a blank page. */
  mustHaveInk: boolean;
  /** Distance from the bottom edge to where the back-cover logo's box begins. */
  logoInsetIn?: number;
  /** Empty outer bleed strips to replace from adjacent composed pixels. */
  bleedFill?: { top: number; right: number; bottom: number; left: number };
}

interface RenderPageState {
  ready?: boolean;
  error?: string;
  captures?: CaptureSpec[];
  /** Largest page in CSS pixels, so the viewport can hold one whole page. */
  viewport?: { width: number; height: number };
  /** How large each picture is drawn relative to its own pixels. */
  artwork?: ArtworkDemand[];
}

function jobRef(uid: string, jobId: string) {
  return getFirestore().doc(`users/${uid}/renderJobs/${jobId}`);
}

function projectRef(uid: string, projectId: string) {
  // Projects are one JSON KV doc each: `users/{uid}/store/project%3A{id}`.
  return getFirestore().doc(`users/${uid}/store/${encodeURIComponent(`project:${projectId}`)}`);
}

function clientError(res: Response, message: string, status = 400): void {
  res.status(status).json({ error: { message } });
}

/** Unique immutable image-shape revisions referenced by this design. */
function imageMaskIds(project: Project): string[] {
  const ids = new Set<string>();
  for (const page of Object.values(project.design?.pages ?? {})) {
    for (const image of page.images ?? []) {
      if (image.imageMaskId) ids.add(image.imageMaskId);
    }
  }
  return [...ids];
}

/** Constant-time token check — a render token is a credential like any other. */
function tokenMatches(expected: string, given: unknown): boolean {
  if (typeof given !== "string" || given.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(given));
}

/** Load a job for the render page, refusing anything but a live, valid token. */
async function jobForToken(
  uid: string,
  jobId: string,
  token: unknown,
): Promise<RenderJobDoc | null> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(jobId)) return null;
  const snap = await jobRef(uid, jobId).get();
  const job = snap.data() as RenderJobDoc | undefined;
  if (!job) return null;
  if (!tokenMatches(job.token, token)) return null;
  if (Date.now() - job.createdAt > TOKEN_TTL_MS) return null;
  return job;
}

// ---- Routes -----------------------------------------------------------------

export function registerRenderJobRoutes(app: Express): void {
  const json = express.json({ limit: "1mb" });

  /**
   * Ask the server to render this book.
   *
   * Returns as soon as the job exists — rendering a book takes a minute or two
   * and nothing good comes of holding an HTTP request open that long. The
   * caller watches the job instead.
   */
  app.post(
    "/account/renders/:fingerprint/render",
    json,
    async (req: AuthedRequest, res: Response) => {
      try {
        ensureAdmin();
        const uid = req.uid!;
        const { fingerprint } = req.params;
        if (!validFingerprint(fingerprint)) {
          clientError(res, "Unknown render.", 404);
          return;
        }
        const body = (req.body ?? {}) as { projectId?: string; documents?: DocumentRequest[] };
        const projectId = (body.projectId ?? "").trim();
        const documents = parseDocuments(body.documents);
        if (!projectId || documents.length === 0) {
          clientError(res, "Nothing to render.");
          return;
        }
        if (!(await projectRef(uid, projectId).get()).exists) {
          clientError(res, "We couldn't find that book.", 404);
          return;
        }

        const jobId = crypto.randomUUID();
        const now = Date.now();
        const job: RenderJobDoc = {
          projectId,
          fingerprint,
          documents,
          token: crypto.randomBytes(32).toString("hex"),
          status: "pending",
          step: "Getting ready…",
          done: 0,
          total: 0,
          createdAt: now,
          updatedAt: now,
        };
        await jobRef(uid, jobId).set(job);
        await dispatchRender(uid, jobId);
        res.json({ jobId });
      } catch (err) {
        logger.error("[render] could not start", err);
        clientError(res, "We couldn't start rendering your book.", 500);
      }
    },
  );

  /** Progress for a render the caller started. */
  app.get("/account/render-jobs/:jobId", async (req: AuthedRequest, res: Response) => {
    try {
      ensureAdmin();
      const snap = await jobRef(req.uid!, req.params.jobId).get();
      const job = snap.data() as RenderJobDoc | undefined;
      if (!job) {
        clientError(res, "Unknown render.", 404);
        return;
      }
      res.json({
        status: job.status,
        step: job.step,
        done: job.done,
        total: job.total,
        error: job.error ?? null,
      });
    } catch (err) {
      logger.error("[render] status failed", err);
      clientError(res, "We couldn't check on your book.", 500);
    }
  });

  /**
   * The render page's own data. Token-authenticated: headless Chrome has no
   * session, and giving it one would mean minting real credentials for a
   * screenshot.
   */
  app.get("/internal/render/:uid/:jobId", async (req, res: Response) => {
    try {
      ensureAdmin();
      const { uid, jobId } = req.params;
      const job = await jobForToken(uid, jobId, req.query.token);
      if (!job) {
        clientError(res, "Unknown render.", 404);
        return;
      }
      const raw = job.snapshotId
        ? await readOrderSnapshot(uid, job.projectId, job.snapshotId)
        : ((await projectRef(uid, job.projectId).get()).data() as { json?: string } | undefined)?.json;
      if (!raw) {
        clientError(res, "We couldn't find that book.", 404);
        return;
      }
      // Resolved server-side, from the admin config the render page has no
      // other way to reach — this is what makes the backcover logo something
      // the book being rendered can't opt out of.
      const project = JSON.parse(raw) as Project;
      const [branding, imageMasks] = await Promise.all([
        getBrandingConfig(),
        getImageMasksConfig(),
      ]);
      const logo = branding.backCoverLogo;
      const byId = new Map(imageMasks.assets.map((asset) => [asset.id, asset.imageUrl]));
      const maskUrls: Record<string, string> = {};
      for (const id of imageMaskIds(project)) {
        const url = byId.get(id);
        if (!url) {
          clientError(res, "One of this book's image shapes is no longer available.", 409);
          return;
        }
        maskUrls[id] = url;
      }
      // A job with several covers is drawn in passes (see `renderPasses`); the
      // page asks for the one it is drawing.
      const passes = renderPasses(job.documents);
      const pass = Number(req.query.pass);
      res.json({
        fingerprint: job.fingerprint,
        documents: Number.isInteger(pass) && pass >= 0 && pass < passes.length ? passes[pass] : passes[0],
        project,
        imageMaskUrls: maskUrls,
        backCoverLogoUrl: logo?.imageUrl ?? null,
        backCoverLogoAspect: typeof logo?.aspect === "number" ? logo.aspect : null,
        backCoverLogoSizeCm: branding.backCoverLogoSizeCm,
        brandPrimaryColor: branding.colors.primary,
      });
    } catch (err) {
      logger.error("[render] payload failed", err);
      clientError(res, "We couldn't load the book.", 500);
    }
  });

  /**
   * An illustration, for the render page only.
   *
   * The page can't read Storage directly (no session, and user blobs are
   * private), so the bytes come back through the same token that got it the
   * project — and only for blob ids, which are opaque and per-user anyway.
   */
  app.get("/internal/render/:uid/:jobId/blob/:blobId", async (req, res: Response) => {
    try {
      ensureAdmin();
      const { uid, jobId, blobId } = req.params;
      const job = await jobForToken(uid, jobId, req.query.token);
      if (!job) {
        clientError(res, "Unknown render.", 404);
        return;
      }
      const override = job.blobOverrides?.[blobId];
      if (override) {
        // An upscaled stand-in, written by print preparation under this user's
        // own prefix. Served with its real type: it may be a JPEG.
        if (!override.startsWith(`users/${uid}/upscaled/`)) {
          clientError(res, "We couldn't load an illustration.", 404);
          return;
        }
        const file = blobBucket().file(override);
        const [[bytes], [meta]] = await Promise.all([file.download(), file.getMetadata()]);
        res.setHeader("Content-Type", String(meta.contentType || "image/png"));
        res.setHeader("Cache-Control", "private, max-age=600");
        res.send(bytes);
        return;
      }
      const bytes = await downloadBlob(uid, blobId);
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "private, max-age=600");
      res.send(bytes);
    } catch (err) {
      logger.warn("[render] blob fetch failed", err);
      clientError(res, "We couldn't load an illustration.", 404);
    }
  });
}

/** Keep only document requests we recognise, with the numbers they need. */
/**
 * The most documents one render takes: the ebook, the shared interior and a
 * cover for every version an order may hold. An order of four versions sends
 * five documents; a lower cap cut its last cover off, and checkout then asked
 * the customer to prepare the book again on every attempt.
 */
const MAX_DOCUMENTS = 2 + MAX_ORDER_VERSIONS;

export function parseDocuments(input: unknown): DocumentRequest[] {
  if (!Array.isArray(input)) return [];
  const out: DocumentRequest[] = [];
  for (const raw of input.slice(0, MAX_DOCUMENTS)) {
    const d = raw as Record<string, unknown>;
    if (d?.kind === "ebook") out.push({ kind: "ebook" });
    else if (d?.kind === "interior") {
      out.push({ kind: "interior", padToPages: Math.max(1, Math.floor(Number(d.padToPages) || 0)) });
    } else if (d?.kind === "cover") {
      const c = (d.cover ?? {}) as Record<string, unknown>;
      const flapWidthIn = Number(c.flapWidthIn);
      const cover = {
        widthIn: Number(c.widthIn),
        heightIn: Number(c.heightIn),
        panelWidthIn: Number(c.panelWidthIn),
        ...(Number.isFinite(flapWidthIn) && flapWidthIn > 0 ? { flapWidthIn } : {}),
      };
      if (!Number.isFinite(cover.widthIn) || !Number.isFinite(cover.heightIn)) continue;
      out.push({
        kind: "cover",
        sku: typeof d.sku === "string" ? d.sku : undefined,
        padToPages: Number.isFinite(Number(d.padToPages)) ? Number(d.padToPages) : undefined,
        cover,
      });
    }
  }
  return out;
}

// ---- Worker -----------------------------------------------------------------

/**
 * Hand the job to a worker.
 *
 * Cloud Tasks in the cloud; inline in the emulator, which has no task queue.
 * Inline means the dev server does the rendering in the background of the
 * request that asked for it — same code, same progress writes, no queue.
 */
async function dispatchRender(uid: string, jobId: string): Promise<void> {
  if (isEmulator()) {
    void renderJob(uid, jobId).catch((err) => logger.error("[render] inline job failed", err));
    return;
  }
  await getFunctions().taskQueue("runRenderJob").enqueue({ uid, jobId });
}

export const runRenderJob = onTaskDispatched<{ uid: string; jobId: string }>(
  {
    // Chrome plus a page-sized bitmap or two. Rendering is the heaviest thing
    // the backend does and the least tolerant of being squeezed — and a print
    // preparation render decodes upscaled pictures of up to ~24 MP each.
    memory: "4GiB",
    cpu: 2,
    timeoutSeconds: 540,
    // ONE book per container. The default lets a 2nd-gen instance serve dozens
    // of requests at once, which here would mean dozens of Chromes sharing
    // 2GiB — and an out-of-memory kill mid-render looks to the buyer exactly
    // like the silent blank-page failure this whole move was meant to end.
    concurrency: 1,
    retryConfig: { maxAttempts: 2, minBackoffSeconds: 10 },
    rateLimits: { maxConcurrentDispatches: 6 },
  },
  async (req) => {
    await renderJob(req.data.uid, req.data.jobId);
  },
);

/** Render one job end to end: pages out of Chrome, documents into the cache. */
async function renderJob(uid: string, jobId: string): Promise<void> {
  const ref = jobRef(uid, jobId);
  const job = (await ref.get()).data() as RenderJobDoc | undefined;
  if (!job || job.status === "done") return;

  const started = Date.now();
  let pagesTotal = 0;
  const progress = async (step: string, done?: number, total?: number) => {
    await ref.set(
      {
        step,
        ...(done !== undefined ? { done } : {}),
        ...(total !== undefined ? { total } : {}),
        updatedAt: Date.now(),
      },
      { merge: true },
    );
    if (total !== undefined) pagesTotal = total;
    if (job.printPrepId && job.progressStage && done !== undefined && pagesTotal > 0) {
      await mirrorRenderProgress(uid, job.printPrepId, job.progressStage, done, pagesTotal);
    }
  };

  // Fetched once per job: the admin-configured fixed edge for the backcover
  // logo, used below when cropping it out of the blank-page check. Must agree
  // with what the render page itself was told (see `/internal/render`), so
  // both sides size the reserved corner the same way.
  const backCoverLogoSizeCm = (await getBrandingConfig()).backCoverLogoSizeCm;

  let browser: Browser | undefined;
  try {
    await ref.set({ status: "running", step: "Starting the renderer…", updatedAt: Date.now() }, { merge: true });
    browser = await launchBrowser();
    const page = await browser.newPage();
    page.on("pageerror", (err) => logger.warn("[render] page error", { jobId, err: String(err) }));

    const url = `${appBaseUrl()}/internal/render?uid=${encodeURIComponent(uid)}&job=${encodeURIComponent(jobId)}&token=${encodeURIComponent(job.token)}`;
    const passes = renderPasses(job.documents);
    const passUrl = (pass: number) => (passes.length > 1 ? `${url}&pass=${pass}` : url);
    await page.goto(passUrl(0), { waitUntil: "domcontentloaded", timeout: 120_000 });

    await progress("Loading your artwork…");
    const state = await waitForRenderPage(page);
    if (state.error) throw new Error(state.error);
    const captures = state.captures ?? [];
    if (captures.length === 0) throw new Error("This book has no pages to render.");

    // How the pictures are drawn is measured on the ORIGINALS only; a render
    // with upscaled stand-ins would report their already-sufficient sizes.
    if (!job.blobOverrides && Array.isArray(state.artwork)) {
      try {
        await recordArtworkDemand(uid, job.fingerprint, state.artwork);
      } catch (err) {
        logger.warn("[render] couldn't record artwork demand", { jobId, err: String(err) });
      }
    }
    if (job.probeOnly) {
      if (!Array.isArray(state.artwork)) throw new Error("The render page did not report its pictures.");
      await browser.close();
      browser = undefined;
      await ref.set(
        { status: "done", step: "Measured.", done: 0, total: 0, updatedAt: Date.now() },
        { merge: true },
      );
      void log.info({
        source: "worker",
        domain: "print",
        event: "print.prep.probe_completed",
        message: `Measured ${state.artwork.length} picture(s) for print preparation in ${Math.round((Date.now() - started) / 1000)}s.`,
        uid,
        projectId: job.projectId,
        jobId,
        paymentId: job.printPrepId ?? null,
        context: { pictures: state.artwork.length, durationMs: Date.now() - started },
      });
      if (job.printPrepId) await kickPrintPrep(job.printPrepId);
      return;
    }
    const outFp = job.storeAs ?? job.fingerprint;

    let rendered = 0;
    for (let pass = 0; pass < passes.length; pass++) {
      let passState = state;
      if (pass > 0) {
        await page.goto(passUrl(pass), { waitUntil: "domcontentloaded", timeout: 120_000 });
        passState = await waitForRenderPage(page);
        if (passState.error) throw new Error(passState.error);
      }
      const passCaptures = passState.captures ?? [];

      // One whole page has to fit on screen: Chrome photographs what it can lay
      // out, and a page taller than the viewport would otherwise be captured in
      // pieces or scaled.
      await page.setViewport({
        width: Math.min(MAX_VIEWPORT_PX, Math.ceil(passState.viewport?.width ?? 1200)),
        height: Math.min(MAX_VIEWPORT_PX, Math.ceil(passState.viewport?.height ?? 1200)),
        deviceScaleFactor: 1,
      });

      await progress(`Rendering 1 of ${passCaptures.length}…`, 0, passCaptures.length);
      for (let i = 0; i < passCaptures.length; i++) {
        if (Date.now() - started > RENDER_TIMEOUT_MS) {
          throw new Error("Rendering this book took too long.");
        }
        const spec = passCaptures[i];
        const bytes = await capturePage(page, spec, backCoverLogoSizeCm);
        await saveRasters(uid, outFp, job.projectId, [
          {
            id: spec.id,
            role: spec.role,
            index: spec.index,
            label: spec.label,
            widthIn: spec.widthIn,
            heightIn: spec.heightIn,
            base64: bytes.toString("base64"),
            mimeType: "image/jpeg",
          },
        ]);
        await progress(`Rendering ${Math.min(i + 2, passCaptures.length)} of ${passCaptures.length}…`, i + 1);
      }
      rendered += passCaptures.length;

      // Several covers: this pass's cover is assembled now, while the pictures
      // it was drawn from are still the ones in the cache.
      if (passes.length > 1) {
        await progress(pass === passes.length - 1 ? "Assembling your book…" : "Preparing the next cover…");
        for (const doc of passes[pass]) await assembleDocument(uid, outFp, doc);
      }
    }
    const captureCount = rendered;

    await browser.close();
    browser = undefined;

    if (passes.length === 1) {
      await progress("Assembling your book…");
      for (const doc of job.documents) {
        await assembleDocument(uid, outFp, doc);
      }
    }

    await ref.set(
      { status: "done", step: "Your book is ready.", done: captureCount, updatedAt: Date.now() },
      { merge: true },
    );
    logger.info("[render] finished", { jobId, pages: captureCount, ms: Date.now() - started });
    void log.info({
      source: "worker",
      domain: "studio",
      event: "render.book.completed",
      message: `Rendered ${captureCount} book page(s) and assembled ${job.documents.length} PDF document(s) in ${Math.round((Date.now() - started) / 1000)}s.`,
      uid,
      projectId: job.projectId,
      jobId,
      context: {
        pages: captureCount,
        documents: job.documents.map((d) => d.kind),
        durationMs: Date.now() - started,
        purpose: job.purpose ?? "customer",
      },
    });
    if (job.printPrepId) {
      await kickPrintPrep(job.printPrepId);
    } else {
      // A rendered book is the most honest "they actually made something" signal we
      // have, so it's what the referral program's activation trigger keys on. Only
      // the first one counts (see markFirstBookCompleted); never throws.
      await markFirstBookCompleted(uid);
    }
  } catch (err) {
    const message = (err as Error)?.message ?? "We couldn't render your book.";
    logger.error("[render] failed", { jobId, err: message });
    // Print preparation falls back to the standard files on its own; its render
    // failing is a warning for the operator, not an error the customer saw.
    const entry: LogHelperArgs = {
      source: "worker",
      domain: job.printPrepId ? "print" : "studio",
      event: job.printPrepId ? "print.prep.render_failed" : "render.book.failed",
      message: job.printPrepId
        ? job.progressStage === "pages"
          ? `An order's print files failed to render (print preparation retries or flags it): ${message}`
          : `Print-resolution render failed (the order will use its standard files): ${message}`
        : `Book PDF render failed: ${message}`,
      uid,
      projectId: job.projectId,
      jobId,
      paymentId: job.printPrepId ?? null,
      error: err,
      context: {
        fingerprint: job.fingerprint,
        documents: job.documents.map((d) => d.kind),
        durationMs: Date.now() - started,
        purpose: job.purpose ?? "customer",
        probeOnly: Boolean(job.probeOnly),
      },
    };
    void (job.printPrepId ? log.warn(entry) : log.error(entry));
    await ref.set({ status: "error", error: message, updatedAt: Date.now() }, { merge: true });
    if (job.printPrepId) await kickPrintPrep(job.printPrepId);
  } finally {
    await browser?.close().catch(() => undefined);
  }
}

/** Page-by-page progress of an order's render, on the customer's own payment record. Best-effort. */
async function mirrorRenderProgress(
  uid: string,
  paymentId: string,
  stage: CustomerPrepStage,
  done: number,
  total: number,
): Promise<void> {
  await getFirestore()
    .doc(`users/${uid}/payments/${paymentId}`)
    .set({ printPrep: { stage, done: Math.min(done, total), total } }, { merge: true })
    .catch((err) => logger.warn("[render] couldn't mirror progress to the customer", { paymentId, err: String(err) }));
}

/**
 * Wake print preparation up when one of its renders ends, instead of waiting for
 * its sweep. Loaded lazily: print preparation starts render jobs, so a static
 * import would be a cycle. Never throws — the sweep is the backstop.
 */
async function kickPrintPrep(paymentId: string): Promise<void> {
  try {
    const { schedulePrintPrepStep } = await import("./printPrep");
    await schedulePrintPrepStep(paymentId, 0);
  } catch (err) {
    logger.warn("[render] couldn't wake print preparation; its sweep will", { paymentId, err: String(err) });
  }
}

/** Wait for the render page to report itself laid out — or to say why it isn't. */
async function waitForRenderPage(page: Page): Promise<RenderPageState> {
  await page.waitForFunction(
    "window.__bookRender && (window.__bookRender.ready === true || !!window.__bookRender.error)",
    { timeout: PAGE_READY_TIMEOUT_MS, polling: 500 },
  );
  return (await page.evaluate("window.__bookRender")) as RenderPageState;
}

/**
 * Photograph one page element.
 *
 * A page that should have artwork on it and comes back white is a failed
 * render, not a design: that exact failure shipped books with no pictures in
 * them, because the only check was whether the WHOLE page was white and a page
 * with text on it never is. Here the page says up front whether it expects
 * ink, and a page that expected ink and produced none stops the job.
 */
async function capturePage(page: Page, spec: CaptureSpec, backCoverLogoSizeCm: number): Promise<Buffer> {
  const handle = await page.$(`[data-export-page="${cssEscape(spec.id)}"]`);
  if (!handle) throw new Error(`The book's ${spec.label} could not be prepared for printing.`);
  try {
    // Synthetic bleed needs a decode/composite pass. Capture it losslessly so
    // the approved trim is JPEG-encoded only once, after the bleed is added.
    const shot = spec.bleedFill
      ? ((await handle.screenshot({
          type: "png",
          captureBeyondViewport: true,
        })) as Buffer)
      : ((await handle.screenshot({
          type: "jpeg",
          quality: 92,
          captureBeyondViewport: true,
        })) as Buffer);
    const rendered = spec.bleedFill
      ? await synthesizeBleed(shot, spec.bleedFill)
      : shot;
    // The back cover carries the permanent backcover logo in its bottom-left
    // corner (see `PrintBook`), which is real ink there whether or not the
    // book's own art rendered. Checked on the rest of the page instead, so a
    // genuinely blank back cover still fails loudly.
    const forBlankCheck =
      spec.id === COVER_BACK_ID
        ? await cropOutBackCoverLogo(rendered, spec, backCoverLogoSizeCm)
        : rendered;
    if (spec.mustHaveInk && (await looksBlank(forBlankCheck))) {
      throw new Error(`${spec.label} rendered without its illustration.`);
    }
    return rendered;
  } finally {
    await handle.dispose();
  }
}

/**
 * Preserve the approved trim composition and manufacture only the sacrificial
 * outside bleed. Illustrations live in trim space so preview and export framing
 * agree; their surrounding print strips are therefore otherwise blank.
 *
 * The strips are the adjacent edge, blurred and stretched outward: colour and
 * light carry on past the cut, but nothing recognisable does. A crisp mirror
 * read as a glitch wherever the strip was big enough to see — a hardcover's
 * wrap is ~0.75in, enough to show upside-down titles and doubled feet.
 *
 * Fold-side spread overlap is deliberately omitted from `fill` by the browser
 * planner and therefore remains real neighbouring-page artwork.
 */
export async function synthesizeBleed(
  bytes: Buffer,
  fill: { top: number; right: number; bottom: number; left: number },
): Promise<Buffer> {
  const { width, height } = await sharp(bytes).metadata();
  if (!width || !height) return bytes;

  const left = Math.max(0, Math.min(width - 1, Math.round(fill.left)));
  const right = Math.max(0, Math.min(width - left - 1, Math.round(fill.right)));
  const top = Math.max(0, Math.min(height - 1, Math.round(fill.top)));
  const bottom = Math.max(0, Math.min(height - top - 1, Math.round(fill.bottom)));
  if (left + right + top + bottom === 0) return bytes;

  const coreWidth = width - left - right;
  const coreHeight = height - top - bottom;
  if (coreWidth <= 0 || coreHeight <= 0) return bytes;

  const core = await sharp(bytes)
    .extract({ left, top, width: coreWidth, height: coreHeight })
    .removeAlpha()
    .png()
    .toBuffer();
  // Work at a fraction of the size: the same look as a huge blur at full
  // resolution, for a fraction of the work. Blur the trimmed art first, then
  // stretch its (now soft) outermost pixels outward: the strips carry the
  // edge's colours, never its shapes. A reflection, even blurred, still shows
  // upside-down titles when the strip is a hardcover's wrap.
  const strip = Math.max(top, right, bottom, left);
  const shrink = Math.max(1, Math.min(8, Math.floor(strip / 24)));
  const small = (n: number) => Math.max(1, Math.round(n / shrink));
  const sigma = Math.max(1.5, strip / shrink / 1.5);
  const smallCore = await sharp(core)
    .resize(small(coreWidth), small(coreHeight), { fit: "fill" })
    .blur(sigma)
    .png()
    .toBuffer();
  const soft = await sharp(smallCore)
    .extend({
      top: small(top),
      right: small(right),
      bottom: small(bottom),
      left: small(left),
      extendWith: "copy",
    })
    // A second, lighter pass melts the streaks that copying a row leaves.
    .blur(Math.max(1, sigma / 2))
    .resize(width, height, { fit: "fill", kernel: "cubic" })
    .png()
    .toBuffer();

  return sharp(soft)
    .composite([{ input: core, left, top }])
    .jpeg({ quality: 92 })
    .toBuffer();
}

// Tallest portrait logo we bother reserving for (aspect height÷width). Beyond
// this the logo is already capped to the trim by backCoverLogoSizeIn.
const BACK_COVER_LOGO_ZONE_MAX_ASPECT = 4;
/** Never reserve more than this fraction of the capture, however small the trim. */
const BACK_COVER_LOGO_ZONE_MAX_FRACTION = 0.4;

/**
 * Crop off the bottom strip the backcover logo is drawn in, so the "does this
 * page have ink on it" check runs on the rest of the page — otherwise a
 * genuinely missing illustration would be masked by the logo's own ink and
 * ship a printed back cover with nothing else on it.
 */
async function cropOutBackCoverLogo(
  bytes: Buffer,
  spec: CaptureSpec,
  sizeCm: number,
): Promise<Buffer> {
  try {
    const { width, height } = await sharp(bytes).metadata();
    if (!width || !height) return bytes;
    // Landscape logos are `sizeCm` tall; portrait logos are `sizeCm` wide and
    // can grow taller — reserve enough for the tallest shape we allow.
    const fixedIn = cmToIn(Number.isFinite(sizeCm) && sizeCm > 0 ? sizeCm : BACK_COVER_LOGO_FIXED_CM);
    const reservedIn =
      Math.max(spec.logoInsetIn ?? 0, COVER_SAFETY_MARGIN_IN) + fixedIn * BACK_COVER_LOGO_ZONE_MAX_ASPECT;
    const reservedFraction = Math.min(
      BACK_COVER_LOGO_ZONE_MAX_FRACTION,
      reservedIn / Math.max(spec.heightIn, 0.01),
    );
    const keepHeight = Math.max(1, Math.round(height * (1 - reservedFraction)));
    return await sharp(bytes).extract({ left: 0, top: 0, width, height: keepHeight }).toBuffer();
  } catch {
    // If it can't be cropped, check the whole thing — worst case is a rare
    // false "blank" on a page that also happens to fail to inspect.
    return bytes;
  }
}

/** True when a captured page is white enough to be nothing at all. */
async function looksBlank(bytes: Buffer): Promise<boolean> {
  try {
    // Downsampled: the question is "did anything paint", not "what is it".
    const { channels } = await sharp(bytes).resize(64, 64, { fit: "fill" }).stats();
    return channels.every((c) => c.mean > 250 && c.stdev < 3);
  } catch {
    // If it can't be inspected, don't fail a render over the inspection.
    return false;
  }
}

/** Escape an id for an attribute selector (Node has no `CSS.escape`). */
function cssEscape(value: string): string {
  return value.replace(/["\\\]]/g, "\\$&");
}
