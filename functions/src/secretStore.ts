/**
 * Runtime secret store — the ONLY place that reads secret values.
 *
 * Where a value comes from:
 *   • Emulator (`FUNCTIONS_EMULATOR=true`): `process.env` only, i.e.
 *     `functions/.env.local`. Local dev never reaches production secrets.
 *   • Cloud: Secret Manager `…/versions/latest`, cached in memory. If a read
 *     fails the last good value is kept; with no value ever loaded it falls back
 *     to `process.env` (which still holds the deploy-time binding while those
 *     exist, so a missing IAM grant degrades to "old behaviour", not an outage).
 *
 * Freshness: every instance re-checks a tiny Firestore generation counter at
 * most once per {@link DEFAULT_CHECK_MS}; saving a secret from the admin page
 * bumps it, so every instance reloads within about a minute. Independently of
 * that, values are reloaded after {@link DEFAULT_MAX_AGE_MS}. Secret Manager is
 * therefore hit ~once per instance per change — not once per request.
 *
 * Callers use {@link getSecret} (synchronous). The cache is filled before any
 * handler runs: by `attachUser` for HTTP and by `loadRuntimeEnv` for
 * scheduled / task / Firestore-triggered functions.
 *
 * Values never leave this module except through `get()`: errors, status and
 * logs carry only names, versions and short fingerprints.
 */
import { createHash } from "node:crypto";
import { SECRET_NAMES, isSecretName, type SecretName } from "./secretRegistry";
import { createSecretManagerBackend, currentProjectId, firestoreSecretGeneration } from "./secretManager";

export const DEFAULT_CHECK_MS = 60_000;
export const DEFAULT_MAX_AGE_MS = 30 * 60_000;

/** Storage for secret values (Secret Manager in production, a fake in tests). */
export interface SecretBackend {
  /**
   * The newest ENABLED version's value, or null when the secret or any enabled
   * version doesn't exist. Throws on permission/transport errors — the message
   * must never contain a value.
   */
  access(name: SecretName): Promise<{ value: string; version: string } | null>;
  /** A specific version's value, or null when it doesn't exist / isn't enabled. */
  accessVersion(name: SecretName, version: string): Promise<string | null>;
  /** Add a version (creating the secret first if needed). Returns its version id. */
  addVersion(name: SecretName, value: string): Promise<{ version: string }>;
}

/** Cross-instance "a secret changed" signal (a Firestore counter in production). */
export interface SecretGeneration {
  read(): Promise<number>;
  bump(): Promise<void>;
}

export type SecretSource = "secret_manager" | "env" | "unset";

/** env-vs-Secret-Manager comparison, used to prove the switch-over is safe. */
export type SecretParity = "match" | "differs" | "env_only" | "secret_manager_only" | "neither" | "not_checked";

export interface SecretStatus {
  name: SecretName;
  set: boolean;
  source: SecretSource;
  /** Secret Manager version currently served (null when not from Secret Manager). */
  version: string | null;
  /** First 12 hex chars of SHA-256 of the served value — safe to show, enough to compare. */
  fingerprint: string | null;
  /** Last 4 characters of the served value, for recognising which key is in use. */
  last4: string | null;
  parity: SecretParity;
  /** Last Secret Manager error for this name (message only, never a value). */
  error: string | null;
  loadedAt: number | null;
}

export function fingerprint(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex").slice(0, 12);
}

interface Entry {
  value: string | null;
  version: string | null;
  error: string | null;
}

export interface SecretStoreOptions {
  backend: SecretBackend;
  env: Record<string, string | undefined>;
  /** "emulator" reads env only; "cloud" reads Secret Manager first. */
  mode: "emulator" | "cloud";
  generation?: SecretGeneration;
  now?: () => number;
  checkMs?: number;
  maxAgeMs?: number;
  /** Where to report load failures (defaults to console.error). Receives no values. */
  onError?: (message: string) => void;
}

export interface SecretStore {
  /** Make sure the cache is current. Never throws. */
  refresh(opts?: { force?: boolean }): Promise<void>;
  /** The value to use right now ("" when unset). Records that `name` was read. */
  get(name: SecretName): string;
  /** Save a new value (new Secret Manager version) and serve it immediately. */
  set(name: SecretName, value: string): Promise<{ version: string }>;
  /** Re-serve an older version's value as a new version (rollback). */
  restore(name: SecretName, version: string): Promise<{ version: string }>;
  status(): SecretStatus[];
  /** Names `get()` was called for since creation / the last reset (for coverage checks). */
  accessed(): Set<SecretName>;
  resetAccessLog(): void;
  readonly mode: "emulator" | "cloud";
}

function errMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.slice(0, 300);
}

