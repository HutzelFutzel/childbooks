/**
 * check-env.mjs — pre-deploy / CI guard for required configuration.
 *
 *   yarn check:env          # validate everything, exit 1 on any failure
 *
 * Checks (no secret VALUES are ever printed):
 *   1. apphosting.yaml declares every NEXT_PUBLIC_* variable the frontend
 *      build needs, with non-empty values (Next inlines them at build time —
 *      a missing one ships a silently broken bundle).
 *   2. Every secret in functions/src/secretRegistry.ts exists in Cloud
 *      Secret Manager for the active project (via `firebase functions:secrets:access`,
 *      existence by exit code only). Skipped with --no-secrets or when the
 *      firebase CLI isn't authenticated.
 *   3. PUBLIC_APP_URL is among the configured values (Stripe redirects are
 *      built from it; the backend hard-fails checkout without it).
 *   4. The Storage bucket's CORS policy allows the app's origins — without it
 *      the browser can't download a single generated image (credential-free
 *      preflight probe; `yarn setCors` fixes it).
 *
 * Run automatically by `yarn deploy:local` (scripts/deploy.mjs). In CI:
 *   node scripts/check-env.mjs --no-secrets   # config-file checks only
 */
import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { secretNames, projectId, readEnvLocal } from "./set-secrets.mjs";
import { appHostingEnv, APP_HOSTING_PATH } from "./apphosting-env.mjs";
import { corsIsApplied, storageBucket } from "./set-cors.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ARGS = new Set(process.argv.slice(2));
const SKIP_SECRETS = ARGS.has("--no-secrets");

const failures = [];
const warnings = [];
const ok = (msg) => console.log(`  ✅ ${msg}`);
const fail = (msg) => {
  failures.push(msg);
  console.error(`  ❌ ${msg}`);
};
const warn = (msg) => {
  warnings.push(msg);
  console.warn(`  ⚠️  ${msg}`);
};

// ---- 1. Frontend build-time env (apphosting.yaml) ---------------------------

const REQUIRED_FRONTEND_VARS = [
  "NEXT_PUBLIC_BACKEND_URL",
  "NEXT_PUBLIC_FIREBASE_API_KEY",
  "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
  "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
  "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET",
  "NEXT_PUBLIC_FIREBASE_APP_ID",
];

console.log("\n▶ Frontend env (apphosting.yaml)");
if (!existsSync(APP_HOSTING_PATH)) {
  fail("apphosting.yaml is missing — App Hosting builds will have NO env vars.");
} else {
  const declared = appHostingEnv();
  for (const name of REQUIRED_FRONTEND_VARS) {
    const value = declared.get(name);
    if (value === undefined) fail(`${name} is not declared in apphosting.yaml.`);
    else if (!value) fail(`${name} is declared but empty in apphosting.yaml.`);
    else ok(`${name} is set.`);
  }
  // An empty `value:` makes App Hosting reject the whole FILE
  // (`fah/invalid-apphosting-yaml`), so the build dies ~40s in, before it starts,
  // and the site keeps serving the previous release while everything here stays
  // green. Nothing downstream catches it — App Hosting builds `main` on its own
  // trigger — so a variable without a value must be omitted, never declared empty.
  for (const [name, value] of declared) {
    if (value === "") {
      fail(`${name} is declared with an empty value in apphosting.yaml — App Hosting rejects the whole file. Omit the variable instead.`);
    }
  }
  // App Check is optional but load-bearing once configured, and no site key means
  // the only real bot gate on the public contact endpoint is off. Warn rather than
  // fail: a deployment without App Check is degraded, not broken.
  if (!declared.has("NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY")) {
    warn(
      "NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY is not set in apphosting.yaml — App Check is OFF, " +
        "so the public contact form has no bot gate (see functions/.env.example → App Check).",
    );
  } else {
    ok("NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY is set.");
  }
  const emu = declared.get("NEXT_PUBLIC_USE_FIREBASE_EMULATORS");
  if (emu && emu !== "false") fail(`NEXT_PUBLIC_USE_FIREBASE_EMULATORS is "${emu}" — production must be "false".`);
  const storageEmu = declared.get("NEXT_PUBLIC_USE_STORAGE_EMULATOR");
  if (storageEmu && storageEmu !== "false") fail(`NEXT_PUBLIC_USE_STORAGE_EMULATOR is "${storageEmu}" — production must be "false".`);
}

