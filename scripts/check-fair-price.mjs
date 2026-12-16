/**
 * check-fair-price.mjs — the fair-price guarantee: when a finished job counts as overcharged,
 * how much goes back and how a refund is split; the ledger and arrival rules beside it.
 *
 *   yarn check:fair-price
 *
 * Offline and deterministic: pure functions, no Firestore, no network.
 */
import { build } from "esbuild";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "node_modules", ".cache", "childbooks-fair-price");
const outFile = join(outDir, "invariants.mjs");
mkdirSync(outDir, { recursive: true });

try {
  await build({
    entryPoints: [join(here, "fair-price-invariants.ts")],
    outfile: outFile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    external: ["zod"],
    // The studio's design code imports its fonts' stylesheets; Node has no use for them.
    loader: { ".css": "empty" },
    // The app's state modules reach packages that load Node built-ins with require().
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
    logLevel: "warning",
  });
  console.log("Fair-price invariants\n");
  await import(pathToFileURL(outFile).href);
} catch (error) {
  console.error(error instanceof Error ? (process.env.CHECK_STACK ? error.stack : error.message) : error);
  process.exitCode = 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
