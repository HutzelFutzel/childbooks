/**
 * check-membership-billing.mjs — membership invoices and plan price sync.
 *
 *   yarn check:membership-billing
 *
 * Offline and deterministic: the shipped backend code (`invoices/build.ts`,
 * `plans.ts`) is bundled with its Stripe, Firestore and config modules swapped
 * for `membership-billing/fakeStripe.ts`, then run against scripted Stripe
 * state. See `membership-billing-invariants.ts` for what is checked.
 */
import { build } from "esbuild";
import { mkdirSync, rmSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const ENTRY = join(HERE, "membership-billing-invariants.ts");
const FAKE = join(HERE, "membership-billing", "fakeStripe.ts");
const outDir = join(HERE, "..", "node_modules", ".cache", "childbooks-membership-billing");
const outFile = join(outDir, "invariants.mjs");
mkdirSync(outDir, { recursive: true });

// Backend modules that reach Stripe, Firestore or the environment.
const SWAPPED = /^\.\.?\/(?:\.\.\/)?(stripeClient|storage|config|appConfig)$/;
const fakeBackend = {
  name: "fake-backend",
  setup(b) {
    b.onResolve({ filter: SWAPPED }, (args) =>
      args.importer.includes(`${join("functions", "src")}`) ? { path: FAKE } : undefined,
    );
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
    external: ["zod", "firebase-admin", "firebase-admin/*", "stripe"],
    plugins: [fakeBackend],
    logLevel: "warning",
  });
  console.log("Membership billing invariants\n");
  await import(pathToFileURL(outFile).href);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
