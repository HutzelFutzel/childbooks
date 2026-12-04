/**
 * Invariants for a picture's history (`core/guide/changeLog`): what the reader
 * asked of a portrait or a page, kept beside its versions, bounded, repaired on
 * read, and tied to the version each request led to.
 *
 * Pure functions only: no network, no model call.
 */
import assert from "node:assert/strict";
import {
  CHANGES_PER_PICTURE,
  changeKey,
  changesOf,
  hasPictureHistory,
  normalizeChangeLog,
  pictureTimeline,
  withChanges,
  type TimelineRequest,
  type TimelineVersion,
} from "../books-frontend/src/core/guide/changeLog";
import { authoringOf, withAuthoring } from "../books-frontend/src/core/guide/projectState";
import type { GuideTarget } from "../books-frontend/src/core/guide/target";
import type { Project } from "../books-frontend/src/core/types";
import { addVersion, createVersionTree, selectVersion } from "../books-frontend/src/core/versioning";

let passed = 0;
function check(condition: unknown, message: string): void {
  assert.ok(condition, message);
  passed += 1;
}
function section(name: string): void {
  console.log(`  ${name}`);
}

const maya: GuideTarget = { kind: "person", castId: "p1", name: "Maya" };
const page: GuideTarget = { kind: "page", unitId: "s3", page: 3 };

function book(): Project {
  return { id: "b1", config: {}, authoringState: { version: 1 } } as unknown as Project;
}

function portrait(blobId: string, createdAt: number) {
  return {
    blobId,
    mimeType: "image/png",
    createdAt,
    inputs: { subjectId: "p1", subjectSignature: "", styleKey: "", sourceKey: "" },
  };
}

function withPortraits(project: Project, times: number[]): Project {
  let tree = createVersionTree(portrait("b0", times[0]!), { label: "Portrait" });
  for (let i = 1; i < times.length; i++) tree = addVersion(tree, portrait(`b${i}`, times[i]!), { label: "Portrait" });
  return withAuthoring(project, { portraits: { p1: tree } });
}

// ---------------------------------------------------------------------------------------------
section("a request is kept on the picture it is about");
{
  let project = withChanges(book(), [changeKey(maya)], { kind: "change", text: "make her hair yellow", at: 100 });
  project = withChanges(project, [changeKey(page)], { kind: "change", text: "a pink sky", at: 110 });
  check(changeKey(maya) === "person:p1" && changeKey(page) === "unit:s3", "people and pages have their own keys");
  check(changesOf(project, "person:p1")[0]?.text === "make her hair yellow", "the reader's words are kept as said");
  check(changesOf(project, "unit:s3").length === 1, "a page keeps its own requests");
  check(hasPictureHistory(project, maya), "a picture with something asked has a history");
  check(!hasPictureHistory(book(), maya), "a picture with nothing asked and one version has none");
}

section("the same request seen twice is kept once");
{
  let project = withChanges(book(), ["person:p1"], { kind: "change", text: "make her hair yellow", at: 100 });
  // Typed, then the priced button tapped, then the job started: one request.
  project = withChanges(project, ["person:p1"], { kind: "new", text: "make her hair yellow", at: 5_000_000 });
  check(changesOf(project, "person:p1").length === 1, "the same words before any new picture are one request");
  // Once a picture came of it, asking again is a new request.
  project = withPortraits(project, [200]);
  project = withChanges(project, ["person:p1"], { kind: "change", text: "make her hair yellow", at: 300 });
  check(changesOf(project, "person:p1").length === 2, "the same words after a new picture are asked again");
  project = withChanges(project, ["person:p1"], { kind: "change", text: "glasses", at: 310 });
  check(changesOf(project, "person:p1").length === 3, "different words are a different request");
}

