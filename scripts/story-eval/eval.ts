/* eslint-disable no-console */
/**
 * Story evaluation. NOT part of CI: it calls the real models.
 *
 *   yarn eval:story                           every test brief, 3 stories each, judged
 *   yarn eval:story --case rhyme-two,mystery-six  some briefs
 *   yarn eval:story --runs 5                  stories per brief (sameness needs at least 2)
 *   yarn eval:story --no-judge                code measures only (cheaper)
 *   yarn eval:story --provider openai         the writer's provider (default: the storyDraft binding's)
 *   yarn eval:story --model <id>              an exact writer model (default: the binding's slot)
 *   yarn eval:story --reasoning low           the writer's reasoning (default: the shipped storyDraft params)
 *   yarn eval:story --verse-reasoning medium  the rhyming writer's reasoning (default: the shipped storyDraftVerse params)
 *   yarn eval:story --no-fix                  repair a missed rule by writing the whole draft again, not in place
 *   yarn eval:story --no-light                polish board books at full reasoning
 *   yarn eval:story --judge-provider google   the judge's provider (default: the other one)
 *   yarn eval:story --judge-model <id>        the judge's model (default: that provider's slow slot)
 *   yarn eval:story --rescore <run dir>       score saved stories again, writing nothing
 *   yarn eval:story --compare <summary.json>  print the change against an earlier run
 *   yarn eval:story --label prompt-v2         name the run's folder
 *   yarn eval:story --no-review               skip the age-fit review after the draft
 *   yarn eval:story --no-line-edit            skip the line edit after the draft
 *   yarn eval:story --line-edit-model <id>    an exact line-edit model (default: the storyLineEdit binding's)
 *   yarn eval:story --no-examples             write without example passages
 *   yarn eval:story --no-premise              write without pitching a premise first
 *   yarn eval:story --no-verse                skip the verse editor on rhyming drafts
 *   yarn eval:story --verse-model <id>        an exact verse-editor model (default: the storyVerse binding's)
 *   yarn eval:story --no-critique             skip the editor's critique (and its revision)
 *   yarn eval:story --critique-model <id>     an exact critique model (default: the storyCritique binding's)
 *   yarn eval:story --premise-model <id>      an exact premise model (default: the storyPremise binding's)
 *   yarn eval:story --voice <id>              one storyteller voice for every brief (default: the parent's or a random one)
 *   yarn eval:story --review-model <id>       an exact review model (default: the storyReview binding's)
 *
 * Stories are written the way the app writes them: `generateStoryDraft` with
 * the shipped prompts and age bands, including its repair pass and the
 * age-fit review (on the writer's provider, so one key is enough). Admin prompt
 * overrides saved in the dashboard are not read, so a run measures the code in
 * this checkout. Keys come from GOOGLE_API_KEY / OPENAI_API_KEY or
 * functions/.env.local (this checkout's, or the main checkout's). Behind an
 * HTTPS proxy, run with NODE_USE_ENV_PROXY=1 (Node's fetch ignores HTTPS_PROXY).
 *
 * Results go to scripts/story-eval/results/<time>-<label>/: every story as
 * JSON, summary.json and report.md. Each story records how long the parent
 * waits for the first words and for the finished draft, so a model choice can
 * be weighed as quality against wait.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { baseLanguage } from "../../books-frontend/src/core/languages";
import { commonWordSet, type CommonWords } from "../../books-frontend/src/core/story/wordLevel";
import { setProviderHttp } from "../../books-frontend/src/core/providers/httpContext";
import { applyTextParams } from "../../books-frontend/src/core/providers/textParams";
import { getTextProvider } from "../../books-frontend/src/core/providers";
import { generateStoryDraft } from "../../books-frontend/src/core/pipeline/storyDraft";
import type { StoryCritique } from "../../books-frontend/src/core/pipeline/storyCritique";
import { dictionary as cmuDictionary } from "cmu-pronouncing-dictionary";
import { checkVerse, cmuPronouncer } from "../../books-frontend/src/core/story/verse";
import { createStoryTimer, type StoryTimeline } from "../../books-frontend/src/core/analytics/storyPipeline";
import type { PolishSummary } from "../../books-frontend/src/core/pipeline/storySteps";
import { buildStoryDraftPrompt, wantsVerse } from "../../books-frontend/src/core/prompts/story";
import { isShortBook, lightPolishParams } from "../../books-frontend/src/core/pipeline/storyPace";
import { resolveAudienceProfile } from "../../books-frontend/src/core/config/audience";
import { getBookLanguage } from "../../books-frontend/src/core/config/bookLanguages";
import {
  createDefaultModelConfig,
  DEFAULT_TEXT_PARAMS,
  type TextCallParams,
} from "../../books-frontend/src/core/config/modelConfig";
import type { ProviderId } from "../../books-frontend/src/core/config/options";
import { createDefaultConfig, type BookConfig, type StoryPremise } from "../../books-frontend/src/core/types";
import { FIXTURES, type StoryFixture } from "./fixtures";
import { exampleEcho, measureStory, sameBriefOverlap, sharedPhrases, type StoryMetrics } from "./metrics";
import { CRITERION_IDS, judgeStory, judgeVariety, type CriterionId, type JudgeVerdict, type VarietyVerdict } from "./judge";

// The bundle runs from story-eval/.build; results and keys are found from story-eval itself.
const built = dirname(fileURLToPath(import.meta.url));

// The rare-word lists the app reads (functions/src/commonWords.ts), read the same way here.
const commonWordCache = new Map<string, CommonWords | null>();
function commonWordsFor(locale: string | null | undefined): CommonWords | null {
  const language = baseLanguage(locale);
  if (!commonWordCache.has(language)) {
    const file = resolve(built, "../../functions/data/common-words", `${language}.txt.gz`);
    commonWordCache.set(language, existsSync(file) ? commonWordSet(gunzipSync(readFileSync(file)).toString("utf8").split("\n")) : null);
  }
  return commonWordCache.get(language) ?? null;
}
const here = built.endsWith(".build") ? dirname(built) : built;
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : undefined;
};

const RUNS = Math.max(1, Number(option("runs") ?? 3));
const JUDGE = !flag("no-judge");
const ONLY = option("case");
const LABEL = (option("label") ?? "run").replace(/[^a-z0-9-]+/gi, "-");
const RESCORE = option("rescore");
const COMPARE = option("compare");
const CONCURRENCY = Math.max(1, Number(option("concurrency") ?? 4));

const modelConfig = createDefaultModelConfig();
const binding = modelConfig.textBindings.storyDraft;
const WRITER_PROVIDER = (option("provider") ?? binding.provider) as ProviderId;
const WRITER_MODEL =
  option("model") ??
  (WRITER_PROVIDER === binding.provider && binding.model ? binding.model : modelConfig.slots.text[WRITER_PROVIDER][binding.speed]);
const WRITER_PARAMS: TextCallParams = {
  ...(DEFAULT_TEXT_PARAMS.storyDraft ?? {}),
  ...(option("reasoning") ? { reasoning: option("reasoning") as TextCallParams["reasoning"] } : {}),
};
const VERSE_WRITER_PARAMS: TextCallParams = {
  ...(DEFAULT_TEXT_PARAMS.storyDraftVerse ?? DEFAULT_TEXT_PARAMS.storyDraft ?? {}),
  ...(option("verse-reasoning") ? { reasoning: option("verse-reasoning") as TextCallParams["reasoning"] } : {}),
};
const FIX = !flag("no-fix");
const LIGHT = !flag("no-light");
const REVIEW = !flag("no-review");
const LINE_EDIT = !flag("no-line-edit");
const EXAMPLES = !flag("no-examples");
const PREMISE = !flag("no-premise");
const CRITIQUE = !flag("no-critique");
const VERSE = !flag("no-verse");
const verseBinding = modelConfig.textBindings.storyVerse;
const VERSE_MODEL =
  option("verse-model") ??
  (WRITER_PROVIDER === verseBinding.provider && verseBinding.model
    ? verseBinding.model
    : modelConfig.slots.text[WRITER_PROVIDER][verseBinding.speed]);
const VERSE_PARAMS: TextCallParams = { ...(DEFAULT_TEXT_PARAMS.storyVerse ?? {}) };
const pronounce = cmuPronouncer(cmuDictionary);
const critiqueBinding = modelConfig.textBindings.storyCritique;
const CRITIQUE_MODEL =
  option("critique-model") ??
  (WRITER_PROVIDER === critiqueBinding.provider && critiqueBinding.model
    ? critiqueBinding.model
    : modelConfig.slots.text[WRITER_PROVIDER][critiqueBinding.speed]);
const CRITIQUE_PARAMS: TextCallParams = { ...(DEFAULT_TEXT_PARAMS.storyCritique ?? {}) };
const premiseBinding = modelConfig.textBindings.storyPremise;
const PREMISE_MODEL =
  option("premise-model") ??
  (WRITER_PROVIDER === premiseBinding.provider && premiseBinding.model
    ? premiseBinding.model
    : modelConfig.slots.text[WRITER_PROVIDER][premiseBinding.speed]);
const PREMISE_PARAMS: TextCallParams = { ...(DEFAULT_TEXT_PARAMS.storyPremise ?? {}) };
const VOICE = option("voice");
const lineEditBinding = modelConfig.textBindings.storyLineEdit;
const LINE_EDIT_MODEL =
  option("line-edit-model") ??
  (WRITER_PROVIDER === lineEditBinding.provider && lineEditBinding.model
    ? lineEditBinding.model
    : modelConfig.slots.text[WRITER_PROVIDER][lineEditBinding.speed]);
const LINE_EDIT_PARAMS: TextCallParams = { ...(DEFAULT_TEXT_PARAMS.storyLineEdit ?? {}) };
const reviewBinding = modelConfig.textBindings.storyReview;
const REVIEW_MODEL =
  option("review-model") ??
  (WRITER_PROVIDER === reviewBinding.provider && reviewBinding.model
    ? reviewBinding.model
    : modelConfig.slots.text[WRITER_PROVIDER][reviewBinding.speed]);
const REVIEW_PARAMS: TextCallParams = { ...(DEFAULT_TEXT_PARAMS.storyReview ?? {}) };
const JUDGE_PROVIDER = (option("judge-provider") ?? (WRITER_PROVIDER === "openai" ? "google" : "openai")) as ProviderId;
const JUDGE_MODEL = option("judge-model") ?? modelConfig.slots.text[JUDGE_PROVIDER].slow;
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

/** The parameters of the call being made: the writer's or the judge's. */
interface CallContext {
  provider: ProviderId;
  params: TextCallParams;
  calls: number;
}
const callParams = new AsyncLocalStorage<CallContext>();

