/**
 * Develop-only "Pull from production": copies settings and content from the
 * production project into the LOCAL Firestore emulator.
 *
 *   GET  /admin/dev/prod-sync            groups, credentials in use, backups
 *   POST /admin/dev/prod-sync/preview    read production, compare with local
 *   POST /admin/dev/prod-sync/apply      back up local, write the previewed docs
 *   POST /admin/dev/prod-sync/restore    put a backup back
 *
 * Safety, in order of strength:
 *   - The routes only exist in the Functions emulator, and every handler checks
 *     again that Firestore writes go to the emulator before it does anything.
 *   - Production is only ever read, over a GET (see prodReader.ts), ideally as
 *     the viewer-only prod-reader service account.
 *   - What is read is an allowlist (rules.ts); personal and financial
 *     collections are refused outright, and live Stripe ids are removed.
 *   - Every apply first saves the local docs it overwrites to
 *     `<repo>/.dev-sync-backups/`, and a restore puts them back.
 *
 * A pull adds and overwrites; it never deletes a local doc.
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import express, { type Express, type Request, type Response } from "express";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { ensureAdmin } from "../storage";
import { forgetPlansCache, reprojectPublicPlans } from "../plans";
import { forgetProductsCache, reprojectPublicProducts } from "../products";
import { decodeFields, encodeFields, fingerprintData, type RestFields } from "./codec";
import {
  canWriteProd,
  findCredentials,
  listProdCollection,
  openProdSession,
  repoRoot,
  type CredentialSource,
} from "./prodReader";
import {
  DERIVED_DOCS,
  KEEP_LOCAL_DOCS,
  SYNC_GROUPS,
  assertSyncable,
  classifyDoc,
  cleanForDevelop,
  collectionsToRead,
  isSyncGroupId,
  planChanges,
  type PlannedDoc,
  type SyncGroupId,
} from "./rules";

const BASE = "/admin/dev/prod-sync";
const PREVIEW_TTL_MS = 15 * 60_000;
const BATCH_SIZE = 400;

class DevSyncError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** Throws unless this process runs in the emulator and writes to the Firestore emulator. */
export function assertLocalEmulator(): void {
  if (process.env.FUNCTIONS_EMULATOR !== "true" || !process.env.FIRESTORE_EMULATOR_HOST) {
    throw new DevSyncError("Pull from production only runs against the local emulators.", 404);
  }
}

function backupDir(): string {
  return join(repoRoot(), ".dev-sync-backups");
}

interface Preview {
  id: string;
  createdAt: number;
  /** Cleaned production docs, by path, ready to write. */
  docs: Map<string, RestFields>;
  planned: PlannedDoc[];
}
let lastPreview: Preview | null = null;

interface BackupFile {
  createdAt: string;
  /** `fields: null` = the doc didn't exist before the pull; restoring deletes it. */
  docs: { path: string; fields: RestFields | null }[];
}

function listBackups(): { id: string; createdAt: string; docs: number }[] {
  const dir = backupDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .reverse()
    .slice(0, 20)
    .map((f) => {
      try {
        const b = JSON.parse(readFileSync(join(dir, f), "utf8")) as BackupFile;
        return { id: f.replace(/\.json$/, ""), createdAt: b.createdAt, docs: b.docs.length };
      } catch {
        return { id: f.replace(/\.json$/, ""), createdAt: "", docs: 0 };
      }
    });
}

async function readLocal(db: Firestore, collections: string[]): Promise<Map<string, Record<string, unknown>>> {
  const out = new Map<string, Record<string, unknown>>();
  await Promise.all(
    collections.map(async (c) => {
      const snap = await db.collection(c).get();
      for (const d of snap.docs) out.set(d.ref.path, d.data());
    }),
  );
  return out;
}

async function writeDocs(db: Firestore, writes: { path: string; data: Record<string, unknown> | null }[]): Promise<void> {
  assertLocalEmulator();
  for (let i = 0; i < writes.length; i += BATCH_SIZE) {
    const batch = db.batch();
    for (const w of writes.slice(i, i + BATCH_SIZE)) {
      assertSyncable(w.path);
      if (w.data === null) batch.delete(db.doc(w.path));
      else batch.set(db.doc(w.path), w.data, { merge: false });
    }
    await batch.commit();
  }
}

/** Plans and products are rebuilt for develop's billing environment, never copied. */
async function rebuildDerived(): Promise<void> {
  forgetPlansCache();
  forgetProductsCache();
  await Promise.all([reprojectPublicPlans(), reprojectPublicProducts()]);
}

