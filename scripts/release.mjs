/**
 * yarn deploy — release develop to production through the Release workflow.
 *
 *   yarn deploy               show what would ship, confirm, run the release, follow it
 *   yarn deploy --yes         skip the confirmation
 *   yarn deploy --dry-run     only show what would ship
 *   yarn deploy --no-watch    start it and return (follow it in the Actions tab)
 *   yarn deploy --redeploy    re-run the backend deploy of what is on main now
 *                             (e.g. to bind secrets just set with `yarn setSecrets`)
 *
 * Everything happens on GitHub (.github/workflows/release.yml): develop as it is
 * on GitHub is verified with the full CI, merged into main with a merge commit,
 * and the push to main deploys. This machine only presses the button, so a local
 * checkout on the wrong branch, with uncommitted files or unpushed commits,
 * cannot change what ships — it only gets a warning here.
 *
 * Needs the GitHub CLI (`gh`), signed in (`gh auth login`).
 * The old local deploy (build and `firebase deploy` from this checkout,
 * bypassing every check) is `yarn deploy:local` — for emergencies only.
 */
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";

const ARGS = new Set(process.argv.slice(2));
const YES = ARGS.has("--yes") || ARGS.has("-y");
const DRY = ARGS.has("--dry-run");
const WATCH = !ARGS.has("--no-watch");
const REDEPLOY = ARGS.has("--redeploy");

const bold = (s) => `\x1b[1m${s}\x1b[0m`;
const dim = (s) => `\x1b[2m${s}\x1b[0m`;
const yellow = (s) => `\x1b[33m${s}\x1b[0m`;
const red = (s) => `\x1b[31m${s}\x1b[0m`;

function sh(cmd, args, { allowFail = false, inherit = false } = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", stdio: inherit ? "inherit" : "pipe" });
  if (r.error?.code === "ENOENT") fail(`${cmd} is not installed.${cmd === "gh" ? " Install the GitHub CLI: https://cli.github.com" : ""}`);
  if (r.status !== 0 && !allowFail) {
    fail(`${cmd} ${args.join(" ")} failed:\n${(r.stderr || r.stdout || "").trim()}`);
  }
  return { ok: r.status === 0, out: (r.stdout ?? "").trim() };
}

function fail(message) {
  console.error(red(`✖ ${message}`));
  process.exit(1);
}

async function confirm(question) {
  if (YES) return true;
  if (!process.stdin.isTTY) fail("Not an interactive terminal: pass --yes to release without asking.");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(`${question} [y/N] `)).trim().toLowerCase();
  rl.close();
  return answer === "y" || answer === "yes";
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The newest run of a workflow started after `since`, polled briefly (dispatch returns no id). */
async function findRun(workflow, since, branch) {
  for (let i = 0; i < 20; i++) {
    const { out } = sh("gh", [
      "api", `repos/${repo}/actions/workflows/${workflow}/runs?branch=${branch}&per_page=5`,
    ]);
    const run = (JSON.parse(out || "{}").workflow_runs ?? []).find((r) => Date.parse(r.created_at) >= since - 5_000);
    if (run) return { databaseId: run.id, url: run.html_url };
    await sleep(3_000);
  }
  return null;
}

async function watch(run, label) {
  console.log(`\n${bold(label)}  ${dim(run.url)}`);
  if (!WATCH) return true;
  return sh("gh", ["run", "watch", String(run.databaseId), "--exit-status", "--interval", "10"], {
    allowFail: true,
    inherit: true,
  }).ok;
}

// ---- Preconditions ---------------------------------------------------------------------------

// The repository comes from this checkout's remote; everything else is read from GitHub.
const remote = sh("git", ["remote", "get-url", "origin"], { allowFail: true }).out;
const repo = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/.exec(remote)?.[1];
if (!repo) fail(`origin (${remote || "none"}) is not a GitHub repository.`);
if (!sh("gh", ["api", `repos/${repo}`, "-q", ".full_name"], { allowFail: true }).ok) {
  fail(`The GitHub CLI cannot read ${repo}: run \`gh auth login\` (or check your access).`);
}

// ---- Redeploy: the backend of what is on main, no merge ---------------------------------------

