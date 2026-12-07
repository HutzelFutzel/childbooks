/**
 * check-admin-routes.mjs — assert every admin screen keeps a home and every
 * old admin URL still lands on it.
 *
 *   yarn check:admin-routes
 *
 * Offline and deterministic. Bundles the shipped route registry
 * (`books-frontend/src/ui/admin/adminRoutes.tsx`) with esbuild and runs
 * `admin-routes-invariants.ts` against it.
 */
import { build } from "esbuild";
import { mkdirSync, rmSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const ENTRY = join(HERE, "admin-routes-invariants.ts");
// Inside the repo so the bundle resolves react, next, lucide-react from node_modules.
const outDir = join(HERE, "..", "node_modules", ".cache", "childbooks-admin-routes");
// CommonJS output: Node resolves `next/navigation` and friends without file extensions.
const outFile = join(outDir, "invariants.cjs");
mkdirSync(outDir, { recursive: true });

try {
  await build({
    entryPoints: [ENTRY],
    outfile: outFile,
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node20",
    jsx: "automatic",
    packages: "external",
    logLevel: "warning",
  });
  console.log("Admin route invariants\n");
  await import(pathToFileURL(outFile).href);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
