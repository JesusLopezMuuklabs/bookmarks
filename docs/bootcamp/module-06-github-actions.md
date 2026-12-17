# Module 06 — GitHub Actions: Continuous Integration

## Objective
Add a continuous integration (CI) workflow that checks every pull request automatically. The workflow
typechecks the backend, builds the frontend, runs the Vitest suites for the server and the web app, and
then runs the Playwright end-to-end (E2E) tests. A reviewer then gets an automated pass or fail signal
before reading the code. The workflow is in `.github/workflows/ci.yml`.

## What CI is
Continuous integration means building and testing every change automatically, in a clean environment,
before it is merged. It catches problems that a local run can hide: a dependency that is installed only
on one machine, a file that was never committed, or a test that someone forgot to run. The project
already requires running the tests before a task is called done (`CLAUDE.md`). CI makes that rule
visible and repeatable on every pull request.

## Architecture

```mermaid
flowchart TD
  A[Pull request opened,<br/>synchronized or reopened] --> B{Concurrency group<br/>ci-pr-PR_NUMBER}
  B -- older run in progress --> X[Older run cancelled]
  B --> C[Job: checks<br/>ubuntu-latest, 15 min]
  C --> C1[checkout + setup-node 20<br/>npm cache]
  C1 --> C2[npm ci]
  C2 --> C3[Typecheck backend<br/>tsc -p server/tsconfig.json]
  C2 --> C4[Build frontend<br/>tsc && vite build]
  C2 --> C5[Test server<br/>Vitest]
  C2 --> C6[Test web<br/>Vitest]
  C3 & C4 & C5 & C6 --> D{All steps<br/>succeeded?}
  D -- no --> F[checks fails<br/>e2e is skipped]
  D -- yes --> E[Job: e2e<br/>ubuntu-latest, 20 min]
  E --> E1[checkout + setup-node 20<br/>npm ci]
  E1 --> E2[Install Chromium<br/>and system dependencies]
  E2 --> E3[Playwright E2E tests]
  E3 --> E4[Upload Playwright artifacts<br/>unless cancelled]
  E4 --> G[Status reported on the PR]
  F --> G
```

## Workflow file and YAML basics
A workflow is a YAML file in `.github/workflows/`. YAML uses indentation for nesting, `key: value` for
maps and `-` for list items. The top-level keys in this workflow are:

| Key | Purpose |
|---|---|
| `name` | Name shown in the Actions tab and in the PR checks list |
| `on` | Events that start the workflow (triggers) |
| `permissions` | Scopes of the `GITHUB_TOKEN` for this workflow |
| `concurrency` | Rule that stops more than one run of the same group at a time |
| `jobs` | The units of work, each on its own runner |

```yaml
name: Continuous Integration
```

## Triggers
```yaml
on:
  pull_request:
    types: [opened, synchronize, reopened]
```

- `opened`: a new pull request is created.
- `synchronize`: new commits are pushed to the PR's head branch.
- `reopened`: a closed PR is opened again.

For `pull_request` events, GitHub checks out a merge commit of the PR branch into the base branch, so
the tests run against the result of the merge, not only the branch alone. The workflow has no `push`
trigger and no `workflow_dispatch`, so it does not run after a merge to `main` and cannot be started
by hand.

## Jobs, steps and runners
- A **job** is a group of steps that runs on one runner. Jobs run in parallel by default; `needs`
  makes them run in order.
- A **step** is either an action (`uses`) or a shell command (`run`). Steps in a job run in order and
  share the job's file system.
- A **runner** is the machine that runs a job. `runs-on: ubuntu-latest` uses a fresh GitHub-hosted
  Ubuntu virtual machine, which is thrown away after the job. Nothing persists between jobs unless it
  is cached or uploaded as an artifact.

This workflow has two jobs, `checks` and `e2e`, each with a time limit:

```yaml
jobs:
  checks:
    runs-on: ubuntu-latest
    timeout-minutes: 15
  ...
  e2e:
    needs: checks
    runs-on: ubuntu-latest
    timeout-minutes: 20
```

`timeout-minutes` cancels a job that hangs, for example a dev server that never becomes ready, instead
of letting it run for the default 360 minutes.

## `uses`, `with` and `run`
| Keyword | Meaning | Example from the workflow |
|---|---|---|
| `uses` | Runs a published action, at a version tag | `actions/checkout@v4` |
| `with` | Inputs passed to that action | `node-version: 20`, `cache: npm` |
| `run` | Runs a shell command on the runner (bash on Ubuntu) | `npm ci` |

```yaml
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm

      - name: Install dependencies
        id: install
        run: npm ci
```

- `actions/checkout@v4` clones the repository into the runner's workspace.
- `actions/setup-node@v4` installs Node.js 20 and sets up the npm cache.
- `actions/upload-artifact@v4` uploads files from the runner (see Artifacts).

## Variables and expressions
Expressions use `${{ ... }}` and are evaluated by GitHub before the step runs. The workflow uses these
contexts:

