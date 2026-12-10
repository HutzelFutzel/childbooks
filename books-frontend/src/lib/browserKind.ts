/**
 * What kind of browser this page runs in, from the user agent alone, so it can be read
 * synchronously while the Firebase clients are being set up.
 */

/**
 * In-app browsers (Instagram, Facebook, TikTok, ...) embed a web view that
 * Google refuses to sign in from ("disallowed_useragent"), popup or redirect
 * alike. The sign-in dialog uses this to explain and offer email instead of
 * letting the button fail; the Firestore setup uses it to stay off IndexedDB.
 */
export function inAppBrowserName(ua: string | null = currentUserAgent()): string | null {
  if (!ua) return null;
  if (/Instagram/i.test(ua)) return "Instagram";
  if (/FBAN|FBAV|FB_IAB|FBIOS/i.test(ua)) return "Facebook";
  if (/musical_ly|TikTok|Bytedance/i.test(ua)) return "TikTok";
  if (/Snapchat/i.test(ua)) return "Snapchat";
  if (/Pinterest/i.test(ua)) return "Pinterest";
  if (/LinkedInApp/i.test(ua)) return "LinkedIn";
  if (/\bLine\//i.test(ua)) return "LINE";
  // Generic Android web view.
  if (/Android/i.test(ua) && /\bwv\b/.test(ua)) return "this app";
  return null;
}

/**
 * True for Apple's WebKit engine: Safari on the Mac, and every browser on an iPhone or iPad
 * (Chrome, Firefox and all in-app browsers there are WebKit underneath). An iPad asking for the
 * desktop site reports itself as a Mac, so a touch screen gives it away.
 */
export function isAppleWebKit(ua: string | null = currentUserAgent(), touchPoints = currentTouchPoints()): boolean {
  if (!ua) return false;
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  if (/Macintosh/i.test(ua) && touchPoints > 1) return true;
  return /AppleWebKit/i.test(ua) && /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Android/i.test(ua);
}

/**
 * Whether Firestore should keep its cache in memory instead of IndexedDB here.
 *
 * WebKit's IndexedDB can stop answering altogether (no success, no error), and in-app web views
 * are worse at it. Firestore runs every read and write through its IndexedDB cache, so a stuck
 * database means the library never loads and books never save. The cache only speeds up a
 * returning reader, so these browsers go without it; unsaved edits still have their own
 * device copy (see platform/localOutbox).
 */
export function preferMemoryFirestoreCache(ua: string | null = currentUserAgent(), touchPoints = currentTouchPoints()): boolean {
  return isAppleWebKit(ua, touchPoints) || inAppBrowserName(ua) !== null;
}

function currentUserAgent(): string | null {
  return typeof navigator === "undefined" ? null : navigator.userAgent;
}

function currentTouchPoints(): number {
  return typeof navigator === "undefined" ? 0 : navigator.maxTouchPoints ?? 0;
}