section("the log is bounded and repaired");
{
  let project = book();
  for (let i = 0; i < CHANGES_PER_PICTURE + 10; i++) {
    project = withChanges(project, ["unit:s1"], { kind: "change", text: `change ${i}`, at: i });
  }
  const list = changesOf(project, "unit:s1");
  check(list.length === CHANGES_PER_PICTURE, "a picture keeps at most its limit of requests");
  check(list.at(-1)?.text === `change ${CHANGES_PER_PICTURE + 9}`, "the newest requests are the ones kept");
  const repaired = normalizeChangeLog({
    "person:p1": [
      { id: "a", at: 2, kind: "change", text: "  hat  " },
      { id: "b", at: 1, kind: "bogus" },
      { id: "c", at: "x", kind: "new" },
      { id: "d", at: 1, kind: "surprise" },
    ],
    nonsense: [{ id: "e", at: 1, kind: "new" }],
    "unit:s2": "not a list",
  });
  check(Object.keys(repaired ?? {}).join() === "person:p1", "unknown keys and malformed lists are dropped");
  check(repaired?.["person:p1"]?.map((e) => e.id).join() === "d,a", "bad entries go, the rest are in time order");
  check(repaired?.["person:p1"]?.[1]?.text === "hat", "text is trimmed");
  check(normalizeChangeLog({}) === undefined && normalizeChangeLog(null) === undefined, "an empty log is no log");
  const stored = withAuthoring(book(), { changeLog: { "person:p1": [{ id: "z", at: 1, kind: "photo" }] } });
  check(authoringOf(stored).changeLog?.["person:p1"]?.[0]?.kind === "photo", "the log survives the authoring repair");
}

section("the timeline ties each version to what led to it");
{
  let project = withChanges(book(), ["person:p1"], { kind: "photo", at: 50 });
  project = withPortraits(project, [100, 300, 500]);
  project = withChanges(project, ["person:p1"], { kind: "change", text: "make her hair yellow", at: 200 });
  project = withChanges(project, ["person:p1"], { kind: "change", text: "add glasses", at: 400 });
  project = withChanges(project, ["person:p1"], { kind: "change", text: "a red scarf", at: 600 });
  const items = pictureTimeline(project, maya);
  const versions = items.filter((item): item is TimelineVersion => item.type === "version");
  const requests = items.filter((item): item is TimelineRequest => item.type === "request");
  check(versions.map((v) => v.number).join() === "1,2,3", "versions are numbered in the order they were drawn");
  check(versions[0]!.answers.map((e) => e.kind).join() === "photo", "the first version answers the photo");
  check(versions[1]!.answers[0]?.text === "make her hair yellow", "the second answers the change asked before it");
  check(versions[2]!.answers[0]?.text === "add glasses", "the third answers the next change");
  check(requests.find((r) => r.entry.text === "a red scarf")?.open === true, "a request with no picture after it is open");
  check(requests.filter((r) => r.open).length === 1, "answered requests are not open");
  check(versions[2]!.current && versions[2]!.latest, "the newest version is in the book unless another was chosen");
  check(
    items.map((item) => item.at).every((at, i, all) => i === 0 || at >= all[i - 1]!),
    "the timeline is in time order",
  );
}

section("choosing a version again is told, and moves the book");
{
  let project = withPortraits(book(), [100, 200]);
  const tree = authoringOf(project).portraits!.p1!;
  const first = Object.values(tree.nodes).find((node) => node.content.blobId === "b0")!;
  project = withAuthoring(project, { portraits: { p1: selectVersion(tree, first.id) } });
  project = withChanges(project, ["person:p1"], { kind: "chose", versionId: first.id, at: 300 });
  const items = pictureTimeline(project, maya);
  const chose = items.find((item): item is TimelineRequest => item.type === "request" && item.entry.kind === "chose");
  check(chose?.chosenNumber === 1 && chose.open === false, "a choice names the version chosen and is never open");
  const versions = items.filter((item): item is TimelineVersion => item.type === "version");
  check(versions[0]!.current && !versions[1]!.current && versions[1]!.latest, "the chosen version is in the book, the newest still marked newest");
}

section("versions drawn out of clock order stay in drawing order");
{
  const project = withPortraits(book(), [500, 400]);
  const versions = pictureTimeline(project, maya).filter((item): item is TimelineVersion => item.type === "version");
  check(versions[0]!.number === 1 && versions[1]!.at >= versions[0]!.at, "a later version is never placed before an earlier one");
}

console.log(`\n${passed} checks passed.`);
