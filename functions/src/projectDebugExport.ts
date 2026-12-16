/**
 * Admin debug export for one book: gathers everything the app stores about it
 * (the book, the chat, logs, actions, jobs, assets, orders, money) into one
 * JSON bundle the admin UI turns into a paste-ready Markdown file for an AI.
 *
 *   GET /admin/projects/:key/debug-export?sections=book,logs,…&full=true&…
 *
 * The section list, field coverage and Markdown live in the shared, pure module
 * `books-frontend/src/core/analytics/projectDebugExport.ts`; read its header for
 * how the export is kept complete as the app grows. This file only collects.
 *
 * Rules every collector follows:
 *   - Single-field equality queries, filtered in memory, so no composite index is
 *     needed and a quiet user's data is never pushed out by a busy day.
 *   - Documents pass through `sanitizeForExport` WHOLE: a field added to any of
 *     these documents later appears in the export without a change here.
 *   - Caps are stated in `notes` — never a silent cut.
 *   - A collector that throws marks only its own section as `error`.
 *
 * Access: the route needs `analysis.users.pii` (it carries a child's story, names
 * and the parent's own words) and every export is written to the admin audit log.
 * Sections also need their tab's grant (`DEBUG_SECTIONS[].needs`).
 */
import type { Express, Request, Response } from "express";
import { logger } from "firebase-functions/v2";
import { getFirestore, FieldPath } from "firebase-admin/firestore";
import { hasPermission } from "../../books-frontend/src/core/config/permissions";
import { blobObjectName, BLOB_VARIANTS } from "../../books-frontend/src/core/storage/blobVariants";
import { normalizeGuideSession } from "../../books-frontend/src/core/guide/session";
import { ledgerBalanceGap } from "../../books-frontend/src/core/config/sparks";
import {
  applyFieldTreatment,
  compactVersionTrees,
  DEBUG_EXPORT_FORMAT_VERSION,
  debugSection,
  findBlobReferences,
  GUIDE_MESSAGE_FIELDS,
  parseDebugOptions,
  parseSectionList,
  PROJECT_FIELDS,
  sanitizeForExport,
  summarizeBook,
  summarizeTranscript,
  type DebugExportBundle,
  type DebugExportOptions,
  type DebugSectionId,
  type DebugSectionResult,
} from "../../books-frontend/src/core/analytics/projectDebugExport";
import type { Project } from "../../books-frontend/src/core/types";
import { blobBucket, ensureAdmin } from "./storage";
import { logAudit, type PermissionedRequest } from "./permissions";
import { blankPnl, getProjectMirror, projectDocKey, projectFinanceIndex, type ProjectMirror } from "./projects";
import { storedProjectRef } from "./projectStore";
import { currentLogEnv, formatEntryForAiPrompt, queryLogs } from "./logs";
import { getRunCalls, listUserActionRuns } from "./actionRun";
import { listAlerts } from "./alerts";

/** Same rule as the Library: a mirror key may not address a deeper path. */
const KEY_PATTERN = /^[A-Za-z0-9_.:-]{1,400}$/;

/** Per-query cap for the per-user scans. Generous: one export is a deliberate, rare act. */
const SCAN = 1000;
/** Most Storage existence checks per export. */
const MAX_FILE_CHECKS = 400;
/** Most action runs whose provider calls are fetched when `runCalls` is on. */
const MAX_RUN_CALL_FETCHES = 150;

interface Ctx {
  mirror: ProjectMirror;
  key: string;
  uid: string;
  projectId: string;
  options: DebugExportOptions;
  /** Book lifetime window, for queries that need one. */
  fromMs: number;
  toMs: number;
  /** The stored book, read once and shared (book, assets and raw all need it). */
  storedBook: () => Promise<{ project: Record<string, unknown> | null; savedAt: number | null; bytes: number }>;
  storedTranscript: () => Promise<{ raw: unknown; bytes: number }>;
}

type Collector = (ctx: Ctx) => Promise<DebugSectionResult>;

const db = () => {
  ensureAdmin();
  return getFirestore();
};

