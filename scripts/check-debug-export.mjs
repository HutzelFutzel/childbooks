/**
 * check-debug-export.mjs — the per-book admin debug export stays complete: every data store
 * the code touches is either exported or skipped with a reason, every section has a collector,
 * the route is gated on personal-data access, and the sanitizer/Markdown behave.
 *
 *   yarn check:debug-export
 *
 * Offline and deterministic: the source tree is scanned as text; the rest is pure code.
 */
import { build } from "esbuild";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "node_modules", ".cache", "childbooks-debug-export");
const outFile = join(outDir, "invariants.mjs");
mkdirSync(outDir, { recursive: true });

try {
  await build({
    entryPoints: [join(here, "debug-export-invariants.ts")],
    outfile: outFile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    external: ["zod"],
    logLevel: "warning",
  });
  console.log("Debug export invariants\n");
  await import(pathToFileURL(outFile).href);
} catch (error) {
  console.error(error instanceof Error ? (process.env.CHECK_STACK ? error.stack : error.message) : error);
  process.exitCode = 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