// ---- 1b. Storage bucket CORS -------------------------------------------------
// The client downloads every generated image straight from the bucket, so a
// missing CORS policy silently blanks the whole studio. Credential-free probe
// (a plain preflight), so this also runs in CI. `yarn deploy:local` repairs it.

console.log("\n▶ Storage bucket CORS");
{
  const bucket = storageBucket();
  const { results } = await corsIsApplied(bucket);
  for (const r of results) {
    if (r.allowed) ok(`${r.origin} may read gs://${bucket}.`);
    else warn(`${r.origin} is blocked by gs://${bucket} CORS — images won't load. Run \`yarn setCors\`.`);
  }
}

// ---- 2 + 3. Backend secrets (Cloud Secret Manager) --------------------------

const PROJECT = projectId();
console.log(`\n▶ Backend secrets (project ${PROJECT})`);

/** Non-placeholder values in functions/.env.local (emulator source of truth). */
const envLocal = readEnvLocal();
const isPlaceholder = (v) => !v || /^(your[-_]|xxx|todo|changeme|<)/i.test(v);

let names = [];
try {
  names = secretNames();
} catch (err) {
  fail(String(err?.message ?? err));
}

if (SKIP_SECRETS) {
  console.log("  (skipping Secret Manager lookups — --no-secrets)");
} else if (names.length > 0) {
  for (const name of names) {
    const r = spawnSync(
      "npx",
      ["--no-install", "firebase", "functions:secrets:access", name, "--project", PROJECT],
      { cwd: ROOT, stdio: "ignore", shell: false },
    );
    if (r.status === 0) {
      ok(`${name} exists in Secret Manager.`);
    } else if (!isPlaceholder(envLocal[name])) {
      warn(`${name} is missing in Secret Manager (set it in Admin → System → Secrets, or \`yarn setSecrets\` from .env.local).`);
    } else {
      warn(`${name} is not set in Secret Manager (features depending on it will be disabled).`);
    }
  }
}

// PUBLIC_APP_URL is critical: the backend refuses to build Stripe redirects
// without it, so every checkout would 500 in production.
if (!SKIP_SECRETS) {
  const r = spawnSync(
    "npx",
    ["--no-install", "firebase", "functions:secrets:access", "PUBLIC_APP_URL", "--project", PROJECT],
    { cwd: ROOT, stdio: "ignore", shell: false },
  );
  const inSecrets = r.status === 0;
  const inEnvFile = existsSync(join(ROOT, `functions/.env.${PROJECT}`))
    ? /^\s*PUBLIC_APP_URL\s*=\s*\S+/m.test(readFileSync(join(ROOT, `functions/.env.${PROJECT}`), "utf8"))
    : false;
  if (inSecrets || inEnvFile) ok("PUBLIC_APP_URL is configured (Stripe redirects will work).");
  else fail(`PUBLIC_APP_URL is configured NEITHER in Secret Manager nor functions/.env.${PROJECT} — every checkout will fail.`);
}

// ---- Result -----------------------------------------------------------------

console.log("");
if (failures.length > 0) {
  console.error(`✖ Environment check failed (${failures.length} problem${failures.length === 1 ? "" : "s"}).`);
  process.exit(1);
}
console.log(
  warnings.length > 0
    ? `✔ Environment check passed with ${warnings.length} warning${warnings.length === 1 ? "" : "s"}.`
    : "✔ Environment check passed.",
);
