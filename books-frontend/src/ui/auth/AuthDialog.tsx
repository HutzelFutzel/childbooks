import { useEffect, useState } from "react";
import { AlertCircle, BookHeart, LogIn, Sparkles, UserPlus } from "lucide-react";
import {
  authErrorMessage,
  hasPendingReauth,
  useAuthStore,
  type AuthDialogOutcome,
  type SignupConsent,
} from "../../state/authStore";
import { useAppConfigStore } from "../../state/appConfigStore";
import { Button } from "../components/Button";
import { Field, Input } from "../components/Input";
import { Modal } from "../components/Modal";
import { legalHref, liveLegalLinkByRole } from "../../core/config/legal";
import { PasswordStrength, scorePassword } from "./PasswordStrength";
import { notify } from "../lib/notify";

type Mode = "signin" | "signup";

/** Official multicolor Google "G" mark for the sign-in button. */
function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 18 18" aria-hidden="true" focusable="false">
      <path
        fill="#4285F4"
        d="M17.64 9.2045c0-.6381-.0573-1.2518-.1636-1.8409H9v3.4818h4.8436c-.2086 1.125-.8427 2.0782-1.7959 2.7164v2.2582h2.9087c1.7018-1.5668 2.6836-3.874 2.6836-6.6155z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.4673-.806 5.9564-2.1805l-2.9087-2.2582c-.8059.54-1.8368.859-3.0477.859-2.344 0-4.3282-1.5831-5.036-3.7104H.9573v2.3318C2.4382 15.9832 5.4818 18 9 18z"
      />
      <path
        fill="#FBBC05"
        d="M3.964 10.71c-.18-.54-.2823-1.1168-.2823-1.71s.1023-1.17.2823-1.71V4.9582H.9573C.3477 6.1732 0 7.5477 0 9s.3477 2.8268.9573 4.0418L3.964 10.71z"
      />
      <path
        fill="#EA4335"
        d="M9 3.5795c1.3214 0 2.5077.4541 3.4405 1.346l2.5813-2.5814C13.4632.8918 11.426 0 9 0 5.4818 0 2.4382 2.0168.9573 4.9582L3.964 7.29C4.6718 5.1627 6.656 3.5795 9 3.5795z"
      />
    </svg>
  );
}

