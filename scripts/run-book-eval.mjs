/**
 * run-book-eval.mjs — bundles scripts/book-eval/eval.ts and runs it.
 *
 *   yarn eval:book [--case <name>] [--label <name>] [--no-critic] [--rescore <dir>] [--rate <dir>] …
 *
 * Live: it makes whole books with the real models through the local emulator
 * stack (`yarn dev:all`, storage emulated). Not part of CI. See the header of
 * scripts/book-eval/eval.ts for every option and docs/PICTURE_BOOK_EVAL_DESIGN.md.
 */
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "book-eval", ".build");
const outFile = join(outDir, "eval.mjs");
mkdirSync(outDir, { recursive: true });

let code = 1;
try {
  await build({
    entryPoints: [join(here, "book-eval", "eval.ts")],
    outfile: outFile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    external: ["zod", "sharp", "firebase-admin", "pdf-lib", "puppeteer-core"],
    logLevel: "warning",
  });
  // Node's own fetch ignores HTTPS_PROXY unless asked; harmless without a proxy.
  const env = { ...process.env, NODE_USE_ENV_PROXY: process.env.NODE_USE_ENV_PROXY ?? "1" };
  code = spawnSync(process.execPath, ["--no-warnings", outFile, ...process.argv.slice(2)], { stdio: "inherit", env }).status ?? 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
process.exitCode = code;