export function createSecretStore(opts: SecretStoreOptions): SecretStore {
  const now = opts.now ?? Date.now;
  const checkMs = opts.checkMs ?? DEFAULT_CHECK_MS;
  const maxAgeMs = opts.maxAgeMs ?? DEFAULT_MAX_AGE_MS;
  const onError = opts.onError ?? ((m: string) => console.error(`[secrets] ${m}`));
  const entries = new Map<SecretName, Entry>();
  const accessed = new Set<SecretName>();
  let loadedAt: number | null = null;
  let loadedGeneration: number | null = null;
  let lastCheckAt = 0;
  let inFlight: Promise<void> | null = null;

  const envValue = (name: SecretName): string => (opts.env[name] ?? "").trim();

  async function loadAll(): Promise<void> {
    await Promise.all(
      SECRET_NAMES.map(async (name) => {
        const prev = entries.get(name);
        try {
          const got = await opts.backend.access(name);
          entries.set(name, {
            value: got ? got.value.trim() || null : null,
            version: got ? got.version : null,
            error: null,
          });
        } catch (err) {
          const message = errMessage(err);
          // Keep serving the last good value; surface the error on the status page.
          entries.set(name, { value: prev?.value ?? null, version: prev?.version ?? null, error: message });
          onError(`could not load ${name}: ${message}`);
        }
      }),
    );
    loadedAt = now();
  }

  async function doRefresh(force: boolean): Promise<void> {
    if (opts.mode === "emulator") return;
    const t = now();
    const stale = loadedAt === null || t - loadedAt >= maxAgeMs;
    if (!force && !stale && t - lastCheckAt < checkMs) return;
    lastCheckAt = t;

    let generation: number | null = loadedGeneration;
    if (opts.generation) {
      try {
        generation = await opts.generation.read();
      } catch (err) {
        onError(`could not read the secret generation: ${errMessage(err)}`);
      }
    }
    if (force || stale || generation !== loadedGeneration) {
      await loadAll();
      loadedGeneration = generation;
    }
  }

  const store: SecretStore = {
    mode: opts.mode,

    refresh(refreshOpts) {
      const force = Boolean(refreshOpts?.force);
      if (inFlight && !force) return inFlight;
      const run = doRefresh(force)
        .catch((err) => onError(`refresh failed: ${errMessage(err)}`))
        .finally(() => {
          if (inFlight === run) inFlight = null;
        });
      inFlight = run;
      return run;
    },

    get(name) {
      if (!isSecretName(name)) throw new Error(`Unknown secret "${String(name)}".`);
      accessed.add(name);
      if (opts.mode === "emulator") return envValue(name);
      return entries.get(name)?.value || envValue(name);
    },

    async set(name, value) {
      if (opts.mode === "emulator") {
        throw new Error("Secrets can't be changed under the emulator — edit functions/.env.local instead.");
      }
      const clean = value.trim();
      const { version } = await opts.backend.addVersion(name, clean);
      entries.set(name, { value: clean, version, error: null });
      if (opts.generation) {
        try {
          await opts.generation.bump();
        } catch (err) {
          onError(`saved ${name} but could not notify other instances: ${errMessage(err)}`);
        }
      }
      return { version };
    },

    async restore(name, version) {
      const value = await opts.backend.accessVersion(name, version);
      if (value === null) throw new Error(`Version ${version} of ${name} doesn't exist or is disabled.`);
      return store.set(name, value);
    },

    status() {
      return SECRET_NAMES.map((name): SecretStatus => {
        const entry = entries.get(name);
        const env = envValue(name);
        const sm = entry?.value ?? "";
        const served = opts.mode === "emulator" ? env : sm || env;
        const source: SecretSource =
          opts.mode === "emulator" ? (env ? "env" : "unset") : sm ? "secret_manager" : env ? "env" : "unset";
        let parity: SecretParity = "not_checked";
        if (opts.mode === "cloud" && loadedAt !== null) {
          parity =
            sm && env
              ? fingerprint(sm) === fingerprint(env)
                ? "match"
                : "differs"
              : env
                ? "env_only"
                : sm
                  ? "secret_manager_only"
                  : "neither";
        }
        return {
          name,
          set: Boolean(served),
          source,
          version: source === "secret_manager" ? (entry?.version ?? null) : null,
          fingerprint: served ? fingerprint(served) : null,
          last4: served.length >= 12 ? served.slice(-4) : null,
          parity,
          error: entry?.error ?? null,
          loadedAt,
        };
      });
    },

    accessed() {
      return new Set(accessed);
    },

    resetAccessLog() {
      accessed.clear();
    },
  };
  return store;
}

// ── Process-wide instance ───────────────────────────────────────────────────

let active: SecretStore | null = null;

/** The store this process uses unless a test swapped one in. */
export function createDefaultSecretStore(env: Record<string, string | undefined> = process.env): SecretStore {
  const projectId = currentProjectId(env);
  const cloud = env.FUNCTIONS_EMULATOR !== "true" && Boolean(projectId);
  if (!cloud || !projectId) {
    return createSecretStore({
      mode: "emulator",
      env,
      backend: {
        access: async () => null,
        accessVersion: async () => null,
        addVersion: async () => {
          throw new Error("Secrets can't be changed outside the cloud runtime.");
        },
      },
    });
  }
  return createSecretStore({
    mode: "cloud",
    env,
    backend: createSecretManagerBackend({ projectId }),
    generation: firestoreSecretGeneration(),
  });
}

/** Swap in a store (tests), or `null` to go back to the default. */
export function setSecretStore(store: SecretStore | null): void {
  active = store;
}

export function secretStore(): SecretStore {
  if (!active) active = createDefaultSecretStore();
  return active;
}

/** The current value of a secret ("" when unset). */
export function getSecret(name: SecretName): string {
  return secretStore().get(name);
}

/** Fill / refresh the cache. Never throws. Call before handlers run. */
export function loadSecrets(): Promise<void> {
  return secretStore().refresh();
}
