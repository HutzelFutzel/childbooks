"use client";

import type { User } from "firebase/auth";
import { userLabel } from "../../state/authStore";
import { cn } from "../lib/cn";

/** Up to two initials from a display name, or the first letter of an email. */
function initialsOf(user: User): string {
  const name = user.displayName?.trim();
  if (name) {
    const parts = name.split(/\s+/).filter(Boolean);
    const first = parts[0]?.[0] ?? "";
    const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
    return (first + last).toUpperCase();
  }
  return (userLabel(user)[0] ?? "?").toUpperCase();
}

function memberSince(user: User): number | null {
  const created = user.metadata?.creationTime;
  if (!created) return null;
  const year = new Date(created).getFullYear();
  return Number.isFinite(year) ? year : null;
}

/**
 * The reader's "Ex Libris" plate: the small personal mark that heads the
 * account's table of contents, the way a bookplate heads the inside cover.
 */
export function Bookplate({ user, className }: { user: User; className?: string }) {
  const since = memberSince(user);
  const firstName = user.displayName?.trim().split(/\s+/)[0];

  return (
    <div className={cn("flex items-center gap-4", className)}>
      <div
        data-account-plate
        aria-hidden
        className="relative w-[5.5rem] shrink-0 -rotate-2 rounded-lg bg-white p-1.5 shadow-[0_1px_2px_rgba(20,22,58,0.06),0_12px_28px_-14px_color-mix(in_srgb,var(--color-brand-600)_45%,transparent)] ring-1 ring-[#ece4d6]"
      >
        <div className="flex aspect-[4/5] flex-col items-center justify-center rounded-[5px] border border-brand-300 text-center outline outline-1 -outline-offset-4 outline-brand-200">
          <span className="text-[7.5px] font-semibold tracking-[0.2em] text-brand-700">EX LIBRIS</span>
          <span className="mt-0.5 font-editorial text-2xl leading-none font-bold text-ink-900">{initialsOf(user)}</span>
          {since && <span className="mt-1 font-hand text-[13px] leading-none text-brand-700">since {since}</span>}
        </div>
      </div>
      <div className="min-w-0">
        <p data-account-greeting className="font-hand text-2xl leading-tight text-brand-600">
          {firstName ? `Hello, ${firstName}` : "Hello there"}
        </p>
        <p className="mt-0.5 truncate text-xs text-ink-500">{user.email ?? userLabel(user)}</p>
      </div>
    </div>
  );
}
