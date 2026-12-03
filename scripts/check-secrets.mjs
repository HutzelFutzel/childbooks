/**
 * check-secrets.mjs — assert the secret-handling invariants hold.
 *
 *   yarn check:secrets
 *
 * Offline and deterministic: no Secret Manager, no Firestore, no provider, no
 * credentials, no network (every call is answered by a stub). It runs the
 * SHIPPED modules — the runtime store, every feature that uses a secret, the
 * Secret Manager REST client and the admin API — and fails when a secret can
 * be read around the store, isn't used, doesn't reach the place it's for,
 * leaks into a status/log/audit line, or can be changed without passing every
 * gate. See `secret-invariants.ts` for the full list.
 *
 * Bundled with esbuild (like check-coupons.mjs) so the checks exercise the
 * real TypeScript, not a restatement of it. npm packages stay external and
 * resolve from the repo's node_modules; none of them is ever called.
 */
import { build } from "esbuild";
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const ENTRY = join(HERE, "secret-invariants.ts");

const outDir = join(ROOT, "node_modules", ".cache", "childbooks-secrets");
const outFile = join(outDir, "invariants.cjs");
mkdirSync(outDir, { recursive: true });

// The checks must never run against a real project, whatever the shell has set.
for (const k of ["GCLOUD_PROJECT", "GOOGLE_CLOUD_PROJECT", "FIREBASE_CONFIG", "GOOGLE_APPLICATION_CREDENTIALS"]) {
  delete process.env[k];
}
process.env.SECRETS_CHECK_ROOT = ROOT;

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
  console.log("Secret invariants\n");
  createRequire(import.meta.url)(outFile);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
}

process.on("beforeExit", () => rmSync(outDir, { recursive: true, force: true }));
