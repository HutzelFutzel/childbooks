---
name: config-keys
description: Where a new key, token, credential, URL or environment setting must live so an admin can configure it from the dashboard, and how its absence must be warned about instead of failing silently. Use whenever code starts reading a new API key, secret, webhook secret, publishable/public key, client id, endpoint URL, env var (process.env, SERVER_ENV_VARS, NEXT_PUBLIC_*), or a per-environment (sandbox/live) value; when integrating a new third-party service; when a feature should "fall back" or "no-op" while something is unset; or when touching secretRegistry.ts, integrationSettings.ts, serverEnv.ts, apphosting.yaml, functions/.env.* or the admin Secrets page.
---

# Keys and settings

Every value the code needs from outside (a key, a token, an endpoint, a limit) must be **configurable by an admin** and **visible when missing**. A feature that quietly falls back because a key is empty is a bug: nobody notices that in-app payment, email or a webhook is off.

The failure this prevents: a value added only as an env var in one file. It works on the developer's machine, is empty in production, and the feature silently degrades.

## 1. Pick the home

| The value is… | Home | Admin edits it in | Read through |
| --- | --- | --- | --- |
| **Secret** (API secret, webhook signing secret, token, password) | `SECRET_DEFS` in `functions/src/secretRegistry.ts` (value in Secret Manager) | System → Secrets (tested against the provider before saving) | `serverConfig()` / `getSecret()`, never `process.env` |
| **Not secret, can change at runtime** (publishable key, endpoint URL, a limit, a per-env id) | `functions/src/integrationSettings.ts` (`adminSettings/integrations`) | System → Secrets → Integration settings | `integrations()` (setting → env var fallback → default) |
| **A product or business switch** (on/off, wording, prices) | its own `appConfig/<doc>` (public) or `adminSettings/<doc>` (private), with an admin route + card | the screen of that feature | that feature's store / cached getter |
| **Deploy-time only** (read once at module load: concurrency, timeouts, App Check) | `functions/.env.<projectId>` | not editable (say so in the doc comment) | `process.env` at load |
| **Needed by the browser at build time** | `NEXT_PUBLIC_*` in `apphosting.yaml` + `books-frontend/.env.example` | not editable | `process.env.NEXT_PUBLIC_*` |

Defaults:
- Prefer the dashboard. Use deploy-time or `NEXT_PUBLIC_*` only when the value is truly read before any request (say why in a comment).
- A value the **browser** needs but that can change (like a Stripe publishable key) is NOT `NEXT_PUBLIC_*`: keep it in integration settings and send it to the client in the response that needs it.
- Per-environment values come in pairs (`…Sandbox…` / `…Live…`); only the **active** environment's (`serverConfig().stripe.env`) is required.
- Secrets are never sent to the client, logged, or put in Firestore.

## Where a VALUE goes (no merge conflicts)

| Who needs the value | Put it in | How |
| --- | --- | --- |
| Only this developer's machine (any secret, key, flag) | `functions/.env.local` / `books-frontend/.env.local` (gitignored) | `yarn env:set NAME value` (`yarn env:list` shows what's set, masked) |
| A deployed environment, secret | Secret Manager | Admin → System → Secrets, or `yarn setSecrets` from `.env.local` |
| A deployed environment, non-secret runtime setting | `adminSettings/integrations` | Admin → System → Secrets → Integration settings |
| Every deploy, never secret, read at load time | `functions/.env.<projectId>` (committed) | A commit, made deliberately |

Rules for agents:
- **Never tell the user to paste a value into a committed file.** Personal values in a shared file are what cause merge conflicts and leaked keys. Give them the `yarn env:set` command, or the admin page for deployed environments.
- **Don't rewrite lines in `functions/.env.<projectId>` that a person may have edited.** Add new blocks at the end; put explanations in `functions/.env.example`.
- `yarn check:secrets` fails if the committed env file has conflict markers, unreadable lines, or a value for any registered secret. `yarn dev` refuses to start on an unreadable env line and names it (Firebase itself only says "Failed to load environment variables").

