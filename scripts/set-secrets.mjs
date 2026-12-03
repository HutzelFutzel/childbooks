/**
 * set-secrets.mjs — push backend secrets from functions/.env.local to Cloud
 * Secret Manager. Committed + self-contained so `yarn setSecrets` works anywhere
 * (the local `manage-prod.local.mjs` helper reuses these exports too).
 *
 *   yarn setSecrets            # sync values from functions/.env.local
 *   yarn setSecrets status     # show which secrets are set vs missing
 *   node scripts/set-secrets.mjs --yes   # sync without the confirmation prompt
 *
 * SINGLE SOURCE OF TRUTH: the secret NAMES are parsed straight out of the
 * registry in functions/src/secretRegistry.ts, so adding a secret there is
 * automatically picked up here — nothing to keep in sync by hand.
 *
 * Day-to-day, secrets are changed in the admin dashboard (System health →
 * Secrets); this script is for seeding a fresh project from .env.local.
 *
 * It never prints secret VALUES. `status` checks existence by exit code only.
 */
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SECRETS_TS = join(ROOT, "functions/src/secretRegistry.ts");
const ENV_LOCAL = join(ROOT, "functions/.env.local");

const C = {
  reset: "\x1b[0m", bold: "\x1b[1m", dim: "\x1b[2m",
  green: "\x1b[32m", red: "\x1b[31m", yellow: "\x1b[33m", cyan: "\x1b[36m",
};
const c = (color, s) => `${C[color]}${s}${C.reset}`;

export function projectId() {
  try {
    return JSON.parse(readFileSync(join(ROOT, ".firebaserc"), "utf8")).projects?.default ?? "childbook-60f89";
  } catch {
    return "childbook-60f89";
  }
}

/**
 * The subset of secrets that ONLY belong in GitHub Actions (for the CI/CD Slack
 * pings, #ci-cd) — as opposed to `secretNames()` below, which is pushed to
 * Cloud Secret Manager for the running functions. Deliberately tiny: the
 * workflows don't need your AI/Stripe/Lulu/app-Slack keys, so copying them into
 * a second store would only widen the leak surface. `.env.local` stays the
 * single source of truth; `yarn setSecrets` fans this allowlist out to GitHub
 * too. (Note: SLACK_CI_WEBHOOK_URL is intentionally NOT in the secret
 * registry — CI/CD doesn't run inside a Cloud Function, so it has no reason
 * to live in Secret Manager.)
 *
 * RELEASE_NOTES_TOKEN is the one secret that belongs in BOTH stores: the
 * `rollout-watch` workflow sends it and the `api` function checks it, so it is
 * also in the secret registry and gets pushed to Secret Manager too.
 */
export const GITHUB_ACTION_SECRETS = ["SLACK_CI_WEBHOOK_URL", "RELEASE_NOTES_TOKEN"];

/**
 * Every secret name in functions/src/secretRegistry.ts (the keys of
 * `SECRET_DEFS`), parsed so this list can never drift from the code.
 */
