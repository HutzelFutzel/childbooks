"use client";

import { cn } from "../../lib/cn";
import { useAuthStore } from "../../../state/authStore";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { AccountMenu } from "../../layout/dock/AccountMenu";
import { SparksMenu } from "../../layout/dock/SparksMenu";
import { panelSurface } from "../../layout/dock/panel";

/**
 * Account card pinned to the foot of the mobile Table of Contents: the very
 * same account menu and Sparks block as the dock, on the same paper.
 */
export function MobileAccountCard({ onNavigate }: { onNavigate: () => void }) {
  const ready = useAuthStore((s) => s.ready);
  const user = useAuthStore((s) => s.user);
  const accessLevel = useAuthStore((s) => s.accessLevel);
  const openAuthDialog = useAuthStore((s) => s.openAuthDialog);
  const sparksEnabled = useAppConfigStore((s) => s.sparks.enabled);

  const signedIn = ready && Boolean(user) && !user?.isAnonymous;

  return (
    <div className={cn("overflow-hidden", panelSurface, "shadow-soft")}>
      {!ready ? (
        <div className="h-20 animate-pulse bg-ink-900/[0.03]" />
      ) : signedIn ? (
        <AccountMenu close={onNavigate}>
          {sparksEnabled && accessLevel !== "loading" && (
            <div className="border-t border-ink-900/[0.07]">
              <SparksMenu close={onNavigate} compact />
            </div>
          )}
        </AccountMenu>
      ) : (
        <div className="flex items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="font-display text-[15px] font-semibold text-ink-900">
              Have a library already?
            </p>
            <p className="text-xs text-ink-500">Sign in to open your saved books and Sparks.</p>
          </div>
          <button
            type="button"
            onClick={() => {
              onNavigate();
              openAuthDialog(undefined, { mode: "signin" });
            }}
            className="min-h-11 shrink-0 rounded-xl border border-ink-900/15 bg-canvas px-4 font-display text-sm font-semibold text-ink-900 transition hover:bg-ink-900/[0.04] focus-visible:outline-2 focus-visible:outline-ink-900"
          >
            Sign in
          </button>
        </div>
      )}
    </div>
  );
}