setProviderHttp({
  baseUrl: (provider) => UPSTREAM[provider],
  fetch: async (url, init) => {
    const ctx = callParams.getStore();
    if (ctx) ctx.calls++;
    const body = ctx && typeof init?.body === "string" ? applyTextParams(ctx.provider, url, init.body, ctx.params) : init?.body;
    return fetch(url, { ...init, body });
  },
});

// ── One story ────────────────────────────────────────────────────────────────

interface StoryResult {
  fixture: string;
  run: number;
  ok: boolean;
  error?: string;
  /** Until the whole draft is back, repair pass included. */
  seconds?: number;
  /** Until the parent sees the first words stream in. */
  firstWordsSeconds?: number;
  /** Each step's own time and what the polish changed (the same timeline the admin's story pipeline view shows). */
  timeline?: StoryTimeline;
  polishSummary?: PolishSummary;
  /** The first draft missed the band's rules and was written again. */
  repaired?: boolean;
  /** Why it was written again (names, rules, longer, shorter, sentences). */
  repairReason?: string;
  /** What the age-fit review found, and how many of its fixes landed. */
  review?: { problems: string[]; applied: number; skipped?: string };
  /** The line edit: proposed, kept (before → after) and why the rest were dropped. */
  lineEdit?: { proposed: number; kept: { before: string; after: string; reason: string }[]; dropped: string[] };
  /** The metre a rhyming draft was written in, and what the verse editor fixed. */
  verse?: { metre: string | null; flagged?: number; kept?: string[]; dropped?: string[] };
  /** What the editor scored and said, and whether its revision was kept. */
  critique?: { scores: Record<string, number>; notes: string[]; verdict: string; outcome: string };
  /** The premise the story was built on, and the titles of the ones pitched. */
  premise?: { title: string; hook: string; angle?: string; pitched: string[] } | null;
  /** The storyteller's voice the story was written in. */
  voice?: string | null;
  /** The writer's reasoning for this story (the rhyming writer's for a rhyming book). */
  writerReasoning?: string;
  /** A board book polished at low reasoning. */
  light?: boolean;
  /** The lines the parent would have seen while the writer thought. */
  thoughts?: string[];
  /** The example passages the writer was shown. */
  examples?: string[];
  calls?: number;
  title?: string;
  subtitles?: string[];
  story?: string;
  metrics?: StoryMetrics;
  verdict?: JudgeVerdict;
  judgeError?: string;
}

