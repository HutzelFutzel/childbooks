/**
 * The book as it was paid for.
 *
 * A print order's files are rendered after payment, minutes after the customer
 * pressed "pay" — and the book stays editable in the meantime. Every render for
 * an order therefore reads this copy, taken at checkout, instead of the live
 * project: an edit made after paying changes the next order, never this one.
 *
 *   orderSnapshots/{snapshotId}   { uid, projectId, fingerprint, json, createdAt }
 *
 * Server-only (no client rule matches the collection).
 */
import crypto from "node:crypto";
import { getFirestore } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
import { renderFingerprint } from "../../books-frontend/src/core/print/fingerprint";
import type { Project } from "../../books-frontend/src/core/types";

const SNAPSHOTS = "orderSnapshots";

interface OrderSnapshotDoc {
  uid: string;
  projectId: string;
  fingerprint: string;
  /** The project document's own JSON, byte for byte. */
  json: string;
  createdAt: number;
}

export type SnapshotResult =
  | { ok: true; snapshotId: string }
  /** `missing`: no such book. `changed`: the saved book isn't the version being paid for. */
  | { ok: false; reason: "missing" | "changed" };

function db() {
  ensureAdmin();
  return getFirestore();
}

function projectRef(uid: string, projectId: string) {
  // Projects are one JSON KV doc each: `users/{uid}/store/project%3A{id}`.
  return db().doc(`users/${uid}/store/${encodeURIComponent(`project:${projectId}`)}`);
}

/**
 * Copy the saved book, refusing unless it is exactly the version the customer
 * was shown (`fingerprint`). A refusal is a "still saving, try again", made
 * before anyone is charged.
 */
export async function snapshotBookForOrder(uid: string, projectId: string, fingerprint: string): Promise<SnapshotResult> {
  const raw = ((await projectRef(uid, projectId).get()).data() as { json?: string } | undefined)?.json;
  if (!raw) return { ok: false, reason: "missing" };
  const project = JSON.parse(raw) as Project;
  if (!project.design || renderFingerprint(project, project.design) !== fingerprint) {
    return { ok: false, reason: "changed" };
  }
  const snapshotId = crypto.randomUUID();
  const doc: OrderSnapshotDoc = { uid, projectId, fingerprint, json: raw, createdAt: Date.now() };
  await db().doc(`${SNAPSHOTS}/${snapshotId}`).set(doc);
  return { ok: true, snapshotId };
}

/** The copied project JSON, or null when it isn't this user's copy of this book. */
export async function readOrderSnapshot(uid: string, projectId: string, snapshotId: string): Promise<string | null> {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(snapshotId)) return null;
  const doc = (await db().doc(`${SNAPSHOTS}/${snapshotId}`).get()).data() as OrderSnapshotDoc | undefined;
  if (!doc || doc.uid !== uid || doc.projectId !== projectId) return null;
  return doc.json;
}