export function secretNames() {
  let src;
  try {
    src = readFileSync(SECRETS_TS, "utf8");
  } catch (err) {
    throw new Error(`Could not read ${SECRETS_TS}: ${err?.message ?? err}`);
  }
  const start = src.indexOf("export const SECRET_DEFS");
  const end = src.indexOf("} as const satisfies", start);
  const body = start >= 0 && end > start ? src.slice(start, end) : "";
  const names = [...body.matchAll(/^  ([A-Z0-9_]+): \{/gm)].map((m) => m[1]);
  const unique = [...new Set(names)];
  if (unique.length === 0) {
    throw new Error(
      `Found no SECRET_DEFS entries in ${SECRETS_TS}. Refusing to continue ` +
        "(the file may have moved or its format changed).",
    );
  }
  return unique;
}

/** Group a secret by name prefix, for readable output (purely cosmetic). */
export function groupOf(name) {
  if (name.startsWith("LULU_")) return name.includes("LIVE") ? "Lulu (live)" : "Lulu (sandbox)";
  if (name.startsWith("STRIPE_")) return name.includes("LIVE") ? "Stripe (live)" : "Stripe (sandbox)";
  if (name.startsWith("REWARDFUL_")) return "Rewardful (affiliates)";
  if (name.startsWith("SLACK_")) return "Slack";
  if (name.startsWith("RELEASE_NOTES_")) return "CI/CD";
  if (name.startsWith("ZEPTOMAIL_")) return "Email (ZeptoMail)";
  if (name === "OPENAI_API_KEY" || name === "GOOGLE_API_KEY") return "AI providers";
  return "Internal tokens";
}

/** Minimal dotenv reader for functions/.env.local. */
export function readEnvLocal() {
  if (!existsSync(ENV_LOCAL)) return {};
  const out = {};
  for (const line of readFileSync(ENV_LOCAL, "utf8").split("\n")) {
    if (/^\s*#/.test(line)) continue;
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

export const isPlaceholder = (v) => !v || /dummy|replace-me|your-|example\.com/i.test(v);

/** A non-blocking sanity warning when a value's shape looks wrong for its name. */
function shapeWarning(name, value) {
  const checks = [
    ["STRIPE_LIVE_SECRET_KEY", (v) => v.startsWith("sk_live_"), "expected sk_live_…"],
    ["STRIPE_SANDBOX_SECRET_KEY", (v) => v.startsWith("sk_test_"), "expected sk_test_…"],
    ["STRIPE_LIVE_WEBHOOK_SECRET", (v) => v.startsWith("whsec_"), "expected whsec_…"],
    ["STRIPE_SANDBOX_WEBHOOK_SECRET", (v) => v.startsWith("whsec_"), "expected whsec_…"],
    ["OPENAI_API_KEY", (v) => v.startsWith("sk-"), "expected sk-…"],
  ];
  for (const [n, ok, hint] of checks) {
    if (name === n && !ok(value)) return hint;
  }
  return null;
}

/** The secrets present (non-placeholder) in functions/.env.local. */
export function nonPlaceholderSecrets() {
  const env = readEnvLocal();
  return secretNames().filter((n) => !isPlaceholder(env[n]));
}

/** Max concurrent firebase CLI invocations (each is a separate child process). */
const SET_CONCURRENCY = 6;

function run(cmd, args, { cwd = ROOT, inheritStderr = false } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: ["ignore", "ignore", inheritStderr ? "inherit" : "ignore"],
    });
    child.on("close", (code) => resolve(code ?? 1));
    child.on("error", () => resolve(1));
  });
}

function runWithInput(cmd, args, input, { cwd = ROOT, inheritStderr = true } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: ["pipe", "ignore", inheritStderr ? "inherit" : "ignore"],
    });
    child.stdin.write(input);
    child.stdin.end();
    child.on("close", (code) => resolve(code ?? 1));
    child.on("error", () => resolve(1));
  });
}

