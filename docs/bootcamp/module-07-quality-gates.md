# Module 07 — Automated Validation & Quality Gates

## Objective
Turn the continuous integration (CI) workflow from Module 06 into a set of **quality gates**: mandatory
checks that a pull request (PR) must pass before it can be merged into `main`. The module also makes
every run leave evidence behind. That evidence is JUnit XML reports for the backend and frontend
tests, the existing Playwright reports, artifacts that are uploaded even when tests fail, and an
Execution Summary written from real results.

The workflow is still `.github/workflows/ci.yml`. The `checks` → `e2e` structure from Module 06 is kept,
as are its triggers, permissions and concurrency. No dependencies were added, because Vitest and
Playwright already include the reporters used here.

A controlled fault injection then showed that a failing gate blocks the merge, and that reverting the
fault lets the merge through again.

## Automated validation fundamentals
Automated validation means the same checks run on every change, in a clean environment, with a result
that a machine can read. Three properties matter:

| Property | Meaning | How this workflow provides it |
|---|---|---|
| Repeatable | Same input gives the same result | Fresh Ubuntu runner, `npm ci` from the lock file |
| Machine-readable | The result is a status, not a person's opinion | Exit codes, then job conclusions, then check status |
| Evidenced | The result can be checked afterwards | JUnit XML, Playwright reports, artifacts, step summary |

## Quality gates
A **quality gate** is a condition that must be true before work can move to the next stage. Here,
the next stage is merging into `main`, and the conditions are:

1. The backend type checks (`tsc -p server/tsconfig.json`).
2. The frontend type checks and builds (`tsc && vite build`).
3. The backend Vitest suite passes.
4. The frontend Vitest suite passes.
5. The Playwright end-to-end (E2E) suite passes.

Items 1 to 4 make up the `checks` job and item 5 is the `e2e` job. The YAML only *reports* these
results. They become *gates* when GitHub is told to require them (see Branch protection rules).

| Without gates | With gates |
|---|---|
| A red check is a warning a reviewer can ignore | A red required check disables the merge button |
| Evidence is the console log only | JUnit, Playwright reports and summary are attached to the run |
| Admins can merge anything | "Do not allow bypassing" applies the rules to everyone |

## Execution statuses
GitHub Actions records an **outcome** and a **conclusion** for every step, and a conclusion for every
job. The ones used in this module are:

| Status | Meaning | Typical cause in this workflow |
|---|---|---|
| `success` | Completed with exit code 0 | Tests passed |
| `failure` | Completed with a non-zero exit code | A test, a type check or the injected fault failed |
| `skipped` | Did not run because its `if:` was false | `e2e` after `checks` failed; checks after `npm ci` failed |
| `cancelled` | Stopped before it finished | A newer commit on the same PR (concurrency), a manual cancel or a timeout |

A step's `outcome` is its result before `continue-on-error` is applied, and its `conclusion` is the
result after. This workflow never uses `continue-on-error`, so the two are always the same.

## Status checks vs required status checks
| | Status check | Required status check |
|---|---|---|
| What it is | The result of a job, reported on the PR's commit | A status check named in a branch protection rule |
| Where it is defined | The workflow YAML (job id) | Repository settings on GitHub |
| Effect of a failure | Red mark on the PR, merge still possible | Merge blocked |
| Names in this repo | `checks`, `e2e` | `checks`, `e2e` |

The check name is the job id. Renaming a job in `ci.yml` creates a check with a new name, and the old
required check would then wait forever for a result that never comes. **Keep the job ids `checks` and
`e2e` stable.**

### Why a skipped `e2e` does not block the merge by itself
When `checks` fails, `e2e` is **skipped** because of `needs: checks`. GitHub treats a skipped check as
**not failing**: a required check whose job was skipped does not, on its own, block a merge. If only
`e2e` were required, a PR whose `checks` failed could still be merged.

The merge is blocked because **`checks` is also required, and `checks` is the job that failed.**
Both checks must be required:

- `checks` covers the case where the cheap validations fail and `e2e` never runs.
- `e2e` covers the case where `checks` passes and the browser tests fail.

## Branch protection rules
A branch protection rule (or a ruleset) on `main` is what turns the status checks into gates. It is
configured in the GitHub web interface (**Settings → Branches**), not in the YAML. A workflow cannot
change its own repository's protection rules, and it should not: `GITHUB_TOKEN` has only
`contents: read`.

