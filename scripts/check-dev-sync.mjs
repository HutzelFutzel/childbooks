/**
 * check-dev-sync.mjs — assert the develop-only "Pull from production" sync
 * can't pull personal data, can't carry live Stripe ids into develop, only
 * reads production, and only writes to the local emulator.
 *
 *   yarn check:dev-sync
 *
 * Offline and deterministic: no Firestore, no credentials, no network (fetch is
 * stubbed). Bundled with esbuild so the checks run the shipped TypeScript in
 * functions/src/devSync. See `dev-sync-invariants.ts` for the list.
 */
import { build } from "esbuild";
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const ENTRY = join(HERE, "dev-sync-invariants.ts");

const outDir = join(ROOT, "node_modules", ".cache", "childbooks-dev-sync");
const outFile = join(outDir, "invariants.cjs");
mkdirSync(outDir, { recursive: true });

// The checks must never reach a real project, whatever the shell has set.
for (const k of [
  "GCLOUD_PROJECT",
  "GOOGLE_CLOUD_PROJECT",
  "FIREBASE_CONFIG",
  "GOOGLE_APPLICATION_CREDENTIALS",
  "DEV_SYNC_PROD_CREDENTIALS",
  "FUNCTIONS_EMULATOR",
  "FIRESTORE_EMULATOR_HOST",
]) {
  delete process.env[k];
}
process.env.DEV_SYNC_CHECK_ROOT = ROOT;

try {
  await build({
    entryPoints: [ENTRY],
    outfile: outFile,
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    packages: "external",
    logLevel: "warning",
  });
  console.log("Dev sync invariants\n");
  createRequire(import.meta.url)(outFile);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
}

process.on("beforeExit", () => rmSync(outDir, { recursive: true, force: true }));
