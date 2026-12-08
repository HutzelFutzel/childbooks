/**
 * Live model probes from the command line — the same checks the admin's
 * "Test models" button and publish gate run, against the real provider APIs.
 *
 * It costs money, so it never runs by accident:
 *
 *   yarn probe:models                         # dry run: prints what would be called
 *   yarn probe:models --yes                   # run it (OPENAI_API_KEY / GOOGLE_API_KEY)
 *
 * Options:
 *   --config <file.json>        model config to test (an export of appConfig/models);
 *                               default: the shipped default config
 *   --tuning <file.json>        generation tuning (appConfig/generationTuning); default: shipped
 *   --provider openai|google    bind every text action and production image action to this provider
 *   --slot openai.text.fast=gpt-6.2-sol   set one slot (repeatable; also openai.image.slow=…)
 *   --text-only                 skip image probes (they cost about one to three images per model)
 *   --only <substring>          probe only models whose id contains this
 *   --out <file.json>           write the full report
 *
 * Requests go through the production request builder (`prepareTextRequest`) and
 * its one learned retry, so a "corrected" result means production would work but
 * the capability table (`textModelCapabilities.ts`) should get an entry.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { setProviderHttp } from "../books-frontend/src/core/providers/httpContext";
import { learnFromRejection, prepareTextRequest } from "../books-frontend/src/core/providers/textParams";
import type { ProviderId } from "../books-frontend/src/core/config/options";
import {
  createDefaultModelConfig,
  normalizeModelConfig,
  type ModelConfig,
  type TextCallParams,
  type TextSpeed,
  type ImageSpeed,
} from "../books-frontend/src/core/config/modelConfig";
import {
  createDefaultGenerationTuningConfig,
  normalizeGenerationTuningConfig,
} from "../books-frontend/src/core/config/generationTuning";
import {
  describeProbePlan,
  describeProbeProblems,
  PROBE_CHECK_LABELS,
  planModelProbes,
  probeCallCount,
  runProbes,
  type ProbeDeps,
} from "../books-frontend/src/core/ai/modelProbe";

// ---- Arguments ---------------------------------------------------------------------------------

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const option = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const options = (name: string) => argv.flatMap((a, i) => (a === `--${name}` && argv[i + 1] ? [argv[i + 1]!] : []));

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(2);
}

let config: ModelConfig = option("config")
  ? normalizeModelConfig(JSON.parse(readFileSync(option("config")!, "utf8")))
  : createDefaultModelConfig();
const tuning = option("tuning")
  ? normalizeGenerationTuningConfig(JSON.parse(readFileSync(option("tuning")!, "utf8")))
  : createDefaultGenerationTuningConfig();

const provider = option("provider");
if (provider) {
  if (provider !== "openai" && provider !== "google") fail(`--provider must be openai or google, not "${provider}".`);
  const p = provider as ProviderId;
  for (const action of Object.keys(config.textBindings) as (keyof ModelConfig["textBindings"])[]) {
    config.textBindings[action] = { ...config.textBindings[action], provider: p };
  }
  for (const action of Object.keys(config.imageBindings) as (keyof ModelConfig["imageBindings"])[]) {
    config.imageBindings[action] = { ...config.imageBindings[action], premium: { ...config.imageBindings[action].premium, provider: p } };
  }
}

for (const slot of options("slot")) {
  const m = /^(openai|google)\.(text|image|decision)\.(\w+)=(.+)$/.exec(slot);
  if (!m) fail(`--slot ${slot}: expected provider.text|image|decision.speed=model, e.g. openai.text.fast=gpt-6.2-sol`);
  const [, p, modality, speed, model] = m as unknown as [string, ProviderId, "text" | "image" | "decision", string, string];
  if (modality === "decision") (config.slots.decision[p] as Record<string, string>)[speed] = model;
  else if (modality === "text") (config.slots.text[p] as Record<TextSpeed, string>)[speed as TextSpeed] = model;
  else (config.slots.image[p] as Record<ImageSpeed, string>)[speed as ImageSpeed] = model;
}
config = normalizeModelConfig(config);

let plans = planModelProbes(config, tuning, config.capabilities);
if (flag("text-only")) plans = plans.filter((p) => p.kind === "text");
const only = option("only");
if (only) plans = plans.filter((p) => p.modelId.includes(only));

// ---- Dry run -----------------------------------------------------------------------------------

const calls = probeCallCount(plans);
console.log(`${plans.length} probes · ${calls.text} text calls · ${calls.image} image calls · ${calls.decision} decision calls\n`);
for (const p of plans) {
  const what =
    p.kind === "text"
      ? `reasoning ${p.params.reasoning ?? "default"}${p.params.temperature !== undefined ? ` · temp ${p.params.temperature}` : ""}${p.vision ? " · vision" : ""}`
      : describeProbePlan(p);
  console.log(`  ${p.kind.padEnd(8)} ${p.provider}:${p.modelId}  ${what}\n        ${p.actions.join(", ")}`);
}
if (!flag("yes")) {
  console.log("\nDry run. These calls cost money; add --yes to run them.");
  process.exit(0);
}

// ---- Live run ----------------------------------------------------------------------------------

const keys: Record<ProviderId, string | undefined> = {
  openai: process.env.OPENAI_API_KEY,
  google: process.env.GOOGLE_API_KEY ?? process.env.GEMINI_API_KEY,
};
const UPSTREAM: Record<ProviderId, string> = {
  openai: "https://api.openai.com",
  google: "https://generativelanguage.googleapis.com",
};

interface Scope {
  params: TextCallParams;
  failed: string[];
}
const scope = new AsyncLocalStorage<Scope>();

function providerFor(url: string): ProviderId | null {
  if (url.startsWith(UPSTREAM.openai)) return "openai";
  if (url.startsWith(UPSTREAM.google)) return "google";
  return null;
}

/** The production body preparation and its one learned retry (as `meteredFetch` does). */
async function probeFetch(url: string, init?: RequestInit): Promise<Response> {
  const p = providerFor(url);
  const s = scope.getStore();
  const original = typeof init?.body === "string" ? init.body : undefined;
  if (!p || !s || original === undefined) return fetch(url, init);
  const prepared = prepareTextRequest(p, url, original, s.params);
  let res = await fetch(url, { ...init, body: prepared.body });
  if (!res.ok) {
    const text = await res.clone().text().catch(() => "");
    let message = text;
    try {
      message = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? text;
    } catch {
      /* not JSON */
    }
    s.failed.push(`${res.status} ${message}`.slice(0, 300));
    if (learnFromRejection(p, prepared, res.status, message)) {
      res = await fetch(url, { ...init, body: prepareTextRequest(p, url, original, s.params).body });
    }
  }
  return res;
}

