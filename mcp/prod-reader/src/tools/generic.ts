/**
 * Escape hatches: arbitrary read-only access to any document, collection or
 * Storage object, for questions the purpose-built tools don't cover.
 */
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { checkAccess, count, getDoc, listCollections, listStorage, query, storageFile } from "../db";
import { MAX_IMAGE_BYTES, PROJECT_ID, BUCKET } from "../config";
import { result } from "../serialize";
import { READ_ONLY, safe } from "./shared";
import { parseTime } from "./project";

const whereSchema = z.object({
  field: z.string().describe("Dotted field path, or `__name__` for the document id."),
  op: z.enum(["==", "!=", "<", "<=", ">", ">=", "array-contains", "array-contains-any", "in", "not-in"]),
  value: z.unknown().describe("JSON value. Strings of the form `@time:<ISO>` are converted to epoch ms."),
});

const querySchema = {
  collection: z.string().min(1).describe("Collection path (e.g. `actionRuns`, `users/UID/guideTurns`), or a bare id with collectionGroup."),
  collectionGroup: z.boolean().default(false),
  where: z.array(whereSchema).optional(),
  orderBy: z.array(z.object({ field: z.string(), direction: z.enum(["asc", "desc"]).default("asc") })).optional(),
  select: z.array(z.string()).optional().describe("Return only these fields."),
  startAfterId: z.string().optional(),
};

function convertValue(v: unknown): unknown {
  if (typeof v === "string" && v.startsWith("@time:")) return parseTime(v.slice(6));
  if (Array.isArray(v)) return v.map(convertValue);
  return v;
}

export function registerGenericTools(server: McpServer) {
  server.registerTool(
    "whoami",
    {
      title: "Connection and access check",
      description: "Which Firebase project and bucket this server reads, and whether its credentials can write (they should not).",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    safe(async () => result({ projectId: PROJECT_ID, bucket: BUCKET, access: await checkAccess() })),
  );

  server.registerTool(
    "get_document",
    {
      title: "Get any Firestore document",
      description:
        "Read one document by path, e.g. `users/UID`, `projects/UID__PID`, `actionRuns/RUN`, `appConfig/guide`. Store docs (`users/UID/store/...`) hold JSON in `json`; set parseJson to decode it. Also lists the document's sub-collections.",
      inputSchema: {
        path: z.string().min(1),
        parseJson: z.boolean().default(true),
      },
      annotations: READ_ONLY,
    },
    safe(async ({ path, parseJson }) => {
      const [doc, subcollections] = await Promise.all([getDoc(path), listCollections(path)]);
      let data: unknown = doc.data;
      if (parseJson && doc.data && typeof doc.data.json === "string") {
        try {
          data = { ...doc.data, json: JSON.parse(doc.data.json) };
        } catch {
          /* leave as string */
        }
      }
      return result({ ...doc, data, subcollections });
    }),
  );

  server.registerTool(
    "query_collection",
    {
      title: "Query any collection",
      description:
        "Read-only Firestore query. Equality filters on one field always work; range filters or orderBy combined with other filters may need a composite index (the error says so — then drop orderBy and sort yourself). Max 2000 docs.",
      inputSchema: { ...querySchema, limit: z.number().int().min(1).max(2000).default(50) },
      annotations: READ_ONLY,
    },
    safe(async (args) => {
      const docs = await query({
        ...args,
        where: args.where?.map((w) => ({ field: w.field, op: w.op, value: convertValue(w.value) })),
      });
      return result({ count: docs.length, docs: docs.map((d) => ({ path: d.path, ...d.data })) });
    }),
  );

  server.registerTool(
    "count_documents",
    {
      title: "Count documents",
      description: "Server-side count of a query (cheap; reads no documents). Same filters as query_collection.",
      inputSchema: querySchema,
      annotations: READ_ONLY,
    },
    safe(async (args) =>
      result({ count: await count({ ...args, where: args.where?.map((w) => ({ field: w.field, op: w.op, value: convertValue(w.value) })) }) }),
    ),
  );

  server.registerTool(
    "list_collections",
    {
      title: "List collections",
      description: "Root collections (no path) or the sub-collections of a document path.",
      inputSchema: { path: z.string().optional() },
      annotations: READ_ONLY,
    },
    safe(async ({ path }) => result({ path: path ?? "(root)", collections: await listCollections(path) })),
  );

  server.registerTool(
    "storage_list",
    {
      title: "List Storage objects",
      description: "List objects under a Storage prefix, e.g. `users/UID/blobs/`.",
      inputSchema: { prefix: z.string().min(1), limit: z.number().int().min(1).max(1000).default(100) },
      annotations: READ_ONLY,
    },
    safe(async ({ prefix, limit }) => result({ bucket: BUCKET, objects: await listStorage(prefix, limit) })),
  );

  server.registerTool(
    "view_image",
    {
      title: "View a book image",
      description:
        "Fetch a picture so you can look at it. Either pass uid + blobId (a book image id as found in the project document, receipts, job task results) or a full Storage objectPath. Uses the small display copy by default.",
      inputSchema: {
        uid: z.string().optional(),
        blobId: z.string().optional(),
        objectPath: z.string().optional(),
        size: z.enum(["thumb", "web", "master"]).default("web"),
      },
      annotations: READ_ONLY,
    },
    safe(async ({ uid, blobId, objectPath, size }) => {
      const candidates: string[] = [];
      if (objectPath) candidates.push(objectPath);
      else if (uid && blobId) {
        const base = `users/${uid}/blobs/${blobId}`;
        if (size !== "master") candidates.push(`${base}.${size}`);
        if (size === "thumb") candidates.push(`${base}.web`);
        candidates.push(base);
      } else throw new Error("Pass uid + blobId, or objectPath.");

      for (const path of candidates) {
        const f = await storageFile(path);
        if (!f.exists) continue;
        const meta = { objectPath: path, contentType: f.contentType, size: f.size, updated: f.updated };
        if (!f.contentType?.startsWith("image/")) return result({ ...meta, note: "Not an image; not downloaded." });
        if ((f.size ?? 0) > MAX_IMAGE_BYTES) return result({ ...meta, note: `Larger than ${MAX_IMAGE_BYTES} bytes; try size "web" or "thumb".` });
        const data = (await f.download()).toString("base64");
        return {
          content: [
            { type: "text" as const, text: JSON.stringify(meta) },
            { type: "image" as const, data, mimeType: f.contentType },
          ],
        };
      }
      return result({ tried: candidates, note: "No such object." });
    }),
  );
}
