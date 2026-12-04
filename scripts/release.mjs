/**
 * yarn deploy — release develop to production through the Release workflow.
 *
 *   yarn deploy               show what would ship, confirm, run the release, follow it
 *   yarn deploy --yes         skip the confirmation
 *   yarn deploy --dry-run     only show what would ship
 *   yarn deploy --no-watch    release, but don't follow the backend deploy afterwards
 *   yarn deploy --redeploy    re-run the backend deploy of what is on main now
 *                             (e.g. to bind secrets just set with `yarn setSecrets`)
 *   yarn deploy --keep-branches  don't delete branches already merged into develop
 *
 * After a release (or when there is nothing to release), every branch fully
 * merged into develop as it is on GitHub — except main and develop — is deleted,
 * on GitHub and in this checkout. "Fully merged" means its tip is an ancestor of
 * develop: a branch merged with a squash or rebase is not, and is kept. The
 * branch you have checked out is kept too. --dry-run lists what would go.
 *
 * develop as it is on GitHub is verified with the full CI on GitHub
 * (.github/workflows/release.yml). Only when that passes does this script merge
 * exactly that commit into main (a merge commit, made in a throwaway worktree
 * from GitHub's refs and proven identical to the verified tree) and push it with
 * your own git credentials, no force. The push to main deploys. A local checkout
 * on the wrong branch, with uncommitted files or unpushed commits, cannot change
 * what ships — it only gets a warning here.
 *
 * Needs the GitHub CLI (`gh`), signed in (`gh auth login`).
 * The old local deploy (build and `firebase deploy` from this checkout,
 * bypassing every check) is `yarn deploy:local` — for emergencies only.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";

const ARGS = new Set(process.argv.slice(2));
const YES = ARGS.has("--yes") || ARGS.has("-y");
const DRY = ARGS.has("--dry-run");
const WATCH = !ARGS.has("--no-watch");
const REDEPLOY = ARGS.has("--redeploy");
const KEEP_BRANCHES = ARGS.has("--keep-branches");

const bold = (s) => `\x1b[1m${s}\x1b[0m`;
const dim = (s) => `\x1b[2m${s}\x1b[0m`;
const yellow = (s) => `\x1b[33m${s}\x1b[0m`;
const red = (s) => `\x1b[31m${s}\x1b[0m`;

function sh(cmd, args, { allowFail = false, inherit = false } = {}) {
  const r = spawnSync(cmd, args, {
    encoding: "utf8",
    stdio: inherit ? "inherit" : "pipe",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error?.code === "ENOENT") fail(`${cmd} is not installed.${cmd === "gh" ? " Install the GitHub CLI: https://cli.github.com" : ""}`);
  if (r.status !== 0 && !allowFail) {
    const why = r.error ? r.error.message : (r.stderr || r.stdout || "").trim();
    fail(`${cmd} ${args.join(" ")} failed:\n${why.slice(0, 2000)}`);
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

async function watch(run, label, { always = false } = {}) {
  console.log(`\n${bold(label)}  ${dim(run.url)}`);
  if (!WATCH && !always) return true;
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

// The compare API also returns every changed file's patch: megabytes once a release
// is big. Ask only for what is read here.
function compareBranches(base, head) {
  const fields = "{ahead_by, behind_by, commits: [.commits[] | {sha, parents, commit: {message: .commit.message}}]}";
  return JSON.parse(sh("gh", ["api", `repos/${repo}/compare/${base}...${head}`, "--jq", fields]).out);
}

// ---- Delete branches already merged into develop --------------------------------------------

const PERMANENT = new Set(["main", "develop", "HEAD"]);

/**
 * Branches whose tip is contained in develop as it is on GitHub. Remote ones are
 * deleted on GitHub (with your git credentials, like the push to main), local
 * ones with `git branch -D` — safe, since develop already has every commit.
 */
