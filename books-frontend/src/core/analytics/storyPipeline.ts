/**
 * What writing a story costs and how long each step takes, for the admin's
 * "Story pipeline" view. Admin only: nothing here is shown to a parent.
 *
 * The server records, on each story run, a timeline of its steps (wall clock,
 * from the moment the request arrived) next to the cost per step it already
 * kept. The view loads the runs of a window and does the rest here, in pure
 * functions: filters, a project selection, averages and spreads per step, and
 * a Spark price suggested from what a story really costs.
 */
import type { StatSummary } from "./types";
import type { CritiqueOutcome, PolishSummary, StoryStepEvent, StoryStepId } from "../pipeline/storyDraft";
import { sparksForCostUsd, type SparksConfig } from "../config/sparks";

/** One step's time in a run. A step that ran twice (a review after a revision) spans both. */
export interface StepTime {
  /** From the request's start to the step's first start, ms. */
  startMs: number;
  /** From the request's start to the step's last end, ms. */
  endMs: number;
  /** Time the step itself ran, summed over its runs, ms. */
  ms: number;
  runs: number;
  failed: number;
}

export interface StoryTimeline {
  /** From the request's start to the first words on screen (streamed runs only), ms. */
  firstWordsMs?: number;
  /** From the request's start to the end of the writing (the first draft, or its repair), ms. */
  writtenMs?: number;
  steps: Partial<Record<StoryStepId, StepTime>>;
}

/** What a story run carries for the admin, beside its cost: the kind of story and its timeline. */
export interface StoryRunMeta {
  verse: boolean;
  ageRangeId: string;
  locale?: string;
  /** An idea was pitched for it (not the parent's own idea or plot). */
  premise: boolean;
  /** That idea was picked in the background during the chat, so the writer started at once. */
  premisePrefetched?: boolean;
  /** A board book: the editor and the line edit ran at low reasoning. */
  lightPolish?: boolean;
  metre?: string;
  voiceId?: string;
  critique?: CritiqueOutcome;
  summary?: PolishSummary;
  timeline: StoryTimeline;
}

/** Follows a run's step events and the first words into a {@link StoryTimeline}. */
export function createStoryTimer(startedAt: number, now: () => number = Date.now) {
  const steps: Partial<Record<StoryStepId, StepTime>> = {};
  const open = new Map<StoryStepId, number>();
  let firstWordsMs: number | undefined;
  let writtenMs: number | undefined;
  return {
    step(event: StoryStepEvent): void {
      const at = Math.max(0, now() - startedAt);
      if (event.state === "start") {
        open.set(event.step, at);
        const known = steps[event.step];
        steps[event.step] = known ? { ...known, runs: known.runs + 1 } : { startMs: at, endMs: at, ms: 0, runs: 1, failed: 0 };
        return;
      }
      const began = open.get(event.step) ?? at;
      open.delete(event.step);
      const known = steps[event.step] ?? { startMs: began, endMs: at, ms: 0, runs: 1, failed: 0 };
      steps[event.step] = {
        ...known,
        endMs: Math.max(known.endMs, at),
        ms: known.ms + Math.max(0, at - began),
        failed: known.failed + (event.ok === false ? 1 : 0),
      };
      if (event.step === "write" || event.step === "repair") writtenMs = Math.max(writtenMs ?? 0, at);
    },
    /** The first words reached the reader. Only the first call counts. */
    firstWords(): void {
      firstWordsMs ??= Math.max(0, now() - startedAt);
    },
    timeline(): StoryTimeline {
      return {
        ...(firstWordsMs !== undefined ? { firstWordsMs } : {}),
        ...(writtenMs !== undefined ? { writtenMs } : {}),
        steps: JSON.parse(JSON.stringify(steps)) as StoryTimeline["steps"],
      };
    },
  };
}

/**
 * The cost-breakdown step each call is booked under, and the story step it
 * belongs to. Runs from before the writer's calls had a step of their own
 * booked them as "unlabeled" (or "unscoped"): those are the writing too.
 */
export const STORY_COST_STEPS: Readonly<Record<string, StoryStepId>> = {
  storyDraft: "write",
  storyRepair: "repair",
  storyPremise: "premise",
  storyCritique: "critique",
  storyRevision: "revision",
  storyReview: "review",
  storyLineEdit: "lineEdit",
  storyVerse: "verse",
  // The thinking line translated while the writer thinks: part of the writing's wait.
  storyThought: "write",
  unlabeled: "write",
  unscoped: "write",
};

