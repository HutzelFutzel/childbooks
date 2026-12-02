"use client";

import { useAppConfigStore } from "../../state/appConfigStore";
import { useAuthStore } from "../../state/authStore";
import { AccountDock } from "../layout/AccountDock";

/**
 * The landing page's account control. Signed in, it is the very same dock as
 * in the workspace (help, Sparks, account) so the two never disagree; signed
 * out it is a quiet "Sign in" beside the Studio ribbon. Phones reach all of
 * it from the contents sheet.
 */
export function AccountMenu() {
  const ready = useAuthStore((s) => s.ready);
  const user = useAuthStore((s) => s.user);
  const openAuthDialog = useAuthStore((s) => s.openAuthDialog);
  const sparksEnabled = useAppConfigStore((s) => s.sparks.enabled);
  const signedIn = Boolean(user) && !user?.isAnonymous;

  if (!ready) return <div className="hidden h-9 w-32 animate-pulse rounded-full bg-ink-900/[0.05] sm:block" />;

  if (signedIn) {
    return <AccountDock surface="marketing" sparks={sparksEnabled} className="hidden sm:inline-flex" />;
  }

  return (
    <button
      type="button"
      onClick={() => openAuthDialog()}
      className="hidden items-center rounded-md px-2.5 py-1.5 font-display text-[14px] font-medium text-ink-700 transition-colors hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900 sm:inline-flex"
    >
      Sign in
    </button>
  );
}
