"use client";

/**
 * What stands between a finished book and its order when the visitor can't buy
 * yet: a guest needs an account, an email/password account a verified address.
 * Said up front, with the step that unlocks it, instead of a price that never
 * comes ("Please verify your email…") under an address typed for nothing.
 *
 * Verifying happens in the mail client, so the gate checks again on its own
 * when the visitor comes back, and the order form appears in its place.
 */
import { useEffect, useState } from "react";
import { MailCheck, UserRound } from "lucide-react";
import { authErrorMessage, useAuthStore } from "../../state/authStore";
import { Button } from "../components/Button";
import { notify } from "../lib/notify";
import { useCheckoutT } from "../i18n/checkoutT";

export function AccountGate({ access }: { access: "guest" | "unverified" }) {
  const email = useAuthStore((s) => s.user?.email ?? "");
  const openAuthDialog = useAuthStore((s) => s.openAuthDialog);
  const resendVerification = useAuthStore((s) => s.resendVerification);
  const refreshUser = useAuthStore((s) => s.refreshUser);
  const t = useCheckoutT("account");
  const [resending, setResending] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (access !== "unverified") return;
    const tick = () => {
      if (document.visibilityState === "visible") void refreshUser();
    };
    const id = setInterval(tick, 5000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [access, refreshUser]);

  const resend = async () => {
    setResending(true);
    try {
      await resendVerification();
      notify.success(t("sentTitle"), t("sentBody"));
    } catch (err) {
      notify.error(authErrorMessage(err));
    } finally {
      setResending(false);
    }
  };

  const check = async () => {
    setChecking(true);
    try {
      await refreshUser();
      if (useAuthStore.getState().accessLevel !== "full") {
        notify.info(t("notYetTitle"), t("notYetBody"));
      }
    } finally {
      setChecking(false);
    }
  };

  const guest = access === "guest";
  const Icon = guest ? UserRound : MailCheck;
  return (
    <section className="mx-auto mt-8 flex max-w-xl flex-col items-center gap-4 rounded-3xl bg-white px-6 py-8 text-center shadow-soft ring-1 ring-ink-900/5">
      <span className="flex size-12 items-center justify-center rounded-full bg-accent-50 text-accent-700 ring-1 ring-accent-200">
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="flex flex-col gap-1.5">
        <h2 className="font-display text-lg font-semibold tracking-tight text-ink-900">
          {guest ? t("guestTitle") : t("unverifiedTitle")}
        </h2>
        <p className="text-sm leading-relaxed text-ink-600 text-pretty">
          {guest
            ? t("guestBody")
            : email
              ? t("unverifiedBodyEmail", { email })
              : t("unverifiedBody")}
        </p>
      </div>
      {guest ? (
        <Button onClick={() => openAuthDialog(t("authPrompt"), { mode: "signup" })}>
          {t("createAccount")}
        </Button>
      ) : (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button onClick={() => void check()} loading={checking}>
            {t("verified")}
          </Button>
          <Button variant="secondary" onClick={() => void resend()} loading={resending}>
            {t("resend")}
          </Button>
        </div>
      )}
    </section>
  );
}
