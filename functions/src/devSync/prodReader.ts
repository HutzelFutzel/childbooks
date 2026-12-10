/**
 * Read-only access to PRODUCTION Firestore, for the develop-only sync.
 *
 * Why REST and not the Admin SDK: inside the Functions emulator
 * `FIRESTORE_EMULATOR_HOST` is set, and the Firestore client lets that variable
 * override any host passed in code, so a second Admin SDK app would still talk
 * to the emulator. The REST API sidesteps that, and makes the guarantee easy to
 * read: the only Firestore call in this file is an HTTP GET that lists
 * documents. Nothing here can write.
 *
 * Credentials, first found wins:
 *   1. `DEV_SYNC_PROD_CREDENTIALS`: a credentials JSON file.
 *   2. `<repo>/.gcloud-prod-reader/application_default_credentials.json`: the
 *      viewer-only service account `yarn setup:mcp` creates for prod-reader.
 *   3. `<repo>/.gcloud/application_default_credentials.json`: your own dev
 *      sign-in. Works, but can usually write, which the status says.
 *
 * Supported file types: `impersonated_service_account`, `authorized_user` and
 * `service_account`.
 */
import { createSign } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { docPathFromName, type RestFields } from "./codec";

const SCOPE = "https://www.googleapis.com/auth/cloud-platform";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const FIRESTORE = "https://firestore.googleapis.com/v1";

/** The production project. The emulator runs under the same id. */
export function prodProjectId(): string {
  return process.env.DEV_SYNC_PROD_PROJECT || process.env.GCLOUD_PROJECT || "childbook-60f89";
}

/** The repo root: the emulator runs the functions with `functions/` as cwd. */
export function repoRoot(): string {
  return process.env.DEV_SYNC_ROOT || resolve(process.cwd(), "..");
}

export type CredentialSource = "env" | "prod-reader" | "dev-login";

export interface CredentialFile {
  source: CredentialSource;
  path: string;
}

export function findCredentials(root = repoRoot()): CredentialFile | null {
  const explicit = process.env.DEV_SYNC_PROD_CREDENTIALS;
  if (explicit) return existsSync(explicit) ? { source: "env", path: explicit } : null;
  const reader = join(root, ".gcloud-prod-reader", "application_default_credentials.json");
  if (existsSync(reader)) return { source: "prod-reader", path: reader };
  const dev = join(root, ".gcloud", "application_default_credentials.json");
  if (existsSync(dev)) return { source: "dev-login", path: dev };
  return null;
}

interface AuthorizedUser {
  type: "authorized_user";
  client_id: string;
  client_secret: string;
  refresh_token: string;
  quota_project_id?: string;
}
interface ServiceAccount {
  type: "service_account";
  client_email: string;
  private_key: string;
  token_uri?: string;
}
interface Impersonated {
  type: "impersonated_service_account";
  service_account_impersonation_url: string;
  source_credentials: AuthorizedUser | ServiceAccount;
  delegates?: string[];
  quota_project_id?: string;
}
type CredentialJson = AuthorizedUser | ServiceAccount | Impersonated;

async function postForm(url: string, body: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(`Sign-in failed (${res.status}): ${String(json.error_description ?? json.error ?? "")}`);
  return json;
}

function base64url(input: string | Buffer): string {
  return Buffer.from(input).toString("base64url");
}