const clean = (v: unknown) => sanitizeForExport(v);
/** A stored document with its path, so the AI can name exactly which one it means. */
type Row = Record<string, unknown> & { _path: string };
const docs = (snap: FirebaseFirestore.QuerySnapshot): Row[] =>
  snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), _path: d.ref.path }));
const byAt = (a: Record<string, unknown>, b: Record<string, unknown>) =>
  Number(a.createdAt ?? a.at ?? 0) - Number(b.createdAt ?? b.at ?? 0);
const capNote = (n: number, cap: number, what: string) =>
  n >= cap ? [`Reached the scan cap of ${cap} ${what}; older entries may be missing.`] : [];

/** Docs in `path` whose `field == value`, oldest first. */
async function where(path: string, field: string, value: string, cap = SCAN) {
  const snap = await db().collection(path).where(field, "==", value).limit(cap).get();
  return { rows: docs(snap).sort(byAt), capped: snap.size >= cap };
}

/** Does this payment belong to the book? Print orders name it in the plan, ebooks in `ebook`. */
function paymentIsForBook(d: Record<string, unknown>, projectId: string): boolean {
  const plan = d.fulfillment as { merchantReference?: unknown } | null | undefined;
  const ebook = d.ebook as { projectId?: unknown } | null | undefined;
  return plan?.merchantReference === projectId || ebook?.projectId === projectId || d.projectId === projectId;
}

// ---------------------------------------------------------------------------
// Collectors — one per section. `Record<DebugSectionId, …>` makes a section
// without a collector (or a collector without a section) a type error.
// ---------------------------------------------------------------------------

