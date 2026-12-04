#!/usr/bin/env bash
# One-shot setup for the read-only production MCP server.
#
#   yarn setup:mcp                 # everything
#   yarn setup:mcp --skip-iam      # service account already set up (e.g. second machine)
#   yarn setup:mcp --no-claude     # don't register with Claude Code
#
# Env overrides: PROJECT (default childbook-60f89), USER_EMAIL (default: your
# active gcloud account), SA_NAME (default prod-reader).
#
# Safe to re-run: every step checks or is idempotent. The IAM steps need an
# account that may manage IAM on the project (e.g. Owner); the login step opens
# a browser.
set -euo pipefail

PROJECT="${PROJECT:-childbook-60f89}"
SA_NAME="${SA_NAME:-prod-reader}"
SA="$SA_NAME@$PROJECT.iam.gserviceaccount.com"
BUCKET="gs://$PROJECT.firebasestorage.app"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CRED_DIR="$ROOT/.gcloud-prod-reader"
CRED_FILE="$CRED_DIR/application_default_credentials.json"
SERVER="$ROOT/mcp/prod-reader/run.mjs"

SKIP_IAM=false
REGISTER_CLAUDE=true
for arg in "$@"; do
  case "$arg" in
    --skip-iam) SKIP_IAM=true ;;
    --no-claude) REGISTER_CLAUDE=false ;;
    -h|--help) sed -n '2,15p' "$0"; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

step() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
ok()   { printf '    \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '    \033[33m!\033[0m %s\n' "$*"; }
die()  { printf '\n\033[31mError:\033[0m %s\n' "$*" >&2; exit 1; }

# Run a gcloud IAM command, retrying while a just-created service account is
# still propagating through IAM ("does not exist" for up to a minute or two).
iam_retry() {
  local out attempt
  for attempt in 1 2 3 4 5 6 7 8 9 10 11 12; do
    if out="$("$@" 2>&1)"; then return 0; fi
    if [[ "$out" == *"does not exist"* || "$out" == *"NOT_FOUND"* || "$out" == *"not found"* ]]; then
      warn "service account not visible to IAM yet; retrying in 10s ($attempt/12)…" >&2
      sleep 10
      continue
    fi
    printf '%s\n' "$out" >&2
    return 1
  done
  printf '%s\n' "$out" >&2
  return 1
}

# ---------------------------------------------------------------------------
step "Checking tools"
command -v gcloud >/dev/null || die "gcloud is not installed: https://cloud.google.com/sdk/docs/install"
command -v node >/dev/null || die "node is not installed."
ok "gcloud and node found"

if [ ! -d "$ROOT/node_modules/@modelcontextprotocol/sdk" ]; then
  step "Installing dependencies"
  (cd "$ROOT" && yarn install)
fi
ok "dependencies installed"

# ---------------------------------------------------------------------------
if [ "$SKIP_IAM" = false ]; then
  USER_EMAIL="${USER_EMAIL:-$(gcloud config get-value account 2>/dev/null || true)}"
  [ -n "$USER_EMAIL" ] || die "No active gcloud account. Run 'gcloud auth login' or set USER_EMAIL."

  step "Setting up service account $SA (as $USER_EMAIL)"
  if gcloud iam service-accounts describe "$SA" --project "$PROJECT" >/dev/null 2>&1; then
    ok "service account exists"
  else
    gcloud iam service-accounts create "$SA_NAME" --project "$PROJECT" \
      --display-name "prod-reader MCP (read-only)" >/dev/null
    ok "service account created"
  fi

  iam_retry gcloud projects add-iam-policy-binding "$PROJECT" \
    --member "serviceAccount:$SA" --role roles/datastore.viewer --condition None >/dev/null
  ok "Firestore: read-only (roles/datastore.viewer)"

  iam_retry gcloud storage buckets add-iam-policy-binding "$BUCKET" \
    --member "serviceAccount:$SA" --role roles/storage.objectViewer >/dev/null
  ok "Storage: read-only (roles/storage.objectViewer on $BUCKET)"

  iam_retry gcloud iam service-accounts add-iam-policy-binding "$SA" --project "$PROJECT" \
    --member "user:$USER_EMAIL" --role roles/iam.serviceAccountTokenCreator >/dev/null
  ok "$USER_EMAIL may act as the service account"

  gcloud services enable cloudresourcemanager.googleapis.com --project "$PROJECT" >/dev/null
  ok "Cloud Resource Manager API enabled (used for the read-only self-check)"
fi

# ---------------------------------------------------------------------------
step "Signing in as the service account (a browser window will open)"
mkdir -p "$CRED_DIR"
CLOUDSDK_CONFIG="$CRED_DIR" gcloud auth application-default login \
  --impersonate-service-account "$SA" --quiet
CLOUDSDK_CONFIG="$CRED_DIR" gcloud auth application-default set-quota-project "$PROJECT" --quiet >/dev/null 2>&1 \
  || warn "could not set the quota project (usually harmless)"
[ -f "$CRED_FILE" ] || die "Expected credentials at $CRED_FILE, but none were written."
ok "credentials saved to $CRED_FILE (git-ignored)"

# ---------------------------------------------------------------------------
step "Verifying read access and that writes are impossible"
# New IAM grants can take a minute to apply, so retry a few times.
verified=false
for attempt in 1 2 3 4 5 6; do
  if GOOGLE_APPLICATION_CREDENTIALS="$CRED_FILE" PROD_READER_PROJECT="$PROJECT" \
     node "$ROOT/mcp/prod-reader/verify.mjs"; then
    verified=true
    break
  fi
  [ "$attempt" -lt 6 ] && { warn "not ready yet (IAM can take a minute); retrying in 20s…"; sleep 20; }
done
[ "$verified" = true ] || die "Verification failed. Re-run with --skip-iam in a few minutes; if it keeps failing, the message above says what's missing."

# ---------------------------------------------------------------------------
if [ "$REGISTER_CLAUDE" = true ]; then
  step "Registering with Claude Code"
  if command -v claude >/dev/null; then
    (cd "$ROOT" && claude mcp remove childbooks-prod --scope local >/dev/null 2>&1 || true)
    (cd "$ROOT" && claude mcp add childbooks-prod --scope local \
      -e GOOGLE_APPLICATION_CREDENTIALS="$CRED_FILE" \
      -e PROD_READER_PROJECT="$PROJECT" \
      -e PROD_READER_REQUIRE_READONLY_IAM=true \
      -- node "$SERVER" >/dev/null)
    ok "added as 'childbooks-prod' (local scope: only you, only this repo)"
  else
    warn "claude CLI not found. Register it in your MCP client with:"
    echo "      command: node $SERVER"
    echo "      env:     GOOGLE_APPLICATION_CREDENTIALS=$CRED_FILE"
    echo "               PROD_READER_PROJECT=$PROJECT"
    echo "               PROD_READER_REQUIRE_READONLY_IAM=true"
  fi
fi

step "Done"
echo "    Start Claude Code in $ROOT and ask, for example:"
echo "    \"Look at project <id>. The user had problems in the chat. Walk me through what happened.\""
