/**
 * Admin Library — every book anyone has made, and a read-only look inside one.
 *
 * Three routes, with two different levels of access:
 *
 *   GET /admin/library                       analysis.projects (read)
 *     A page of books, newest activity first. Built only from the project mirrors
 *     (`projects/{uid}__{id}`), so it reads no book content and no book documents.
 *     Owners are shown masked unless the admin holds the personal-data permission,
 *     exactly like the Users table.
 *
 *   GET /admin/library/:key/book             analysis.users.pii (read) + audit entry
 *   GET /admin/library/:key/images/:blobId   analysis.users.pii (read)
 *     The book itself: its words, cast and current pictures. Story text and
 *     children's names are personal data, so this takes the same permission as
 *     revealing an email, and every open writes an audit entry. Images are streamed
 *     through the admin's authenticated session (no signer exists in this stack, and
 *     a download-token URL would be a permanent link to a customer's picture) and
 *     only for pictures the preview itself shows — never an arbitrary blob in the
 *     owner's folder (uploaded reference art can be photographs).
 *
 * The route table (`permissions.ts`) is first-match and fails closed; the personal-
 * data rules there sit ahead of the generic `/admin/library` one on purpose.
 */
import type { Express, Request, Response } from "express";
import { logger } from "firebase-functions/v2";
import { getAuth } from "firebase-admin/auth";
import {
  LIBRARY_PAGE_SIZE,
  encodeLibraryCursor,
  parseLibraryCursor,
  type LibraryOwner,
  type LibraryPage,
  type LibraryRow,
} from "../../books-frontend/src/core/analytics/library";
import { BLOB_ID_PATTERN, type BlobVariant } from "../../books-frontend/src/core/storage/blobVariants";
import { bookPreviewBlobIds, previewOfStoredBook } from "../../books-frontend/src/core/book/bookPreview";
import {
  hasPermission,
  maskDisplayName,
  maskEmail,
} from "../../books-frontend/src/core/config/permissions";
import { blobBucket, blobPath, blobVariantPath, ensureAdmin } from "./storage";
import { logAudit, type PermissionedRequest } from "./permissions";
import {
  getProjectMirror,
  listProjectDirectory,
  projectDocKey,
  setProjectDeleted,
  type ProjectMirror,
} from "./projects";
import { storedProjectRef } from "./projectStore";
import { hasPaidPrintOrder } from "./payments";
import { ownsEbook } from "./ebooks";

/** Auth lookups are batched in hundreds; a page never asks for more. */
const MAX_OWNER_LOOKUP = 100;

/**
 * A mirror key is `uid__projectId`. Express hands route params over already
 * decoded, so a key containing `/` would otherwise address a deeper Firestore path.
 */
const KEY_PATTERN = /^[A-Za-z0-9_.:-]{1,400}$/;

const mayReadPersonalData = (req: Request): boolean => {
  const admin = (req as PermissionedRequest).admin;
  return Boolean(admin && hasPermission(admin, "analysis.users.pii", "read"));
};

function fail(res: Response, status: number, message: string, code?: string): void {
  res.status(status).json({ error: { message, ...(code ? { code } : {}) } });
}

/** Look up who owns a page of books in one Auth call. Unknown accounts stay null. */
async function ownersOf(uids: string[], reveal: boolean): Promise<Map<string, LibraryOwner>> {
  const owners = new Map<string, LibraryOwner>();
  const unique = [...new Set(uids)].slice(0, MAX_OWNER_LOOKUP);
  if (unique.length === 0) return owners;
  try {
    const result = await getAuth().getUsers(unique.map((uid) => ({ uid })));
    for (const user of result.users) {
      const email = user.email ?? null;
      const name = user.displayName ?? null;
      owners.set(user.uid, {
        email: reveal ? email : maskEmail(email),
        name: reveal ? name : maskDisplayName(name),
        masked: !reveal,
      });
    }
  } catch (err) {
    // Identity is a convenience; the list is still useful without it.
    logger.warn("[library] owner lookup failed", { error: err instanceof Error ? err.message : String(err) });
  }
  return owners;
}