function configFor(fixture: StoryFixture): BookConfig {
  return {
    ...createDefaultConfig(fixture.config.contentLocale ?? "en-US"),
    ...fixture.config,
    storyBrief: fixture.brief,
    textModel: { provider: WRITER_PROVIDER, id: WRITER_MODEL },
  };
}

/** What the parent asked for, as the writer was told it: the draft prompt's user part. */
function briefSummary(fixture: StoryFixture): string {
  return buildStoryDraftPrompt(configFor(fixture), fixture.brief).user;
}

function readerLabel(config: BookConfig): string {
  const profile = resolveAudienceProfile(config.ageRangeId);
  return `${profile.label ?? config.ageRangeId}${config.readingModeId ? `, ${config.readingModeId}` : ""}`;
}

async function writeOnce(fixture: StoryFixture, run: number): Promise<StoryResult> {
  const config = configFor(fixture);
  const startedAt = Date.now();
  let firstWordsAt: number | undefined;
  const timer = createStoryTimer(startedAt);
  let polishSummary: PolishSummary | undefined;
  let repaired = false;
  let repairReason: string | undefined;
  let review: StoryResult["review"];
  const rhyming = wantsVerse(fixture.brief);
  const writerParams = rhyming ? VERSE_WRITER_PARAMS : WRITER_PARAMS;
  const light = LIGHT && isShortBook(buildStoryDraftPrompt(config, fixture.brief).craft.structure);
  const thoughts: string[] = [];
  const ctx: CallContext = { provider: WRITER_PROVIDER, params: writerParams, calls: 0 };
  const reviewCtx: CallContext = { provider: WRITER_PROVIDER, params: REVIEW_PARAMS, calls: 0 };
  const fixCtx: CallContext = { provider: WRITER_PROVIDER, params: REVIEW_PARAMS, calls: 0 };
  const lineEditCtx: CallContext = { provider: WRITER_PROVIDER, params: light ? lightPolishParams(LINE_EDIT_PARAMS) : LINE_EDIT_PARAMS, calls: 0 };
  let lineEdit: StoryResult["lineEdit"];
  const premiseCtx: CallContext = { provider: WRITER_PROVIDER, params: PREMISE_PARAMS, calls: 0 };
  let premise: StoryResult["premise"] = null;
  const critiqueCtx: CallContext = { provider: WRITER_PROVIDER, params: light ? lightPolishParams(CRITIQUE_PARAMS) : CRITIQUE_PARAMS, calls: 0 };
  let critique: StoryResult["critique"];
  const verseCtx: CallContext = { provider: WRITER_PROVIDER, params: VERSE_PARAMS, calls: 0 };
  let verse: StoryResult["verse"];
  let voice: string | null = null;
  let examples: string[] = [];
  const brief = VOICE ? { ...fixture.brief, details: { ...(fixture.brief.details ?? {}), storyteller: { ids: [VOICE] } } } : fixture.brief;
  try {
    const draft = await callParams.run(ctx, () =>
      generateStoryDraft({
        brief,
        config,
        creds: { apiKey: apiKey(WRITER_PROVIDER) },
        model: WRITER_MODEL,
        ...(REVIEW
          ? {
              review: {
                provider: WRITER_PROVIDER,
                model: REVIEW_MODEL,
                creds: { apiKey: apiKey(WRITER_PROVIDER) },
                run: <T,>(fn: () => Promise<T>) => callParams.run(reviewCtx, fn),
              },
              onReview: (result: { problems: string[]; applied: number; skipped?: string }) => {
                review = { problems: result.problems, applied: result.applied, ...(result.skipped ? { skipped: result.skipped } : {}) };
              },
            }
          : {}),
        ...(FIX && REVIEW
          ? {
              fix: {
                provider: WRITER_PROVIDER,
                model: REVIEW_MODEL,
                creds: { apiKey: apiKey(WRITER_PROVIDER) },
                run: <T,>(fn: () => Promise<T>) => callParams.run(fixCtx, fn),
              },
            }
          : {}),
        ...(LINE_EDIT
          ? {
              lineEdit: {
                provider: WRITER_PROVIDER,
                model: LINE_EDIT_MODEL,
                creds: { apiKey: apiKey(WRITER_PROVIDER) },
                run: <T,>(fn: () => Promise<T>) => callParams.run(lineEditCtx, fn),
                commonWords: commonWordsFor(config.contentLocale),
              },
              onLineEdit: (result: { proposed: number; kept: { before: string; after: string; reason: string }[]; dropped: string[] }) => {
                lineEdit = { proposed: result.proposed, kept: result.kept, dropped: result.dropped };
              },
            }
          : {}),
        ...(PREMISE
          ? {
              premise: {
                provider: WRITER_PROVIDER,
                model: PREMISE_MODEL,
                creds: { apiKey: apiKey(WRITER_PROVIDER) },
                run: <T,>(fn: () => Promise<T>) => callParams.run(premiseCtx, fn),
              },
              onPremise: (chosen: StoryPremise | null, pitched: readonly StoryPremise[]) => {
                premise = chosen
                  ? { title: chosen.title, hook: chosen.hook, ...(chosen.angle ? { angle: chosen.angle } : {}), pitched: pitched.map((p) => p.title) }
                  : null;
              },
            }
          : {}),
        onMetre: (id: string | null) => {
          verse = { ...(verse ?? {}), metre: id };
        },
        ...(VERSE
          ? {
              verse: {
                provider: WRITER_PROVIDER,
                model: VERSE_MODEL,
                creds: { apiKey: apiKey(WRITER_PROVIDER) },
                run: <T,>(fn: () => Promise<T>) => callParams.run(verseCtx, fn),
                pronounce,
              },
              onVerse: (result: { flagged: number; kept: { before: string; after: string }[]; dropped: string[] }) => {
                verse = {
                  metre: verse?.metre ?? null,
                  flagged: result.flagged,
                  kept: result.kept.map((k) => `${k.before.replace(/\n/g, " / ")} → ${k.after.replace(/\n/g, " / ")}`),
                  dropped: result.dropped,
                };
              },
            }
          : {}),
        ...(CRITIQUE
          ? {
              critique: {
                provider: WRITER_PROVIDER,
                model: CRITIQUE_MODEL,
                creds: { apiKey: apiKey(WRITER_PROVIDER) },
                run: <T,>(fn: () => Promise<T>) => callParams.run(critiqueCtx, fn),
              },
              onCritique: (result: StoryCritique, outcome: string) => {
                critique = {
                  scores: result.scores,
                  notes: result.notes.map((n) => `${n.problem} → ${n.fix}`),
                  verdict: result.verdict,
                  outcome,
                };
              },
            }
          : {}),
        examples: EXAMPLES,
        onVoice: (id: string | null) => {
          voice = id;
        },
        onExamples: (passages: readonly { text: string }[]) => {
          examples = passages.map((p) => p.text);
        },
        onStep: (event) => timer.step(event),
        onSummary: (summary) => {
          polishSummary = summary;
        },
        onProgress: (progress) => {
          if (progress.phase === "polishing") {
            if (!["review", "lineEdit", "critique", "revision", "verse"].includes(progress.reason)) {
              repaired = true;
              repairReason = progress.reason;
            }
          } else if (progress.phase === "thinking") {
            thoughts.push(`${((Date.now() - startedAt) / 1000).toFixed(0)}s ${progress.headline}`);
          } else if (progress.phase === "writing" && firstWordsAt === undefined && progress.story.trim()) firstWordsAt = Date.now();
        },
      }),
    );
    return {
      fixture: fixture.name,
      run,
      ok: true,
      seconds: (Date.now() - startedAt) / 1000,
      ...(firstWordsAt !== undefined ? { firstWordsSeconds: (firstWordsAt - startedAt) / 1000 } : {}),
      timeline: timer.timeline(),
      ...(polishSummary ? { polishSummary } : {}),
      repaired,
      ...(repairReason ? { repairReason } : {}),
      ...(review ? { review } : {}),
      ...(lineEdit ? { lineEdit } : {}),
      premise,
      ...(critique ? { critique } : {}),
      ...(verse ? { verse } : {}),
      voice,
      examples,
      writerReasoning: writerParams.reasoning ?? "default",
      ...(light ? { light } : {}),
      ...(thoughts.length ? { thoughts } : {}),
      calls: ctx.calls + fixCtx.calls + reviewCtx.calls + lineEditCtx.calls + premiseCtx.calls + critiqueCtx.calls + verseCtx.calls,
      title: draft.title,
      subtitles: draft.subtitles,
      story: draft.story,
    };
  } catch (error) {
    const details = (error as { details?: unknown })?.details;
    const message = error instanceof Error ? error.message : String(error);
    return {
      fixture: fixture.name,
      run,
      ok: false,
      error: details ? `${message}: ${String(details).slice(0, 600)}` : message,
      seconds: (Date.now() - startedAt) / 1000,
      calls: ctx.calls + reviewCtx.calls + lineEditCtx.calls + premiseCtx.calls + critiqueCtx.calls + verseCtx.calls,
    };
  }
}

