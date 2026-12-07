"use client";

/**
 * In-page view state (a panel, a sub-view, a date window) kept in the URL's
 * query string instead of component state, so a reload, a shared link, the
 * browser's back button and a pinned view all come back to the same place.
 *
 *   const [panel, setPanel] = useUrlState("panel", "countries", ["countries", "shipping", "formats"]);
 *
 * The default value is left out of the URL, so plain page links stay clean. An
 * unknown value in the URL (an old link, a typo) falls back to the default.
 * Changes replace the history entry rather than push one: flipping between
 * panels shouldn't fill the back button.
 */
import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export function useUrlState<T extends string>(
  param: string,
  fallback: T,
  allowed?: readonly T[],
): [T, (value: T) => void] {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const raw = searchParams.get(param);
  const value = (raw !== null && (!allowed || (allowed as readonly string[]).includes(raw)) ? raw : fallback) as T;

  const setValue = useCallback(
    (next: T) => {
      // Read the live query string: another URL-state hook may have changed it
      // in the same tick, after this component last rendered.
      const params = new URLSearchParams(window.location.search);
      if (next === fallback) params.delete(param);
      else params.set(param, next);
      const qs = params.toString();
      router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
    },
    [fallback, param, pathname, router],
  );

  return [value, setValue];
}

/** `useUrlState` for a whole number, e.g. a reporting window in days. */
export function useUrlNumber(
  param: string,
  fallback: number,
  allowed?: readonly number[],
): [number, (value: number) => void] {
  const [raw, setRaw] = useUrlState(
    param,
    String(fallback),
    allowed?.map(String),
  );
  const parsed = Number(raw);
  const value = Number.isFinite(parsed) ? parsed : fallback;
  const setValue = useCallback((next: number) => setRaw(String(next)), [setRaw]);
  return [value, setValue];
}
