"use client";

/**
 * System health → Secrets & API keys (T1 owners only).
 *
 * Every key the backend uses, with where it comes from (Secret Manager version
 * or the local emulator's .env.local), whether it works, and a way to change,
 * test or roll it back. Values are write-only: nothing typed here is ever shown
 * again, and the backend tests a new value against the provider before saving.
 */

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Undo2,
  XCircle,
} from "lucide-react";
import {
  generateToken,
  reauthenticate,
  reauthMethod,
  useAdminSecrets,
  type SecretGroup,
  type SecretItem,
  type SecretTestResult,
} from "../../../state/adminSecretsStore";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { Field, Input } from "../../components/Input";
import { Modal } from "../../components/Modal";
import { cn } from "../../lib/cn";
import { backendFetch } from "../../../platform/backend";
import { adminConfirm } from "../ConfirmDialog";

const GROUP_LABEL: Record<SecretGroup, string> = {
  ai: "AI providers",
  payments: "Payments (Stripe)",
  print: "Print (Lulu)",
  email: "Email (ZeptoMail)",
  slack: "Slack",
  affiliates: "Affiliates (Rewardful)",
  internal: "Internal tokens",
};
const GROUP_ORDER: SecretGroup[] = ["ai", "payments", "print", "email", "slack", "affiliates", "internal"];

function TestLine({ result }: { result: SecretTestResult | undefined }) {
  if (!result) return null;
  const Icon = result.status === "passed" ? CheckCircle2 : result.status === "failed" ? XCircle : AlertTriangle;
  return (
    <p
      className={cn(
        "mt-1 flex items-center gap-1.5 text-xs",
        result.status === "passed" ? "text-success-700" : result.status === "failed" ? "text-danger-700" : "text-ink-500",
      )}
    >
      <Icon className="size-3.5 shrink-0" />
      {result.message}
    </p>
  );
}

