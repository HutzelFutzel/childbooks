/* eslint-disable no-console */
/**
 * Page-plan evaluation. NOT part of CI: it calls the real models.
 *
 *   yarn eval:screenplay                          every test book, 2 plans each, judged
 *   yarn eval:screenplay --case grandma-cat       one book
 *   yarn eval:screenplay --runs 3                 plans per book (plans vary from run to run)
 *   yarn eval:screenplay --no-judge               code checks only (cheaper)
 *   yarn eval:screenplay --rescore <run dir>      score saved plans again, generating nothing
 *   yarn eval:screenplay --compare <summary.json> print the change against an earlier run
 *   yarn eval:screenplay --label prompt-v2        name the run's folder
 *
 * The plan is written the way the worker writes it: the shipped prompts, the
 * model production binds the screenplay to (OpenAI, slow slot; --provider google
 * for the shipped default) with its reasoning level, the review and the line ties. Admin prompt overrides saved in the dashboard are
 * not read, so a run measures the code in this checkout.
 *
 * The judge runs on another provider's model (OpenAI by default), so a model
 * never grades its own plans. Keys come from GOOGLE_API_KEY / OPENAI_API_KEY or
 * functions/.env.local (this checkout's, or the main checkout's).
 *
 * Results go to scripts/screenplay-eval/results/<time>-<label>/: every plan as
 * JSON, summary.json and report.md.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setProviderHttp } from "../../books-frontend/src/core/providers/httpContext";
import { applyTextParams } from "../../books-frontend/src/core/providers/textParams";
import { getTextProvider } from "../../books-frontend/src/core/providers";
import { generateScreenplay, pagePlanInput } from "../../books-frontend/src/core/pipeline/screenplay";
import { inspectScreenplay, wordlessAllowance } from "../../books-frontend/src/core/pipeline/screenplayCheck";
import { resolveAudienceProfile } from "../../books-frontend/src/core/config/audience";
import { getBookLanguage } from "../../books-frontend/src/core/config/bookLanguages";
import { createDefaultModelConfig, DEFAULT_TEXT_PARAMS, type TextCallParams } from "../../books-frontend/src/core/config/modelConfig";
import type { ProviderId } from "../../books-frontend/src/core/config/options";
import { createDefaultConfig, type BookConfig, type ScreenplayDoc } from "../../books-frontend/src/core/types";
import { FIXTURES, type Fixture } from "./fixtures";
import { measurePlan, type PlanMetrics } from "./metrics";
import { CRITERION_IDS, judgePlan, type CriterionId, type JudgeVerdict } from "./judge";

// The bundle runs from screenplay-eval/.build; results and keys are found from screenplay-eval itself.
const built = dirname(fileURLToPath(import.meta.url));
const here = built.endsWith(".build") ? dirname(built) : built;
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : undefined;
};

const RUNS = Math.max(1, Number(option("runs") ?? 2));
const JUDGE = !flag("no-judge");
const REVIEW = !flag("no-review");
const ONLY = option("case");
const LABEL = (option("label") ?? "run").replace(/[^a-z0-9-]+/gi, "-");
const RESCORE = option("rescore");
const COMPARE = option("compare");
const CONCURRENCY = Math.max(1, Number(option("concurrency") ?? 4));

const modelConfig = createDefaultModelConfig();
const binding = modelConfig.textBindings.screenplay;
// Production binds the screenplay to OpenAI (an admin setting); the shipped default is Google.
const PLAN_PROVIDER = (option("provider") ?? "openai") as ProviderId;
const PLAN_MODEL = option("model") ?? modelConfig.slots.text[PLAN_PROVIDER][binding.speed];
const JUDGE_PROVIDER = (option("judge-provider") ?? (PLAN_PROVIDER === "openai" ? "google" : "openai")) as ProviderId;
const JUDGE_MODEL = option("judge-model") ?? modelConfig.slots.text[JUDGE_PROVIDER].slow;
const PLAN_PARAMS: TextCallParams = DEFAULT_TEXT_PARAMS.screenplay ?? {};
const JUDGE_PARAMS: TextCallParams = { reasoning: "medium" };

// ── Keys and HTTP ────────────────────────────────────────────────────────────

function envFiles(): string[] {
  const files = [join(here, "..", "..", "functions", ".env.local")];
  const common = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: here, encoding: "utf8" });
  if (common.status === 0) files.push(join(dirname(common.stdout.trim()), "functions", ".env.local"));
  return files;
}

function apiKey(provider: ProviderId): string {
  const name = provider === "google" ? "GOOGLE_API_KEY" : "OPENAI_API_KEY";
  if (process.env[name]) return process.env[name]!;
  for (const file of envFiles()) {
    if (!existsSync(file)) continue;
    const line = readFileSync(file, "utf8").split("\n").find((l) => l.startsWith(`${name}=`));
    const value = line?.slice(name.length + 1).trim().replace(/^["']|["']$/g, "");
    if (value) return value;
  }
  throw new Error(`Set ${name}, or put it in functions/.env.local.`);
}

const UPSTREAM: Record<ProviderId, string> = {
  openai: "https://api.openai.com",
  google: "https://generativelanguage.googleapis.com",
};

/** The parameters of the call being made: the plan's or the judge's. */
interface CallContext {
  provider: ProviderId;
  params: TextCallParams;
  calls: number;
  /** One line per Gemini call: its token budget, what thinking used, and why it stopped. */
  log: string[];
}
const callParams = new AsyncLocalStorage<CallContext>();

