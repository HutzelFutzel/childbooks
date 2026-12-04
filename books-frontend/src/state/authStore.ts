import { create } from "zustand";
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getRedirectResult,
  GoogleAuthProvider,
  linkWithCredential,
  linkWithPopup,
  linkWithRedirect,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  type Auth,
  type AuthError,
  type User,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { getFirebaseAuth, getFirebaseDb, useEmulators } from "../lib/firebase";
import { backendFetch } from "../platform/backend";
import { forgetUserBooks } from "../platform/localOutbox";
import { browserGeoHints } from "../core/analytics/geoHints";

/**
 * Take the previous account's pictures off this device. They are private (often
 * a child's), so the copies kept in memory and on disk must not outlive the
 * session that owned them. Best effort, and loaded lazily so the auth store
 * doesn't pull the whole blob layer in with it.
 */
function forgetCachedPictures(): void {
  void import("./blobs").then((blobs) => blobs.clearBlobCaches()).catch(() => undefined);
}

/**
 * Kick off the branded welcome + email-verification email (Option B): the
 * backend generates a Firebase verification action link and sends our own
 * ZeptoMail template carrying it (or a plain welcome for already-verified
 * identities like Google). Best-effort — the account is valid regardless, so a
 * mail hiccup must never break signup. Also powers the "Resend" button, which
 * re-sends a fresh link.
 */
/** Consent captured in the signup dialog, forwarded to the backend to record. */
export interface SignupConsent {
  marketingOptIn: boolean;
  termsVersion?: string;
  privacyVersion?: string;
}

/**
 * Fire-and-forget on purpose: the account already exists by the time this runs,
 * so the sign-up dialog must not sit on a spinner while the mail goes out.
 */
function requestWelcomeEmail(consent?: SignupConsent): void {
  void sendWelcomeEmail(consent);
}

async function sendWelcomeEmail(consent?: SignupConsent): Promise<void> {
  try {
    // Timezone is the signal that stops English-UI visitors in Germany being
    // stamped US. Locale is a language preference; the backend treats English
    // region tags as non-location. Both have to come from the browser.
    await backendFetch("/auth/welcome", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...(consent ?? {}), ...browserGeoHints() }),
    });
  } catch (err) {
    console.warn("[auth] welcome/verification email request failed", err);
  }
}

/**
 * The studio is guest-first: nobody is blocked from browsing, so when nobody is
 * signed in we transparently create an anonymous session. Guests use the full
 * studio — drafting AND generating with their granted Sparks — and upgrade to a
 * (verified) account for the signup/verify Spark bonuses, the premium image
 * tier, and purchases.
 *
 * Upgrading is done by LINKING the anonymous account (same uid → all the guest's
 * Firestore docs + Storage blobs are preserved automatically). Only when the
 * email/Google identity already belongs to another account do we fall back to a
 * plain sign-in and offer to migrate the guest's drafts (see `pendingMigration`).
 *
 * NOTE: Anonymous, Email/Password and Google sign-in must be enabled in the
 * Firebase console for prod. The Auth emulator allows them by default.
 */
const GUEST_FIRST = true;

/**
 * Create the anonymous session — single-flight. Two places want one at the same
 * moment (the auth listener, the instant it sees "nobody signed in", and the
 * backend's session recovery, right after it signs a dead guest out); without
 * sharing, both would create a user and one would be orphaned.
 */
let guestMint: Promise<void> | null = null;
function mintGuest(auth: Auth): Promise<void> {
  if (!guestMint) {
    guestMint = signInAnonymously(auth)
      .then(() => undefined)
      .finally(() => {
        guestMint = null;
      });
  }
  return guestMint;
}

/**
 * Replace a dead guest session with a fresh one. `signInAnonymously` alone
 * would hand back the SAME (dead) user, so the old one has to be signed out
 * first. The old guest's uid is abandoned — an anonymous account has no
 * credential to come back to — which is why callers only do this once the
 * backend has positively rejected the session.
 */
export async function resetGuestSession(): Promise<boolean> {
  const auth = getFirebaseAuth();
  useAuthStore.setState({ pendingMigration: null });
  await firebaseSignOut(auth);
  forgetCachedPictures();
  await mintGuest(auth);
  return Boolean(auth.currentUser);
}

/**
 * Make sure SOME session exists: wait for the initial auth state to settle, and
 * only create a guest if nobody is signed in by then. For requests that raced
 * the first guest sign-in and went out without a token.
 */
