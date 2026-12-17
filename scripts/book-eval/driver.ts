/* eslint-disable no-console */
/**
 * Makes one book the way a parent's client does, against the local emulator
 * stack (`yarn dev:all`), and photographs it with the real renderer.
 *
 *   1. Seed the run's admin configuration (models, generation tuning) and an
 *      eval user with Sparks.
 *   2. Write the book: the story, its age band, format, layout, art style and
 *      cast (the story set's cast, so the cast is the same in every run).
 *   3. The screenplay job, through the worker, and its plan applied as the
 *      client applies it.
 *   4. The book job (every sheet, cover and page), through the worker.
 *   5. The studio opened in headless Chrome, signed in as the eval user: it
 *      folds every finished task into the book and lays out the pages, exactly
 *      as it does for a parent who opens their book.
 *   6. An ebook render through the render job, and its page images taken out
 *      of the PDF.
 *
 * Nothing here draws or lays anything out itself: the worker and the studio
 * do, so the run measures the product.
 */
import { randomUUID } from "node:crypto";
import admin from "firebase-admin";
import { PDFDocument, PDFName, PDFRawStream, PDFDict, PDFRef } from "pdf-lib";
import puppeteer, { type Browser } from "puppeteer-core";
import { existsSync } from "node:fs";
import { COVER_BACK_ID, COVER_FRONT_ID, createDefaultConfig, type Project, type ScreenplayDoc } from "../../books-frontend/src/core/types";
import { createDefaultModelConfig, normalizeModelConfig, type ModelConfig } from "../../books-frontend/src/core/config/modelConfig";
import { createDefaultGenerationTuningConfig, normalizeGenerationTuningConfig } from "../../books-frontend/src/core/config/generationTuning";
import type { ImageQuality } from "../../books-frontend/src/core/config/modelCapabilities";
import type { ProviderId } from "../../books-frontend/src/core/config/options";
import { slimProjectForRender } from "../../books-frontend/src/core/book/slimProject";
import { illustrationUnits } from "../../books-frontend/src/core/book/units";
import { createVersionTree } from "../../books-frontend/src/core/versioning";
import { renderFingerprint } from "../../books-frontend/src/core/print/fingerprint";
import type { BookStory } from "./stories";

export const FIREBASE_PROJECT = "childbook-60f89";
const HOSTS = {
  auth: "127.0.0.1:9099",
  firestore: "127.0.0.1:8081",
  storage: "127.0.0.1:9199",
  functions: "127.0.0.1:5001",
};
const API = `http://${HOSTS.functions}/${FIREBASE_PROJECT}/us-central1/api`;
const APP = process.env.BOOK_EVAL_APP_URL ?? "http://localhost:1420";
const BUCKET = `${FIREBASE_PROJECT}.firebasestorage.app`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── Connection ───────────────────────────────────────────────────────────────

let connected = false;
export function connect(): void {
  if (connected) return;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = HOSTS.auth;
  process.env.FIRESTORE_EMULATOR_HOST = HOSTS.firestore;
  process.env.FIREBASE_STORAGE_EMULATOR_HOST = HOSTS.storage;
  admin.initializeApp({ projectId: FIREBASE_PROJECT, storageBucket: BUCKET });
  admin.firestore().settings({ ignoreUndefinedProperties: true });
  connected = true;
}

/** Fail early, with what to do, when the local stack isn't running. */
export async function checkStack(): Promise<void> {
  const probes: [string, string][] = [
    ["Firestore emulator", `http://${HOSTS.firestore}/`],
    ["Auth emulator", `http://${HOSTS.auth}/`],
    ["Storage emulator", `http://${HOSTS.storage}/`],
    ["Functions (api)", `${API}/health`],
    ["The app (Next on :1420)", `${APP}/`],
  ];
  const down: string[] = [];
  for (const [name, url] of probes) {
    try {
      await fetch(url, { signal: AbortSignal.timeout(5000) });
    } catch {
      down.push(name);
    }
  }
  if (down.length) {
    throw new Error(
      `Not reachable: ${down.join(", ")}. Start the local stack with storage emulated and renders pointed at it:\n` +
        "  functions/.env.local:      USE_STORAGE_EMULATOR=true and PUBLIC_APP_URL=http://localhost:1420\n" +
        "  books-frontend/.env.local: NEXT_PUBLIC_USE_STORAGE_EMULATOR=true\n" +
        "  then: yarn dev:all",
    );
  }
}

