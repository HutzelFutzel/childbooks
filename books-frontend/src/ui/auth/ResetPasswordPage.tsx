"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { confirmPasswordReset, verifyPasswordResetCode } from "firebase/auth";
import { AlertCircle, Eye, EyeOff, KeyRound, Loader2 } from "lucide-react";
import { getFirebaseAuth } from "../../lib/firebase";
import { useAuthStore } from "../../state/authStore";
import { Button } from "../components/Button";
import { Field, Input } from "../components/Input";
import { PasswordStrength, scorePassword } from "./PasswordStrength";
import { AuthIntl, useAuthErrorText, useAuthT } from "./intl";

type Phase =
  | { kind: "checking" }
  | { kind: "invalid"; error: unknown }
  | { kind: "ready"; email: string; code: string };

/**
 * Our own landing page for the password-reset email, instead of Firebase's
 * generic hosted one. Checks the one-time code, takes the new password, and
 * signs the user straight in, so "I forgot my password" ends in the studio,
 * not on a second sign-in form.
 */
export function ResetPasswordPage() {
  return (
    <AuthIntl>
      <ResetPasswordBody />
    </AuthIntl>
  );
}

function ResetPasswordBody() {
  const t = useAuthT();
  const errorText = useAuthErrorText();
  const router = useRouter();
  const signInEmail = useAuthStore((s) => s.signInEmail);
  const openAuthDialog = useAuthStore((s) => s.openAuthDialog);
  const [phase, setPhase] = useState<Phase>({ kind: "checking" });
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("oobCode");
    if (!code) {
      setPhase({ kind: "invalid", error: null });
      return;
    }
    verifyPasswordResetCode(getFirebaseAuth(), code)
      .then((email) => setPhase({ kind: "ready", email, code }))
      .catch((err) => setPhase({ kind: "invalid", error: err }));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phase.kind !== "ready") return;
    if (scorePassword(password) === 0) {
      setError(t("errors.weak-password"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await confirmPasswordReset(getFirebaseAuth(), phase.code, password);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
      return;
    }
    try {
      // Same path as the dialog, so a guest's drafts on this device are offered for migration.
      await signInEmail(phase.email, password);
    } catch {
      // The password IS changed; only the automatic sign-in failed. Let the studio ask.
    }
    router.replace("/studio");
  };

  const requestNew = () => {
    router.push("/studio");
    openAuthDialog(undefined, { mode: "signin" });
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-16">
      <div className="w-full max-w-md rounded-3xl bg-white p-7 shadow-lifted sm:p-8">
        <span className="flex size-11 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
          <KeyRound className="size-5" />
        </span>
        <h1 className="mt-4 font-display text-2xl font-bold text-ink-900">{t("page.title")}</h1>

        {phase.kind === "checking" && (
          <p className="mt-4 flex items-center gap-2 text-sm text-ink-500" role="status">
            <Loader2 className="size-4 animate-spin" /> {t("page.checking")}
          </p>
        )}

        {phase.kind === "invalid" && (
          <>
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 px-3 py-2.5 text-sm text-danger-700"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{phase.error ? errorText(phase.error) : t("page.missingCode")}</span>
            </div>
            <Button className="mt-5 w-full" onClick={requestNew}>
              {t("page.requestNew")}
            </Button>
          </>
        )}

        {phase.kind === "ready" && (
          <form onSubmit={submit} className="mt-4 space-y-4">
            <p className="text-sm text-ink-600">
              {t.rich("page.for", {
                email: phase.email,
                b: (chunks) => <span className="font-semibold text-ink-800">{chunks}</span>,
              })}
            </p>
            {/* Lets password managers file the new password under the right account. */}
            <input type="email" value={phase.email} autoComplete="username" readOnly hidden />
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 px-3 py-2.5 text-sm text-danger-700"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            <Field label={t("page.newPassword")}>
              <div className="relative">
                <Input
                  type={show ? "text" : "password"}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  autoComplete="new-password"
                  minLength={6}
                  required
                  autoFocus
                  className="pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  aria-label={show ? t("fields.hide") : t("fields.show")}
                  aria-pressed={show}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-ink-400 hover:text-ink-700"
                >
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              <PasswordStrength password={password} />
            </Field>
            <Button type="submit" className="w-full" loading={busy}>
              {t("page.save")}
            </Button>
          </form>
        )}
      </div>
    </main>
  );
}