async function score(fixture: StoryFixture, result: StoryResult): Promise<StoryResult> {
  if (!result.story) return result;
  const config = configFor(fixture);
  const { craft } = buildStoryDraftPrompt(config, fixture.brief);
  try {
    result.metrics = measureStory({ story: result.story, brief: fixture.brief, config, structure: craft.structure, expect: fixture.expect, common: commonWordsFor(config.contentLocale) });
  } catch (error) {
    return { ...result, ok: false, error: `scoring failed: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (JUDGE) {
    try {
      result.verdict = await callParams.run({ provider: JUDGE_PROVIDER, params: JUDGE_PARAMS, calls: 0 }, () =>
        judgeStory({
          provider: getTextProvider(JUDGE_PROVIDER),
          creds: { apiKey: apiKey(JUDGE_PROVIDER) },
          model: JUDGE_MODEL,
          readerLabel: readerLabel(config),
          language: getBookLanguage(config.contentLocale).englishName,
          briefSummary: briefSummary(fixture),
          title: result.title ?? "",
          story: result.story!,
        }),
      );
    } catch (error) {
      result.judgeError = error instanceof Error ? error.message : String(error);
    }
  }
  return result;
}

async function variety(fixture: StoryFixture, results: StoryResult[]): Promise<VarietyVerdict | null> {
  const written = results.filter((r) => r.story);
  if (!JUDGE || written.length < 2) return null;
  try {
    return await callParams.run({ provider: JUDGE_PROVIDER, params: JUDGE_PARAMS, calls: 0 }, () =>
      judgeVariety({
        provider: getTextProvider(JUDGE_PROVIDER),
        creds: { apiKey: apiKey(JUDGE_PROVIDER) },
        model: JUDGE_MODEL,
        briefSummary: briefSummary(fixture),
        stories: written.map((r) => ({ title: r.title ?? "", story: r.story! })),
      }),
    );
  } catch (error) {
    console.warn(`  variety judge failed for ${fixture.name}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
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
  stories: number;
  failed: number;
  inRange: number | null;
  lengthMiss: number | null;
  longSentences: number | null;
  missingNames: number | null;
  missingMention: number | null;
  forbiddenFound: number | null;
  verseKept: number | null;
  rhymeRate: number | null;
  verseProblems: number | null;
  stockPer100: number | null;
  fillerPer100: number | null;
  lyPer100: number | null;
  moralEndings: number | null;
  sentenceVariety: number | null;
  vocabularyVariety: number | null;
  rarePer100: number | null;
  rareOverBudget: number | null;
  sameBriefOverlap: number | null;
  sharedPhrases: number | null;
  repaired: number | null;
  ruleMisses: number | null;
  reviewFound: number | null;
  reviewApplied: number | null;
  critiquePatched: number | null;
  critiqueRevised: number | null;
  critiqueDropped: number | null;
  lineEditsKept: number | null;
  lineEditsDropped: number | null;
  exampleEcho: number | null;
  voices: number | null;
  secondsMean: number | null;
  secondsP90: number | null;
  firstWordsMean: number | null;
  judge: Partial<Record<CriterionId | "verse" | "variety", number>>;
  judged: number;
}

const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const share = (flags: boolean[]) => (flags.length ? flags.filter(Boolean).length / flags.length : null);
function p90(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.9) - 1)]!;
}

