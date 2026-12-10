"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Download, Inbox, Search, ShieldAlert, Trash2, UserRound } from "lucide-react";
import { Badge } from "../../../components/Badge";
import { Button, ButtonLink } from "../../../components/Button";
import { Field, Input } from "../../../components/Input";
import { Modal } from "../../../components/Modal";
import { backendFetch } from "../../../../platform/backend";
import { useAdminAccess } from "../../../../state/adminAccessStore";
import { fmtDateTime, fmtRelative } from "../../analysis/format";
import { Facts, Panel, tableHead, td, th } from "../../analysis/kit";

interface AuthSummary {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  disabled: boolean;
  providers: string[];
  createdAt: string | null;
  lastSignInAt: string | null;
}

interface Erasure {
  id: string;
  targetUid: string | null;
  targetEmail: string | null;
  by: string | null;
  at: number | null;
  errors: string[];
  ordersAnonymized: number;
  paymentsAnonymized: number;
}

async function readError(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { error?: { message?: string } };
    return j.error?.message ?? "Request failed.";
  } catch {
    return "Request failed.";
  }
}

/**
 * Customers → Data requests. GDPR data-subject requests in three steps: find
 * the account, export its data (access / portability, Art. 15 & 20), erase it
 * (Art. 17). Erasure hard-deletes the account, app data and files, and
 * anonymizes the financial records the law makes us keep. Every erasure is
 * written to an append-only log, listed at the bottom.
 */
