/**
 * The ONLY door to production data in this server, and it only opens for reads.
 *
 * Nothing else in this package imports firebase-admin's Firestore or Storage
 * clients; every tool goes through the functions below, none of which can write,
 * update, delete, run a transaction or a batch. That is the code-level guarantee.
 *
 * The credential-level guarantee is separate and stronger: run the server as a
 * service account holding only viewer roles (see README). `checkWriteAccess`
 * reports at start-up whether the credentials in use could write, so a server
 * running with an owner's personal login is visible, not silent.
 */
import { applicationDefault, getApps, initializeApp } from "firebase-admin/app";
import {
  FieldPath,
  getFirestore,
  type DocumentSnapshot,
  type Firestore,
  type Query,
  type WhereFilterOp,
} from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { BUCKET, PROJECT_ID } from "./config";

let firestore: Firestore | null = null;

function fs(): Firestore {
  if (firestore) return firestore;
  if (getApps().length === 0) {
    initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID, storageBucket: BUCKET });
  }
  firestore = getFirestore();
  return firestore;
}

export interface DocRecord {
  path: string;
  id: string;
  exists: boolean;
  data?: Record<string, unknown>;
}

function toRecord(snap: DocumentSnapshot): DocRecord {
  return snap.exists
    ? { path: snap.ref.path, id: snap.id, exists: true, data: snap.data() as Record<string, unknown> }
    : { path: snap.ref.path, id: snap.id, exists: false };
}

/** Odd segment count = collection, even = document. Rejects empty segments. */
export function segments(path: string): string[] {
  const parts = path.replace(/^\/+|\/+$/g, "").split("/");
  if (parts.some((p) => p.length === 0)) throw new Error(`Invalid Firestore path: "${path}"`);
  return parts;
}

export async function getDoc(path: string): Promise<DocRecord> {
  if (segments(path).length % 2 !== 0) throw new Error(`"${path}" is a collection path, not a document path.`);
  return toRecord(await fs().doc(path).get());
}

export async function getDocs(paths: string[]): Promise<DocRecord[]> {
  if (paths.length === 0) return [];
  const refs = paths.map((p) => fs().doc(p));
  return (await fs().getAll(...refs)).map(toRecord);
}

export interface WhereClause {
  field: string;
  op: WhereFilterOp;
  value: unknown;
}

export interface QuerySpec {
  /** Collection path, or a bare collection id when `collectionGroup` is true. */
  collection: string;
  collectionGroup?: boolean;
  where?: WhereClause[];
  orderBy?: { field: string; direction?: "asc" | "desc" }[];
  limit?: number;
  /** Return only these fields (Firestore projection). */
  select?: string[];
  /** Start after this document id (pagination, needs orderBy on a unique field or none). */
  startAfterId?: string;
}

const HARD_LIMIT = 2000;

function buildQuery(spec: QuerySpec): Query {
  let q: Query;
  if (spec.collectionGroup) {
    if (spec.collection.includes("/")) throw new Error("collectionGroup takes a bare collection id, e.g. \"guideTurns\".");
    q = fs().collectionGroup(spec.collection);
  } else {
    if (segments(spec.collection).length % 2 !== 1) {
      throw new Error(`"${spec.collection}" is a document path, not a collection path.`);
    }
    q = fs().collection(spec.collection);
  }
  for (const w of spec.where ?? []) {
    const field = w.field === "__name__" ? FieldPath.documentId() : w.field;
    q = q.where(field, w.op, w.value);
  }
  for (const o of spec.orderBy ?? []) {
    q = q.orderBy(o.field === "__name__" ? FieldPath.documentId() : o.field, o.direction ?? "asc");
  }
  if (spec.select && spec.select.length > 0) q = q.select(...spec.select);
  if (spec.startAfterId) {
    q = q.orderBy(FieldPath.documentId()).startAfter(spec.startAfterId);
  }
  return q;
}

export async function query(spec: QuerySpec): Promise<DocRecord[]> {
  const limit = Math.min(Math.max(spec.limit ?? 50, 1), HARD_LIMIT);
  const snap = await buildQuery(spec).limit(limit).get();
  return snap.docs.map(toRecord);
}

export async function count(spec: QuerySpec): Promise<number> {
  const snap = await buildQuery(spec).count().get();
  return snap.data().count;
}

/** Sub-collections of a document, or the root collections when `docPath` is empty. */
export async function listCollections(docPath?: string): Promise<string[]> {
  const cols = docPath ? await fs().doc(docPath).listCollections() : await fs().listCollections();
  return cols.map((c) => c.id).sort();
}

// ---------------------------------------------------------------------------
// Storage (read-only: metadata + download, nothing else)

export async function storageFile(objectPath: string): Promise<{
  exists: boolean;
  contentType?: string;
  size?: number;
  updated?: string;
  download: () => Promise<Buffer>;
}> {
  fs(); // initialise the app
  const file = getStorage().bucket(BUCKET).file(objectPath);
  const [exists] = await file.exists();
  if (!exists) return { exists: false, download: async () => Buffer.alloc(0) };
  const [meta] = await file.getMetadata();
  return {
    exists: true,
    contentType: meta.contentType,
    size: Number(meta.size ?? 0),
    updated: meta.updated,
    download: async () => (await file.download())[0],
  };
}

export async function listStorage(prefix: string, limit: number): Promise<{ name: string; size: number; updated?: string }[]> {
  fs();
  const [files] = await getStorage().bucket(BUCKET).getFiles({ prefix, maxResults: Math.min(limit, 1000), autoPaginate: false });
  return files.map((f) => ({ name: f.name, size: Number(f.metadata.size ?? 0), updated: f.metadata.updated }));
}

// ---------------------------------------------------------------------------
// Credential self-check

const WRITE_PERMISSIONS = [
  "datastore.entities.create",
  "datastore.entities.update",
  "datastore.entities.delete",
  "storage.objects.create",
  "storage.objects.delete",
];

const READ_PERMISSIONS = ["datastore.entities.get", "datastore.entities.list", "storage.objects.get"];

export interface AccessReport {
  checked: boolean;
  canRead: string[];
  canWrite: string[];
  error?: string;
}

/**
 * Ask IAM which of the read and write permissions the current credentials hold
 * on the project. Best effort: if the check itself fails (API disabled, no
 * network), `checked` is false and the caller decides what that means.
 */
export async function checkAccess(): Promise<AccessReport> {
  try {
    const token = (await applicationDefault().getAccessToken()).access_token;
    const res = await fetch(
      `https://cloudresourcemanager.googleapis.com/v1/projects/${PROJECT_ID}:testIamPermissions`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "x-goog-user-project": PROJECT_ID },
        body: JSON.stringify({ permissions: [...READ_PERMISSIONS, ...WRITE_PERMISSIONS] }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) return { checked: false, canRead: [], canWrite: [], error: `HTTP ${res.status}: ${(await res.text()).slice(0, 300)}` };
    const granted = new Set(((await res.json()) as { permissions?: string[] }).permissions ?? []);
    return {
      checked: true,
      canRead: READ_PERMISSIONS.filter((p) => granted.has(p)),
      canWrite: WRITE_PERMISSIONS.filter((p) => granted.has(p)),
    };
  } catch (err) {
    return { checked: false, canRead: [], canWrite: [], error: err instanceof Error ? err.message : String(err) };
  }
}
