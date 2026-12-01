"use client";

/**
 * "Who clicks" — one small bar list per dimension (country, device, in-app
 * browser, …). Shared by the link details drawer and the Channels report.
 * The numbers are cookieless per-dimension counts (see core/analytics/clickContext).
 */
import { useMemo } from "react";
import {
  CLICK_DIMENSIONS,
  CLICK_DIMENSION_LABELS,
  IN_APP_LABELS,
  REFERRER_LABELS,
  type ClickBreakdown as Breakdown,
  type ClickDimension,
} from "../../../core/analytics/clickContext";
import { browserLabel, deviceLabel, osLabel } from "../../../core/analytics/device";
import { countryFlag, countryLabel, UNKNOWN_COUNTRY } from "../../../core/analytics/markets";
import { fmtNumber } from "./format";

const LANG_NAMES = (() => {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" });
  } catch {
    return null;
  }
})();

function valueLabel(dim: ClickDimension, key: string): string {
  switch (dim) {
    case "country":
      return key === UNKNOWN_COUNTRY ? "Unknown" : `${countryFlag(key)} ${countryLabel(key)}`;
    case "device":
      return key === "unknown" ? "Unknown" : deviceLabel(key);
    case "os":
      return osLabel(key);
    case "browser":
      return browserLabel(key);
    case "app":
      return IN_APP_LABELS[key] ?? key;
    case "referrer":
      return REFERRER_LABELS[key] ?? key;
    case "hour":
      return key === "unknown" ? "Unknown" : `${key}:00–${key}:59`;
    case "lang":
      return key === "other" ? "Other" : (LANG_NAMES?.of(key) ?? key);
  }
}

/** Hours read best in clock order, everything else biggest first. */
function rows(dim: ClickDimension, values: Record<string, number>, limit: number) {
  const entries = Object.entries(values).filter(([, n]) => n > 0);
  const total = entries.reduce((s, [, n]) => s + n, 0);
  if (dim === "hour") {
    // Fold 24 hours into 6 four-hour blocks: readable, still answers "when".
    const blocks = [0, 4, 8, 12, 16, 20].map((start) => {
      const n = entries
        .filter(([h]) => Number(h) >= start && Number(h) < start + 4)
        .reduce((s, [, x]) => s + x, 0);
      const pad = (h: number) => String(h).padStart(2, "0");
      return { key: String(start), label: `${pad(start)}:00–${pad(start + 3)}:59`, n };
    });
    return { total, list: blocks.filter((b) => b.n > 0), more: 0 };
  }
  const sorted = entries.sort((a, b) => b[1] - a[1]);
  const shown = sorted.slice(0, limit).map(([key, n]) => ({ key, label: valueLabel(dim, key), n }));
  const rest = sorted.slice(limit).reduce((s, [, n]) => s + n, 0);
  if (rest > 0) shown.push({ key: "__rest", label: `${sorted.length - limit} more`, n: rest });
  return { total, list: shown, more: rest };
}

const DIM_HELP: Partial<Record<ClickDimension, string>> = {
  app: "Links tapped inside TikTok or Instagram open in the app's own browser. People there are often not signed in to anything, so expect fewer sign-ups than from a normal browser.",
  referrer: "The website the click came from, when the browser says so. Apps and QR codes usually don't, which shows as “No referrer”.",
  hour: "In the visitor's local time, worked out from their country.",
};

export function ClickBreakdown({
  breakdown,
  dims = CLICK_DIMENSIONS,
  limit = 5,
}: {
  breakdown: Breakdown;
  dims?: readonly ClickDimension[];
  limit?: number;
}) {
  const panels = useMemo(
    () => dims.map((dim) => ({ dim, ...rows(dim, breakdown[dim] ?? {}, limit) })).filter((p) => p.total > 0),
    [breakdown, dims, limit],
  );
  if (panels.length === 0) {
    return <p className="text-xs text-ink-400">No clicks with details in this period yet.</p>;
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {panels.map((p) => (
        <div key={p.dim} className="rounded-xl bg-white p-3 ring-1 ring-ink-100">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-400" title={DIM_HELP[p.dim]}>
            {CLICK_DIMENSION_LABELS[p.dim]}
          </p>
          <ul className="mt-2 space-y-1.5">
            {p.list.map((row) => {
              const pct = p.total > 0 ? (row.n / p.total) * 100 : 0;
              return (
                <li key={row.key} className="text-xs">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-ink-700">{row.label}</span>
                    <span className="shrink-0 tabular-nums text-ink-500">
                      {pct.toFixed(0)}% <span className="text-ink-300">· {fmtNumber(row.n)}</span>
                    </span>
                  </div>
                  <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-ink-50">
                    <div className="h-full rounded-full bg-brand-400" style={{ width: `${Math.max(pct, 2)}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
          {DIM_HELP[p.dim] && <p className="mt-2 text-[10px] leading-snug text-ink-400">{DIM_HELP[p.dim]}</p>}
        </div>
      ))}
    </div>
  );
}
