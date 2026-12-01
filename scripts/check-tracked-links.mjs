/**
 * check-tracked-links.mjs — assert existing arrival URLs still work and the new
 * `/go/{slug}` links behave.
 *
 *   yarn check:tracked-links
 *
 * Offline and deterministic. Bundles the shipped modules with esbuild, like the
 * other checks. `platform/acquisition` imports the backend client for its POST,
 * which pulls in the Firebase browser SDK; the checks only use its pure URL
 * helpers, so that one import is replaced with a stub.
 */
import { build } from "esbuild";
import { mkdirSync, rmSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const ENTRY = join(HERE, "tracked-link-invariants.ts");

const outDir = join(HERE, "..", "node_modules", ".cache", "childbooks-tracked-links");
const outFile = join(outDir, "invariants.mjs");
mkdirSync(outDir, { recursive: true });

const stubBackend = {
  name: "stub-backend",
  setup(b) {
    b.onResolve({ filter: /^\.\/backend$/ }, (args) =>
      args.importer.includes("platform") ? { path: "backend-stub", namespace: "stub" } : undefined,
    );
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
      contents: "export async function backendFetch() { throw new Error('offline check'); }",
      loader: "js",
    }));
  },
};

try {
  await build({
    entryPoints: [ENTRY],
    outfile: outFile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    external: ["zod"],
    plugins: [stubBackend],
    logLevel: "warning",
  });
  console.log("Tracked link invariants\n");
  await import(pathToFileURL(outFile).href);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