/** Run `fn` over `items` with at most `limit` in flight at once; results keep input order. */
async function mapConcurrent(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

function fbSecretSet(project, name, value) {
  return runWithInput(
    "npx",
    ["--no-install", "firebase", "functions:secrets:set", name, "--data-file", "-", "--project", project],
    value,
  );
}

function fbSecretExists(project, name) {
  return run(
    "npx",
    ["--no-install", "firebase", "functions:secrets:access", name, "--project", project],
  ).then((code) => code === 0);
}

// ── GitHub Actions secrets (via the `gh` CLI) ────────────────────────────────

/** Whether the `gh` CLI is installed AND authenticated for this repo. */
export function ghReady() {
  const installed = spawnSync("gh", ["--version"], { stdio: "ignore" }).status === 0;
  if (!installed) return { ok: false, reason: "the GitHub CLI (`gh`) is not installed" };
  const authed = spawnSync("gh", ["auth", "status"], { cwd: ROOT, stdio: "ignore" }).status === 0;
  if (!authed) return { ok: false, reason: "`gh` is not authenticated — run `gh auth login`" };
  return { ok: true };
}

/** Set a GitHub Actions repo secret (value via stdin so it never hits argv/logs). */
function ghSecretSet(name, value) {
  return runWithInput("gh", ["secret", "set", name], value, { cwd: ROOT });
}

/**
 * Push the GitHub allowlist ({@link GITHUB_ACTION_SECRETS}) from
 * functions/.env.local to GitHub Actions secrets. Best-effort: if `gh` isn't
 * ready it warns and skips (the GCP sync is what deploys actually depend on).
 */
export async function syncGithubSecrets({ quiet = false } = {}) {
  const log = (...a) => !quiet && console.log(...a);
  const env = readEnvLocal();
  const names = GITHUB_ACTION_SECRETS.filter((n) => !isPlaceholder(env[n]));
  if (names.length === 0) {
    log(`\n${c("dim", "No GitHub-synced secrets have real values in functions/.env.local — skipping GitHub.")}`);
    return { set: 0, skipped: 0, failed: 0 };
  }
  const ready = ghReady();
  if (!ready.ok) {
    log(`\n${c("yellow", "skip GitHub sync")} ${c("dim", `(${ready.reason})`)}`);
    return { set: 0, skipped: names.length, failed: 0 };
  }
  log(`\nSyncing GitHub Actions secrets ${c("dim", "(for CI/CD)")}\n`);
  const results = await Promise.all(
    names.map(async (name) => ({ name, ok: (await ghSecretSet(name, env[name])) === 0 })),
  );
  let set = 0, failed = 0;
  for (const { name, ok } of results) {
    log(`  ${c("cyan", "set ")}  ${name} … ${ok ? c("green", "ok") : c("red", "FAILED")}`);
    if (ok) set++;
    else failed++;
  }
  log(`\n${c("bold", "GitHub:")} ${set} set, ${failed} failed.`);
  return { set, skipped: 0, failed };
}

/**
 * Push every non-placeholder secret from functions/.env.local to Secret Manager.
 * Returns counts so callers (deploy) can report. Pure side-effect on Secret Manager.
 */
export async function syncSecrets({ project = projectId(), quiet = false } = {}) {
  const env = readEnvLocal();
  const names = secretNames();
  const log = (...a) => !quiet && console.log(...a);
  log(
    `\nSyncing secrets from functions/.env.local → project ${c("cyan", project)}` +
      ` ${c("dim", `(up to ${SET_CONCURRENCY} at a time)`)}\n`,
  );
  const toSet = [];
  let skipped = 0;
  for (const name of names) {
    const val = env[name];
    if (isPlaceholder(val)) {
      log(`  ${c("yellow", "skip")}  ${name} ${c("dim", "(blank/placeholder)")}`);
      skipped++;
      continue;
    }
    const warn = shapeWarning(name, val);
    if (warn) log(`  ${c("yellow", "warn")}  ${name} ${c("dim", `(${warn})`)}`);
    toSet.push({ name, val });
  }
  const results = await mapConcurrent(toSet, SET_CONCURRENCY, ({ name, val }) =>
    fbSecretSet(project, name, val).then((code) => ({ name, ok: code === 0 })),
  );
  let set = 0, failed = 0;
  for (const { name, ok } of results) {
    log(`  ${c("cyan", "set ")}  ${name} … ${ok ? c("green", "ok") : c("red", "FAILED")}`);
    if (ok) set++;
    else failed++;
  }
  log(`\n${c("bold", "Done:")} ${set} set, ${skipped} skipped, ${failed} failed.`);
  if (set > 0 && !quiet) log(c("yellow", "Redeploy to bind the new versions:  yarn deploy --redeploy\n"));
  return { set, skipped, failed };
}

/** Print which secrets exist in Secret Manager vs missing (existence checks run in parallel). */
export async function status({ project = projectId() } = {}) {
  const names = secretNames();
  console.log(`\n${c("bold", "Secrets")} — project ${c("cyan", project)}  ${c("dim", `(${names.length} declared)`)}\n`);
  console.log(c("dim", "(checking Secret Manager in parallel…)\n"));
  const exists = await Promise.all(names.map((n) => fbSecretExists(project, n)));
  const byName = new Map(names.map((n, i) => [n, exists[i]]));
  const groups = [...new Set(names.map(groupOf))];
  for (const group of groups) {
    console.log(`  ${c("bold", group)}`);
    for (const n of names.filter((x) => groupOf(x) === group)) {
      console.log(`    ${byName.get(n) ? c("green", "set    ") : c("red", "MISSING")}  ${n}`);
    }
    console.log("");
  }
  const missing = names.filter((n) => !byName.get(n));
  return { missing };
}

/** Yes/no prompt (auto-no when not a TTY). */
export function confirm(question) {
  if (!process.stdin.isTTY) return Promise.resolve(false);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(`${question} `, (ans) => {
      rl.close();
      resolve(/^y(es)?$/i.test(ans.trim()));
    });
  });
}

// ── CLI ──────────────────────────────────────────────────────────────────────
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const args = new Set(process.argv.slice(2));
  try {
    if (args.has("status")) {
      await status();
    } else {
      const pending = nonPlaceholderSecrets();
      if (pending.length === 0) {
        console.log(
          `\nNo non-placeholder secrets found in functions/.env.local — nothing to sync.\n` +
            `Add real values there first (see functions/.env.example).\n`,
        );
      } else {
        const proceed = args.has("--yes") || args.has("-y") || (await confirm(
          `Sync ${c("bold", pending.length)} secret(s) from functions/.env.local to Secret Manager? [y/N]`,
        ));
        if (proceed) {
          // GCP + GitHub targets are independent; run both concurrently.
          await Promise.all([syncSecrets(), syncGithubSecrets()]);
        } else console.log("Aborted.");
      }
    }
  } catch (err) {
    console.error(c("red", `\n${err?.message ?? err}\n`));
    process.exit(1);
  }
}