function summarise(results: StoryResult[], varieties: VarietyVerdict[], phraseCount: number | null): Rates {
  const m = results.filter((r) => r.metrics).map((r) => r.metrics!);
  const ok = results.filter((r) => r.ok);
  const judged = results.filter((r) => r.verdict);
  const judge: Rates["judge"] = {};
  for (const id of CRITERION_IDS) {
    const value = mean(judged.map((r) => r.verdict![id].score));
    if (value !== null) judge[id] = value;
  }
  const verse = mean(judged.map((r) => r.verdict!.verse.score).filter((s) => s > 0));
  if (verse !== null) judge.verse = verse;
  const v = mean(varieties.map((x) => x.score));
  if (v !== null) judge.variety = v;
  const byFixture = new Map<string, string[]>();
  for (const r of results) if (r.story) byFixture.set(r.fixture, [...(byFixture.get(r.fixture) ?? []), r.story]);
  const overlaps = [...byFixture.values()].map(sameBriefOverlap).filter((x): x is number => x !== null);
  return {
    stories: results.length,
    failed: results.filter((r) => !r.ok).length,
    inRange: share(m.map((x) => x.lengthMiss === 0)),
    lengthMiss: mean(m.map((x) => x.lengthMiss)),
    longSentences: mean(m.map((x) => x.longSentences)),
    missingNames: mean(m.map((x) => x.missingNames.length)),
    missingMention: mean(m.map((x) => x.missingMention.length)),
    forbiddenFound: mean(m.map((x) => x.forbiddenFound.length)),
    verseKept: share(m.filter((x) => x.verseAsked).map((x) => x.verseShaped)),
    rhymeRate: mean(ok.flatMap((r) => {
      const check = r.story && r.metrics?.verseAsked ? checkVerse(r.story, { locale: FIXTURES.find((f) => f.name === r.fixture)?.config.contentLocale ?? "en-US", pronounce }) : null;
      return check?.verse && check.rhymeRate !== null ? [check.rhymeRate] : [];
    })),
    verseProblems: mean(ok.flatMap((r) => {
      const check = r.story && r.metrics?.verseAsked ? checkVerse(r.story, { locale: FIXTURES.find((f) => f.name === r.fixture)?.config.contentLocale ?? "en-US", pronounce }) : null;
      return check?.verse ? [check.problems.filter((p) => p.kind !== "wornRhyme").length] : [];
    })),
    stockPer100: mean(m.map((x) => x.stock.per100)),
    fillerPer100: mean(m.map((x) => x.filler.per100)),
    lyPer100: mean(m.flatMap((x) => (x.lyAdverbsPer100 === null ? [] : [x.lyAdverbsPer100]))),
    moralEndings: share(m.map((x) => x.moralEnding)),
    sentenceVariety: mean(m.map((x) => x.sentenceVariety)),
    vocabularyVariety: mean(m.map((x) => x.vocabularyVariety)),
    rarePer100: mean(m.flatMap((x) => (x.rareWords ? [x.rareWords.per100] : []))),
    rareOverBudget: share(m.flatMap((x) => (x.rareWords && x.rareWords.budget !== null ? [x.rareWords.found > x.rareWords.budget] : []))),
    sameBriefOverlap: mean(overlaps),
    sharedPhrases: phraseCount,
    repaired: share(ok.map((r) => Boolean(r.repaired))),
    ruleMisses: mean(m.map((x) => x.ruleMisses?.length ?? 0)),
    reviewFound: mean(ok.flatMap((r) => (r.review ? [r.review.problems.length] : []))),
    reviewApplied: mean(ok.flatMap((r) => (r.review ? [r.review.applied] : []))),
    critiquePatched: mean(ok.flatMap((r) => (r.critique ? [r.critique.outcome === "patched" ? 1 : 0] : []))),
    critiqueRevised: mean(ok.flatMap((r) => (r.critique ? [r.critique.outcome === "revised" ? 1 : 0] : []))),
    critiqueDropped: mean(ok.flatMap((r) => (r.critique ? [["revisionDropped", "revisionFailed", "patchDropped"].includes(r.critique.outcome) ? 1 : 0] : []))),
    lineEditsKept: mean(ok.flatMap((r) => (r.lineEdit ? [r.lineEdit.kept.length] : []))),
    lineEditsDropped: mean(ok.flatMap((r) => (r.lineEdit ? [r.lineEdit.dropped.length] : []))),
    exampleEcho: mean(ok.flatMap((r) => {
      const echo = r.story && r.examples ? exampleEcho(r.story, r.examples) : null;
      return echo === null ? [] : [echo];
    })),
    voices: ok.length ? new Set(ok.map((r) => r.voice ?? "none")).size : null,
    secondsMean: mean(ok.map((r) => r.seconds!)),
    secondsP90: p90(ok.map((r) => r.seconds!)),
    firstWordsMean: mean(ok.flatMap((r) => (r.firstWordsSeconds === undefined ? [] : [r.firstWordsSeconds]))),
    judge,
    judged: judged.length,
  };
}

