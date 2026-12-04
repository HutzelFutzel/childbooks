---
name: dev-workflow
description: Git branching workflow for this repository. Use at the start of every coding session before changing files, and whenever creating, naming, committing to, pushing, or merging a branch, or opening a pull request. Covers branching from develop, one branch per session, branch naming, and how work gets back into develop and main.
---

# Dev Workflow

How work moves through this repository. Follow it in every session that changes code, config or docs.

## Branch model

| Branch | Role | Who writes to it |
| --- | --- | --- |
| `main` | Production. A push deploys the backend (`deploy.yml`) and the frontend (Firebase App Hosting). | Only the **Release** workflow (`release.yml`). Never commit, push or open a PR to it by hand. |
| `develop` | Integration branch. CI (`ci.yml`) runs on every push and PR. | Merges of reviewed session branches. Never commit to it directly. |
| `<type>/<slug>` | One per session. | The session that created it. |

## Rules

1. **Always branch from the latest `develop`.** Never from `main`, and never from another session's branch unless the user asks for that explicitly.
2. **One branch per session.** At the start of a session, before the first edit, create a new branch. Keep every commit of that session on it. Do not reuse a branch from an earlier session unless the user asks to continue that work.
3. **Never commit directly to `develop` or `main`.**
4. **Never force-push** a branch that has been pushed, and never rewrite another session's history.

## Starting a session

```bash
git fetch origin develop
git switch -c <type>/<slug> origin/develop
```

If the working tree has uncommitted changes when the session starts, stop and ask the user what to do with them before switching.

If the user asks to continue existing work on a named branch, check it out instead and bring it up to date:

```bash
git fetch origin develop <branch>
git switch <branch>
git merge --no-edit origin/develop
```

## Naming branches

Format: `<type>/<slug>`

- `<type>`, one of:
  - `feature` – new user-facing capability
  - `fix` – bug fix
  - `refactor` – restructuring without behaviour change
  - `redesign` – visual or UX rework of an existing screen
  - `chore` – tooling, dependencies, CI, config
  - `docs` – documentation only
- `<slug>`: 2–5 words, lowercase, kebab-case, describing the outcome, not the activity.
  - Only `a-z`, `0-9` and `-`. No dates, ticket numbers optional at the start (`fix/123-safari-library-hang`).
  - Keep the whole name under ~50 characters.

Good: `feature/lazy-book-creation`, `fix/safari-library-loading`, `redesign/story-editor`, `chore/gemini-4-thinking-levels`

Bad: `develop2`, `my-changes`, `Fix_Bug`, `feature/updates`, `claude/admiring-mendel-xsz7ql`

Pick the name from the user's first request. If the session's scope turns out different from the name, that is fine: do not rename a pushed branch.

## Committing

- Small, focused commits. Subject line in the imperative, ≤ 72 characters, describing the change for a reader of `git log` (e.g. "Stop the studio hanging on 'Loading your library…' in Safari").
- Run the relevant checks before pushing (typecheck, lint, tests of the package you changed).
- Never commit secrets (`.env`, service account keys, credentials).

## Pushing

```bash
git push -u origin <type>/<slug>
```

If the push is rejected because the remote has commits you lack, merge them (`git fetch origin <branch> && git merge --no-edit FETCH_HEAD`) and push again. Do not force-push.

## Getting work into develop

- When the session's work is done, open a pull request from the session branch **into `develop`** (only when the user asks for a PR).
- Before opening it, merge the latest `origin/develop` into the branch and make sure CI passes.
- After the PR merges, the branch is finished: further work goes on a new branch from `develop`.

## Getting work into main

Not done from a session. A release is cut by running the **Release** workflow on a `develop` commit, which fast-forwards `main` and triggers the deploys.