setProviderHttp({ baseUrl: (p) => UPSTREAM[p], fetch: probeFetch });

const deps: ProbeDeps = {
  credentials: (p) => (keys[p] ? { apiKey: keys[p]! } : null),
  scoped: async (params, fn) => {
    const s: Scope = { params, failed: [] };
    const value = await scope.run(s, fn);
    return { value, failedAttempts: s.failed };
  },
  sampleImage: async () => {
    const size = 1024;
    const data = Buffer.alloc(size * size * 3, 255);
    for (let y = 352; y < 672; y++) {
      for (let x = 352; x < 672; x++) {
        const i = (y * size + x) * 3;
        data[i + 1] = 40;
        data[i + 2] = 40;
      }
    }
    return (await sharp(data, { raw: { width: size, height: size, channels: 3 } }).png().toBuffer()).toString("base64");
  },
  holeMask: async (imageBase64) => {
    const page = Buffer.from(imageBase64, "base64");
    const { width = 1024, height = 1024 } = await sharp(page).metadata();
    const data = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const hole = x > width * 0.35 && x < width * 0.65 && y > height * 0.35 && y < height * 0.65;
        data[(y * width + x) * 4 + 3] = hole ? 0 : 255;
      }
    }
    return (await sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer()).toString("base64");
  },
};

const started = Date.now();
const results = await runProbes(plans, deps);
console.log("");
for (const r of results) {
  const mark = r.status === "pass" ? "✓" : r.status === "corrected" ? "!" : "✗";
  console.log(`${mark} ${r.provider}:${r.modelId}  (${r.actions.join(", ")})`);
  for (const c of r.checks) {
    const m = c.status === "pass" ? "✓" : c.status === "corrected" ? "!" : "✗";
    console.log(`    ${m} ${PROBE_CHECK_LABELS[c.name].padEnd(20)} ${(c.durationMs / 1000).toFixed(1)}s${c.detail ? `  ${c.detail}` : ""}`);
  }
}
const problems = describeProbeProblems(results);
const failed = results.filter((r) => r.status === "fail").length;
const corrected = results.filter((r) => r.status === "corrected").length;
console.log(
  `\n${results.length - failed - corrected} passed · ${corrected} needed a correction · ${failed} failed · ${((Date.now() - started) / 1000).toFixed(0)}s`,
);
if (corrected) console.log("A correction means production works, but textModelCapabilities.ts should get an entry for that model.");
if (option("out")) {
  writeFileSync(option("out")!, JSON.stringify({ config, results, problems }, null, 2));
  console.log(`Report written to ${option("out")}`);
}
if (failed) process.exitCode = 1;