## 2. Add it

### A secret
1. Entry in `SECRET_DEFS`: `group`, `label`, `hint` (where to find it), `required` (feature broken without it?), `envSlot` for sandbox/live, `test` (a live provider check, or `"none"` + `format`), `warning` if changing it has side effects.
2. Read it only through `serverConfig()` (add it to `SERVER_ENV_VARS` and the typed config in `books-frontend/src/core/config/serverEnv.ts`) or `getSecret()`.
3. `scripts/secret-invariants.ts` section C: prove the value reaches the place it's for. `yarn check:secrets` fails until something reads it and the coverage check passes.
4. Local dev: document it in `functions/.env.example`. The emulator reads secrets from `functions/.env.local` only (gitignored, hidden in Finder); tell the user to run `yarn env:set NAME`.

### A non-secret setting
1. Field in the zod `schema` of `integrationSettings.ts`, with validation (`regex`, `url().startsWith("https://")`, `min/max`).
2. `resolveIntegrations`: setting → old env var (if one existed) → default. Pure, so it's testable.
3. If the setting is needed in the active environment, add it to `missingIntegrations` with a message saying **what stops working**.
4. Admin UI: the field in `IntegrationSettingsCard` (`books-frontend/src/ui/admin/tabs/SecretsPanel.tsx`): label, placeholder showing the expected shape, hint with the value in use (last few chars for keys) and where it comes from, `error` when it's listed as missing.
5. Server code reads `await integrations()` (cached a minute), never `process.env` directly.
6. Invariants in `scripts/secret-invariants.ts`: setting beats env, env fallback works, missing is reported for the active env only.

### A feature switch
Public doc readable by the client (`firestore.rules` already allows `appConfig/*` except the private list), written only by the server through an admin route gated in `functions/src/permissions.ts` (`ROUTE_RULES`), registered in `functions/src/app.ts`. The route must **refuse to switch on** what can't work (e.g. no key yet) with a 409 that names the fix.

## 3. Warn when it's missing

Every new value gets at least one visible warning, in the place an admin would look:

| Where | How |
| --- | --- |
| The admin field itself | `missingIntegrations` message + field `error`; secrets show "missing" in red when `required`. |
| The feature's own admin card | a warning box with what to set and where (see `ui/admin/analysis/CheckoutUiCard.tsx`). |
| A provider's health report | a `warn` check (optional) or `fail` (required) with a `fix` naming the dashboard location, e.g. `stripeHealth()` in `functions/src/stripe.ts`. |
| Dev | if the feature falls back, log once on the server which value is missing. |

Wording: say what the buyer or admin experiences ("buyers pay on Stripe's page", "emails are not sent"), then where to set it ("Admin → System → Secrets → Integration settings"). Never only a variable name.

## 4. Before finishing

- [ ] No new direct `process.env.X` read for a secret or a runtime setting.
- [ ] The value is editable in the admin (or the comment says why it is deploy-time).
- [ ] A missing value shows a warning in the admin, and the feature's fallback is safe (it degrades, doesn't break or mislead, e.g. legal wording that assumes the feature is on).
- [ ] `functions/.env.example` (and `books-frontend/.env.example` for `NEXT_PUBLIC_*`) documents it.
- [ ] `yarn check:secrets`, `yarn check:env`, `yarn check:admin-routes` (rebuild with `npm run build:admin-search` if it says stale), typecheck both workspaces.
- [ ] Tell the user exactly where to set it: which dashboard page, or which file, and for which environment (sandbox / live).

Example of the whole pattern: Stripe publishable keys (`stripeSandboxPublishableKey` / `stripeLivePublishableKey` in `integrationSettings.ts`, read in `functions/src/checkoutUi.ts`, warned in Integration settings, the "Where buyers pay" card and the Stripe health check).
