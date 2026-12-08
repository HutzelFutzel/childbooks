import { useEffect, useRef, useState } from "react";
import { AlertCircle, BookHeart, Copy, Eye, EyeOff, LogIn, MailCheck, Smartphone, Sparkles, UserPlus } from "lucide-react";
import {
  hasPendingReauth,
  inAppBrowserName,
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
import { AuthIntl, useAuthErrorText, useAuthT } from "./intl";
import { BookSpread, type SkinHandle } from "./skins/BookSpread";
import { ReaderCard } from "./skins/ReaderCard";
import { GuestBookCover, useGuestBook } from "./skins/GuestBookCover";

type Mode = "signin" | "signup" | "reset";

/**
 * Which look the dialog wears. A guest keeping their book gets the book that
 * opens (concept A); everything else is the reader's card (concept C).
 */
type Skin = "book" | "card";

/** A stable, friendly 6-digit "card number" for an address (cosmetic only). */
function cardNumber(address: string): string {
  if (!address.includes("@")) return "······";
  let h = 2166136261;
  for (let i = 0; i < address.length; i++) h = Math.imul(h ^ address.charCodeAt(i), 16777619);
  return String(100000 + ((h >>> 0) % 900000));
}

/**
 * Callers open the dialog with a PURPOSE key ("drawBook", "saveBook") rather
 * than prose. Those keys used to be printed verbatim in the warning box — the
 * user literally saw "drawBook" — and, because any reason counted as a
 * "session ended" re-auth, a fresh sign-up was greeted with "You're signed in
 * again". Purposes get their own friendly line (`auth.purpose.*`) and never
 * trigger that toast; any other reason is the backend's "your session ended".
 */
const PURPOSES = new Set(["drawBook", "saveBook"]);

/** Bold runs in catalogue strings (`<b>…</b>`). */
const bold = (chunks: React.ReactNode) => <span className="font-semibold">{chunks}</span>;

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
  return (
    <AuthIntl>
      <AuthDialogBody />
    </AuthIntl>
  );
}

