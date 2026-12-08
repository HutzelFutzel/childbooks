# Google sign-in: popup, redirect and in-app browsers

How "Continue with Google" behaves, and the one-time setup behind
its auth domain.

## What the app does

1. **Popup first** (`signInWithPopup` / `linkWithPopup`), opened in the same
   turn as the click so browsers don't block it. While it's open the dialog
   says "A Google window opened…", so a popup hidden behind the tab isn't a
   dead end.
2. **Redirect when the popup is blocked** (`auth/popup-blocked`): the page goes
   to Google and back (`signInWithRedirect` / `linkWithRedirect`). Consent from
   the dialog survives the trip in `sessionStorage`, and
   `completeGoogleRedirect` in `state/authStore.ts` finishes the job on return
   (welcome email, or draft migration if the Google account already exists).
3. **In-app browsers** (Instagram, Facebook, TikTok, …): Google blocks sign-in
   from these web views entirely (`disallowed_useragent`), popup and redirect
   alike. The dialog hides the Google button there, explains why, and offers
   "Copy link" so the visitor can open the page in Safari or Chrome. Email
   sign-up works normally.

## Auth domain: one-time setup

Safari (and every browser that partitions third-party storage) only completes
a redirect sign-in when the auth domain is **the site's own domain**. It's also
the domain Google shows people ("continue to childbook.studio"). So production
uses `childbook.studio`, not the default `childbook-60f89.firebaseapp.com`.
The steps below are how that's set up, for checking it or changing domains.

**The quick way:** run `scripts/setup-google-auth-domain.sh` on a machine where
`gcloud` is logged in as a project owner (needs `curl` and `jq`). It checks
each step, does steps 3 and 4 itself, and stops on step 2 with the exact
console link: Google has no API for OAuth redirect URIs, so that one is a
click. It refuses to touch `apphosting.yaml` until 1–3 pass. Run it with
`--check` to only report. It doesn't commit or deploy.

By hand:

1. `next.config.ts` already proxies `/__/auth/*` and `/__/firebase/init.json`
   to the firebaseapp.com host. Nothing to do.
2. Google Cloud console → APIs & Services → Credentials → the OAuth web client
   Firebase uses → **Authorized redirect URIs**: add
   `https://childbook.studio/__/auth/handler`.
3. Firebase console → Authentication → Settings → **Authorized domains**:
   make sure `childbook.studio` is listed.
4. `apphosting.yaml`: set `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` to
   `childbook.studio` and deploy.

Order matters: do 2 and 3 before 4, or Google sign-in breaks for everyone
until they're done, popup included: both go through the auth domain's handler.
