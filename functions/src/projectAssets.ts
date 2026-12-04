/**
 * Admin asset download for one book: the catalog of its files and the bytes of
 * each, for the admin's "Download assets" dialog (which builds the ZIP in the
 * browser, so no response ever has to hold the whole book).
 *
 *   GET  /admin/projects/:key/assets              → AssetCatalog (sizes and existence checked)
 *   POST /admin/projects/:key/assets/download     → audit entry for the files about to be fetched
 *   GET  /admin/projects/:key/assets/file?id=…    → the bytes of one catalog file
 *
 * Classification and naming live in `books-frontend/src/core/analytics/projectAssets.ts`.
 *
 * Access is the same as reading the book (`analysis.users.pii`): these are the
 * book's pictures, and possibly real photos of a child. The file endpoint only
 * serves paths that are in this book's catalog — anything else in the owner's
 * folder answers exactly like a missing file.
 */
import express, { type Express, type Request, type Response } from "express";
import { logger } from "firebase-functions/v2";
import { getFirestore } from "firebase-admin/firestore";
import { z } from "zod";
import { blobObjectName } from "../../books-frontend/src/core/storage/blobVariants";
import {
  assignZipNames,
  classifyProjectBlobs,
  groupOrder,
  type AssetCatalog,
  type AssetItem,
} from "../../books-frontend/src/core/analytics/projectAssets";
import { blobBucket, ensureAdmin } from "./storage";
import { logAudit, type PermissionedRequest } from "./permissions";
import { getProjectMirror, projectDocKey, type ProjectMirror } from "./projects";
import { storedProjectRef } from "./projectStore";

const KEY_PATTERN = /^[A-Za-z0-9_.:-]{1,400}$/;
/** Most files whose size/existence is checked when listing. */
const MAX_META_CHECKS = 800;
/** How long a catalog stays valid for serving files (one dialog's worth of downloads). */
const CATALOG_TTL_MS = 10 * 60 * 1000;

type Draft = Omit<AssetItem, "zipName">;

const db = () => {
  ensureAdmin();
  return getFirestore();
};

function fail(res: Response, status: number, message: string): void {
  res.status(status).json({ error: { message } });
}

async function mirrorFor(key: string): Promise<ProjectMirror | null> {
  if (!KEY_PATTERN.test(key) || key === "." || key === "..") return null;
  const mirror = await getProjectMirror(key);
  if (!mirror || projectDocKey(mirror.uid, mirror.projectId) !== key) return null;
  return mirror;
}

/** "Ebook PDF", "Interior PDF", "Cover PDF (SKU, 32 pages)", with the render it came from. */
function pdfLabel(docKey: string, fingerprint: string): string {
  const [kind, sku, pages] = docKey.split(":");
  const name = `${kind.charAt(0).toUpperCase()}${kind.slice(1)} PDF`;
  const detail = sku ? `${sku}, ${pages ?? "?"} pages, ` : "";
  return `${name} (${detail}render ${fingerprint.slice(0, 8)})`;
}

