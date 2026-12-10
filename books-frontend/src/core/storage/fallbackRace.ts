/**
 * Wait for a primary source, and if it has not answered within a grace period (or failed
 * outright), ask a fallback too. Whichever answers first wins. Fails only when both have failed,
 * with the primary's error.
 */
export function raceWithFallback<T>(
  primary: Promise<T>,
  fallback: () => Promise<T>,
  graceMs: number,
  onFallbackWin?: (info: { ms: number; primaryFailed: boolean }) => void,
): Promise<T> {
  const started = Date.now();
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let fallbackStarted = false;
    let primaryError: { error: unknown } | null = null;
    let fallbackError: { error: unknown } | null = null;

    const win = (value: T, viaFallback: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (viaFallback) onFallbackWin?.({ ms: Date.now() - started, primaryFailed: primaryError !== null });
      resolve(value);
    };
    const failIfBothFailed = () => {
      if (settled || !primaryError || !fallbackError) return;
      settled = true;
      clearTimeout(timer);
      reject(primaryError.error);
    };
    const startFallback = () => {
      if (fallbackStarted || settled) return;
      fallbackStarted = true;
      let attempt: Promise<T>;
      try {
        attempt = fallback();
      } catch (error) {
        attempt = Promise.reject(error);
      }
      attempt.then(
        (value) => win(value, true),
        (error: unknown) => {
          fallbackError = { error };
          failIfBothFailed();
        },
      );
    };

    const timer = setTimeout(startFallback, graceMs);
    primary.then(
      (value) => win(value, false),
      (error: unknown) => {
        primaryError = { error };
        // Failed outright: no reason to sit out the grace period.
        startFallback();
        failIfBothFailed();
      },
    );
  });
}
