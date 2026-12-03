/**
 * Cloud Secret Manager backend for `secretStore.ts`, over the REST API.
 *
 * Uses the function's own service account through the Admin SDK's application
 * default credential, so nothing secret is needed to bootstrap: the runtime can
 * read secrets the moment IAM allows it (`yarn secrets:bootstrap` grants that).
 * REST instead of `@google-cloud/secret-manager` keeps gRPC out of the bundle.
 *
 * Error messages carry HTTP/Google status text only — never a payload.
 */
import { applicationDefault } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { ensureAdmin } from "./storage";
import type { SecretName } from "./secretRegistry";
import type { SecretBackend, SecretGeneration } from "./secretStore";

const API = "https://secretmanager.googleapis.com/v1";
const TIMEOUT_MS = 10_000;

/** The Firestore doc whose counter tells every instance to reload secrets. */
export const SECRET_GENERATION_DOC = "secretState/meta";

export function currentProjectId(env: Record<string, string | undefined> = process.env): string | null {
  const direct = env.GCLOUD_PROJECT || env.GOOGLE_CLOUD_PROJECT;
  if (direct) return direct;
  try {
    const cfg = env.FIREBASE_CONFIG ? (JSON.parse(env.FIREBASE_CONFIG) as { projectId?: string }) : null;
    return cfg?.projectId ?? null;
  } catch {
    return null;
  }
}

type FetchFn = typeof fetch;

export interface SecretManagerBackendOptions {
  projectId: string;
  /** Returns an OAuth access token with cloud-platform scope. */
  accessToken?: () => Promise<string>;
  fetch?: FetchFn;
}

let tokenCache: { token: string; expiresAt: number } | null = null;

async function defaultAccessToken(): Promise<string> {
  if (tokenCache && tokenCache.expiresAt - 60_000 > Date.now()) return tokenCache.token;
  const t = await applicationDefault().getAccessToken();
  tokenCache = { token: t.access_token, expiresAt: Date.now() + t.expires_in * 1000 };
  return t.access_token;
}

class SecretManagerError extends Error {
  constructor(
    readonly httpStatus: number,
    readonly googleStatus: string,
    message: string,
  ) {
    super(message);
  }
}

function versionId(resourceName: string | undefined): string {
  return (resourceName ?? "").split("/").pop() ?? "";
}

export function createSecretManagerBackend(opts: SecretManagerBackendOptions): SecretBackend {
  const doFetch: FetchFn = opts.fetch ?? fetch;
  const token = opts.accessToken ?? defaultAccessToken;
  const secretPath = (name: SecretName) => `projects/${opts.projectId}/secrets/${name}`;

  async function call(method: string, path: string, body?: unknown): Promise<unknown> {
    const res = await doFetch(`${API}/${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await token()}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const json = (await res.json().catch(() => ({}))) as {
      error?: { status?: string; message?: string };
    };
    if (!res.ok) {
      const status = json.error?.status ?? "";
      // Google's error text names the resource and the problem; it never echoes payloads.
      const detail = (json.error?.message ?? res.statusText).slice(0, 200);
      const hint =
        res.status === 403
          ? " — the function's service account lacks access; run `yarn secrets:bootstrap`."
          : "";
      throw new SecretManagerError(res.status, status, `Secret Manager ${res.status} ${status}: ${detail}${hint}`);
    }
    return json;
  }

  function decode(json: unknown): string {
    const data = (json as { payload?: { data?: string } }).payload?.data ?? "";
    return Buffer.from(data, "base64").toString("utf8");
  }

  async function newestEnabled(name: SecretName): Promise<string | null> {
    const json = (await call(
      "GET",
      `${secretPath(name)}/versions?filter=${encodeURIComponent("state:ENABLED")}&pageSize=25`,
    )) as { versions?: Array<{ name?: string }> };
    const ids = (json.versions ?? [])
      .map((v) => versionId(v.name))
      .filter((v) => /^\d+$/.test(v))
      .sort((a, b) => Number(b) - Number(a));
    return ids[0] ?? null;
  }

  const backend: SecretBackend = {
    async access(name) {
      try {
        const json = (await call("GET", `${secretPath(name)}/versions/latest:access`)) as { name?: string };
        return { value: decode(json), version: versionId(json.name) };
      } catch (err) {
        if (err instanceof SecretManagerError && err.httpStatus === 404) return null;
        // `latest` is disabled/destroyed → serve the newest version that's still enabled.
        if (err instanceof SecretManagerError && err.googleStatus === "FAILED_PRECONDITION") {
          const id = await newestEnabled(name);
          if (!id) return null;
          const value = await backend.accessVersion(name, id);
          return value === null ? null : { value, version: id };
        }
        throw err;
      }
    },

    async accessVersion(name, version) {
      if (!/^\d+$/.test(version)) return null;
      try {
        return decode(await call("GET", `${secretPath(name)}/versions/${version}:access`));
      } catch (err) {
        if (err instanceof SecretManagerError && (err.httpStatus === 404 || err.googleStatus === "FAILED_PRECONDITION")) {
          return null;
        }
        throw err;
      }
    },

    async addVersion(name, value) {
      const payload = { payload: { data: Buffer.from(value, "utf8").toString("base64") } };
      try {
        const json = (await call("POST", `${secretPath(name)}:addVersion`, payload)) as { name?: string };
        return { version: versionId(json.name) };
      } catch (err) {
        if (!(err instanceof SecretManagerError && err.httpStatus === 404)) throw err;
        // The secret itself doesn't exist yet. Creating it needs more than the
        // runtime normally has; `yarn secrets:bootstrap` pre-creates every secret.
        await call("POST", `projects/${opts.projectId}/secrets?secretId=${name}`, {
          replication: { automatic: {} },
        });
        const json = (await call("POST", `${secretPath(name)}:addVersion`, payload)) as { name?: string };
        return { version: versionId(json.name) };
      }
    },
  };
  return backend;
}

/** The Firestore counter every instance polls to notice a saved secret. */
export function firestoreSecretGeneration(): SecretGeneration {
  return {
    async read() {
      ensureAdmin();
      const snap = await getFirestore().doc(SECRET_GENERATION_DOC).get();
      const g = snap.exists ? snap.data()?.generation : 0;
      return typeof g === "number" ? g : 0;
    },
    async bump() {
      ensureAdmin();
      await getFirestore()
        .doc(SECRET_GENERATION_DOC)
        .set({ generation: FieldValue.increment(1), updatedAt: Date.now() }, { merge: true });
    },
  };
}