function mergedBranches() {
  sh("git", ["fetch", "--prune", "--no-tags", "--quiet", "origin"]);
  const list = (args) =>
    sh("git", ["for-each-ref", "--format=%(refname:short)", "--merged", "refs/remotes/origin/develop", ...args]).out
      .split("\n").filter(Boolean);
  const remote = list(["refs/remotes/origin/"])
    .map((r) => r.replace(/^origin\//, ""))
    .filter((b) => b !== "origin" && !PERMANENT.has(b));
  const current = sh("git", ["symbolic-ref", "--quiet", "--short", "HEAD"], { allowFail: true }).out;
  const local = list(["refs/heads/"]).filter((b) => !PERMANENT.has(b) && b !== current);
  const keptCurrent = current && !PERMANENT.has(current) && list(["refs/heads/"]).includes(current);
  return { remote, local, keptCurrent: keptCurrent ? current : "" };
}

function pruneMergedBranches({ dry }) {
  if (KEEP_BRANCHES) return;
  const { remote, local, keptCurrent } = mergedBranches();
  if (!remote.length && !local.length) {
    console.log(dim("\nNo branches merged into develop to clean up."));
    return;
  }
  console.log(`\n${bold("Branches merged into develop")} ${dim(dry ? "(would be deleted)" : "(deleting)")}`);
  for (const b of remote) console.log(`  ${dim("origin/")}${b}`);
  for (const b of local) console.log(`  ${dim("local  ")}${b}`);
  if (keptCurrent) console.log(yellow(`⚠ ${keptCurrent} is merged but checked out here, so it stays.`));
  if (dry) return;

  let failed = 0;
  for (const b of remote) {
    if (!sh("git", ["push", "--quiet", "origin", "--delete", b], { allowFail: true }).ok) {
      console.log(yellow(`⚠ Could not delete origin/${b} (protected?) — left as is.`));
      failed++;
    }
  }
  for (const b of local) {
    if (!sh("git", ["branch", "-D", "--quiet", b], { allowFail: true }).ok) {
      console.log(yellow(`⚠ Could not delete local ${b} (checked out in another worktree?) — left as is.`));
      failed++;
    }
  }
  const done = remote.length + local.length - failed;
  console.log(`Deleted ${done} branch${done === 1 ? "" : "es"}.`);
}

// ---- What would ship -------------------------------------------------------------------------

const compare = compareBranches("main", "develop");
const commits = compare.commits.filter((c) => c.parents.length < 2);
// main is always "ahead" by its release merge commits; only other commits there
// (a hotfix not merged back) block a release. The workflow re-checks this exactly.
const behind = compare.behind_by
  ? compareBranches("develop", "main").commits.filter((c) => c.parents.length < 2).length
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
  pruneMergedBranches({ dry: DRY });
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

if (DRY) {
  pruneMergedBranches({ dry: true });
  process.exit(0);
}
if (!(await confirm("Release to production?"))) process.exit(0);

// ---- Run it on GitHub ------------------------------------------------------------------------

const since = Date.now();
sh("gh", [
  "api", "-X", "POST", `repos/${repo}/actions/workflows/release.yml/dispatches`,
  "-f", "ref=develop", "-f", `inputs[sha]=${develop}`,
]);
const release = await findRun("release.yml", since, "develop");
if (!release) fail("The release started, but its run did not show up. Check the Actions tab.");
// Always followed, even with --no-watch: nothing merges until CI passes.
if (!(await watch(release, "Release (verify)", { always: true }))) {
  fail("CI did not pass, so nothing reached main. The run's log says why.");
}

// ---- Merge the verified commit into main and push ------------------------------------------

/**
 * Merge exactly `sha` into GitHub's main in a throwaway worktree, check the
 * result is byte-for-byte the verified tree, and push without force. Your
 * checkout, branch and working files are never touched.
 */
function promote(sha, count) {
  sh("git", ["fetch", "--no-tags", "--quiet", "origin",
    "+refs/heads/main:refs/remotes/origin/main", "+refs/heads/develop:refs/remotes/origin/develop"]);
  const dir = mkdtempSync(join(tmpdir(), "childbooks-release-"));
  // `fail()` exits the process, which skips `finally`: clean up on exit too.
  const cleanup = () => {
    sh("git", ["worktree", "remove", "--force", dir], { allowFail: true });
    rmSync(dir, { recursive: true, force: true });
  };
  process.once("exit", cleanup);
  try {
    sh("git", ["worktree", "add", "--quiet", "--detach", dir, "origin/main"]);
    const git = (args, opts) => sh("git", ["-C", dir, ...args], opts);
    git(["merge", "--no-ff", "--no-edit", "-m", `Release develop@${sha.slice(0, 7)} (${count} commits)`, sha]);
    if (!git(["diff", "--quiet", sha, "HEAD"], { allowFail: true }).ok) {
      fail("The merge result differs from the verified commit. Nothing was pushed.");
    }
    // No force: if main moved since the release started, the push is refused.
    git(["push", "--quiet", "origin", "HEAD:refs/heads/main"]);
    return git(["rev-parse", "HEAD"]).out;
  } finally {
    process.off("exit", cleanup);
    cleanup();
  }
}

const merged = promote(develop, commits.length);
console.log(`\nmain is now at ${bold(merged.slice(0, 7))}. The frontend rolls out through App Hosting; the rollout watch reports it.`);
pruneMergedBranches({ dry: false });
if (!WATCH) process.exit(0);

// Follow the backend deploy the push to main started.
const deploy = await findRun("deploy.yml", since, "main");
if (!deploy) {
  console.log(yellow("The backend deploy did not show up yet — check the Actions tab."));
  process.exit(0);
}
process.exit((await watch(deploy, "Deploy (backend)")) ? 0 : 1);
