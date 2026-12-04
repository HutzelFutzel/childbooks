/**
 * Everything that is known about one book, gathered from where the app keeps it.
 *
 * A project id alone does not address anything: every per-book document lives
 * under its owner (`users/{uid}/…`). The backend-only mirror `projects/{uid}__{id}`
 * carries both ids, so it is how an id is resolved to an owner.
 *
 * Sources (see functions/src for the writers):
 *   projects/{uid}__{pid}                   mirror: milestones, counters, cost  (projects.ts)
 *   users/{uid}/store/project%3A{pid}       the book itself, JSON in `json`     (projectStore.ts)
 *   users/{uid}/store/guide%3A{pid}         the chat transcript the user saw    (core/guide/session.ts)
 *   users/{uid}/guideTurns  (projectId==)   the interpreter's reading of each message, 90d TTL (guideTurns.ts)
 *   users/{uid}/guideEvents (projectId==)   taps/undos/errors in the studio, 90d TTL
 *   actionRuns              (projectId==)   one per user action: models, cost, outcome (actionRun.ts)
 *   users/{uid}/jobs        (projectId==)   image generation jobs (+ tasks)    (jobs.ts)
 *   systemLogs              (projectId==)   backend + client logs, 30–90d TTL  (logs.ts)
 *
 * Queries use one equality filter and sort in memory so no composite index is
 * needed; each source is capped and reports when it hit the cap.
 */
import type { Project } from "../../../books-frontend/src/core/types";
import type { GuideMessage, GuideSession } from "../../../books-frontend/src/core/guide/session";
import { getDoc, getDocs, query, type DocRecord } from "./db";
import { iso } from "./serialize";

export interface ProjectRef {
  uid: string;
  projectId: string;
}

export function mirrorPath(r: ProjectRef): string {
  return `projects/${r.uid}__${r.projectId}`;
}

export function storePath(uid: string, key: string): string {
  return `users/${uid}/store/${encodeURIComponent(key)}`;
}

/**
 * Owners of a project id. Normally one; ids are per-user so two owners is
 * possible in principle and is reported rather than guessed between.
 */
export async function resolveOwners(projectId: string): Promise<{ uid: string; via: string }[]> {
  // "uid__pid" pasted from the admin dashboard: take it at its word.
  const split = projectId.indexOf("__");
  if (split > 0) return [{ uid: projectId.slice(0, split), via: "compound key" }];

  const mirrors = await query({ collection: "projects", where: [{ field: "projectId", op: "==", value: projectId }], limit: 10 });
  if (mirrors.length > 0) return mirrors.map((m) => ({ uid: String(m.data?.uid ?? m.id.split("__")[0]), via: "projects mirror" }));

  // Books with no mirror (never ran a metered action): fall back to the logs.
  const runs = await query({ collection: "actionRuns", where: [{ field: "projectId", op: "==", value: projectId }], limit: 1, select: ["uid"] });
  if (runs[0]?.data?.uid) return [{ uid: String(runs[0].data.uid), via: "actionRuns" }];
  const logs = await query({ collection: "systemLogs", where: [{ field: "projectId", op: "==", value: projectId }], limit: 5, select: ["uid"] });
  const logUid = logs.map((l) => l.data?.uid).find((u) => typeof u === "string" && u);
  if (logUid) return [{ uid: String(logUid), via: "systemLogs" }];
  return [];
}

export async function resolveOne(projectId: string, uid?: string): Promise<ProjectRef> {
  const pid = projectId.includes("__") ? projectId.slice(projectId.indexOf("__") + 2) : projectId;
  if (uid) return { uid, projectId: pid };
  const owners = await resolveOwners(projectId);
  if (owners.length === 0) {
    throw new Error(`No owner found for project "${projectId}" (no mirror, action run or log mentions it). Pass uid explicitly if you know it.`);
  }
  if (owners.length > 1) {
    throw new Error(`Project id "${projectId}" belongs to several users: ${owners.map((o) => o.uid).join(", ")}. Pass uid.`);
  }
  return { uid: owners[0].uid, projectId: pid };
}