| Expression | Value |
|---|---|
| `github.event.pull_request.number` | Number of the PR that started the run |
| `github.run_attempt` | 1 for the first run, then 2, 3… on each re-run |
| `steps.install.outcome` | Result of the step with `id: install` (`success`, `failure`, …) |
| `!cancelled()` | True unless the run was cancelled |

GitHub also sets default environment variables on the runner. One matters here: `CI=true`. The
Playwright config reads it:

```ts
forbidOnly: !!process.env.CI,
```

So in CI a test left with `test.only` fails the run instead of silently skipping the other tests.

The workflow defines no custom `env:` variables.

## Secrets and `GITHUB_TOKEN`
The workflow uses **no repository secrets**. It needs no tokens, keys or passwords: it installs public
packages and runs tests against local servers.

GitHub creates a `GITHUB_TOKEN` automatically for every run. The workflow does not reference it
directly, but `actions/checkout` uses it by default to clone the repository. The token expires when the
job ends.

For pull requests from forks, GitHub does not pass repository secrets to the workflow and gives
`GITHUB_TOKEN` read-only access, whatever the workflow asks for.

## Permissions
```yaml
permissions:
  contents: read
```

This sets the `GITHUB_TOKEN` to the least privilege the workflow needs: read the repository contents.
Every scope not listed (issues, pull requests, packages, …) is set to none. The workflow cannot push
commits, comment on the PR or create releases, even if an action it uses is compromised.

## Dependency installation: `npm ci`
`npm ci` is used instead of `npm install` because it:
- installs exactly the versions in `package-lock.json`, and fails if the lock file and `package.json`
  do not match;
- deletes any existing `node_modules` first, so the install is clean;
- never writes to `package-lock.json`.

The root `package.json` declares the `server` and `web` workspaces, so one `npm ci` at the root installs
the dependencies of both.

## Caching
```yaml
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
```

`cache: npm` caches npm's download cache (`~/.npm`), keyed on the hash of `package-lock.json`. It does
**not** cache `node_modules`: `npm ci` still runs, but takes packages from the local cache instead of
the registry. When the lock file changes, the key changes and the cache is rebuilt.

The Playwright browser (Chromium) is not cached. It is downloaded on every `e2e` run.

## Concurrency
```yaml
concurrency:
  group: ci-pr-${{ github.event.pull_request.number }}
  cancel-in-progress: true
```

Each PR has its own group. When a new commit is pushed while a run for the same PR is still going, the
older run is cancelled and only the latest commit is tested. Runs for different PRs do not affect each
other.

## Job dependencies: `needs`
```yaml
  e2e:
    needs: checks
```

`e2e` starts only after `checks` succeeds. If `checks` fails, `e2e` is skipped. The E2E tests are the
slowest and most expensive part (browser install, three servers), so they run only when the cheaper
checks have passed. Because each job has its own runner, `e2e` repeats `checkout`, `setup-node` and
`npm ci`.

## Static analysis
The static analysis in this workflow is TypeScript type checking. There is no linter (ESLint) step.

```yaml
      - name: Typecheck backend
        if: ${{ !cancelled() && steps.install.outcome == 'success' }}
        run: npx --no -- tsc -p server/tsconfig.json

      - name: Build frontend
        if: ${{ !cancelled() && steps.install.outcome == 'success' }}
        run: npm run build -w web
```

- **Backend**: `tsc -p server/tsconfig.json` type checks the server. `--no` stops `npx` from downloading
  a package from the registry if `tsc` is not installed locally. It fails instead of silently running
  an unrelated `tsc` package (the same risk found in Module 05).
- **Frontend**: the `web` build script is `tsc && vite build`, so the frontend is type checked first,
  then bundled. A type error or a bundling error fails the step.

## Tests
```yaml
      - name: Test server
        if: ${{ !cancelled() && steps.install.outcome == 'success' }}
        run: npm run test:server

      - name: Test web
        if: ${{ !cancelled() && steps.install.outcome == 'success' }}
        run: npm run test:web
```

Both run `vitest run` (a single run, no watch mode) in their workspace.

The condition `!cancelled() && steps.install.outcome == 'success'` is on every check after the install.
By default a step is skipped as soon as an earlier step fails. With this condition, all four checks
run whenever the install succeeded, so one run reports every failing check, not only the first one. If
`npm ci` fails, they are all skipped, since they could not work without dependencies.

The E2E job:

```yaml
      - name: Install Chromium and system dependencies
        run: npm run e2e:install -- --with-deps

      - name: Run E2E tests
        run: npm run test:e2e
```

- `e2e:install` is `playwright install chromium`. `--with-deps` also installs the Linux system
  libraries Chromium needs on a fresh runner.
- `test:e2e` is `playwright test -c tests/e2e/playwright.config.ts`. The config starts three servers
  (API on port 3001, the legacy pre-tags API on 3002, Vite on 5173), runs the tests with one worker and
  no retries, and uses a fresh temporary directory for the databases.

## Artifacts
```yaml
      - name: Upload Playwright artifacts
        if: ${{ !cancelled() }}
        uses: actions/upload-artifact@v4
        with:
          name: playwright-pr-${{ github.event.pull_request.number }}-attempt-${{ github.run_attempt }}
          path: |
            playwright-report/
            reports/results/playwright.json
            test-results/
          if-no-files-found: ignore
          retention-days: 14
```