### Configuration applied
| Setting | Value | Effect |
|---|---|---|
| Protected branch | `main` | |
| Require a pull request before merging | Enabled | No direct pushes to `main` |
| Require approvals | Disabled | No reviewer approval needed (see Limitations) |
| Require status checks to pass | Enabled | Merge waits for the required checks |
| Required checks | `checks`, `e2e` | Both jobs must pass |
| Require branches to be up to date | Enabled | The PR must contain the latest `main`, so the checks test what will actually be merged |
| Do not allow bypassing | Enabled | Administrators follow the same rules |
| Allow force pushes | Disabled | `main` history cannot be rewritten |
| Allow deletions | Disabled | `main` cannot be deleted |

A check name appears in the "required checks" search box only after the check has run at least once
in the repository. Run the workflow on a PR first, then add the checks.

## Pipeline architecture
```mermaid
flowchart TD
  T["pull_request: opened / synchronize / reopened"] --> C
  subgraph C["Job: checks (15 min)"]
    C1[checkout + setup-node 20] --> C2["npm ci (id: install)"]
    C2 --> C3["Typecheck backend (id: typecheck)"]
    C2 --> C4["Build frontend (id: build)"]
    C2 --> C5["Test server + JUnit (id: test_server)"]
    C2 --> C6["Test web + JUnit (id: test_web)"]
    C3 & C4 & C5 & C6 --> C7["Upload JUnit reports (if: !cancelled())"]
    C7 --> C8["Execution summary (if: !cancelled())"]
  end
  C -- success --> E
  C -- failure --> S["e2e: skipped"]
  subgraph E["Job: e2e (20 min, needs: checks)"]
    E1[checkout + setup-node 20 + npm ci] --> E2[Install Chromium]
    E2 --> E3["Run E2E tests (id: e2e_tests)"]
    E3 --> E4["Upload Playwright artifacts (if: !cancelled())"]
    E4 --> E5["Execution summary (if: !cancelled())"]
  end
  C & E & S --> P{"Branch protection on main:<br/>checks and e2e required"}
  P -- all required checks pass --> M[Merge enabled]
  P -- any required check fails --> B[Merge blocked]
```

The `checks` steps run one after another. The arrows from `npm ci` show the dependency on the install
step, not parallel execution: each validation has the condition
`!cancelled() && steps.install.outcome == 'success'`, so a failure in one does not stop the others.

## Step identifiers and outcomes
Module 07 added an `id` to every step whose result the summary reports:

| Step | `id` | Read as |
|---|---|---|
| Install dependencies | `install` | `steps.install.outcome` (already present in Module 06) |
| Typecheck backend | `typecheck` | `steps.typecheck.outcome` |
| Build frontend | `build` | `steps.build.outcome` |
| Test server | `test_server` | `steps.test_server.outcome` |
| Test web | `test_web` | `steps.test_web.outcome` |
| Run E2E tests | `e2e_tests` | `steps.e2e_tests.outcome` |

Outcomes are passed to the summary script through `env:` and never placed directly inside the script
text:

```yaml
        env:
          OUTCOME_TYPECHECK: ${{ steps.typecheck.outcome }}
          OUTCOME_BUILD: ${{ steps.build.outcome }}
          OUTCOME_TEST_SERVER: ${{ steps.test_server.outcome }}
          OUTCOME_TEST_WEB: ${{ steps.test_web.outcome }}
```

If GitHub pastes `${{ }}` values straight into a script, the values become part of the code. Passing
them through `env:` keeps them as data. This is the recommended defence against expression injection.

## JUnit XML reporting
JUnit XML is the common format that CI systems, test dashboards and IDEs read. Vitest includes a
`junit` reporter, so no package was added.

```yaml
      - name: Test server
        id: test_server
        if: ${{ !cancelled() && steps.install.outcome == 'success' }}
        run: >-
          npm test -w server --
          --reporter=default --reporter=junit
          --outputFile.junit="$GITHUB_WORKSPACE/reports/results/junit-server.xml"
```

- `--reporter=default` keeps the normal console output in the job log.
- `--reporter=junit` with `--outputFile.junit=…` writes the XML report as well.
- The path is absolute (`$GITHUB_WORKSPACE`) because Vitest runs in the workspace folder (`server/` or
  `web/`), not in the repository root.
- `reports/results/` is in `.gitignore`, so local runs never commit the reports.