// ── The run's configuration ──────────────────────────────────────────────────

export interface RunModels {
  /** Every text action (plan, analysis, binding pass, lettering) on this provider. */
  textProvider: ProviderId;
  /** The image model for sheets, pages and covers. */
  image: { provider: ProviderId; id: string };
  quality: { sheets: ImageQuality; pages: ImageQuality; cover: ImageQuality };
}

/**
 * Write the model configuration and generation tuning the worker will read.
 * Starts from the code defaults, so a run measures this checkout, and changes
 * only the providers, the image model and the quality per action.
 */
export async function seedConfig(models: RunModels): Promise<ModelConfig> {
  const db = admin.firestore();
  const config = createDefaultModelConfig();
  for (const binding of Object.values(config.textBindings)) binding.provider = models.textProvider;
  for (const binding of Object.values(config.decisionBindings)) binding.enabled = false;
  config.slots.image[models.image.provider] = { fast: models.image.id, slow: models.image.id };
  for (const tiers of Object.values(config.imageBindings)) {
    for (const tier of Object.keys(tiers) as (keyof typeof tiers)[]) tiers[tier] = { provider: models.image.provider, speed: "slow" };
  }
  const normalized = normalizeModelConfig(config);
  await db.doc("appConfig/models").set(normalized as unknown as Record<string, unknown>);

  const tuning = createDefaultGenerationTuningConfig();
  tuning.actions.anchorImage.quality = models.quality.sheets;
  tuning.actions.pageIllustration.quality = models.quality.pages;
  tuning.actions.coverIllustration.quality = models.quality.cover;
  const tuned = normalizeGenerationTuningConfig(tuning);
  await db.doc("adminSettings/generationTuning").set(tuned as unknown as Record<string, unknown>);
  await db.doc("appConfig/generationTuning").set(tuned as unknown as Record<string, unknown>);
  return normalized;
}

/** Everything a run's books were made from besides the code: hashed into the pipeline version. */
export async function readRunConfig(): Promise<Record<string, unknown>> {
  const db = admin.firestore();
  const out: Record<string, unknown> = {};
  for (const path of ["appConfig/models", "adminSettings/generationTuning", "appConfig/prompts", "appConfig/artStyles", "appConfig/audience", "appConfig/storyCraft", "appConfig/layouts", "appConfig/typography"]) {
    out[path] = (await db.doc(path).get()).data() ?? null;
  }
  return out;
}

// ── The eval user ────────────────────────────────────────────────────────────

export interface EvalUser {
  uid: string;
  email: string;
  password: string;
}

/** A fresh user per run, so no reader history (recent cover designs) carries between runs. */
export async function createEvalUser(runId: string): Promise<EvalUser> {
  const email = `book-eval-${runId}@example.test`.toLowerCase();
  const password = `eval-${randomUUID()}`;
  const user = await admin.auth().createUser({ email, password, emailVerified: true, displayName: "Book eval" });
  await admin.firestore().doc(`users/${user.uid}`).set({ sparkBalance: 1_000_000 }, { merge: true });
  return { uid: user.uid, email, password };
}

async function idToken(uid: string): Promise<string> {
  const custom = await admin.auth().createCustomToken(uid);
  const res = await fetch(`http://${HOSTS.auth}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-key`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: custom, returnSecureToken: true }),
  });
  const json = (await res.json()) as { idToken?: string };
  if (!json.idToken) throw new Error("The auth emulator gave no ID token.");
  return json.idToken;
}

// ── The book ─────────────────────────────────────────────────────────────────

const storeDoc = (uid: string, projectId: string) => admin.firestore().doc(`users/${uid}/store/${encodeURIComponent(`project:${projectId}`)}`);

export async function loadProject(uid: string, projectId: string): Promise<Project> {
  const snap = await storeDoc(uid, projectId).get();
  const json = snap.data()?.json as string | undefined;
  if (!json) throw new Error(`Book ${projectId} is not stored.`);
  return JSON.parse(json) as Project;
}

/** Save as the client does: only over the revision it read, and one revision up. */
async function saveProject(uid: string, project: Project): Promise<Project> {
  const ref = storeDoc(uid, project.id);
  return admin.firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const stored = snap.data()?.json ? (JSON.parse(snap.data()!.json as string) as Project) : null;
    if (stored && (stored.rev ?? 0) !== (project.rev ?? 0)) throw new Error(`Book ${project.id} changed while the driver was writing it.`);
    const next = { ...project, rev: (project.rev ?? 0) + 1, updatedAt: Math.max(Date.now(), (project.updatedAt ?? 0) + 1) };
    tx.set(ref, { key: `project:${project.id}`, json: JSON.stringify(next), updatedAt: next.updatedAt });
    return next;
  });
}