- `if: !cancelled()` uploads the files even when the E2E tests fail, which is when they are most
  useful.
- The name includes the PR number and the attempt number, so a re-run does not collide with the
  artifact of an earlier attempt.
- The paths match the Playwright config: the HTML report, the JSON results and `test-results/` (traces
  and screenshots, kept only for failed tests).
- `if-no-files-found: ignore` means the step does not fail when a path is missing. A green upload step
  therefore does **not** prove that an artifact exists. Check the run summary page to confirm it.
- Artifacts are deleted after 14 days.

## Exit codes
Every `run` command reports success or failure through its exit code. `0` means success; any other
value fails the step. A failed step fails its job, and a failed job marks the PR check as failed. The
tools used here follow that convention: `npm ci`, `tsc`, `vite build`, `vitest run` and `playwright test`
all exit with a non-zero code on an error or on a failed test.

| Situation | Effect |
|---|---|
| `npm ci` fails | Every check in `checks` is skipped, `checks` fails, `e2e` is skipped |
| A typecheck, build or test step fails | The other checks still run, `checks` fails, `e2e` is skipped |
| `playwright test` fails | Artifacts are still uploaded, `e2e` fails |
| A job exceeds its `timeout-minutes` | The job is cancelled and reported as failed |
| A new commit arrives on the PR | The running workflow is cancelled (concurrency) |

## Results

> The values below must come from runs that were actually observed. Fields marked
> **Pending** have no evidence yet and must not be read as passing.

### Local results
Commands, run from the repository root:

```bash
npm ci
npx --no -- tsc -p server/tsconfig.json
npm run build -w web
npm run test:server
npm run test:web
npm run e2e:install
npm run test:e2e
```

| Check | Result |
|---|---|
| `npm ci` | Pending |
| Typecheck backend | Pending |
| Build frontend | Pending |
| Test server | Pending |
| Test web | Pending |
| E2E tests | Pending |

### GitHub results
| Item | Result |
|---|---|
| Pull request | Pending |
| Workflow run | Pending |
| `checks` job | Pending |
| `e2e` job | Pending |
| Duration | Pending |
| Playwright artifact | Not confirmed (pending evidence from the run summary) |

### Actions runtime warning
GitHub has announced the deprecation of the Node.js runtime that some `@v4` actions run on. When that
applies, the run summary shows an annotation saying that the listed actions run on a deprecated Node.js
version and will be forced to a newer one.

| Item | Result |
|---|---|
| Warning shown in the run | Pending |
| Exact text | Pending |
| Actions listed | Pending |

If the warning appears, the fix is to update the listed actions to the next major version that runs on
the supported runtime. That is a change to `ci.yml` and should be its own commit, after checking the
release notes of each action.

## Security considerations
- Least privilege: `GITHUB_TOKEN` has only `contents: read`.
- No secrets are used, so there is nothing for a malicious PR to leak.
- The trigger is `pull_request`, not `pull_request_target`. Code from a fork runs without secrets and
  with a read-only token. `pull_request_target` would run with the base repository's privileges and is
  dangerous when combined with checking out untrusted code.
- `npm ci` installs exactly what the lock file pins, and `npx --no` stops unexpected downloads.
- Actions are pinned by major version tag (`@v4`), not by commit SHA. A tag can be moved, so pinning to
  a full SHA is stronger supply-chain protection, at the cost of manual updates.
- `npm ci` runs package install scripts (for example the native build of `better-sqlite3`). A malicious
  dependency added in a PR could run code on the runner. With no secrets and a read-only token, the
  damage is limited to that run.
- Artifacts can be downloaded by anyone with read access to the repository. They hold test output, not
  credentials.

## Limitations
- Only pull requests are checked. There is no run on `push` to `main`, so a broken merge result after
  several PRs land is not caught by this workflow.
- No linter or formatter check; static analysis is limited to TypeScript.
- One environment only: Ubuntu, Node.js 20 and Chromium. Windows, macOS, other Node.js versions,
  Firefox and WebKit are not tested.
- Neither `node_modules` nor the Playwright browser is cached, and `e2e` repeats the install, which adds
  time to every run.
- E2E tests run one at a time (`workers: 1`) with no retries, so a flaky test fails the run.
- The workflow does not block merging by itself. To require it, add the checks as required status
  checks in a branch protection rule or ruleset for `main`.

## Steps to reproduce
1. Create `.github/workflows/ci.yml` with the content shown in this module.
2. Optional: run the local commands from "Local results" to check that the project passes before
   pushing.
3. Push a branch and open a pull request against `main`.
4. Open the PR's **Checks** tab, or the repository's **Actions** tab, and watch the `checks` job, then
   the `e2e` job.
5. Push another commit while the run is in progress and confirm that the older run is cancelled.
6. When `e2e` finishes, open the run summary and check the **Artifacts** section for
   `playwright-pr-<number>-attempt-<n>`.
7. Check the run's annotations for the Actions runtime warning and record the exact text.
8. Optional: in the repository settings, make `checks` and `e2e` required status checks for `main`.
