"use client";

/**
 * System health → "Pull from production" (develop only).
 *
 * Copies settings and content from the production project into the local
 * emulator, so develop looks and prices like the live shop. Production is only
 * read; personal and financial data is never pulled; live Stripe ids are
 * removed. The local docs a pull overwrites are backed up first and can be
 * restored from this card. See functions/src/devSync/.
 *
 * Renders nothing in a production build, and nothing when the backend doesn't
 * offer the routes (they only exist in the Functions emulator).
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, DownloadCloud, History, RefreshCw } from "lucide-react";
import { backendFetch } from "../../../platform/backend";
import { isDev } from "../../../platform/runtime";
import { Button } from "../../components/Button";
import { Toggle } from "../../components/Toggle";

const BASE = "/admin/dev/prod-sync";

interface GroupInfo {
  id: string;
  label: string;
  description: string;
  defaultOn: boolean;
}

interface Status {
  available: boolean;
  credentialSource: "env" | "prod-reader" | "dev-login" | null;
  groups: GroupInfo[];
  backups: { id: string; createdAt: string; docs: number }[];
}

interface PlannedDoc {
  path: string;
  change: "added" | "changed";
}

interface Preview {
  previewId: string;
  identity: string;
  credentialSource: Status["credentialSource"];
  canWriteProduction: boolean | null;
  groups: { id: string; added: number; changed: number; unchanged: number; localOnly: number; docs: PlannedDoc[] }[];
  liveIdsRemoved: Record<string, number>;
  unclassified: string[];
}

class NotOffered extends Error {}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await backendFetch(path, {
    method: body === undefined ? "GET" : "POST",
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (res.status === 404 && body === undefined) throw new NotOffered();
  if (!res.ok) {
    let message = "Request failed.";
    try {
      message = ((await res.json()) as { error?: { message?: string } }).error?.message ?? message;
    } catch {
      // keep the generic message
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export function DevProdSyncCard() {
  if (!isDev()) return null;
  return <DevProdSyncCardInner />;
}

function DevProdSyncCardInner() {
  const [status, setStatus] = useState<Status | null>(null);
  const [hidden, setHidden] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const s = await call<Status>(BASE);
      setStatus(s);
      setChosen((prev) => (prev.size ? prev : new Set(s.groups.filter((g) => g.defaultOn).map((g) => g.id))));
    } catch (err) {
      if (err instanceof NotOffered) setHidden(true);
      else setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const pending = useMemo(() => {
    if (!preview) return 0;
    return preview.groups.filter((g) => chosen.has(g.id)).reduce((n, g) => n + g.added + g.changed, 0);
  }, [preview, chosen]);

  if (hidden) return null;

  const toggle = (id: string, on: boolean) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const doPreview = () =>
    run("preview", async () => {
      setPreview(await call<Preview>(`${BASE}/preview`, {}));
    });

  const doApply = () =>
    run("apply", async () => {
      if (!preview) return;
      const r = await call<{ written: number; added: number; changed: number; backupId: string | null; rebuilt: string[] }>(
        `${BASE}/apply`,
        { previewId: preview.previewId, groups: [...chosen] },
      );
      setPreview(null);
      setNotice(
        `Pulled ${r.written} doc(s): ${r.added} new, ${r.changed} updated.${
          r.rebuilt.length ? " Plans and products were rebuilt for this environment." : ""
        } Cached settings refresh within a minute.`,
      );
      await load();
    });

  const doRestore = (backupId: string) =>
    run(`restore:${backupId}`, async () => {
      const r = await call<{ restored: number }>(`${BASE}/restore`, { backupId });
      setNotice(`Restored ${r.restored} doc(s) to how they were before that pull.`);
    });

  const credentialNote =
    status?.credentialSource === "prod-reader"
      ? "Reads production as the read-only prod-reader service account."
      : status?.credentialSource === "dev-login"
        ? "Reads production with your own dev sign-in. Run `yarn setup:mcp` to use the read-only account instead."
        : status?.credentialSource === "env"
          ? "Reads production with the credentials in DEV_SYNC_PROD_CREDENTIALS."
          : "No Google credentials found. Run `yarn setup:mcp` first.";

  return (
    <div className="rounded-2xl border border-ink-100 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
            <DownloadCloud className="size-4.5" />
          </span>
          <div>
            <p className="text-sm font-semibold text-ink-800">Pull from production</p>
            <p className="text-xs text-ink-500">
              Develop only. Copies settings and content into the local emulator. Users, orders and payments are never
              copied, and production is never written.
            </p>
          </div>
        </div>
        <Button
          variant={preview ? "secondary" : "primary"}
          size="sm"
          onClick={() => void doPreview()}
          loading={busy === "preview"}
          disabled={!status?.credentialSource || busy !== null}
          leftIcon={busy !== "preview" ? <RefreshCw className="size-4" /> : undefined}
        >
          {preview ? "Compare again" : "Compare with production"}
        </Button>
      </div>

      <p className="mt-3 text-xs text-ink-400">{credentialNote}</p>

      {error ? (
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-danger-50 px-3 py-2 text-sm text-danger-700 ring-1 ring-danger-100">
          <AlertTriangle className="size-4 shrink-0" />
          {error}
        </div>
      ) : null}
      {notice ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-success-700">
          <CheckCircle2 className="size-4 shrink-0" />
          {notice}
        </p>
      ) : null}

      {preview?.canWriteProduction ? (
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-accent-50 px-3 py-2 text-sm text-accent-700 ring-1 ring-accent-100">
          <AlertTriangle className="size-4 shrink-0" />
          {preview.identity} could also write to production. This pull only reads, but a read-only account is safer.
        </div>
      ) : null}

      {status ? (
        <ul className="mt-3 divide-y divide-ink-100">
          {status.groups.map((g) => {
            const p = preview?.groups.find((x) => x.id === g.id);
            return (
              <li key={g.id} className="flex items-start gap-3 py-2.5">
                <Toggle
                  checked={chosen.has(g.id)}
                  onChange={(on) => toggle(g.id, on)}
                  disabled={busy !== null}
                  label={g.label}
                  className="mt-0.5"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-ink-800">{g.label}</p>
                  <p className="text-xs text-ink-500">{g.description}</p>
                  {p ? (
                    <p className="mt-1 text-xs text-ink-600">
                      {p.added + p.changed === 0
                        ? "Already the same as production."
                        : `${p.added} new, ${p.changed} different from production`}
                      {p.unchanged ? ` · ${p.unchanged} unchanged` : ""}
                      {p.localOnly ? ` · ${p.localOnly} only in develop (kept)` : ""}
                    </p>
                  ) : null}
                  {p && p.docs.length > 0 && p.docs.length <= 12 ? (
                    <p className="mt-0.5 truncate font-mono text-xs text-ink-400" title={p.docs.map((d) => d.path).join("\n")}>
                      {p.docs.map((d) => d.path).join(", ")}
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {preview && Object.keys(preview.liveIdsRemoved).length > 0 ? (
        <p className="mt-2 text-xs text-ink-500">
          Live Stripe ids are removed from {Object.keys(preview.liveIdsRemoved).join(", ")}. If develop uses a different
          Stripe sandbox than production, sync the plans to Stripe from the Plans page afterwards.
        </p>
      ) : null}
      {preview && preview.unclassified.length > 0 ? (
        <p className="mt-2 text-xs text-ink-500">
          Not pulled because no group covers them yet: {preview.unclassified.join(", ")}.
        </p>
      ) : null}

      {preview ? (
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => setPreview(null)} disabled={busy !== null}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => void doApply()}
            loading={busy === "apply"}
            disabled={pending === 0 || busy !== null}
            leftIcon={busy !== "apply" ? <DownloadCloud className="size-4" /> : undefined}
          >
            {pending === 0 ? "Nothing to pull" : `Pull ${pending} doc(s) into develop`}
          </Button>
        </div>
      ) : null}

      {status && status.backups.length > 0 ? (
        <div className="mt-4 border-t border-ink-100 pt-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-ink-600">
            <History className="size-3.5" />
            Before earlier pulls
          </p>
          <ul className="mt-1 divide-y divide-ink-100">
            {status.backups.slice(0, 5).map((b) => (
              <li key={b.id} className="flex items-center gap-3 py-1.5 text-sm">
                <span className="flex-1 text-ink-700">
                  {b.createdAt ? new Date(b.createdAt).toLocaleString() : b.id}
                  <span className="text-xs text-ink-400"> · {b.docs} doc(s)</span>
                </span>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => void doRestore(b.id)}
                  loading={busy === `restore:${b.id}`}
                  disabled={busy !== null}
                >
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