export const STORY_STEP_LABELS: Readonly<Record<StoryStepId, string>> = {
  premise: "Idea",
  write: "Writing",
  repair: "Repair",
  critique: "Editor",
  review: "Age check",
  lineEdit: "Line edit",
  verse: "Rhymes",
  revision: "Rewrite",
};

/** One run, as the admin route sends it. */
export interface PipelineRunRow {
  runId: string;
  at: number;
  uid: string;
  projectId?: string;
  action: string;
  kind?: string;
  outcome: string;
  durationMs: number;
  costUsd: { total: number; billable: number; unbilled: number; byStep: Record<string, number> };
  sparksCharged: number;
  textModel?: string;
  story?: StoryRunMeta;
}

export interface PipelineFilter {
  action?: string;
  ageRangeId?: string;
  form?: "any" | "verse" | "prose";
  model?: string;
  outcome?: string;
  uid?: string;
  /** Only these projects (`uid/projectId`); empty or absent: all. */
  projects?: ReadonlySet<string>;
}

export function projectKey(row: Pick<PipelineRunRow, "uid" | "projectId">): string {
  return `${row.uid}/${row.projectId ?? ""}`;
}

export function filterPipelineRuns(rows: readonly PipelineRunRow[], f: PipelineFilter): PipelineRunRow[] {
  return rows.filter(
    (r) =>
      (!f.action || r.action === f.action) &&
      (!f.ageRangeId || r.story?.ageRangeId === f.ageRangeId) &&
      (!f.form || f.form === "any" || (r.story ? r.story.verse === (f.form === "verse") : false)) &&
      (!f.model || r.textModel === f.model) &&
      (!f.outcome || r.outcome === f.outcome) &&
      (!f.uid || r.uid === f.uid) &&
      (!f.projects || f.projects.size === 0 || f.projects.has(projectKey(r))),
  );
}

function nearestRank(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))]!;
}

