"use client";

import { useEffect, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { useAppConfigStore } from "../../state/appConfigStore";
import { useAuthStore } from "../../state/authStore";
import { useSparksStore } from "../../state/sparksStore";
import { usePageSparkEstimate } from "./SparkCost";

const SHOWN_KEY = "sparksWelcomeShown";

/**
 * A guest's first Sparks, said once in a slim strip under the app bar. Not a
 * dialog: nothing should stand between someone and their first book.
 */
export function SparksWelcome() {
  const accessLevel = useAuthStore((s) => s.accessLevel);
  const balance = useSparksStore((s) => s.balance);
  const loading = useSparksStore((s) => s.loading);
  const enabled = useAppConfigStore((s) => s.sparks.enabled);
  const perPage = usePageSparkEstimate();
  const [fresh, setFresh] = useState(() => {
    try {
      return !localStorage.getItem(SHOWN_KEY);
    } catch {
      return false; // storage unavailable: skip rather than repeat on every visit
    }
  });

  const show = fresh && enabled && accessLevel === "guest" && !loading && balance > 0;
  useEffect(() => {
    if (!show) return;
    try {
      localStorage.setItem(SHOWN_KEY, "1");
    } catch {
      /* shown for this visit only */
    }
  }, [show]);

  if (!show) return null;
  const pages = perPage > 0 ? Math.floor(balance / perPage) : 0;

  return (
    <div role="status" className="flex items-center justify-center gap-2 border-b border-magic-300/50 bg-magic-100 py-1 pl-4 pr-1 text-sm text-magic-700">
      <Sparkles aria-hidden className="size-4 shrink-0" />
      <p className="min-w-0">
        You have <span className="font-semibold">{balance.toLocaleString()} free Sparks</span> to draw pictures with
        {pages > 0 && <>, enough for about {pages.toLocaleString()} {pages === 1 ? "page" : "pages"}</>}.
      </p>
      <button
        type="button"
        onClick={() => setFresh(false)}
        aria-label="Dismiss"
        className="flex size-9 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-full transition hover:bg-white/60 focus-visible:outline-2 focus-visible:outline-magic-700"
      >
        <X aria-hidden className="size-4" />
      </button>
    </div>
  );
}