export async function writeBook(user: EvalUser, story: BookStory, artStyleId: string): Promise<Project> {
  const now = Date.now();
  const locale = story.config.contentLocale ?? "en-US";
  const config = {
    ...createDefaultConfig(locale),
    ...story.config,
    layoutId: story.layoutId,
    artStyle: { presetId: artStyleId },
    styleReady: true,
    castReady: true,
    ...(story.coverWrap !== undefined ? { coverWrap: story.coverWrap } : {}),
    ...(story.otherLanguages?.length ? { languages: { others: story.otherLanguages } } : {}),
  };
  const project: Project = {
    id: `eval-${story.name}-${now.toString(36)}`,
    title: story.name.replace(/-/g, " "),
    createdAt: now,
    updatedAt: now,
    rev: 0,
    stage: "studio",
    furthestStage: "studio",
    config,
    // The story set's own cast: the same in every run, so a run measures pictures, not casting.
    analysis: { summary: story.about, generatedAt: now, model: "book-eval fixture", sourceStoryText: config.storyText },
    anchors: story.anchors.map((a) => ({ ...a })),
  } as Project;
  return saveProject(user.uid, project);
}

// ── Jobs ─────────────────────────────────────────────────────────────────────

const jobsCol = (uid: string) => admin.firestore().collection(`users/${uid}/jobs`);

interface JobState {
  status: string;
  progress?: { total: number; completed: number; failed: number };
  error?: string;
}

/** How long a job may show no change at all before the harness gives up on it. */
const STALL_MS = 15 * 60_000;

async function waitForJob(uid: string, jobId: string, label: string, timeoutMs: number, onProgress?: (p: string) => void): Promise<JobState> {
  const ref = jobsCol(uid).doc(jobId);
  const started = Date.now();
  let last = "";
  let changedAt = started;
  while (Date.now() - started < timeoutMs) {
    const job = (await ref.get()).data() as JobState | undefined;
    if (job) {
      const p = job.progress ? `${job.progress.completed}/${job.progress.total}${job.progress.failed ? `, ${job.progress.failed} failed` : ""}` : "";
      const line = `${label}: ${job.status} ${p}`;
      if (line !== last) {
        onProgress?.(line);
        changedAt = Date.now();
      }
      last = line;
      if (["done", "failed", "cancelled", "partial", "error"].includes(job.status)) return job;
    }
    // A worker that is running always moves something within a task's attempt
    // limit (4 minutes, 8 for a cover). Nothing for this long means nothing runs:
    // the computer slept or the emulators' task queue jammed.
    if (Date.now() - changedAt > STALL_MS) {
      throw new Error(`${label} stalled: nothing changed for ${STALL_MS / 60_000} minutes (${last || "no job state"}). Did the computer sleep, or the emulators stop?`);
    }
    await sleep(4000);
  }
  throw new Error(`${label} did not finish within ${Math.round(timeoutMs / 60000)} minutes.`);
}

export async function taskResults(uid: string, jobId: string): Promise<{ id: string; status: string; result?: unknown; error?: unknown; appliedAt?: number }[]> {
  const snap = await jobsCol(uid).doc(jobId).collection("tasks").get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as { status: string; result?: unknown; error?: unknown; appliedAt?: number }) }));
}

export async function runScreenplay(user: EvalUser, project: Project, log: (s: string) => void): Promise<Project> {
  const now = Date.now();
  const jobId = `screenplay-${project.id}-${now}`.replace(/[^a-zA-Z0-9_-]/g, "_");
  await jobsCol(user.uid).doc(jobId).set({
    kind: "screenplay",
    status: "pending",
    projectId: project.id,
    createdAt: now,
    updatedAt: now,
    leaseExpiresAt: 0,
    runCount: 0,
    project: slimProjectForRender(project, {}),
    tasks: [{ id: "screenplay", status: "pending" }],
    progress: { total: 1, completed: 0, failed: 0 },
  });
  const job = await waitForJob(user.uid, jobId, "page plan", 15 * 60_000, log);
  const task = (await taskResults(user.uid, jobId)).find((t) => t.id === "screenplay");
  if (job.status !== "done" || !task?.result) throw new Error(`The page plan failed: ${job.error ?? JSON.stringify(task?.error ?? "no result")}`);
  // As the client's reconcile does: a fresh plan becomes the book's first version.
  const live = await loadProject(user.uid, project.id);
  const doc = task.result as ScreenplayDoc;
  // The plan names the book; the cover prints the project's title.
  const title = doc.frontCover?.title?.trim() || live.title;
  const saved = await saveProject(user.uid, { ...live, title, screenplay: createVersionTree(doc, { label: "Initial" }) });
  await jobsCol(user.uid).doc(jobId).collection("tasks").doc("screenplay").update({ appliedAt: Date.now() });
  return saved;
}

