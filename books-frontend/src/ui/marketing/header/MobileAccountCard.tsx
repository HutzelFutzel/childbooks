"use client";

import Link from "next/link";
import { BookOpen, LogOut, Package, Settings, Shield } from "lucide-react";
import { cn } from "../../lib/cn";
import { useAuthStore } from "../../../state/authStore";
import { useAppConfigStore } from "../../../state/appConfigStore";
import { useSparksStore } from "../../../state/sparksStore";
import { useOrdersStore } from "../../../state/ordersStore";
import { MenuHeader, MenuSparksWallet } from "../../components/UserMenu";

const tileClass =
  "flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-medium text-ink-700 transition-colors hover:bg-ink-900/[0.04] hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-ink-900";

/**
 * Endpaper account card pinned to the foot of the mobile Table of Contents.
 * Reuses the identity and Sparks blocks of the desktop `EndpaperMenu` so both
 * surfaces always show the same thing.
 */
export function MobileAccountCard({ onNavigate }: { onNavigate: () => void }) {
  const ready = useAuthStore((s) => s.ready);
  const user = useAuthStore((s) => s.user);
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const accessLevel = useAuthStore((s) => s.accessLevel);
  const openAuthDialog = useAuthStore((s) => s.openAuthDialog);
  const signOutUser = useAuthStore((s) => s.signOutUser);
  const sparksEnabled = useAppConfigStore((s) => s.sparks.enabled);
  const balance = useSparksStore((s) => s.balance);
  const balanceLoading = useSparksStore((s) => s.loading);
  const ordersNeedAttention = useOrdersStore((s) =>
    s.orders.some((o) => o.stage === "onHold" || o.stage === "error"),
  );

  const signedIn = ready && Boolean(user) && !user?.isAnonymous;

  return (
    <div className="overflow-hidden rounded-2xl border border-ink-900/12 bg-white/75 shadow-soft">
      <div aria-hidden className="h-[3px] w-full bg-brand-600" />
      {!ready ? (
        <div className="h-20 animate-pulse bg-ink-900/[0.03]" />
      ) : signedIn ? (
        <>
          <MenuHeader user={user} />
          {sparksEnabled && accessLevel !== "loading" && (
            <MenuSparksWallet
              balance={balance}
              loading={balanceLoading}
              outOf={!balanceLoading && balance <= 0}
              onClose={onNavigate}
            />
          )}
          <div className="grid grid-cols-2 gap-1 p-2">
            <Link href="/studio" onClick={onNavigate} className={tileClass}>
              <BookOpen className="size-4 text-brand-600" /> My library
            </Link>
            <Link href="/account/settings" onClick={onNavigate} className={tileClass}>
              <Settings className="size-4 text-ink-400" /> Settings
            </Link>
            {ordersNeedAttention && (
              <Link href="/account/orders" onClick={onNavigate} className={tileClass}>
                <span className="relative">
                  <Package className="size-4 text-ink-400" />
                  <span className="absolute -right-1 -top-1 size-1.5 rounded-full bg-brand-600 ring-2 ring-white" />
                </span>
                Orders
              </Link>
            )}
            {isAdmin && (
              <Link href="/admin" onClick={onNavigate} className={cn(tileClass, "font-semibold text-ink-900")}>
                <Shield className="size-4 text-ink-700" /> Admin
              </Link>
            )}
            <button
              type="button"
              onClick={() => {
                onNavigate();
                void signOutUser();
              }}
              className={cn(tileClass, "text-left text-ink-600 hover:bg-rose-50 hover:text-rose-600")}
            >
              <LogOut className="size-4" /> Sign out
            </button>
          </div>
        </>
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
              openAuthDialog();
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
