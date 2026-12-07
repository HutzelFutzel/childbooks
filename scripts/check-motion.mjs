/**
 * check-motion.mjs — keep the Chat studio's motion one language.
 *
 *   yarn check:motion            check
 *   yarn check:motion --update   accept the current counts as the new baseline
 *
 * The language is written in docs/MOTION.md: one curve at three speeds, two
 * accent colors, nothing bounces, nothing loops once it has settled. This
 * script holds the code to it where a reviewer's eye would miss it.
 *
 * It is a ratchet. The counts that existed when it was introduced are kept in
 * scripts/motion-baseline.json; a file may only go down, never up, and a new
 * file starts at zero. Run with --update after removing drift so the baseline
 * follows it down. Raising a count by hand needs the design review named in
 * docs/MOTION.md, not a quiet edit.
 *
 * The guide's own acting (breathing, hops, cheering) is character animation
 * with its own timing, so its files are listed in ACTING and not checked.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCOPE = ["books-frontend/src/ui/guide"];
const BASELINE = join(root, "scripts", "motion-baseline.json");

/** Character animation: the guide acts, it does not explain a change. */
const ACTING = new Set([
  "books-frontend/src/ui/guide/chat/GuideCharacter.tsx",
  "books-frontend/src/ui/guide/chat/OpeningScene.tsx",
  "books-frontend/src/ui/guide/book/ArtSlot.tsx",
  // The tokens themselves.
  "books-frontend/src/ui/guide/motion.ts",
]);

const RULES = {
  bounce: {
    what: "A bouncy or springy curve (back, elastic, bounce, spring, GSAP_POP); motion explains a change and nothing bounces",
    re: /\bback\.(?:in|out|inOut)\b|\belastic\b|\bbounce\.(?:in|out|inOut)\b|\bGSAP_POP\b|type:\s*["']spring["']/g,
  },
  ease: {
    what: "An easing curve written by hand; use GSAP_EASE / GSAP_EASE_TRAVEL or the framer transitions in ui/guide/motion.ts",
    re: /\bease:\s*(?:["'][a-zA-Z]|\[)/g,
  },
  duration: {
    what: "A duration written as a number; use DURATION.fast / base / slow or the framer transitions in ui/guide/motion.ts",
    re: /\bduration:\s*\d/g,
  },
  loop: {
    what: "A loop that never ends; only work in progress may loop, and it stops when the work does",
    re: /\brepeat:\s*(?:-1|Infinity)\b/g,
  },
  filter: {
    what: "An animated filter or blur; animate transform, opacity and clip-path only",
    re: /\b(?:filter|backdropFilter):\s*["'`][^"'`]*(?:blur|brightness|saturate|drop-shadow)/g,
  },
};

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path));
    else if (/\.(tsx?|css)$/.test(name)) out.push(path);
  }
  return out;
}

const counts = {};
for (const dir of SCOPE) {
  for (const path of files(join(root, dir))) {
    const rel = relative(root, path).split("\\").join("/");
    if (ACTING.has(rel)) continue;
    const text = readFileSync(path, "utf8");
    for (const [rule, { re }] of Object.entries(RULES)) {
      const n = (text.match(re) ?? []).length;
      if (n > 0) (counts[rel] ??= {})[rule] = n;
    }
  }
}

if (process.argv.includes("--update")) {
  const sorted = Object.fromEntries(Object.keys(counts).sort().map((k) => [k, counts[k]]));
  writeFileSync(BASELINE, JSON.stringify(sorted, null, 2) + "\n");
  console.log(`Motion baseline written: ${Object.keys(sorted).length} files.`);
  process.exit(0);
}

let baseline = {};
try {
  baseline = JSON.parse(readFileSync(BASELINE, "utf8"));
} catch {
  console.error("No scripts/motion-baseline.json. Run `yarn check:motion --update` once to create it.");
  process.exit(1);
}

const problems = [];
const lower = [];
for (const [file, byRule] of Object.entries(counts)) {
  for (const [rule, n] of Object.entries(byRule)) {
    const was = baseline[file]?.[rule] ?? 0;
    if (n > was) problems.push(`${file}: ${RULES[rule].what} (${n} here, ${was} allowed).`);
  }
}
for (const [file, byRule] of Object.entries(baseline)) {
  for (const [rule, was] of Object.entries(byRule)) {
    if ((counts[file]?.[rule] ?? 0) < was) lower.push(`${file} (${rule})`);
  }
}

const total = (o) => Object.values(o).reduce((s, r) => s + Object.values(r).reduce((a, b) => a + b, 0), 0);
console.log(`Motion: ${total(counts)} places off the language in ${Object.keys(counts).length} files (baseline ${total(baseline)}).`);
if (lower.length > 0) {
  console.log(`  Fewer than the baseline in ${lower.length} place(s); run \`yarn check:motion --update\` to lock that in.`);
}
if (problems.length > 0) {
  console.error(`\n${problems.length} problem(s). The motion language is in docs/MOTION.md.`);
  for (const p of problems) console.error(`  ✗ ${p}`);
  process.exit(1);
}
console.log("  No new drift.");