/** Average and spread of some values, as every admin report shows them. */
export function summarizeValues(values: readonly number[], digits = 4): StatSummary {
  if (values.length === 0) return { count: 0, total: 0, avg: 0, p25: 0, median: 0, p75: 0, p90: 0, p95: 0, min: 0, max: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const total = sorted.reduce((a, b) => a + b, 0);
  const scale = 10 ** digits;
  const r = (n: number) => Math.round(n * scale) / scale;
  return {
    count: sorted.length,
    total: r(total),
    avg: r(total / sorted.length),
    p25: r(nearestRank(sorted, 25)),
    median: r(nearestRank(sorted, 50)),
    p75: r(nearestRank(sorted, 75)),
    p90: r(nearestRank(sorted, 90)),
    p95: r(nearestRank(sorted, 95)),
    min: r(sorted[0]!),
    max: r(sorted[sorted.length - 1]!),
  };
}

/** A run's cost per story step, the old labels folded into theirs. */
export function costByStoryStep(row: Pick<PipelineRunRow, "costUsd">): Partial<Record<StoryStepId, number>> {
  const out: Partial<Record<StoryStepId, number>> = {};
  for (const [label, usd] of Object.entries(row.costUsd.byStep ?? {})) {
    const step = STORY_COST_STEPS[label];
    if (step) out[step] = (out[step] ?? 0) + usd;
  }
  return out;
}

export interface StepStats {
  step: StoryStepId;
  /** Runs this step ran in. */
  runs: number;
  /** Share of all runs it ran in, 0..1. */
  share: number;
  /** Its cost per run it ran in, USD. */
  cost: StatSummary;
  /** Its own time per run it ran in, ms. */
  ms: StatSummary;
  failed: number;
}

export interface PipelineStats {
  runs: number;
  projects: number;
  /** Cost per run: all of it, the part the parent pays for, the part we absorb (USD). */
  cost: StatSummary;
  billable: StatSummary;
  unbilled: StatSummary;
  sparks: StatSummary;
  /** The whole wait, ms. */
  wait: StatSummary;
  /** Until the first words on screen, ms (streamed runs only). */
  firstWords: StatSummary;
  /** From the end of the writing to the finished story, ms. */
  polish: StatSummary;
  steps: StepStats[];
  /** Averages of what the polish changed per run (runs that were polished). */
  changes: { editorFixes: number; reviewFixes: number; verseFixes: number; lineEdits: number; revisedShare: number };
}

const STEP_ORDER: StoryStepId[] = ["premise", "write", "repair", "critique", "review", "lineEdit", "verse", "revision"];

export function pipelineStats(rows: readonly PipelineRunRow[]): PipelineStats {
  const perStepCost = new Map<StoryStepId, number[]>();
  const perStepMs = new Map<StoryStepId, number[]>();
  const failed = new Map<StoryStepId, number>();
  const ran = new Map<StoryStepId, Set<string>>();
  const mark = (step: StoryStepId, runId: string) => {
    const set = ran.get(step) ?? new Set<string>();
    set.add(runId);
    ran.set(step, set);
  };
  for (const row of rows) {
    for (const [step, usd] of Object.entries(costByStoryStep(row)) as [StoryStepId, number][]) {
      perStepCost.set(step, [...(perStepCost.get(step) ?? []), usd]);
      mark(step, row.runId);
    }
    for (const [step, time] of Object.entries(row.story?.timeline.steps ?? {}) as [StoryStepId, StepTime][]) {
      perStepMs.set(step, [...(perStepMs.get(step) ?? []), time.ms]);
      if (time.failed) failed.set(step, (failed.get(step) ?? 0) + time.failed);
      mark(step, row.runId);
    }
  }
  const timed = rows.filter((r) => r.story?.timeline.writtenMs !== undefined);
  const polishedRuns = rows.filter((r) => r.story?.summary);
  const avg = (values: number[]) => (values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100 : 0);
  return {
    runs: rows.length,
    projects: new Set(rows.map(projectKey)).size,
    cost: summarizeValues(rows.map((r) => r.costUsd.total)),
    billable: summarizeValues(rows.map((r) => r.costUsd.billable)),
    unbilled: summarizeValues(rows.map((r) => r.costUsd.unbilled)),
    sparks: summarizeValues(rows.map((r) => r.sparksCharged), 2),
    wait: summarizeValues(rows.map((r) => r.durationMs), 0),
    firstWords: summarizeValues(
      rows.map((r) => r.story?.timeline.firstWordsMs).filter((v): v is number => typeof v === "number"),
      0,
    ),
    polish: summarizeValues(
      timed.map((r) => Math.max(0, r.durationMs - (r.story!.timeline.writtenMs ?? r.durationMs))),
      0,
    ),
    steps: STEP_ORDER.filter((step) => ran.has(step)).map((step) => ({
      step,
      runs: ran.get(step)!.size,
      share: rows.length ? ran.get(step)!.size / rows.length : 0,
      cost: summarizeValues(perStepCost.get(step) ?? []),
      ms: summarizeValues(perStepMs.get(step) ?? [], 0),
      failed: failed.get(step) ?? 0,
    })),
    changes: {
      editorFixes: avg(polishedRuns.map((r) => r.story!.summary!.editorFixes)),
      reviewFixes: avg(polishedRuns.map((r) => r.story!.summary!.reviewFixes)),
      verseFixes: avg(polishedRuns.map((r) => r.story!.summary!.verseFixes)),
      lineEdits: avg(polishedRuns.map((r) => r.story!.summary!.lineEdits)),
      revisedShare: avg(polishedRuns.map((r) => (r.story!.summary!.revised ? 1 : 0))),
    },
  };
}

export interface ProjectRollup {
  key: string;
  uid: string;
  projectId?: string;
  runs: number;
  costUsd: number;
  unbilledUsd: number;
  sparks: number;
  waitMs: number;
  ageRangeId?: string;
  verse: boolean;
  lastAt: number;
}

/** The runs per project, for picking projects to add up: costliest first. */
export function projectRollups(rows: readonly PipelineRunRow[]): ProjectRollup[] {
  const by = new Map<string, ProjectRollup>();
  for (const row of rows) {
    const key = projectKey(row);
    const known = by.get(key) ?? {
      key,
      uid: row.uid,
      ...(row.projectId ? { projectId: row.projectId } : {}),
      runs: 0,
      costUsd: 0,
      unbilledUsd: 0,
      sparks: 0,
      waitMs: 0,
      verse: false,
      lastAt: 0,
    };
    known.runs += 1;
    known.costUsd += row.costUsd.total;
    known.unbilledUsd += row.costUsd.unbilled;
    known.sparks += row.sparksCharged;
    known.waitMs += row.durationMs;
    known.verse ||= row.story?.verse === true;
    known.ageRangeId ??= row.story?.ageRangeId;
    known.lastAt = Math.max(known.lastAt, row.at);
    by.set(key, known);
  }
  return [...by.values()].sort((a, b) => b.costUsd - a.costUsd);
}

export const PRICE_STATISTICS = ["median", "mean", "p75", "p90"] as const;
export type PriceStatistic = (typeof PRICE_STATISTICS)[number];

export interface MeasuredPrice {
  runs: number;
  /** The cost the price is based on, per run, USD. */
  basisUsd: number;
  /** Sparks at the configured peg and markup for that cost. */
  suggestedSparks: number;
  /** What one run brings in at that suggested price, minus the run's average cost, USD. */
  marginUsd: number;
}

/**
 * A Spark price from what runs really cost: per run (not per provider call),
 * on all of the cost (`full`, the absorbed checks included) or only the part
 * the parent asked for (`requested`). Null with no runs.
 */
export function measuredPrice(
  rows: readonly PipelineRunRow[],
  config: Pick<SparksConfig, "sparkValueUsd" | "markupMultiplier">,
  options: { basis: "full" | "requested"; statistic: PriceStatistic },
): MeasuredPrice | null {
  const ok = rows.filter((r) => r.outcome === "ok");
  if (ok.length === 0) return null;
  const costs = ok.map((r) => (options.basis === "full" ? r.costUsd.total : r.costUsd.billable));
  const stat = summarizeValues(costs, 6);
  const basisUsd = options.statistic === "mean" ? stat.avg : options.statistic === "p75" ? stat.p75 : options.statistic === "p90" ? stat.p90 : stat.median;
  const suggestedSparks = sparksForCostUsd(config as SparksConfig, basisUsd);
  const averageCost = summarizeValues(ok.map((r) => r.costUsd.total), 6).avg;
  return {
    runs: ok.length,
    basisUsd,
    suggestedSparks,
    marginUsd: Math.round((suggestedSparks * config.sparkValueUsd - averageCost) * 10000) / 10000,
  };
}

/** The translation steps, as the admin reads them. */
export const TRANSLATION_STEP_LABELS: Readonly<Record<string, string>> = {
  bookTranslate: "Translation",
  bookRepair: "Page repair",
  bookVerse: "Rhymes",
  bookNames: "Names",
  bookBackTranslate: "What it says",
  bookScope: "Edit scope",
  bookRevise: "One language changed",
};

export interface LanguageStepCost {
  lang: string;
  step: string;
  /** Runs this step ran in for this language. */
  runs: number;
  totalUsd: number;
  avgUsd: number;
}

/**
 * What each step costs per language, from steps booked per language
 * ("bookTranslate@de-DE"). Steps of the book as a whole (the style read) have
 * no language and are left out.
 */
export function costByLanguage(rows: readonly Pick<PipelineRunRow, "costUsd">[]): LanguageStepCost[] {
  const acc = new Map<string, { lang: string; step: string; runs: number; total: number }>();
  for (const row of rows) {
    for (const [label, usd] of Object.entries(row.costUsd.byStep ?? {})) {
      const at = label.indexOf("@");
      if (at < 0) continue;
      const step = label.slice(0, at);
      const lang = label.slice(at + 1);
      if (!lang) continue;
      const key = `${lang}|${step}`;
      const known = acc.get(key) ?? { lang, step, runs: 0, total: 0 };
      known.runs += 1;
      known.total += usd;
      acc.set(key, known);
    }
  }
  return [...acc.values()]
    .map((entry) => ({ lang: entry.lang, step: entry.step, runs: entry.runs, totalUsd: entry.total, avgUsd: entry.runs > 0 ? entry.total / entry.runs : 0 }))
    .sort((a, b) => a.lang.localeCompare(b.lang) || a.step.localeCompare(b.step));
}