const COLLECTORS: Record<DebugSectionId, Collector> = {
  async overview(ctx) {
    const finance = await projectFinanceIndex({ fromMs: ctx.fromMs, toMs: ctx.toMs, uid: ctx.uid, allocateSubscriptions: false });
    const m = ctx.mirror;
    const summary = [
      `- Book #${m.seq}, created ${new Date(m.createdAt).toISOString()}, last action ${m.lastActionAt ? new Date(m.lastActionAt).toISOString() : "never"}`,
      m.deletedAt ? `- **Deleted by its owner** at ${new Date(m.deletedAt).toISOString()}` : "- Not deleted",
      `- Milestones reached: ${Object.keys(m.milestones ?? {}).join(", ") || "none"}`,
    ];
    return { status: "ok", summary, data: clean({ mirror: m, lifetimePnl: finance.byProject.get(ctx.key) ?? blankPnl() }) };
  },

  async book(ctx) {
    const { project, savedAt, bytes } = await ctx.storedBook();
    if (!project) return { status: "empty", notes: ["No book document is stored (deleted, or never synced)."] };
    const { value, unknownFields } = applyFieldTreatment(project, PROJECT_FIELDS, ctx.options.full);
    const notes = [
      `Stored document is ${(bytes / 1024).toFixed(0)} KB; last saved ${savedAt ? new Date(savedAt).toISOString() : "unknown"}.`,
    ];
    if (unknownFields.length) notes.push(`Fields not in the current Project type (older or newer data): ${unknownFields.join(", ")}.`);
    if (!ctx.options.full) notes.push("Version trees are collapsed to the selected version (export in full mode for every version).");
    return {
      status: "ok",
      notes,
      summary: summarizeBook(project as Partial<Project>),
      data: clean(ctx.options.full ? value : compactVersionTrees(value)),
    };
  },

  async assets(ctx) {
    const { project } = await ctx.storedBook();
    const refs = project ? findBlobReferences(project) : [];
    const notes: string[] = [];
    const bucket = blobBucket();
    const checkable = ctx.options.checkFiles ? refs.slice(0, MAX_FILE_CHECKS) : [];
    if (ctx.options.checkFiles && refs.length > MAX_FILE_CHECKS) {
      notes.push(`Checked the first ${MAX_FILE_CHECKS} of ${refs.length} files for existence.`);
    }
    const exists = new Map<string, boolean>();
    // Ten at a time: one export must not hammer the bucket.
    for (let i = 0; i < checkable.length; i += 10) {
      await Promise.all(
        checkable.slice(i, i + 10).map(async (r) => {
          try {
            const [ok] = await bucket.file(`users/${ctx.uid}/blobs/${r.blobId}`).exists();
            exists.set(r.blobId, ok);
          } catch {
            /* unknown stays unknown */
          }
        }),
      );
    }
    const blobs = refs.map((r) => ({
      blobId: r.blobId,
      path: `users/${ctx.uid}/blobs/${r.blobId}`,
      variants: BLOB_VARIANTS.map((v) => `users/${ctx.uid}/blobs/${blobObjectName(r.blobId, v)}`),
      exists: exists.has(r.blobId) ? exists.get(r.blobId) : "not checked",
      refs: r.refs,
    }));
    const missing = blobs.filter((b) => b.exists === false);

    const [likeness, renders] = await Promise.all([
      where(`users/${ctx.uid}/likenessPhotos`, "projectId", ctx.projectId),
      where(`users/${ctx.uid}/renders`, "projectId", ctx.projectId),
    ]);
    const summary = [
      `- Bucket: \`${bucket.name}\``,
      `- Pictures referenced by the book: ${blobs.length}${ctx.options.checkFiles ? `, missing from Storage: **${missing.length}**` : ""}`,
      ...missing.slice(0, 30).map((b) => `  - missing \`${b.path}\` ← ${b.refs.join(", ")}`),
      `- Likeness photos (stored at \`users/${ctx.uid}/likeness/{photoId}.jpg\`): ${likeness.rows.length}`,
      `- Print/ebook renders (\`users/${ctx.uid}/renders/{fingerprint}/…\`): ${renders.rows.length}`,
      `- Print-ready upscales live at \`users/${ctx.uid}/upscaled/{cacheKey}\`; their keys are in the print-prep records under Orders.`,
    ];
    return {
      status: blobs.length || likeness.rows.length || renders.rows.length ? "ok" : "empty",
      summary,
      notes,
      data: clean({ blobs, likenessPhotos: likeness.rows, renders: renders.rows }),
    };
  },

  async transcript(ctx) {
    const { raw, bytes } = await ctx.storedTranscript();
    const rawMessages = (raw as { messages?: unknown })?.messages;
    if (!Array.isArray(rawMessages) || rawMessages.length === 0) {
      return { status: "empty", notes: ["No chat stored for this book (made in Steps, never chatted, or cleared)."] };
    }
    // The app's own reader decides what a message is; show what the user's app would load.
    const session = normalizeGuideSession(raw);
    const notes = [`Stored transcript is ${(bytes / 1024).toFixed(0)} KB, ${rawMessages.length} messages.`];
    if (session.messages.length !== rawMessages.length) {
      notes.push(
        `${rawMessages.length - session.messages.length} stored message(s) were dropped by the app's own normalizer — the user would not see them. Compare with the Raw section.`,
      );
    }
    const unknown = new Set<string>();
    const messages = (rawMessages as Record<string, unknown>[]).map((m) => {
      const { value, unknownFields } = applyFieldTreatment(m, GUIDE_MESSAGE_FIELDS, ctx.options.full);
      unknownFields.forEach((f) => unknown.add(f));
      return value;
    });
    if (unknown.size) notes.push(`Message fields not in the current type: ${[...unknown].join(", ")}.`);
    return {
      status: "ok",
      notes,
      summary: summarizeTranscript(session.messages),
      data: clean({ skipped: session.skipped, messages }),
    };
  },

  async guideTurns(ctx) {
    const [turns, events] = await Promise.all([
      where(`users/${ctx.uid}/guideTurns`, "projectId", ctx.projectId),
      where(`users/${ctx.uid}/guideEvents`, "projectId", ctx.projectId),
    ]);
    if (!turns.rows.length && !events.rows.length) {
      return { status: "empty", notes: ["Turns are kept 90 days; an older book has none."] };
    }
    const summary = turns.rows.length
      ? [
          "| when | intent | route | confidence | outcome | latency | message → reply |",
          "|---|---|---|---|---|---|---|",
          ...turns.rows.map((t) => {
            const msg = String(t.message ?? "").replace(/\s+/g, " ").slice(0, 60);
            const rep = String(t.reply ?? "").replace(/\s+/g, " ").slice(0, 60);
            const outcome = t.outcome && typeof t.outcome === "object" ? JSON.stringify(t.outcome).slice(0, 60) : "—";
            return `| ${new Date(Number(t.createdAt)).toISOString()} | ${t.intent ?? "—"} | ${t.route ?? "—"} | ${t.confidence ?? "—"} | ${outcome.replace(/\|/g, "\\|")} | ${t.latencyMs ?? "—"}ms | ${msg.replace(/\|/g, "\\|")} → ${rep.replace(/\|/g, "\\|")} |`;
          }),
        ]
      : [];
    return {
      status: "ok",
      summary,
      notes: [...capNote(turns.rows.length, SCAN, "turns"), ...capNote(events.rows.length, SCAN, "events")],
      data: clean({ turns: turns.rows, events: events.rows }),
    };
  },

  async logs(ctx) {
    const result = await queryLogs({
      fromMs: ctx.fromMs - 60 * 60 * 1000,
      toMs: ctx.toMs,
      uid: ctx.uid,
      limit: MAX_LOG_LIMIT_SCAN,
    });
    // The uid query covers both this book's entries and the user's untagged ones.
    const kept = result.entries
      .filter((e) => e.projectId === ctx.projectId || (ctx.options.userLogs && !e.projectId))
      .sort((a, b) => a.at - b.at);
    const limited = kept.slice(-ctx.options.logLimit);
    const notes: string[] = [];
    if (kept.length > limited.length) notes.push(`Showing the newest ${limited.length} of ${kept.length} matching entries.`);
    if (result.capped) notes.push("The log scan hit its cap; the oldest entries for this user may be missing.");
    if (!limited.length) return { status: "empty", notes: [...notes, "Info/warn logs are kept 30 days, error/fatal 90."] };
    const bySeverity = limited.reduce<Record<string, number>>((acc, e) => ((acc[e.severity] = (acc[e.severity] ?? 0) + 1), acc), {});
    return {
      status: "ok",
      notes,
      summary: [
        `Counts: ${Object.entries(bySeverity).map(([k, v]) => `${k} ${v}`).join(", ")}. Entries without a book id are the user's, not necessarily this book's.`,
        "",
        "```text",
        ...limited.map((e) => formatEntryForAiPrompt(e)),
        "```",
      ],
      // The text block above IS the readable form; JSON keeps the full entries for tooling.
      data: clean(limited),
    };
  },

  async runs(ctx) {
    const all = await listUserActionRuns(ctx.uid, SCAN);
    const runs = all.filter((r) => r.projectId === ctx.projectId).sort((a, b) => a.at - b.at);
    if (!runs.length) return { status: "empty", notes: capNote(all.length, SCAN, "runs for this user") };
    const notes = capNote(all.length, SCAN, "runs for this user");
    let calls: Record<string, Record<string, unknown>[]> | undefined;
    if (ctx.options.runCalls) {
      calls = {};
      const targets = runs.slice(-MAX_RUN_CALL_FETCHES);
      if (runs.length > targets.length) notes.push(`Provider calls fetched for the newest ${targets.length} of ${runs.length} runs.`);
      for (let i = 0; i < targets.length; i += 10) {
        await Promise.all(
          targets.slice(i, i + 10).map(async (r) => {
            calls![r.runId] = await getRunCalls(ctx.uid, r.runId);
          }),
        );
      }
    }
    const summary = [
      "| when | action | kind | outcome | duration | cost (USD) | sparks charged | calls (failed) | error |",
      "|---|---|---|---|---|---|---|---|---|",
      ...runs.map((r) => {
        const err = [r.errorCode, r.errorMessage].filter(Boolean).join(": ").replace(/\s+/g, " ").slice(0, 100);
        return `| ${new Date(r.at).toISOString()} | ${r.action} | ${r.kind} | ${r.outcome} | ${r.durationMs}ms | ${r.costUsd?.total?.toFixed(4) ?? "—"} | ${r.sparks?.charged ?? "—"} | ${r.calls?.total ?? 0} (${r.calls?.failures ?? 0}) | ${err.replace(/\|/g, "\\|")} |`;
      }),
    ];
    return { status: "ok", notes, summary, data: clean({ runs, ...(calls ? { providerCalls: calls } : {}) }) };
  },

  async jobs(ctx) {
    const base = `users/${ctx.uid}`;
    const [jobs, renderJobs, storyRevisions, quotes, waste, priceChecks] = await Promise.all([
      where(`${base}/jobs`, "projectId", ctx.projectId),
      where(`${base}/renderJobs`, "projectId", ctx.projectId),
      where(`${base}/storyRevisions`, "projectId", ctx.projectId),
      where(`${base}/generationQuotes`, "projectId", ctx.projectId),
      // Keyed `{projectId}__{taskId}`: a document-id prefix range.
      db()
        .collection(`${base}/wasteCarry`)
        .where(FieldPath.documentId(), ">=", `${ctx.projectId}__`)
        .where(FieldPath.documentId(), "<", `${ctx.projectId}__`)
        .limit(SCAN)
        .get()
        .then(docs),
      // The fair-price check of each finished job: charged vs. real cost, and any refund.
      where("priceChecks", "projectId", ctx.projectId).then((r) => r.rows.filter((c) => c.uid === ctx.uid)),
    ]);
    // Tasks are where the errors are; fetch them for the newest 60 jobs.
    const recent = jobs.rows.slice(-60);
    const tasks: Record<string, Row[]> = {};
    for (let i = 0; i < recent.length; i += 10) {
      await Promise.all(
        recent.slice(i, i + 10).map(async (j) => {
          const snap = await db().collection(`${j._path}/tasks`).limit(300).get();
          tasks[j._path.split("/").pop()!] = docs(snap);
        }),
      );
    }
    const notes = [...capNote(jobs.rows.length, SCAN, "jobs")];
    if (jobs.rows.length > recent.length) notes.push(`Tasks fetched for the newest ${recent.length} of ${jobs.rows.length} jobs.`);
    const total =
      jobs.rows.length + renderJobs.rows.length + storyRevisions.rows.length + quotes.rows.length + waste.length + priceChecks.length;
    if (!total) return { status: "empty" };
    const failedTasks = Object.entries(tasks).flatMap(([jobId, ts]) =>
      ts.filter((t) => Boolean(t.error) || t.status === "failed").map((t) => ({ jobId, t })),
    );
    const summary = [
      "| when | job | kind | status | tasks | error |",
      "|---|---|---|---|---|---|",
      ...jobs.rows.map((j) => {
        const id = j._path.split("/").pop()!;
        const ts = tasks[id];
        const err = j.error ? String(j.error).replace(/\s+/g, " ").slice(0, 80).replace(/\|/g, "\\|") : "";
        return `| ${new Date(Number(j.createdAt ?? 0)).toISOString()} | ${id} | ${j.kind ?? "—"} | ${j.status ?? "—"} | ${ts ? ts.length : "not fetched"} | ${err} |`;
      }),
      "",
      `Render jobs: ${renderJobs.rows.length} · story revisions: ${storyRevisions.rows.length} · generation quotes: ${quotes.rows.length} · waste carries: ${waste.length}`,
      ...(priceChecks.length
        ? [
            "",
            "**Fair-price checks** (charged vs. real cost at list price; refund = excess above the tolerance):",
            "",
            "| when | job/run | units | charged ✦ | fair ✦ | over | refund ✦ | note |",
            "|---|---|---|---|---|---|---|---|",
            ...priceChecks.map((c) => {
              const over = typeof c.overchargePct === "number" ? `${c.overchargePct > 0 ? "+" : ""}${c.overchargePct}%` : "—";
              const note = [c.skipped, Number(c.excluded) > 0 ? `${c.excluded} unit(s) without a known cost` : ""].filter(Boolean).join("; ");
              return `| ${new Date(Number(c.at ?? 0)).toISOString()} | ${c.id} | ${c.units} | ${c.charged} | ${c.fair} | ${over} | ${c.refund}${c.refunded ? "" : Number(c.refund) > 0 ? " (not paid)" : ""} | ${note} |`;
            }),
          ]
        : []),
      ...(failedTasks.length
        ? ["", `**Failed tasks (${failedTasks.length}):**`, ...failedTasks.slice(0, 40).map(({ jobId, t }) => `- job ${jobId}, task ${t._path.split("/").pop()}: ${String(t.error ?? t.status).replace(/\s+/g, " ").slice(0, 200)}`)]
        : []),
    ];
    return {
      status: "ok",
      notes,
      summary,
      data: clean({ jobs: jobs.rows, tasks, renderJobs: renderJobs.rows, storyRevisions: storyRevisions.rows, generationQuotes: quotes.rows, wasteCarry: waste, priceChecks }),
    };
  },

  async alerts(ctx) {
    const all = await listAlerts(500);
    const mine = all.filter((a) => a.meta?.projectId === ctx.projectId || a.meta?.key === ctx.key).sort((a, b) => a.at - b.at);
    if (!mine.length) return { status: "empty", notes: ["Only the newest 500 alerts are searched."] };
    return {
      status: "ok",
      notes: ["Only the newest 500 alerts are searched."],
      summary: mine.map((a) => `- ${new Date(a.at).toISOString()} [${a.severity}] ${a.kind}: ${a.message}${a.resolvedAt ? " (resolved)" : ""}`),
      data: clean(mine),
    };
  },

  async orders(ctx) {
    const { uid, projectId } = ctx;
    const [payments, userPayments, orders, userOrders, printOrders, prep, snapshots, download, slots] = await Promise.all([
      where("payments", "ownerUid", uid),
      db().collection(`users/${uid}/payments`).limit(SCAN).get().then(docs),
      where("orders", "projectId", projectId),
      where(`users/${uid}/orders`, "projectId", projectId),
      where("printOrders", "projectId", projectId),
      where("printPrep", "projectId", projectId),
      where("orderSnapshots", "projectId", projectId),
      db().doc(`users/${uid}/downloads/${projectId}`).get(),
      // Slots are keyed by a hash of (projectId, slotId); they name the book inside.
      where(`users/${uid}/printPrepSlots`, "projectId", projectId),
    ]);
    const bookPayments = payments.rows.filter((p) => paymentIsForBook(p, projectId));
    const bookUserPayments = userPayments.filter((p) => paymentIsForBook(p, projectId));

    const withChildren = async (rows: Row[], sub: string, cap = 200) =>
      Promise.all(
        rows.map(async (r) => ({
          ...r,
          [sub]: docs(await db().collection(`${r._path}/${sub}`).limit(cap).get()).sort(byAt),
        })),
      );
    const [printOrdersFull, prepFull] = await Promise.all([
      withChildren(printOrders.rows, "events"),
      withChildren(prep.rows, "images", 400),
    ]);
    const downloadEvents = download.exists ? docs(await download.ref.collection("events").limit(200).get()).sort(byAt) : [];
    // Finished upscales are shared across orders, keyed by the cacheKey each prep image names.
    const cacheKeys = [
      ...new Set(prepFull.flatMap((p) => (p.images as Row[]).map((i) => i.cacheKey).filter((k): k is string => typeof k === "string"))),
    ].slice(0, 400);
    const upscales = cacheKeys.length
      ? (await db().getAll(...cacheKeys.map((k) => db().doc(`printPrepUpscales/${k}`))))
          .filter((d) => d.exists)
          .map((d) => ({ ...(d.data() as Record<string, unknown>), _path: d.ref.path }))
      : [];
    // Test orders record what would have gone to the printer, one per payment.
    const testPackages = (
      await Promise.all(bookPayments.filter((p) => p.testOrder).map((p) => db().doc(`printTestPackages/${p._path.split("/").pop()}`).get()))
    )
      .filter((d) => d.exists)
      .map((d) => ({ ...(d.data() as Record<string, unknown>), _path: d.ref.path }));

    const total =
      bookPayments.length + bookUserPayments.length + orders.rows.length + userOrders.rows.length + printOrders.rows.length + prep.rows.length + snapshots.rows.length + (download.exists ? 1 : 0);
    if (!total) return { status: "empty", notes: capNote(payments.rows.length, SCAN, "payments for this user") };
    const summary = [
      ...bookPayments.map(
        (p) => `- Payment \`${p._path.split("/").pop()}\`: ${p.kind ?? "?"} · ${p.status ?? "?"} · ${p.amountTotal ?? p.amount ?? "?"} ${p.currency ?? ""}${p.testOrder ? " · TEST" : ""} · created ${p.createdAt ? new Date(Number(p.createdAt)).toISOString() : "?"}`,
      ),
      ...printOrders.rows.map((o) => `- Print order \`${o._path.split("/").pop()}\`: ${o.status ?? o.stage ?? "?"}`),
      `- Orders: ${orders.rows.length} (+${userOrders.rows.length} user copies) · print prep: ${prep.rows.length} · snapshots: ${snapshots.rows.length} · ebook downloads: ${download.exists ? `yes (${downloadEvents.length} events)` : "none"}`,
    ];
    return {
      status: "ok",
      summary,
      notes: capNote(payments.rows.length, SCAN, "payments for this user"),
      data: clean({
        payments: bookPayments,
        userPayments: bookUserPayments,
        orders: orders.rows,
        userOrders: userOrders.rows,
        printOrders: printOrdersFull,
        printPrep: prepFull,
        printPrepSlots: slots.rows,
        printPrepUpscales: upscales,
        printTestPackages: testPackages,
        orderSnapshots: snapshots.rows,
        ebookDownloads: download.exists ? { ...download.data(), events: downloadEvents } : null,
      }),
    };
  },

  async money(ctx) {
    const [finance, ledger, wallet, profile] = await Promise.all([
      where("financeEvents", "uid", ctx.uid, 3000),
      where(`users/${ctx.uid}/sparksLedger`, "projectId", ctx.projectId),
      // The whole wallet, to check every balance change left a line.
      db().collection(`users/${ctx.uid}/sparksLedger`).select("amount").limit(WALLET_SCAN).get(),
      db().doc(`users/${ctx.uid}`).get(),
    ]);
    const events = finance.rows.filter((e) => e.projectId === ctx.projectId);
    if (!events.length && !ledger.rows.length) return { status: "empty" };
    const net = ledger.rows.reduce((sum, l) => sum + (typeof l.amount === "number" ? l.amount : 0), 0);
    const spent = -ledger.rows.filter((l) => l.type === "spend").reduce((sum, l) => sum + (Number(l.amount) || 0), 0);
    const returned = ledger.rows.filter((l) => l.type === "refund").reduce((sum, l) => sum + (Number(l.amount) || 0), 0);
    const balance = Number(profile.get("sparkBalance")) || 0;
    const gap = ledgerBalanceGap(
      wallet.docs.map((d) => ({ amount: Number(d.get("amount")) || 0, balanceAfter: 0, at: 0 })),
      balance,
    );
    return {
      status: "ok",
      notes: [
        ...capNote(finance.rows.length, 3000, "finance events for this user"),
        ...capNote(wallet.size, WALLET_SCAN, "wallet lines (the balance check is incomplete)"),
      ],
      summary: [
        `- Finance events: ${events.length}`,
        `- Sparks ledger entries: ${ledger.rows.length} (net ${net}: spent ${spent}, returned ${returned})`,
        gap === 0
          ? `- Wallet check: balance ${balance} = the sum of all ${wallet.size} wallet lines`
          : `- **Wallet check: balance ${balance}, wallet lines sum to ${balance - gap} (gap ${gap})** — a balance change without a wallet line`,
      ],
      data: clean({ financeEvents: events, sparksLedger: ledger.rows, walletCheck: { balance, lines: wallet.size, gap } }),
    };
  },

  async raw(ctx) {
    const [{ project }, { raw }] = await Promise.all([ctx.storedBook(), ctx.storedTranscript()]);
    if (!project && !raw) return { status: "empty" };
    return {
      status: "ok",
      notes: ["Unfiltered except that pictures embedded as data URLs/base64 are replaced by their size."],
      data: clean({ project, transcript: raw }),
    };
  },
};