/** When the book was first paid for, from the mirror's `ordered` stamp (null = a draft). */
function orderedAtOf(m: ProjectMirror): number | null {
  const at = m.milestones?.ordered;
  return typeof at === "number" && at > 0 ? at : null;
}

/**
 * Whether anything was paid for this book, asked of the payment records. Only used
 * when the mirror has no `ordered` stamp — a purchase made before the mirror existed
 * is never stamped — and only when a book is opened, so the list stays free of reads.
 * Failing to ask reads as "not known to be bought", never as an error.
 */
async function hasBeenPurchased(uid: string, projectId: string): Promise<boolean> {
  try {
    const [print, ebook] = await Promise.all([hasPaidPrintOrder(uid, projectId), ownsEbook(uid, projectId)]);
    return print || ebook;
  } catch (err) {
    logger.warn("[library] purchase lookup failed", { error: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

function rowOf(m: ProjectMirror, owner: LibraryOwner | undefined, reveal: boolean): LibraryRow {
  return {
    key: projectDocKey(m.uid, m.projectId),
    uid: m.uid,
    projectId: m.projectId,
    owner: owner ?? { email: null, name: null, masked: !reveal },
    seq: m.seq,
    title: m.derived.title ?? null,
    stage: m.reported?.stage ?? null,
    pages: m.derived.pageCount,
    illustrated: m.derived.illustratedCount,
    createdAt: m.createdAt,
    lastActionAt: m.lastActionAt,
    deletedAt: typeof m.deletedAt === "number" && m.deletedAt > 0 ? m.deletedAt : null,
    ordered: orderedAtOf(m) !== null,
    orderedAt: orderedAtOf(m),
  };
}

/** The mirror behind a key, or null when the key is malformed or names no book. */
async function mirrorFor(key: string): Promise<ProjectMirror | null> {
  if (!KEY_PATTERN.test(key) || key === "." || key === "..") return null;
  const mirror = await getProjectMirror(key);
  // The key must be the mirror's own: it is what we trust to pick the owner's space.
  if (!mirror || projectDocKey(mirror.uid, mirror.projectId) !== key) return null;
  return mirror;
}

/**
 * The stored JSON, parsed but NOT trusted to be a current book: it is checked by
 * `previewOfStoredBook`, which refuses shapes the viewer does not understand.
 */
function parseStoredProject(raw: unknown): unknown {
  if (typeof raw !== "string" || !raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function isObjectMissing(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; message?: unknown };
  return e.code === 404 || (typeof e.message === "string" && /No such object/i.test(e.message));
}

/** The file paths to try for a picture, smallest acceptable copy first. */
function imageCandidates(uid: string, id: string, size: BlobVariant): string[] {
  return [
    ...(size === "thumb" ? [blobVariantPath(uid, id, "thumb")] : []),
    blobVariantPath(uid, id, "web"),
    // A picture drawn before display copies existed has only its master.
    blobPath(uid, id),
  ];
}

export function registerLibraryRoutes(app: Express): void {
  // All GETs, so no body parser.
  app.get("/admin/library", async (req: Request, res: Response) => {
    try {
      ensureAdmin();
      const reveal = mayReadPersonalData(req);
      const uid = String(req.query.uid ?? "").trim() || undefined;
      if (uid && uid.length > 128) return fail(res, 400, "That is not a user id.");

      const rawCursor = String(req.query.cursor ?? "");
      const after = rawCursor ? parseLibraryCursor(rawCursor) : null;
      if (rawCursor && !after) return fail(res, 400, "That page marker is not valid. Reload the list.");

      const limit = Number(req.query.limit) || LIBRARY_PAGE_SIZE;
      const page = await listProjectDirectory({ uid, after, limit });
      const owners = await ownersOf(page.rows.map((m) => m.uid), reveal);

      const body: LibraryPage = {
        rows: page.rows.map((m) => rowOf(m, owners.get(m.uid), reveal)),
        nextCursor: page.next ? encodeLibraryCursor(page.next) : null,
      };
      res.json(body);
    } catch (err) {
      logger.error("[library] listing failed", err);
      fail(res, 500, "Could not load the library.");
    }
  });

  app.get("/admin/library/:key/book", async (req: Request, res: Response) => {
    try {
      ensureAdmin();
      const mirror = await mirrorFor(String(req.params.key));
      if (!mirror) return fail(res, 404, "We have no record of this book.");
      const key = projectDocKey(mirror.uid, mirror.projectId);

      // The stored document is the only authority on whether the book exists. The
      // mirror's `deletedAt` is a hint from the browser, so settle it from here.
      const snap = await storedProjectRef(mirror.uid, mirror.projectId).get();
      if (!snap.exists) {
        await setProjectDeleted(mirror.uid, mirror.projectId, true);
        return fail(res, 404, "This book is no longer stored — its owner deleted it.", "book_gone");
      }
      if (mirror.deletedAt) await setProjectDeleted(mirror.uid, mirror.projectId, false);

      const stored = parseStoredProject(snap.get("json"));
      const storedAt =
        stored && typeof stored === "object" ? Number((stored as { updatedAt?: unknown }).updatedAt) : 0;
      const savedAt = Number(snap.get("updatedAt")) || storedAt || 0;
      const preview = previewOfStoredBook(stored, { key, uid: mirror.uid, savedAt });
      if (!preview) {
        // Permanent for this copy (an older format, or unreadable), so say so rather
        // than "try again". Nothing was shown, so there is nothing to audit.
        return fail(
          res,
          422,
          "This book was saved in an older version that the admin viewer cannot show.",
          "book_incompatible",
        );
      }

      // One entry per open — not per picture. Logged before the words leave.
      const actorUid = (req as PermissionedRequest).uid;
      if (actorUid) {
        await logAudit(actorUid, "book_view", mirror.uid, { projectId: mirror.projectId, key });
      }

      // Draft or ready: the mirror's stamp when it has one, else ask the payments.
      const orderedAt = orderedAtOf(mirror);
      const ordered = orderedAt !== null || (await hasBeenPurchased(mirror.uid, mirror.projectId));
      res.json({ ...preview, ordered, orderedAt });
    } catch (err) {
      logger.error("[library] book view failed", err);
      fail(res, 500, "Could not open this book.");
    }
  });

  app.get("/admin/library/:key/images/:blobId", async (req: Request, res: Response) => {
    try {
      ensureAdmin();
      const blobId = String(req.params.blobId);
      if (!BLOB_ID_PATTERN.test(blobId)) return fail(res, 404, "No such picture.");
      const size: BlobVariant = req.query.size === "thumb" ? "thumb" : "web";

      const mirror = await mirrorFor(String(req.params.key));
      if (!mirror) return fail(res, 404, "No such picture.");

      const snap = await storedProjectRef(mirror.uid, mirror.projectId).get();
      const stored = snap.exists ? parseStoredProject(snap.get("json")) : null;
      const preview = previewOfStoredBook(stored, { key: "", uid: mirror.uid, savedAt: 0 });
      if (!preview) return fail(res, 404, "No such picture.");

      // Only what the book view itself shows. Anything else in the owner's folder
      // answers exactly like a picture that does not exist.
      if (!bookPreviewBlobIds(preview).has(blobId)) return fail(res, 404, "No such picture.");

      for (const path of imageCandidates(mirror.uid, blobId, size)) {
        const file = blobBucket().file(path);
        try {
          const [[bytes], [meta]] = await Promise.all([file.download(), file.getMetadata()]);
          const contentType = String(meta.contentType ?? "");
          if (!contentType.startsWith("image/")) return fail(res, 404, "No such picture.");
          res
            .status(200)
            .set({
              "Content-Type": contentType,
              // Ids are minted once per render and never rewritten.
              "Cache-Control": "private, max-age=3600",
              "X-Content-Type-Options": "nosniff",
            })
            .send(bytes);
          return;
        } catch (err) {
          if (!isObjectMissing(err)) throw err;
        }
      }
      fail(res, 404, "This picture's file is missing.");
    } catch (err) {
      logger.error("[library] picture failed", err);
      fail(res, 500, "Could not load this picture.");
    }
  });
}