export async function ensureGuestSession(): Promise<boolean> {
  // Without the listener (e.g. /internal pages) nothing would ever flip
  // `accessLevel` out of "loading", so don't sit out the timeout for it.
  if (useAuthStore.getState().initialized) await whenAuthReady();
  const auth = getFirebaseAuth();
  if (!auth.currentUser) await mintGuest(auth);
  return Boolean(auth.currentUser);
}

/**
 * In-app browsers (Instagram, Facebook, TikTok, ...) embed a web view that
 * Google refuses to sign in from ("disallowed_useragent"), popup or redirect
 * alike. The dialog uses this to explain and offer email instead of letting the
 * button fail.
 */
export function inAppBrowserName(): string | null {
  if (typeof navigator === "undefined") return null;
  const ua = navigator.userAgent;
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
 * Google via full-page redirect, for when the popup is blocked. What the
 * popup flow keeps in memory survives the round trip in sessionStorage:
 * the consent to record, and the guest's book list (on return the page
 * starts fresh, before any books have loaded, so it couldn't be read then).
 * No token is stored; the guest is still signed in on return and a fresh one
 * is taken then. {@link completeGoogleRedirect} picks it up.
 */
const GOOGLE_REDIRECT_KEY = "cb.googleRedirect";

interface PendingGoogleRedirect {
  consent: SignupConsent | null;
  guestProjects?: GuestMigration["projects"];
}

async function googleViaRedirect(
  auth: Auth,
  provider: GoogleAuthProvider,
  consent: SignupConsent | undefined,
): Promise<void> {
  const current = auth.currentUser;
  try {
    const pending: PendingGoogleRedirect = { consent: consent ?? null };
    if (current?.isAnonymous) {
      const { useProjectsStore } = await import("./projectsStore");
      pending.guestProjects = useProjectsStore.getState().projects.map((p) => ({ id: p.id, title: p.title }));
    }
    sessionStorage.setItem(GOOGLE_REDIRECT_KEY, JSON.stringify(pending));
  } catch {
    // Private mode without storage: the redirect still works, consent just isn't re-sent.
  }
  if (current?.isAnonymous) await linkWithRedirect(current, provider);
  else await signInWithRedirect(auth, provider);
  // The page is navigating away; never resolve, so the dialog keeps its spinner.
  await new Promise<never>(() => undefined);
}

/**
 * Finish a Google redirect started by {@link googleViaRedirect}, once, at
 * startup. Mirrors the popup path: a linked guest gets the welcome email; an
 * identity that already has an account signs into it and offers the guest's
 * drafts for migration.
 */
async function completeGoogleRedirect(
  auth: Auth,
  set: (patch: Partial<AuthState>) => void,
): Promise<void> {
  let pending: PendingGoogleRedirect | null = null;
  try {
    const raw = sessionStorage.getItem(GOOGLE_REDIRECT_KEY);
    if (!raw) return;
    sessionStorage.removeItem(GOOGLE_REDIRECT_KEY);
    pending = JSON.parse(raw) as PendingGoogleRedirect;
  } catch {
    return;
  }
  // Right after a page load `currentUser` is still null until Firebase has
  // restored the persisted session; read it only once that has happened, or
  // a returning guest is mistaken for nobody and their drafts aren't offered.
  await auth.authStateReady();
  const guestBefore = auth.currentUser?.isAnonymous ? auth.currentUser : null;
  try {
    const result = await getRedirectResult(auth);
    if (!result) return;
    set({ user: auth.currentUser, accessLevel: levelFor(auth.currentUser, true) });
    requestWelcomeEmail(pending?.consent ?? undefined);
  } catch (err) {
    if (isIdentityCollision(err) && guestBefore) {
      // The book list saved before leaving; the store hasn't loaded it yet.
      const draft: GuestMigration = {
        fromUid: guestBefore.uid,
        guestToken: await guestBefore.getIdToken(),
        projects: pending?.guestProjects ?? [],
      };
      const credential = GoogleAuthProvider.credentialFromError(err as AuthError);
      if (credential) {
        await signInWithCredential(auth, credential);
        if (draft.projects.length > 0) set({ pendingMigration: draft });
        return;
      }
    }
    const { notify } = await import("../ui/lib/notify");
    notify.error(authErrorMessage(err));
  }
}

/** How the sign-in dialog ended — decides whether a pending re-auth resumes. */
export type AuthDialogOutcome = "signedIn" | "dismissed";

let reauthWaiters: Array<(signedIn: boolean) => void> = [];

function settleReauth(signedIn: boolean): void {
  const waiters = reauthWaiters;
  reauthWaiters = [];
  for (const resolve of waiters) resolve(signedIn);
}

/** True while a backend call is parked waiting for the user to sign in again. */
export function hasPendingReauth(): boolean {
  return reauthWaiters.length > 0;
}

/**
 * Ask a real (non-guest) user to sign in again, and resolve once they have —
 * `true` on sign-in, `false` if they dismiss the dialog. This is what lets a
 * request that hit a dead session pause, then continue exactly where it was:
 * the modal sits over the app, nothing unmounts, and the caller just awaits.
 * Concurrent callers share the one dialog.
 */
export function requestReauth(reason: string): Promise<boolean> {
  return new Promise((resolve) => {
    reauthWaiters.push(resolve);
    const { dialogOpen, openAuthDialog } = useAuthStore.getState();
    // If it's already open the user is mid-sign-in; just wait on that.
    if (!dialogOpen) openAuthDialog(reason, { mode: "signin" });
  });
}

/**
 * Coarse capability gate derived from the auth state:
 *   - loading:    auth state not resolved yet (or the guest session is forming)
 *   - guest:      anonymous user — full studio, production art, no purchases
 *   - unverified: email/password account whose address isn't verified yet —
 *                 full studio, purchases locked until verified
 *   - full:       verified account (or Google, which is verified by the provider)
 */
export type AccessLevel = "loading" | "guest" | "unverified" | "full";

/** A snapshot of the drafts a guest had when switching to an existing account. */
export interface GuestMigration {
  fromUid: string;
  /**
   * The guest session's ID token, captured BEFORE the account switch. It proves
   * to the backend that this browser really owned the guest account, so the
   * drafts can be copied across securely (tokens last ~1h — plenty for the
   * dialog flow).
   */
  guestToken: string;
  projects: { id: string; title: string }[];
}

interface AuthState {
  /** The signed-in user, or null when signed out. */
  user: User | null;
  /** True once the initial auth state has been resolved. */
  ready: boolean;
  initialized: boolean;
  /** Derived capability gate (kept in state so email-verify changes re-render). */
  accessLevel: AccessLevel;
  /**
   * Whether the signed-in user is an admin (Firestore `admins/{uid}`). Cosmetic
   * UI gate only — every admin write is independently enforced by the backend.
   */
  isAdmin: boolean;
  /** True once the `admins/{uid}` check has completed for the current user. */
  adminReady: boolean;
  /** Set when a guest signs into a pre-existing account with unsaved drafts. */
  pendingMigration: GuestMigration | null;
  /** Whether the global sign-in dialog is open. */
  dialogOpen: boolean;
  /**
   * Optional context shown inside the sign-in dialog — set when it was opened
   * automatically (e.g. a backend call came back 401 for a real account whose
   * session is dead, see `platform/backend.ts`) so the user understands why
   * they're suddenly looking at a sign-in form instead of just retrying blindly.
   */
  authDialogReason: string | null;
  /** Forces the dialog's initial tab; null lets it pick (guests → sign up). */
  authDialogMode: "signin" | "signup" | null;

  /**
   * Attach the auth-state listener (idempotent).
   * When `autoGuest` is false (e.g. on passive marketing pages), existing sessions
   * are restored immediately without minting a new anonymous account on first
   * visit; calling `init({ autoGuest: true })` later (e.g. entering `/studio`)
   * upgrades to guest-first and mints a guest if still signed out.
   */
  init: (opts?: { autoGuest?: boolean }) => void;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (email: string, password: string, consent?: SignupConsent) => Promise<void>;
  signInGoogle: (consent?: SignupConsent) => Promise<void>;
  signInGuest: () => Promise<void>;
  /** Email a password-reset link (Firebase's own reset flow). */
  sendPasswordReset: (email: string) => Promise<void>;
  signOutUser: () => Promise<void>;
  /** Re-send the verification email to the current user. */
  resendVerification: () => Promise<void>;
  /** Reload the user from Firebase (picks up a freshly-verified email). */
  refreshUser: () => Promise<void>;

  /** Open the sign-in dialog, optionally with a reason shown to the user. */
  openAuthDialog: (reason?: string, opts?: { mode?: "signin" | "signup" }) => void;
  /** Close it. `signedIn` resumes any request parked in {@link requestReauth}. */
  closeAuthDialog: (outcome?: AuthDialogOutcome) => void;
  clearMigration: () => void;
}

function levelFor(user: User | null, ready: boolean): AccessLevel {
  if (!ready || !user) return "loading";
  if (user.isAnonymous) return "guest";
  if (user.emailVerified) return "full";
  // The Auth emulator never delivers verification emails, so don't trap local
  // development behind the gate — treat unverified accounts as full in dev.
  if (useEmulators()) return "full";
  return "unverified";
}

/** True for the link/sign-in collisions where the identity already exists. */
function isIdentityCollision(err: unknown): boolean {
  const code = (err as { code?: string })?.code ?? "";
  return code === "auth/email-already-in-use" || code === "auth/credential-already-in-use";
}

/** Capture the guest's drafts + a proof-of-ownership token before switching accounts. */
async function snapshotGuestDrafts(user: User): Promise<GuestMigration> {
  const { useProjectsStore } = await import("./projectsStore");
  const projects = useProjectsStore
    .getState()
    .projects.map((p) => ({ id: p.id, title: p.title }));
  const guestToken = await user.getIdToken();
  return { fromUid: user.uid, guestToken, projects };
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  ready: false,
  initialized: false,
  accessLevel: "loading",
  isAdmin: false,
  adminReady: false,
  pendingMigration: null,
  dialogOpen: false,
  authDialogReason: null,
  authDialogMode: null,

  init(opts) {
    const autoGuest = opts?.autoGuest ?? true;
    const auth = getFirebaseAuth();
    if (get().initialized) {
      if (autoGuest && GUEST_FIRST && get().ready && !get().user && !auth.currentUser) {
        void mintGuest(auth).catch((err) => {
          console.error(
            "[auth] Guest sign-in failed — is Anonymous auth enabled in the Firebase console?",
            err,
          );
        });
      }
      return;
    }
    set({ initialized: true });
    void completeGoogleRedirect(auth, set).catch((err) =>
      console.error("[auth] could not finish the Google redirect", err),
    );
    onAuthStateChanged(auth, (user) => {
      const checkAdmin = Boolean(user && !user.isAnonymous);
      set({
        user,
        ready: true,
        accessLevel: levelFor(user, true),
        adminReady: !checkAdmin,
        ...(checkAdmin ? {} : { isAdmin: false }),
      });
      if (!user && GUEST_FIRST && autoGuest) {
        // The listener won't re-fire on failure, so this can't loop — but a
        // failure (e.g. anonymous auth disabled in the Firebase console) must
        // not be silent: without a session the studio can never save or
        // generate, so log it loudly for diagnosis.
        void mintGuest(auth).catch((err) => {
          console.error(
            "[auth] Guest sign-in failed — is Anonymous auth enabled in the Firebase console?",
            err,
          );
        });
      }
      // Resolve admin status from Firestore for non-guest accounts (cosmetic).
      if (user && !user.isAnonymous) {
        const targetUid = user.uid;
        void getDoc(doc(getFirebaseDb(), "admins", targetUid))
          .then((snap) => {
            if (get().user?.uid === targetUid) {
              set({ isAdmin: snap.exists(), adminReady: true });
            }
          })
          .catch(() => {
            if (get().user?.uid === targetUid) {
              set({ isAdmin: false, adminReady: true });
            }
          });
      }
    });
  },

  async signInEmail(email, password) {
    const auth = getFirebaseAuth();
    const current = auth.currentUser;
    const draft = current?.isAnonymous ? await snapshotGuestDrafts(current) : null;
    await signInWithEmailAndPassword(auth, email, password);
    if (draft && draft.projects.length > 0) set({ pendingMigration: draft });
  },

  async signUpEmail(email, password, consent) {
    const auth = getFirebaseAuth();
    const current = auth.currentUser;
    const credential = EmailAuthProvider.credential(email, password);
    // On collision the link/create throws (the guest stays anonymous), and the
    // dialog routes the user to "sign in" — where the guest drafts get picked up
    // for migration. So we deliberately don't silently sign in here.
    if (current?.isAnonymous) {
      await linkWithCredential(current, credential);
    } else {
      await createUserWithEmailAndPassword(auth, email, password);
    }
    // Linking an anonymous user in place keeps the same uid, so the auth
    // listener may not fire — sync the derived level so the verify gate shows.
    set({ user: auth.currentUser, accessLevel: levelFor(auth.currentUser, true) });
    // Send the branded welcome + verification email via the backend (which mints
    // the Firebase verification link) and record the signup consent. Fire-and-forget.
    requestWelcomeEmail(consent);
  },

  async signInGoogle(consent) {
    const auth = getFirebaseAuth();
    const current = auth.currentUser;
    const provider = new GoogleAuthProvider();
    // Open the popup in the same turn as the click. Awaiting anything first
    // (e.g. getIdToken) breaks the browser's user-gesture chain and the popup
    // gets blocked — which feels like "I have to click twice."
    if (current?.isAnonymous) {
      try {
        await linkWithPopup(current, provider).catch(async (err) => {
          if ((err as { code?: string })?.code !== "auth/popup-blocked") throw err;
          await googleViaRedirect(auth, provider, consent);
        });
        // Same uid → the listener may not fire; sync the derived level.
        set({ user: auth.currentUser, accessLevel: levelFor(auth.currentUser, true) });
        // New (Google-verified) account → send the plain welcome email + fire the
        // signup ping + record consent. Deduped server-side, so it goes out once.
        requestWelcomeEmail(consent);
        return; // linked in place → same uid, drafts preserved, Google verified
      } catch (err) {
        if (!isIdentityCollision(err)) throw err;
        // Google account already exists — sign in with the credential from the
        // failed link instead of opening a second popup (browsers block that).
        // Snapshot drafts first while we're still the anonymous guest.
        const draft = await snapshotGuestDrafts(current);
        const credential = GoogleAuthProvider.credentialFromError(err as AuthError);
        if (credential) {
          await signInWithCredential(auth, credential);
        } else {
          // Rare fallback if Firebase didn't attach a credential to the error.
          await signInWithPopup(auth, provider);
        }
        // Existing account — do NOT re-record consent (would clobber prefs).
        if (draft.projects.length > 0) set({ pendingMigration: draft });
        return;
      }
    }
    try {
      await signInWithPopup(auth, provider);
    } catch (err) {
      if ((err as { code?: string })?.code !== "auth/popup-blocked") throw err;
      await googleViaRedirect(auth, provider, consent);
    }
    // First-ever Google sign-in without a prior guest session: send the welcome
    // + fire the signup ping. Deduped server-side, so returning users are no-ops.
    requestWelcomeEmail(consent);
  },

  async signInGuest() {
    await mintGuest(getFirebaseAuth());
  },

  async sendPasswordReset(email) {
    // Our branded email first (links to our own /reset-password page). The
    // backend answers the same for known and unknown addresses; it only says
    // `delivered: false` when it could not send at all, and then Firebase's
    // plain reset email is better than nothing.
    let delivered = false;
    try {
      const res = await backendFetch("/password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (res.status === 429) {
        throw Object.assign(new Error("rate limited"), { code: "auth/too-many-requests" });
      }
      if (res.status === 400) {
        throw Object.assign(new Error("invalid email"), { code: "auth/invalid-email" });
      }
      if (res.ok) delivered = Boolean(((await res.json()) as { delivered?: boolean }).delivered);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === "auth/too-many-requests" || code === "auth/invalid-email") throw err;
      // Network trouble with our backend: fall through to Firebase.
    }
    if (!delivered) await sendPasswordResetEmail(getFirebaseAuth(), email);
  },

  async signOutUser() {
    set({ pendingMigration: null });
    const leaving = getFirebaseAuth().currentUser?.uid ?? null;
    await firebaseSignOut(getFirebaseAuth());
    forgetCachedPictures();
    // Books kept on this device for unsaved changes belong to this person, not the next one.
    if (leaving) void forgetUserBooks(leaving);
  },

  async resendVerification() {
    const user = getFirebaseAuth().currentUser;
    if (!user || user.emailVerified) return;
    // Re-send a FRESH branded verification email via the backend. Surface a
    // failure so the banner can toast it.
    const res = await backendFetch("/auth/welcome", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(browserGeoHints()),
    });
    if (!res.ok) throw new Error("Could not send the verification email. Please try again.");
  },

  async refreshUser() {
    const auth = getFirebaseAuth();
    const user = auth.currentUser;
    if (!user) return;
    await user.reload();
    const fresh = auth.currentUser;
    // Force a token refresh so the backend immediately sees email_verified=true.
    if (fresh?.emailVerified) {
      try {
        await fresh.getIdToken(true);
      } catch {
        // Best-effort; the cached token will refresh on its own shortly.
      }
    }
    set({ user: fresh, accessLevel: levelFor(fresh, true) });
  },

  openAuthDialog(reason, opts) {
    set({ dialogOpen: true, authDialogReason: reason ?? null, authDialogMode: opts?.mode ?? null });
  },

  closeAuthDialog(outcome = "dismissed") {
    set({ dialogOpen: false, authDialogReason: null, authDialogMode: null });
    // Anything parked waiting on this dialog resumes (signed in) or gives up
    // (dismissed) — either way it must not stay pending forever.
    settleReauth(outcome === "signedIn");
  },

  clearMigration() {
    set({ pendingMigration: null });
  },
}));

