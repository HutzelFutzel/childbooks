/**
 * secrets-bootstrap.mjs — one-time setup so the functions can read secrets from
 * Secret Manager at runtime and the admin dashboard can save new versions.
 *
 *   yarn secrets:bootstrap               # apply (asks before changing anything)
 *   yarn secrets:bootstrap --dry-run     # print the gcloud commands only
 *   yarn secrets:bootstrap --yes         # apply without the prompt
 *   yarn secrets:bootstrap --sa <email>  # a non-default runtime service account
 *
 * For every secret in functions/src/secretRegistry.ts it:
 *   1. creates the secret (empty, automatic replication) if it doesn't exist —
 *      the runtime can add versions but deliberately can't create secrets;
 *   2. grants the functions' runtime service account, ON THAT SECRET ONLY:
 *        roles/secretmanager.secretAccessor     read values
 *        roles/secretmanager.secretVersionAdder save new values (admin page)
 *        roles/secretmanager.viewer             list versions (rollback, and
 *                                               skipping a disabled "latest")
 * Nothing project-wide is granted. Idempotent: safe to re-run after adding a
 * secret to the registry. Never reads or prints a secret value.
 *
 * Requires gcloud, logged in as someone who can administer Secret Manager.
 */
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { projectId, secretNames } from "./set-secrets.mjs";

const args = process.argv.slice(2);
const DRY = args.includes("--dry-run");
const YES = args.includes("--yes");
const saFlag = args.indexOf("--sa");
const PROJECT = projectId();
const ROLES = [
  "roles/secretmanager.secretAccessor",
  "roles/secretmanager.secretVersionAdder",
  "roles/secretmanager.viewer",
];

function gcloud(argv, { quiet = true } = {}) {
  if (DRY) {
    console.log(`  gcloud ${argv.join(" ")}`);
    return { status: 0, stdout: "" };
  }
  const r = spawnSync("gcloud", [...argv, "--project", PROJECT, "--quiet"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", quiet ? "pipe" : "inherit"],
  });
  return { status: r.status ?? 1, stdout: (r.stdout ?? "").trim(), stderr: (r.stderr ?? "").trim() };
}

function serviceAccount() {
  if (saFlag >= 0 && args[saFlag + 1]) return args[saFlag + 1];
  // 2nd-gen functions run as the default compute service account unless the
  // code sets `serviceAccount` (this repo doesn't).
  const r = spawnSync("gcloud", ["projects", "describe", PROJECT, "--format=value(projectNumber)"], {
    encoding: "utf8",
  });
  const number = (r.stdout ?? "").trim();
  if (r.status !== 0 || !/^\d+$/.test(number)) {
    if (DRY) return "<PROJECT_NUMBER>-compute@developer.gserviceaccount.com";
    console.error(`Could not read the project number of ${PROJECT}. Is gcloud logged in? (gcloud auth login)`);
    process.exit(1);
  }
  return `${number}-compute@developer.gserviceaccount.com`;
}

async function confirm(question) {
  if (YES || DRY) return true;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise((resolve) => rl.question(`${question} [y/N] `, resolve));
  rl.close();
  return /^y(es)?$/i.test(String(answer).trim());
}

const names = secretNames();
const sa = serviceAccount();
console.log(`\nProject:         ${PROJECT}`);
console.log(`Service account: ${sa}`);
console.log(`Secrets:         ${names.length}`);
if (!(await confirm("\nCreate missing secrets and grant this service account access to each?"))) {
  console.log("Nothing changed.");
  process.exit(0);
}

let failures = 0;
gcloud(["services", "enable", "secretmanager.googleapis.com"]);

for (const name of names) {
  const exists = DRY ? true : gcloud(["secrets", "describe", name, "--format=value(name)"]).status === 0;
  if (!exists) {
    const r = gcloud(["secrets", "create", name, "--replication-policy=automatic"]);
    if (r.status !== 0) {
      failures++;
      console.error(`  ❌ ${name}: could not create (${r.stderr?.split("\n").pop()})`);
      continue;
    }
    console.log(`  ➕ ${name}: created (empty — set it in Admin → System → Secrets)`);
  }
  let ok = true;
  for (const role of ROLES) {
    const r = gcloud([
      "secrets",
      "add-iam-policy-binding",
      name,
      `--member=serviceAccount:${sa}`,
      `--role=${role}`,
      "--format=none",
    ]);
    if (r.status !== 0) {
      ok = false;
      console.error(`  ❌ ${name}: ${role} (${r.stderr?.split("\n").pop()})`);
    }
  }
  if (ok && !DRY) console.log(`  ✅ ${name}`);
  if (!ok) failures++;
}

console.log("");
if (failures) {
  console.error(`✖ ${failures} secret(s) could not be set up — see above.`);
  process.exit(1);
}
console.log(DRY ? "(dry run — nothing changed)" : "✔ Secret Manager is ready for runtime reads and dashboard writes.");
console.log(
  "\nNote: the web app keeps its own copy of REVALIDATE_SECRET (App Hosting reads it at rollout).\n" +
    "To enable instant blog revalidation, once the secret has a value:\n" +
    "  firebase apphosting:secrets:grantaccess REVALIDATE_SECRET --backend childbooks\n" +
    "and add to apphosting.yaml → env:\n" +
    "  - variable: REVALIDATE_SECRET\n    secret: REVALIDATE_SECRET\n    availability: [ RUNTIME ]\n",
);
