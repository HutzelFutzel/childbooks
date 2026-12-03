/**
 * Admin Secrets API — set, test and roll back secrets from the dashboard.
 *
 *   GET  /admin/secrets                  every secret's status (never a value)
 *   PUT  /admin/secrets/:name            save a new value       { value }
 *   POST /admin/secrets/:name/test       test the stored value
 *   POST /admin/secrets/:name/restore    re-serve an old version { version }
 *   GET  /admin/secrets/audit            recent changes
 *
 * Changing a secret can redirect money (a different Stripe key pays a different
 * account), so a write must clear every gate below, in order:
 *   1. T1 owner (`secrets` capability — also enforced by the route table);
 *   2. signed in within the last {@link REAUTH_WINDOW_MS} (re-enter password /
 *      Google) — a stolen long-lived session can't change keys;
 *   3. a registered name, a clean single-line value, the registry's format;
 *   4. a passing live test against the provider (where one exists).
 * Every change is written to `secretAudit` and announced in Slack #ops.
 *
 * The logic lives in plain functions with injected dependencies so
 * `yarn check:secrets` can exercise every gate offline.
 */
import express, { type Express, type Response } from "express";
import { getFirestore } from "firebase-admin/firestore";
import { hasCapability, type AdminRole } from "../../books-frontend/src/core/config/permissions";
import { notifySlack } from "./notify";
import type { PermissionedRequest } from "./permissions";
import { SECRET_DEFS, isSecretName, type SecretDef, type SecretName } from "./secretRegistry";
import { fingerprint, secretStore, type SecretStatus, type SecretStore } from "./secretStore";
import { testSecret, type SecretTestResult } from "./secretTests";
import { ensureAdmin } from "./storage";

export const REAUTH_WINDOW_MS = 5 * 60_000;
export const MAX_SECRET_LENGTH = 4096;
const AUDIT_COLLECTION = "secretAudit";

export class SecretAdminError extends Error {
  constructor(
    readonly status: number,
    readonly code: "forbidden" | "reauth_required" | "unknown_secret" | "invalid_value" | "unchanged" | "test_failed" | "emulator",
    message: string,
    readonly test?: SecretTestResult,
  ) {
    super(message);
  }
}

export interface SecretActor {
  uid: string;
  email: string | null;
  role: AdminRole | null;
  /** `auth_time` of the caller's ID token (seconds since epoch). */
  authTimeSec: number | null;
}

export interface SecretAuditEntry {
  action: "set" | "restore";
  name: SecretName;
  version: string;
  fingerprint: string;
  test: SecretTestResult["status"];
  actorUid: string;
  actorEmail: string | null;
  at: number;
  restoredFrom?: string;
}

export interface SecretsAdminDeps {
  store: SecretStore;
  test: (name: SecretName, value: string) => Promise<SecretTestResult>;
  audit: (entry: SecretAuditEntry) => Promise<void>;
  /** Best-effort announcement (Slack #ops). Gets no value. */
  announce: (text: string) => Promise<void>;
  now: () => number;
}

export interface SecretListItem extends SecretStatus {
  label: string;
  group: SecretDef["group"];
  hint: string;
  required: boolean;
  envSlot: SecretDef["envSlot"] | null;
  formatHint: string | null;
  generatable: boolean;
  testable: boolean;
  warning: string | null;
  alsoStoredIn: SecretDef["alsoStoredIn"] | null;
}

export function listSecrets(store: SecretStore): { mode: SecretStore["mode"]; secrets: SecretListItem[] } {
  const items = store.status().map((s): SecretListItem => {
    const d: SecretDef = SECRET_DEFS[s.name];
    return {
      ...s,
      label: d.label,
      group: d.group,
      hint: d.hint,
      required: d.required,
      envSlot: d.envSlot ?? null,
      formatHint: d.formatHint ?? null,
      generatable: Boolean(d.generatable),
      testable: d.test !== "none",
      warning: d.warning ?? null,
      alsoStoredIn: d.alsoStoredIn ?? null,
    };
  });
  return { mode: store.mode, secrets: items };
}

