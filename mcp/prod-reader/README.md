# prod-reader — read-only MCP server for production

An MCP server that lets Claude (Claude Code, Claude Desktop, or any other MCP client) **read**
production data for the Firebase project `childbook-60f89`. It is meant for:

1. **Debugging**: "a user says the chat went wrong in project X. What happened?"
2. **Admin dashboard support**: looking up users, books, runs, costs and logs, and
   prototyping admin views before building them.

It cannot write. That is enforced twice: once in code (see `src/db.ts`) and once by
running it as a viewer-only service account (see [Credentials](#credentials)).

## What you can ask

> "Look at project `abc123`. The user says the guide ignored what they said about their
> daughter. Walk me through the chat and what the interpreter decided at each step."

Claude would typically call `project_overview`, then `project_chat` with
`withInterpreter: true`, then `project_decisions` with `onlyProblems: true`, then
`project_logs`, then `view_image` for pictures the user complained about.

## Tools

| Tool | What it returns |
|---|---|
| `project_find` | Owner uid(s) of a project id, plus the path of every document belonging to it |
| `project_overview` | A one-call health check: owner, mirror (milestones, cost), book summary, counts, and the last failures in chat, turns, runs, jobs and logs |
| `project_timeline` | Milestones, chat, interpreter turns, UI events, action runs, jobs and logs merged into one chronological list. Filter with `since`, `until` and `include` |
| `project_chat` | The transcript exactly as the user saw it. With `withInterpreter`, each reader message also shows the AI's reading of it |
| `project_decisions` | The interpreter's turn log: intent, claims plus the quoted evidence, commands (agent tool calls), refusals, repairs, failures, model, latency and the browser-reported outcome |
| `project_document` | The stored book JSON: a summary and outline, a dotted `path`, or `full` |
| `project_runs` | The metered AI actions: models, calls, failures by step, cost, sparks and outcome |
| `project_jobs` | Image generation jobs. With `jobId`, one job with its tasks |
| `project_logs` | `systemLogs` entries for the book, with severity and event-prefix filters |
| `user_find` | Look up a user by uid, email or display name |
| `user_overview` | Profile, books, sparks ledger, payments, orders and recent errors |
| `get_document` | Any document by path. Store docs are JSON-decoded |
| `query_collection` | Any read-only query: where, orderBy, select, collection groups, `@time:<ISO>` values |
| `count_documents` | A server-side count, which reads no documents |
| `list_collections` | Root collections, or the sub-collections of a document |
| `storage_list` / `view_image` | List Storage objects, or return a book image inline so Claude can look at it |
| `whoami` | The project and bucket in use, and whether the credentials could write |

### Where the data comes from

Every book belongs to a user, and every path below is under that user except the
top-level collections:

| Data | Path | Retention |
|---|---|---|
| The book | `users/{uid}/store/project%3A{projectId}` (JSON in `json`) | permanent |
| Chat the user saw | `users/{uid}/store/guide%3A{projectId}` | permanent |
| AI interpretation of each message | `users/{uid}/guideTurns` | 90 days (TTL) |
| UI events (taps, undo, errors, price shown) | `users/{uid}/guideEvents` | 90 days |
| Metered AI actions | `actionRuns` | permanent |
| Image jobs | `users/{uid}/jobs/{jobId}/tasks` | — |
| Logs | `systemLogs` | 30 days for info/warn, 90 days for errors |
| Admin mirror (milestones, cost) | `projects/{uid}__{projectId}` | permanent |

A bare project id is resolved to its owner through the `projects` mirror. If the book
has no mirror, it falls back to `actionRuns` and then `systemLogs`. The admin dashboard's
`uid__projectId` key also works anywhere a project id is accepted.

## Setup

Shortcut: `yarn setup:mcp` runs every step below (service account, roles, sign-in,
verification, Claude Code registration). Re-runnable; `--skip-iam` on a second machine.

### Credentials

Create a service account that can **only read**, then impersonate it. Do this once
per project:

```bash
PROJECT=childbook-60f89
SA=prod-reader@$PROJECT.iam.gserviceaccount.com
```

```bash
gcloud iam service-accounts create prod-reader --project $PROJECT --display-name "prod-reader MCP (read-only)"
```

```bash
gcloud projects add-iam-policy-binding $PROJECT --member serviceAccount:$SA --role roles/datastore.viewer
```

```bash
gcloud storage buckets add-iam-policy-binding gs://$PROJECT.firebasestorage.app --member serviceAccount:$SA --role roles/storage.objectViewer
```

Let yourself impersonate the account (replace the email with your own Google account):

```bash
gcloud iam service-accounts add-iam-policy-binding $SA --project $PROJECT --member user:YOU@example.com --role roles/iam.serviceAccountTokenCreator
```

Next, create Application Default Credentials that impersonate the service account. Keep
them in a repo-local folder that git ignores, so they don't replace the dev ADC in
`.gcloud/` or your machine-wide ADC:

```bash
CLOUDSDK_CONFIG=$PWD/.gcloud-prod-reader gcloud auth application-default login --impersonate-service-account $SA
```

```bash
CLOUDSDK_CONFIG=$PWD/.gcloud-prod-reader gcloud auth application-default set-quota-project $PROJECT
```

On startup the server asks IAM which permissions it holds. If the credentials could
write, it logs a warning. With `PROD_READER_REQUIRE_READONLY_IAM=true` it refuses to start
instead. The check uses the Cloud Resource Manager API.

### Install and register

From the repo root:

```bash
yarn install
```

Register the server with Claude Code. `local` scope means only you, in this repo:

```bash
claude mcp add childbooks-prod --scope local \
  -e GOOGLE_APPLICATION_CREDENTIALS=$PWD/.gcloud-prod-reader/application_default_credentials.json \
  -e PROD_READER_REQUIRE_READONLY_IAM=true \
  -- node $PWD/mcp/prod-reader/run.mjs
```

`run.mjs` rebuilds from source, which takes about 100 ms, and then starts the server. It
prints nothing to stdout except the protocol. Don't launch it with `yarn start`: yarn
echoes the command it runs onto stdout, and that corrupts the MCP stream.

For Claude Desktop or another client, use the same command, arguments and
environment variables in its `mcpServers` config.

### Configuration

| Variable | Default | |
|---|---|---|
| `GOOGLE_APPLICATION_CREDENTIALS` | ADC lookup | Path to the impersonating ADC file described above |
| `PROD_READER_PROJECT` | `childbook-60f89` | Firebase project to read |
| `PROD_READER_BUCKET` | `<project>.firebasestorage.app` | Storage bucket |
| `PROD_READER_REQUIRE_READONLY_IAM` | `false` | Refuse to start if the credentials can write, or if that can't be verified |
| `PROD_READER_MAX_CHARS` | `120000` | Cap on the size of one tool result |
| `PROD_READER_AUDIT_LOG` | off | A local file that gets one JSON line per tool call (arguments, duration, status) |

## Privacy

This server reads real people's personal data: what parents typed, children's names
and photos. A few things follow from that:

- Only run it where you would open the admin dashboard.
- The audit log is local because the server never writes to production, not even to
  record that it read something. Turn `PROD_READER_AUDIT_LOG` on if you want a record.
- `guideTurns`, `guideEvents` and `systemLogs` expire. For an old complaint, the
  interpreter's reasoning may be gone. The chat transcript and the book are kept.

## Development

- `yarn workspace prod-reader-mcp typecheck` runs the type check.
- To run the smoke test, start the Firestore emulator in another shell and then run it.
  The test seeds a sample book and calls every tool through a real MCP client:

```bash
firebase emulators:start --only firestore --project demo-test
```

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 yarn smoke:mcp
```

Code layout:

- `src/db.ts`: the only module that touches Firestore and Storage. It exposes reads only.
- `src/project.ts`: resolves a project id to its owner, loads each data source, and summarizes it.
- `src/tools/*`: the tool definitions. Add new tools here; they only get data through `db.ts`.
