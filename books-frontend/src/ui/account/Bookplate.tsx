"use client";

import type { User } from "firebase/auth";
import { userLabel } from "../../state/authStore";
import { cn } from "../lib/cn";

/**
 * The name a bookplate can carry: the first name, or for accounts without a
 * display name the first word of the email's local part ("olivia.k@…" →
 * "Olivia"). Null when nothing readable is left (we never show a lone letter:
 * on a plate it reads as a symbol, not a name).
 */
export function plateName(user: User): string | null {
  const first = user.displayName?.trim().split(/\s+/)[0];
  if (first) return first;
  const local = user.email?.split("@")[0] ?? "";
  const word = local.split(/[._\-+0-9]+/).find((w) => w.length >= 2);
  if (!word) return null;
  return word[0].toUpperCase() + word.slice(1).toLowerCase();
}

function memberSince(user: User): number | null {
  const created = user.metadata?.creationTime;
  if (!created) return null;
  const year = new Date(created).getFullYear();
  return Number.isFinite(year) ? year : null;
}

/**
 * The reader's bookplate, heading the account's table of contents the way a
 * bookplate heads the inside cover: "From the library of", their name, and
 * when they started.
 */
export function Bookplate({ user, className }: { user: User; className?: string }) {
  const since = memberSince(user);
  const name = plateName(user);

  return (
    <div className={cn("max-w-[15rem]", className)}>
      <div
        data-account-plate
        className="-rotate-[1.5deg] rounded-xl bg-white p-1.5 shadow-[0_1px_2px_rgba(20,22,58,0.06),0_14px_30px_-16px_color-mix(in_srgb,var(--color-brand-600)_45%,transparent)] ring-1 ring-[#ece4d6]"
      >
        <div className="rounded-lg border border-brand-300 px-4 py-3.5 text-center outline outline-1 -outline-offset-4 outline-brand-200">
          <p className="text-[9px] font-semibold tracking-[0.22em] text-brand-700 uppercase">
            {name ? "From the library of" : "Ex libris"}
          </p>
          <p className="mt-1 truncate font-editorial text-[1.6rem] leading-tight font-semibold text-ink-900 italic">
            {name ?? "Your stories"}
          </p>
          <svg aria-hidden viewBox="0 0 120 8" className="mx-auto mt-1 h-2 w-24 text-brand-300">
            <path d="M2 4 H48 M72 4 H118" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
            <path d="M54 4 l6 -3 l6 3 l-6 3 z" fill="currentColor" />
          </svg>
          {since && <p className="mt-1 font-hand text-base leading-none text-brand-700">since {since}</p>}
        </div>
      </div>
      <p data-account-greeting className="mt-3 truncate pl-1 text-xs text-ink-500">
        {user.email ?? userLabel(user)}
      </p>
    </div>
  );
}
