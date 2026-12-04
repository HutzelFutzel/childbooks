// Smoke test against the Firestore emulator: seeds a small book and drives the
// built server over stdio with a real MCP client.
//   firebase emulators:start --only firestore --project demo-test   (in another shell)
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 yarn smoke:mcp
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Set FIRESTORE_EMULATOR_HOST — this script writes seed data.");
const PROJECT = "demo-test";
initializeApp({ projectId: PROJECT });
const db = getFirestore();
const uid = "user1", pid = "proj1", t0 = Date.parse("2026-12-01T10:00:00Z");
await db.doc("users/user1").set({ email: "parent@example.com", displayName: "Pat", sparkBalance: 12, projectCount: 1 });
await db.doc(`projects/${uid}__${pid}`).set({ uid, projectId: pid, title: "Moon Trip", createdAt: t0, lastActionAt: t0 + 9000, milestones: { created: t0, storyDrafted: t0 + 5000 } });
await db.doc(`users/${uid}/store/${encodeURIComponent(`project:${pid}`)}`).set({ updatedAt: t0 + 9000, json: JSON.stringify({ id: pid, title: "Moon Trip", createdAt: t0, updatedAt: t0 + 9000, stage: "story", furthestStage: "story", config: { ageRangeId: "3-5" }, illustrations: { "page-1": {} } }) });
await db.doc(`users/${uid}/store/${encodeURIComponent(`guide:${pid}`)}`).set({ json: JSON.stringify({ version: 1, skipped: [], messages: [
  { id: "m1", role: "guide", text: "Who is the hero?", at: t0 + 1000 },
  { id: "m2", role: "reader", text: "My daughter Mia, she is 4", at: t0 + 2000, applied: ["heroes"] },
  { id: "m3", role: "guide", text: "Lovely! What happens?", at: t0 + 3000 },
  { id: "m4", role: "reader", text: "make it rhyme please", at: t0 + 4000, failed: true },
] }) });
await db.doc(`users/${uid}/guideTurns/t1`).set({ turnId: "t1", projectId: pid, createdAt: t0 + 2100, message: "My daughter Mia, she is 4", intent: "answer", route: "slots", reply: "Lovely!", confidence: 0.92, claims: [{ slot: "heroes", op: "set", confidence: 0.9, evidence: "My daughter Mia" }], refused: [], commands: [], model: { provider: "openai", id: "gpt-x" }, latencyMs: 900, outcome: { applied: ["heroes"], unchanged: [], rejected: [], admittedFailure: false } });
await db.doc(`users/${uid}/guideTurns/t2`).set({ turnId: "t2", projectId: pid, createdAt: t0 + 4100, message: "make it rhyme please", intent: "unclear", route: "none", reply: "Sorry, I didn't get that", confidence: 0.3, claims: [], refused: [{ slot: "rhyme", refusal: "unknown", reason: "no such slot" }], failure: { kind: "parse", detail: "bad json" }, model: { provider: "openai", id: "gpt-x" }, latencyMs: 4000 });
await db.doc(`users/${uid}/guideTurns/other`).set({ turnId: "other", projectId: "proj2", createdAt: t0, message: "x" });
await db.doc(`users/${uid}/guideEvents/e1`).set({ projectId: pid, kind: "error", detail: { where: "chat" }, createdAt: t0 + 4200 });
await db.doc(`actionRuns/r1`).set({ runId: "r1", uid, projectId: pid, at: t0 + 2050, action: "guideSpeak", outcome: "ok", costUsd: { total: 0.002 }, calls: { total: 1, failures: 0 } });
await db.doc(`actionRuns/r2`).set({ runId: "r2", uid, projectId: pid, at: t0 + 4150, action: "guideSpeak", outcome: "failed", errorCode: "parse", costUsd: { total: 0.003 }, calls: { total: 2, failures: 2, failed: [{ step: "interpret" }] } });
await db.doc(`users/${uid}/jobs/j1`).set({ kind: "image", status: "error", projectId: pid, createdAt: t0 + 6000, error: "provider timeout", progress: { total: 2, completed: 1, failed: 1 } });
await db.doc(`users/${uid}/jobs/j1/tasks/k1`).set({ status: "done", result: { blobId: "b1" } });
await db.doc(`systemLogs/l1`).set({ at: t0 + 4160, severity: "error", source: "backend", event: "guide.turn.unread", message: "Guide interpreter could not read a turn (parse)", uid, projectId: pid });

const server = fileURLToPath(new URL("./dist/index.js", import.meta.url));
const client = new Client({ name: "smoke", version: "0" });
await client.connect(new StdioClientTransport({ command: "node", args: [server], env: { ...process.env, PROD_READER_PROJECT: PROJECT }, stderr: "inherit" }));
const { tools } = await client.listTools();
console.log("TOOLS:", tools.map((t) => t.name).join(", "));
const call = async (name, args) => {
  const r = await client.callTool({ name, arguments: args });
  console.log(`\n=== ${name} ${JSON.stringify(args)}${r.isError ? " (ERROR)" : ""}\n${r.content[0].text.slice(0, 1800)}`);
  return r;
};
await call("project_find", { projectId: pid });
await call("project_overview", { projectId: pid });
await call("project_chat", { projectId: pid, withInterpreter: true });
await call("project_decisions", { projectId: pid, onlyProblems: true });
await call("project_timeline", { projectId: `${uid}__${pid}` });
await call("project_document", { projectId: pid, path: "config" });
await call("project_jobs", { projectId: pid, jobId: "j1" });
await call("user_find", { email: "parent@example.com" });
await call("user_overview", { uid });
await call("query_collection", { collection: "actionRuns", where: [{ field: "at", op: ">=", value: "@time:2026-12-01T10:00:03Z" }] });
await call("count_documents", { collection: "guideTurns", collectionGroup: true });
await call("get_document", { path: `users/${uid}/store/${encodeURIComponent(`guide:${pid}`)}` });
await call("list_collections", {});
await call("project_overview", { projectId: "nope" });
await client.close();