// The pipeline's own warnings (a skipped re-cut, slow ties) go into the plan's log too.
const warn = console.warn.bind(console);
console.warn = (...args: unknown[]) => {
  const ctx = callParams.getStore();
  if (ctx) ctx.log.push(args.map(String).join(" ").slice(0, 400));
  else warn(...args);
};

/** Record how a Gemini call ended, so an answer cut off by its token budget shows in the report. */
function noteGeminiCall(ctx: CallContext, body: string, response: Response): void {
  let budget: unknown = "?";
  try {
    budget = (JSON.parse(body) as { generationConfig?: { maxOutputTokens?: number } }).generationConfig?.maxOutputTokens ?? "none";
  } catch {
    /* not JSON */
  }
  void response
    .json()
    .then((json: { candidates?: { finishReason?: string }[]; usageMetadata?: { thoughtsTokenCount?: number; candidatesTokenCount?: number } }) => {
      const u = json.usageMetadata ?? {};
      ctx.log.push(`budget ${budget}, thinking ${u.thoughtsTokenCount ?? 0}, answer ${u.candidatesTokenCount ?? 0}, stop ${json.candidates?.[0]?.finishReason ?? "?"}`);
    })
    .catch(() => ctx.log.push(`budget ${budget}, unreadable response`));
}

setProviderHttp({
  baseUrl: (provider) => UPSTREAM[provider],
  fetch: async (url, init) => {
    const ctx = callParams.getStore();
    if (ctx) ctx.calls++;
    const body = ctx && typeof init?.body === "string" ? applyTextParams(ctx.provider, url, init.body, ctx.params) : init?.body;
    const response = await fetch(url, { ...init, body });
    if (ctx && url.includes(":generateContent")) noteGeminiCall(ctx, typeof body === "string" ? body : "", response.clone());
    // What the story reader found (ties and turns), so a missed reveal can be traced.
    if (ctx && typeof body === "string" && body.includes('"screenplayTies"')) {
      void response
        .clone()
        .text()
        .then((text) => ctx.log.push(`ties answer: ${text.replace(/\s+/g, " ").slice(0, 4000)}`))
        .catch(() => undefined);
    }
    return response;
  },
});

// ── One plan ─────────────────────────────────────────────────────────────────

interface PlanResult {
  fixture: string;
  run: number;
  ok: boolean;
  error?: string;
  seconds?: number;
  calls?: number;
  callLog?: string[];
  doc?: ScreenplayDoc;
  metrics?: PlanMetrics;
  verdict?: JudgeVerdict;
  judgeError?: string;
}

function configFor(fixture: Fixture): BookConfig {
  return {
    ...createDefaultConfig(fixture.config.contentLocale ?? "en-US"),
    ...fixture.config,
    textModel: { provider: PLAN_PROVIDER, id: PLAN_MODEL },
  };
}

function measure(fixture: Fixture, doc: ScreenplayDoc): PlanMetrics {
  const config = configFor(fixture);
  const { story, exact } = pagePlanInput(config);
  const check = inspectScreenplay({
    doc,
    anchors: fixture.anchors,
    story,
    exact,
    checkText: true,
    profile: resolveAudienceProfile(config.ageRangeId),
    wordFactor: getBookLanguage(config.contentLocale).wordCountFactor,
    names: [],
    wordlessAllowed: wordlessAllowance(doc.spreads.length, { exact, independent: config.readingModeId === "independent" }),
  });
  return measurePlan({ doc, anchors: fixture.anchors, config, expect: fixture.expect, problems: check.problems });
}

