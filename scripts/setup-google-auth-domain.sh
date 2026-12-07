#!/usr/bin/env bash
# One-time setup so Google's sign-in page names our domain (not firebaseapp.com)
# and the redirect fallback works in Safari: serve Firebase's auth handler from our own domain. See docs/GOOGLE-SIGN-IN.md.
#
#   scripts/setup-google-auth-domain.sh            # check, fix, then switch apphosting.yaml
#   scripts/setup-google-auth-domain.sh --check    # only report, change nothing
#
# Needs: gcloud (logged in as a project owner / Firebase Auth admin), curl, jq.
# Env:   PROJECT (default childbook-60f89), DOMAIN (default childbook.studio)
#
# What it does, in the order that keeps Google sign-in working for everyone:
#   1. Checks the live site already proxies /__/auth (the next.config.ts rewrite is deployed).
#   2. Checks Google accepts https://$DOMAIN/__/auth/handler as a redirect URI.
#      Google has no API to edit OAuth client redirect URIs, so if it's missing
#      the script prints the exact console link and waits while you add it.
#   3. Adds $DOMAIN to Firebase Auth's authorized domains (via the API).
#   4. Only when 1-3 pass: sets NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN in apphosting.yaml.
#      It does not commit or deploy; you do that.
set -euo pipefail

PROJECT="${PROJECT:-childbook-60f89}"
DOMAIN="${DOMAIN:-childbook.studio}"
CHECK_ONLY=false
[[ "${1:-}" == "--check" ]] && CHECK_ONLY=true

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APPHOSTING="$ROOT/apphosting.yaml"
HANDLER="https://$DOMAIN/__/auth/handler"
IDT="https://identitytoolkit.googleapis.com/admin/v2/projects/$PROJECT"

ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
bad()  { printf '  \033[31m✗\033[0m %s\n' "$*"; }
info() { printf '    %s\n' "$*"; }
step() { printf '\n\033[1m%s\033[0m\n' "$*"; }

for bin in gcloud curl jq; do
  command -v "$bin" >/dev/null || { echo "Missing '$bin'. Install it and run again."; exit 1; }
done

TOKEN="$(gcloud auth print-access-token 2>/dev/null)" || {
  echo "gcloud isn't logged in. Run: gcloud auth login"; exit 1; }
api() { # api METHOD URL [JSON]
  curl -sS -X "$1" "$2" \
    -H "Authorization: Bearer $TOKEN" \
    -H "x-goog-user-project: $PROJECT" \
    -H "Content-Type: application/json" \
    ${3:+--data "$3"}
}

FAILED=false

# ---------------------------------------------------------------------------
step "1. The site proxies Firebase's auth handler"
# Not /__/firebase/init.json: it only exists once Firebase Hosting has been
# deployed, which this project (App Hosting) never does, so it's always a 404.
page="$(curl -sS --max-time 15 "$HANDLER" || true)"
if [[ "$page" == *fireauth.oauthhelper* ]]; then
  ok "$HANDLER serves Firebase's sign-in page"
else
  bad "$HANDLER doesn't serve Firebase's sign-in page."
  info "Deploy the branch with the /__/auth rewrite in books-frontend/next.config.ts first."
  FAILED=true
fi

# ---------------------------------------------------------------------------
step "2. Google accepts $HANDLER"
google="$(api GET "$IDT/defaultSupportedIdpConfigs/google.com")"
CLIENT_ID="$(jq -r '.clientId // empty' <<<"$google")"
if [[ -z "$CLIENT_ID" ]]; then
  bad "Couldn't read the Google provider's OAuth client from Firebase Auth:"
  info "$(jq -c '.error // .' <<<"$google")"
  exit 1
fi
info "OAuth client: $CLIENT_ID"

