import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  loadChat,
  loadEvents,
  loadJobTasks,
  loadJobs,
  loadLogs,
  loadMirror,
  loadProject,
  loadRuns,
  loadTurns,
  loadUserDocs,
  mirrorPath,
  resolveOne,
  resolveOwners,
  storePath,
  summarizeJob,
  summarizeLog,
  summarizeMessage,
  summarizeProject,
  summarizeRun,
  summarizeTurn,
} from "../project";
import { iso, outline, pick, result } from "../serialize";
import { READ_ONLY, safe } from "./shared";

const projectArgs = {
  projectId: z.string().min(1).describe("The project (book) id, or the dashboard's compound key `uid__projectId`."),
  uid: z.string().optional().describe("Owner uid. Optional: resolved from the project id when omitted."),
};

export function registerProjectTools(server: McpServer) {
  server.registerTool(
    "project_find",
    {
      title: "Find a project's owner",
      description:
        "Resolve a project id to its owner(s) and the paths of every document that belongs to it. Start here when all you have is a project id.",
      inputSchema: { projectId: projectArgs.projectId },
      annotations: READ_ONLY,
    },
    safe(async ({ projectId }) => {
      const owners = await resolveOwners(projectId);
      const users = await loadUserDocs(owners.map((o) => o.uid));
      const pid = projectId.includes("__") ? projectId.slice(projectId.indexOf("__") + 2) : projectId;
      return result({
        projectId: pid,
        owners: owners.map((o, i) => ({
          uid: o.uid,
          resolvedVia: o.via,
          email: users[i]?.data?.email,
          displayName: users[i]?.data?.displayName,
          paths: {
            mirror: mirrorPath({ uid: o.uid, projectId: pid }),
            project: storePath(o.uid, `project:${pid}`),
            chat: storePath(o.uid, `guide:${pid}`),
            guideTurns: `users/${o.uid}/guideTurns (where projectId == "${pid}")`,
            guideEvents: `users/${o.uid}/guideEvents (where projectId == "${pid}")`,
            jobs: `users/${o.uid}/jobs (where projectId == "${pid}")`,
            actionRuns: `actionRuns (where projectId == "${pid}")`,
            logs: `systemLogs (where projectId == "${pid}")`,
          },
        })),
        ...(owners.length === 0 ? { note: "Nothing references this id. Check for typos, or that the book was ever synced." } : {}),
      });
    }),
  );

  server.registerTool(
    "project_overview",
    {
      title: "Project overview",
      description:
        "One-call health picture of a book: owner, mirror (milestones, counters, cost), book summary (stage, config), and counts + last entries of chat, interpreter turns, studio events, action runs, jobs and error logs. Use before drilling in.",
      inputSchema: projectArgs,
      annotations: READ_ONLY,
    },
    safe(async ({ projectId, uid }) => {
      const ref = await resolveOne(projectId, uid);
      const [user, mirror, stored, chat, turns, events, runs, jobs, logs] = await Promise.all([
        loadUserDocs([ref.uid]),
        loadMirror(ref),
        loadProject(ref),
        loadChat(ref),
        loadTurns(ref),
        loadEvents(ref),
        loadRuns(ref),
        loadJobs(ref),
        loadLogs(ref),
      ]);
      const u = user[0]?.data ?? {};
      const failedRuns = runs.rows.filter((r) => r.outcome && r.outcome !== "ok");
      const failedJobs = jobs.rows.filter((j) => j.status === "error" || j.error);
      const errorLogs = logs.rows.filter((l) => l.severity === "error" || l.severity === "fatal");
      const lowConfidence = turns.rows.filter((t) => typeof t.confidence === "number" && t.confidence < 0.6);
      const failedTurns = turns.rows.filter((t) => t.failure || (t.outcome as { admittedFailure?: boolean } | undefined)?.admittedFailure);
      const messages = chat?.messages ?? [];
      return result({
        ref,
        owner: { email: u.email, displayName: u.displayName, locale: u.locale, sparkBalance: u.sparkBalance, projectCount: u.projectCount },
        mirror,
        book: stored.project
          ? { ...summarizeProject(stored.project), storedJsonChars: stored.bytes, storedAt: iso(stored.storedAt) }
          : "No stored project document (deleted, never synced, or unparseable).",
        chat: {
          messages: messages.length,
          readerMessages: messages.filter((m) => m.role === "reader").length,
          failedMessages: messages.filter((m) => m.failed).length,
          first: iso(messages[0]?.at),
          last: iso(messages[messages.length - 1]?.at),
          lastFive: messages.slice(-5).map((m) => summarizeMessage(m, 300)),
        },
        interpreterTurns: {
          count: turns.rows.length,
          capped: turns.capped,
          lowConfidence: lowConfidence.length,
          failedOrAdmittedFailure: failedTurns.length,
          note: "guideTurns are kept 90 days (TTL).",
        },
        studioEvents: {
          count: events.rows.length,
          byKind: countBy(events.rows, "kind"),
          errors: events.rows.filter((e) => e.kind === "error").map((e) => ({ at: iso(e.createdAt), detail: e.detail })),
        },
        actionRuns: {
          count: runs.rows.length,
          byOutcome: countBy(runs.rows, "outcome"),
          totalCostUsd: round(runs.rows.reduce((s, r) => s + Number((r.costUsd as { total?: number } | undefined)?.total ?? 0), 0)),
          failed: failedRuns.slice(-10).map(summarizeRun),
        },
        jobs: { count: jobs.rows.length, byStatus: countBy(jobs.rows, "status"), failed: failedJobs.slice(-10).map(summarizeJob) },
        logs: {
          count: logs.rows.length,
          capped: logs.capped,
          bySeverity: countBy(logs.rows, "severity"),
          lastErrors: errorLogs.slice(-10).map(summarizeLog),
        },
      });
    }),
  );

  server.registerTool(
    "project_chat",
    {
      title: "Project chat transcript",
      description:
        "The guide chat exactly as the user saw it (users/{uid}/store/guide:{projectId}): reader and guide messages in order, with which book slots each message changed, failures and receipts. Set withInterpreter=true to attach, to each reader message, the interpreter's reading of it (intent, claims, commands, refusals, outcome) matched by text and time.",
      inputSchema: {
        ...projectArgs,
        withInterpreter: z.boolean().default(false),
        last: z.number().int().min(1).max(2000).optional().describe("Only the last N messages."),
        maxText: z.number().int().min(50).max(20000).default(4000).describe("Cut each message's text at this length."),
      },
      annotations: READ_ONLY,
    },
    safe(async ({ projectId, uid, withInterpreter, last, maxText }) => {
      const ref = await resolveOne(projectId, uid);
      const [chat, turns] = await Promise.all([loadChat(ref), withInterpreter ? loadTurns(ref) : Promise.resolve(null)]);
      if (!chat) return result({ ref, note: "No chat transcript stored for this project." });
      let messages = chat.messages ?? [];
      const total = messages.length;
      if (last) messages = messages.slice(-last);
      const unmatched = turns ? [...turns.rows] : [];
      const out = messages.map((m) => {
        const row = summarizeMessage(m, maxText);
        if (turns && m.role === "reader") {
          const idx = unmatched.findIndex(
            (t) => t.message === m.text.slice(0, 4000) && Math.abs(Number(t.createdAt) - m.at) < 10 * 60_000,
          );
          if (idx >= 0) row.interpreter = summarizeTurn(unmatched.splice(idx, 1)[0]);
        }
        return row;
      });
      return result({
        ref,
        totalMessages: total,
        shown: out.length,
        skippedComponents: chat.skipped,
        messages: out,
        ...(turns && unmatched.length > 0
          ? { interpreterTurnsWithoutVisibleMessage: unmatched.map(summarizeTurn) }
          : {}),
      });
    }),
  );

  server.registerTool(
    "project_decisions",
    {
      title: "Interpreter decisions (guide turns)",
      description:
        "Every reader message the AI interpreter read for this book, with what it decided: intent, route, confidence, claims (slot changes + the quoted evidence), commands (agent tool calls), refusals, repair passes, failures, the model used, latency, and the browser-reported outcome (applied / unchanged / rejected). This is the audit trail for 'the guide misunderstood me'. 90-day retention.",
      inputSchema: {
        ...projectArgs,
        onlyProblems: z.boolean().default(false).describe("Only turns with low confidence, refusals, repairs, failures or rejected outcomes."),
        raw: z.boolean().default(false).describe("Return full stored documents instead of the summaries."),
        limit: z.number().int().min(1).max(1000).default(500),
      },
      annotations: READ_ONLY,
    },
    safe(async ({ projectId, uid, onlyProblems, raw, limit }) => {
      const ref = await resolveOne(projectId, uid);
      const turns = await loadTurns(ref, limit);
      let rows = turns.rows;
      if (onlyProblems) {
        rows = rows.filter((t) => {
          const o = t.outcome as { rejected?: unknown[]; admittedFailure?: boolean } | undefined;
          return (
            (typeof t.confidence === "number" && t.confidence < 0.6) ||
            (Array.isArray(t.refused) && t.refused.length > 0) ||
            (Array.isArray(t.refusedCommands) && t.refusedCommands.length > 0) ||
            Number(t.repairs ?? 0) > 0 ||
            t.failure ||
            o?.admittedFailure ||
            (o?.rejected?.length ?? 0) > 0
          );
        });
      }
      return result({ ref, count: rows.length, capped: turns.capped, turns: raw ? rows : rows.map(summarizeTurn) });
    }),
  );

  server.registerTool(
    "project_document",
    {
      title: "Project document (the book)",
      description:
        "The stored book JSON (users/{uid}/store/project:{id}). Without `path` returns a summary plus a key outline; with `path` (dotted, e.g. `config`, `screenplay.nodes`, `illustrations.page-3`, `authoringState`) returns just that part. Use full=true for the entire document (can be large).",
      inputSchema: {
        ...projectArgs,
        path: z.string().optional(),
        full: z.boolean().default(false),
      },
      annotations: READ_ONLY,
    },
    safe(async ({ projectId, uid, path, full }) => {
      const ref = await resolveOne(projectId, uid);
      const { project, storedAt, bytes } = await loadProject(ref);
      if (!project) return result({ ref, note: "No stored project document." });
      if (full) return result({ ref, storedAt: iso(storedAt), project });
      if (path) {
        const part = pick(project, path);
        return result({ ref, path, value: part === undefined ? "[no such path]" : part, outline: outline(part) });
      }
      return result({ ref, storedAt: iso(storedAt), storedJsonChars: bytes, summary: summarizeProject(project), outline: outline(project) });
    }),
  );

  server.registerTool(
    "project_runs",
    {
      title: "Action runs (AI calls, cost, outcome)",
      description:
        "One row per user action on this book (draw a page, write the story, guide reply…): models, call counts and failures by step, cost, sparks charged, duration, outcome and error code. raw=true for the full documents.",
      inputSchema: { ...projectArgs, onlyFailed: z.boolean().default(false), raw: z.boolean().default(false), limit: z.number().int().min(1).max(2000).default(1000) },
      annotations: READ_ONLY,
    },
    safe(async ({ projectId, uid, onlyFailed, raw, limit }) => {
      const ref = await resolveOne(projectId, uid);
      const runs = await loadRuns(ref, limit);
      let rows = runs.rows;
      if (onlyFailed) rows = rows.filter((r) => r.errorCode || (r.outcome && r.outcome !== "ok"));
      return result({ ref, count: rows.length, capped: runs.capped, runs: raw ? rows : rows.map(summarizeRun) });
    }),
  );

  server.registerTool(
    "project_jobs",
    {
      title: "Generation jobs",
      description: "Image generation jobs for this book (users/{uid}/jobs). Pass jobId to get one job in full with its tasks (request, result, stats).",
      inputSchema: { ...projectArgs, jobId: z.string().optional(), raw: z.boolean().default(false) },
      annotations: READ_ONLY,
    },
    safe(async ({ projectId, uid, jobId, raw }) => {
      const ref = await resolveOne(projectId, uid);
      if (jobId) {
        const [jobs, tasks] = await Promise.all([loadJobs(ref), loadJobTasks(ref.uid, jobId)]);
        return result({ ref, job: jobs.rows.find((j) => j._id === jobId) ?? "[not in this project]", tasks });
      }
      const jobs = await loadJobs(ref);
      return result({ ref, count: jobs.rows.length, capped: jobs.capped, jobs: raw ? jobs.rows : jobs.rows.map(summarizeJob) });
    }),
  );

  server.registerTool(
    "project_logs",
    {
      title: "System logs for a project",
      description: "systemLogs entries tagged with this project (backend and browser), oldest first. Filter by minimum severity or event prefix. 30d retention for info/warn, 90d for errors.",
      inputSchema: {
        ...projectArgs,
        minSeverity: z.enum(["debug", "info", "warn", "error", "fatal"]).default("info"),
        eventPrefix: z.string().optional().describe("e.g. `guide.` or `ai.illustration`"),
      },
      annotations: READ_ONLY,
    },
    safe(async ({ projectId, uid, minSeverity, eventPrefix }) => {
      const ref = await resolveOne(projectId, uid);
      const logs = await loadLogs(ref);
      const order = ["debug", "info", "warn", "error", "fatal"];
      const rows = logs.rows.filter(
        (l) => order.indexOf(String(l.severity)) >= order.indexOf(minSeverity) && (!eventPrefix || String(l.event ?? "").startsWith(eventPrefix)),
      );
      return result({ ref, count: rows.length, capped: logs.capped, logs: rows.map(summarizeLog) });
    }),
  );

  server.registerTool(
    "project_timeline",
    {
      title: "Project timeline (everything, in order)",
      description:
        "The whole story of a book on one clock: milestones, chat messages, interpreter decisions, studio events (taps, undos, errors, prices shown), action runs, jobs and logs, merged and sorted by time. The best single call for 'what happened in this project'. Narrow with since/until (ISO or epoch ms) and include.",
      inputSchema: {
        ...projectArgs,
        since: z.string().optional(),
        until: z.string().optional(),
        include: z
          .array(z.enum(["milestone", "chat", "turn", "event", "run", "job", "log"]))
          .optional()
          .describe("Sources to include. Default: all."),
        minLogSeverity: z.enum(["debug", "info", "warn", "error", "fatal"]).default("warn"),
        maxText: z.number().int().min(50).max(5000).default(500),
      },
      annotations: READ_ONLY,
    },
    safe(async ({ projectId, uid, since, until, include, minLogSeverity, maxText }) => {
      const ref = await resolveOne(projectId, uid);
      const want = new Set(include ?? ["milestone", "chat", "turn", "event", "run", "job", "log"]);
      const [mirror, chat, turns, events, runs, jobs, logs] = await Promise.all([
        want.has("milestone") ? loadMirror(ref) : null,
        want.has("chat") ? loadChat(ref) : null,
        want.has("turn") ? loadTurns(ref) : null,
        want.has("event") ? loadEvents(ref) : null,
        want.has("run") ? loadRuns(ref) : null,
        want.has("job") ? loadJobs(ref) : null,
        want.has("log") ? loadLogs(ref) : null,
      ]);
      const cut = (s: unknown) => (typeof s === "string" && s.length > maxText ? `${s.slice(0, maxText)}…` : s);
      const entries: { t: number; src: string; what: unknown }[] = [];
      for (const [name, at] of Object.entries((mirror?.milestones as Record<string, number> | undefined) ?? {})) {
        entries.push({ t: at, src: "milestone", what: name });
      }
      for (const m of chat?.messages ?? []) {
        entries.push({ t: m.at, src: `chat:${m.role}`, what: summarizeMessage(m, maxText) });
      }
      for (const t of turns?.rows ?? []) {
        const s = summarizeTurn(t);
        entries.push({ t: Number(t.createdAt), src: "turn", what: { ...s, message: cut(s.message), reply: cut(s.reply) } });
      }
      for (const e of events?.rows ?? []) entries.push({ t: Number(e.createdAt), src: `event:${e.kind}`, what: e.detail ?? null });
      for (const r of runs?.rows ?? []) entries.push({ t: Number(r.at), src: "run", what: summarizeRun(r) });
      for (const j of jobs?.rows ?? []) entries.push({ t: Number(j.createdAt), src: "job", what: summarizeJob(j) });
      const order = ["debug", "info", "warn", "error", "fatal"];
      for (const l of logs?.rows ?? []) {
        if (order.indexOf(String(l.severity)) < order.indexOf(minLogSeverity)) continue;
        entries.push({ t: Number(l.at), src: `log:${l.severity}`, what: { event: l.event, message: cut(l.message), ...(l.error ? { error: l.error } : {}) } });
      }
      const from = parseTime(since) ?? -Infinity;
      const to = parseTime(until) ?? Infinity;
      const rows = entries
        .filter((e) => Number.isFinite(e.t) && e.t >= from && e.t <= to)
        .sort((a, b) => a.t - b.t)
        .map((e) => ({ at: iso(e.t) ?? e.t, src: e.src, what: e.what }));
      return result({
        ref,
        entries: rows.length,
        capped: {
          turns: turns?.capped ?? false,
          events: events?.capped ?? false,
          runs: runs?.capped ?? false,
          jobs: jobs?.capped ?? false,
          logs: logs?.capped ?? false,
        },
        note: "chat = what the user saw; turn = how the AI read a reader message; event = UI action; run = metered AI action; log = system log.",
        timeline: rows,
      });
    }),
  );
}

function countBy(rows: Record<string, unknown>[], key: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const k = String(r[key] ?? "(none)");
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

function round(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function parseTime(s: string | undefined): number | undefined {
  if (!s) return undefined;
  if (/^\d+$/.test(s)) return Number(s);
  const t = Date.parse(s);
  if (Number.isNaN(t)) throw new Error(`Cannot parse time "${s}" — use ISO 8601 or epoch ms.`);
  return t;
}
