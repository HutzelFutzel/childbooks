/**
 * check-ui.mjs — keep the interface on its shared components and scales.
 *
 *   yarn check:ui            check
 *   yarn check:ui --update   accept the current counts as the new baseline
 *
 * The rules are written in .agents/skills/ui-components/SKILL.md. This script
 * catches the drift a reviewer misses: a button styled by hand, a one-off font
 * size, text too small to read.
 *
 * It is a ratchet, like check-motion.mjs. What existed when it was introduced
 * is in scripts/ui-baseline.json; a file may only go down, and a new file
 * starts at zero. Run with --update after removing drift. Admin is not checked.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCOPE = ["books-frontend/src/ui", "books-frontend/src/app"];
const SKIP = /\/admin\//;
const BASELINE = join(root, "scripts", "ui-baseline.json");

/** A filled, padded <button>/<a>/<Link>: a button someone styled themselves. */
function handMadeButtons(text) {
  let n = 0;
  for (const m of text.matchAll(/<(?:button|a|Link|EditableLink|motion\.(?:button|a))\b/g)) {
    // Its own className: up to the next element's opening tag.
    const rest = text.slice(m.index + 1, m.index + 1200);
    const next = rest.search(/<[A-Za-z]/);
    const own = next === -1 ? rest : rest.slice(0, next);
    // A selectable chip or tile, filled because it is chosen: not a button.
    if (/\baria-(?:checked|pressed|selected)=/.test(own)) continue;
    const cls = own.match(/className=(?:"([^"]*)"|\{([\s\S]*)\})/);
    const value = cls?.[1] ?? cls?.[2] ?? "";
    const filled = /(?<![:\w-])(?:bg-(?:brand|magic|danger)-[567]00|from-(?:brand|magic)-[567]00|bg-ink-900)(?![\w/-])/.test(value);
    if (filled && /(?<![:\w-])px-[\d.]+/.test(value)) n += 1;
  }
  return n;
}

const count = (re) => (text) => (text.match(re) ?? []).length;
const RULES = {
  button: {
    what: "A button styled by hand; use Button or ButtonLink from ui/components/Button (or buttonClass)",
    count: handMadeButtons,
  },
  fontSize: {
    what: "A one-off font size; use text-xs, text-sm or text-base (and up)",
    count: count(/\btext-\[1[2-6](?:\.\d+)?px\]/g),
  },
  tinyText: {
    what: "Text under 12px; text-xs is the smallest",
    count: count(/\btext-\[(?:\d|1[01])(?:\.\d+)?px\]/g),
  },
};

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

const counts = {};
for (const path of SCOPE.flatMap((dir) => files(join(root, dir)))) {
  const rel = relative(root, path).split("\\").join("/");
  if (SKIP.test(rel)) continue;
  const text = readFileSync(path, "utf8");
  for (const [rule, { count: of }] of Object.entries(RULES)) {
    const n = of(text);
    if (n > 0) (counts[rel] ??= {})[rule] = n;
  }
}

if (process.argv.includes("--update")) {
  const sorted = Object.fromEntries(Object.keys(counts).sort().map((k) => [k, counts[k]]));
  writeFileSync(BASELINE, JSON.stringify(sorted, null, 2) + "\n");
  console.log(`UI baseline written: ${Object.keys(sorted).length} files.`);
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(BASELINE, "utf8"));
const problems = [];
for (const [file, byRule] of Object.entries(counts)) {
  for (const [rule, n] of Object.entries(byRule)) {
    const was = baseline[file]?.[rule] ?? 0;
    if (n > was) problems.push(`${file}: ${RULES[rule].what} (${n} here, ${was} allowed).`);
  }
}
const lower = Object.entries(baseline).some(([file, byRule]) =>
  Object.entries(byRule).some(([rule, was]) => (counts[file]?.[rule] ?? 0) < was),
);

if (problems.length > 0) {
  console.error(`${problems.length} problem(s). The rules are in .agents/skills/ui-components/SKILL.md.`);
  for (const p of problems) console.error(`  ✗ ${p}`);
  process.exit(1);
}
console.log("UI: no new drift.");
if (lower) console.log("  Some files improved; run `yarn check:ui --update` to lock that in.");
