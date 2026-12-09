/**
 * Copy the production configuration into the local Firestore emulator.
 *
 * Local dev keeps every admin setting (models, prompts, guide, products,
 * prices, art styles, …) in the emulator, so an emulator reset leaves the app
 * running on bare defaults: AI steps fail with "Model did not return valid
 * JSON", products are missing, nothing is priced. This puts the real setup back.
 *
 *   yarn dev:pull-config                       # copy docs the emulator lacks
 *   yarn dev:pull-config --overwrite           # replace local copies too
 *   yarn dev:pull-config --admin you@mail.com  # also make that local user an owner
 *
 * Production is only READ (`appConfig/*`, `adminSettings/*`, with their
 * subcollections). Nothing is ever written there. Secrets are not in Firestore
 * (they live in Secret Manager / functions/.env.local) and are not touched.
 *
 * Skipped on purpose, because a production value would be wrong locally:
 *   - adminSettings/integrations: production URLs (revalidate, …) and live keys;
 *   - appConfig/checkout: the in-app payment switch, set per environment.
 *
 * Runs in two child processes so the production client and the emulator client
 * never share FIRESTORE_EMULATOR_HOST: `--phase=read` (production, credentials
 * from .gcloud/ or the machine) writes a snapshot file, `--phase=write` loads it
 * into the emulator. Needs the emulators running (`yarn dev:all`).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { projectId, useRepoCredentials } from "./dev-env.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const require = createRequire(join(root, "package.json"));

const PROJECT = projectId();
const COLLECTIONS = ["appConfig", "adminSettings"];
const SKIP = new Set(["adminSettings/integrations", "appConfig/checkout"]);
const SNAPSHOT = join(root, "node_modules", ".cache", "dev-pull-config.json");
const FIRESTORE_EMULATOR = "127.0.0.1:8081";
const AUTH_EMULATOR = "127.0.0.1:9099";

const args = process.argv.slice(2);
const phase = args.find((a) => a.startsWith("--phase="))?.slice("--phase=".length) ?? null;
const overwrite = args.includes("--overwrite");
const adminIdx = args.indexOf("--admin");
const adminEmail = adminIdx >= 0 ? args[adminIdx + 1] : null;

// ---- Value encoding (Firestore types survive the JSON file) ----------------------------------

function encode(v) {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(encode);
  const name = v.constructor?.name;
  if (name === "Timestamp") return { __fs: "ts", s: v.seconds, n: v.nanoseconds };
  if (name === "GeoPoint") return { __fs: "geo", lat: v.latitude, lng: v.longitude };
  if (name === "DocumentReference") return { __fs: "ref", path: v.path };
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { __fs: "bytes", b64: Buffer.from(v).toString("base64") };
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)]));
}

function decode(v, admin, db) {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map((x) => decode(x, admin, db));
  switch (v.__fs) {
    case "ts":
      return new admin.firestore.Timestamp(v.s, v.n);
    case "geo":
      return new admin.firestore.GeoPoint(v.lat, v.lng);
    case "ref":
      return db.doc(v.path);
    case "bytes":
      return Buffer.from(v.b64, "base64");
    default:
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x, admin, db)]));
  }
}

// ---- Phase 1: read production ---------------------------------------------------------------

async function readProduction() {
  if (process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Refusing: the read phase must not point at the emulator.");
  useRepoCredentials();
  const admin = require("firebase-admin");
  admin.initializeApp({ projectId: PROJECT });
  const db = admin.firestore();
  const docs = [];
  async function walk(ref) {
    const snaps = await ref.listDocuments();
    for (const docRef of snaps) {
      if (SKIP.has(docRef.path)) continue;
      const snap = await docRef.get();
      if (snap.exists) docs.push({ path: docRef.path, data: encode(snap.data()) });
      for (const sub of await docRef.listCollections()) await walk(sub);
    }
  }
  for (const name of COLLECTIONS) await walk(db.collection(name));
  mkdirSync(dirname(SNAPSHOT), { recursive: true });
  writeFileSync(SNAPSHOT, JSON.stringify({ project: PROJECT, at: Date.now(), docs }));
  console.log(`Read ${docs.length} documents from production (${COLLECTIONS.join(", ")}).`);
}

// ---- Phase 2: write the emulator -------------------------------------------------------------

async function writeEmulator() {
  if (process.env.FIRESTORE_EMULATOR_HOST !== FIRESTORE_EMULATOR) {
    throw new Error("Refusing: the write phase only ever writes to the local emulator.");
  }
  const admin = require("firebase-admin");
  admin.initializeApp({ projectId: PROJECT });
  const db = admin.firestore();
  const { docs } = JSON.parse(readFileSync(SNAPSHOT, "utf8"));
  let written = 0;
  const kept = [];
  for (const { path, data } of docs) {
    const ref = db.doc(path);
    if (!overwrite && (await ref.get()).exists) {
      kept.push(path);
      continue;
    }
    await ref.set(decode(data, admin, db));
    written++;
  }
  console.log(`Wrote ${written} documents to the emulator.`);
  if (kept.length) {
    console.log(
      `Kept ${kept.length} local document(s) that already existed: ${kept.slice(0, 8).join(", ")}${kept.length > 8 ? ", …" : ""}.\n` +
        "Run with --overwrite to replace them with production's.",
    );
  }

  if (adminEmail) {
    try {
      const user = await admin.auth().getUserByEmail(adminEmail);
      // A bare admins/{uid} doc is promoted to a T1 owner on first read (permissions.ts).
      await db.doc(`admins/${user.uid}`).set({ addedAt: Date.now(), addedBy: "dev-pull-config" }, { merge: true });
      console.log(`${adminEmail} (${user.uid}) is now an admin in the emulator.`);
    } catch (err) {
      console.error(
        `Couldn't make ${adminEmail} an admin: ${err.message}\n` +
          "Sign in once in the local app with that account first, then run this again.",
      );
      process.exitCode = 1;
    }
  }
}

// ---- Orchestration -----------------------------------------------------------------------------

async function main() {
  if (phase === "read") return readProduction();
  if (phase === "write") return writeEmulator();

  const up = await fetch(`http://${FIRESTORE_EMULATOR}`).then(
    () => true,
    () => false,
  );
  if (!up) {
    console.error(`The Firestore emulator isn't running on ${FIRESTORE_EMULATOR}. Start \`yarn dev:all\` first.`);
    process.exit(1);
  }

  const self = fileURLToPath(import.meta.url);
  const { FIRESTORE_EMULATOR_HOST: _f, FIREBASE_AUTH_EMULATOR_HOST: _a, ...prodEnv } = process.env;
  const read = spawnSync(process.execPath, [self, "--phase=read"], { stdio: "inherit", env: prodEnv, cwd: root });
  if (read.status !== 0 || !existsSync(SNAPSHOT)) {
    console.error(
      "\nReading production failed. It needs Google credentials with read access to Firestore:\n" +
        "  start `yarn dev:all` once and accept the sign-in it offers, or run `gcloud auth application-default login`.",
    );
    process.exit(1);
  }
  const write = spawnSync(process.execPath, [self, "--phase=write", ...args], {
    stdio: "inherit",
    cwd: root,
    env: { ...prodEnv, FIRESTORE_EMULATOR_HOST: FIRESTORE_EMULATOR, FIREBASE_AUTH_EMULATOR_HOST: AUTH_EMULATOR },
  });
  if (write.status !== 0) process.exit(write.status ?? 1);
  console.log("Done. Reload the app; the server picks the configuration up within a minute.");
}

main().catch((err) => {
  console.error(err?.message ?? err);
  process.exit(1);
});
