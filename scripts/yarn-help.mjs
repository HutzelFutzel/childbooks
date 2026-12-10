/**
 * yarn help — list yarn scripts with short descriptions.
 *
 *   yarn cmds           # all root scripts (+ workspace scripts)
 *   yarn run help       # same (plain `yarn help` is Yarn's built-in CLI help)
 *   yarn cmds dev       # filter to scripts whose name contains "dev"
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const ROOT_DESCRIPTIONS = {
  dev: "Next.js frontend dev server (port 1420)",
  "dev:backend": "Functions build + Firebase emulators (--all, --order, --stripe)",
  "dev:all": "Frontend + backend dev (same as dev:backend --all)",
  "dev:order": "dev:all + Stripe webhooks + print-order status polling",
  build: "Build functions bundle, then the Next.js app",
  "build:web": "Production build of the Next.js frontend",
  "build:functions": "esbuild bundle for Firebase Functions",
  start: "Run the production Next.js server (after build:web)",
  emulators: "Firebase emulators with persistent ./.emulator-data",
  "emulators:clear": "Delete saved emulator data, then start fresh on next run",
  "check:env": "Validate apphosting.yaml + Secret Manager before deploy",
  "check:print": "Quote every catalog SKU against the provider (needs credentials)",
  "check:pricing": "Assert the pricing/margin/shipping invariants hold (offline)",
  "check:geo": "Assert country inference does not stamp English-UI visitors as US (offline)",
  "check:debug-export": "Assert the admin debug export covers every data store and section (offline)",
  "check:landing": "Assert landing-page routing, redirect, sitemap and link-safety invariants hold (offline)",
  "check:coupons": "Assert the coupon restriction/cap/stacking invariants hold (offline)",
  "check:secrets": "Assert secrets are only read via the store, reach their feature, never leak (offline)",
  "check:dev-sync": "Assert develop's Pull from production only reads prod, skips personal data and live Stripe ids (offline)",
  "check:story-analysis": "Assert story-analysis merge/scope invariants hold (offline)",
  "check:guide": "Assert the Chat studio settings, engine and interpreter invariants hold (offline)",
  "check:text-models": "Assert every model generation gets requests it accepts, and the model publish gate (offline)",
  "probe:models": "Live-test every model call against the real APIs (dry run; --yes spends money)",
  deploy: "Release develop → main on GitHub: full CI, merge commit, deploy then delete branches merged into develop (--dry-run, --redeploy, --keep-branches)",
  "deploy:local": "EMERGENCY: build + deploy the backend from this checkout, skipping every check",
  "deploy:functions": "Build functions only, then firebase deploy --only functions",
  "deploy:rules": "Deploy Firestore rules/indexes and Storage rules only",
  setSecrets: "Push functions/.env.local → Secret Manager (+ GitHub allowlist)",
  "setSecrets:status": "Show which declared secrets exist in Secret Manager",
  "secrets:bootstrap": "One-time: create secrets + grant the functions runtime read/write on each (IAM)",
  setCors: "Apply cors.json to the Storage bucket (blob downloads need it)",
  "setCors:check": "Verify the bucket allows the app's origins (no credentials)",
  cmds: "Show this list of yarn scripts (preferred; `yarn help` is reserved by Yarn)",
  help: "Same as yarn cmds (use `yarn run help` — plain yarn help is Yarn CLI)",
};

const WORKSPACE_DESCRIPTIONS = {
  "books-frontend": {
    dev: "Next dev server on port 1420",
    build: "Next.js production build",
    start: "Serve the production build",
    typecheck: "TypeScript check without emitting",
  },
  functions: {
    build: "esbuild bundle → functions/lib",
    "build:watch": "Rebuild functions on file changes",
    dev: "Alias for build:watch",
    serve: "Build + run functions emulator only",
    typecheck: "TypeScript check without emitting",
  },
};

function readScripts(pkgPath) {
  try {
    return Object.keys(JSON.parse(readFileSync(pkgPath, "utf8")).scripts ?? {});
  } catch {
    return [];
  }
}

function pad(s, n) {
  return s.length >= n ? s : s + " ".repeat(n - s.length);
}

function printSection(title, scripts, descriptions, { prefix = "yarn" } = {}) {
  const filter = process.argv[2]?.toLowerCase();
  const entries = scripts
    .filter((name) => name !== "help" || prefix === "yarn")
    .filter((name) => !filter || name.toLowerCase().includes(filter))
    .map((name) => [name, descriptions[name] ?? "(no description)"]);
  if (entries.length === 0) return;
  console.log(`\n${title}`);
  const col = Math.max(...entries.map(([name]) => `${prefix} ${name}`.length), 12);
  for (const [name, desc] of entries) {
    console.log(`  ${pad(`${prefix} ${name}`, col)}  ${desc}`);
  }
}

console.log("Childbooks yarn scripts");
console.log("(Use `yarn cmds` — plain `yarn help` is Yarn's built-in CLI help.)\n");

const rootScripts = readScripts(join(ROOT, "package.json"));
printSection("Root scripts", rootScripts, ROOT_DESCRIPTIONS);

for (const [workspace, descriptions] of Object.entries(WORKSPACE_DESCRIPTIONS)) {
  const scripts = readScripts(join(ROOT, workspace, "package.json"));
  printSection(
    `Workspace: ${workspace}`,
    scripts,
    descriptions,
    { prefix: `yarn workspace ${workspace}` },
  );
}

const filter = process.argv[2];
if (filter) {
  console.log(`\n(filter: "${filter}")`);
} else {
  console.log("\nTip: yarn cmds <word> filters by script name (e.g. yarn cmds deploy).");
}
console.log("");