type Kind = "pct" | "num" | "sec";
const ROWS: { key: keyof Rates; label: string; higher: boolean; kind: Kind }[] = [
  { key: "inRange", label: "Stories inside the band's length", higher: true, kind: "pct" },
  { key: "longSentences", label: "Sentences over the ceiling (per story)", higher: false, kind: "num" },
  { key: "missingNames", label: "Names left out (per story)", higher: false, kind: "num" },
  { key: "missingMention", label: "Must-mention words missing (per story)", higher: false, kind: "num" },
  { key: "forbiddenFound", label: "Leave-out words present (per story)", higher: false, kind: "num" },
  { key: "verseKept", label: "Rhyme asked for and set in verse", higher: true, kind: "pct" },
  { key: "rhymeRate", label: "Rhyme pairs that truly rhyme (code check)", higher: true, kind: "pct" },
  { key: "verseProblems", label: "Missing rhymes and uneven couplets (per verse story)", higher: false, kind: "num" },
  { key: "stockPer100", label: "Stock phrases per 100 words", higher: false, kind: "num" },
  { key: "fillerPer100", label: "Filler words per 100 words", higher: false, kind: "num" },
  { key: "lyPer100", label: "-ly adverbs per 100 words (English)", higher: false, kind: "num" },
  { key: "moralEndings", label: "Endings that spell out a moral", higher: false, kind: "pct" },
  { key: "sentenceVariety", label: "Sentence-length variety (CV)", higher: true, kind: "num" },
  { key: "vocabularyVariety", label: "Vocabulary variety (MATTR)", higher: true, kind: "num" },
  { key: "rarePer100", label: "Rare words per 100 words (common-word list)", higher: false, kind: "num" },
  { key: "rareOverBudget", label: "Stories over the age's rare-word budget", higher: false, kind: "pct" },
  { key: "sameBriefOverlap", label: "Wording shared by stories for one brief", higher: false, kind: "pct" },
  { key: "sharedPhrases", label: "Phrases recurring across 3+ briefs", higher: false, kind: "num" },
  { key: "repaired", label: "Drafts written twice (repair pass)", higher: false, kind: "pct" },
  { key: "ruleMisses", label: "Parent's rule words still present (per story)", higher: false, kind: "num" },
  { key: "reviewFound", label: "Problems the review found (per story)", higher: false, kind: "num" },
  { key: "reviewApplied", label: "Review fixes applied (per story)", higher: false, kind: "num" },
  { key: "critiquePatched", label: "Drafts the editor fixed in a few lines (kept)", higher: true, kind: "pct" },
  { key: "critiqueRevised", label: "Drafts the editor had rewritten (kept)", higher: false, kind: "pct" },
  { key: "critiqueDropped", label: "Editor's fixes or rewrites dropped by the checks", higher: false, kind: "pct" },
  { key: "lineEditsKept", label: "Line edits kept (per story)", higher: true, kind: "num" },
  { key: "lineEditsDropped", label: "Line edits dropped by the checks (per story)", higher: false, kind: "num" },
  { key: "exampleEcho", label: "Example-passage phrases copied into the story", higher: false, kind: "pct" },
  { key: "voices", label: "Different storyteller voices used", higher: true, kind: "num" },
  { key: "firstWordsMean", label: "Wait for the first words (mean)", higher: false, kind: "sec" },
  { key: "secondsMean", label: "Wait for the finished draft (mean)", higher: false, kind: "sec" },
  { key: "secondsP90", label: "Wait for the finished draft (90th percentile)", higher: false, kind: "sec" },
];

function show(kind: Kind, v: number | null | undefined): string {
  if (v === null || v === undefined) return "—";
  if (kind === "pct") return `${Math.round(v * 100)}%`;
  if (kind === "sec") return `${v.toFixed(1)}s`;
  return v.toFixed(2);
}

function headlineRows(rates: Rates, before?: Rates): string[] {
  const rows: string[] = [];
  for (const { key, label, higher, kind } of ROWS) {
    const now = rates[key] as number | null;
    let change = "";
    if (before) {
      const then = before[key] as number | null;
      if (now !== null && then !== null && then !== undefined && Math.abs(now - then) > 1e-9) {
        change = ` | ${show(kind, then)} → ${show(kind, now)} ${now > then === higher ? "better" : "worse"}`;
      } else change = " | unchanged";
    }
    rows.push(`| ${label} | ${show(kind, now)}${change} |`);
  }
  for (const id of [...CRITERION_IDS, "verse", "variety"] as const) {
    const now = rates.judge[id];
    let change = "";
    if (before) {
      const then = before.judge[id];
      change = now !== undefined && then !== undefined && Math.abs(now - then) >= 0.05 ? ` | ${then.toFixed(2)} → ${now.toFixed(2)} ${now > then ? "better" : "worse"}` : " | unchanged";
    }
    rows.push(`| Judge: ${id} (1–5) | ${now === undefined ? "—" : now.toFixed(2)}${change} |`);
  }
  return rows;
}

