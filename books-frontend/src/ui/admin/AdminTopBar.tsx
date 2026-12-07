"use client";

/**
 * The admin's own top bar — a tool, not the storefront: product mark, global
 * search, the billing environment, a way back to the app, and the account.
 *
 * When billing runs in Sandbox (test payments, test prints) a full-width strip
 * sits above everything, on every page: this is the riskiest switch in the
 * app and must be impossible to lose track of.
 */
import { useEffect } from "react";
import Link from "next/link";
import { ArrowUpRight, FlaskConical, Menu, Search } from "lucide-react";
import { AccountDock } from "@/ui/layout/AccountDock";
import { useAdminHealth } from "@/state/adminHealthStore";
import { cn } from "../lib/cn";
import { searchKeyLabel } from "./adminShortcuts";

export function SandboxStrip({ systemHref }: { systemHref: string }) {
  const runtime = useAdminHealth((s) => s.runtime);
  const loadRuntime = useAdminHealth((s) => s.loadRuntime);
  useEffect(() => {
    if (!runtime) void loadRuntime();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!runtime || runtime.env === "live") return null;
  return (
    <div className="flex h-7 shrink-0 items-center justify-center gap-2 bg-info-600 px-4 text-xs font-medium text-white">
      <FlaskConical className="size-3.5" />
      <span>Sandbox mode — payments and print orders are test-only.</span>
      <Link href={systemHref} className="underline decoration-white/50 underline-offset-2 hover:decoration-white">
        Manage
      </Link>
    </div>
  );
}

export function AdminTopBar({
  showSearch,
  onSearch,
  onMenu,
}: {
  showSearch: boolean;
  onSearch: () => void;
  onMenu: () => void;
}) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-ink-200/70 bg-white px-3 sm:px-4">
      <button
        type="button"
        onClick={onMenu}
        aria-label="Open admin navigation"
        className="rounded-md p-1.5 text-ink-500 hover:bg-ink-100 hover:text-ink-800 lg:hidden"
      >
        <Menu className="size-5" />
      </button>
      <Link href="/admin/home" className="flex shrink-0 items-center gap-2" aria-label="Admin home">
        <span className="flex size-7 items-center justify-center rounded-md bg-ink-900 text-[13px] font-bold text-white">
          A
        </span>
        <span className="hidden text-sm font-semibold text-ink-900 sm:inline">Admin</span>
      </Link>

      <div className="flex min-w-0 flex-1 justify-center">
        {showSearch && (
          <button
            type="button"
            onClick={onSearch}
            className={cn(
              "flex h-8 w-full max-w-md items-center gap-2 rounded-md bg-ink-100/70 px-3 text-[13px] text-ink-400 transition",
              "hover:bg-ink-100 hover:text-ink-600",
            )}
          >
            <Search className="size-3.5 shrink-0" />
            <span className="flex-1 truncate text-left">Search pages, settings, actions…</span>
            <kbd className="hidden rounded border border-ink-200 bg-white px-1 text-2xs font-medium text-ink-400 sm:inline">{searchKeyLabel()}</kbd>
          </button>
        )}
      </div>

      <Link
        href="/studio"
        className="hidden shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[13px] text-ink-500 transition hover:bg-ink-100 hover:text-ink-800 md:inline-flex"
      >
        Open app
        <ArrowUpRight className="size-3.5" />
      </Link>
      <AccountDock sparks={false} />
    </header>
  );
}
