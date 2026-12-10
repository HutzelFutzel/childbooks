/**
 * Invariants for a first visit's library: no IndexedDB-backed Firestore cache where IndexedDB is
 * known to hang, no cloud read for a guest created on this page, and a library list that does not
 * wait forever on a stalled Firestore SDK.
 */
import assert from "node:assert/strict";
import { inAppBrowserName, isAppleWebKit, preferMemoryFirestoreCache } from "../books-frontend/src/lib/browserKind";
import { isKnownEmpty, noteStoredFor, resetFreshGuestForChecks, trackGuestMint } from "../books-frontend/src/state/freshGuest";
import { raceWithFallback } from "../books-frontend/src/core/storage/fallbackRace";

let passed = 0;
function check(condition: unknown, message: string): void {
  assert.ok(condition, message);
  passed += 1;
  if (process.env.CHECK_VERBOSE) console.log(`    ok ${message}`);
}
function section(name: string): void {
  console.log(`  ${name}`);
}
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const never = <T>() => new Promise<T>(() => undefined);

// ---------------------------------------------------------------------------------------------
section("which browsers keep Firestore's cache in memory");

const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  iphoneInstagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Instagram 357.0.0.25.101 (iPhone15,3; iOS 18_1; en_US; en; scale=3.00; 1290x2796; 663463541)",
  iphoneFacebook:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 [FBAN/FBIOS;FBAV/490.0.0.40.107;FBBV/663463541;FBDV/iPhone15,3;FBMD/iPhone;FBSN/iOS;FBSV/18.1]",
  ipadDesktopMode:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  macSafari:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  macChrome:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  androidTikTok:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 musical_ly_2023709030 JsSdk/1.0 NetType/WIFI Channel/googleplay AppName/musical_ly app_version/37.0.3 ByteLocale/en ByteFullLocale/en Region/US",
  windowsEdge:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
};

check(preferMemoryFirestoreCache(UA.iphoneSafari, 5), "Safari on an iPhone stays off IndexedDB");
check(preferMemoryFirestoreCache(UA.iphoneChrome, 5), "Chrome on an iPhone is WebKit too");
check(preferMemoryFirestoreCache(UA.iphoneInstagram, 5), "Instagram's browser on an iPhone stays off IndexedDB");
check(preferMemoryFirestoreCache(UA.iphoneFacebook, 5), "Facebook's browser on an iPhone stays off IndexedDB");
check(preferMemoryFirestoreCache(UA.ipadDesktopMode, 5), "an iPad asking for the desktop site is still WebKit");
check(preferMemoryFirestoreCache(UA.macSafari, 0), "Safari on a Mac stays off IndexedDB");
check(preferMemoryFirestoreCache(UA.androidTikTok, 5), "TikTok's Android web view stays off IndexedDB");
check(!preferMemoryFirestoreCache(UA.macChrome, 0), "Chrome on a Mac keeps the IndexedDB cache");
check(!preferMemoryFirestoreCache(UA.androidChrome, 5), "Chrome on Android keeps the IndexedDB cache");
check(!preferMemoryFirestoreCache(UA.windowsEdge, 0), "Edge on Windows keeps the IndexedDB cache");
check(!preferMemoryFirestoreCache(null, 0), "no user agent (the server) means no opinion");
check(inAppBrowserName(UA.iphoneInstagram) === "Instagram" && inAppBrowserName(UA.iphoneSafari) === null, "in-app browsers are still named for the sign-in dialog");
check(isAppleWebKit(UA.iphoneChrome, 5) && !isAppleWebKit(UA.androidChrome, 5), "WebKit is told apart from Chromium");

// ---------------------------------------------------------------------------------------------
section("what a brand-new guest holds");

resetFreshGuestForChecks();
check(!(await isKnownEmpty("someone")), "nobody is known to be empty by default");
trackGuestMint(Promise.resolve("g1"));
check(await isKnownEmpty("g1"), "a guest created on this page holds nothing");
check(!(await isKnownEmpty("g2")), "another user is not covered");
noteStoredFor("g2");
check(await isKnownEmpty("g1"), "a write for someone else changes nothing");
noteStoredFor("g1");
check(!(await isKnownEmpty("g1")), "once something is written for the guest, the cloud is asked again");

resetFreshGuestForChecks();
trackGuestMint(Promise.resolve(null));
check(!(await isKnownEmpty("g1")), "a sign-in that handed back an existing user is not fresh");

resetFreshGuestForChecks();
let mint!: (uid: string) => void;
trackGuestMint(new Promise<string>((resolve) => (mint = resolve)));
const asked = isKnownEmpty("g3");
await sleep(5);
mint("g3");
check(await asked, "a read that races the sign-in waits for it and still skips the cloud");

resetFreshGuestForChecks();
trackGuestMint(Promise.reject(new Error("anonymous auth disabled")));
check(!(await isKnownEmpty("g4")), "a failed sign-in marks nobody");
resetFreshGuestForChecks();

// ---------------------------------------------------------------------------------------------
section("listing when the Firestore SDK stalls");

{
  let fallbackCalls = 0;
  const value = await raceWithFallback(Promise.resolve("sdk"), async () => {
    fallbackCalls += 1;
    return "rest";
  }, 20);
  await sleep(30);
  check(value === "sdk" && fallbackCalls === 0, "a quick SDK answer never touches the fallback");
}
{
  let note: { ms: number; primaryFailed: boolean } | null = null;
  const value = await raceWithFallback(never<string>(), async () => "rest", 10, (info) => (note = info));
  check(value === "rest", "an SDK that never answers is overtaken by the fallback");
  check(note !== null && !(note as { primaryFailed: boolean }).primaryFailed, "the fallback win is reported, as a stall");
}
{
  const started = Date.now();
  let note: { primaryFailed: boolean } | null = null;
  const value = await raceWithFallback(Promise.reject(new Error("unavailable")), async () => "rest", 10_000, (info) => (note = info));
  check(value === "rest" && Date.now() - started < 1_000, "an SDK that fails outright goes to the fallback at once");
  check(note !== null && (note as { primaryFailed: boolean }).primaryFailed, "the fallback win is reported, as a failure");
}
{
  let slowSdk!: (v: string) => void;
  const value = await raceWithFallback(
    new Promise<string>((resolve) => (slowSdk = resolve)),
    () => {
      setTimeout(() => slowSdk("sdk"), 5);
      return never<string>();
    },
    10,
  );
  check(value === "sdk", "a late SDK answer still wins when the fallback hangs");
}
{
  const sdkError = new Error("permission-denied");
  const outcome = await raceWithFallback(Promise.reject(sdkError), async () => {
    throw new Error("HTTP 403");
  }, 10).then(
    () => null,
    (error: unknown) => error,
  );
  check(outcome === sdkError, "when both fail, the SDK's own error is the one reported");
}
{
  const outcome = raceWithFallback(never<string>(), () => {
    throw new Error("no token");
  }, 5).then(
    () => "settled",
    () => "settled",
  );
  const pending = await Promise.race([outcome, sleep(30).then(() => "pending")]);
  check(pending === "pending", "a stalled SDK and a failed fallback leave the outer deadline to decide");
}

console.log(`\n${passed} checks passed`);