if (REDEPLOY) {
  const main = sh("git", ["ls-remote", "origin", "refs/heads/main"]).out.split(/\s/)[0];
  console.log(`Redeploy the backend of ${bold(`main@${main.slice(0, 7)}`)} (${repo}) — no merge, nothing new ships.`);
  if (DRY) process.exit(0);
  if (!(await confirm("Redeploy?"))) process.exit(0);
  const since = Date.now();
  sh("gh", ["api", "-X", "POST", `repos/${repo}/actions/workflows/deploy.yml/dispatches`, "-f", "ref=main"]);
  const run = await findRun("deploy.yml", since, "main");
  if (!run) fail("The deploy started, but its run did not show up. Check the Actions tab.");
  process.exit((await watch(run, "Deploy")) ? 0 : 1);
}

// ---- What would ship -------------------------------------------------------------------------

const compare = JSON.parse(sh("gh", ["api", `repos/${repo}/compare/main...develop`]).out);
const commits = compare.commits.filter((c) => c.parents.length < 2);
// main is always "ahead" by its release merge commits; only other commits there
// (a hotfix not merged back) block a release. The workflow re-checks this exactly.
const behind = compare.behind_by
  ? JSON.parse(sh("gh", ["api", `repos/${repo}/compare/develop...main`]).out).commits.filter((c) => c.parents.length < 2).length
  : 0;
const develop = compare.commits.at(-1)?.sha ?? "";

console.log(`${bold("Release")} develop → main  ${dim(`(${repo}, as it is on GitHub)`)}\n`);
if (behind > 0) {
  fail(
    `main has ${behind} commit(s) develop doesn't (a hotfix?). Merge main into develop first:\n` +
      "  git checkout develop && git pull && git merge origin/main && git push",
  );
}
if (!compare.ahead_by) {
  console.log("Nothing to release: main already has everything on develop.");
  process.exit(0);
}
for (const c of commits) console.log(`  ${dim(c.sha.slice(0, 7))} ${c.commit.message.split("\n")[0]}`);
console.log(`\n${commits.length} commit(s) → verified by CI, merged with a merge commit, then deployed.`);

// Local state never changes what ships; say when it differs from what will.
const branch = sh("git", ["rev-parse", "--abbrev-ref", "HEAD"], { allowFail: true }).out;
const dirty = sh("git", ["status", "--porcelain"], { allowFail: true }).out;
const localDevelop = sh("git", ["rev-parse", "--verify", "--quiet", "develop"], { allowFail: true }).out;
if (localDevelop && develop && localDevelop !== develop) {
  const unpushed = sh("git", ["rev-list", "--count", `${develop}..develop`], { allowFail: true }).out;
  if (unpushed && unpushed !== "0") console.log(yellow(`⚠ Your local develop has ${unpushed} commit(s) not on GitHub — they are NOT part of this release.`));
}
if (dirty) console.log(yellow(`⚠ Uncommitted changes on ${branch} are not part of this release.`));

if (DRY) process.exit(0);
if (!(await confirm("Release to production?"))) process.exit(0);

// ---- Run it on GitHub ------------------------------------------------------------------------

const since = Date.now();
sh("gh", [
  "api", "-X", "POST", `repos/${repo}/actions/workflows/release.yml/dispatches`,
  "-f", "ref=develop", "-f", `inputs[sha]=${develop}`,
]);
const release = await findRun("release.yml", since, "develop");
if (!release) fail("The release started, but its run did not show up. Check the Actions tab.");
if (!(await watch(release, "Release (verify → merge)"))) {
  fail("The release stopped before anything reached main. The run's log says why.");
}
if (!WATCH) process.exit(0);

// Follow the backend deploy the push to main started.
const main = sh("git", ["ls-remote", "origin", "refs/heads/main"]).out.split(/\s/)[0];
console.log(`\nmain is now at ${bold(main.slice(0, 7))}. The frontend rolls out through App Hosting; the rollout watch reports it.`);
const deploy = await findRun("deploy.yml", since, "main");
if (!deploy) {
  console.log(yellow("The backend deploy did not show up yet — check the Actions tab."));
  process.exit(0);
}
process.exit((await watch(deploy, "Deploy (backend)")) ? 0 : 1);
