/**
 * check-library.mjs — assert the admin Library cannot show more than it should.
 *
 *   yarn check:library
 *
 * Offline and deterministic. It runs the SHIPPED preview builder
 * (`core/book/bookPreview.ts`) over a hand-made book seeded with things that must
 * never reach an admin (older versions, reference art, likeness photos, the design
 * layer), and reads the route table to confirm opening a book needs the
 * personal-data grant. Bundled with esbuild so the check runs the real code, not a
 * restatement of it.
 */
import { build } from "esbuild";
import { mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const ENTRY = join(HERE, "library-invariants.ts");
const outDir = join(HERE, "..", "node_modules", ".cache", "childbooks-library");
const outFile = join(outDir, "invariants.mjs");
mkdirSync(outDir, { recursive: true });

try {
  await build({
    entryPoints: [ENTRY],
    outfile: outFile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    external: ["zod"],
    logLevel: "warning",
  });
  console.log("Admin Library invariants\n");
  await import(pathToFileURL(outFile).href);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
