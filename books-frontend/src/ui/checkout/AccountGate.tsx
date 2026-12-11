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

export function AccountGate({ access }: { access: "guest" | "unverified" }) {
  const email = useAuthStore((s) => s.user?.email ?? "");
  const openAuthDialog = useAuthStore((s) => s.openAuthDialog);
  const resendVerification = useAuthStore((s) => s.resendVerification);
  const refreshUser = useAuthStore((s) => s.refreshUser);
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
      notify.success("Verification email sent", "Check your inbox (and spam folder).");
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
        notify.info("Not verified yet", "Open the link in the email we sent, then try again.");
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
          {guest ? "Create a free account to order" : "Verify your email to order"}
        </h2>
        <p className="text-sm leading-relaxed text-ink-600 text-pretty">
          {guest
            ? "Your book is saved to your account, so you can order it, track it and reorder it later. It only takes a moment."
            : email
              ? `We sent a link to ${email}. Open it, and your order form appears right here.`
              : "Open the link in the email we sent you, and your order form appears right here."}
        </p>
      </div>
      {guest ? (
        <Button onClick={() => openAuthDialog("Create a free account to order your book.", { mode: "signup" })}>
          Create a free account
        </Button>
      ) : (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button onClick={() => void check()} loading={checking}>
            I've verified it
          </Button>
          <Button variant="secondary" onClick={() => void resend()} loading={resending}>
            Send the link again
          </Button>
        </div>
      )}
    </section>
  );
}