export const bookJobId = (projectId: string) => `book-eval-${projectId}`;

/** Every sheet and page in one job, as "Draw the book" sends it, without the covers. */
export async function runBook(user: EvalUser, project: Project, log: (s: string) => void): Promise<{ jobId: string; state: JobState }> {
  const now = Date.now();
  const anchorTasks = (project.anchors ?? []).filter((a) => a.include !== false).map((a) => ({ id: a.id, kind: "anchors", status: "pending" }));
  // Covers are not drawn: they are finished and not what this harness measures.
  const pageTasks = illustrationUnits(project)
    .filter((s) => s.id !== COVER_FRONT_ID && s.id !== COVER_BACK_ID)
    .map((s) => ({ id: s.id, kind: "refresh", status: "pending", options: {} }));
  const tasks = [...anchorTasks, ...pageTasks];
  const jobId = bookJobId(project.id);
  await jobsCol(user.uid).doc(jobId).set({
    kind: "book",
    status: "pending",
    projectId: project.id,
    tier: "premium",
    createdAt: now,
    updatedAt: now,
    leaseExpiresAt: 0,
    runCount: 0,
    project: slimProjectForRender(project, {
      keepScreenplay: true,
      keepAnchorVersions: true,
      illustrationTargets: pageTasks.map((t) => ({ id: t.id })),
    }),
    tasks,
    progress: { total: tasks.length, completed: 0, failed: 0 },
    notify: false,
  });
  const state = await waitForJob(user.uid, jobId, "drawing", 90 * 60_000, log);
  return { jobId, state };
}

// ── The studio: results applied, pages laid out ──────────────────────────────

const CHROME_PATHS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/opt/pw-browsers/chromium",
];

export async function launchChrome(): Promise<Browser> {
  const executablePath = process.env.RENDER_CHROME_PATH || CHROME_PATHS.find((p) => existsSync(p));
  if (!executablePath) throw new Error("No Chrome found. Set RENDER_CHROME_PATH.");
  return puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
}

/** Click the button with this text once it shows, waiting up to `waitMs` (the app may still be starting). */
async function clickButton(page: import("puppeteer-core").Page, text: string, waitMs = 0): Promise<boolean> {
  const until = Date.now() + waitMs;
  for (;;) {
    for (const b of await page.$$("button")) {
      if ((await b.evaluate((e) => (e.textContent ?? "").trim())) === text) {
        await b.click();
        return true;
      }
    }
    if (Date.now() >= until) return false;
    await sleep(500);
  }
}

/** Sign the browser in as the eval user, through the app's own sign-in dialog. Once per browser. */
export async function signIn(browser: Browser, user: EvalUser): Promise<void> {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  try {
    await page.goto(`${APP}/studio`, { waitUntil: "networkidle2", timeout: 180_000 });
    await clickButton(page, "Reject optional", 5_000);
    if (!(await clickButton(page, "Sign in", 45_000))) throw new Error("The studio showed no Sign in button within 45 seconds.");
    await page.waitForSelector('input[type="email"]', { timeout: 30_000 });
    await page.type('input[type="email"]', user.email);
    await page.type('input[type="password"]', user.password);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => !document.querySelector('input[type="password"]'), { timeout: 60_000 });
  } finally {
    await page.close();
  }
}

/**
 * Open the book in the studio as its owner (signed in by `signIn`) and wait until the studio has
 * folded every finished task into it and laid out every page: the stored book
 * then has a design, every applied task has its receipt, and it stops changing.
 */
