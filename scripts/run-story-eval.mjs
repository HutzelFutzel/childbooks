/**
 * run-story-eval.mjs — bundles scripts/story-eval/eval.ts and runs it.
 *
 *   yarn eval:story [--case <name>] [--runs <n>] [--no-judge] [--provider <id>] [--model <id>] [--rescore <dir>] [--compare <summary.json>] [--label <name>]
 *
 * Live: it calls the real models with the keys from GOOGLE_API_KEY / OPENAI_API_KEY
 * or functions/.env.local. Not part of the checks that run in CI. See the header
 * of scripts/story-eval/eval.ts for every option.
 */
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "story-eval", ".build");
const outFile = join(outDir, "eval.mjs");
mkdirSync(outDir, { recursive: true });

let code = 1;
try {
  await build({
    entryPoints: [join(here, "story-eval", "eval.ts")],
    outfile: outFile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    external: ["zod"],
    logLevel: "warning",
  });
  code = spawnSync(process.execPath, [outFile, ...process.argv.slice(2)], { stdio: "inherit" }).status ?? 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
process.exitCode = code;
