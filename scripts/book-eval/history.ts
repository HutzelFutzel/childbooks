/**
 * The run history: one line per run in `history.jsonl` (committed), so every
 * pipeline version and every model has its scores on record and a pull request
 * that changes the pipeline shows its effect in the diff.
 *
 * The pipeline version is a hash of everything the run's books were made from
 * besides the code: the admin configuration the emulators were seeded with
 * (prompt templates, audience and craft catalogues, generation tuning, model
 * slots, art styles). Two runs on the same commit with a changed configuration
 * are told apart by it.
 */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { appendFileSync, writeFileSync, existsSync, readFileSync } from "node:fs";

export interface ModelUse {
  provider: string;
  id: string;
  params?: Record<string, unknown>;
}

export interface HistoryLine {
  runId: string;
  at: string;
  label: string;
  commit: string;
  dirty: boolean;
  pipelineVersion: string;
  criticVersion: string;
  stories: string[];
  /** The model used for each action, e.g. pageIllustration, screenplay, critic. */
  models: Record<string, ModelUse>;
  /** Critic means per criterion over all books (spread criteria and book criteria). */
  critic: Record<string, number>;
  /** Code metrics over all books. */
  metrics: Record<string, number | null>;
  /** Defect counts by kind, per 10 pages. */
  defectsPer10Pages: Record<string, number>;
  costUsd: number | null;
  minutes: number;
  /** Agreement with the owner, per criterion, when ratings exist. */
  calibration?: { criterion: string; correlation: number | null; pairs: number; uncalibrated: boolean }[];
  note?: string;
}

/** Keys sorted at every level, so the same configuration always hashes the same. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

export function pipelineVersion(config: unknown): string {
  return createHash("sha256").update(JSON.stringify(canonical(config))).digest("hex").slice(0, 12);
}

export function gitState(cwd: string): { commit: string; dirty: boolean } {
  const commit = spawnSync("git", ["rev-parse", "--short=12", "HEAD"], { cwd, encoding: "utf8" }).stdout.trim() || "unknown";
  const status = spawnSync("git", ["status", "--porcelain", "--untracked-files=no"], { cwd, encoding: "utf8" }).stdout.trim();
  return { commit, dirty: status.length > 0 };
}

export function appendHistory(file: string, line: HistoryLine): void {
  appendFileSync(file, `${JSON.stringify(line)}\n`);
}

/** Puts a run's line in place of the one with the same run id (a resumed run), or appends it. */
export function replaceHistory(file: string, line: HistoryLine): void {
  const lines = readHistory(file);
  const at = lines.findIndex((l) => l.runId === line.runId);
  if (at < 0) return appendHistory(file, line);
  lines[at] = line;
  writeFileSync(file, lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
}

export function readHistory(file: string): HistoryLine[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as HistoryLine);
}