export function AuthDialog() {
  const open = useAuthStore((s) => s.dialogOpen);
  const reason = useAuthStore((s) => s.authDialogReason);
  const forcedMode = useAuthStore((s) => s.authDialogMode);
  const closeAuthDialog = useAuthStore((s) => s.closeAuthDialog);
  const signInEmail = useAuthStore((s) => s.signInEmail);
  const signUpEmail = useAuthStore((s) => s.signUpEmail);
  const signInGoogle = useAuthStore((s) => s.signInGoogle);
  const isGuest = useAuthStore((s) => s.accessLevel === "guest");
  const sparks = useAppConfigStore((s) => s.sparks);
  const legal = useAppConfigStore((s) => s.legal);

  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [busy, setBusy] = useState<null | "email" | "google">(null);
  const [error, setError] = useState<string | null>(null);

  const termsLink = liveLegalLinkByRole(legal, "terms");
  const privacyLink = liveLegalLinkByRole(legal, "privacy");
  const consent = (): SignupConsent => ({
    marketingOptIn,
    termsVersion: termsLink?.version,
    privacyVersion: privacyLink?.version,
  });

  // Guests are here to UPGRADE (keep their drafts + earn the ladder bonuses),
  // so open on "create account"; everyone else most likely wants to sign in.
  useEffect(() => {
    if (open) {
      // A session-ended re-auth forces "sign in": by the time it opens, a dead
      // account may already have been swapped for a fresh guest, which would
      // otherwise default to the signup pitch.
      setMode(forcedMode ?? (isGuest ? "signup" : "signin"));
      setError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const signupBonus = sparks.enabled ? sparks.grants.signupBonusSparks : 0;
  const verifyBonus = sparks.enabled ? sparks.grants.verifyBonusSparks : 0;

  const close = (outcome: AuthDialogOutcome = "dismissed") => {
    setError(null);
    closeAuthDialog(outcome);
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
  };

  const run = async (kind: "email" | "google", fn: () => Promise<void>) => {
    setError(null);
    setBusy(kind);
    try {
      await fn();
      // Capture before `close()` clears it, so a session-expired re-auth gets
      // a distinct "you can pick up where you left off" confirmation instead of
      // silently vanishing like a normal sign-in.
      const resumed = Boolean(reason);
      // A request may be parked waiting on this sign-in; it resumes by itself,
      // so the user has nothing to retry.
      const autoResume = hasPendingReauth();
      close("signedIn");
      if (autoResume) notify.success("You're signed in again", "Picking up where you left off.");
      else if (resumed) notify.success("You're signed in again", "Go ahead and retry what you were doing.");
    } catch (err) {
      const code = (err as { code?: string })?.code ?? "";
      // Trying to sign up with an existing email → guide them to sign in.
      if (
        mode === "signup" &&
        (code === "auth/email-already-in-use" ||
          code === "auth/account-exists-with-different-credential")
      ) {
        setMode("signin");
      }
      setError(authErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const submitEmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === "signup" && scorePassword(password) === 0) {
      setError("Password should be at least 6 characters.");
      return;
    }
    void run("email", () =>
      mode === "signin" ? signInEmail(email, password) : signUpEmail(email, password, consent()),
    );
  };

  // Only forward consent for new-account contexts (signup, or a guest upgrading);
  // an existing user signing in with Google must not have prefs re-recorded.
  const googleConsent = () => (mode === "signup" || isGuest ? consent() : undefined);

  return (
    <Modal
      open={open}
      onClose={() => close()}
      title={mode === "signin" ? "Sign in" : isGuest ? "Keep your storybook" : "Create account"}
      size="max-w-md"
    >
      {/* The upgrade pitch: guests aren't "signing up", they're keeping the
          book they already made — and pocketing the ladder bonuses. */}
      {mode === "signup" && isGuest && (
        <div className="mb-4 space-y-1.5 rounded-2xl bg-brand-50 px-4 py-3 text-sm text-ink-700">
          <p className="flex items-center gap-2">
            <BookHeart className="size-4 shrink-0 text-brand-600" />
            Your storybook and Sparks come with you — nothing is lost.
          </p>
          {signupBonus > 0 && (
            <p className="flex items-center gap-2">
              <Sparkles className="size-4 shrink-0 text-magic-500" />
              <span>
                Get <span className="font-semibold text-brand-700">+{signupBonus} ✦</span> instantly
                {verifyBonus > 0 && <> — and +{verifyBonus} ✦ more when you verify your email</>}.
              </span>
            </p>
          )}
        </div>
      )}

      {!error && reason && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{reason}</span>
        </div>
      )}

      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={submitEmail} className="space-y-4">
        <Field label="Email">
          <Input
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (error) setError(null);
            }}
            placeholder="you@example.com"
            autoComplete="email"
            required
          />
        </Field>
        <Field label="Password">
          <Input
            type="password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (error) setError(null);
            }}
            placeholder="••••••••"
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            required
          />
          {mode === "signup" && <PasswordStrength password={password} />}
        </Field>

        {mode === "signup" && (
          <label className="flex cursor-pointer items-start gap-2.5 text-xs text-ink-600">
            <input
              type="checkbox"
              checked={marketingOptIn}
              onChange={(e) => setMarketingOptIn(e.target.checked)}
              className="mt-0.5 size-4 rounded border-ink-300 text-brand-600 focus:ring-brand-400"
            />
            <span>
              Send me occasional product news and tips. You can unsubscribe anytime. (Optional)
            </span>
          </label>
        )}

        <Button
          type="submit"
          className="w-full"
          loading={busy === "email"}
          leftIcon={mode === "signin" ? <LogIn className="size-4" /> : <UserPlus className="size-4" />}
        >
          {mode === "signin" ? "Sign in" : "Create free account"}
        </Button>
      </form>

      <div className="my-4 flex items-center gap-3 text-xs text-ink-400">
        <span className="h-px flex-1 bg-ink-200" /> or <span className="h-px flex-1 bg-ink-200" />
      </div>

      <div className="space-y-2">
        <Button
          variant="secondary"
          className="w-full"
          loading={busy === "google"}
          leftIcon={<GoogleIcon className="size-4" />}
          onClick={() => void run("google", () => signInGoogle(googleConsent()))}
        >
          Continue with Google
        </Button>
      </div>

      {mode === "signup" && (termsLink || privacyLink) && (
        <p className="mt-4 text-center text-[11px] leading-relaxed text-ink-400">
          By creating an account, you agree to our{" "}
          {termsLink && (
            <a href={legalHref(legal, termsLink)} target="_blank" rel="noreferrer" className="underline hover:text-ink-600">
              {termsLink.label}
            </a>
          )}
          {termsLink && privacyLink && " and "}
          {privacyLink && (
            <a href={legalHref(legal, privacyLink)} target="_blank" rel="noreferrer" className="underline hover:text-ink-600">
              {privacyLink.label}
            </a>
          )}
          .
        </p>
      )}

      <p className="mt-4 text-center text-sm text-ink-500">
        {mode === "signin" ? "Don't have an account?" : "Already have an account?"}{" "}
        <button
          type="button"
          className="font-medium text-brand-600 hover:underline"
          onClick={() => switchMode(mode === "signin" ? "signup" : "signin")}
        >
          {mode === "signin" ? "Create one" : "Sign in"}
        </button>
      </p>
    </Modal>
  );
}