/** Wallet lines read for the balance check. */
const WALLET_SCAN = 20_000;

/** queryLogs's own scan cap is 3000; ask for all it found, then filter by book here. */
const MAX_LOG_LIMIT_SCAN = 1000;

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

function memo<T>(fn: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | null = null;
  return () => (p ??= fn());
}

export async function buildProjectDebugExport(args: {
  mirror: ProjectMirror;
  sectionIds: DebugSectionId[];
  options: DebugExportOptions;
  exportedBy: string | null;
  /** Grant check; sections whose `needs` fails are reported as denied. */
  may: (key: NonNullable<ReturnType<typeof debugSection>["needs"]>) => boolean;
}): Promise<DebugExportBundle> {
  const { mirror, sectionIds, options } = args;
  const { uid, projectId } = mirror;
  const key = projectDocKey(uid, projectId);
  const kv = (name: string) => db().doc(`users/${uid}/store/${encodeURIComponent(name)}`);

  const ctx: Ctx = {
    mirror,
    key,
    uid,
    projectId,
    options,
    fromMs: Math.min(mirror.createdAt || Date.now(), mirror.firstActionAt || Date.now()),
    toMs: Date.now(),
    storedBook: memo(async () => {
      const snap = await storedProjectRef(uid, projectId).get();
      const json = snap.get("json");
      if (typeof json !== "string") return { project: null, savedAt: null, bytes: 0 };
      let project: Record<string, unknown> | null = null;
      try {
        project = JSON.parse(json) as Record<string, unknown>;
      } catch {
        project = { _unparseable: json.slice(0, 2000) };
      }
      return { project, savedAt: Number(snap.get("updatedAt")) || null, bytes: json.length };
    }),
    storedTranscript: memo(async () => {
      const snap = await kv(`guide:${projectId}`).get();
      const json = snap.get("json");
      if (typeof json !== "string") return { raw: null, bytes: 0 };
      try {
        return { raw: JSON.parse(json), bytes: json.length };
      } catch {
        return { raw: { _unparseable: json.slice(0, 2000) }, bytes: json.length };
      }
    }),
  };

  const sections: DebugExportBundle["sections"] = {};
  await Promise.all(
    sectionIds.map(async (id) => {
      const needs = debugSection(id).needs;
      if (needs && !args.may(needs)) {
        sections[id] = { status: "denied", error: `needs the ${needs} permission` };
        return;
      }
      try {
        sections[id] = await COLLECTORS[id](ctx);
      } catch (err) {
        logger.warn(`[debug-export] section ${id} failed`, err);
        sections[id] = { status: "error", error: err instanceof Error ? err.message : String(err) };
      }
    }),
  );

  const { project } = await ctx.storedBook().catch(() => ({ project: null }));
  return {
    formatVersion: DEBUG_EXPORT_FORMAT_VERSION,
    generatedAt: new Date().toISOString(),
    env: currentLogEnv(),
    exportedBy: args.exportedBy,
    key,
    uid,
    projectId,
    title: (typeof project?.title === "string" && project.title) || mirror.derived?.title || null,
    options,
    sectionIds,
    sections,
  };
}

