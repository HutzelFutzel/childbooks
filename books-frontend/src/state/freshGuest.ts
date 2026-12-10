/**
 * A guest created on this page holds nothing yet: no books, no settings. Knowing that lets the
 * studio show an empty library at once instead of asking the cloud and waiting for the answer,
 * which on a slow phone connection (or a browser whose storage hangs) is where a first visit used
 * to stall on "Loading your library…".
 *
 * The knowledge lasts only until this page writes something for that guest; from then on the
 * cloud is asked as usual. No Firebase imports here, so the checks can use it directly.
 */

let freshUid: string | null = null;
let mintInFlight: Promise<void> | null = null;

/** How long a read waits for a guest sign-in that is still being created before it asks the cloud anyway. */
const MINT_WAIT_MS = 5_000;

/**
 * Follow a guest sign-in in flight. `minted` resolves to the uid of a newly created guest, or
 * null when the sign-in handed back an existing user.
 */
export function trackGuestMint(minted: Promise<string | null>): void {
  const settled: Promise<void> = minted.then(
    (uid) => {
      if (uid) freshUid = uid;
    },
    () => undefined,
  );
  mintInFlight = settled;
  void settled.finally(() => {
    if (mintInFlight === settled) mintInFlight = null;
  });
}

/** Something was written for this user, so their space is no longer known to be empty. */
export function noteStoredFor(uid: string): void {
  if (freshUid === uid) freshUid = null;
}

/** True when `uid` is a guest created on this page that nothing has been written for yet. */
export async function isKnownEmpty(uid: string): Promise<boolean> {
  const pending = mintInFlight;
  if (pending) {
    // The auth listener can report the new guest before the sign-in call itself has returned.
    await Promise.race([pending, new Promise<void>((resolve) => setTimeout(resolve, MINT_WAIT_MS))]);
  }
  return freshUid === uid;
}

/** For checks: forget everything. */
export function resetFreshGuestForChecks(): void {
  freshUid = null;
  mintInFlight = null;
}