# Ask Google's authorize endpoint directly: a registered redirect URI goes on
# to the sign-in page; an unknown one ends at an error (400 or /oauth/error).
redirect_ok() {
  local url hdrs code loc
  url="https://accounts.google.com/o/oauth2/v2/auth?response_type=code&scope=openid&client_id=$(jq -rn --arg v "$CLIENT_ID" '$v|@uri')&redirect_uri=$(jq -rn --arg v "$HANDLER" '$v|@uri')"
  hdrs="$(curl -sS --max-time 15 -o /tmp/gauth_body.$$ -D - "$url" | tr -d '\r' || true)"
  code="$(awk 'NR==1{print $2}' <<<"$hdrs")"
  loc="$(grep -i '^location:' <<<"$hdrs" | head -1 || true)"
  if grep -qi 'redirect_uri_mismatch' /tmp/gauth_body.$$ 2>/dev/null \
     || [[ "$code" == 400 ]] || grep -qi 'oauth/error\|authError' <<<"$loc"; then
    rm -f /tmp/gauth_body.$$; return 1
  fi
  rm -f /tmp/gauth_body.$$
  [[ "$code" == 302 || "$code" == 303 || "$code" == 200 ]]
}

CONSOLE="https://console.cloud.google.com/apis/credentials/oauthclient/$CLIENT_ID?project=$PROJECT"
until redirect_ok; do
  bad "Not registered yet (Google has no API for this, so it's one click by hand):"
  info "1. Open $CONSOLE"
  info "2. Under 'Authorized redirect URIs' add:  $HANDLER"
  info "   (also add https://$DOMAIN under 'Authorized JavaScript origins' if it isn't there)"
  info "3. Save. Google can take a few minutes to apply it."
  if $CHECK_ONLY || [[ ! -t 0 ]]; then FAILED=true; break; fi
  read -r -p "    Press Enter to check again (Ctrl+C to stop)… " _
done
redirect_ok && ok "Google accepts the redirect URI"

# ---------------------------------------------------------------------------
step "3. $DOMAIN is an authorized domain in Firebase Auth"
config="$(api GET "$IDT/config")"
if ! jq -e '.authorizedDomains' >/dev/null <<<"$config"; then
  bad "Couldn't read the Firebase Auth config:"; info "$(jq -c '.error // .' <<<"$config")"; exit 1
fi
if jq -e --arg d "$DOMAIN" '.authorizedDomains | index($d)' >/dev/null <<<"$config"; then
  ok "already listed"
elif $CHECK_ONLY; then
  bad "not listed (run without --check to add it)"; FAILED=true
else
  body="$(jq -c --arg d "$DOMAIN" '{authorizedDomains: (.authorizedDomains + [$d])}' <<<"$config")"
  res="$(api PATCH "$IDT/config?updateMask=authorizedDomains" "$body")"
  if jq -e --arg d "$DOMAIN" '.authorizedDomains | index($d)' >/dev/null <<<"$res"; then
    ok "added"
  else
    bad "couldn't add it:"; info "$(jq -c '.error // .' <<<"$res")"; exit 1
  fi
fi

# ---------------------------------------------------------------------------
step "4. apphosting.yaml uses $DOMAIN as the auth domain"
current="$(awk '/variable: NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN/{getline; gsub(/.*value: *"?|"$/,""); print; exit}' "$APPHOSTING")"
if [[ "$current" == "$DOMAIN" ]]; then
  ok "already set"
elif $FAILED; then
  bad "left at \"$current\": fix the steps above first, or Google sign-in breaks for everyone"
elif $CHECK_ONLY; then
  bad "still \"$current\" (run without --check to switch it)"; FAILED=true
else
  # Only the value line right after the variable name changes.
  sed -i.bak "/variable: NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN/{n;s|value: .*|value: \"$DOMAIN\"|;}" "$APPHOSTING"
  rm -f "$APPHOSTING.bak"
  ok "changed \"$current\" → \"$DOMAIN\""
  info "Commit apphosting.yaml and deploy. The new domain only takes effect after a build."
fi

echo
if $FAILED; then echo "Not done yet: see ✗ above."; exit 1; fi
echo "All set."