### Report structure
This structure was checked against reports generated locally:

```xml
<testsuites name="vitest tests" tests="…" failures="…" errors="…" time="…">
  <testsuite name="src/…test.ts" tests="…" failures="…" errors="…" skipped="…" time="…">
    <testcase classname="…" name="…" time="…"> … </testcase>
  </testsuite>
</testsuites>
```

The root `<testsuites>` element has `tests`, `failures` and `errors` but **no `skipped` attribute**. The
summary therefore reads `tests`, `failures` and `errors` from the root and adds up `skipped` across the
`<testsuite>` elements. Each test is counted once: the summary never adds up both the root and the
children for the same attribute.

## npm argument forwarding
The root `package.json` defines `"test:server": "npm test -w server"`. Arguments have to cross two npm
calls before they reach Vitest:

| Command | What Vitest receives |
|---|---|
| `npm run test:server -- --reporter=junit` | Nothing: the inner `npm test` reads `--reporter` as an npm option |
| `npm run test:server -- -- --reporter=junit` | `--reporter=junit`: the first `--` ends the outer npm's options, the second ends the inner one's |
| `npm test -w server -- --reporter=junit` | `--reporter=junit`: one npm call, one `--` |

The workflow uses the last form because it is the simplest. The double `--` form was used for local
validation:

```bash
npm run test:server -- -- --reporter=default --reporter=junit --outputFile.junit=../reports/results/junit-server.xml
npm run test:web -- -- --reporter=default --reporter=junit --outputFile.junit=../reports/results/junit-web.xml
```

The npm log confirmed that the flags reached Vitest:
`sh -c vitest run --reporter=default --reporter=junit --outputFile.junit=../reports/results/junit-server.xml`.

## Playwright reporting
The Playwright configuration (`tests/e2e/playwright.config.ts`) was **not changed**. It already
produces:

| Reporter | Output | Purpose |
|---|---|---|
| `list` | Job log | Human-readable progress |
| `html` | `playwright-report/` | Browsable report with traces |
| `json` | `reports/results/playwright.json` | Machine-readable results, read by the Execution Summary |

Traces (`retain-on-failure`) and screenshots (`only-on-failure`) are written to `test-results/`.

The E2E summary reads `stats` from `playwright.json`:

| Field | Meaning |
|---|---|
| `expected` | Tests that passed as expected |
| `unexpected` | Tests that failed |
| `flaky` | Tests that failed and then passed on retry. Retries are 0 here, so this should stay 0 |
| `skipped` | Tests that did not run |

## Artifacts and retention
| Job | Artifact name | Contents | Upload condition | Retention |
|---|---|---|---|---|
| `checks` | `junit-pr-<PR>-attempt-<n>` | `reports/results/junit-server.xml`, `reports/results/junit-web.xml` | `!cancelled()` | 14 days |
| `e2e` | `playwright-pr-<PR>-attempt-<n>` | `playwright-report/`, `reports/results/playwright.json`, `test-results/` | `!cancelled()` | 14 days |

- `!cancelled()` means *run unless cancelled*, including when an earlier step failed. The reports are
  most useful exactly when tests fail.
- Adding the attempt number to the name means a re-run never overwrites an earlier attempt's evidence.
- The JUnit upload uses `if-no-files-found: warn`, so a missing report is visible in the run's
  annotations. The Playwright upload keeps `ignore` from Module 06.
- A run where `e2e` is skipped therefore has **one** artifact (JUnit). A run where both jobs run has
  **two**.
- `retention-days` cannot exceed the repository or organization maximum, which is set under
  **Settings → Actions → General**.

## Execution Summary and `GITHUB_STEP_SUMMARY`
`GITHUB_STEP_SUMMARY` is the path of a file on the runner. Markdown appended to it is shown on the
run's summary page. Each job's last step writes its own section:

```yaml
      # Reports only: the job's result still comes from the steps above.
      - name: Execution summary
        if: ${{ !cancelled() }}
        env:
          PR_NUMBER: ${{ github.event.pull_request.number }}
          HEAD_SHA: ${{ github.event.pull_request.head.sha }}
          MERGE_SHA: ${{ github.sha }}
          RUN_ID: ${{ github.run_id }}
          RUN_ATTEMPT: ${{ github.run_attempt }}
          # …step outcomes…
        run: |
          node <<'EOF'
          …
          fs.appendFileSync(env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
          EOF
```

The `checks` summary contains:

