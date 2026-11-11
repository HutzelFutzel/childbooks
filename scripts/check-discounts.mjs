/**
 * check-discounts.mjs — assert the discount-stack and discount-policy invariants hold.
 *
 *   yarn check:discounts
 *
 * Offline and deterministic. Discounts add up on the sticker (50% + 20% = 70%), a
 * coupon or plan perk applies exactly as saved, and "too generous?" is judged
 * when an admin saves — with a message that says what and why — never at checkout.
 * Written in TypeScript (`discount-stack-invariants.ts`) and bundled with esbuild so
 * the checker runs the shipped code instead of restating it.
 */
import { build } from "esbuild";
import { mkdirSync, rmSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const ENTRY = join(HERE, "discount-stack-invariants.ts");

// Built inside the repo rather than in a temp directory: the bundle imports zod
// at runtime, and Node resolves that from the importing file's location.
const outDir = join(HERE, "..", "node_modules", ".cache", "childbooks-discounts");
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
  console.log("Discount stack invariants\n");
  await import(pathToFileURL(outFile).href);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
