/**
 * Set a local env value without touching any committed file (so: no merge
 * conflicts, no secrets in git).
 *
 *   yarn env:set STRIPE_SANDBOX_PUBLISHABLE_KEY pk_test_…
 *   yarn env:set OPENAI_API_KEY                 # asks for the value (keeps it out of shell history)
 *   yarn env:set NEXT_PUBLIC_FOO bar            # NEXT_PUBLIC_* go to books-frontend/.env.local
 *   yarn env:list                               # what's set locally (values masked)
 *
 * Writes only gitignored `.env.local` files. Restart `yarn dev` afterwards.
 * For deployed environments it tells you where the value goes instead.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { NAME_RE, ROOT, mask, parseEnv, upsertEnv } from "./env-files.mjs";
import { projectId, secretNames } from "./set-secrets.mjs";

const BACKEND = "functions/.env.local";
const WEB = "books-frontend/.env.local";
/** Non-secret runtime settings the admin can set (integrationSettings.ts); env is only their fallback. */
const INTEGRATION_FALLBACKS = new Set([
  "STRIPE_SANDBOX_PUBLISHABLE_KEY",
  "STRIPE_LIVE_PUBLISHABLE_KEY",
  "ZEPTOMAIL_API_URL",
  "FRONTEND_REVALIDATE_URL",
  "ANON_CLEANUP_MAX_AGE_DAYS",
]);

function readLocal(rel) {
  const abs = join(ROOT, rel);
  return existsSync(abs) ? parseEnv(readFileSync(abs, "utf8")) : {};
}

function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) =>
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    }),
  );
}

function list() {
  for (const rel of [BACKEND, WEB]) {
    const vars = readLocal(rel);
    const names = Object.keys(vars).sort();
    console.log(`\n${rel}${existsSync(join(ROOT, rel)) ? "" : " (missing)"}`);
    for (const n of names) console.log(`  ${n.padEnd(36)} ${mask(vars[n])}`);
  }
  console.log("");
}

function whereDeployed(name, secrets) {
  if (secrets.has(name)) return "Deployed: set it in Admin → System → Secrets (or `yarn setSecrets` to push .env.local).";
  if (INTEGRATION_FALLBACKS.has(name)) return "Deployed: set it in Admin → System → Secrets → Integration settings.";
  if (name.startsWith("NEXT_PUBLIC_")) return "Deployed: NEXT_PUBLIC_* are build-time, in apphosting.yaml (committed; ask before changing).";
  return `Deployed: this is read from the environment. If every deploy needs it, it belongs in functions/.env.${projectId()} (committed, shared, never secret).`;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === "list") return list();

  let [name, ...valueParts] = cmd === "set" ? rest : [cmd, ...rest];
  if (name?.includes("=")) {
    valueParts = [name.slice(name.indexOf("=") + 1)];
    name = name.slice(0, name.indexOf("="));
  }
  if (!name || !NAME_RE.test(name)) {
    console.error("Usage: yarn env:set NAME [value]   (NAME in A-Z, 0-9, _)\n       yarn env:list");
    process.exit(1);
  }
  let value = valueParts.join(" ").trim();
  if (!value) value = await ask(`Value for ${name}: `);
  if (!value) {
    console.error("No value given; nothing changed.");
    process.exit(1);
  }

  const rel = name.startsWith("NEXT_PUBLIC_") ? WEB : BACKEND;
  const result = upsertEnv(rel, name, value);
  const secrets = new Set(secretNames());
  console.log(`✔ ${name} ${result} in ${rel} (${mask(value)}). This file is gitignored.`);
  console.log("  Restart `yarn dev` to use it locally.");
  console.log(`  ${whereDeployed(name, secrets)}`);
}

main().catch((err) => {
  console.error(err?.message ?? err);
  process.exit(1);
});
