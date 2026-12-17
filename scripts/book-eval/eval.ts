/* eslint-disable no-console */
/**
 * Book evaluation. NOT part of CI: it makes whole books with the real models.
 * Runs on the owner's computer against the local stack (`yarn dev:all`, with
 * storage emulated); see docs/PICTURE_BOOK_EVAL_DESIGN.md.
 *
 *   yarn eval:book                                every story, one book each, critic on
 *   yarn eval:book --case squeak-underfoot        one story (repeat --case for more)
 *   yarn eval:book --label flare-medium           name the run's folder
 *   yarn eval:book --image-model openai/gpt-image-2.6-sunburst
 *   yarn eval:book --quality pages=high,sheets=medium,cover=high
 *   yarn eval:book --text-provider google         plan, binding and lettering on Google
 *   yarn eval:book --critic openai/gpt-6-sol      the critic (default: another provider than the pictures)
 *   yarn eval:book --no-critic                    code metrics only
 *   yarn eval:book --max-cost 25                  stop starting books once this many dollars are spent
 *   yarn eval:book --resume <run dir>             make only the books that run did not finish, with its settings
 *   yarn eval:book --rescore <run dir>            critic and metrics again, nothing drawn
 *   yarn eval:book --compare <summary.json>       deltas against an earlier run
 *   yarn eval:book --compare-pairs <dir A> <dir B>   blind A/B by the critic, story by story
 *   yarn eval:book --rate <run dir>               write the owner's rating page for a run
 *   yarn eval:book --import-ratings <file>        take the owner's ratings in, print agreement
 *   yarn eval:book --costs <file>                 rate table (default: book-eval/model-costs.json)
 *   yarn eval:book --note "why this run"          kept in history.jsonl
 *
 * Every run writes results/<time>-<label>/ (pictures, verdicts, summary.json,
 * report.md) and appends a line to history.jsonl.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { apiKey, callParams, cli, evalHome, installProviderHttp, mean, newCallContext, num, pct, pool } from "../eval-common";
import { getTextProvider } from "../../books-frontend/src/core/providers";
import { createDefaultModelConfig } from "../../books-frontend/src/core/config/modelConfig";
import { normalizeArtStylesConfig } from "../../books-frontend/src/core/config/artStyles";
import { normalizeModelCostTable, type ModelCostTable } from "../../books-frontend/src/core/config/modelCosts";
import type { ImageQuality } from "../../books-frontend/src/core/config/modelCapabilities";
import type { ProviderId } from "../../books-frontend/src/core/config/options";
import { paginate } from "../../books-frontend/src/core/pipeline/pagination";
import { getCursor } from "../../books-frontend/src/core/versioning";
import { resolveAudienceProfile } from "../../books-frontend/src/core/config/audience";
import { COVER_BACK_ID, COVER_FRONT_ID, type Project } from "../../books-frontend/src/core/types";
import { STORIES, type BookStory } from "./stories";
import * as driver from "./driver";
import { contactSheet, thumbnail, type Capture } from "./sheets";
import { measureBook, interiorSpreads, type BookMetrics, type UsageRecord } from "./metrics";
import {
  BOOK_CRITERION_IDS,
  CRITIC_VERSION,
  DEFECT_KINDS,
  SPREAD_CRITERION_IDS,
  comparePair,
  critiqueBook,
  critiqueSpread,
  type BookVerdict,
  type CriticModel,
  type PairVerdict,
  type SpreadVerdict,
} from "./critic";
import { agreement, chooseSpreads, imageHash, importRatings, ratingPage, readLedger } from "./ratings";
import { gitState, pipelineVersion, readHistory, replaceHistory, type HistoryLine } from "./history";

const here = evalHome(dirname(fileURLToPath(import.meta.url)));
const { args, flag, option } = cli();
const HISTORY = join(here, "history.jsonl");
const LEDGER = join(here, "ratings.jsonl");
const log = (s: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`);

installProviderHttp();

// ── Options ──────────────────────────────────────────────────────────────────

function modelOption(value: string | undefined, fallback: { provider: ProviderId; id: string }) {
  if (!value) return fallback;
  const [provider, ...rest] = value.split("/");
  if ((provider !== "openai" && provider !== "google") || !rest.length) throw new Error(`Give a model as provider/id, e.g. openai/gpt-image-2.6-flare (got "${value}").`);
  return { provider: provider as ProviderId, id: rest.join("/") };
}

function qualityOption(value: string | undefined) {
  const q = { sheets: "medium", pages: "medium", cover: "high" } as Record<"sheets" | "pages" | "cover", ImageQuality>;
  for (const part of (value ?? "").split(",").filter(Boolean)) {
    const [k, v] = part.split("=");
    if (k === "sheets" || k === "pages" || k === "cover") q[k] = v as ImageQuality;
  }
  return q;
}

const cases = args.flatMap((a, i) => (a === "--case" && args[i + 1] ? [args[i + 1]!] : []));
let IMAGE = modelOption(option("image-model"), { provider: "openai", id: "gpt-image-2.6-flare" });
let TEXT_PROVIDER = (option("text-provider") ?? "openai") as ProviderId;
let QUALITY = qualityOption(option("quality"));
let CRITIC_ON = !flag("no-critic");
const defaultCriticProvider: ProviderId = IMAGE.provider === "openai" ? "google" : "openai";
let CRITIC = modelOption(option("critic"), {
  provider: defaultCriticProvider,
  id: createDefaultModelConfig().slots.text[defaultCriticProvider].slow,
});
let LABEL = (option("label") ?? "run").replace(/[^a-z0-9-]+/gi, "-");
const MAX_COST = option("max-cost") ? Number(option("max-cost")) : null;
const CONCURRENCY = Math.max(1, Number(option("concurrency") ?? 2));
const costs: ModelCostTable = normalizeModelCostTable(JSON.parse(readFileSync(option("costs") ?? join(here, "model-costs.json"), "utf8")));

// ── The critic ───────────────────────────────────────────────────────────────

function criticModel(): CriticModel {
  return { provider: getTextProvider(CRITIC.provider), creds: { apiKey: apiKey(CRITIC.provider, here) }, model: CRITIC.id };
}
const criticCall = <T>(fn: () => Promise<T>) => callParams.run(newCallContext(CRITIC.provider, { reasoning: "medium" }), fn);

// ── One book on disk ─────────────────────────────────────────────────────────

interface CaptureInfo {
  file: string;
  label: string;
  spreadId: string;
  pageNumbers: number[];
  turnAfter: boolean;
}

interface BookCritique {
  critic: { provider: string; model: string; version: string };
  spreads: { label: string; spreadId: string; imageHash: string; verdict?: SpreadVerdict; error?: string }[];
  book?: BookVerdict & { imageHash: string };
  bookError?: string;
}

interface BookResult {
  story: string;
  ok: boolean;
  error?: string;
  artStyle?: string;
  metrics?: BookMetrics;
  critique?: BookCritique;
}

/** Labels for the ebook's images: front cover, every interior spread in order, back cover. */
function labelCaptures(project: Project, count: number): CaptureInfo[] | null {
  const doc = project.screenplay ? getCursor(project.screenplay).content : null;
  if (!doc) return null;
  const pageMap = paginate(doc).pageMap;
  const spreads = interiorSpreads(project).filter((s) => project.design?.pages[s.id]);
  const hasFront = Boolean(project.design?.pages[COVER_FRONT_ID]);
  const hasBack = Boolean(project.design?.pages[COVER_BACK_ID]);
  const out: CaptureInfo[] = [];
  if (hasFront) out.push({ file: "", label: "front cover", spreadId: COVER_FRONT_ID, pageNumbers: [], turnAfter: true });
  spreads.forEach((s, i) => {
    const pages = pageMap.get(s.id) ?? [i + 1];
    const last = pages[pages.length - 1] ?? 0;
    out.push({ file: "", label: pages.length > 1 ? `pages ${pages[0]}–${last}` : `page ${pages[0]}`, spreadId: s.id, pageNumbers: pages, turnAfter: last % 2 === 1 });
  });
  if (hasBack) out.push({ file: "", label: "back cover", spreadId: COVER_BACK_ID, pageNumbers: [], turnAfter: false });
  if (out.length !== count) return null;
  return out.map((c, i) => ({ ...c, file: `${String(i).padStart(2, "0")}.jpg` }));
}