/** Gates 1 + 2: who may write, and how recently they must have signed in. */
export function assertMayWrite(actor: SecretActor, now: number): void {
  if (!actor.role || !hasCapability(actor.role, "secrets")) {
    throw new SecretAdminError(403, "forbidden", "Only a T1 owner can change secrets.");
  }
  const authMs = actor.authTimeSec ? actor.authTimeSec * 1000 : 0;
  if (!authMs || now - authMs > REAUTH_WINDOW_MS) {
    throw new SecretAdminError(
      401,
      "reauth_required",
      "Please confirm it's you (sign in again) before changing a secret.",
    );
  }
}

function assertName(name: unknown): SecretName {
  if (!isSecretName(name)) throw new SecretAdminError(404, "unknown_secret", "Unknown secret.");
  return name;
}

/** Gate 3: shape of the value. Messages never echo the value. */
export function validateValue(name: SecretName, raw: unknown): string {
  if (typeof raw !== "string") throw new SecretAdminError(400, "invalid_value", "A value is required.");
  const value = raw.trim();
  if (!value) throw new SecretAdminError(400, "invalid_value", "A value is required.");
  if (value.length > MAX_SECRET_LENGTH) {
    throw new SecretAdminError(400, "invalid_value", `The value is longer than ${MAX_SECRET_LENGTH} characters.`);
  }
  if (/\s/.test(value)) {
    throw new SecretAdminError(400, "invalid_value", "The value contains spaces or line breaks — paste just the key.");
  }
  // Invisible characters (zero-width space, BOM, soft hyphen, …) sneak in when
  // copying from web pages and would make a correct key fail at the provider.
  if (/[\u00AD\u200B-\u200F\u2028-\u202F\u2060-\u206F\uFEFF]|[^\x20-\x7E]/.test(value)) {
    throw new SecretAdminError(
      400,
      "invalid_value",
      "The value contains invisible or non-ASCII characters (often picked up when copying) — retype or re-copy it.",
    );
  }
  const d: SecretDef = SECRET_DEFS[name];
  if (d.format && !d.format.test(value)) {
    throw new SecretAdminError(
      400,
      "invalid_value",
      `That doesn't look like a ${d.label}${d.formatHint ? ` (${d.formatHint})` : ""}.`,
    );
  }
  return value;
}

export async function setSecretValue(
  actor: SecretActor,
  rawName: unknown,
  rawValue: unknown,
  deps: SecretsAdminDeps,
): Promise<{ name: SecretName; version: string; test: SecretTestResult }> {
  if (deps.store.mode === "emulator") {
    throw new SecretAdminError(409, "emulator", "Under the emulator secrets come from functions/.env.local.");
  }
  assertMayWrite(actor, deps.now());
  const name = assertName(rawName);
  const value = validateValue(name, rawValue);
  const current = deps.store.status().find((s) => s.name === name);
  if (current?.fingerprint && current.fingerprint === fingerprint(value)) {
    throw new SecretAdminError(409, "unchanged", "That is already the current value.");
  }
  // Gate 4: prove it works before anything is written.
  const test = await deps.test(name, value);
  if (test.status === "failed") {
    throw new SecretAdminError(422, "test_failed", `Not saved: ${test.message}`, test);
  }
  const { version } = await deps.store.set(name, value);
  await deps.audit({
    action: "set",
    name,
    version,
    fingerprint: fingerprint(value),
    test: test.status,
    actorUid: actor.uid,
    actorEmail: actor.email,
    at: deps.now(),
  });
  await deps
    .announce(`:key: *${SECRET_DEFS[name].label}* (\`${name}\`) was changed by ${actor.email ?? actor.uid} — now version ${version}.`)
    .catch(() => {});
  return { name, version, test };
}