export function registerProjectDebugExportRoutes(app: Express): void {
  app.get("/admin/projects/:key/debug-export", async (req: Request, res: Response) => {
    try {
      const key = String(req.params.key);
      if (!KEY_PATTERN.test(key) || key === "." || key === "..") {
        res.status(404).json({ error: { message: "Project not found." } });
        return;
      }
      const mirror = await getProjectMirror(key);
      // The key must be the mirror's own: it is what we trust to pick the owner's space.
      if (!mirror || projectDocKey(mirror.uid, mirror.projectId) !== key) {
        res.status(404).json({ error: { message: "Project not found." } });
        return;
      }
      const admin = (req as PermissionedRequest).admin;
      const actorUid = (req as PermissionedRequest).uid ?? null;
      const sectionIds = parseSectionList(typeof req.query.sections === "string" ? req.query.sections : null);
      const options = parseDebugOptions(req.query as Record<string, unknown>);

      // Logged before anything leaves, like opening a book in the Library.
      if (actorUid) {
        await logAudit(actorUid, "debug_export", mirror.uid, { projectId: mirror.projectId, key, sections: sectionIds, options });
      }
      const bundle = await buildProjectDebugExport({
        mirror,
        sectionIds,
        options,
        exportedBy: actorUid,
        may: (k) => Boolean(admin && hasPermission(admin, k, "read")),
      });
      res.json(bundle);
    } catch (err) {
      logger.error("[debug-export] failed", err);
      res.status(500).json({ error: { message: err instanceof Error ? err.message : "Could not build the export." } });
    }
  });
}