| Section | Source |
|---|---|
| Pull request, head commit, merge commit tested, run ID and attempt | `github` context |
| Backend type check, frontend build, backend tests, frontend tests | `steps.<id>.outcome` |
| Tests, failures, errors, skipped per suite, plus a total | The JUnit XML files |

The `e2e` summary contains the PR, head commit, run ID, the E2E step outcome and the four Playwright
`stats` fields.

Rules the scripts follow:
- **No invented data.** If a report is missing or cannot be parsed, the cells say *not available*.
  If either JUnit file is missing, the total is not available either.
- **No hidden failures.** The summary step only writes Markdown. It does not decide whether the job
  passes. The job's conclusion still comes from the validation steps' exit codes.
- **Node is used inline** (`node <<'EOF'`). It is already on the runner, so no extra tool or
  dependency is needed.

## Exit codes and error annotations
| Mechanism | Example | Effect |
|---|---|---|
| Exit code 0 | `vitest run` with every test passing | Step `success` |
| Non-zero exit code | `vitest run` with a failing test, or `exit 1` | Step `failure`, then job `failure` |
| `::error::` workflow command | `echo "::error::Intentional quality gate failure"` | Red annotation on the run and on the PR's Checks tab. It does **not** fail the step on its own |
| `timeout-minutes` exceeded | A server that never starts | Job cancelled |

An annotation explains a failure and the exit code causes it. The injected fault uses both.

## Controlled fault injection
To show that the gates actually block a merge, a failure was introduced deliberately and then removed.

### Why the fault was put in the workflow, not in a test
`CLAUDE.md` says: *never commit failing tests*. Breaking an assertion would have meant committing a
failing test, so the fault was added as a separate **workflow step** at the end of the `checks` job:

```yaml
      # TEMPORARY fault injection (Module 07). Remove before merging.
      - name: Controlled quality gate failure
        run: |
          echo "::error::Intentional quality gate failure"
          exit 1
```

No test, application code or contract was changed.

### Why the JUnit reports show passing tests while the workflow fails
The fault step runs **after** the tests, the JUnit upload and the summary. The tests really did pass
(215 backend, 178 frontend), and the reports record that. The job fails because of a *different* step.
This is expected and shows two things:

1. A job's conclusion depends on **every** step, not only on the test steps.
2. The reports are evidence of what the tests did. They are not the gate itself.

