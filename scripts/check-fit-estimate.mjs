/**
 * Offline check that the page plan's estimate of how much a page holds is
 * never more hopeful than the editor's layout. Bundles the shipped modules
 * so it exercises the same code the studio runs.
 */
import { build } from "esbuild";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "node_modules", ".cache", "childbooks-fit-estimate");
const outFile = join(outDir, "invariants.mjs");
mkdirSync(outDir, { recursive: true });

try {
  await build({
    entryPoints: [join(here, "fit-estimate-invariants.ts")],
    outfile: outFile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    external: ["zod", "@pdf-lib/fontkit"],
    // The font module lazy-loads stylesheets; measuring needs none of them.
    loader: { ".css": "empty", ".woff": "empty", ".woff2": "empty" },
    logLevel: "warning",
  });
  await import(pathToFileURL(outFile).href);
} catch (error) {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