function report(
  results: StoryResult[],
  all: Rates,
  byFixture: Record<string, Rates>,
  varieties: Record<string, VarietyVerdict | null>,
  phrases: { phrase: string; briefs: number }[],
  before?: { all: Rates; byFixture: Record<string, Rates> },
): string {
  const out: string[] = [];
  const table = (b?: Rates) => (b ? "| Measure | Now | Before → now |\n| --- | --- | --- |" : "| Measure | Value |\n| --- | --- |");
  out.push(`# Story evaluation — ${new Date().toISOString().slice(0, 16).replace("T", " ")}`);
  out.push("");
  out.push(
    `Writer: ${WRITER_PROVIDER}/${WRITER_MODEL} (reasoning ${WRITER_PARAMS.reasoning ?? "default"}, rhyming ${VERSE_WRITER_PARAMS.reasoning ?? "default"}). Judge: ${JUDGE ? `${JUDGE_PROVIDER}/${JUDGE_MODEL}` : "off"}. ${RUNS} stories per brief.`,
  );
  out.push("");
  out.push("## All briefs");
  out.push("");
  out.push(table(before?.all));
  out.push(...headlineRows(all, before?.all));
  if (phrases.length) {
    out.push("");
    out.push(`Phrases the writer reaches for whatever the brief: ${phrases.slice(0, 20).map((p) => `"${p.phrase}" (${p.briefs})`).join(", ")}.`);
  }
  for (const fixture of FIXTURES.filter((f) => byFixture[f.name])) {
    out.push("");
    out.push(`## ${fixture.name}`);
    out.push("");
    out.push(fixture.about);
    out.push("");
    out.push(table(before?.byFixture[fixture.name]));
    out.push(...headlineRows(byFixture[fixture.name]!, before?.byFixture[fixture.name]));
    const v = varieties[fixture.name];
    if (v) out.push(`\nVariety ${v.score}: ${v.evidence}${v.repeated.length ? `\nRepeats: ${v.repeated.join("; ")}` : ""}`);
    for (const r of results.filter((x) => x.fixture === fixture.name)) {
      out.push("");
      out.push(`### Story ${r.run}${r.title ? `: ${r.title}` : ""}${r.seconds ? ` (${r.seconds.toFixed(0)}s${r.repaired ? `, repaired: ${r.repairReason ?? "?"}` : ""})` : ""}`);
      if (!r.ok) {
        out.push(`Failed: ${r.error}`);
        continue;
      }
      if (r.timeline) {
        const steps = Object.entries(r.timeline.steps)
          .map(([step, t]) => `${step} ${((t?.ms ?? 0) / 1000).toFixed(0)}s${t?.failed ? " (failed)" : ""}`)
          .join(", ");
        out.push(`Steps: ${steps}${r.polishSummary ? ` · changed: editor ${r.polishSummary.editorFixes}, review ${r.polishSummary.reviewFixes}, rhymes ${r.polishSummary.verseFixes}, lines ${r.polishSummary.lineEdits}${r.polishSummary.revised ? ", rewritten" : ""}` : ""}`);
      }
      if (r.writerReasoning || r.light) out.push(`Writer reasoning: ${r.writerReasoning ?? "?"}${r.light ? " · board book: light polish" : ""}`);
      if (r.thoughts?.length) out.push(`Thinking shown: ${r.thoughts.join(" · ")}`);
      if (r.verse) out.push(`Verse: metre ${r.verse.metre ?? "none"}${r.verse.flagged !== undefined ? `, ${r.verse.flagged} flagged, ${r.verse.kept?.length ?? 0} fixed${r.verse.dropped?.length ? ` (dropped: ${r.verse.dropped.join(", ")})` : ""}` : ""}${r.verse.kept?.length ? `\n${r.verse.kept.map((k) => `- ${k}`).join("\n")}` : ""}`);
      if (r.critique) out.push(`Editor: ${r.critique.verdict}, ${r.critique.outcome} (${Object.entries(r.critique.scores).map(([k, v]) => `${k} ${v}`).join(", ")})${r.critique.notes.length ? `\n${r.critique.notes.map((n) => `- ${n}`).join("\n")}` : ""}`);
      if (r.premise) out.push(`Idea: **${r.premise.title}** — ${r.premise.hook}${r.premise.angle ? ` (angle: ${r.premise.angle})` : ""}. Pitched: ${r.premise.pitched.join(" · ")}`);
      const m = r.metrics!;
      const flags = [
        m.lengthMiss > 0 ? `${m.words} words, outside ${m.minWords}–${m.maxWords}` : `${m.words} words (target ${m.target})`,
        m.missingNames.length ? `names missing: ${m.missingNames.join(", ")}` : "",
        m.missingMention.length ? `must-mention missing: ${m.missingMention.join(", ")}` : "",
        m.forbiddenFound.length ? `leave-out present: ${m.forbiddenFound.join(", ")}` : "",
        m.ruleMisses?.length ? `parent's rules broken: ${m.ruleMisses.join(", ")}` : "",
        m.verseAsked && !m.verseShaped ? "rhyme asked, prose written" : "",
        m.moralEnding ? "moral spelled out at the end" : "",
        Object.keys(m.stock.hits).length ? `stock: ${Object.entries(m.stock.hits).map(([p, n]) => (n > 1 ? `${p} ×${n}` : p)).join(", ")}` : "",
      ].filter(Boolean);
      out.push("");
      out.push(flags.join(". ") + ".");
      if (r.voice) out.push(`\nVoice: ${r.voice}.`);
      if (r.lineEdit?.kept.length) {
        out.push("");
        out.push(`Line edits (${r.lineEdit.kept.length} of ${r.lineEdit.proposed} kept${r.lineEdit.dropped.length ? `; dropped: ${r.lineEdit.dropped.join(", ")}` : ""}):`);
        for (const k of r.lineEdit.kept) out.push(`- “${k.before}” → “${k.after}” (${k.reason})`);
      }
      if (r.review?.problems.length) {
        out.push("");
        out.push(`Review (${r.review.applied} fixed${r.review.skipped ? `, fixes skipped: ${r.review.skipped}` : ""}): ${r.review.problems.join(" / ")}`);
      }
      if (r.verdict) {
        out.push("");
        out.push(`Judge: ${CRITERION_IDS.map((id) => `${id} ${r.verdict![id].score}`).join(", ")}${r.verdict.verse.score ? `, verse ${r.verdict.verse.score}` : ""}.`);
        out.push(`Best line: “${r.verdict.bestLine}”`);
        if (r.verdict.weakestLines.length) out.push(`Weakest: ${r.verdict.weakestLines.map((l) => `“${l}”`).join(" / ")}`);
        out.push(`Top fixes:\n${r.verdict.topFixes.map((f, i) => `${i + 1}. ${f}`).join("\n")}`);
      } else if (r.judgeError) out.push(`\nJudge failed: ${r.judgeError}`);
      out.push("");
      out.push("<details><summary>The story</summary>\n");
      out.push(r.story!.split("\n").map((l) => `> ${l}`).join("\n"));
      out.push("\n</details>");
    }
  }
  return out.join("\n");
}

