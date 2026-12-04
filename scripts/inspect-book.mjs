#!/usr/bin/env node
/**
 * inspect-book.mjs — read one book from the local Firestore emulator and show
 * what each picture is drawn from: who is on it, and what each character is.
 *
 *   node scripts/inspect-book.mjs <projectId> [--json]
 *
 * Read-only. Talks to the emulator only (FIRESTORE_EMULATOR_HOST, default
 * 127.0.0.1:8081), never to the live database. The book is found by its id
 * across every user, so no uid is needed.
 *
 * What it flags: a character the cast calls an animal, toy or creature whose
 * page anchor still carries a person's age or an upright body. Such an anchor
 * is sized and aged like a child on every page it is on.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const projectId = args.find((arg) => !arg.startsWith("--"));
const asJson = args.includes("--json");
if (!projectId) {
  console.error("Usage: node scripts/inspect-book.mjs <projectId> [--json]");
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
function firebaseProject() {
  if (process.env.GCLOUD_PROJECT) return process.env.GCLOUD_PROJECT;
  try {
    return JSON.parse(readFileSync(join(here, "..", ".firebaserc"), "utf8")).projects?.default;
  } catch {
    return undefined;
  }
}
const host = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8081";
const gcp = firebaseProject() || "childbook-60f89";
const base = `http://${host}/v1/projects/${gcp}/databases/(default)/documents`;
// The emulator lets an "owner" token past the security rules. It means nothing to the live database.
const headers = { "Content-Type": "application/json", Authorization: "Bearer owner" };

async function findBook() {
  const key = `project:${projectId}`;
  const res = await fetch(`${base}:runQuery`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: "store", allDescendants: true }],
        where: { fieldFilter: { field: { fieldPath: "key" }, op: "EQUAL", value: { stringValue: key } } },
        limit: 5,
      },
    }),
  }).catch((error) => {
    throw new Error(`Could not reach the Firestore emulator at ${host} (${error.cause?.code ?? error.message}). Is it running?`);
  });
  if (!res.ok) throw new Error(`The emulator answered ${res.status}: ${await res.text()}`);
  const rows = (await res.json()).filter((row) => row.document);
  if (rows.length === 0) throw new Error(`No book ${projectId} in the emulator at ${host} (project ${gcp}).`);
  const doc = rows[0].document;
  return { path: doc.name.split("/documents/")[1], project: JSON.parse(doc.fields.json.stringValue) };
}

const cursorOf = (tree) => (tree && tree.nodes ? tree.nodes[tree.cursorId]?.content : undefined);
const norm = (name) => String(name ?? "").trim().toLowerCase();

function castMemberFor(anchor, cast) {
  if (anchor.castId) {
    const linked = cast.find((member) => member.id === anchor.castId);
    if (linked) return linked;
  }
  const keys = new Set([anchor.name, ...(anchor.aliasNames ?? [])].map(norm));
  return cast.find((member) => keys.has(norm(member.name))) ?? null;
}

function kindOf(member) {
  if (!member) return "?";
  if (member.kind) return member.kind;
  return member.bodyPlan && member.bodyPlan !== "bipedal" ? "animal" : "person";
}

function main(book) {
  const project = book.project;
  const cast = project.config?.storyBrief?.cast ?? [];
  const anchors = project.anchors ?? [];
  const byId = new Map(anchors.map((anchor) => [anchor.id, anchor]));
  const characters = anchors.filter((anchor) => anchor.type === "character");

  const rows = characters.map((anchor) => {
    const member = castMemberFor(anchor, cast);
    const kind = kindOf(member);
    const upright = !anchor.bodyPlan || anchor.bodyPlan === "bipedal";
    const problems = [];
    if (member && kind !== "person") {
      if (anchor.ageYears !== undefined) problems.push(`has a person's age (${anchor.ageYears})`);
      if (upright) problems.push(`has an upright body (bodyPlan ${anchor.bodyPlan ?? "unset, read as bipedal"})`);
      const species = (member.species ?? "").toLowerCase();
      if (species && !String(anchor.description ?? "").toLowerCase().includes(species)) {
        problems.push(`description never says "${member.species}"`);
      }
    }
    return {
      anchor: anchor.name,
      anchorId: anchor.id,
      castId: anchor.castId ?? null,
      cast: member ? { name: member.name, kind, species: member.species ?? null, age: member.age ?? null, bodyPlan: member.bodyPlan ?? null } : null,
      ageYears: anchor.ageYears ?? null,
      bodyPlan: anchor.bodyPlan ?? null,
      heightCm: anchor.heightCm ?? null,
      description: anchor.description ?? "",
      hasSheet: Boolean(anchor.versions),
      problems,
    };
  });

  const characterNames = new Set(characters.map((anchor) => anchor.name));
  const doc = cursorOf(project.screenplay);
  const units = doc
    ? [
        ...(doc.frontCover ? [{ id: "cover-front", label: "Front cover", spec: doc.frontCover }] : []),
        ...doc.spreads.filter((spread) => !spread.placeholder).map((spread, index) => ({ id: spread.id, label: `Page ${index + 1}`, spec: spread })),
      ]
    : [];
  const pages = units.map(({ id, label, spec }) => {
    const art = cursorOf(project.illustrations?.[id]);
    const listed = (spec.anchorIds ?? []).map((anchorId) => byId.get(anchorId)?.name ?? `(missing ${anchorId})`);
    const drawnWith = (art?.references ?? []).map((use) => byId.get(use.anchorId)?.name ?? use.anchorId);
    const depicted = (art?.depicted ?? []).map((d) => byId.get(d.anchorId)?.name ?? d.label ?? "?");
    const twice = depicted.filter((name, i) => depicted.indexOf(name) !== i);
    // Somebody listed and drawn with, whom the check could not find: most often drawn as somebody else.
    const unseen = art?.depicted ? listed.filter((name) => characterNames.has(name) && !depicted.includes(name)) : [];
    return {
      unit: label,
      illustration: spec.illustration ?? "",
      listed,
      drawnWith,
      depicted,
      ...(twice.length > 0 ? { drawnTwice: [...new Set(twice)] } : {}),
      ...(unseen.length > 0 ? { notFound: unseen } : {}),
      versions: Object.keys(project.illustrations?.[id]?.nodes ?? {}).length,
    };
  });

  if (asJson) {
    console.log(JSON.stringify({ path: book.path, characters: rows, pages }, null, 2));
    return;
  }

  console.log(`Book ${projectId}\n  stored at ${book.path}\n`);
  console.log("Characters (page anchor vs. the cast):");
  for (const row of rows) {
    const cast = row.cast ? `${row.cast.kind}${row.cast.species ? `, ${row.cast.species}` : ""}` : "not in the cast";
    console.log(`  ${row.anchor}  [cast: ${cast}]`);
    console.log(`    ageYears ${row.ageYears ?? "—"} · bodyPlan ${row.bodyPlan ?? "— (bipedal)"} · heightCm ${row.heightCm ?? "—"} · sheet ${row.hasSheet ? "yes" : "no"}`);
    console.log(`    description: ${row.description.slice(0, 160) || "—"}`);
    for (const problem of row.problems) console.log(`    ⚠ ${problem}`);
  }
  const withMany = pages.filter((page) => page.listed.length > 0);
  console.log("\nPictures (who is listed · whose sheets the current version was drawn with · who the check found in it):");
  for (const page of withMany) {
    console.log(`  ${page.unit} (${page.versions} version${page.versions === 1 ? "" : "s"})`);
    console.log(`    listed:     ${page.listed.join(", ")}`);
    console.log(`    drawn with: ${page.drawnWith.join(", ") || "—"}`);
    if (page.depicted.length > 0) console.log(`    found:      ${page.depicted.join(", ")}`);
    if (page.drawnTwice) console.log(`    ⚠ found twice: ${page.drawnTwice.join(", ")}`);
    if (page.notFound) console.log(`    ⚠ listed but not found in the picture: ${page.notFound.join(", ")}`);
  }
  const suspect = pages.filter((page) => page.notFound || page.drawnTwice);
  if (suspect.length > 0) console.log(`\nPictures to look at: ${suspect.map((page) => page.unit).join(", ")}`);
  const flagged = rows.filter((row) => row.problems.length > 0);
  console.log(
    flagged.length > 0
      ? `\nVerdict: ${flagged.map((row) => row.anchor).join(", ")} ${flagged.length === 1 ? "is" : "are"} stored like a person. Before the fix, every picture with them said their age and sized them like a child.`
      : "\nVerdict: every non-person character is stored as what the cast says. The size and age theory does not explain the pictures.",
  );
}

findBook()
  .then(main)
  .catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
