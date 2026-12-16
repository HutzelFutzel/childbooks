"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Download, Loader2, RefreshCw } from "lucide-react";
import { Button } from "../../components/Button";
import { Input } from "../../components/Input";
import { Select } from "../../components/Select";
import { backendFetch } from "../../../platform/backend";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { TEXT_ACTIONS } from "../../../core/ai/actions";
import { estimateForAction } from "../../../core/config/sparks";
import { waitKey, type WaitAction } from "../../../core/config/latencyStats";
import type { StatSummary, Timeframe } from "../../../core/analytics/types";
import {
  PRICE_STATISTICS,
  STORY_STEP_LABELS,
  filterPipelineRuns,
  measuredPrice,
  pipelineStats,
  projectKey,
  projectRollups,
  summarizeValues,
  type PipelineFilter,
  type PipelineRunRow,
  type PriceStatistic,
  costByLanguage,
  TRANSLATION_STEP_LABELS,
} from "../../../core/analytics/storyPipeline";
import { downloadCsv } from "./csv";
import { fmtDateTime, fmtNumber, fmtPct, fmtUsd } from "./format";
import { RangePicker } from "./RangePicker";

const DAY_MS = 24 * 60 * 60 * 1000;

const ACTION_LABELS: Record<string, string> = Object.fromEntries(TEXT_ACTIONS.map((a) => [a.id, a.label]));

const WAIT_CLOCKS: { id: WaitAction; label: string }[] = [
  { id: "storyDraft", label: "Story (prose)" },
  { id: "storyDraftVerse", label: "Story (rhyming)" },
  { id: "storyEdit", label: "Story edit" },
  { id: "screenplay", label: "Page plan" },
  { id: "storyAnalysis", label: "Reading a story" },
  { id: "guideExtractCast", label: "Finding the people" },
];

