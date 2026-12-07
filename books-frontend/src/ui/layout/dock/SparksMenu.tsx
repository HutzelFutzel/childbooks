"use client";

import Link from "next/link";
import { Plus, Sparkles } from "lucide-react";
import { useSparksStore } from "../../../state/sparksStore";
import { useSparksUiStore } from "../../../state/sparksUiStore";
import { AnimatedNumber } from "../../components/AnimatedNumber";
import { Skeleton } from "../../components/Skeleton";
import { cn } from "../../lib/cn";
import { useImageActionRange } from "../SparkCost";
import { labelFor } from "../SparksBadge";
import { PanelDivider, PanelFoot, PanelTile } from "./panel";

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
function ago(at: number): string {
  const minutes = Math.round((at - Date.now()) / 60_000);
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return relative.format(hours, "hour");
  return relative.format(Math.round(hours / 24), "day");
}

/**
 * Sparks: the balance as the one big figure (violet, the AI currency), what
 * it buys in words people understand — pages — the last few movements, and
 * one way to top up.
 */
export function SparksMenu({ close, compact = false }: { close: () => void; /** Balance and Top up only (inside another card). */ compact?: boolean }) {
  const balance = useSparksStore((s) => s.balance);
  const loading = useSparksStore((s) => s.loading);
  const ledger = useSparksStore((s) => s.ledger);
  const openWallet = useSparksUiStore((s) => s.openWallet);
  const page = useImageActionRange("pageIllustration");

  const perPage = page?.maxSparks ?? 0;
  const pages = perPage > 0 ? Math.floor(balance / perPage) : null;
  const out = !loading && balance <= 0;
  const low = !loading && !out && pages !== null && pages < 1;
  const recent = compact ? [] : ledger.slice(0, 3);

  const reach = loading
    ? null
    : out
      ? "You're out of Sparks. Top up to keep drawing."
      : low
        ? "Not quite enough for another page."
        : pages !== null
          ? `Enough for about ${pages.toLocaleString()} ${pages === 1 ? "page" : "pages"}`
          : "Sparks power the pictures. Words are free.";

  return (
    <div>
      <div className="flex items-center gap-3 px-4 pb-3 pt-4">
        <PanelTile tone="magic">
          <Sparkles />
        </PanelTile>
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline gap-1.5 font-display text-[22px] font-semibold leading-none tracking-[-0.02em] text-ink-900">
            {loading ? <Skeleton className="h-5 w-16" rounded="full" /> : <AnimatedNumber value={balance} className="tabular-nums" />}
            <span className="text-[13px] font-medium tracking-normal text-ink-500">Sparks</span>
          </p>
          {reach && (
            <p className={cn("mt-1 truncate text-[12.5px]", out || low ? "text-accent-700" : "text-ink-500")}>{reach}</p>
          )}
        </div>
      </div>

      {recent.length > 0 && (
        <>
          <PanelDivider />
          <ul className="px-4 py-2.5" aria-label="Recent activity">
            {recent.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 py-1 text-[12.5px]">
                <span className="min-w-0 truncate text-ink-600">
                  {labelFor(e.type, e.reason)}
                  <span className="text-ink-400"> · {ago(e.at)}</span>
                </span>
                <span className={cn("shrink-0 tabular-nums", e.amount >= 0 ? "font-semibold text-magic-700" : "text-ink-500")}>
                  {e.amount >= 0 ? "+" : "−"}
                  {Math.abs(e.amount).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      <PanelFoot className={compact ? "rounded-none border-b" : undefined}>
        <Link href="/account/sparks" onClick={close} className="font-medium transition hover:text-ink-900">
          Wallet and activity
        </Link>
        <button
          type="button"
          onClick={() => {
            close();
            openWallet();
          }}
          className="inline-flex h-8 items-center gap-1 rounded-full bg-magic-500 px-3 font-display text-[13px] font-medium text-white shadow-[0_1px_2px_rgba(20,22,58,0.18)] transition hover:bg-magic-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900"
        >
          <Plus aria-hidden className="size-3.5" />
          Top up
        </button>
      </PanelFoot>
    </div>
  );
}