export async function restoreSecretVersion(
  actor: SecretActor,
  rawName: unknown,
  rawVersion: unknown,
  deps: SecretsAdminDeps,
): Promise<{ name: SecretName; version: string }> {
  if (deps.store.mode === "emulator") {
    throw new SecretAdminError(409, "emulator", "Under the emulator secrets come from functions/.env.local.");
  }
  assertMayWrite(actor, deps.now());
  const name = assertName(rawName);
  const from = typeof rawVersion === "string" || typeof rawVersion === "number" ? String(rawVersion) : "";
  if (!/^\d+$/.test(from)) throw new SecretAdminError(400, "invalid_value", "A version number is required.");
  const { version } = await deps.store.restore(name, from);
  await deps.audit({
    action: "restore",
    name,
    version,
    fingerprint: fingerprint(deps.store.get(name)),
    test: "skipped",
    actorUid: actor.uid,
    actorEmail: actor.email,
    at: deps.now(),
    restoredFrom: from,
  });
  await deps
    .announce(`:rewind: *${SECRET_DEFS[name].label}* (\`${name}\`) was rolled back to version ${from} by ${actor.email ?? actor.uid}.`)
    .catch(() => {});
  return { name, version };
}

export async function testStoredSecret(rawName: unknown, deps: Pick<SecretsAdminDeps, "store" | "test">): Promise<SecretTestResult> {
  const name = assertName(rawName);
  const value = deps.store.get(name);
  if (!value) return { status: "skipped", message: "Nothing is stored yet." };
  return deps.test(name, value);
}

// ── Express wiring ──────────────────────────────────────────────────────────

function productionDeps(): SecretsAdminDeps {
  const store = secretStore();
  return {
    store,
    test: (name, value) => testSecret(name, value, { get: (n) => store.get(n) }),
    audit: async (entry) => {
      ensureAdmin();
      await getFirestore().collection(AUDIT_COLLECTION).add(entry);
    },
    announce: async (text) => {
      await notifySlack({ text, channel: "ops", force: true });
    },
    now: Date.now,
  };
}

function actorOf(req: PermissionedRequest): SecretActor {
  return {
    uid: req.uid ?? "",
    email: req.authToken?.email ?? null,
    role: req.admin?.role ?? null,
    authTimeSec: typeof req.authToken?.auth_time === "number" ? req.authToken.auth_time : null,
  };
}

function sendError(res: Response, err: unknown): void {
  if (err instanceof SecretAdminError) {
    res.status(err.status).json({ error: { message: err.message, code: err.code }, ...(err.test ? { test: err.test } : {}) });
    return;
  }
  console.error("[secrets] admin request failed:", (err as Error)?.message);
  res.status(500).json({ error: { message: (err as Error)?.message ?? "Secret operation failed." } });
}

export function registerSecretsAdminRoutes(app: Express): void {
  const json = express.json({ limit: "16kb" });

  app.get("/admin/secrets", async (_req, res) => {
    try {
      await secretStore().refresh({ force: true });
      res.json(listSecrets(secretStore()));
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get("/admin/secrets/audit", async (_req, res) => {
    try {
      ensureAdmin();
      const snap = await getFirestore().collection(AUDIT_COLLECTION).orderBy("at", "desc").limit(50).get();
      res.json({ entries: snap.docs.map((d) => d.data()) });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.put("/admin/secrets/:name", json, async (req: PermissionedRequest, res) => {
    try {
      const body = (req.body ?? {}) as { value?: unknown };
      res.json(await setSecretValue(actorOf(req), req.params.name, body.value, productionDeps()));
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/admin/secrets/:name/test", async (req: PermissionedRequest, res) => {
    try {
      res.json({ test: await testStoredSecret(req.params.name, productionDeps()) });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/admin/secrets/:name/restore", json, async (req: PermissionedRequest, res) => {
    try {
      const body = (req.body ?? {}) as { version?: unknown };
      res.json(await restoreSecretVersion(actorOf(req), req.params.name, body.version, productionDeps()));
    } catch (err) {
      sendError(res, err);
    }
  });
}