function readerOf(project: Project): string {
  const profile = resolveAudienceProfile(project.config.ageRangeId);
  return `${profile.label ?? project.config.ageRangeId} (${project.config.ageRangeId})`;
}

/** What the plan asked a spread's picture to show, as the critic reads it. */
function planOf(project: Project, spreadId: string): { words: string; plan: string; anchorIds: string[] } {
  const doc = project.screenplay ? getCursor(project.screenplay).content : null;
  const nameOf = new Map((project.anchors ?? []).map((a) => [a.id, a.name]));
  const cover = spreadId === COVER_FRONT_ID ? doc?.frontCover : spreadId === COVER_BACK_ID ? doc?.backCover : undefined;
  if (cover) {
    const lines = [`Cover picture: ${cover.illustration}`, cover.title ? `Title: ${cover.title}` : "", `Drawn: ${cover.anchorIds.map((id) => nameOf.get(id)).filter(Boolean).join(", ") || "nobody named"}.`];
    return { words: [cover.title, cover.subtitle].filter(Boolean).join(" — "), plan: lines.filter(Boolean).join("\n"), anchorIds: cover.anchorIds };
  }
  const spread = doc?.spreads.find((s) => s.id === spreadId);
  if (!spread) return { words: "", plan: "(no plan)", anchorIds: [] };
  const plan = [
    `Picture: ${spread.illustration}`,
    spread.shot ? `Camera: ${spread.shot.size} shot, ${spread.shot.angle === "eye" ? "eye height" : spread.shot.angle === "low" ? "from low down" : "from above"}.` : "",
    `Drawn: ${spread.anchorIds.map((id) => nameOf.get(id)).filter(Boolean).join(", ") || "nobody named"}.`,
    spread.hints?.length ? `Shown only in part: ${spread.hints.map((h) => `${nameOf.get(h.anchorId)} (${h.hint})`).join("; ")}.` : "",
    spread.offstageIds?.length ? `Named but NOT in the picture: ${spread.offstageIds.map((id) => nameOf.get(id)).join(", ")}.` : "",
    spread.continuity ? `Place and light: ${spread.continuity}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return { words: spread.text ?? "", plan, anchorIds: spread.anchorIds };
}

/**
 * The book's inside pages as captured, without the covers: covers are finished
 * and not measured here (books made before 2026-12-17 still have them on disk).
 */
function insideCaptures(dir: string): CaptureInfo[] {
  const all = JSON.parse(readFileSync(join(dir, "captures.json"), "utf8")) as CaptureInfo[];
  return all.filter((c) => c.spreadId !== COVER_FRONT_ID && c.spreadId !== COVER_BACK_ID);
}

async function critiqueOnDisk(dir: string): Promise<BookCritique> {
  const project = JSON.parse(readFileSync(join(dir, "project.json"), "utf8")) as Project;
  const captures = insideCaptures(dir);
  const critic = criticModel();
  const reader = readerOf(project);
  const sheetsDir = join(dir, "sheets");
  const sheetOf = (id: string) => {
    const file = join(sheetsDir, `${id}.png`);
    const name = project.anchors?.find((a) => a.id === id)?.name ?? id;
    return existsSync(file) ? [{ base64: readFileSync(file).toString("base64"), mimeType: "image/png", label: `Reference sheet: ${name}` }] : [];
  };
  const spreads = await pool(captures, 4, async (c) => {
    const png = await thumbnail(readFileSync(join(dir, "pages", c.file)));
    const hash = imageHash(readFileSync(join(dir, "pages", c.file)));
    const { words, plan, anchorIds } = planOf(project, c.spreadId);
    try {
      const verdict = await criticCall(() =>
        critiqueSpread(critic, {
          pages: c.label,
          reader,
          words,
          plan,
          image: { base64: png.toString("base64"), mimeType: "image/png" },
          sheets: anchorIds.flatMap(sheetOf),
        }),
      );
      return { label: c.label, spreadId: c.spreadId, imageHash: hash, verdict };
    } catch (error) {
      return { label: c.label, spreadId: c.spreadId, imageHash: hash, error: error instanceof Error ? error.message : String(error) };
    }
  });
  const sheet = readFileSync(join(dir, "contact.png"));
  const out: BookCritique = { critic: { provider: CRITIC.provider, model: CRITIC.id, version: CRITIC_VERSION }, spreads };
  try {
    const book = await criticCall(() =>
      critiqueBook(critic, {
        reader,
        story: project.config.storyText,
        artDirection: (project.screenplay ? getCursor(project.screenplay).content.notes : "") ?? "",
        contactSheet: { base64: sheet.toString("base64"), mimeType: "image/png" },
      }),
    );
    out.book = { ...book, imageHash: imageHash(sheet) };
  } catch (error) {
    out.bookError = error instanceof Error ? error.message : String(error);
  }
  writeFileSync(join(dir, "critic.json"), JSON.stringify(out, null, 1));
  return out;
}

async function contactSheetOnDisk(dir: string, title: string): Promise<void> {
  const captures = insideCaptures(dir);
  const items: Capture[] = captures.map((c) => ({ label: c.label, png: readFileSync(join(dir, "pages", c.file)), turnAfter: c.turnAfter }));
  writeFileSync(join(dir, "contact.png"), await contactSheet(items, { title }));
}

// ── Making a book ────────────────────────────────────────────────────────────

let spent = 0;

/** Every unfinished task's error, to errors.json beside the book. Returns the first, for the report. */
async function saveTaskErrors(dir: string, uid: string, jobId: string): Promise<string | null> {
  const unfinished = (await driver.taskResults(uid, jobId)).filter((t) => t.status !== "done");
  if (!unfinished.length) return null;
  const rows = unfinished.map((t) => ({ id: t.id, status: t.status, error: t.error ?? null }));
  writeFileSync(join(dir, "errors.json"), JSON.stringify(rows, null, 1));
  const e = rows.find((r) => r.error)?.error;
  const text = typeof e === "string" ? e : e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : e ? JSON.stringify(e) : null;
  return text ? `${unfinished.length} task(s) unfinished; ${text}` : `${unfinished.length} task(s) unfinished, status ${rows[0]!.status}`;
}

async function makeBook(
  story: BookStory,
  index: number,
  ctx: { user: driver.EvalUser; browser: import("puppeteer-core").Browser; styles: string[]; outDir: string; artStyles?: Map<string, string> },
): Promise<BookResult> {
  const dir = join(ctx.outDir, "books", story.name);
  rmSync(dir, { recursive: true, force: true }); // a resumed book starts clean
  mkdirSync(join(dir, "pages"), { recursive: true });
  mkdirSync(join(dir, "sheets"), { recursive: true });
  const say = (s: string) => log(`${story.name}: ${s}`);
  if (MAX_COST !== null && spent >= MAX_COST) return { story: story.name, ok: false, error: `skipped: the run reached --max-cost $${MAX_COST}` };
  const artStyle = ctx.artStyles?.get(story.name) ?? story.artStyleId ?? ctx.styles[index % ctx.styles.length]!;
  const started = Date.now();
  let bookJob: string | null = null;
  try {
    let project = await driver.writeBook(ctx.user, story, artStyle);
    bookJob = driver.bookJobId(project.id);
    say(`art style ${artStyle}, layout ${story.layoutId}`);
    project = await driver.runScreenplay(ctx.user, project, say);
    const { jobId, state } = await driver.runBook(ctx.user, project, say);
    const tasks = await driver.taskResults(ctx.user.uid, jobId);
    const failedTasks = tasks.filter((t) => t.status !== "done").length;
    await saveTaskErrors(dir, ctx.user.uid, jobId);
    if (state.status !== "done") say(`drawing ended ${state.status} with ${failedTasks} unfinished task(s)`);
    project = await driver.settleInStudio(ctx.browser, ctx.user, project.id, jobId, say);
    writeFileSync(join(dir, "project.json"), JSON.stringify(project, null, 1));

    for (const anchor of project.anchors ?? []) {
      const blob = anchor.versions ? getCursor(anchor.versions).content.blobId : null;
      const bytes = blob ? await driver.downloadBlob(ctx.user.uid, blob) : null;
      if (bytes) writeFileSync(join(dir, "sheets", `${anchor.id}.png`), bytes);
    }

    const images = await driver.renderEbook(ctx.user, project, say);
    const captures =
      labelCaptures(project, images.length) ??
      images.map((_, i) => ({ file: `${String(i).padStart(2, "0")}.jpg`, label: `image ${i + 1}`, spreadId: "", pageNumbers: [], turnAfter: false }));
    images.forEach((img, i) => writeFileSync(join(dir, "pages", captures[i]!.file), img));
    writeFileSync(join(dir, "captures.json"), JSON.stringify(captures, null, 1));
    await contactSheetOnDisk(dir, `${story.name} · ${artStyle} · ${story.layoutId}`);

    const usage = await driver.usageOf(ctx.user.uid, project.id);
    writeFileSync(join(dir, "usage.json"), JSON.stringify(usage, null, 1));
    const metrics = measureBook({ project, usage, costs, failedTasks, minutes: (Date.now() - started) / 60000 });
    writeFileSync(join(dir, "metrics.json"), JSON.stringify(metrics, null, 1));
    spent += metrics.costUsd ?? 0;
    say(`made: ${metrics.pages} pages, ${metrics.imageCalls} images, ${metrics.costUsd === null ? "cost unknown" : `$${metrics.costUsd.toFixed(2)}`}${metrics.unpricedCalls ? ` (+${metrics.unpricedCalls} unpriced calls)` : ""}, ${metrics.minutes.toFixed(1)} min`);

    const critique = CRITIC_ON ? await critiqueOnDisk(dir) : undefined;
    if (critique?.book) say(`critic: overall ${critique.book.overall.score}`);
    return { story: story.name, ok: true, artStyle, metrics, critique };
  } catch (error) {
    let message = error instanceof Error ? error.message : String(error);
    const first = bookJob ? await saveTaskErrors(dir, ctx.user.uid, bookJob).catch(() => null) : null;
    if (first) message += ` First task error: ${first}`;
    say(`FAILED ${message}`);
    return { story: story.name, ok: false, error: message, artStyle };
  }
}

// ── Summary and report ───────────────────────────────────────────────────────

interface Summary {
  runId: string;
  at: string;
  label: string;
  models: HistoryLine["models"];
  pipelineVersion: string;
  criticVersion: string;
  books: { story: string; ok: boolean; error?: string; artStyle?: string; metrics?: BookMetrics; critic?: Record<string, number> }[];
  critic: Record<string, number>;
  metrics: Record<string, number | null>;
  defectsPer10Pages: Record<string, number>;
  costUsd: number | null;
  minutes: number;
}

function criticMeans(c: BookCritique | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (!c) return out;
  for (const id of SPREAD_CRITERION_IDS) {
    const v = mean(c.spreads.flatMap((s) => (s.verdict ? [s.verdict[id].score] : [])));
    if (v !== null) out[`spread.${id}`] = v;
  }
  if (c.book) for (const id of BOOK_CRITERION_IDS) out[`book.${id}`] = c.book[id].score;
  return out;
}

const METRIC_KEYS: (keyof BookMetrics)[] = ["inkBelowTarget", "inkShadow", "inkScrim", "inkMinContrast", "sameFraming", "sameShot", "distinctShots", "failedTasks", "imageCalls", "costUsd", "minutes"];
const LOWER_IS_BETTER = new Set(["inkBelowTarget", "inkShadow", "inkScrim", "sameFraming", "sameShot", "failedTasks", "imageCalls", "costUsd", "minutes"]);

function summarise(runId: string, results: BookResult[], runConfig: Record<string, unknown>, minutes: number): Summary {
  const books = results.map((r) => ({ story: r.story, ok: r.ok, error: r.error, artStyle: r.artStyle, metrics: r.metrics, critic: criticMeans(r.critique) }));
  const critic: Record<string, number> = {};
  const keys = new Set(books.flatMap((b) => Object.keys(b.critic ?? {})));
  for (const k of keys) {
    const v = mean(books.flatMap((b) => (b.critic?.[k] !== undefined ? [b.critic[k]!] : [])));
    if (v !== null) critic[k] = v;
  }
  const metrics: Record<string, number | null> = {};
  for (const k of METRIC_KEYS) metrics[k] = mean(books.flatMap((b) => (typeof b.metrics?.[k] === "number" ? [b.metrics[k] as number] : [])));
  const pages = books.reduce((a, b) => a + (b.metrics?.pages ?? 0), 0);
  const defectCounts: Record<string, number> = {};
  for (const r of results) {
    for (const d of [...(r.critique?.spreads.flatMap((s) => s.verdict?.defects ?? []) ?? []), ...(r.critique?.book?.defects ?? [])]) {
      defectCounts[d.kind] = (defectCounts[d.kind] ?? 0) + 1;
    }
  }
  const defectsPer10Pages = Object.fromEntries(DEFECT_KINDS.filter((k) => defectCounts[k]).map((k) => [k, pages ? (defectCounts[k]! / pages) * 10 : 0]));
  const costed = books.filter((b) => typeof b.metrics?.costUsd === "number");
  return {
    runId,
    at: new Date().toISOString(),
    label: LABEL,
    models: {
      image: { ...IMAGE, params: { quality: QUALITY } },
      text: { provider: TEXT_PROVIDER, id: createDefaultModelConfig().slots.text[TEXT_PROVIDER].slow },
      ...(CRITIC_ON ? { critic: { ...CRITIC, params: { reasoning: "medium" } } } : {}),
    },
    pipelineVersion: pipelineVersion(runConfig),
    criticVersion: CRITIC_VERSION,
    books,
    critic,
    metrics,
    defectsPer10Pages,
    costUsd: costed.length ? costed.reduce((a, b) => a + (b.metrics!.costUsd ?? 0), 0) : null,
    minutes,
  };
}

function delta(key: string, now: number | null | undefined, then: number | null | undefined, lowerBetter: boolean): string {
  if (now === null || now === undefined || then === null || then === undefined) return "";
  if (Math.abs(now - then) < 0.05) return " | unchanged";
  const better = lowerBetter ? now < then : now > then;
  return ` | ${num(then)} → ${num(now)} ${better ? "better" : "worse"}`;
}

const METRIC_LABELS: Record<string, string> = {
  inkBelowTarget: "Text boxes below the 4.5:1 contrast target",
  inkShadow: "Text boxes that needed a shadow",
  inkScrim: "Text boxes that needed a plate",
  inkMinContrast: "Lowest text contrast in a book",
  sameFraming: "Neighbouring pages with the same subject framing",
  sameShot: "Neighbouring pages with the same planned shot",
  distinctShots: "Different shot sizes per book",
  failedTasks: "Unfinished drawing tasks per book",
  imageCalls: "Image calls per book",
  costUsd: "Cost per book (USD)",
  minutes: "Minutes per book",
};
const isShare = (k: string) => ["inkBelowTarget", "inkShadow", "inkScrim", "sameFraming", "sameShot"].includes(k);

function report(s: Summary, before?: Summary, calibration?: ReturnType<typeof agreement>): string {
  const out: string[] = [];
  out.push(`# Book evaluation — ${s.runId}`, "");
  out.push(`Pictures: ${s.models.image!.provider}/${s.models.image!.id} (sheets ${QUALITY.sheets}, pages ${QUALITY.pages}; covers not drawn). Text: ${s.models.text!.provider}/${s.models.text!.id}. Critic: ${s.models.critic ? `${s.models.critic.provider}/${s.models.critic.id}` : "off"} (version ${s.criticVersion}). Pipeline version ${s.pipelineVersion}.`);
  out.push(`${s.books.filter((b) => b.ok).length} of ${s.books.length} books made, ${s.costUsd === null ? "cost unknown" : `$${s.costUsd.toFixed(2)}`}, ${s.minutes.toFixed(0)} minutes.`, "");
  const uncal = new Set((calibration ?? []).filter((a) => a.uncalibrated).map((a) => a.criterion));
  out.push("## Critic (1–5)", "", before ? "| Criterion | Now | Before → now |\n| --- | --- | --- |" : "| Criterion | Score |\n| --- | --- |");
  for (const [k, v] of Object.entries(s.critic)) {
    const crit = k.split(".")[1]!;
    out.push(`| ${k}${uncal.has(crit) ? " (uncalibrated)" : ""} | ${num(v)}${before ? delta(k, v, before.critic[k], false) || " | —" : ""} |`);
  }
  out.push("", "## Measured", "", before ? "| Measure | Now | Before → now |\n| --- | --- | --- |" : "| Measure | Value |\n| --- | --- |");
  for (const k of METRIC_KEYS) {
    const v = s.metrics[k];
    out.push(`| ${METRIC_LABELS[k]} | ${isShare(k) ? pct(v) : num(v)}${before ? delta(k, v, before.metrics[k], LOWER_IS_BETTER.has(k)) || " | —" : ""} |`);
  }
  if (Object.keys(s.defectsPer10Pages).length) {
    out.push("", "## Defects the critic named (per 10 pages)", "");
    for (const [k, v] of Object.entries(s.defectsPer10Pages).sort((a, b) => b[1] - a[1])) out.push(`- ${k}: ${v.toFixed(1)}`);
  }
  if (calibration?.length) {
    out.push("", "## Agreement with the owner's ratings", "", "| Criterion | Pairs | Rank correlation | Critic minus owner |\n| --- | --- | --- | --- |");
    for (const a of calibration) out.push(`| ${a.criterion}${a.uncalibrated ? " (uncalibrated)" : ""} | ${a.pairs} | ${num(a.correlation)} | ${num(a.bias)} |`);
  }
  out.push("", "## Books");
  for (const b of s.books) {
    out.push("", `### ${b.story}${b.artStyle ? ` (${b.artStyle})` : ""}`, "");
    if (!b.ok) {
      out.push(`Failed: ${b.error}`);
      continue;
    }
    const m = b.metrics!;
    out.push(`${m.pages} pages, ${m.doubleSpreads} double spreads. ${m.inkBoxes ? `Text below target ${pct(m.inkBelowTarget)}` : "No words on the pictures"}, same framing ${pct(m.sameFraming)}, same shot ${pct(m.sameShot)}. ${m.imageCalls} image calls, ${m.costUsd === null ? "cost unknown" : `$${m.costUsd.toFixed(2)}`}, ${m.minutes.toFixed(1)} min.`);
    if (b.critic && Object.keys(b.critic).length) out.push("", `Critic: ${Object.entries(b.critic).map(([k, v]) => `${k} ${num(v)}`).join(", ")}.`);
    out.push("", `![contact sheet](books/${b.story}/contact.png)`);
  }
  return out.join("\n");
}

// ── Modes ────────────────────────────────────────────────────────────────────

function runDirs(): string[] {
  const root = join(here, "results");
  return existsSync(root) ? readdirSync(root).map((d) => join(root, d)) : [];
}

/** The critic's scores for every picture it has judged, by picture hash, from every run on disk. */
function criticScoresByHash(): Map<string, Record<string, number>> {
  const map = new Map<string, Record<string, number>>();
  for (const run of runDirs()) {
    const books = join(run, "books");
    if (!existsSync(books)) continue;
    for (const story of readdirSync(books)) {
      const file = join(books, story, "critic.json");
      if (!existsSync(file)) continue;
      const c = JSON.parse(readFileSync(file, "utf8")) as BookCritique;
      for (const s of c.spreads) if (s.verdict) map.set(s.imageHash, Object.fromEntries(SPREAD_CRITERION_IDS.map((id) => [id, s.verdict![id].score])));
      if (c.book) map.set(c.book.imageHash, Object.fromEntries(BOOK_CRITERION_IDS.map((id) => [id, c.book![id].score])));
    }
  }
  return map;
}

async function rateMode(dir: string): Promise<void> {
  const books = join(dir, "books");
  const spreads = [];
  const bookItems = [];
  for (const story of readdirSync(books)) {
    const bdir = join(books, story);
    if (!existsSync(join(bdir, "captures.json"))) continue;
    const captures = insideCaptures(bdir);
    const critique = existsSync(join(bdir, "critic.json")) ? (JSON.parse(readFileSync(join(bdir, "critic.json"), "utf8")) as BookCritique) : undefined;
    for (const c of captures) {
      spreads.push({ story, label: c.label, png: readFileSync(join(bdir, "pages", c.file)), verdict: critique?.spreads.find((s) => s.label === c.label)?.verdict });
    }
    bookItems.push({ story, contactSheet: readFileSync(join(bdir, "contact.png")), verdict: critique?.book });
  }
  const chosen = chooseSpreads(spreads, Number(option("spreads") ?? 20));
  const books3 = bookItems.slice(0, Number(option("books") ?? 3));
  const file = join(dir, "rate.html");
  writeFileSync(file, await ratingPage(dir.split("/").pop()!, chosen, books3));
  console.log(`Rating page: ${file}\nOpen it in a browser, rate, press "Export ratings", then: yarn eval:book --import-ratings <the downloaded file>`);
}

function importMode(file: string): void {
  const r = importRatings(resolve(file), LEDGER);
  console.log(`Took in ${r.spreads.length} spread and ${r.books.length} book ratings for ${r.runId}.`);
  const rows = agreement(readLedger(LEDGER), criticScoresByHash());
  for (const a of rows) console.log(`  ${a.criterion}: ${a.pairs} pairs, correlation ${num(a.correlation)}, critic minus owner ${num(a.bias)}${a.uncalibrated ? "  UNCALIBRATED" : ""}`);
}

async function pairsMode(a: string, b: string): Promise<void> {
  const critic = criticModel();
  const storiesA = new Set(readdirSync(join(a, "books")));
  const shared = readdirSync(join(b, "books")).filter((s) => storiesA.has(s) && existsSync(join(a, "books", s, "contact.png")) && existsSync(join(b, "books", s, "contact.png")));
  const verdicts = await pool(shared, 3, async (story) => {
    const project = JSON.parse(readFileSync(join(a, "books", story, "project.json"), "utf8")) as Project;
    const img = (dir: string) => ({ base64: readFileSync(join(dir, "books", story, "contact.png")).toString("base64"), mimeType: "image/png" });
    const verdict = await criticCall(() => comparePair(critic, { reader: readerOf(project), story: project.config.storyText, first: img(a), second: img(b), flip: Math.random() < 0.5 }));
    return { story, verdict };
  });
  const wins: Record<string, { A: number; B: number; tie: number }> = {};
  for (const { verdict } of verdicts) {
    for (const [k, v] of Object.entries(verdict as PairVerdict)) {
      wins[k] ??= { A: 0, B: 0, tie: 0 };
      wins[k]![v.winner]++;
    }
  }
  const out = [`# Pairwise: A = ${a.split("/").pop()}, B = ${b.split("/").pop()}`, "", "| Criterion | A wins | B wins | Ties |", "| --- | --- | --- | --- |"];
  for (const [k, w] of Object.entries(wins)) out.push(`| ${k} | ${w.A} | ${w.B} | ${w.tie} |`);
  for (const { story, verdict } of verdicts) {
    out.push("", `## ${story}`, "");
    for (const [k, v] of Object.entries(verdict as PairVerdict)) out.push(`- **${k}: ${v.winner}** — ${v.why}`);
  }
  const file = join(b, `pairs-vs-${a.split("/").pop()}.md`);
  writeFileSync(file, out.join("\n"));
  console.log(out.slice(0, 4 + Object.keys(wins).length).join("\n"));
  console.log(`\nReport: ${file}`);
}

async function rescoreMode(dir: string): Promise<void> {
  const books = join(dir, "books");
  const prior = JSON.parse(readFileSync(join(dir, "summary.json"), "utf8")) as Summary;
  const results: BookResult[] = await pool(readdirSync(books), CONCURRENCY, async (story) => {
    const bdir = join(books, story);
    if (!existsSync(join(bdir, "captures.json"))) return { story, ok: false, error: prior.books.find((b) => b.story === story)?.error ?? "not made" };
    const metrics = JSON.parse(readFileSync(join(bdir, "metrics.json"), "utf8")) as BookMetrics;
    const made = JSON.parse(readFileSync(join(bdir, "project.json"), "utf8")) as Project;
    await contactSheetOnDisk(bdir, `${story} · ${prior.books.find((b) => b.story === story)?.artStyle ?? ""} · ${made.config.layoutId}`);
    const kept = join(bdir, "critic.json");
    const critique = CRITIC_ON ? await critiqueOnDisk(bdir) : existsSync(kept) ? (JSON.parse(readFileSync(kept, "utf8")) as BookCritique) : undefined;
    log(`${story}: rescored`);
    return { story, ok: true, metrics, critique, artStyle: prior.books.find((b) => b.story === story)?.artStyle };
  });
  const summary = { ...summarise(prior.runId, results, {}, prior.minutes), pipelineVersion: prior.pipelineVersion, models: { ...prior.models, ...(CRITIC_ON ? { critic: { ...CRITIC, params: { reasoning: "medium" } } } : {}) } };
  writeFileSync(join(dir, "summary.json"), JSON.stringify(summary, null, 1));
  writeFileSync(join(dir, "report.md"), report(summary, undefined, agreement(readLedger(LEDGER), criticScoresByHash())));
  console.log(`Report: ${join(dir, "report.md")}`);
}

/** A book already made in an earlier part of the run, read back from disk. */
function bookOnDisk(outDir: string, prior: Summary["books"][number]): BookResult {
  const dir = join(outDir, "books", prior.story);
  const critic = join(dir, "critic.json");
  return {
    story: prior.story,
    ok: true,
    artStyle: prior.artStyle,
    metrics: JSON.parse(readFileSync(join(dir, "metrics.json"), "utf8")) as BookMetrics,
    critique: existsSync(critic) ? (JSON.parse(readFileSync(critic, "utf8")) as BookCritique) : undefined,
  };
}

/**
 * Makes the run's books. With `resumeDir`, makes only the books an earlier
 * attempt at that run did not finish, with its settings, and rewrites its
 * summary, report and history line.
 */
async function runMode(resumeDir?: string): Promise<void> {
  const prior = resumeDir ? (JSON.parse(readFileSync(join(resumeDir, "summary.json"), "utf8")) as Summary) : undefined;
  if (prior) {
    const image = prior.models.image!;
    IMAGE = { provider: image.provider as ProviderId, id: image.id };
    QUALITY = { ...QUALITY, ...((image.params?.quality ?? {}) as typeof QUALITY) };
    TEXT_PROVIDER = prior.models.text!.provider as ProviderId;
    CRITIC_ON = Boolean(prior.models.critic);
    if (prior.models.critic) CRITIC = { provider: prior.models.critic.provider as ProviderId, id: prior.models.critic.id };
    LABEL = prior.label;
  }
  const redo = prior ? new Set(prior.books.filter((b) => !b.ok).map((b) => b.story)) : null;
  const stories = redo ? STORIES.filter((s) => redo.has(s.name)) : cases.length ? STORIES.filter((s) => cases.includes(s.name)) : STORIES;
  if (prior && !stories.length) {
    console.log("Every book of that run was made; nothing to resume.");
    return;
  }
  if (!stories.length) throw new Error(`No story called ${cases.join(", ")}. Choose from: ${STORIES.map((s) => s.name).join(", ")}.`);
  if (CRITIC_ON) apiKey(CRITIC.provider, here); // fail now, not after an hour of drawing

  const started = Date.now();
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  const runId = prior?.runId ?? `${stamp}-${LABEL}`;
  const outDir = resumeDir ?? join(here, "results", runId);
  mkdirSync(outDir, { recursive: true });

  driver.connect();
  await driver.checkStack();
  await driver.seedConfig({ textProvider: TEXT_PROVIDER, image: IMAGE, quality: QUALITY });
  const runConfig = await driver.readRunConfig();
  if (prior && pipelineVersion(runConfig) !== prior.pipelineVersion) {
    throw new Error(
      `The pipeline changed since ${runId} was made (version ${prior.pipelineVersion}, now ${pipelineVersion(runConfig)}): its books would not be comparable. Start a new run instead.`,
    );
  }
  const styles = normalizeArtStylesConfig(runConfig["appConfig/artStyles"])
    .styles.filter((s) => s.enabled)
    .sort((a, b) => a.order - b.order)
    .map((s) => s.id);
  const artStyles = new Map((prior?.books ?? []).flatMap((b) => (b.artStyle ? [[b.story, b.artStyle] as [string, string]] : [])));
  const user = await driver.createEvalUser(`${runId}${prior ? `r${Date.now().toString(36)}` : ""}`.replace(/[^a-z0-9]/gi, ""));
  log(`${prior ? "resuming" : "run"} ${runId}: ${stories.length} book(s), pictures ${IMAGE.provider}/${IMAGE.id}, critic ${CRITIC_ON ? `${CRITIC.provider}/${CRITIC.id}` : "off"}`);

  const browser = await driver.launchChrome();
  let made: BookResult[];
  try {
    await driver.signIn(browser, user);
    made = await pool(stories, CONCURRENCY, (story) => makeBook(story, STORIES.indexOf(story), { user, browser, styles, outDir, artStyles }));
  } finally {
    await browser.close();
  }
  // In the story set's order, whichever attempt made each book.
  const results = prior
    ? prior.books.map((b) => made.find((m) => m.story === b.story) ?? bookOnDisk(outDir, b))
    : made;

  const summary = summarise(runId, results, runConfig, (prior?.minutes ?? 0) + (Date.now() - started) / 60000);
  writeFileSync(join(outDir, "summary.json"), JSON.stringify(summary, null, 1));
  const before = option("compare") ? (JSON.parse(readFileSync(resolve(option("compare")!), "utf8")) as Summary) : undefined;
  const calibration = agreement(readLedger(LEDGER), criticScoresByHash());
  writeFileSync(join(outDir, "report.md"), report(summary, before, calibration));

  const git = gitState(here);
  const priorNote = prior ? readHistoryNote(runId) : undefined;
  replaceHistory(HISTORY, {
    runId,
    at: summary.at,
    label: LABEL,
    commit: git.commit,
    dirty: git.dirty,
    pipelineVersion: summary.pipelineVersion,
    criticVersion: summary.criticVersion,
    stories: results.map((r) => r.story),
    models: summary.models,
    critic: summary.critic,
    metrics: summary.metrics,
    defectsPer10Pages: summary.defectsPer10Pages,
    costUsd: summary.costUsd,
    minutes: summary.minutes,
    calibration: calibration.map(({ criterion, correlation, pairs, uncalibrated }) => ({ criterion, correlation, pairs, uncalibrated })),
    ...((option("note") ?? priorNote) ? { note: option("note") ?? priorNote } : {}),
  });
  console.log(`\nReport: ${join(outDir, "report.md")}`);
  if (results.some((r) => !r.ok)) {
    console.log(`Not every book was made. To make only the missing ones: yarn eval:book --resume ${outDir}`);
    process.exitCode = 1;
  }
}

function readHistoryNote(runId: string): string | undefined {
  return readHistory(HISTORY).find((l) => l.runId === runId)?.note;
}

// ── Main ─────────────────────────────────────────────────────────────────────

try {
  if (option("rate")) await rateMode(resolve(option("rate")!));
  else if (option("import-ratings")) importMode(option("import-ratings")!);
  else if (option("compare-pairs")) {
    const at = args.indexOf("--compare-pairs");
    await pairsMode(resolve(args[at + 1]!), resolve(args[at + 2]!));
  } else if (option("rescore")) await rescoreMode(resolve(option("rescore")!));
  else if (option("resume")) await runMode(resolve(option("resume")!));
  else await runMode();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
process.exit(process.exitCode ?? 0);
