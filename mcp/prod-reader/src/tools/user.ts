import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getDoc, listCollections, query } from "../db";
import { iso, result } from "../serialize";
import { READ_ONLY, safe } from "./shared";

export function registerUserTools(server: McpServer) {
  server.registerTool(
    "user_find",
    {
      title: "Find a user",
      description: "Look a user up by uid, exact email or exact display name. Returns uid, profile basics and sub-collections.",
      inputSchema: {
        uid: z.string().optional(),
        email: z.string().optional(),
        displayName: z.string().optional(),
      },
      annotations: READ_ONLY,
    },
    safe(async ({ uid, email, displayName }) => {
      let docs;
      if (uid) docs = [await getDoc(`users/${uid}`)].filter((d) => d.exists);
      else if (email) {
        docs = await query({ collection: "users", where: [{ field: "email", op: "==", value: email }], limit: 10 });
        if (docs.length === 0 && email !== email.toLowerCase()) {
          docs = await query({ collection: "users", where: [{ field: "email", op: "==", value: email.toLowerCase() }], limit: 10 });
        }
      } else if (displayName) docs = await query({ collection: "users", where: [{ field: "displayName", op: "==", value: displayName }], limit: 10 });
      else throw new Error("Pass uid, email or displayName.");
      const out = await Promise.all(
        docs.map(async (d) => ({
          uid: d.id,
          email: d.data?.email,
          displayName: d.data?.displayName,
          locale: d.data?.locale,
          sparkBalance: d.data?.sparkBalance,
          projectCount: d.data?.projectCount,
          subcollections: await listCollections(d.path),
        })),
      );
      return result({ matches: out.length, users: out });
    }),
  );

  server.registerTool(
    "user_overview",
    {
      title: "User overview",
      description:
        "Everything about one account for support: profile doc, their books (from the projects mirror, newest activity first, with milestones and cost), recent sparks ledger, payments and orders, and recent error logs.",
      inputSchema: { uid: z.string().min(1), projects: z.number().int().min(1).max(500).default(50) },
      annotations: READ_ONLY,
    },
    safe(async ({ uid, projects: projectLimit }) => {
      const [profile, books, ledger, payments, orders, logs] = await Promise.all([
        getDoc(`users/${uid}`),
        query({ collection: "projects", where: [{ field: "uid", op: "==", value: uid }], limit: 1000 }),
        query({ collection: `users/${uid}/sparksLedger`, limit: 500 }),
        query({ collection: `users/${uid}/payments`, limit: 200 }),
        query({ collection: `users/${uid}/orders`, limit: 200 }),
        query({ collection: "systemLogs", where: [{ field: "uid", op: "==", value: uid }], limit: 1000 }),
      ]);
      const num = (v: unknown) => (typeof v === "number" ? v : 0);
      const byTime = (k: string) => (a: { data?: Record<string, unknown> }, b: { data?: Record<string, unknown> }) =>
        num(b.data?.[k]) - num(a.data?.[k]);
      return result({
        uid,
        profile: profile.data ?? "[no users/{uid} document]",
        books: books
          .sort(byTime("lastActionAt"))
          .slice(0, projectLimit)
          .map((b) => ({
            projectId: b.data?.projectId,
            title: b.data?.title,
            createdAt: iso(b.data?.createdAt),
            lastActionAt: iso(b.data?.lastActionAt),
            milestones: b.data?.milestones,
            cost: (b.data?.cost as { totalUsd?: number } | undefined)?.totalUsd ?? b.data?.cost,
          })),
        booksTotal: books.length,
        sparksLedger: ledger.sort(byTime("at")).slice(0, 50).map((l) => ({ id: l.id, ...l.data })),
        payments: payments.sort(byTime("createdAt")).slice(0, 30).map((p) => ({ id: p.id, ...p.data })),
        orders: orders.sort(byTime("createdAt")).slice(0, 30).map((o) => ({ id: o.id, ...o.data })),
        recentErrors: logs
          .filter((l) => l.data?.severity === "error" || l.data?.severity === "fatal")
          .sort(byTime("at"))
          .slice(0, 30)
          .map((l) => ({ at: iso(l.data?.at), event: l.data?.event, message: l.data?.message, projectId: l.data?.projectId })),
      });
    }),
  );
}