/** Everything the book owns, without touching Storage. */
async function draftItems(mirror: ProjectMirror): Promise<{ items: Draft[]; title: string | null; notes: string[] }> {
  const { uid, projectId } = mirror;
  const notes: string[] = [];
  const snap = await storedProjectRef(uid, projectId).get();
  let project: Record<string, unknown> | null = null;
  try {
    const json = snap.get("json");
    project = typeof json === "string" ? (JSON.parse(json) as Record<string, unknown>) : null;
  } catch {
    notes.push("The stored book could not be read, so its pictures are not listed.");
  }
  if (!snap.exists) notes.push("No book document is stored (deleted, or never synced).");

  const items: Draft[] = [];
  const blobs = classifyProjectBlobs(project);
  for (const [blobId, c] of blobs) {
    items.push({
      id: `blob:${blobId}`,
      group: c.group,
      label: c.label,
      path: `users/${uid}/blobs/${blobId}`,
      contentType: c.mimeType ?? null,
      bytes: null,
      exists: null,
      refs: c.refs,
      createdAt: c.createdAt ?? null,
    });
  }
  // Likeness photos name the people they are of by cast id; show their names.
  const castNames = new Map<string, string>();
  for (const a of Array.isArray(project?.anchors) ? (project!.anchors as Record<string, unknown>[]) : []) {
    if (typeof a.name === "string") {
      castNames.set(String(a.id), a.name);
      if (typeof a.castId === "string") castNames.set(a.castId, a.name);
    }
  }
  const labelOfBlob = (blobId: unknown) => (typeof blobId === "string" ? blobs.get(blobId)?.label : undefined);

  const [likeness, renders, preps] = await Promise.all([
    db().collection(`users/${uid}/likenessPhotos`).where("projectId", "==", projectId).limit(200).get(),
    db().collection(`users/${uid}/renders`).where("projectId", "==", projectId).limit(200).get(),
    db().collection("printPrep").where("projectId", "==", projectId).limit(50).get(),
  ]);

  for (const d of likeness.docs) {
    const subjects = (d.get("subjectIds") as string[] | undefined)?.map((id) => castNames.get(id) ?? id).join(", ");
    items.push({
      id: `likeness:${d.id}`,
      group: "likeness",
      label: `Likeness photo${subjects ? ` · ${subjects}` : ""}`,
      path: `users/${uid}/likeness/${d.id}.jpg`,
      contentType: "image/jpeg",
      bytes: null,
      exists: null,
      refs: [d.ref.path],
      createdAt: Number(d.get("createdAt")) || null,
    });
  }

  for (const d of renders.docs) {
    const docs = (d.get("documents") ?? {}) as Record<string, unknown>;
    for (const [docKey, path] of Object.entries(docs)) {
      if (typeof path !== "string") continue;
      items.push({
        id: `render:${d.id}:${docKey}`,
        group: "print",
        label: pdfLabel(docKey, d.id),
        path,
        contentType: "application/pdf",
        bytes: null,
        exists: null,
        refs: [d.ref.path],
        createdAt: Number(d.get("createdAt")) || null,
      });
    }
  }

  const seenUpscales = new Set<string>();
  for (const prep of preps.docs) {
    const images = await prep.ref.collection("images").limit(400).get();
    for (const img of images.docs) {
      const path = img.get("path");
      if (typeof path !== "string" || seenUpscales.has(path)) continue;
      seenUpscales.add(path);
      const of = labelOfBlob(img.get("blobId")) ?? `picture ${String(img.get("blobId")).slice(0, 10)}`;
      items.push({
        id: `upscale:${prep.id}:${img.id}`,
        group: "print",
        label: `Print upscale of ${of}`,
        path,
        contentType: path.endsWith(".png") ? "image/png" : "image/jpeg",
        bytes: null,
        exists: null,
        refs: [img.ref.path],
        createdAt: Number(img.get("updatedAt")) || null,
      });
    }
  }

  items.sort((a, b) => groupOrder(a.group) - groupOrder(b.group) || (blobs.get(a.id.slice(5))?.order ?? 0) - (blobs.get(b.id.slice(5))?.order ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
  const title = (typeof project?.title === "string" && project.title) || mirror.derived?.title || null;
  return { items, title, notes };
}

// The allow-list for the file endpoint, per book, briefly cached so a 200-file
// download does not re-read the book 200 times.
const allowCache = new Map<string, { at: number; paths: Map<string, AssetItem | Draft> }>();

async function allowedItems(mirror: ProjectMirror, key: string): Promise<Map<string, AssetItem | Draft>> {
  const hit = allowCache.get(key);
  if (hit && Date.now() - hit.at < CATALOG_TTL_MS) return hit.paths;
  const { items } = await draftItems(mirror);
  const paths = new Map(items.map((i) => [i.id, i]));
  allowCache.set(key, { at: Date.now(), paths });
  if (allowCache.size > 200) allowCache.delete(allowCache.keys().next().value!);
  return paths;
}

export async function buildAssetCatalog(mirror: ProjectMirror): Promise<AssetCatalog> {
  const key = projectDocKey(mirror.uid, mirror.projectId);
  const { items, title, notes } = await draftItems(mirror);
  const bucket = blobBucket();
  const checked = items.slice(0, MAX_META_CHECKS);
  if (items.length > checked.length) notes.push(`Sizes checked for the first ${checked.length} of ${items.length} files.`);
  for (let i = 0; i < checked.length; i += 16) {
    await Promise.all(
      checked.slice(i, i + 16).map(async (it) => {
        try {
          const [meta] = await bucket.file(it.path).getMetadata();
          it.exists = true;
          it.bytes = Number(meta.size) || null;
          it.contentType = String(meta.contentType || it.contentType || "") || null;
        } catch (err) {
          if ((err as { code?: number }).code === 404) it.exists = false;
        }
      }),
    );
  }
  allowCache.set(key, { at: Date.now(), paths: new Map(items.map((i) => [i.id, i])) });
  return { key, title, bucket: bucket.name, generatedAt: new Date().toISOString(), items: assignZipNames(items), notes };
}

const downloadSchema = z.object({
  ids: z.array(z.string().max(300)).max(5000),
  groups: z.array(z.string().max(40)).max(20).optional(),
});

export function registerProjectAssetRoutes(app: Express): void {
  app.get("/admin/projects/:key/assets", async (req: Request, res: Response) => {
    try {
      const mirror = await mirrorFor(String(req.params.key));
      if (!mirror) return fail(res, 404, "Project not found.");
      res.json(await buildAssetCatalog(mirror));
    } catch (err) {
      logger.error("[assets] catalog failed", err);
      fail(res, 500, "Could not list this book's files.");
    }
  });

  // One audit entry per download, before the files leave, like opening a book.
  app.post("/admin/projects/:key/assets/download", express.json({ limit: "512kb" }), async (req: Request, res: Response) => {
    try {
      const mirror = await mirrorFor(String(req.params.key));
      if (!mirror) return fail(res, 404, "Project not found.");
      const body = downloadSchema.safeParse(req.body);
      if (!body.success) return fail(res, 400, "Invalid request.");
      const actorUid = (req as PermissionedRequest).uid;
      if (actorUid) {
        await logAudit(actorUid, "assets_download", mirror.uid, {
          projectId: mirror.projectId,
          key: projectDocKey(mirror.uid, mirror.projectId),
          files: body.data.ids.length,
          groups: body.data.groups ?? [],
          likenessPhotos: body.data.ids.filter((id) => id.startsWith("likeness:")).length,
        });
      }
      res.json({ ok: true });
    } catch (err) {
      logger.error("[assets] audit failed", err);
      fail(res, 500, "Could not start the download.");
    }
  });

  app.get("/admin/projects/:key/assets/file", async (req: Request, res: Response) => {
    try {
      const mirror = await mirrorFor(String(req.params.key));
      if (!mirror) return fail(res, 404, "No such file.");
      const id = String(req.query.id ?? "");
      const item = (await allowedItems(mirror, projectDocKey(mirror.uid, mirror.projectId))).get(id);
      if (!item) return fail(res, 404, "No such file.");

      // Pictures have a smaller "web" copy; use it when asked and it exists.
      const paths = [item.path];
      if (req.query.size === "web" && id.startsWith("blob:")) {
        paths.unshift(`users/${mirror.uid}/blobs/${blobObjectName(id.slice(5), "web")}`);
      }
      for (const path of paths) {
        const file = blobBucket().file(path);
        let meta: { contentType?: string; size?: string | number };
        try {
          [meta] = await file.getMetadata();
        } catch (err) {
          if ((err as { code?: number }).code === 404) continue;
          throw err;
        }
        res.status(200).set({
          "Content-Type": String(meta.contentType || item.contentType || "application/octet-stream"),
          ...(meta.size ? { "Content-Length": String(meta.size) } : {}),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        });
        // Streamed, so a large print PDF never sits whole in memory.
        file
          .createReadStream()
          .on("error", (err) => {
            logger.error("[assets] stream failed", err);
            res.destroy(err);
          })
          .pipe(res);
        return;
      }
      fail(res, 404, "This file is missing from storage.");
    } catch (err) {
      logger.error("[assets] file failed", err);
      if (!res.headersSent) fail(res, 500, "Could not load this file.");
    }
  });
}

