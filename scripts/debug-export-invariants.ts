/**
 * Debug export invariants — the properties that keep the per-book debug export
 * complete and safe as the app grows. Run by `yarn check:debug-export`.
 *
 *   1. COVERAGE. Every data store the source code touches (top-level collection,
 *      per-user subcollection, per-user KV key) is listed in `DATA_STORE_COVERAGE`,
 *      either mapped to an export section or skipped with a reason; and nothing
 *      listed there has disappeared from the code. This is the check that fails
 *      when a feature adds new data about a book and forgets the export.
 *      (Fields on `Project` and chat messages are covered at compile time by the
 *      mapped types `PROJECT_FIELDS` / `GUIDE_MESSAGE_FIELDS`.)
 *   2. Every section has a server collector, and the route is gated on the
 *      personal-data grant AHEAD of the general projects rule (first match wins).
 *   3. The sanitizer: timestamps become readable, pictures never end up in a
 *      paste, caps are stated where they cut.
 *   4. Version trees collapse wherever they are; blob references are found
 *      wherever they are.
 *   5. The Markdown states denied / failed / empty / omitted sections instead of
 *      silently leaving them out, and fences survive backticks in user text.
 *
 * Offline and deterministic: the scan reads source as text; the rest is pure code.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import {
  compactVersionTrees,
  DATA_STORE_COVERAGE,
  DEBUG_PRESETS,
  DEBUG_SECTION_IDS,
  DEBUG_SECTIONS,
  fence,
  findBlobReferences,
  MAX_LOG_LIMIT,
  parseDebugOptions,
  parseSectionList,
  renderDebugMarkdown,
  sanitizeForExport,
  summarizeBook,
  summarizeTranscript,
  type DebugExportBundle,
} from "../books-frontend/src/core/analytics/projectDebugExport";
import {
  ASSET_GROUPS,
  assignZipNames,
  classifyProjectBlobs,
  extensionFor,
  safeFileName,
} from "../books-frontend/src/core/analytics/projectAssets";

/** The bundle runs from a cache folder, so find the repo root by walking up from the working directory. */
const ROOT = (() => {
  let dir = process.cwd();
  for (let i = 0; i < 8; i += 1) {
    try {
      const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: string };
      if (pkg.name === "childbooks") return dir;
    } catch {
      // Not this one — keep walking.
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
})();
const checks: string[] = [];
const failures: string[] = [];
function check(name: string, ok: boolean, detail = ""): void {
  (ok ? checks : failures).push(name);
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail ? `\n       ${detail}` : ""}`);
}

// ---------------------------------------------------------------------------
// 1. Data-store coverage
// ---------------------------------------------------------------------------

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.d\.ts$/.test(name)) out.push(p);
  }
  return out;
}

/**
 * Find every store one source text names. Patterns, in the forms this codebase uses:
 *   users/${uid}/name                     per-user subcollection (template paths)
 *   .collection("name")                   collection by literal
 *   .collection(CONST) / .doc(`${CONST}/  collection by a `const CONST = "name"` in the same file
 *   .doc(`name/${…}`)                     top-level doc by template
 *   kv keys: `const …KEY… = "name"` and `name:${…}` templates in files that use `.kv.`
 */
const CONST_RE = /const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"([a-zA-Z][a-zA-Z0-9]*)"/g;

/**
 * `shared` resolves constants imported from another file (`export const EVENTS = "…"`):
 * names declared exactly once across the tree. A file's own constants win.
 */
function scanText(text: string, add: (name: string) => void, shared: Map<string, string> = new Map()): void {
  for (const m of text.matchAll(/users\/\$\{[^}]+\}\/([a-zA-Z][a-zA-Z0-9]*)/g)) add(`users/{uid}/${m[1]}`);
  for (const m of text.matchAll(/\.collection\(\s*"([a-zA-Z][a-zA-Z0-9]*)"\s*\)/g)) add(m[1]);
  for (const m of text.matchAll(/\.doc\(\s*`([a-zA-Z][a-zA-Z0-9]*)\/\$\{/g)) add(m[1]);
  const local = new Map([...text.matchAll(CONST_RE)].map((m) => [m[1], m[2]]));
  const resolve = (name: string) => local.get(name) ?? shared.get(name);
  for (const m of text.matchAll(/\.collection\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)/g)) {
    const v = resolve(m[1]);
    if (v) add(v);
  }
  for (const m of text.matchAll(/\.doc\(\s*`\$\{([A-Za-z_][A-Za-z0-9_]*)\}\//g)) {
    const v = resolve(m[1]);
    if (v) add(v);
  }
  if (/\.kv\./.test(text)) {
    for (const m of text.matchAll(/const\s+[A-Za-z_]*KEY[A-Za-z_]*\s*=\s*"([a-zA-Z][a-zA-Z0-9:-]*)"/g)) add(`kv:${m[1]}`);
    for (const m of text.matchAll(/`([a-z][a-zA-Z-]*:)\$\{/g)) add(`kv:${m[1]}`);
  }
}

/** Every store the files name, with the first file that names it. */
function scanStores(files: string[]): Map<string, string> {
  const texts = files.map((file) => ({ file, text: readFileSync(file, "utf8") }));
  // Exported constants declared once in the whole tree, for cross-file imports.
  const counts = new Map<string, { value: string; n: number }>();
  for (const { text } of texts) {
    for (const m of text.matchAll(/export\s+const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"([a-zA-Z][a-zA-Z0-9]*)"/g)) {
      const prev = counts.get(m[1]);
      counts.set(m[1], { value: m[2], n: (prev?.n ?? 0) + 1 });
    }
  }
  const shared = new Map([...counts].filter(([, v]) => v.n === 1).map(([k, v]) => [k, v.value]));
  const found = new Map<string, string>();
  for (const { file, text } of texts) {
    scanText(
      text,
      (name) => {
        if (!found.has(name)) found.set(name, relative(ROOT, file));
      },
      shared,
    );
  }
  return found;
}

const sourceFiles = [...walk(join(ROOT, "functions/src")), ...walk(join(ROOT, "books-frontend/src"))];
const stores = scanStores(sourceFiles);
check("the source scan finds the stores it is meant to", ["projects", "systemLogs", "users/{uid}/guideTurns", "kv:project:", "kv:guide:"].every((s) => stores.has(s)), [...stores.keys()].join(", "));

const unmapped = [...stores.entries()].filter(([name]) => !(name in DATA_STORE_COVERAGE));
check(
  "every data store in the code is covered by the debug export or skipped with a reason",
  unmapped.length === 0,
  unmapped
    .map(([name, file]) => `"${name}" (first seen in ${file}) — add it to DATA_STORE_COVERAGE in books-frontend/src/core/analytics/projectDebugExport.ts, and to a collector in functions/src/projectDebugExport.ts if it can be tied to one book`)
    .join("\n       "),
);

const stale = Object.keys(DATA_STORE_COVERAGE).filter((name) => !stores.has(name));
check(
  "DATA_STORE_COVERAGE lists nothing the code no longer uses",
  stale.length === 0,
  `no longer found in the source: ${stale.join(", ")} — remove them (or teach scanStores the new access pattern)`,
);

const badCoverage = Object.entries(DATA_STORE_COVERAGE).filter(([, c]) =>
  "section" in c ? !(DEBUG_SECTION_IDS as string[]).includes(c.section) : !c.skip.trim(),
);
check("each coverage entry names a real section or gives a reason", badCoverage.length === 0, badCoverage.map(([n]) => n).join(", "));

// The scan itself must catch the shapes it claims to, so a quiet scan means "nothing new", not "blind".
{
  const probe = `
    db().collection(\`users/\${uid}/newThings\`);
    db().collection("topLevel");
    const NEWS = "newsItems"; db().collection(NEWS);
    const LOGS = "auditTrail"; db().doc(\`\${LOGS}/\${id}\`);
    db().doc(\`widgets/\${id}\`);
    backend.kv.get(x); const FOO_KEY = "foo-bar"; const k = (id) => \`thing:\${id}\`;
  `;
  const seen = new Set<string>();
  scanText(probe, (n) => seen.add(n));
  const want = ["users/{uid}/newThings", "topLevel", "newsItems", "auditTrail", "widgets", "kv:foo-bar", "kv:thing:"];
  check("the scan recognises each access pattern", want.every((w) => seen.has(w)), `missed: ${want.filter((w) => !seen.has(w)).join(", ")}`);
}

// ---------------------------------------------------------------------------
// 2. Collectors and the route gate
// ---------------------------------------------------------------------------

const serverSrc = readFileSync(join(ROOT, "functions/src/projectDebugExport.ts"), "utf8");
const missingCollectors = DEBUG_SECTION_IDS.filter((id) => !new RegExp(`\\n\\s+async ${id}\\(ctx\\)`).test(serverSrc));
check("every section has a server collector", missingCollectors.length === 0, missingCollectors.join(", "));

const permSrc = readFileSync(join(ROOT, "functions/src/permissions.ts"), "utf8");
const exportRule = permSrc.indexOf("debug-export$/, gate: key(\"analysis.users.pii\", \"read\")");
const projectsRule = permSrc.indexOf("{ test: /^\\/admin\\/projects(\\/|$)/");
check(
  "the export route needs the personal-data grant, and is matched before the projects rule",
  exportRule > 0 && projectsRule > 0 && exportRule < projectsRule,
  `export rule at ${exportRule}, projects rule at ${projectsRule}`,
);
check("every export is audited", /logAudit\(actorUid, "debug_export"/.test(serverSrc));
check("the app registers the route", /registerProjectDebugExportRoutes\(app\)/.test(readFileSync(join(ROOT, "functions/src/app.ts"), "utf8")));

check("section ids are unique", new Set(DEBUG_SECTION_IDS).size === DEBUG_SECTION_IDS.length);
check(
  "presets only name real sections",
  DEBUG_PRESETS.every((p) => p.sections.every((id) => (DEBUG_SECTION_IDS as string[]).includes(id))),
);
check("unknown section ids are dropped, order follows the registry", JSON.stringify(parseSectionList("logs,nope,book")) === JSON.stringify(["book", "logs"]));
check("no sections asked for means the recommended ones", JSON.stringify(parseSectionList("")) === JSON.stringify(DEBUG_SECTIONS.filter((s) => s.defaultOn).map((s) => s.id)));
check("logLimit is clamped", parseDebugOptions({ logLimit: "999999" }).logLimit === MAX_LOG_LIMIT && parseDebugOptions({ logLimit: "-3" }).logLimit > 0);
check("boolean options parse from query strings", parseDebugOptions({ full: "true", userLogs: "false" }).full === true && parseDebugOptions({ userLogs: "false" }).userLogs === false);

// ---------------------------------------------------------------------------
// 3. Sanitizer
// ---------------------------------------------------------------------------

const t = Date.UTC(2026, 3, 5, 12, 0, 0);
const sanitized = sanitizeForExport({
  createdAt: t,
  durationMs: 1234,
  ts: { _seconds: t / 1000, _nanoseconds: 0 },
  stamp: { toDate: () => new Date(t) },
  pic: `data:image/png;base64,${"A".repeat(5000)}`,
  b64: "iVBORw0KGgoAAAANSUhEUgAA+/".repeat(40),
  long: "Once upon a time. ".repeat(1200),
  list: Array.from({ length: 600 }, (_, i) => i),
  fn: () => 1,
}) as Record<string, unknown>;
check("ms timestamps under *At keys gain an ISO twin", sanitized.createdAt_iso === new Date(t).toISOString() && sanitized.createdAt === t);
check("durations are not mistaken for timestamps", !("durationMs_iso" in sanitized));
check("Firestore Timestamps become ISO strings", sanitized.ts === new Date(t).toISOString() && sanitized.stamp === new Date(t).toISOString());
check("pictures never end up in a paste", String(sanitized.pic).startsWith("[data URL") && String(sanitized.b64).startsWith("[base64"));
check("long strings are cut, and say so", String(sanitized.long).length < 21600 && String(sanitized.long).includes("more chars cut"));
check("long arrays are cut, and say so", Array.isArray(sanitized.list) && String((sanitized.list as unknown[]).at(-1)).includes("more items cut"));
check("functions are dropped", !("fn" in sanitized));
check("ordinary text is untouched", sanitizeForExport("Mia, 5, loves frogs") === "Mia, 5, loves frogs");

// ---------------------------------------------------------------------------
// 4. Version trees and blob references
// ---------------------------------------------------------------------------

const tree = (cursor: string, ids: string[]) => ({
  rootId: ids[0],
  cursorId: cursor,
  nodes: Object.fromEntries(ids.map((id) => [id, { id, seq: 1, createdAt: t, content: { blobId: `blob-${id}`, mimeType: "image/png" } }])),
});
const project = {
  id: "p1",
  title: "Mia and the Frog",
  stage: "illustrate",
  config: { storyText: "Once upon a time ```code``` there was a frog.", ageRangeId: "3-5" },
  anchors: [{ id: "a1", name: "Mia", type: "character", mode: "generate", include: true, versions: tree("v1", ["v1"]) }],
  screenplay: {
    rootId: "s1",
    cursorId: "s2",
    nodes: {
      s1: { content: { notes: "", spreads: [] } },
      s2: { content: { notes: "", spreads: [{ id: "sp1", kind: "page", text: "Mia | the frog" }, { id: "sp2", kind: "page", text: "The end" }] } },
    },
  },
  illustrations: { sp1: tree("b", ["a", "b"]), "cover-front": tree("c", ["c"]) },
  authoringState: { version: 1, portraits: { p1: tree("x", ["x", "y", "z"]) } },
};
const compact = compactVersionTrees(project) as Record<string, any>;
check("version trees collapse to the selected version", compact.illustrations.sp1.current.blobId === "blob-b" && compact.illustrations.sp1.versions === 2);
check("nested version trees collapse too (found structurally)", compact.authoringState.portraits.p1.versions === 3 && compact.anchors[0].versions.versions === 1);
const refs = findBlobReferences(project);
const ids = refs.map((r) => r.blobId).sort();
check("every referenced picture is found, old versions included", ["blob-a", "blob-b", "blob-c", "blob-v1", "blob-x", "blob-y", "blob-z"].every((b) => ids.includes(b)), ids.join(","));
check("each reference names where it is used", refs.find((r) => r.blobId === "blob-b")!.refs[0] === "illustrations.sp1.nodes.b.content.blobId");

const bookSummary = summarizeBook(project as never).join("\n");
check("the page table joins the plan with each page's current picture", /\| 1 \| sp1 \| page \| Mia \\\| the frog \| blob-b \| 2 \|/.test(bookSummary), bookSummary);
check("cover slots outside the plan are listed", bookSummary.includes("Other illustration slots: cover-front"));
check("a missing book does not throw", summarizeBook(null)[0].includes("No book"));
check(
  "the transcript reads as a script with failures marked",
  summarizeTranscript([
    { id: "1", role: "reader", text: "she is 5", at: t, applied: ["age" as never] },
    { id: "2", role: "guide", text: "Lovely!", at: t + 1, failed: true },
  ]).join("\n").includes("USER** _(applied: age)_"),
);

// ---------------------------------------------------------------------------
// 5. Markdown
// ---------------------------------------------------------------------------

check("fences survive backticks in user text", (() => {
  const f = fence("a ```b``` c");
  return f.startsWith("````") && f.endsWith("````");
})());
const bundle: DebugExportBundle = {
  formatVersion: 1,
  generatedAt: new Date(t).toISOString(),
  env: "dev",
  exportedBy: "admin",
  key: "u1__p1",
  uid: "u1",
  projectId: "p1",
  title: "Mia and the Frog",
  options: parseDebugOptions({}),
  sectionIds: ["overview", "book", "logs", "orders"],
  sections: {
    overview: { status: "ok", summary: ["- hello"], data: { a: 1 } },
    book: { status: "error", error: "boom" },
    logs: { status: "denied", error: "needs the analysis.logs permission" },
    orders: { status: "empty", notes: ["nothing bought"] },
  },
};
const md = renderDebugMarkdown(bundle, { problem: "Page 7 is blank" });
check("the problem statement leads", md.indexOf("## Reported problem") < md.indexOf("## Overview") && md.includes("Page 7 is blank"));
check("failed sections say so", md.includes("Collecting this section failed:** boom"));
check("denied sections say so", md.includes("Not included: needs the analysis.logs permission"));
check("empty sections say so, with their notes", md.includes("_Nothing stored._") && md.includes("nothing bought"));
check("sections that were not requested are named", /Sections NOT included: .*transcript/.test(md));
check("summaries-only leaves out the JSON", !renderDebugMarkdown(bundle, { summariesOnly: true }).includes("```json"));

// ---------------------------------------------------------------------------
// 6. Asset download
// ---------------------------------------------------------------------------

{
  const withUploads = {
    ...project,
    illustrations: { ...project.illustrations, gone: tree("g", ["g"]) },
    authoringState: {
      ...project.authoringState,
      styleSourceArt: [{ blobId: "blob-upload", mimeType: "image/png", createdAt: t }],
      somethingNew: { picture: { blobId: "blob-new" } },
    },
  };
  const classified = classifyProjectBlobs(withUploads);
  const everyRef = findBlobReferences(withUploads).map((r) => r.blobId);
  check(
    "every picture the book references is downloadable (nothing dropped)",
    everyRef.every((id) => classified.has(id)),
    everyRef.filter((id) => !classified.has(id)).join(", "),
  );
  const g = (id: string) => classified.get(id);
  check("the current page picture is a current page, labelled with its page number", g("blob-b")?.group === "pages" && g("blob-b")!.label === "Page 1 · current (v2 of 2)", JSON.stringify(g("blob-b")));
  check("older page versions are kept apart", g("blob-a")?.group === "pageVersions" && g("blob-a")!.label === "Page 1 · v1 of 2");
  check("covers are named", g("blob-c")?.label.startsWith("Front cover"));
  check("a picture for a page no longer in the plan still downloads", g("blob-g")?.group === "pages" && /Removed or unplaced/.test(g("blob-g")!.label));
  check("cast references and portraits are cast", g("blob-v1")?.group === "cast" && g("blob-x")?.group === "cast" && g("blob-y")?.group === "castVersions");
  check("uploaded artwork is found by its field", g("blob-upload")?.group === "uploads");
  check("a new kind of picture lands in Other, with where it is referenced", g("blob-new")?.group === "other" && g("blob-new")!.refs[0] === "authoringState.somethingNew.picture.blobId");
  check("likeness photos are off by default and marked sensitive", ASSET_GROUPS.some((x) => x.id === "likeness" && !x.defaultOn && x.sensitive));

  const named = assignZipNames([
    { id: "1", group: "pages", label: "Page 1 · current", path: "p", contentType: "image/png", bytes: 1, exists: true, refs: [], createdAt: null },
    { id: "2", group: "pages", label: "Page 1 · current", path: "p", contentType: "image/png", bytes: 1, exists: true, refs: [], createdAt: null },
    { id: "3", group: "print", label: "interior PDF", path: "p", contentType: "application/pdf", bytes: 1, exists: true, refs: [], createdAt: null },
  ]);
  check("ZIP names are unique, foldered and carry the right extension", new Set(named.map((n) => n.zipName)).size === 3 && named[0].zipName.startsWith("pages/001 ") && named[0].zipName.endsWith(".png") && named[2].zipName === "print/001 interior PDF.pdf", named.map((n) => n.zipName).join(" | "));
  check("file names cannot escape their folder", !safeFileName("../../etc/passwd").includes("/") && safeFileName("Zoë’s Tent") === "Zoe-s Tent");
  check("unknown content types still get an extension", extensionFor("image/heic") === "heic" && extensionFor(null) === "bin");

  const assetRule = permSrc.indexOf("/assets(\\/(download|file))?$/, gate: key(\"analysis.users.pii\", \"read\")");
  check("asset routes need the personal-data grant, matched before the projects rule", assetRule > 0 && assetRule < projectsRule);
  const assetSrc = readFileSync(join(ROOT, "functions/src/projectAssets.ts"), "utf8");
  check("asset downloads are audited", /logAudit\(actorUid, "assets_download"/.test(assetSrc));
  check("the file endpoint only serves this book's catalog", /allowedItems\(mirror/.test(assetSrc) && /if \(!item\) return fail\(res, 404/.test(assetSrc));
  check("the app registers the asset routes", /registerProjectAssetRoutes\(app\)/.test(readFileSync(join(ROOT, "functions/src/app.ts"), "utf8")));
}

console.log(`\n${checks.length} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