/** A wait as a person reads it: 48s, 3m 20s. */
function fmtWait(ms: number): string {
  if (!(ms > 0)) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

function rangeOf(timeframe: Timeframe, from: number, to: number): { from: number; to: number } {
  const now = Date.now();
  if (timeframe === "custom") return { from, to };
  if (timeframe === "today") {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return { from: start.getTime(), to: now };
  }
  return { from: now - (timeframe === "7d" ? 7 : 30) * DAY_MS, to: now };
}

/**
 * What writing a story costs us and how long each step takes, per step, for
 * any window, kind of story, age band, model or hand-picked set of books.
 * Admin only. Also suggests a Spark price per text action from the measured
 * cost per run, and shows the wait clocks the studio tells parents.
 */
export function StoryPipelineCard() {
  const [timeframe, setTimeframe] = useState<Timeframe>("30d");
  const [custom, setCustom] = useState(() => ({ from: Date.now() - 30 * DAY_MS, to: Date.now() }));
  const [rows, setRows] = useState<PipelineRunRow[]>([]);
  const [capped, setCapped] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<PipelineFilter>({ action: "storyDraft", form: "any" });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [onlySelected, setOnlySelected] = useState(false);
  const [basis, setBasis] = useState<"full" | "requested">("full");
  const [statistic, setStatistic] = useState<PriceStatistic>("median");
  const sparks = useAppConfigStore((s) => s.sparks);
  const latency = useAppConfigStore((s) => s.latencyStats);

  const load = useCallback(async () => {
    const { from, to } = rangeOf(timeframe, custom.from, custom.to);
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ from: String(from), to: String(to) });
      const res = await backendFetch(`/admin/analytics/story-pipeline?${qs.toString()}`);
      if (!res.ok) throw new Error(`Couldn't load the story runs (${res.status}).`);
      const body = (await res.json()) as { runs: PipelineRunRow[]; capped: boolean };
      setRows(body.runs ?? []);
      setCapped(Boolean(body.capped));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load the story runs.");
    } finally {
      setLoading(false);
    }
  }, [timeframe, custom.from, custom.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const options = useMemo(() => {
    const uniq = (values: (string | undefined)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))].sort();
    return {
      actions: uniq(rows.map((r) => r.action)),
      ages: uniq(rows.map((r) => r.story?.ageRangeId)),
      models: uniq(rows.map((r) => r.textModel)),
    };
  }, [rows]);

  // Everything but the project pick: the project list shows what the other filters leave.
  const filtered = useMemo(() => filterPipelineRuns(rows, filter), [rows, filter]);
  const projects = useMemo(() => projectRollups(filtered), [filtered]);
  const shown = useMemo(
    () => (onlySelected && selected.size > 0 ? filterPipelineRuns(filtered, { projects: selected }) : filtered),
    [filtered, onlySelected, selected],
  );
  const stats = useMemo(() => pipelineStats(shown), [shown]);
  const byLanguage = useMemo(() => costByLanguage(shown), [shown]);
  const price = useMemo(() => measuredPrice(shown, sparks, { basis, statistic }), [shown, sparks, basis, statistic]);
  const currentPrice = filter.action ? estimateForAction(sparks, filter.action) : null;
  const pricing = filter.action ? sparks.actions[filter.action]?.mode ?? "free" : null;

  const set = (patch: Partial<PipelineFilter>) => setFilter((f) => ({ ...f, ...patch }));
  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const exportCsv = () =>
    downloadCsv(
      `story-pipeline-${new Date().toISOString().slice(0, 10)}.csv`,
      shown.map((r) => ({
        at: new Date(r.at).toISOString(),
        runId: r.runId,
        uid: r.uid,
        projectId: r.projectId ?? "",
        action: r.action,
        outcome: r.outcome,
        ageRangeId: r.story?.ageRangeId ?? "",
        verse: r.story ? String(r.story.verse) : "",
        model: r.textModel ?? "",
        costUsd: r.costUsd.total,
        billableUsd: r.costUsd.billable,
        absorbedUsd: r.costUsd.unbilled,
        sparks: r.sparksCharged,
        waitMs: r.durationMs,
        firstWordsMs: r.story?.timeline.firstWordsMs ?? "",
        ...Object.fromEntries(Object.entries(r.costUsd.byStep).map(([step, usd]) => [`cost_${step}`, usd])),
        ...Object.fromEntries(Object.entries(r.story?.timeline.steps ?? {}).map(([step, t]) => [`ms_${step}`, t?.ms ?? ""])),
      })),
    );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <RangePicker
          timeframe={timeframe}
          from={custom.from}
          to={custom.to}
          onPreset={setTimeframe}
          onRange={(from, to) => {
            setCustom({ from, to });
            setTimeframe("custom");
          }}
        />
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" leftIcon={<Download className="size-4" />} onClick={exportCsv} disabled={shown.length === 0}>
            CSV
          </Button>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />}
            onClick={() => void load()}
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Select
          aria-label="Action"
          value={filter.action ?? ""}
          onChange={(e) => set({ action: e.target.value || undefined })}
          options={[{ value: "", label: "All text actions" }, ...options.actions.map((a) => ({ value: a, label: ACTION_LABELS[a] ?? a }))]}
        />
        <Select
          aria-label="Kind of story"
          value={filter.form ?? "any"}
          onChange={(e) => set({ form: e.target.value as PipelineFilter["form"] })}
          options={[
            { value: "any", label: "Prose and rhyming" },
            { value: "prose", label: "Prose only" },
            { value: "verse", label: "Rhyming only" },
          ]}
        />
        <Select
          aria-label="Age band"
          value={filter.ageRangeId ?? ""}
          onChange={(e) => set({ ageRangeId: e.target.value || undefined })}
          options={[{ value: "", label: "Every age band" }, ...options.ages.map((a) => ({ value: a, label: a }))]}
        />
        <Select
          aria-label="Writer model"
          value={filter.model ?? ""}
          onChange={(e) => set({ model: e.target.value || undefined })}
          options={[{ value: "", label: "Every writer model" }, ...options.models.map((m) => ({ value: m, label: m }))]}
        />
        <Input aria-label="User id" placeholder="User id" value={filter.uid ?? ""} onChange={(e) => set({ uid: e.target.value.trim() || undefined })} />
      </div>

      {error && (
        <p className="flex items-center gap-2 rounded-2xl bg-danger-50 p-3 text-sm text-danger-700">
          <AlertTriangle className="size-4" /> {error}
        </p>
      )}
      {loading && rows.length === 0 && (
        <p className="flex items-center gap-2 text-sm text-ink-500">
          <Loader2 className="size-4 animate-spin" /> Loading story runs…
        </p>
      )}
      {capped && <p className="text-xs text-ink-500">Only the newest runs of this window were read. Pick a shorter window to see all of them.</p>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Runs" value={fmtNumber(stats.runs)} note={`${fmtNumber(stats.projects)} books`} />
        <Tile label="Cost per run" value={fmtUsd(stats.cost.avg)} note={`median ${fmtUsd(stats.cost.median)} · p90 ${fmtUsd(stats.cost.p90)}`} />
        <Tile label="Absorbed by us per run" value={fmtUsd(stats.unbilled.avg)} note={`${fmtPct(stats.cost.avg ? stats.unbilled.avg / stats.cost.avg : 0)} of the cost · checks, editor, rhymes`} />
        <Tile label="Sparks charged per run" value={stats.sparks.avg.toFixed(1)} note={`total ${fmtNumber(stats.sparks.total)}`} />
        <Tile label="Whole wait" value={fmtWait(stats.wait.median)} note={`median · p90 ${fmtWait(stats.wait.p90)}`} />
        <Tile label="Until the first words" value={fmtWait(stats.firstWords.median)} note={`median · p90 ${fmtWait(stats.firstWords.p90)}`} />
        <Tile label="Polish after the writing" value={fmtWait(stats.polish.median)} note={`median · p90 ${fmtWait(stats.polish.p90)}`} />
        <Tile
          label="What the polish changed"
          value={`${stats.changes.editorFixes + stats.changes.reviewFixes + stats.changes.lineEdits + stats.changes.verseFixes} per run`}
          note={`editor ${stats.changes.editorFixes} · lines ${stats.changes.lineEdits} · rhymes ${stats.changes.verseFixes} · rewritten ${fmtPct(stats.changes.revisedShare)}`}
        />
      </div>

      <Section title="Per step" hint="Cost and time of each step in the runs it ran in. Time is the step's own; steps after the writing run side by side, so they overlap.">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-ink-500">
            <tr>
              <th className="py-2 pr-3 font-medium">Step</th>
              <th className="py-2 pr-3 font-medium">Ran in</th>
              <th className="py-2 pr-3 font-medium">Avg cost</th>
              <th className="py-2 pr-3 font-medium">Median</th>
              <th className="py-2 pr-3 font-medium">p90</th>
              <th className="py-2 pr-3 font-medium">Share of cost</th>
              <th className="py-2 pr-3 font-medium">Median time</th>
              <th className="py-2 pr-3 font-medium">p90 time</th>
              <th className="py-2 font-medium">Failed</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-900/5">
            {stats.steps.map((s) => (
              <tr key={s.step}>
                <td className="py-2 pr-3 font-medium text-ink-900">{STORY_STEP_LABELS[s.step]}</td>
                <td className="py-2 pr-3">{fmtPct(s.share)}</td>
                <td className="py-2 pr-3">{fmtUsd(s.cost.avg)}</td>
                <td className="py-2 pr-3">{fmtUsd(s.cost.median)}</td>
                <td className="py-2 pr-3">{fmtUsd(s.cost.p90)}</td>
                <td className="py-2 pr-3">{fmtPct(stats.cost.total ? s.cost.total / stats.cost.total : 0)}</td>
                <td className="py-2 pr-3">{fmtWait(s.ms.median)}</td>
                <td className="py-2 pr-3">{fmtWait(s.ms.p90)}</td>
                <td className="py-2">{s.failed || "—"}</td>
              </tr>
            ))}
            {stats.steps.length === 0 && (
              <tr>
                <td colSpan={9} className="py-3 text-ink-500">
                  No steps recorded for these runs. Runs from before the step timeline only show their cost per step.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Section>

      {filter.action && (
        <Section
          title={`Measured price: ${ACTION_LABELS[filter.action] ?? filter.action}`}
          hint="A Spark price from what a run really costs (per run, not per provider call), at the configured Spark value and markup. Change the price in Sparks → Action pricing."
        >
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-xs text-ink-500">
              <span>Based on</span>
              <Select
                value={basis}
                onChange={(e) => setBasis(e.target.value as "full" | "requested")}
                options={[
                  { value: "full", label: "All of the cost (absorbed checks included)" },
                  { value: "requested", label: "Only what the parent asked for" },
                ]}
              />
            </label>
            <label className="space-y-1 text-xs text-ink-500">
              <span>Statistic</span>
              <Select
                value={statistic}
                onChange={(e) => setStatistic(e.target.value as PriceStatistic)}
                options={PRICE_STATISTICS.map((s) => ({ value: s, label: s === "mean" ? "Average" : s === "median" ? "Median" : s.toUpperCase() }))}
              />
            </label>
          </div>
          {price ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-4">
              <Tile label="Cost it is based on" value={fmtUsd(price.basisUsd)} note={`${fmtNumber(price.runs)} finished runs`} />
              <Tile label="Suggested price" value={`${price.suggestedSparks} ✦`} note={`margin per run ${fmtUsd(price.marginUsd)}`} />
              <Tile label="Price today" value={currentPrice === null ? "—" : `${currentPrice} ✦`} note={pricing ? `mode: ${pricing}` : ""} />
              <Tile
                label="Margin per run today"
                value={currentPrice === null ? "—" : fmtUsd(currentPrice * sparks.sparkValueUsd - summarizeValues(shown.filter((r) => r.outcome === "ok").map((r) => r.costUsd.total), 6).avg)}
                note="Spark value minus the average cost"
              />
            </div>
          ) : (
            <p className="mt-3 text-sm text-ink-500">No finished runs to measure.</p>
          )}
        </Section>
      )}

      {byLanguage.length > 0 && (
        <Section
          title="By language"
          hint="Books in several languages: what each step costs per language, over the runs shown. The style read of a parent's own story belongs to the book, not a language, and is not listed."
        >
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-ink-500">
              <tr>
                <th className="py-2 pr-3 font-medium">Language</th>
                <th className="py-2 pr-3 font-medium">Step</th>
                <th className="py-2 pr-3 font-medium">Runs</th>
                <th className="py-2 pr-3 font-medium">Per run</th>
                <th className="py-2 font-medium">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-900/5">
              {byLanguage.map((row) => (
                <tr key={`${row.lang}|${row.step}`}>
                  <td className="py-1.5 pr-3 font-mono text-xs text-ink-700">{row.lang}</td>
                  <td className="py-1.5 pr-3">{TRANSLATION_STEP_LABELS[row.step] ?? row.step}</td>
                  <td className="py-1.5 pr-3">{fmtNumber(row.runs)}</td>
                  <td className="py-1.5 pr-3">{fmtUsd(row.avgUsd)}</td>
                  <td className="py-1.5">{fmtUsd(row.totalUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      <Section
        title="Books"
        hint="Tick books to add them up: the figures above then cover only the ticked ones."
        action={
          <label className="flex items-center gap-2 text-sm text-ink-700">
            <input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} className="size-4 accent-brand-600" />
            Only ticked books ({selected.size})
          </label>
        }
      >
        <div className="max-h-96 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white text-left text-xs text-ink-500">
              <tr>
                <th className="py-2 pr-3 font-medium" />
                <th className="py-2 pr-3 font-medium">Book</th>
                <th className="py-2 pr-3 font-medium">Age</th>
                <th className="py-2 pr-3 font-medium">Runs</th>
                <th className="py-2 pr-3 font-medium">Cost</th>
                <th className="py-2 pr-3 font-medium">Absorbed</th>
                <th className="py-2 pr-3 font-medium">Sparks</th>
                <th className="py-2 pr-3 font-medium">Avg wait</th>
                <th className="py-2 font-medium">Last run</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-900/5">
              {projects.slice(0, 300).map((p) => (
                <tr key={p.key}>
                  <td className="py-1.5 pr-3">
                    <input
                      type="checkbox"
                      aria-label={`Add up ${p.projectId ?? p.uid}`}
                      checked={selected.has(p.key)}
                      onChange={() => toggle(p.key)}
                      className="size-4 accent-brand-600"
                    />
                  </td>
                  <td className="py-1.5 pr-3 font-mono text-xs text-ink-700">
                    {p.projectId ?? "—"}
                    {p.verse && <span className="ml-1.5 rounded-full bg-magic-50 px-1.5 py-0.5 font-sans text-xs text-magic-700">rhymes</span>}
                  </td>
                  <td className="py-1.5 pr-3">{p.ageRangeId ?? "—"}</td>
                  <td className="py-1.5 pr-3">{p.runs}</td>
                  <td className="py-1.5 pr-3">{fmtUsd(p.costUsd)}</td>
                  <td className="py-1.5 pr-3">{fmtUsd(p.unbilledUsd)}</td>
                  <td className="py-1.5 pr-3">{fmtNumber(p.sparks)}</td>
                  <td className="py-1.5 pr-3">{fmtWait(p.waitMs / p.runs)}</td>
                  <td className="py-1.5 text-xs text-ink-500">{fmtDateTime(p.lastAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {selected.size > 0 && (
          <div className="mt-3 flex justify-end">
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
              Clear ticks
            </Button>
          </div>
        )}
      </Section>

      <Section title="Wait clocks" hint="What the studio tells parents ('usually about…'): the middle and the 90th percentile of the last 10 waits.">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-ink-500">
            <tr>
              <th className="py-2 pr-3 font-medium">Wait</th>
              <th className="py-2 pr-3 font-medium">Samples</th>
              <th className="py-2 pr-3 font-medium">Usually</th>
              <th className="py-2 font-medium">90% done by</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-900/5">
            {WAIT_CLOCKS.map(({ id, label }) => {
              const samples = latency.stats[waitKey(id)]?.samples ?? [];
              const stat: StatSummary = summarizeValues(samples.slice(-10), 0);
              return (
                <tr key={id}>
                  <td className="py-2 pr-3 font-medium text-ink-900">{label}</td>
                  <td className="py-2 pr-3">{samples.length}</td>
                  <td className="py-2 pr-3">{samples.length >= 4 ? fmtWait(stat.median) : "too few yet"}</td>
                  <td className="py-2">{samples.length >= 4 ? fmtWait(stat.p90) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Section>
    </div>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-2xl border border-ink-900/8 bg-white p-4">
      <p className="text-xs font-medium text-ink-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-ink-900">{value}</p>
      {note && <p className="mt-0.5 text-xs text-ink-500">{note}</p>}
    </div>
  );
}

function Section({ title, hint, action, children }: { title: string; hint?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-ink-900/8 bg-white p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-ink-900">{title}</h3>
          {hint && <p className="mt-0.5 text-xs text-ink-500">{hint}</p>}
        </div>
        {action}
      </div>
      <div className="overflow-x-auto">{children}</div>
    </section>
  );
}