export async function settleInStudio(browser: Browser, user: EvalUser, projectId: string, bookJobId: string, log: (s: string) => void): Promise<Project> {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  try {
    await page.goto(`${APP}/studio/${projectId}`, { waitUntil: "networkidle2", timeout: 180_000 });
    log("studio: open");

    const started = Date.now();
    let lastRev = -1;
    let stableSince = 0;
    while (Date.now() - started < 10 * 60_000) {
      await sleep(3000);
      const tasks = await taskResults(user.uid, bookJobId);
      const unapplied = tasks.filter((t) => t.status === "done" && t.result && !t.appliedAt).length;
      const project = await loadProject(user.uid, projectId);
      const rev = project.rev ?? 0;
      if (rev !== lastRev) {
        lastRev = rev;
        stableSince = Date.now();
      }
      const designed = Boolean(project.design && Object.keys(project.design.pages ?? {}).length > 0);
      if (unapplied === 0 && designed && Date.now() - stableSince > 8000) {
        log(`studio: settled at revision ${rev}`);
        return project;
      }
    }
    throw new Error("The studio did not finish applying the pictures and laying out the pages within 10 minutes.");
  } finally {
    await page.close();
  }
}

// ── Rendering ────────────────────────────────────────────────────────────────

async function api<T>(token: string, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { "content-type": "application/json", "x-auth-token": token },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 400)}`);
  return (text ? JSON.parse(text) : {}) as T;
}

/** The ebook, rendered by the render job, as one JPEG per page in reading order. */
export async function renderEbook(user: EvalUser, project: Project, log: (s: string) => void): Promise<Buffer[]> {
  if (!project.design) throw new Error("The book has no design yet.");
  const token = await idToken(user.uid);
  const fingerprint = renderFingerprint(project, project.design);
  const { jobId } = await api<{ jobId: string }>(token, "POST", `/account/renders/${fingerprint}/render`, { projectId: project.id, documents: [{ kind: "ebook" }] });
  const started = Date.now();
  let last = "";
  while (Date.now() - started < 20 * 60_000) {
    const status = await api<{ status: string; step?: string; done?: number; total?: number; error?: string }>(token, "GET", `/account/render-jobs/${jobId}`);
    const line = `render: ${status.status} ${status.step ?? ""} ${status.done ?? ""}/${status.total ?? ""}`;
    if (line !== last) log(line);
    last = line;
    if (status.status === "done") break;
    if (status.status === "failed" || status.status === "error") throw new Error(`The render failed: ${status.error ?? "no reason given"}`);
    await sleep(3000);
  }
  const index = (await admin.firestore().doc(`users/${user.uid}/renders/${fingerprint}`).get()).data() as { documents?: Record<string, string> } | undefined;
  const path = index?.documents?.ebook;
  if (!path) throw new Error("The render finished but recorded no ebook.");
  const [pdf] = await admin.storage().bucket(BUCKET).file(path).download();
  return pageImages(pdf);
}

/**
 * The largest JPEG drawn on each page of the PDF. The ebook places one raster
 * per page, so this is the page exactly as the renderer photographed it.
 */
export async function pageImages(pdf: Buffer): Promise<Buffer[]> {
  const doc = await PDFDocument.load(pdf);
  const out: Buffer[] = [];
  for (const page of doc.getPages()) {
    const resources = page.node.Resources();
    const xobjects = resources?.lookupMaybe(PDFName.of("XObject"), PDFDict);
    let best: Buffer | null = null;
    for (const [, value] of xobjects?.entries() ?? []) {
      const stream = value instanceof PDFRef ? doc.context.lookup(value) : value;
      if (!(stream instanceof PDFRawStream)) continue;
      const filter = stream.dict.get(PDFName.of("Filter"));
      if (String(filter) !== "/DCTDecode") continue;
      const bytes = Buffer.from(stream.contents);
      if (!best || bytes.length > best.length) best = bytes;
    }
    if (best) out.push(best);
  }
  return out;
}

// ── Reading back ─────────────────────────────────────────────────────────────

/** A stored picture (a sheet, a page's art) by its blob id. */
export async function downloadBlob(uid: string, blobId: string): Promise<Buffer | null> {
  try {
    const [bytes] = await admin.storage().bucket(BUCKET).file(`users/${uid}/blobs/${blobId}`).download();
    return bytes;
  } catch {
    return null;
  }
}

/** Every provider call the worker recorded for this book. */
export async function usageOf(uid: string, projectId: string): Promise<import("./metrics").UsageRecord[]> {
  const snap = await admin.firestore().collection(`users/${uid}/usage`).where("projectId", "==", projectId).get();
  return snap.docs.map((d) => d.data() as import("./metrics").UsageRecord);
}