function AuthDialogBody() {
  const t = useAuthT();
  const errorText = useAuthErrorText();
  const open = useAuthStore((s) => s.dialogOpen);
  const reason = useAuthStore((s) => s.authDialogReason);
  const forcedMode = useAuthStore((s) => s.authDialogMode);
  const closeAuthDialog = useAuthStore((s) => s.closeAuthDialog);
  const signInEmail = useAuthStore((s) => s.signInEmail);
  const signUpEmail = useAuthStore((s) => s.signUpEmail);
  const signInGoogle = useAuthStore((s) => s.signInGoogle);
  const sendPasswordReset = useAuthStore((s) => s.sendPasswordReset);
  const isGuest = useAuthStore((s) => s.accessLevel === "guest");
  const sparks = useAppConfigStore((s) => s.sparks);
  const legal = useAppConfigStore((s) => s.legal);

  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<null | "email" | "google">(null);
  const [error, setError] = useState<string | null>(null);
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);
  // Read once per mount: the user agent doesn't change.
  const [inApp] = useState(inAppBrowserName);
  // Chosen when the dialog opens or the mode changes, NOT derived live: the
  // moment a guest's account is created they stop being a guest, and the book
  // must stay on screen to play its closing animation.
  const [skin, setSkin] = useState<Skin>("card");
  const skinRef = useRef<SkinHandle>(null);
  // True while the success animation plays: the user is already signed in, so
  // Escape / backdrop must not close the dialog as "dismissed" (that would
  // tell a request waiting on this sign-in to give up).
  const celebrating = useRef(false);
  const guestBook = useGuestBook();
  // Back from Google's page via the browser's Back button, the page can come
  // back from the back/forward cache exactly as it left: spinner and all.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) setBusy(null);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
  const skinFor = (next: Mode): Skin => (next === "signup" && isGuest ? "book" : "card");

  const purpose = reason && PURPOSES.has(reason) ? reason : null;
  /** A real "your session ended" re-auth, as opposed to a purpose key. */
  const isSessionReauth = Boolean(reason) && !purpose;
  const termsLink = liveLegalLinkByRole(legal, "terms");
  const privacyLink = liveLegalLinkByRole(legal, "privacy");
  const consent = (): SignupConsent => ({
    marketingOptIn,
    termsVersion: termsLink?.version,
    privacyVersion: privacyLink?.version,
  });

  // Guests are here to UPGRADE (keep their drafts + earn the ladder bonuses),
  // so open on "create account"; everyone else most likely wants to sign in.
  // A session-ended re-auth forces "sign in": by the time it opens, a dead
  // account may already have been swapped for a fresh guest, which would
  // otherwise default to the signup pitch.
  //
  // Done DURING render (React's "adjust state on prop change" pattern), not in
  // an effect: an effect runs after paint, so the first frame showed the
  // previous mode ("Sign in") and then jumped to "Keep your storybook".
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      const initial = forcedMode ?? (isGuest ? "signup" : "signin");
      setMode(initial);
      setSkin(skinFor(initial));
      setError(null);
      setResetSentTo(null);
    } else {
      // Never keep a typed password around between openings (or across a
      // sign-out on a shared device).
      setPassword("");
      setShowPassword(false);
    }
  }

  const signupBonus = sparks.enabled ? sparks.grants.signupBonusSparks : 0;
  const verifyBonus = sparks.enabled ? sparks.grants.verifyBonusSparks : 0;

  const close = (outcome: AuthDialogOutcome = "dismissed") => {
    if (outcome === "dismissed" && celebrating.current) return;
    setError(null);
    closeAuthDialog(outcome);
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    setSkin(skinFor(next));
    setError(null);
    setResetSentTo(null);
  };

  const run = async (kind: "email" | "google", fn: () => Promise<void>) => {
    setError(null);
    setBusy(kind);
    try {
      await fn();
      // Capture before `close()` clears it, so a session-expired re-auth gets
      // a distinct "you can pick up where you left off" confirmation instead of
      // silently vanishing like a normal sign-in.
      const resumed = isSessionReauth;
      // A request may be parked waiting on this sign-in; it resumes by itself,
      // so the user has nothing to retry.
      const autoResume = hasPendingReauth();
      // The skin's success moment (the book closes / the card is stamped).
      // Under a second, and never allowed to block the close.
      celebrating.current = true;
      try {
        await skinRef.current?.celebrate().catch(() => undefined);
      } finally {
        celebrating.current = false;
      }
      close("signedIn");
      if (autoResume) notify.success(t("toast.signedInAgain"), t("toast.resumed"));
      else if (resumed) notify.success(t("toast.signedInAgain"), t("toast.retry"));
    } catch (err) {
      const code = (err as { code?: string })?.code ?? "";
      // Trying to sign up with an existing email → guide them to sign in.
      if (
        mode === "signup" &&
        (code === "auth/email-already-in-use" ||
          code === "auth/account-exists-with-different-credential")
      ) {
        setMode("signin");
        setSkin("card");
      }
      // Closing the Google window is a choice, not an error.
      if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return;
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const submitEmail = (e: React.FormEvent) => {
    e.preventDefault();
    // Mobile keyboards and autofill love a trailing space; Firebase rejects it
    // as "invalid email".
    const address = email.trim();
    if (mode === "reset") {
      void sendReset(address);
      return;
    }
    if (mode === "signup" && scorePassword(password) === 0) {
      setError(t("errors.weak-password"));
      return;
    }
    void run("email", () =>
      mode === "signin" ? signInEmail(address, password) : signUpEmail(address, password, consent()),
    );
  };

  const sendReset = async (address: string) => {
    setError(null);
    setBusy("email");
    try {
      await sendPasswordReset(address);
      setResetSentTo(address);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? "";
      // Don't reveal whether an account exists for this address.
      if (code === "auth/user-not-found") setResetSentTo(address);
      else setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  // Only forward consent for new-account contexts (signup, or a guest upgrading);
  // an existing user signing in with Google must not have prefs re-recorded.
  const googleConsent = () => (mode === "signup" || isGuest ? consent() : undefined);

  const copyLink = () => {
    void navigator.clipboard
      ?.writeText(window.location.href)
      .then(() => notify.success(t("actions.copied")))
      .catch(() => undefined);
  };

  const title =
    mode === "reset"
      ? t("title.reset")
      : mode === "signin"
        ? t("title.signin")
        : skin === "book"
          ? t("title.keep")
          : t("title.signup");

  // The upgrade pitch: guests aren't "signing up", they're keeping the book
  // they already made — and pocketing the ladder bonuses. On the book it is
  // the inside of the cover.
  const pitch = (
    <div className="space-y-2 lg:space-y-4">
      <p className="hidden font-mono text-xs uppercase tracking-[0.18em] text-brand-700 lg:block">
        {t("book.kicker")}
      </p>
      <p className="hidden font-editorial text-3xl font-semibold leading-tight text-ink-900 lg:block">
        {t("book.headline")}
      </p>
      <p className="flex items-start gap-2 text-ink-700 lg:text-base lg:leading-relaxed">
        <BookHeart className="mt-0.5 size-4 shrink-0 text-brand-600" />
        {t("pitch.keep")}
      </p>
      {signupBonus > 0 && (
        <p className="flex items-start gap-2 text-ink-700 lg:inline-flex lg:rounded-2xl lg:bg-magic-50 lg:px-4 lg:py-3">
          <Sparkles className="mt-0.5 size-4 shrink-0 text-magic-500" />
          <span>
            {t.rich(verifyBonus > 0 ? "pitch.bonusVerify" : "pitch.bonus", {
              signup: signupBonus,
              verify: verifyBonus,
              b: (chunks) => <span className="font-semibold text-magic-700">{chunks}</span>,
            })}
          </span>
        </p>
      )}
    </div>
  );

  const body = (
    <>
      <h2 className="mb-4 pr-8 font-display text-2xl font-semibold text-ink-900">{title}</h2>

      {!error && isSessionReauth && mode !== "reset" && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-accent-200 bg-accent-50 px-3 py-2.5 text-sm text-accent-800">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{t("sessionEnded")}</span>
        </div>
      )}

      {/* Purpose line — skipped for a guest signing up, whose pitch box above
          already says the same thing. */}
      {!error && purpose && skin !== "book" && mode !== "reset" && (
        <p className="mb-4 text-sm text-ink-600">{t(`purpose.${purpose}`)}</p>
      )}

      {mode === "reset" && !resetSentTo && (
        <p className="mb-4 text-sm text-ink-600">
          {t("reset.intro")}
        </p>
      )}

      {mode === "reset" && resetSentTo && (
        <div
          role="status"
          className="mb-4 flex items-start gap-2 rounded-xl border border-success-200 bg-success-50 px-3 py-2.5 text-sm text-success-800"
        >
          <MailCheck className="mt-0.5 size-4 shrink-0" />
          <span>{t.rich("reset.sent", { email: resetSentTo, b: bold })}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 px-3 py-2.5 text-sm text-danger-700"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={submitEmail} className="space-y-4">
        <Field label={t("fields.email")}>
          <Input
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (error) setError(null);
            }}
            placeholder={t("fields.emailPlaceholder")}
            autoComplete="email"
            autoFocus
            required
          />
        </Field>
        {mode !== "reset" && (
          <Field label={t("fields.password")}>
            <div className="relative">
              <Input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="••••••••"
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                minLength={mode === "signup" ? 6 : undefined}
                className="pr-11"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? t("fields.hide") : t("fields.show")}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl2 text-ink-400 transition hover:text-ink-700 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-400"
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            {mode === "signup" && <PasswordStrength password={password} />}
            {mode === "signin" && (
              <div className="mt-1.5 text-right">
                <button
                  type="button"
                  onClick={() => switchMode("reset")}
                  className="text-xs font-medium text-brand-600 hover:underline"
                >
                  {t("actions.forgot")}
                </button>
              </div>
            )}
          </Field>
        )}

        {mode === "signup" && (
          <label className="flex cursor-pointer items-start gap-2.5 text-xs text-ink-600">
            <input
              type="checkbox"
              checked={marketingOptIn}
              onChange={(e) => setMarketingOptIn(e.target.checked)}
              className="mt-0.5 size-4 rounded border-ink-300 text-brand-600 focus:ring-brand-400"
            />
            <span>{t("marketing")}</span>
          </label>
        )}

        <Button
          type="submit"
          className="w-full"
          loading={busy === "email"}
          disabled={busy === "google"}
          leftIcon={
            mode === "signup" ? (
              <UserPlus className="size-4" />
            ) : mode === "reset" ? (
              <MailCheck className="size-4" />
            ) : (
              <LogIn className="size-4" />
            )
          }
        >
          {mode === "signin"
            ? t("actions.signin")
            : mode === "reset"
              ? resetSentTo
                ? t("actions.sendAgain")
                : t("actions.sendReset")
              : t("actions.signup")}
        </Button>
      </form>

      {mode === "reset" ? (
        <p className="mt-4 text-center text-sm text-ink-500">
          <button
            type="button"
            className="font-medium text-brand-600 hover:underline"
            onClick={() => switchMode("signin")}
          >
            {t("actions.backToSignin")}
          </button>
        </p>
      ) : (
        <>
          <div className="my-4 flex items-center gap-3 text-xs text-ink-400">
            <span className="h-px flex-1 bg-ink-200" /> {t("or")} <span className="h-px flex-1 bg-ink-200" />
          </div>

          {inApp ? (
            // Google refuses in-app web views outright, so the button would only
            // fail. Say why and offer the two ways that do work.
            <div className="space-y-2 rounded-xl border border-ink-200 bg-ink-50/60 px-3 py-2.5 text-sm text-ink-700">
              <p className="flex items-start gap-2">
                <Smartphone className="mt-0.5 size-4 shrink-0 text-ink-500" />
                <span>{t("google.inApp", { app: inApp })}</span>
              </p>
              <Button size="sm" variant="secondary" leftIcon={<Copy className="size-3.5" />} onClick={copyLink}>
                {t("actions.copyLink")}
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <Button
                variant="secondary"
                className="w-full"
                loading={busy === "google"}
                disabled={busy === "email"}
                leftIcon={<GoogleIcon className="size-4" />}
                onClick={() => void run("google", () => signInGoogle(googleConsent()))}
              >
                {t("actions.google")}
              </Button>
              {busy === "google" && (
                <p role="status" className="text-center text-xs leading-relaxed text-ink-500">
                  {t("google.waiting")}
                </p>
              )}
            </div>
          )}

          {mode === "signup" && (termsLink || privacyLink) && (
            <p className="mt-4 text-center text-xs leading-relaxed text-ink-400">
              {t.rich("legal.agree", {
                links: () => (
                  <>
                    {termsLink && (
                      <a href={legalHref(legal, termsLink)} target="_blank" rel="noreferrer" className="underline hover:text-ink-600">
                        {termsLink.label}
                      </a>
                    )}
                    {termsLink && privacyLink && ` ${t("legal.and")} `}
                    {privacyLink && (
                      <a href={legalHref(legal, privacyLink)} target="_blank" rel="noreferrer" className="underline hover:text-ink-600">
                        {privacyLink.label}
                      </a>
                    )}
                  </>
                ),
              })}
            </p>
          )}

          <p className="mt-4 text-center text-sm text-ink-500">
            {mode === "signin" ? t("switch.noAccount") : t("switch.haveAccount")}{" "}
            <button
              type="button"
              className="font-medium text-brand-600 hover:underline"
              onClick={() => switchMode(mode === "signin" ? "signup" : "signin")}
            >
              {mode === "signin" ? t("actions.createOne") : t("actions.signin")}
            </button>
          </p>
        </>
      )}
    </>
  );

  return (
    <Modal open={open} onClose={() => close()} title={title} bare size={skin === "book" ? "max-w-[960px]" : "max-w-md"}
      // The open book is inset from the panel (see `BookSpread`): keep Close on its page.
      closeClassName={skin === "book" ? "right-4 top-4 sm:right-7 sm:top-7 lg:right-9 lg:top-9" : undefined}
    >
      {skin === "book" ? (
        <BookSpread
          ref={skinRef}
          cover={<GuestBookCover project={guestBook} fallbackTitle={t("book.untitled")} />}
          pitch={pitch}
        >
          {body}
        </BookSpread>
      ) : (
        <ReaderCard
          ref={skinRef}
          kicker={t("card.kicker")}
          number={cardNumber(email.trim().toLowerCase())}
          stampTop={t("card.stampTop")}
          stampBottom={mode === "signin" ? t("card.welcomeBack") : t("card.welcome")}
        >
          {body}
        </ReaderCard>
      )}
    </Modal>
  );
}