export function SecretsPanel() {
  const mode = useAdminSecrets((s) => s.mode);
  const secrets = useAdminSecrets((s) => s.secrets);
  const audit = useAdminSecrets((s) => s.audit);
  const loading = useAdminSecrets((s) => s.loading);
  const error = useAdminSecrets((s) => s.error);
  const load = useAdminSecrets((s) => s.load);
  const loadAudit = useAdminSecrets((s) => s.loadAudit);
  const [editing, setEditing] = useState<SecretItem | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    void load();
    void loadAudit();
  }, [load, loadAudit]);

  const grouped = useMemo(() => {
    const map = new Map<SecretGroup, SecretItem[]>();
    for (const s of secrets) map.set(s.group, [...(map.get(s.group) ?? []), s]);
    return GROUP_ORDER.filter((g) => map.has(g)).map((g) => ({ group: g, items: map.get(g)! }));
  }, [secrets]);

  const missingRequired = secrets.filter((s) => s.required && !s.set).length;

  return (
    <div id="secrets-card" className="scroll-mt-4 rounded-2xl border border-ink-100 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-ink-50 text-ink-600">
            <KeyRound className="size-4.5" />
          </span>
          <div>
            <p className="text-sm font-semibold text-ink-800">Secrets &amp; API keys</p>
            <p className="text-xs text-ink-500">
              Stored in Google Secret Manager. Values are never shown; a change is tested first and reaches every
              server within about a minute.
              {missingRequired > 0 ? ` ${missingRequired} required key(s) missing.` : ""}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowHistory((v) => !v)}
            leftIcon={<History className="size-4" />}
          >
            History
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void load()}
            loading={loading}
            leftIcon={!loading ? <RefreshCw className="size-4" /> : undefined}
          >
            Reload
          </Button>
        </div>
      </div>

      {mode === "emulator" && (
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-accent-50 px-3 py-2 text-sm text-accent-800 ring-1 ring-accent-100">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          Local emulator: secrets come from <code className="rounded bg-white/60 px-1">functions/.env.local</code> — edit
          that file and restart the emulator. Change and roll back work on the deployed app; Test works here too.
        </div>
      )}

      {error && (
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-danger-50 px-3 py-2 text-sm text-danger-700 ring-1 ring-danger-100">
          <AlertTriangle className="size-4 shrink-0" />
          {error}
        </div>
      )}

      {showHistory && (
        <div className="mt-3 rounded-xl bg-ink-50/60 p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-500">Recent changes</p>
          {audit.length === 0 ? (
            <p className="text-xs text-ink-500">No changes recorded yet.</p>
          ) : (
            <ul className="space-y-1 text-xs text-ink-600">
              {audit.map((a, i) => (
                <li key={`${a.name}-${a.version}-${i}`}>
                  {new Date(a.at).toLocaleString()} · <code>{a.name}</code>{" "}
                  {a.action === "restore" ? `rolled back to v${a.restoredFrom}` : `set to v${a.version}`} by{" "}
                  {a.actorEmail ?? a.actorUid} · fingerprint {a.fingerprint}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="mt-4 space-y-5">
        {grouped.map(({ group, items }) => (
          <div key={group}>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-500">{GROUP_LABEL[group]}</p>
            <ul className="divide-y divide-ink-100 rounded-xl ring-1 ring-ink-100">
              {items.map((s) => (
                <SecretRow key={s.name} secret={s} canEdit={mode === "cloud"} onEdit={() => setEditing(s)} />
              ))}
            </ul>
          </div>
        ))}
      </div>

      <IntegrationSettingsCard />

      {editing && <EditSecretModal secret={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

interface IntegrationSettings {
  zeptomailApiUrl?: string | null;
  revalidateUrl?: string | null;
  anonCleanupMaxAgeDays?: number | null;
  stripeSandboxPublishableKey?: string | null;
  stripeLivePublishableKey?: string | null;
}
interface ResolvedIntegrations {
  zeptomailApiUrl: string;
  revalidateUrl: string;
  anonCleanupMaxAgeDays: number;
  stripeSandboxPublishableKey: string;
  stripeLivePublishableKey: string;
}
interface IntegrationsReply {
  settings: IntegrationSettings;
  resolved: ResolvedIntegrations;
  stripeEnv: "sandbox" | "live";
  /** Settings the active environment needs but lacks: shown as warnings. */
  missing: { field: keyof IntegrationSettings; message: string }[];
}

const EMPTY_FORM = {
  zeptomailApiUrl: "",
  revalidateUrl: "",
  anonCleanupMaxAgeDays: "",
  stripeSandboxPublishableKey: "",
  stripeLivePublishableKey: "",
};

/** Non-secret integration settings (blank = default). Saved to adminSettings/integrations. */
function IntegrationSettingsCard() {
  const [resolved, setResolved] = useState<ResolvedIntegrations | null>(null);
  const [missing, setMissing] = useState<IntegrationsReply["missing"]>([]);
  const [stripeEnv, setStripeEnv] = useState<"sandbox" | "live" | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const apply = (data: IntegrationsReply) => {
    setResolved(data.resolved);
    setMissing(data.missing ?? []);
    setStripeEnv(data.stripeEnv ?? null);
    setForm({
      zeptomailApiUrl: data.settings.zeptomailApiUrl ?? "",
      revalidateUrl: data.settings.revalidateUrl ?? "",
      anonCleanupMaxAgeDays: data.settings.anonCleanupMaxAgeDays ? String(data.settings.anonCleanupMaxAgeDays) : "",
      stripeSandboxPublishableKey: data.settings.stripeSandboxPublishableKey ?? "",
      stripeLivePublishableKey: data.settings.stripeLivePublishableKey ?? "",
    });
  };
  const missingFor = (field: keyof IntegrationSettings) => missing.find((m) => m.field === field);
  const keyHint = (inUse: string | undefined, env: "sandbox" | "live") =>
    inUse
      ? `In use: …${inUse.slice(-6)}${form[env === "live" ? "stripeLivePublishableKey" : "stripeSandboxPublishableKey"] ? "" : " (from env)"}`
      : stripeEnv === env
        ? "Not set: in-app payment is off"
        : "Not set";

  useEffect(() => {
    void (async () => {
      const res = await backendFetch("/admin/integrations");
      if (res.ok) apply(await res.json());
    })();
  }, []);

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const days = form.anonCleanupMaxAgeDays.trim();
      const res = await backendFetch("/admin/integrations", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          zeptomailApiUrl: form.zeptomailApiUrl.trim() || null,
          revalidateUrl: form.revalidateUrl.trim() || null,
          anonCleanupMaxAgeDays: days ? Number(days) : null,
          stripeSandboxPublishableKey: form.stripeSandboxPublishableKey.trim() || null,
          stripeLivePublishableKey: form.stripeLivePublishableKey.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Could not save.");
      apply(data);
      setMessage({ ok: true, text: "Saved — takes effect within a minute." });
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-6 border-t border-ink-100 pt-4">
      <p className="text-sm font-semibold text-ink-800">Integration settings</p>
      <p className="mb-3 text-xs text-ink-500">Not secret. Leave a field blank to use the default shown.</p>
      {missing.length > 0 && (
        <ul role="status" className="mb-3 space-y-1.5">
          {missing.map((m) => (
            <li
              key={m.field}
              className="flex items-start gap-2 rounded-xl bg-accent-50 px-3 py-2 text-xs text-accent-800 ring-1 ring-accent-100"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              {m.message}
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="ZeptoMail API URL" hint={`Default: ${resolved?.zeptomailApiUrl ?? "…"}`} htmlFor="int-zepto">
          <Input
            id="int-zepto"
            value={form.zeptomailApiUrl}
            placeholder="https://api.zeptomail.eu/v1.1/email"
            onChange={(e) => setForm({ ...form, zeptomailApiUrl: e.target.value })}
          />
        </Field>
        <Field
          label="Web app revalidate URL"
          hint={resolved?.revalidateUrl ? `In use: ${resolved.revalidateUrl}` : "Off until PUBLIC_APP_URL or this is set"}
          htmlFor="int-revalidate"
        >
          <Input
            id="int-revalidate"
            value={form.revalidateUrl}
            placeholder="https://…/api/revalidate"
            onChange={(e) => setForm({ ...form, revalidateUrl: e.target.value })}
          />
        </Field>
        <Field
          label="Delete idle guest accounts after (days)"
          hint={`In use: ${resolved?.anonCleanupMaxAgeDays ?? "…"}`}
          htmlFor="int-anon"
        >
          <Input
            id="int-anon"
            inputMode="numeric"
            value={form.anonCleanupMaxAgeDays}
            placeholder="30"
            onChange={(e) => setForm({ ...form, anonCleanupMaxAgeDays: e.target.value })}
          />
        </Field>
        <Field
          label="Stripe sandbox publishable key"
          hint={keyHint(resolved?.stripeSandboxPublishableKey, "sandbox")}
          htmlFor="int-pk-sandbox"
          error={missingFor("stripeSandboxPublishableKey") ? "Needed for in-app payment" : undefined}
        >
          <Input
            id="int-pk-sandbox"
            value={form.stripeSandboxPublishableKey}
            placeholder="pk_test_…"
            spellCheck={false}
            onChange={(e) => setForm({ ...form, stripeSandboxPublishableKey: e.target.value })}
          />
        </Field>
        <Field
          label="Stripe live publishable key"
          hint={keyHint(resolved?.stripeLivePublishableKey, "live")}
          htmlFor="int-pk-live"
          error={missingFor("stripeLivePublishableKey") ? "Needed for in-app payment" : undefined}
        >
          <Input
            id="int-pk-live"
            value={form.stripeLivePublishableKey}
            placeholder="pk_live_…"
            spellCheck={false}
            onChange={(e) => setForm({ ...form, stripeLivePublishableKey: e.target.value })}
          />
        </Field>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Button size="sm" variant="secondary" onClick={() => void save()} loading={busy}>
          Save settings
        </Button>
        {message && (
          <span className={cn("text-xs", message.ok ? "text-success-700" : "text-danger-700")}>{message.text}</span>
        )}
      </div>
    </div>
  );
}

function SecretRow({ secret: s, canEdit, onEdit }: { secret: SecretItem; canEdit: boolean; onEdit: () => void }) {
  const busy = useAdminSecrets((st) => st.busy === s.name);
  const testResult = useAdminSecrets((st) => st.tests[s.name]);
  const test = useAdminSecrets((st) => st.test);
  const restore = useAdminSecrets((st) => st.restore);
  const [notice, setNotice] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);

  const prevVersion = s.version && Number(s.version) > 1 ? String(Number(s.version) - 1) : null;

  const rollBack = async () => {
    if (!prevVersion) return;
    if (!(await adminConfirm({ message: `Serve version ${prevVersion} of ${s.name} again?`, confirmLabel: "Roll back" }))) return;
    const out = await restore(s.name, prevVersion);
    setNeedsReauth(!out.ok && out.reauth === true);
    setNotice(out.message);
  };

  return (
    <li className="px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-ink-800">
            {s.label}
            {s.envSlot && <Badge tone={s.envSlot === "live" ? "danger" : "neutral"}>{s.envSlot}</Badge>}
            {s.set ? (
              <Badge tone="success">
                {s.source === "secret_manager" ? `v${s.version}` : ".env.local"}
                {s.last4 ? ` · …${s.last4}` : ""}
              </Badge>
            ) : (
              <Badge tone={s.required ? "danger" : "neutral"}>{s.required ? "missing" : "not set"}</Badge>
            )}
          </p>
          <p className="text-xs text-ink-500">
            <code className="rounded bg-ink-50 px-1">{s.name}</code> · {s.hint}
          </p>
          {s.error && (
            <p className="mt-1 flex items-center gap-1.5 text-xs text-accent-700">
              <AlertTriangle className="size-3.5 shrink-0" />
              {s.error}
            </p>
          )}
          {s.parity === "env_only" && (
            <p className="mt-1 text-xs text-accent-700">
              Only present as a deploy-time binding — not readable from Secret Manager. Run{" "}
              <code>yarn secrets:bootstrap</code>.
            </p>
          )}
          <TestLine result={testResult} />
          {notice && (
            <p className="mt-1 text-xs text-ink-600">
              {notice}
              {needsReauth && " Use Change → confirm your sign-in, then try again."}
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-1.5">
          {s.testable && s.set && (
            <Button variant="ghost" size="sm" loading={busy} onClick={() => void test(s.name)}>
              Test
            </Button>
          )}
          {canEdit && prevVersion && (
            <Button variant="ghost" size="sm" onClick={() => void rollBack()} leftIcon={<Undo2 className="size-4" />}>
              v{prevVersion}
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={onEdit}
            disabled={!canEdit}
            title={canEdit ? undefined : "Local emulator: edit functions/.env.local and restart. Changing keys here works on the deployed app."}
            leftIcon={<Pencil className="size-4" />}
          >
            {s.set ? "Change" : "Set"}
          </Button>
        </div>
      </div>
    </li>
  );
}

function EditSecretModal({ secret: s, onClose }: { secret: SecretItem; onClose: () => void }) {
  const save = useAdminSecrets((st) => st.save);
  const busy = useAdminSecrets((st) => st.busy === s.name);
  const [value, setValue] = useState("");
  /** A value generated here is shown once so it can be copied to the other side (e.g. a webhook URL). */
  const [generated, setGenerated] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string; test?: SecretTestResult } | null>(null);
  const [reauthStep, setReauthStep] = useState(false);
  const [password, setPassword] = useState("");
  const [reauthBusy, setReauthBusy] = useState(false);
  const method = reauthMethod();

  const submit = async () => {
    setResult(null);
    const out = await save(s.name, value);
    if (out.ok) {
      if (!generated) setValue("");
      setResult({ ok: true, message: out.message });
      return;
    }
    if (out.reauth) {
      setReauthStep(true);
      return;
    }
    setResult({ ok: false, message: out.message, test: out.test });
  };

  const confirmIdentity = async () => {
    setReauthBusy(true);
    try {
      await reauthenticate(password);
      setPassword("");
      setReauthStep(false);
      await submit();
    } catch (err) {
      setResult({ ok: false, message: (err as Error).message || "Couldn't confirm your sign-in." });
    } finally {
      setReauthBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`${s.set ? "Change" : "Set"} ${s.label}`}
      subtitle={<code className="text-xs">{s.name}</code>}
      footer={
        result?.ok ? (
          <Button onClick={onClose}>Done</Button>
        ) : reauthStep ? (
          <Button
            onClick={() => void confirmIdentity()}
            loading={reauthBusy || busy}
            leftIcon={<ShieldCheck className="size-4" />}
            disabled={method === "password" && !password}
          >
            {method === "google" ? "Confirm with Google & save" : "Confirm & save"}
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => void submit()} loading={busy} disabled={!value.trim()}>
              Test &amp; save
            </Button>
          </>
        )
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-ink-600">{s.hint}</p>
        {s.warning && (
          <div className="flex items-start gap-2 rounded-xl bg-accent-50 px-3 py-2 text-sm text-accent-800 ring-1 ring-accent-100">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {s.warning}
          </div>
        )}

        {!result?.ok && !reauthStep && (
          <Field label="New value" hint={s.formatHint ?? "Paste the key exactly as the provider shows it."} htmlFor="secret-value">
            <div className="flex gap-2">
              <Input
                id="secret-value"
                type={generated || revealed ? "text" : "password"}
                className="font-mono"
                autoComplete="off"
                spellCheck={false}
                value={value}
                onChange={(e) => {
                  setGenerated(false);
                  setValue(e.target.value);
                }}
                placeholder={s.set ? "Leave the current value by cancelling" : ""}
              />
              {!generated && (
                <Button
                  variant="secondary"
                  onClick={() => setRevealed((r) => !r)}
                  aria-label={revealed ? "Hide value" : "Show value"}
                  aria-pressed={revealed}
                  title={revealed ? "Hide value" : "Show value"}
                  leftIcon={revealed ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                >
                  {revealed ? "Hide" : "Show"}
                </Button>
              )}
              {s.generatable && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setValue(generateToken());
                    setGenerated(true);
                  }}
                  leftIcon={<Sparkles className="size-4" />}
                >
                  Generate
                </Button>
              )}
            </div>
          </Field>
        )}

        {generated && value && !reauthStep && (
          <p className="text-xs text-ink-500">
            Copy this now if another system needs the same token — it is never shown again after you close this.
          </p>
        )}

        {reauthStep && (
          <div className="space-y-2">
            <p className="text-sm text-ink-700">
              For your security, confirm it's you before a secret is changed (required within 5 minutes of signing
              in).
            </p>
            {method === "password" && (
              <Field label="Your password" htmlFor="secret-reauth-password">
                <Input
                  id="secret-reauth-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>
            )}
          </div>
        )}

        {result && (
          <div
            className={cn(
              "flex items-start gap-2 rounded-xl px-3 py-2 text-sm ring-1",
              result.ok ? "bg-success-50 text-success-800 ring-success-100" : "bg-danger-50 text-danger-700 ring-danger-100",
            )}
          >
            {result.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <XCircle className="mt-0.5 size-4 shrink-0" />}
            {result.message}
          </div>
        )}

        {result?.ok && generated && value && (
          <Field label="Saved token (shown once)" htmlFor="secret-generated">
            <Input id="secret-generated" readOnly value={value} onFocus={(e) => e.currentTarget.select()} />
          </Field>
        )}

        {s.alsoStoredIn === "github_actions" && (
          <p className="text-xs text-ink-500">This token is also stored in GitHub Actions secrets; that copy isn't changed from here.</p>
        )}
        {s.alsoStoredIn === "app_hosting" && (
          <p className="text-xs text-ink-500">The web app reads its own copy when it rolls out; it matches after the next frontend rollout.</p>
        )}
      </div>
    </Modal>
  );
}
