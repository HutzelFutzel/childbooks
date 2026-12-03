/**
 * Client store for the admin Secrets panel (System health → Secrets).
 *
 * Talks to the T1-only `/admin/secrets` routes. The backend never returns a
 * secret value — only whether it's set, where it comes from, its Secret Manager
 * version and a short fingerprint — and a value typed here goes straight to the
 * backend, which tests it against the provider before saving it.
 */
import { create } from "zustand";
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
} from "firebase/auth";
import { backendFetch } from "../platform/backend";
import { getFirebaseAuth } from "../lib/firebase";

export type SecretGroup = "ai" | "payments" | "print" | "email" | "slack" | "affiliates" | "internal";
export type SecretSource = "secret_manager" | "env" | "unset";
export type SecretParity = "match" | "differs" | "env_only" | "secret_manager_only" | "neither" | "not_checked";

export interface SecretItem {
  name: string;
  label: string;
  group: SecretGroup;
  hint: string;
  required: boolean;
  envSlot: "sandbox" | "live" | null;
  formatHint: string | null;
  generatable: boolean;
  testable: boolean;
  warning: string | null;
  alsoStoredIn: "github_actions" | "app_hosting" | null;
  set: boolean;
  source: SecretSource;
  version: string | null;
  fingerprint: string | null;
  last4: string | null;
  parity: SecretParity;
  error: string | null;
  loadedAt: number | null;
}

export interface SecretTestResult {
  status: "passed" | "failed" | "skipped";
  message: string;
}

export interface SecretAuditEntry {
  action: "set" | "restore";
  name: string;
  version: string;
  fingerprint: string;
  test: SecretTestResult["status"];
  actorEmail: string | null;
  actorUid: string;
  at: number;
  restoredFrom?: string;
}

/** Outcome of a write: done, needs a fresh sign-in first, or failed with a message. */
export type SecretWriteOutcome =
  | { ok: true; message: string }
  | { ok: false; reauth: true; message: string }
  | { ok: false; reauth?: false; message: string; test?: SecretTestResult };

interface ApiError {
  error?: { message?: string; code?: string };
  test?: SecretTestResult;
}

async function readError(res: Response): Promise<ApiError> {
  try {
    return (await res.json()) as ApiError;
  } catch {
    return {};
  }
}

/** How the signed-in admin can confirm it's them again: Google popup or password. */
export function reauthMethod(): "google" | "password" | null {
  const user = getFirebaseAuth().currentUser;
  if (!user) return null;
  const providers = user.providerData.map((p) => p.providerId);
  if (providers.includes("google.com")) return "google";
  if (providers.includes("password")) return "password";
  return null;
}

/** Re-authenticate the current user so the next ID token carries a fresh `auth_time`. */
export async function reauthenticate(password?: string): Promise<void> {
  const user = getFirebaseAuth().currentUser;
  if (!user) throw new Error("You're signed out — sign in again.");
  const method = reauthMethod();
  if (method === "google") {
    await reauthenticateWithPopup(user, new GoogleAuthProvider());
  } else if (method === "password") {
    if (!user.email || !password) throw new Error("Enter your password.");
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
  } else {
    throw new Error("This account can't be re-confirmed here — sign out and back in, then retry.");
  }
  await user.getIdToken(true);
}

interface AdminSecretsState {
  mode: "cloud" | "emulator" | null;
  secrets: SecretItem[];
  audit: SecretAuditEntry[];
  loading: boolean;
  error: string | null;
  /** Name of the secret an action is running for. */
  busy: string | null;
  /** Last test result per secret name. */
  tests: Record<string, SecretTestResult>;
  load: () => Promise<void>;
  loadAudit: () => Promise<void>;
  save: (name: string, value: string) => Promise<SecretWriteOutcome>;
  restore: (name: string, version: string) => Promise<SecretWriteOutcome>;
  test: (name: string) => Promise<void>;
}

export const useAdminSecrets = create<AdminSecretsState>((set, get) => ({
  mode: null,
  secrets: [],
  audit: [],
  loading: false,
  error: null,
  busy: null,
  tests: {},

  async load() {
    set({ loading: true, error: null });
    try {
      const res = await backendFetch("/admin/secrets");
      if (!res.ok) throw new Error((await readError(res)).error?.message ?? "Could not load secrets.");
      const data = (await res.json()) as { mode: "cloud" | "emulator"; secrets: SecretItem[] };
      set({ mode: data.mode, secrets: data.secrets, loading: false });
    } catch (err) {
      set({ loading: false, error: (err as Error).message });
    }
  },

  async loadAudit() {
    try {
      const res = await backendFetch("/admin/secrets/audit");
      if (!res.ok) return;
      const data = (await res.json()) as { entries: SecretAuditEntry[] };
      set({ audit: data.entries });
    } catch {
      // The history is informational; the panel works without it.
    }
  },

  async save(name, value) {
    set({ busy: name });
    try {
      const res = await backendFetch(`/admin/secrets/${encodeURIComponent(name)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value }),
      });
      if (!res.ok) {
        const err = await readError(res);
        const message = err.error?.message ?? "Could not save the secret.";
        if (err.error?.code === "reauth_required") return { ok: false, reauth: true, message };
        if (err.test) set({ tests: { ...get().tests, [name]: err.test } });
        return { ok: false, message, test: err.test };
      }
      const data = (await res.json()) as { version: string; test: SecretTestResult };
      set({ tests: { ...get().tests, [name]: data.test } });
      await Promise.all([get().load(), get().loadAudit()]);
      return { ok: true, message: `Saved as version ${data.version}. ${data.test.message}` };
    } catch (err) {
      return { ok: false, message: (err as Error).message };
    } finally {
      set({ busy: null });
    }
  },

  async restore(name, version) {
    set({ busy: name });
    try {
      const res = await backendFetch(`/admin/secrets/${encodeURIComponent(name)}/restore`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version }),
      });
      if (!res.ok) {
        const err = await readError(res);
        const message = err.error?.message ?? "Could not roll back.";
        if (err.error?.code === "reauth_required") return { ok: false, reauth: true, message };
        return { ok: false, message };
      }
      const data = (await res.json()) as { version: string };
      await Promise.all([get().load(), get().loadAudit()]);
      return { ok: true, message: `Rolled back — version ${version} is now served as version ${data.version}.` };
    } catch (err) {
      return { ok: false, message: (err as Error).message };
    } finally {
      set({ busy: null });
    }
  },

  async test(name) {
    set({ busy: name });
    try {
      const res = await backendFetch(`/admin/secrets/${encodeURIComponent(name)}/test`, { method: "POST" });
      const result: SecretTestResult = res.ok
        ? ((await res.json()) as { test: SecretTestResult }).test
        : { status: "failed", message: (await readError(res)).error?.message ?? "Test failed." };
      set({ tests: { ...get().tests, [name]: result } });
    } finally {
      set({ busy: null });
    }
  },
}));

/** A strong random token for secrets that are ours (64 hex chars = 256 bits). */
export function generateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