function parseJsonDoc<T>(doc: DocRecord): T | null {
  const raw = doc.data?.json;
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function loadProject(r: ProjectRef): Promise<{ project: Project | null; storedAt?: number; bytes?: number }> {
  const doc = await getDoc(storePath(r.uid, `project:${r.projectId}`));
  const raw = doc.data?.json;
  return {
    project: parseJsonDoc<Project>(doc),
    storedAt: typeof doc.data?.updatedAt === "number" ? doc.data.updatedAt : undefined,
    bytes: typeof raw === "string" ? raw.length : undefined,
  };
}

export async function loadChat(r: ProjectRef): Promise<GuideSession | null> {
  return parseJsonDoc<GuideSession>(await getDoc(storePath(r.uid, `guide:${r.projectId}`)));
}

export interface Capped<T> {
  rows: T[];
  /** True when the read hit its cap, i.e. there may be more. */
  capped: boolean;
}

async function byProject(collection: string, projectId: string, limit: number, timeField: string): Promise<Capped<Record<string, unknown>>> {
  const docs = await query({ collection, where: [{ field: "projectId", op: "==", value: projectId }], limit });
  const rows = docs
    .map((d) => ({ _id: d.id, ...(d.data ?? {}) }) as Record<string, unknown>)
    .sort((a, b) => Number(a[timeField] ?? 0) - Number(b[timeField] ?? 0));
  return { rows, capped: docs.length >= limit };
}

export const loadTurns = (r: ProjectRef, limit = 500) => byProject(`users/${r.uid}/guideTurns`, r.projectId, limit, "createdAt");
export const loadEvents = (r: ProjectRef, limit = 1000) => byProject(`users/${r.uid}/guideEvents`, r.projectId, limit, "createdAt");
export const loadRuns = (r: ProjectRef, limit = 1000) => byProject("actionRuns", r.projectId, limit, "at");
export const loadJobs = (r: ProjectRef, limit = 300) => byProject(`users/${r.uid}/jobs`, r.projectId, limit, "createdAt");

/** Logs for the book; filtered to the owner too, since another user's book can share an id. */
export async function loadLogs(r: ProjectRef, limit = 1000): Promise<Capped<Record<string, unknown>>> {
  const res = await byProject("systemLogs", r.projectId, limit, "at");
  return { ...res, rows: res.rows.filter((l) => !l.uid || l.uid === r.uid) };
}

export async function loadJobTasks(uid: string, jobId: string, limit = 200): Promise<Record<string, unknown>[]> {
  const docs = await query({ collection: `users/${uid}/jobs/${jobId}/tasks`, limit });
  return docs.map((d) => ({ _id: d.id, ...(d.data ?? {}) }));
}

export async function loadMirror(r: ProjectRef): Promise<Record<string, unknown> | null> {
  const doc = await getDoc(mirrorPath(r));
  return doc.data ?? null;
}

export async function loadUserDocs(uids: string[]) {
  return getDocs(uids.map((u) => `users/${u}`));
}

// ---------------------------------------------------------------------------
// Summaries

/** The parts of a Project worth reading first; the rest is available via project_document. */
export function summarizeProject(p: Project): Record<string, unknown> {
  const anyP = p as unknown as Record<string, unknown>;
  const illus = (anyP.illustrations ?? {}) as Record<string, unknown>;
  const screenplay = anyP.screenplay as { nodes?: Record<string, unknown> } | undefined;
  return {
    id: p.id,
    title: p.title,
    stage: anyP.stage,
    furthestStage: anyP.furthestStage,
    rev: anyP.rev,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    config: anyP.config,
    storyLanguages: anyP.storyLanguages ? Object.keys(anyP.storyLanguages as object) : undefined,
    illustrationSlots: Object.keys(illus).length,
    screenplayVersions: screenplay?.nodes ? Object.keys(screenplay.nodes).length : undefined,
    removedPages: Array.isArray(anyP.removedPages) ? anyP.removedPages.length : undefined,
    authoringState: anyP.authoringState,
    topLevelKeys: Object.keys(anyP),
  };
}

export function summarizeMessage(m: GuideMessage, maxText: number): Record<string, unknown> {
  return {
    at: iso(m.at) ?? m.at,
    role: m.role,
    text: m.text.length > maxText ? `${m.text.slice(0, maxText)}…` : m.text,
    ...(m.about ? { about: m.about } : {}),
    ...(m.applied?.length ? { applied: m.applied } : {}),
    ...(m.skipped?.length ? { skipped: m.skipped } : {}),
    ...(m.failed ? { failed: true } : {}),
    ...(m.pending ? { pending: true } : {}),
    ...(m.changeId ? { changeId: m.changeId } : {}),
    ...(m.receipt ? { receipt: m.receipt.parts.map((part) => `${part.label ? `${part.label}: ` : ""}${part.value}`) } : {}),
    ...(m.fit ? { storyFit: `${m.fit.verdict}: ${m.fit.headline}` } : {}),
    ...(m.quote ? { quote: m.quote } : {}),
  };
}

export function summarizeTurn(t: Record<string, unknown>): Record<string, unknown> {
  const claims = (t.claims as { slot: string; op?: string; confidence?: number; evidence?: string }[] | undefined) ?? [];
  const refused = (t.refused as { slot: string; reason?: string; refusal?: string }[] | undefined) ?? [];
  const commands = (t.commands as { id: string; args?: unknown; confidence?: number }[] | undefined) ?? [];
  const refusedCommands = (t.refusedCommands as { id: string; reason?: string }[] | undefined) ?? [];
  const outcome = t.outcome as { applied?: string[]; unchanged?: string[]; rejected?: { key: string; reason: string }[]; admittedFailure?: boolean } | undefined;
  const model = t.model as { provider?: string; id?: string } | undefined;
  return {
    turnId: t.turnId ?? t._id,
    at: iso(t.createdAt),
    component: t.componentId,
    message: t.message,
    intent: t.intent,
    route: t.route,
    confidence: t.confidence,
    reply: t.reply,
    claims: claims.map((c) => `${c.slot}${c.op ? ` (${c.op})` : ""} @${c.confidence ?? "?"}${c.evidence ? ` ← "${c.evidence}"` : ""}`),
    ...(refused.length ? { refused: refused.map((c) => `${c.slot}: ${c.refusal ?? ""} ${c.reason ?? ""}`.trim()) } : {}),
    ...(commands.length ? { commands: commands.map((c) => ({ id: c.id, args: c.args, confidence: c.confidence })) } : {}),
    ...(refusedCommands.length ? { refusedCommands: refusedCommands.map((c) => `${c.id}: ${c.reason ?? ""}`) } : {}),
    ...(t.repairs ? { repairs: t.repairs } : {}),
    ...(t.failure ? { failure: t.failure } : {}),
    ...(outcome ? { outcome } : { outcome: "not reported by the browser" }),
    model: model ? `${model.provider}:${model.id}` : undefined,
    latencyMs: t.latencyMs,
    language: t.language,
  };
}

export function summarizeRun(r: Record<string, unknown>): Record<string, unknown> {
  const cost = r.costUsd as { total?: number; billable?: number } | undefined;
  const sparks = r.sparks as { quoted?: number; charged?: number } | undefined;
  const calls = r.calls as { total?: number; failures?: number; failed?: unknown[] } | undefined;
  return {
    runId: r.runId ?? r._id,
    at: iso(r.at),
    action: r.action,
    kind: r.kind,
    tier: r.tier,
    targetId: r.targetId,
    jobId: r.jobId,
    outcome: r.outcome,
    errorCode: r.errorCode,
    durationMs: r.durationMs,
    calls: calls ? `${calls.total ?? 0} calls, ${calls.failures ?? 0} failed` : undefined,
    failedCalls: calls?.failed?.length ? calls.failed : undefined,
    costUsd: cost?.total,
    sparks: sparks ? `quoted ${sparks.quoted ?? 0}, charged ${sparks.charged ?? 0}` : undefined,
    models: r.models,
  };
}

export function summarizeJob(j: Record<string, unknown>): Record<string, unknown> {
  const tasks = j.tasks as unknown[] | undefined;
  return {
    jobId: j._id,
    at: iso(j.createdAt),
    updatedAt: iso(j.updatedAt),
    kind: j.kind,
    status: j.status,
    tier: j.tier,
    progress: j.progress,
    error: j.error,
    tasks: Array.isArray(tasks) ? tasks.length : undefined,
  };
}

export function summarizeLog(l: Record<string, unknown>): Record<string, unknown> {
  return {
    at: iso(l.at),
    severity: l.severity,
    source: l.source,
    event: l.event,
    message: l.message,
    ...(l.error ? { error: l.error } : {}),
    ...(l.requestId ? { requestId: l.requestId } : {}),
    ...(l.jobId ? { jobId: l.jobId } : {}),
    ...(l.context ? { context: l.context } : {}),
  };
}