// ── Main ─────────────────────────────────────────────────────────────────────

const fixtures = FIXTURES.filter((f) => !ONLY || ONLY.split(",").map((n) => n.trim()).includes(f.name));
if (fixtures.length === 0) {
  console.error(`No test brief called "${ONLY}". Choose from: ${FIXTURES.map((f) => f.name).join(", ")}.`);
  process.exit(2);
}

const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
const outDir = join(here, "results", `${stamp}-${LABEL}`);
mkdirSync(join(outDir, "stories"), { recursive: true });

let results: StoryResult[];
if (RESCORE) {
  const from = join(resolve(RESCORE), "stories");
  console.log(`Scoring the saved stories in ${from} again${JUDGE ? ", with the judge" : ""}.`);
  const saved = readdirSync(from)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(from, f), "utf8")) as StoryResult)
    .filter((r) => fixtures.some((f) => f.name === r.fixture));
  results = await pool(saved, CONCURRENCY, (r) =>
    score(fixtures.find((f) => f.name === r.fixture)!, { ...r, metrics: undefined, verdict: undefined, judgeError: undefined }),
  );
} else {
  console.log(`Writing ${fixtures.length * RUNS} stories with ${WRITER_PROVIDER}/${WRITER_MODEL}${JUDGE ? `, judged by ${JUDGE_PROVIDER}/${JUDGE_MODEL}` : ""}.`);
  const jobs = fixtures.flatMap((fixture) => Array.from({ length: RUNS }, (_, i) => ({ fixture, run: i + 1 })));
  results = await pool(jobs, CONCURRENCY, async ({ fixture, run }) => {
    const scored = await score(fixture, await writeOnce(fixture, run));
    console.log(
      `  ${fixture.name} #${run}: ${
        scored.ok
          ? `${scored.metrics!.words} words in ${scored.seconds!.toFixed(0)}s${scored.verdict ? `, judged overall ${scored.verdict.overall.score}` : ""}`
          : `FAILED ${scored.error}`
      }`,
    );
    return scored;
  });
}

for (const r of results) writeFileSync(join(outDir, "stories", `${r.fixture}-${r.run}.json`), JSON.stringify(r, null, 1));

const varietyList = await pool(fixtures, CONCURRENCY, (f) => variety(f, results.filter((r) => r.fixture === f.name)));
const varieties = Object.fromEntries(fixtures.map((f, i) => [f.name, varietyList[i] ?? null]));
// Recurring phrases need stories for at least three different briefs.
const phrases = fixtures.length >= 3 ? sharedPhrases(results.filter((r) => r.story).map((r) => ({ brief: r.fixture, story: r.story! }))) : [];
const all = summarise(results, varietyList.filter((v): v is VarietyVerdict => Boolean(v)), fixtures.length >= 3 ? phrases.length : null);
const byFixture = Object.fromEntries(
  fixtures.map((f) => [f.name, summarise(results.filter((r) => r.fixture === f.name), varieties[f.name] ? [varieties[f.name]!] : [], null)]),
);
const before = COMPARE ? (JSON.parse(readFileSync(resolve(COMPARE), "utf8")) as { all: Rates; byFixture: Record<string, Rates> }) : undefined;
const summary = {
  at: new Date().toISOString(),
  label: LABEL,
  writer: { provider: WRITER_PROVIDER, model: WRITER_MODEL, params: WRITER_PARAMS },
  judge: JUDGE ? { provider: JUDGE_PROVIDER, model: JUDGE_MODEL } : null,
  runs: RUNS,
  all,
  byFixture,
  varieties,
  sharedPhrases: phrases.slice(0, 50),
};
writeFileSync(join(outDir, "summary.json"), JSON.stringify(summary, null, 1));
writeFileSync(join(outDir, "report.md"), report(results, all, byFixture, varieties, phrases, before));

console.log(`\n${headlineRows(all, before?.all).join("\n")}`);
console.log(`\nReport: ${join(outDir, "report.md")}`);
process.exit(all.failed > 0 ? 1 : 0);