### Why two pull requests were used
| PR | Source → target | Role |
|---|---|---|
| [#7](https://github.com/miguelmuuklabs/bookmarks/pull/7) | `bootcamp/module-07-quality-gates` → `bootcamp/module-06-github-actions` | **Official implementation.** Holds the permanent changes to `ci.yml`. Never contains the fault |
| [#8](https://github.com/miguelmuuklabs/bookmarks/pull/8) | `bootcamp/m07-fault-injection` → `main` | **Experiment.** Shows merge blocking and recovery against `main`, the protected branch |

The protection rule applies to `main`, and #7 does not target `main`, so the block could only be shown
with a PR against `main`. Keeping the experiment in its own PR also means the temporary fault and its
revert never appear in the official implementation's history.

### Sequence
```mermaid
sequenceDiagram
  participant Dev as Developer
  participant PR as PR #8 (to main)
  participant CI as GitHub Actions
  participant BP as Branch protection
  Dev->>PR: Push commit 88290eb (adds the failing step)
  PR->>CI: Run 50081451695
  CI->>CI: checks: tests pass, reports uploaded, fault step exits 1
  CI-->>PR: checks = failure, e2e = skipped
  BP-->>PR: "Merging is blocked due to failing merge requirements."
  Dev->>PR: git revert --no-edit 88290eb, then push
  PR->>CI: Run 50082067689
  CI-->>PR: checks = success, e2e = success
  BP-->>PR: Merge button enabled
```

### Recovery using `git revert`
```bash
git switch bootcamp/m07-fault-injection
git revert --no-edit 88290eb
git push
```

`git revert` creates a **new commit** that undoes `88290eb`. Unlike `git reset` it does not rewrite
history, so no force push is needed. That matters here because force pushes are disabled on the
protected branch and are risky on any shared branch. The PR keeps both the failure and the fix in its
history, which is itself part of the evidence.

## Real execution evidence
All values below come from observed GitHub Actions runs in `miguelmuuklabs/bookmarks`. The run
links use the IDs that the Execution Summary reported (`github.run_id`).

### 1. Official implementation: PR #7, successful run
Run: [50078919767](https://github.com/miguelmuuklabs/bookmarks/actions/runs/50078919767)

| Item | Result |
|---|---|
| Backend tests (JUnit) | 215 passed |
| Frontend tests (JUnit) | 178 passed |
| Playwright tests | 136 passed |
| Total | 529 passed |
| `checks` duration | 36 s |
| `e2e` duration | 2 min 6 s |
| Artifacts | 2 (JUnit, Playwright) |

### 2. Controlled fault injection: PR #8, commit `88290eb`
Run: [50081451695](https://github.com/miguelmuuklabs/bookmarks/actions/runs/50081451695)

| Item | Result |
|---|---|
| Backend tests (JUnit) | 215 passed |
| Frontend tests (JUnit) | 178 passed |
| `checks` | failure (injected step) |
| `e2e` | skipped |
| Artifacts | 1 (JUnit only, because `e2e` did not run) |
| Total duration | 27 s |
| Merge | Blocked. GitHub showed: *"Merging is blocked due to failing merge requirements."* |

### 3. Recovery: PR #8 after `git revert --no-edit 88290eb`
Run: [50082067689](https://github.com/miguelmuuklabs/bookmarks/actions/runs/50082067689)

| Item | Result |
|---|---|
| `checks` | success |
| `e2e` | success |
| Playwright | 136 expected, 0 unexpected, 0 flaky, 0 skipped |
| Artifacts | 2 |
| Total duration | 2 min 12 s |
| Merge button | Enabled |

### Local validation
The JUnit commands were run locally (WSL Linux) to check report generation and the summary parser
against real Vitest output:

| Command | Exit code | Result |
|---|---|---|
| `npm run test:web -- -- … --outputFile.junit=../reports/results/junit-web.xml` | 0 | 177 passed; XML written; root and per-suite counts matched the log |
| `npm run test:server -- -- … --outputFile.junit=../reports/results/junit-server.xml` | 1 | 215 failed. Local environment problem: the native `better-sqlite3` module was compiled for a different Node.js ABI than the local Node.js v26. No test logic ran |

The `checks` summary script, extracted from `ci.yml`, was run on these real XML files. It parsed both
files and its totals matched the logs. The local frontend count (177) differs from the CI count (178).
The local runs and the CI runs did not test the same commit (CI tests the PR's merge commit), and the
difference was not investigated further.

### What was *not* verified
- The **contents** of the uploaded artifacts were not downloaded or inspected. Only their number on
  the run page is recorded above.
- The final state of PR #8 (closed or left open) is not recorded here. It must **not** be merged:
  besides the fault and its revert, its branch carries the Module 07 changes to `main` ahead of the
  official PR.
- The SHA of the revert commit is not recorded here.

## Actions runtime deprecation warnings
The runs showed Node.js deprecation annotations. Two different "Node.js versions" are involved, and
they should not be confused:

| | Actions runtime | Project runtime |
|---|---|---|
| What it is | The Node.js that GitHub uses to run JavaScript actions such as `actions/checkout@v4`, `actions/setup-node@v4` and `actions/upload-artifact@v4` | The Node.js installed by `actions/setup-node` that runs `npm ci`, `tsc`, Vitest and Playwright |
| Set by | Each action's own `action.yml` (`runs.using`) | `node-version: 20` in `ci.yml` |
| Fixed by | Updating the actions to a major version that runs on a supported runtime | Changing `node-version` |

The deprecation annotations are about the **Actions runtime**, not about the project's
`node-version: 20`. The exact text and the list of actions named in them were not recorded in this
document. Updating the action versions is a separate change to `ci.yml` and should be its own commit,
made after reading each action's release notes.

Separately, the project's own runtime (Node.js 20) has reached its upstream end of life. Moving to a
newer LTS release would be a separate change. It would also need the native `better-sqlite3` module to
be rebuilt, which is the same Application Binary Interface (ABI) mismatch seen in the local validation.

## Security considerations
- **Least privilege.** `permissions: contents: read` is unchanged. The new steps need no extra scopes:
  uploading artifacts and writing the step summary do not use `GITHUB_TOKEN` write scopes.
- **No expression injection.** Every `${{ }}` value used by the summary scripts goes through `env:`.
- **No hidden failures.** There is no `continue-on-error`, `|| true` or forced `exit 0`. Report steps
  run with `!cancelled()` but cannot change the job result.
- **Gates live outside the code.** Branch protection is set in GitHub settings, so a PR cannot weaken
  its own gate by editing `ci.yml`. It could, however, rename a job: see Limitations.
- **Bypass disabled.** "Do not allow bypassing" means administrators cannot merge past a failing gate.
- **Artifact exposure.** Anyone with read access to the repository can download artifacts. They hold
  test output, including Playwright traces of the test app, but no secrets.
- **Temporary faults.** The fault step is clearly marked `TEMPORARY`, lives only on an experimental
  branch and was removed with `git revert`.

## Limitations
- **No required approvals.** One person can open and merge a PR once the checks pass. The gates check
  automated quality, not code review.
- **Workflow edits are checked by the workflow itself.** A PR that deletes a test step, or makes the
  job always succeed, runs its own modified `ci.yml`. Required checks confirm that the job succeeded,
  not *what* it ran. Code review, or a `CODEOWNERS` rule on `.github/`, is the control for that.
- **Renaming jobs breaks the gate.** Required checks match by name.
- **Skipped counts as passing.** As explained above, `e2e` alone is not a sufficient gate.
- **No JUnit for E2E.** Playwright reports through HTML and JSON only. A JUnit reporter would need a
  change to the Playwright config, which was out of scope.
- **The summary parser is regex-based.** If a future Vitest version changes the XML layout, the summary
  shows *not available* rather than wrong numbers, but the parser would then need updating.
- **PR-only trigger.** There is no run on `push` to `main`. "Require branches to be up to date"
  reduces, but does not remove, the risk of an untested merge result.

## Step-by-step reproduction
1. **Implement the reporting** (already on `bootcamp/module-07-quality-gates`). Optionally check the
   reports locally:
   ```bash
   npm run test:server -- -- --reporter=default --reporter=junit --outputFile.junit=../reports/results/junit-server.xml
   npm run test:web -- -- --reporter=default --reporter=junit --outputFile.junit=../reports/results/junit-web.xml
   ```
2. **Open a PR** and let both jobs run once, so that GitHub knows the check names `checks` and `e2e`.
3. **Protect `main`.** Go to **Settings → Branches → Add rule** (or Rulesets) and apply the
   configuration in the table under Branch protection rules.
4. **Create the experimental branch** and add the temporary failing step at the end of `checks`:
   ```bash
   git switch -c bootcamp/m07-fault-injection
   # edit .github/workflows/ci.yml: add "Controlled quality gate failure"
   git commit -am "test(ci): add temporary controlled quality gate failure"
   git push -u origin bootcamp/m07-fault-injection
   ```
5. **Open a PR to `main`** and confirm: `checks` failure, `e2e` skipped, one artifact, the `::error::`
   annotation, and the message *"Merging is blocked due to failing merge requirements."*
6. **Recover:**
   ```bash
   git revert --no-edit <fault-commit-sha>
   git push
   ```
7. **Confirm the recovery:** `checks` and `e2e` succeed, two artifacts, Playwright stats in the summary,
   merge button enabled.
8. **Close the experimental PR without merging** and delete the branch.
9. **Record the evidence:** run links, durations, summary values and screenshots of the merge box.

## Deliverables
| Deliverable | Status |
|---|---|
| `ci.yml` with step IDs, JUnit reporting, artifact uploads and Execution Summaries | Done (PR #7) |
| JUnit artifacts `junit-pr-<PR>-attempt-<n>`, kept 14 days | Done; observed in runs |
| Playwright artifact and E2E summary from `playwright.json` | Done; observed in runs |
| Branch protection on `main` requiring `checks` and `e2e` | Configured in GitHub settings |
| Controlled fault injection blocking the merge | Shown (run 50081451695) |
| Recovery with `git revert` | Shown (run 50082067689) |
| This document | `docs/bootcamp/module-07-quality-gates.md` |

## Conclusions
- The workflow now reports **and** leaves evidence: every run produces machine-readable test reports
  and a human-readable summary, including when tests fail.
- What enforces the gates is branch protection, not YAML. The fault injection showed the difference:
  the same failing job that was only a red mark in Module 06 now disables the merge button.
- Both jobs must be required, because a skipped dependent job counts as passing.
- A failure can be injected without breaking the rule against committing failing tests, by
  putting it in the pipeline instead of in the tests, and it can be removed cleanly with `git revert`.