/**
 * Resolve once the initial auth state has landed (guest sign-in included).
 * Actions that must attribute a spend to an identity await this instead of
 * reading a half-initialized `accessLevel`. Gives up after `timeoutMs`.
 */
export function whenAuthReady(timeoutMs = 6000): Promise<void> {
  const state = useAuthStore.getState();
  if (state.accessLevel !== "loading" || state.ready) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      unsubscribe();
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    const unsubscribe = useAuthStore.subscribe((s) => {
      if (s.accessLevel !== "loading" || s.ready) finish();
    });
  });
}

/**
 * Whether a real (non-guest) account is signed in.
 *
 * Use this instead of selecting `s.user` and reading `isAnonymous`: upgrading a
 * guest LINKS the account in place, so Firebase mutates the same `User` object
 * and a `s.user` selector never sees a change. The UI then keeps showing "Sign
 * in" after a successful sign-up. This selector returns a primitive, which
 * zustand re-evaluates on every store update.
 */
export function useIsSignedIn(): boolean {
  return useAuthStore((s) => Boolean(s.user && !s.user.isAnonymous));
}

/** Map a Firebase auth error to a friendly message. */
export function authErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code ?? "";
  const map: Record<string, string> = {
    "auth/invalid-email": "That email address looks invalid.",
    "auth/missing-email": "Enter your email address first.",
    "auth/missing-password": "Please enter a password.",
    "auth/weak-password": "Password should be at least 6 characters.",
    "auth/email-already-in-use": "An account with that email already exists. Please sign in instead.",
    "auth/account-exists-with-different-credential":
      "This email is already registered with a different sign-in method. Try that option instead.",
    "auth/credential-already-in-use": "That account is already linked to another user.",
    "auth/invalid-credential": "Incorrect email or password.",
    "auth/wrong-password": "Incorrect email or password.",
    "auth/user-not-found": "No account found for that email.",
    "auth/user-disabled": "This account has been disabled.",
    "auth/too-many-requests": "Too many attempts. Please wait a moment and try again.",
    "auth/network-request-failed": "Network error. Check your connection and try again.",
    "auth/popup-blocked": "Your browser blocked the sign-in popup. Allow popups and try again.",
    "auth/popup-closed-by-user": "Sign-in was canceled.",
    "auth/cancelled-popup-request": "Sign-in was canceled.",
    "auth/requires-recent-login": "Please sign in again to continue.",
    "auth/expired-action-code": "This reset link has expired. Ask for a new one from the sign-in screen.",
    "auth/invalid-action-code": "This reset link has already been used or is broken. Ask for a new one.",
    "auth/operation-not-allowed": "That sign-in method isn't enabled for this project.",
    "auth/internal-error": "Something went wrong. Please try again.",
  };
  return map[code] ?? (err as Error)?.message ?? "Authentication failed.";
}

/** A short display label for the current user. */
export function userLabel(user: User | null): string {
  if (!user) return "Signed out";
  if (user.isAnonymous) return "Guest";
  return user.displayName || user.email || "Account";
}

/**
 * The secondary line shown under `userLabel` in account UI (menus, settings)
 * — the user's email, but only when it says something the label doesn't
 * already. Accounts with no `displayName` fall back to their email *as* the
 * label, so rendering `user.email` underneath unconditionally shows the same
 * address twice. Returns `null` whenever there's nothing extra to add.
 */
export function userSecondaryLine(user: User | null): string | null {
  if (!user?.email) return null;
  return user.email === userLabel(user) ? null : user.email;
}