async function tokenFor(cred: AuthorizedUser | ServiceAccount): Promise<string> {
  if (cred.type === "authorized_user") {
    const json = await postForm(TOKEN_URL, {
      grant_type: "refresh_token",
      client_id: cred.client_id,
      client_secret: cred.client_secret,
      refresh_token: cred.refresh_token,
    });
    return String(json.access_token);
  }
  const now = Math.floor(Date.now() / 1000);
  const aud = cred.token_uri || TOKEN_URL;
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(JSON.stringify({ iss: cred.client_email, scope: SCOPE, aud, iat: now, exp: now + 3600 }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  const assertion = `${header}.${claims}.${base64url(signer.sign(cred.private_key))}`;
  const json = await postForm(aud, { grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion });
  return String(json.access_token);
}

export interface ProdSession {
  token: string;
  quotaProject?: string;
  /** The identity in use, for the status line. Never a secret. */
  identity: string;
}

/** Exchange a credentials file for a short-lived access token. */
export async function openProdSession(file: CredentialFile): Promise<ProdSession> {
  const cred = JSON.parse(readFileSync(file.path, "utf8")) as CredentialJson;
  if (cred.type === "impersonated_service_account") {
    const source = await tokenFor(cred.source_credentials);
    const res = await fetch(cred.service_account_impersonation_url, {
      method: "POST",
      headers: { authorization: `Bearer ${source}`, "content-type": "application/json" },
      body: JSON.stringify({ scope: [SCOPE], delegates: cred.delegates ?? [], lifetime: "3600s" }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as { accessToken?: string; error?: { message?: string } };
    if (!res.ok || !json.accessToken) {
      throw new Error(`Could not act as the read-only service account (${res.status}): ${json.error?.message ?? ""}`);
    }
    const sa = /serviceAccounts\/([^:]+):/.exec(cred.service_account_impersonation_url)?.[1] ?? "service account";
    return { token: json.accessToken, quotaProject: cred.quota_project_id, identity: sa };
  }
  if (cred.type === "service_account") {
    return { token: await tokenFor(cred), identity: cred.client_email };
  }
  if (cred.type === "authorized_user") {
    return { token: await tokenFor(cred), quotaProject: cred.quota_project_id, identity: "your Google sign-in" };
  }
  throw new Error(`Unsupported credentials type in ${file.path}.`);
}

function headers(session: ProdSession): Record<string, string> {
  return {
    authorization: `Bearer ${session.token}`,
    ...(session.quotaProject ? { "x-goog-user-project": session.quotaProject } : {}),
  };
}

export interface ProdDoc {
  path: string;
  fields: RestFields;
}

/**
 * Every document of one top-level collection (not its sub-collections).
 * The ONLY Firestore request this module makes, and it is a GET.
 */
export async function listProdCollection(session: ProdSession, collection: string, projectId = prodProjectId()): Promise<ProdDoc[]> {
  if (!/^[A-Za-z0-9_-]+$/.test(collection)) throw new Error(`Invalid collection id: ${collection}`);
  const out: ProdDoc[] = [];
  let pageToken = "";
  for (let page = 0; page < 200; page += 1) {
    const url = new URL(`${FIRESTORE}/projects/${projectId}/databases/(default)/documents/${collection}`);
    url.searchParams.set("pageSize", "300");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const res = await fetch(url, { method: "GET", headers: headers(session), signal: AbortSignal.timeout(30_000) });
    const json = (await res.json().catch(() => ({}))) as {
      documents?: { name: string; fields?: RestFields }[];
      nextPageToken?: string;
      error?: { message?: string };
    };
    if (!res.ok) throw new Error(`Reading production ${collection} failed (${res.status}): ${json.error?.message ?? ""}`);
    for (const d of json.documents ?? []) out.push({ path: docPathFromName(d.name), fields: d.fields ?? {} });
    if (!json.nextPageToken) return out;
    pageToken = json.nextPageToken;
  }
  throw new Error(`Production ${collection} has more documents than a pull reads.`);
}

const WRITE_PERMISSIONS = ["datastore.entities.create", "datastore.entities.update", "datastore.entities.delete"];

/**
 * Whether these credentials could write production. Informational: the pull
 * never writes there either way, but a read-only identity makes that a fact of
 * IAM rather than of this code. `null` when IAM couldn't be asked.
 */
export async function canWriteProd(session: ProdSession, projectId = prodProjectId()): Promise<boolean | null> {
  try {
    const res = await fetch(`https://cloudresourcemanager.googleapis.com/v1/projects/${projectId}:testIamPermissions`, {
      method: "POST",
      headers: { ...headers(session), "content-type": "application/json" },
      body: JSON.stringify({ permissions: WRITE_PERMISSIONS }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return null;
    const granted = ((await res.json()) as { permissions?: string[] }).permissions ?? [];
    return granted.length > 0;
  } catch {
    return null;
  }
}
