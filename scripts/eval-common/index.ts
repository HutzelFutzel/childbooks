/* eslint-disable no-console */
/**
 * What the live evaluations share: command-line options, provider keys, the
 * provider HTTP binding with per-call parameters and a call log, and a small
 * worker pool. Used by `scripts/screenplay-eval` and `scripts/book-eval`.
 *
 * Nothing here is part of the product or of CI.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setProviderHttp } from "../../books-frontend/src/core/providers/httpContext";
import { applyTextParams } from "../../books-frontend/src/core/providers/textParams";
import type { TextCallParams } from "../../books-frontend/src/core/config/modelConfig";
import type { ProviderId } from "../../books-frontend/src/core/config/options";

// ── Command line ─────────────────────────────────────────────────────────────

export function cli(argv: string[] = process.argv.slice(2)) {
  return {
    args: argv,
    flag: (name: string) => argv.includes(`--${name}`),
    option: (name: string) => {
      const at = argv.indexOf(`--${name}`);
      return at >= 0 ? argv[at + 1] : undefined;
    },
  };
}

// ── Keys ─────────────────────────────────────────────────────────────────────

/** `functions/.env.local` of this checkout and, from a worktree, of the main checkout. */
export function envFiles(from: string): string[] {
  const files: string[] = [];
  const top = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: from, encoding: "utf8" });
  if (top.status === 0) files.push(join(top.stdout.trim(), "functions", ".env.local"));
  const common = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: from, encoding: "utf8" });
  if (common.status === 0) files.push(join(dirname(common.stdout.trim()), "functions", ".env.local"));
  return [...new Set(files)];
}

/** A variable from the environment, or from `functions/.env.local`. */
export function envValue(name: string, from: string): string | undefined {
  if (process.env[name]) return process.env[name];
  for (const file of envFiles(from)) {
    if (!existsSync(file)) continue;
    const line = readFileSync(file, "utf8").split("\n").find((l) => l.startsWith(`${name}=`));
    const value = line?.slice(name.length + 1).trim().replace(/^["']|["']$/g, "");
    if (value) return value;
  }
  return undefined;
}

export function apiKey(provider: ProviderId, from: string): string {
  const name = provider === "google" ? "GOOGLE_API_KEY" : "OPENAI_API_KEY";
  const value = envValue(name, from);
  if (!value) throw new Error(`Set ${name}, or put it in functions/.env.local.`);
  return value;
}

// ── Provider HTTP ────────────────────────────────────────────────────────────

export const UPSTREAM: Record<ProviderId, string> = {
  openai: "https://api.openai.com",
  google: "https://generativelanguage.googleapis.com",
};

/** The parameters of the call being made, and what it logged. */
export interface CallContext {
  provider: ProviderId;
  params: TextCallParams;
  calls: number;
  /** One line per notable event: Gemini budgets, pipeline warnings, hooks' notes. */
  log: string[];
}

export const callParams = new AsyncLocalStorage<CallContext>();

export function newCallContext(provider: ProviderId, params: TextCallParams = {}): CallContext {
  return { provider, params, calls: 0, log: [] };
}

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

/**
 * Bind the providers to the real APIs. Each call made inside `callParams.run`
 * gets that context's text parameters, is counted, and may be inspected by
 * `onResponse` (for an eval's own notes). The pipeline's warnings go into the
 * running context's log instead of the console.
 */
export function installProviderHttp(onResponse?: (ctx: CallContext, url: string, body: string, response: Response) => void): void {
  const warn = console.warn.bind(console);
  console.warn = (...parts: unknown[]) => {
    const ctx = callParams.getStore();
    if (ctx) ctx.log.push(parts.map(String).join(" ").slice(0, 400));
    else warn(...parts);
  };
  setProviderHttp({
    baseUrl: (provider) => UPSTREAM[provider],
    fetch: async (url, init) => {
      const ctx = callParams.getStore();
      if (ctx) ctx.calls++;
      const body = ctx && typeof init?.body === "string" ? applyTextParams(ctx.provider, url, init.body, ctx.params) : init?.body;
      const response = await fetch(url, { ...init, body });
      if (ctx && url.includes(":generateContent")) noteGeminiCall(ctx, typeof body === "string" ? body : "", response.clone());
      if (ctx && onResponse) onResponse(ctx, url, typeof body === "string" ? body : "", response);
      return response;
    },
  });
}

// ── Running and summing ──────────────────────────────────────────────────────

export async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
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

export const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : null);
export const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
export const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${Math.round(v * 100)}%`);
export const num = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toFixed(2));

/** The folder an eval's bundle runs from is `<eval>/.build`; its results live beside the sources. */
export function evalHome(builtDir: string): string {
  return builtDir.endsWith(".build") ? dirname(builtDir) : builtDir;
}