async function judge(fixture: Fixture, doc: ScreenplayDoc): Promise<JudgeVerdict> {
  const config = configFor(fixture);
  const profile = resolveAudienceProfile(config.ageRangeId);
  return callParams.run({ provider: JUDGE_PROVIDER, params: JUDGE_PARAMS, calls: 0, log: [] }, () =>
    judgePlan({
      provider: getTextProvider(JUDGE_PROVIDER),
      creds: { apiKey: apiKey(JUDGE_PROVIDER) },
      model: JUDGE_MODEL,
      doc,
      anchors: fixture.anchors,
      config,
      readerLabel: `${profile.label ?? config.ageRangeId} (${config.ageRangeId})`,
    }),
  );
}

async function planOnce(fixture: Fixture, run: number): Promise<PlanResult> {
  const config = configFor(fixture);
  const startedAt = Date.now();
  const ctx: CallContext = { provider: PLAN_PROVIDER, params: PLAN_PARAMS, calls: 0, log: [] };
  try {
    const doc = await callParams.run(ctx, () =>
      generateScreenplay({
        config,
        anchors: fixture.anchors,
        creds: { apiKey: apiKey(PLAN_PROVIDER) },
        model: PLAN_MODEL,
        review: REVIEW,
        findTies: true,
      }),
    );
    return { fixture: fixture.name, run, ok: true, seconds: (Date.now() - startedAt) / 1000, calls: ctx.calls, callLog: ctx.log, doc };
  } catch (error) {
    const details = (error as { details?: unknown })?.details;
    const message = error instanceof Error ? error.message : String(error);
    return { fixture: fixture.name, run, ok: false, error: details ? `${message}: ${String(details).slice(0, 600)}` : message, seconds: (Date.now() - startedAt) / 1000, calls: ctx.calls, callLog: ctx.log };
  }
}