async function preview(): Promise<Record<string, unknown>> {
  assertLocalEmulator();
  ensureAdmin();
  const file = findCredentials();
  if (!file) {
    throw new DevSyncError(
      "No Google credentials found. Run `yarn setup:mcp` to create the read-only production reader, or sign in for local dev.",
      412,
    );
  }
  const session = await openProdSession(file);
  const db = getFirestore();
  const collections = collectionsToRead();
  const [writable, prodLists, local] = await Promise.all([
    canWriteProd(session),
    Promise.all(collections.map((c) => listProdCollection(session, c))),
    readLocal(db, collections),
  ]);

  const docs = new Map<string, RestFields>();
  const prodFp = new Map<string, string>();
  const keepLocal: { path: string; reason: string }[] = [];
  const unclassified: string[] = [];
  const liveIdsRemoved: Record<string, number> = {};

  for (const d of prodLists.flat()) {
    const c = classifyDoc(d.path);
    if (c.kind === "keepLocal") keepLocal.push({ path: d.path, reason: c.reason });
    if (c.kind === "unclassified") unclassified.push(d.path);
    if (c.kind !== "group") continue;
    const { data, removedLiveIds } = cleanForDevelop(decodeFields(d.fields, db));
    if (removedLiveIds > 0) liveIdsRemoved[d.path] = removedLiveIds;
    docs.set(d.path, encodeFields(data));
    prodFp.set(d.path, fingerprintData(data));
  }
  const localFp = new Map<string, string>();
  for (const [path, data] of local) localFp.set(path, fingerprintData(data));

  const planned = planChanges(prodFp, localFp);
  lastPreview = { id: randomUUID(), createdAt: Date.now(), docs, planned };

  return {
    previewId: lastPreview.id,
    identity: session.identity,
    credentialSource: file.source,
    canWriteProduction: writable,
    groups: SYNC_GROUPS.map((g) => {
      const mine = planned.filter((p) => p.group === g.id);
      const count = (k: PlannedDoc["change"]) => mine.filter((p) => p.change === k).length;
      return {
        id: g.id,
        added: count("added"),
        changed: count("changed"),
        unchanged: count("unchanged"),
        localOnly: count("localOnly"),
        docs: mine.filter((p) => p.change === "added" || p.change === "changed"),
      };
    }),
    liveIdsRemoved,
    derived: DERIVED_DOCS,
    keepLocal,
    unclassified: unclassified.sort(),
  };
}

async function apply(previewId: unknown, groups: unknown): Promise<Record<string, unknown>> {
  assertLocalEmulator();
  ensureAdmin();
  const p = lastPreview;
  if (!p || p.id !== previewId || Date.now() - p.createdAt > PREVIEW_TTL_MS) {
    throw new DevSyncError("This preview has expired. Run the preview again.", 409);
  }
  if (!Array.isArray(groups) || groups.length === 0 || !groups.every(isSyncGroupId)) {
    throw new DevSyncError("Pick at least one group to pull.");
  }
  const chosen = new Set<SyncGroupId>(groups);
  const db = getFirestore();
  const toWrite = p.planned.filter((d) => chosen.has(d.group) && (d.change === "added" || d.change === "changed"));

  // Back up exactly what is about to be overwritten.
  const backup: BackupFile = { createdAt: new Date().toISOString(), docs: [] };
  const refs = toWrite.map((d) => db.doc(d.path));
  const snaps = refs.length ? await db.getAll(...refs) : [];
  for (const s of snaps) backup.docs.push({ path: s.ref.path, fields: s.exists ? encodeFields(s.data() ?? {}) : null });
  let backupId: string | null = null;
  if (backup.docs.length > 0) {
    mkdirSync(backupDir(), { recursive: true });
    backupId = backup.createdAt.replace(/[:.]/g, "-");
    writeFileSync(join(backupDir(), `${backupId}.json`), JSON.stringify(backup));
  }

  await writeDocs(
    db,
    toWrite.map((d) => ({ path: d.path, data: decodeFields(p.docs.get(d.path) ?? {}, db) })),
  );
  if (chosen.has("commerce")) await rebuildDerived();
  lastPreview = null;

  return {
    written: toWrite.length,
    added: toWrite.filter((d) => d.change === "added").length,
    changed: toWrite.filter((d) => d.change === "changed").length,
    backupId,
    rebuilt: chosen.has("commerce") ? DERIVED_DOCS : [],
  };
}

async function restore(backupId: unknown): Promise<Record<string, unknown>> {
  assertLocalEmulator();
  ensureAdmin();
  if (typeof backupId !== "string" || !/^[0-9TZ-]+$/.test(backupId)) throw new DevSyncError("Unknown backup.");
  const file = join(backupDir(), `${backupId}.json`);
  if (!existsSync(file)) throw new DevSyncError("Unknown backup.", 404);
  const backup = JSON.parse(readFileSync(file, "utf8")) as BackupFile;
  const db = getFirestore();
  await writeDocs(
    db,
    backup.docs.map((d) => ({ path: d.path, data: d.fields ? decodeFields(d.fields, db) : null })),
  );
  if (backup.docs.some((d) => classifyDoc(d.path).kind === "group" && d.path.startsWith("adminSettings/"))) {
    await rebuildDerived();
  }
  return { restored: backup.docs.length };
}

function send(res: Response, work: () => Promise<unknown>): void {
  work()
    .then((body) => res.json(body))
    .catch((err: unknown) => {
      const status = err instanceof DevSyncError ? err.status : 500;
      if (status >= 500) console.error("[dev-sync]", err);
      res.status(status).json({ error: { message: (err as Error)?.message ?? "Pull from production failed." } });
    });
}

export function registerDevSyncRoutes(app: Express): void {
  if (process.env.FUNCTIONS_EMULATOR !== "true") return;

  app.get(BASE, (_req: Request, res: Response) =>
    send(res, async () => {
      assertLocalEmulator();
      const file = findCredentials();
      const source: CredentialSource | null = file?.source ?? null;
      return {
        available: true,
        credentialSource: source,
        groups: SYNC_GROUPS.map(({ id, label, description, defaultOn }) => ({ id, label, description, defaultOn })),
        keepLocal: Object.keys(KEEP_LOCAL_DOCS),
        backups: listBackups(),
      };
    }),
  );
  app.post(`${BASE}/preview`, (_req: Request, res: Response) => send(res, preview));
  app.post(`${BASE}/apply`, express.json(), (req: Request, res: Response) =>
    send(res, () => apply(req.body?.previewId, req.body?.groups)),
  );
  app.post(`${BASE}/restore`, express.json(), (req: Request, res: Response) =>
    send(res, () => restore(req.body?.backupId)),
  );
}