export function GdprTab() {
  // Export/erase are the "dangerous" capability (T1/T2 only) — never grantable
  // to a plain admin, no matter what level of `legal.gdpr` they hold. Hiding
  // them here matches what the backend would 403 anyway.
  const canDangerous = useAdminAccess((s) => s.can("dangerous"));
  const [query, setQuery] = useState("");
  const [looking, setLooking] = useState(false);
  const [notFound, setNotFound] = useState<string | null>(null);
  const [user, setUser] = useState<AuthSummary | null>(null);
  const [exporting, setExporting] = useState(false);
  const [erasing, setErasing] = useState(false);
  const [erasures, setErasures] = useState<Erasure[] | null>(null);

  const loadErasures = useCallback(async () => {
    try {
      const res = await backendFetch("/admin/users/erasures");
      if (!res.ok) throw new Error(await readError(res));
      setErasures(((await res.json()) as { erasures: Erasure[] }).erasures);
    } catch {
      setErasures([]);
    }
  }, []);
  useEffect(() => {
    void loadErasures();
  }, [loadErasures]);

  const lookup = async () => {
    const q = query.trim();
    if (!q) return;
    setLooking(true);
    setUser(null);
    setNotFound(null);
    try {
      // An address has an @; anything else is taken as an account id.
      const param = q.includes("@") ? `email=${encodeURIComponent(q)}` : `uid=${encodeURIComponent(q)}`;
      const res = await backendFetch(`/admin/users/lookup?${param}`);
      if (res.status === 404) {
        setNotFound(q);
        return;
      }
      if (!res.ok) throw new Error(await readError(res));
      setUser(((await res.json()) as { user: AuthSummary }).user);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lookup failed.");
    } finally {
      setLooking(false);
    }
  };

  const exportData = async () => {
    if (!user) return;
    setExporting(true);
    try {
      const res = await backendFetch(`/admin/users/${encodeURIComponent(user.uid)}/export`);
      if (!res.ok) throw new Error(await readError(res));
      const bundle = await res.json();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `user-${user.uid}-export.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Export downloaded. Send it to the person through a secure channel.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export failed.");
    } finally {
      setExporting(false);
    }
  };

  const onErased = () => {
    setErasing(false);
    setUser(null);
    setQuery("");
    void loadErasures();
  };

  return (
    <div className="space-y-5">
      <Panel bodyClassName="flex flex-wrap items-start gap-4 p-4">
        <div className="min-w-0 flex-1 space-y-1 text-sm text-ink-600">
          <p className="font-semibold text-ink-800">Answer within one month of the request.</p>
          <p>
            Requests usually arrive through the contact form. Find the account, then <strong>export</strong> its data (right of
            access and portability) or <strong>erase</strong> it (right to be forgotten). Erasing anonymizes orders and payments
            instead of deleting them, because accounting law makes us keep them.
          </p>
        </div>
        <ButtonLink href="/admin/customers/inbox?topic=privacy" variant="secondary" size="sm" leftIcon={<Inbox className="size-4" />}>
          Privacy messages
        </ButtonLink>
      </Panel>

      <Panel title="1 · Find the account" description="By the email on the account, or its id.">
        <form
          className="flex flex-wrap items-end gap-2 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void lookup();
          }}
        >
          <Field label="Email or account id" className="min-w-64 flex-1">
            <Input value={query} placeholder="name@example.com" onChange={(e) => setQuery(e.target.value)} />
          </Field>
          <Button type="submit" leftIcon={<Search className="size-4" />} loading={looking} disabled={!query.trim()}>
            Find
          </Button>
        </form>
        {notFound && (
          <p className="border-t border-ink-100 px-4 py-3 text-sm text-ink-600">
            No account for <strong>{notFound}</strong>. If they never signed up, there is nothing to export or erase — tell them so.
          </p>
        )}
      </Panel>

      {user && (
        <Panel
          title={
            <span className="flex items-center gap-2">
              <UserRound className="size-4 text-ink-400" /> {user.email ?? user.uid}
              {user.disabled && <Badge tone="danger">Disabled</Badge>}
            </span>
          }
          description={user.displayName ?? undefined}
          bodyClassName="space-y-5 p-4"
        >
          <Facts
            className="sm:grid-cols-3"
            items={[
              { label: "Account id", value: <span className="font-mono text-xs">{user.uid}</span> },
              { label: "Email verified", value: user.emailVerified ? "Yes" : "No" },
              { label: "Signs in with", value: user.providers.join(", ") || "—" },
              { label: "Created", value: user.createdAt ? new Date(user.createdAt).toLocaleDateString() : "—" },
              { label: "Last sign-in", value: user.lastSignInAt ? fmtRelative(new Date(user.lastSignInAt).getTime()) : "—" },
            ]}
          />

          {canDangerous ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-ink-100 p-4">
                <p className="text-sm font-semibold text-ink-800">2 · Export their data</p>
                <p className="mt-1 text-sm text-ink-500">Everything we hold about them, as one JSON file.</p>
                <Button className="mt-3" variant="secondary" size="sm" leftIcon={<Download className="size-4" />} loading={exporting} onClick={exportData}>
                  Download export
                </Button>
              </div>
              <div className="rounded-2xl border border-danger-200 bg-danger-50/50 p-4">
                <p className="text-sm font-semibold text-danger-800">3 · Erase the account</p>
                <p className="mt-1 text-sm text-danger-700">Deletes the account, books, files and survey answers. Can&apos;t be undone.</p>
                <Button className="mt-3" variant="danger" size="sm" leftIcon={<Trash2 className="size-4" />} onClick={() => setErasing(true)}>
                  Erase…
                </Button>
              </div>
            </div>
          ) : (
            <p className="rounded-xl bg-ink-50 px-3 py-2 text-sm text-ink-600">
              Exporting or erasing an account needs an owner (T1/T2). Ask one to open this page.
            </p>
          )}
        </Panel>
      )}

      <Panel title="Erasure log" description="Every account erased from here: who did it, when, and what was kept anonymized.">
        {erasures === null ? (
          <p className="px-4 py-6 text-sm text-ink-400">Loading…</p>
        ) : erasures.length === 0 ? (
          <p className="px-4 py-6 text-sm text-ink-500">No accounts have been erased yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={tableHead}>
                  <th className={th}>When</th>
                  <th className={th}>Account</th>
                  <th className={th}>By</th>
                  <th className={th}>Anonymized</th>
                  <th className={th}>Result</th>
                </tr>
              </thead>
              <tbody>
                {erasures.map((e) => (
                  <tr key={e.id} className="border-b border-ink-50 last:border-0">
                    <td className={`${td} whitespace-nowrap text-ink-600`}>{fmtDateTime(e.at)}</td>
                    <td className={`${td} max-w-64 truncate text-ink-800`}>{e.targetEmail ?? e.targetUid ?? "—"}</td>
                    <td className={`${td} max-w-48 truncate text-ink-600`}>{e.by ?? "—"}</td>
                    <td className={`${td} whitespace-nowrap text-ink-600`}>
                      {e.ordersAnonymized} orders · {e.paymentsAnonymized} payments
                    </td>
                    <td className={td}>
                      {e.errors.length ? (
                        <Badge tone="danger" title={e.errors.join("\n")}>
                          {e.errors.length} issue{e.errors.length === 1 ? "" : "s"}
                        </Badge>
                      ) : (
                        <Badge tone="success">Complete</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {user && <EraseDialog user={user} open={erasing} onClose={() => setErasing(false)} onDone={onErased} />}
    </div>
  );
}

/** A typed confirmation before an irreversible erase. */
function EraseDialog({ user, open, onClose, onDone }: { user: AuthSummary; open: boolean; onClose: () => void; onDone: () => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setTyped("");
  }, [open]);
  const target = user.email ?? user.uid;
  const ready = typed.trim().toLowerCase() === target.toLowerCase();

  const erase = async () => {
    setBusy(true);
    try {
      const res = await backendFetch(`/admin/users/${encodeURIComponent(user.uid)}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await readError(res));
      const result = (await res.json()) as {
        errors: string[];
        ordersAnonymized: number;
        paymentsAnonymized: number;
        surveyResponsesDeleted?: number;
      };
      if (result.errors.length > 0) {
        toast.error(`Erased with issues: ${result.errors.join("; ")}`);
      } else {
        // Survey answers are DELETED rather than anonymized, and the wording says so:
        // whoever runs an erasure may have to state what happened to what.
        const surveys = result.surveyResponsesDeleted ? `, deleted ${result.surveyResponsesDeleted} survey answer(s)` : "";
        toast.success(`Account erased. Anonymized ${result.ordersAnonymized} order(s), ${result.paymentsAnonymized} payment(s)${surveys}.`);
      }
      onDone();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erasure failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Erase this account?"
      size="max-w-md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" disabled={!ready} loading={busy} onClick={erase} leftIcon={<ShieldAlert className="size-4" />}>
            Erase permanently
          </Button>
        </>
      }
    >
      <p className="text-sm text-ink-600">
        The account, every book, all stored files and survey answers are deleted. Orders and payments are kept, anonymized. This
        can&apos;t be undone — export first if they asked for a copy.
      </p>
      <Field className="mt-4" label={`Type ${target} to confirm`}>
        <Input value={typed} placeholder={target} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </Field>
    </Modal>
  );
}