async function score(fixture: Fixture, result: PlanResult): Promise<PlanResult> {
  if (!result.doc) return result;
  try {
    result.metrics = measure(fixture, result.doc);
  } catch (error) {
    // A plan the checks cannot read counts as failed, and the other plans still run.
    return { ...result, ok: false, error: `scoring failed: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (JUDGE) {
    try {
      result.verdict = await judge(fixture, result.doc);
    } catch (error) {
      result.judgeError = error instanceof Error ? error.message : String(error);
    }
  }
  return result;
}

async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!);
      }
    }),
  );
  return out;
}

// ── Summary ──────────────────────────────────────────────────────────────────

interface Rates {
  plans: number;
  failedPlans: number;
  wordsKept: number;
  hiddenDrawn: number | null;
  hiddenInPrompt: number | null;
  presentMissing: number | null;
  revealsBehindTurn: number | null;
  bigMomentRoom: number | null;
  sameShotAsNeighbour: number | null;
  distinctShotSizes: number | null;
  sidePages: number | null;
  cluesFacing: number | null;
  judge: Partial<Record<CriterionId, number>>;
  judged: number;
}

const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : null);
const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

function summarise(results: PlanResult[]): Rates {
  const measured = results.filter((r) => r.metrics);
  const m = measured.map((r) => r.metrics!);
  const sum = (pick: (x: PlanMetrics) => number) => m.reduce((a, x) => a + pick(x), 0);
  const judged = results.filter((r) => r.verdict);
  const judge: Rates["judge"] = {};
  for (const id of CRITERION_IDS) {
    const value = mean(judged.map((r) => r.verdict![id].score));
    if (value !== null) judge[id] = value;
  }
  return {
    plans: results.length,
    failedPlans: results.filter((r) => !r.ok).length,
    wordsKept: m.length ? m.filter((x) => x.wordsKept).length / m.length : 0,
    hiddenDrawn: ratio(sum((x) => x.cast.absentDrawn), sum((x) => x.cast.absentChecks)),
    hiddenInPrompt: ratio(sum((x) => x.cast.absentInPrompt), sum((x) => x.cast.absentChecks)),
    presentMissing: ratio(sum((x) => x.cast.presentMissing), sum((x) => x.cast.presentChecks)),
    revealsBehindTurn: ratio(sum((x) => x.turns.behindTurn), sum((x) => x.turns.reveals)),
    bigMomentRoom: mean(m.flatMap((x) => (x.bigMoment.room === null ? [] : [x.bigMoment.room]))),
    sameShotAsNeighbour: mean(m.map((x) => x.shots.sameAsNeighbour)),
    distinctShotSizes: mean(m.map((x) => x.shots.distinctSizes)),
    sidePages: mean(m.map((x) => x.sidePages ?? 0)),
    cluesFacing: ratio(sum((x) => x.clues?.facing ?? 0), sum((x) => x.clues?.count ?? 0)),
    judge,
    judged: judged.length,
  };
}

/** Which way is better for each number: the report marks a change as better or worse. */
const HIGHER_IS_BETTER: Record<string, boolean> = {
  wordsKept: true,
  hiddenDrawn: false,
  hiddenInPrompt: false,
  presentMissing: false,
  revealsBehindTurn: true,
  bigMomentRoom: true,
  sameShotAsNeighbour: false,
  distinctShotSizes: true,
  sidePages: true,
  cluesFacing: false,
};

const LABELS: Record<string, string> = {
  wordsKept: "Plans that keep the author's words",
  hiddenDrawn: "Hidden characters drawn anyway",
  hiddenInPrompt: "Hidden characters named in the image prompt",
  presentMissing: "Characters missing where the words put them",
  revealsBehindTurn: "Reveals behind a page turn",
  bigMomentRoom: "Room for the high point (0–1)",
  sameShotAsNeighbour: "Neighbouring pages with the same shot size",
  distinctShotSizes: "Different shot sizes per book",
  sidePages: "Pages showing the side story",
  cluesFacing: "Clues facing the page that finds them",
};

const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${Math.round(v * 100)}%`);
const num = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toFixed(2));
const show = (key: string, v: number | null | undefined) => (key === "bigMomentRoom" || key === "distinctShotSizes" ? num(v) : pct(v));

function headlineRows(rates: Rates, before?: Rates): string[] {
  const rows: string[] = [];
  for (const key of Object.keys(LABELS)) {
    const now = rates[key as keyof Rates] as number | null;
    let change = "";
    if (before) {
      const then = before[key as keyof Rates] as number | null;
      if (now !== null && then !== null && now !== then) {
        const better = now > then === HIGHER_IS_BETTER[key];
        change = ` | ${show(key, then)} → ${show(key, now)} ${better ? "better" : "worse"}`;
      } else change = " | unchanged";
    }
    rows.push(`| ${LABELS[key]} | ${show(key, now)}${change} |`);
  }
  for (const id of CRITERION_IDS) {
    const now = rates.judge[id];
    let change = "";
    if (before) {
      const then = before.judge[id];
      change = now !== undefined && then !== undefined && Math.abs(now - then) >= 0.05 ? ` | ${num(then)} → ${num(now)} ${now > then ? "better" : "worse"}` : " | unchanged";
    }
    rows.push(`| Judge: ${id} (1–5) | ${num(now)}${change} |`);
  }
  return rows;
}

function report(results: PlanResult[], all: Rates, byFixture: Record<string, Rates>, before?: { all: Rates; byFixture: Record<string, Rates> }): string {
  const out: string[] = [];
  out.push(`# Page-plan evaluation — ${new Date().toISOString().slice(0, 16).replace("T", " ")}`);
  out.push("");
  out.push(`Plans: ${PLAN_PROVIDER}/${PLAN_MODEL} (reasoning ${PLAN_PARAMS.reasoning ?? "default"}${REVIEW ? ", with review" : ", no review"}). Judge: ${JUDGE ? `${JUDGE_PROVIDER}/${JUDGE_MODEL}` : "off"}. ${RUNS} plan(s) per book.`);
  out.push("");
  out.push("## All books");
  out.push("");
  out.push(before ? "| Measure | Now | Before → now |\n| --- | --- | --- |" : "| Measure | Value |\n| --- | --- |");
  out.push(...headlineRows(all, before?.all));
  for (const fixture of FIXTURES.filter((f) => byFixture[f.name])) {
    const rates = byFixture[fixture.name]!;
    out.push("");
    out.push(`## ${fixture.name}`);
    out.push("");
    out.push(fixture.about);
    out.push("");
    out.push(before?.byFixture[fixture.name] ? "| Measure | Now | Before → now |\n| --- | --- | --- |" : "| Measure | Value |\n| --- | --- |");
    out.push(...headlineRows(rates, before?.byFixture[fixture.name]));
    for (const r of results.filter((x) => x.fixture === fixture.name)) {
      out.push("");
      out.push(`### Plan ${r.run}${r.seconds ? ` (${r.seconds.toFixed(0)}s, ${r.calls ?? "?"} calls)` : ""}`);
      if (!r.ok) {
        out.push(`Failed: ${r.error}`);
        if (r.callLog?.length) out.push(`\nCalls:\n${r.callLog.map((c) => `- ${c}`).join("\n")}`);
        continue;
      }
      const m = r.metrics!;
      out.push("");
      out.push(`${m.pages} pages (target ${m.pageTarget ?? "none"}), ${m.spreads} double spreads, ${m.wordless} wordless. Shots: ${m.shots.sequence}. High point: ${m.bigMoment.detail}.`);
      const problems = Object.entries(m.problems).map(([code, n]) => `${code} ×${n}`);
      if (problems.length) out.push(`Pipeline check still reports: ${problems.join(", ")}.`);
      const failures = [...m.cast.failures, ...m.turns.failures];
      if (failures.length) out.push(`\n${failures.map((f) => `- ${f}`).join("\n")}`);
      if (m.unmatched.length) out.push(`\nSnippets not found on any page: ${[...new Set(m.unmatched)].map((s) => `"${s}"`).join(", ")}.`);
      if (r.verdict) {
        out.push("");
        out.push(`Judge: ${CRITERION_IDS.map((id) => `${id} ${r.verdict![id].score}`).join(", ")}.`);
        out.push("");
        for (const id of CRITERION_IDS) out.push(`- **${id} ${r.verdict[id].score}**: ${r.verdict[id].evidence}`);
        out.push(`\nThe judge's top fixes:\n${r.verdict.topFixes.map((f, i) => `${i + 1}. ${f}`).join("\n")}`);
      } else if (r.judgeError) out.push(`\nJudge failed: ${r.judgeError}`);
    }
  }
  return out.join("\n");
}

// ── Main ─────────────────────────────────────────────────────────────────────

const fixtures = FIXTURES.filter((f) => !ONLY || f.name === ONLY);
if (fixtures.length === 0) {
  console.error(`No test book called "${ONLY}". Choose from: ${FIXTURES.map((f) => f.name).join(", ")}.`);
  process.exit(2);
}

const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
const outDir = join(here, "results", `${stamp}-${LABEL}`);
mkdirSync(join(outDir, "plans"), { recursive: true });

let results: PlanResult[];
if (RESCORE) {
  const from = join(resolve(RESCORE), "plans");
  console.log(`Scoring the saved plans in ${from} again${JUDGE ? ", with the judge" : ""}.`);
  const saved = readdirSync(from)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(from, f), "utf8")) as PlanResult)
    .filter((r) => fixtures.some((f) => f.name === r.fixture));
  results = await pool(saved, CONCURRENCY, (r) => {
    const fixture = fixtures.find((f) => f.name === r.fixture)!;
    return score(fixture, { ...r, metrics: undefined, verdict: undefined, judgeError: undefined });
  });
} else {
  console.log(`Writing ${fixtures.length * RUNS} plans with ${PLAN_PROVIDER}/${PLAN_MODEL}${JUDGE ? `, judged by ${JUDGE_PROVIDER}/${JUDGE_MODEL}` : ""}.`);
  const jobs = fixtures.flatMap((fixture) => Array.from({ length: RUNS }, (_, i) => ({ fixture, run: i + 1 })));
  results = await pool(jobs, CONCURRENCY, async ({ fixture, run }) => {
    const planned = await planOnce(fixture, run);
    const scored = await score(fixture, planned);
    console.log(
      `  ${fixture.name} #${run}: ${scored.ok ? `${scored.metrics!.pages} pages in ${scored.seconds!.toFixed(0)}s${scored.verdict ? `, judged overall ${scored.verdict.overall.score}` : ""}` : `FAILED ${scored.error}`}`,
    );
    return scored;
  });
}

for (const r of results) writeFileSync(join(outDir, "plans", `${r.fixture}-${r.run}.json`), JSON.stringify(r, null, 1));

const all = summarise(results);
const byFixture = Object.fromEntries(fixtures.map((f) => [f.name, summarise(results.filter((r) => r.fixture === f.name))]));
const before = COMPARE ? (JSON.parse(readFileSync(resolve(COMPARE), "utf8")) as { all: Rates; byFixture: Record<string, Rates> }) : undefined;
const summary = {
  at: new Date().toISOString(),
  label: LABEL,
  plan: { provider: PLAN_PROVIDER, model: PLAN_MODEL, params: PLAN_PARAMS, review: REVIEW },
  judge: JUDGE ? { provider: JUDGE_PROVIDER, model: JUDGE_MODEL } : null,
  runs: RUNS,
  all,
  byFixture,
};
writeFileSync(join(outDir, "summary.json"), JSON.stringify(summary, null, 1));
const markdown = report(results, all, byFixture, before);
writeFileSync(join(outDir, "report.md"), markdown);

console.log(`\n${headlineRows(all, before?.all).join("\n")}`);
console.log(`\nReport: ${join(outDir, "report.md")}`);
process.exit(all.failedPlans > 0 ? 1 : 0);
